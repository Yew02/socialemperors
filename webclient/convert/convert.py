"""
Converts the SWF graphics of buildings and units to texture atlases (WebP + JSON) for the web client prototype.

	python webclient/convert/convert.py --saves			everything placed or stored in the villages in saves/
	python webclient/convert/convert.py trol1 casa1		only these

Drawing is done by JPEXS, this removes duplicated pictures and packs the rest. There are two kinds of atlas:
	frames	(RenderSwf.java) a picture of every frame, good for buildings and small units
	rig		(RigSwf.java) pictures of the parts of a unit and their position in every frame, good for large units
Both are made for units, and the rig is used if it saves enough memory.
SE_CONVERT_TOOLS is the folder with jdk/, ffdec/ (ffdec_lib release) and classes/ (compiled *.java).
"""
import argparse
import glob
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
SPRITES = os.path.join(REPO, "assets", "buildingsprites")
OUT = os.path.join(REPO, "webclient", "atlas")
TOOLS = os.environ.get("SE_CONVERT_TOOLS", os.path.join(os.path.dirname(REPO), "convert-tools"))

PAGE = 1024		# small pages, so that sending one to the GPU does not take longer than a frame
STEP = 2		# keep 1 of 2 frames: 12 - 15 per second
HUGE_STEP = 3
UNIT_STATES = 15	# idle, walk and attack in 5 directions, the other 3 are mirrored
BUILDING_STATES = 2
HUGE_SCALE = 0.6	# "size 2" units (dragons, colossi) are 600 px tall, the game shows them at 70% zoom
RIG_FROM = 4_000_000	# bytes of texture from which a rig is worth its extra draw call
MAX_RIG_PAGES = 12	# textures the shader of the client uses at once, WebGL 2 allows at least 16
GROUP = 5		# the 5 directions of an animation share textures, so the client can load only what it shows

def load_config():
	sys.path.insert(0, REPO)
	os.chdir(REPO)
	from get_game_config import get_game_config
	return {int(item["id"]): item for item in get_game_config()["items"]}

def used_in_saves():
	ids = set()
	for path in glob.glob(os.path.join(REPO, "saves", "*.save.json")):
		with open(path, encoding="utf-8") as f:
			save = json.load(f)
		for town in save["maps"]:
			ids.update(int(item[0]) for item in town["items"])
			ids.update(int(item) for item in town["store"])
	return ids

def java(program, name, *args):
	command = [os.path.join(TOOLS, "jdk", "bin", "java"), "-Xmx900m", "-Djava.awt.headless=true",
		"-cp", os.path.join(TOOLS, "classes") + os.pathsep + os.path.join(TOOLS, "ffdec", "*"), program,
		*map(str, args), os.path.join(SPRITES, name + ".swf")]
	result = subprocess.run(command, capture_output=True, text=True)
	if "ERROR" in result.stdout or result.returncode:
		raise RuntimeError(f"{name}: {result.stdout[-300:]} {result.stderr[-300:]}")
	for line in result.stdout.splitlines():
		if line.startswith("NOTE"):
			print(line)

def render(job, raw):
	name, states, scale, step, kind = job
	java("RenderSwf", name, raw, states, step, scale, kind)

class Page:
	"""Skyline packing: remembers the height that is used at every x, and puts pictures as low as possible."""
	def __init__(self, width, height):
		self.width, self.height = width, height
		self.skyline = [(0, 0, width)]	# x, y, width
		self.used = [0, 0]

	def add(self, w, h):
		best = None
		for i, (x, _, _) in enumerate(self.skyline):
			if x + w > self.width:
				break
			y, left, j = 0, w, i
			while left > 0:
				y = max(y, self.skyline[j][1])
				left -= self.skyline[j][2]
				j += 1
			if y + h <= self.height and (best is None or (y, x) < best):
				best = (y, x)
		if best is None:
			return None
		y, x = best
		line = [(x, y + h, w)]
		for sx, sy, sw in self.skyline:	# cut out what is below the new picture
			if sx < x:
				line.append((sx, sy, min(sw, x - sx)))
			if sx + sw > x + w:
				start = max(sx, x + w)
				line.append((start, sy, sx + sw - start))
		self.skyline = sorted(line)
		self.used = [max(self.used[0], x + w), max(self.used[1], y + h)]
		return x, y

def place(sizes):
	"""Returns the place [(page, x, y)] of every picture and the size of every page."""
	sizes = [(w + 2, h + 2) for w, h in sizes]	# 2 px gap, so neighbours do not bleed in when scaled
	area = sum(w * h for w, h in sizes)
	width = max(max(w for w, h in sizes), min(PAGE, int(area ** 0.5 * 1.05)))	# a larger picture gets a larger page
	height = max(PAGE, max(h for w, h in sizes))
	spots, pages = [None] * len(sizes), []
	for i in sorted(range(len(sizes)), key=lambda i: (-sizes[i][1], -sizes[i][0])):
		for number, page in enumerate(pages):
			spot = page.add(*sizes[i])
			if spot:
				break
		else:
			number = len(pages)
			pages.append(Page(width, height))
			spot = pages[-1].add(*sizes[i])
		spots[i] = (number, *spot)
	return spots, [tuple(page.used) for page in pages]

def pack(job, raw):
	name, _, scale, step, _ = job
	folder = os.path.join(raw, name)
	with open(os.path.join(folder, "frames.txt")) as f:
		header, *lines = f.read().splitlines()
	groups, total, unique, ram, disk = {}, 0, 0, [], 0
	for line in lines:
		state, *rest = map(int, line.split())
		groups.setdefault(state // GROUP, {}).setdefault(state, []).append(rest)
	pages, result = [], []
	for group in sorted(groups):
		images, index, states = [], {}, {}
		for state, frames in groups[group].items():
			states[state] = []
			for n, x, y, w, h in frames:
				if w == 0:
					states[state].append(None)
					continue
				total += 1
				with Image.open(os.path.join(folder, f"{state}_{n}.png")) as png:
					image = png.convert("RGBA")
				key = hashlib.sha1(image.tobytes() + str(image.size).encode()).digest()
				if key not in index:
					index[key] = len(images)
					images.append(image)
				states[state].append((index[key], x, y))
		if images:
			spots, sizes = place([image.size for image in images])
			first = len(pages)
			for number, size in enumerate(sizes):
				sheet = Image.new("RGBA", size)
				for image, (page, x, y) in zip(images, spots):
					if page == number:
						sheet.paste(image, (x, y))
				pages.append(f"{name}_{first + number}.webp")
				sheet.save(os.path.join(OUT, pages[-1]), quality=90, method=2)
				disk += os.path.getsize(os.path.join(OUT, pages[-1]))
			ram.append(sum(w * h * 4 for w, h in sizes))
			unique += len(images)
		for state in sorted(states):
			result.append([f and [first + spots[f[0]][0], *spots[f[0]][1:], *images[f[0]].size, f[1], f[2]] for f in states[state]])
	atlas = {
		"pages": pages,
		"scale": scale,
		"fps": float(header.split()[1]) / step,
		# state -> frames, a frame is [page, x, y, w, h, offset x, offset y]
		"states": result,
	}
	with open(os.path.join(OUT, name + ".json"), "w") as f:
		json.dump(atlas, f, separators=(",", ":"))
	return total, unique, ram, disk

def pack_rig(job, raw):
	"""Returns the atlas, its pages and the vertices of all parts, or None if it needs too many pages."""
	name, states, scale, _, _ = job
	java("RigSwf", name, raw, states, scale)
	folder = os.path.join(raw, name)
	with open(os.path.join(folder, "rig.txt")) as f:
		lines = [line.split() for line in f]
	images, index, pictures, frames = [], {}, {}, []
	for word, *values in lines:
		if word == "fps":
			fps = float(values[0])
		elif word == "image":
			with Image.open(os.path.join(folder, values[0] + ".png")) as png:
				image = png.convert("RGBA")
			key = hashlib.sha1(image.tobytes() + str(image.size).encode()).digest()
			if key not in index:
				index[key] = len(images)
				images.append(image)
			pictures[values[0]] = (index[key], *map(float, values[1:]))
		elif word == "frame":
			frames.append((int(values[0]), []))
		elif word == "part":
			frames[-1][1].append(values)
	spots, sizes = place([image.size for image in images])
	if len(sizes) > MAX_RIG_PAGES:
		return None
	sheets = [Image.new("RGBA", size) for size in sizes]
	for image, (page, x, y) in zip(images, spots):
		sheets[page].paste(image, (x, y))

	# 4 corners for every part: position, texture position, color to multiply and to add, page and blend mode
	vertices, ranges, count = [], [[] for _ in range(max(state for state, _ in frames) + 1)], 0
	byte = lambda value: max(0, min(255, round(float(value) * 255)))
	for state, parts in frames:
		ranges[state].append([count, len(parts)])
		count += len(parts)
		for picture, a, b, c, d, x, y, blend, *colors in parts:
			number, left, top, zoom = pictures[picture]
			a, b, c, d, x, y = map(float, (a, b, c, d, x, y))
			page, u, v = spots[number]
			w, h = images[number].size
			colors = [byte(value) for value in colors]
			for cx, cy in ((0, 0), (w, 0), (w, h), (0, h)):
				px, py = left + cx / zoom, top + cy / zoom
				vertices.append(struct.pack("<4f12B", a * px + c * py + x, b * px + d * py + y,
					(u + cx) / sizes[page][0], (v + cy) / sizes[page][1], *colors, page, BLEND.get(int(blend), 0), 0, 0))
	atlas = {"kind": "rig", "fps": fps, "states": ranges}
	return atlas, sheets, b"".join(vertices)

# SWF blend modes the client can draw
BLEND = {3: 2, 4: 1, 8: 1}	# multiply, screen (drawn as add) and add

def write_rig(name, rig):
	atlas, sheets, vertices = rig
	atlas["pages"] = [f"{name}_{number}.webp" for number in range(len(sheets))]
	for path, sheet in zip(atlas["pages"], sheets):
		sheet.save(os.path.join(OUT, path), quality=90, method=2)
	with open(os.path.join(OUT, name + ".bin"), "wb") as f:
		f.write(vertices)
	with open(os.path.join(OUT, name + ".json"), "w") as f:
		json.dump(atlas, f, separators=(",", ":"))

def convert(job, raw):
	name, *_, kind = job
	for old in glob.glob(os.path.join(OUT, name + "_[0-9]*.webp")) + glob.glob(os.path.join(OUT, name + ".bin")):
		if os.path.basename(old)[len(name):].replace("_", "").split(".")[0].isdigit() or old.endswith(".bin"):
			os.remove(old)
	render(job, raw)
	total, unique, ram, disk = pack(job, raw)
	if kind == "unit" and sum(ram) > RIG_FROM:
		rig = pack_rig(job, raw)
		size = rig and sum(sheet.width * sheet.height * 4 for sheet in rig[1])
		if rig and size < sum(ram):
			for page in glob.glob(os.path.join(OUT, name + "_[0-9]*.webp")):
				os.remove(page)
			write_rig(name, rig)
			disk = sum(os.path.getsize(os.path.join(OUT, page)) for page in rig[0]["pages"])
			return "rig", sum(map(len, rig[0]["states"])), len(rig[0]["pages"]), [size], disk, sum(ram)
	return "frames", total, unique, ram, disk, sum(ram)

def main():
	parser = argparse.ArgumentParser()
	parser.add_argument("names", nargs="*")
	parser.add_argument("--saves", action="store_true")
	parser.add_argument("--jobs", type=int, default=4)
	parser.add_argument("--units", action="store_true", help="skip buildings")
	parser.add_argument("--force", action="store_true", help="convert again what is already there")
	args = parser.parse_args()

	items = load_config()
	names = set(args.names)
	if args.saves:
		names.update(items[i]["img_name"] for i in used_in_saves() if i in items)
	by_name = {item["img_name"]: item for item in items.values()}
	os.makedirs(OUT, exist_ok=True)
	jobs = []
	for name in sorted(names):
		if not args.force and os.path.exists(os.path.join(OUT, name + ".json")):
			continue
		item = by_name[name]
		unit = item["type"] == "u"
		if args.units and not unit:
			continue
		huge = unit and item["size"] == "2"
		jobs.append((name, UNIT_STATES if unit else BUILDING_STATES, HUGE_SCALE if huge else 1.0, HUGE_STEP if huge else STEP, "unit" if unit else "building"))

	raw = tempfile.mkdtemp(prefix="se_convert_")
	failed = memory = size = 0
	def work(job):
		try:
			return convert(job, raw)
		except Exception as e:
			return e
		finally:
			shutil.rmtree(os.path.join(raw, job[0]), ignore_errors=True)
	try:
		with ThreadPoolExecutor(args.jobs) as pool:
			for job, result in zip(jobs, pool.map(work, jobs)):
				if isinstance(result, Exception):
					failed += 1
					print("FAILED", job[0], result)
					continue
				kind, total, unique, ram, disk, plain = result
				memory, size = memory + sum(ram), size + disk
				print(f"{job[0]:32s} {kind:6s} frames {total:4d} pictures/pages {unique:4d}  file {disk / 1e6:5.2f} MB  decoded per animation " + " ".join(f"{r / 1e6:.1f}" for r in ram) + " MB" + (f" instead of {plain / 1e6:.0f}" if kind == "rig" else ""), flush=True)
	finally:
		shutil.rmtree(raw, ignore_errors=True)
	print(f"{len(jobs) - failed} converted, {failed} failed, files {size / 1e6:.1f} MB, decoded {memory / 1e6:.0f} MB")
	return 1 if failed else 0

if __name__ == "__main__":
	sys.exit(main())
