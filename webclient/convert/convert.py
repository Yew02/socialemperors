"""
Converts the SWF graphics of buildings and units to texture atlases (WebP + JSON) for the web client prototype.

	python webclient/convert/convert.py --saves			everything placed or stored in the villages in saves/
	python webclient/convert/convert.py --all			everything in the game
	python webclient/convert/convert.py trol1 casa1		only these

What is already converted is skipped, so it can be stopped and started again. The result of every file is in report.json.

Drawing is done by JPEXS, this removes duplicated pictures and packs the rest. There are two kinds of atlas:
	frames	(RenderSwf.java) a picture of every frame, good for buildings and small units
	rig		(RigSwf.java) pictures of the parts of a unit and their position in every frame, good for large units
			and for buildings with long animations
small.py makes a small still picture of each, for the time until these are loaded. figures.py makes those for the shop.

SE_CONVERT_TOOLS is the folder with jdk/, ffdec/ (ffdec_lib release) and classes/ (compiled *.java).
"""
import argparse
import glob
import gzip
import hashlib
import json
import os
import resource
import shutil
import struct
import subprocess
import sys
import tempfile
import time
from collections import namedtuple
from concurrent.futures import ProcessPoolExecutor, as_completed

from PIL import Image

import figures
import small

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
SPRITES = os.path.join(REPO, "assets", "buildingsprites")
OUT = os.path.join(REPO, "webclient", "atlas")
LIST = os.path.join(HERE, "items.json")
TOOLS = os.environ.get("SE_CONVERT_TOOLS", os.path.join(os.path.dirname(REPO), "convert-tools"))

VERSION = 3		# of the format, older files are converted again
PAGE = 1024		# small pages, so that sending one to the GPU does not take longer than a frame
MAX_PAGES = 16	# textures the shader of the client can use at once in WebGL 2
DIRECTIONS = 5	# units: up, up right, right, down right, down. The other 3 are mirrored
TILE = 54		# px, as in src/render/map.ts
CORE = 3		# animations every unit needs: idle, walk, attack. The others (die, special attacks...) are loaded later
HUGE_SCALE = 0.6	# "size 2" units (dragons, colossi) are 600 px tall, the game shows them at 70% zoom
HUGE_STEP = 2	# their pictures would need too much memory with every frame
RIG_FROM = 4_000_000	# bytes of texture from which a rig is worth its extra draw call
MAX_CORE = 48_000_000	# bytes for the pictures of the main animations together
MAX_EXTRA = 24_000_000	# bytes for the pictures of a special animation, above that its effects are made smaller
MAX_MEMORY = 800_000_000	# bytes of all pictures of a building, with duplicates
MIN_DETAIL = 0.5
MAX_STEP = 6	# buildings made of parts show every frame up to this many times if they are too large
SMALLER = ((2, 1), (3, 0.7), (4, 0.5))	# step and scale for buildings with a variant above that (hundreds of frames)
HEAP = ("1200m", "3g", "8g")	# memory for Java, the next is used if it was not enough
TIMEOUT = 3600

Job = namedtuple("Job", "name unit huge")

def load_config():
	sys.path.insert(0, REPO)
	os.chdir(REPO)
	if os.path.exists(LIST):	# another computer only gets this and the graphics, see bundle.sh
		with open(LIST) as f:
			return {int(id): item for id, item in json.load(f).items()}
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

def java(program, name, raw, *args):
	"""Returns its notes."""
	folder = os.path.join(raw, name)
	for heap in HEAP:
		shutil.rmtree(folder, ignore_errors=True)
		command = [os.path.join(TOOLS, "jdk", "bin", "java"), "-Xmx" + heap, "-XX:+UseSerialGC", "-Djava.awt.headless=true",
			"-cp", os.path.join(TOOLS, "classes") + os.pathsep + os.path.join(TOOLS, "ffdec", "*"), program,
			raw, *map(str, args), os.path.join(SPRITES, name + ".swf")]
		result = subprocess.run(command, capture_output=True, text=True, timeout=TIMEOUT)
		if "OutOfMemoryError" not in result.stdout + result.stderr:
			break
	if "ERROR" in result.stdout or result.returncode:
		raise RuntimeError(result.stdout[-300:] + result.stderr[-300:])
	return [line.split(": ", 1)[-1] for line in result.stdout.splitlines() if line.startswith("NOTE")]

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

def place(sizes, page_size=PAGE):
	"""Returns the place [(page, x, y)] of every picture and the size of every page."""
	sizes = [(w + 2, h + 2) for w, h in sizes]	# 2 px gap, so neighbours do not bleed in when scaled
	area = sum(w * h for w, h in sizes)
	width = max(max(w for w, h in sizes), min(page_size, int(area ** 0.5 * 1.05)))	# a larger picture gets a larger page
	height = max(page_size, max(h for w, h in sizes))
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

class Pictures:
	"""Pictures without duplicates."""
	def __init__(self):
		self.images, self.index = [], {}

	def add(self, path, factor=1):
		with Image.open(path) as png:
			image = png.convert("RGBA")
		if factor != 1:
			# premultiplied, or the color of clear pixels would be visible at the edges
			size = max(1, round(image.width * factor)), max(1, round(image.height * factor))
			image = image.convert("RGBa").resize(size, Image.Resampling.BOX).convert("RGBA")
		key = hashlib.sha1(image.tobytes() + str(image.size).encode()).digest()
		if key not in self.index:
			self.index[key] = len(self.images)
			self.images.append(image)
		return self.index[key]

def picture_size(folder, name):
	with Image.open(os.path.join(folder, name + ".png")) as png:
		return png.size

def draw_sheets(images, page_size=PAGE):
	if not images:
		return [], []
	spots, sizes = place([image.size for image in images], page_size)
	sheets = [Image.new("RGBA", size) for size in sizes]
	for image, (page, x, y) in zip(images, spots):
		sheets[page].paste(image, (x, y))
	return spots, sheets

def texture_bytes(sheets):
	return sum(sheet.width * sheet.height * 4 for sheet in sheets)

def pack_frames(folder, unit, scale, step):
	"""Returns the atlas, its pages, how many bytes the main animations need and the largest group of pages."""
	with open(os.path.join(folder, "frames.txt")) as f:
		header, *lines = f.read().splitlines()
	# what is shown at the same time shares pages: the directions of an animation, or one variant of a building
	groups = {}
	for line in lines:
		state, *rest = map(int, line.split())
		groups.setdefault(state // (DIRECTIONS if unit else 1000), {}).setdefault(state, []).append(rest)
	result, sheets, core, largest = {}, [], 0, 0
	for group in sorted(groups):
		pictures = Pictures()
		states = {state: [w and (pictures.add(os.path.join(folder, f"{state}_{n}.png")), x, y) for n, x, y, w, h in frames]
			for state, frames in groups[group].items()}
		spots, pages = draw_sheets(pictures.images)
		for state, frames in states.items():
			result[state] = [[len(sheets) + spots[f[0]][0], *spots[f[0]][1:], *pictures.images[f[0]].size, f[1], f[2]] if f else None for f in frames]
		sheets += pages
		largest = max(largest, texture_bytes(pages))
		if group < (CORE if unit else 1):
			core += texture_bytes(pages)
	atlas = {
		"kind": "frames",
		"scale": scale,
		"fps": float(header.split()[1]) / step,
		# state -> frames, a frame is [page, x, y, w, h, offset x, offset y]
		"states": [result[s] for s in sorted(result) if s < 1000],
	}
	variants = sorted({s // 1000 for s in result if s >= 1000})
	if variants:	# other looks of a building: variant - 1 -> orientation -> frames
		count = len(atlas["states"])
		atlas["variants"] = [[result.get(v * 1000 + s) for s in range(count)] for v in variants]
	return atlas, sheets, core, largest

def building_offset(frames, scale):
	"""From the place in the SWF to the place on the map, the same as buildingOffset() in src/render/layout.ts."""
	frame = next((frame for frame in frames if frame), None)
	if frame is None:
		return 0, 0
	_, _, _, w, h, x, y = frame
	return -(x + w) / scale / 2, TILE / 2 - (y + h) / scale

def numbers_in_state(frames):
	"""0, 1, 2... for the frames of every state"""
	counts = {}
	for state, _ in frames:
		counts[state] = counts.get(state, -1) + 1
		yield counts[state]

def pack_rig(folder, offsets=None, limit=None):
	"""Returns the atlas, its pages, the vertices of all parts how many bytes the main animations
	need, the worst difference and how much detail effects have. `offsets`: x and y that are added in every state. `limit`: bytes, above that frames are left out"""
	with open(os.path.join(folder, "rig.txt")) as f:
		lines = [line.split() for line in f]
	places, baked, frames, checks = {}, set(), [], []
	for word, *values in lines:
		if word == "fps":
			fps = float(values[0])
		elif word == "image":
			places[values[0]] = tuple(map(float, values[1:4]))
			if values[4] == "1":
				baked.add(values[0])
		elif word == "frame":
			frames.append((int(values[0]), []))
		elif word == "part":
			frames[-1][1].append(values)
		elif word == "check":
			checks.append((float(values[1]), int(values[0])))

	if limit:	# parts that are drawn anew for every frame, like water
		for step in range(1, MAX_STEP + 1):
			held = [frames[i - number % step] for i, number in enumerate(numbers_in_state(frames))]
			sizes = [picture_size(folder, name) for name in {part[0] for _, parts in held for part in parts}]
			if sum(w * h * 4 for w, h in sizes) * MIN_DETAIL ** 2 <= limit:
				break
		frames = held

	# The main animations share their pages. Every other one has its own, that are only loaded to play it.
	# Pictures of both are taken from the first.
	groups, number, shrunk = [], [], 1
	last = max(state for state, _ in frames) // DIRECTIONS
	for animations in (range(CORE), *([n] for n in range(CORE, last + 1))):
		wanted = {}	# in the order of their use
		for state, parts in frames:
			if state // DIRECTIONS in animations:
				wanted.update((part[0], None) for part in parts if not number or part[0] not in number[0])
		effects = others = 0
		for name in wanted:
			w, h = wanted[name] = picture_size(folder, name)
			if name in baked:
				effects += (w + 2) * (h + 2) * 4
			else:
				others += (w + 2) * (h + 2) * 4
		# too large: glow and explosions with a picture for every frame can do with less detail, the rest only if that is not enough
		most = limit or (MAX_EXTRA if groups else MAX_CORE)
		factor = max(MIN_DETAIL, min(1, (most / (effects + others)) ** 0.5)) if wanted else 1
		factors = {True: factor, False: factor if effects * factor ** 2 + others > most * (1 if limit else 2) else 1}
		shrunk = min(shrunk, factor)
		pictures = Pictures()
		number.append({name: (pictures.add(os.path.join(folder, name + ".png"), factors[name in baked]), size) for name, size in wanted.items()})
		groups.append(pictures)
	for size in (PAGE, PAGE * 2, PAGE * 4):
		packed = [draw_sheets(pictures.images, size) for pictures in groups]
		if len(packed[0][1]) + max(len(sheets) for _, sheets in packed[1:] or [((), ())]) <= MAX_PAGES:
			break
	else:
		return None
	core = len(packed[0][1])
	sheets, pages = [], []
	for _, group in packed:
		pages.append([len(sheets), len(sheets) + len(group)])
		sheets += group

	# 4 corners for every part: position, texture position, color to multiply and to add, page and blend mode
	vertices, ranges, count = [], [[] for _ in range(max(state for state, _ in frames) + 1)], 0
	byte = lambda value: max(0, min(255, round(float(value) * 255)))
	for state, parts in frames:
		ranges[state].append([count, len(parts)])
		count += len(parts)
		move_x, move_y = offsets[state] if offsets else (0, 0)
		for picture, a, b, c, d, x, y, mode, *colors in parts:
			left, top, zoom = places[picture]
			a, b, c, d, x, y = map(float, (a, b, c, d, x, y))
			x, y = x + move_x, y + move_y
			group = 0 if picture in number[0] else state // DIRECTIONS - CORE + 1
			index, (full_width, full_height) = number[group][picture]	# before it was made smaller
			page, u, v = packed[group][0][index]
			w, h = groups[group].images[index].size
			sheet = packed[group][1][page]
			if group:	# the client loads the main pages and then those of the animation
				page += core
			colors = [byte(value) for value in colors]
			for cx, cy in ((0, 0), (w, 0), (w, h), (0, h)):
				px, py = left + cx / w * full_width / zoom, top + cy / h * full_height / zoom
				vertices.append(struct.pack("<4f12B", a * px + c * py + x, b * px + d * py + y,
					(u + cx) / sheet.width, (v + cy) / sheet.height, *colors, page, int(mode), 0, 0))
	atlas = {"kind": "rig", "fps": fps, "groups": pages, "states": ranges}
	return atlas, sheets, b"".join(vertices), texture_bytes(packed[0][1]), max(checks, default=(0, 0)), shrunk

def remove_old(name):
	for path in glob.glob(os.path.join(glob.escape(OUT), glob.escape(name) + "*")):
		rest = os.path.basename(path)[len(name):]
		if rest in (".json", ".bin") or (rest.startswith("_") and rest.endswith(".webp") and rest[1:-5].isdigit()):
			os.remove(path)

def write(name, atlas, sheets, vertices=None):
	"""The JSON is written last: without it the unit counts as not converted."""
	remove_old(name)
	atlas["version"] = VERSION
	atlas["pages"] = [f"{name}_{number}.webp" for number in range(len(sheets))]
	size = 0
	for path, sheet in zip(atlas["pages"], sheets):
		sheet.save(os.path.join(OUT, path), quality=85, alpha_quality=90, method=4)
		size += os.path.getsize(os.path.join(OUT, path))
	if vertices is not None:
		vertices = gzip.compress(vertices, 9, mtime=0)	# a quarter of the size
		size += len(vertices)
		with open(os.path.join(OUT, name + ".bin"), "wb") as f:
			f.write(vertices)
	temporary = os.path.join(OUT, name + ".tmp")
	with open(temporary, "w") as f:
		json.dump(atlas, f, separators=(",", ":"))
	os.replace(temporary, os.path.join(OUT, name + ".json"))
	return size

def convert(job, raw):
	"""Returns the line for report.json."""
	started = time.time()
	folder = os.path.join(raw, job.name)
	scale, step = (HUGE_SCALE, HUGE_STEP) if job.huge else (1, 1)
	report = {"name": job.name, "notes": []}

	def as_frames(step=step, scale=scale):
		report["notes"] += java("RenderSwf", job.name, raw, 999, step, scale, "unit" if job.unit else "building")
		return pack_frames(folder, job.unit, scale, step)

	def as_rig(offsets=None):
		report["notes"] += java("RigSwf", job.name, raw, 999, scale)
		return pack_rig(folder, offsets, None if job.unit else MAX_EXTRA)

	def as_building():
		"""Pictures, or None if they would not even fit in the memory of this computer. And how to place its parts."""
		report["notes"] += java("RenderSwf", job.name, raw, 999, step, scale, "building")
		with open(os.path.join(folder, "frames.txt")) as f:
			lines = [list(map(int, line.split())) for line in f.read().splitlines()[1:]]
		first, size = {}, 0
		for state, _, x, y, w, h in lines:
			size += w * h * 4
			if w and state < 1000:
				first.setdefault(state, [0, 0, 0, w, h, x, y])
		offsets = [building_offset([first.get(state)], scale) for state in range(max((line[0] for line in lines if line[0] < 1000), default=0) + 1)]
		has_variants = any(line[0] >= 1000 for line in lines)
		return pack_frames(folder, False, scale, step) if has_variants or size <= MAX_MEMORY else None, not has_variants and offsets

	rig = frames = None
	try:
		if job.huge:
			rig = as_rig()
			if rig is None:
				frames = as_frames()
		else:
			if job.unit:
				frames = as_frames()
			else:
				frames, offsets = as_building()
				if offsets and (frames is None or frames[3] > MAX_EXTRA):
					# the client does not know the size of the whole picture, so the parts are already where they are on the map
					rig = as_rig(offsets)
					if rig and texture_bytes(rig[1]) > MAX_EXTRA * 1.5:
						rig = None
			for smaller_step, smaller_scale in () if job.unit or rig else SMALLER:
				if frames and frames[3] <= MAX_EXTRA:
					break
				if frames and frames[3] * smaller_scale ** 2 / smaller_step <= MAX_EXTRA * 1.1 or smaller_step == SMALLER[-1][0]:
					frames = as_frames(smaller_step, smaller_scale)
					report["notes"].append(f"every {smaller_step}. frame at {smaller_scale:.0%} size")
					break
			if job.unit and frames[2] > RIG_FROM:
				rig = as_rig()
		if rig:
			report["different"], report["state"] = rig[4]
			report["detail"] = round(rig[5], 2)
			first, last = max(rig[0]["groups"][1:], key=lambda g: texture_bytes(rig[1][g[0]:g[1]]), default=(0, 0))
			report["largest"] = texture_bytes(rig[1][first:last])
		if rig and frames and frames[2] < rig[3]:
			rig = None
		if rig:
			atlas, sheets, vertices, core, _, _ = rig
		else:
			(atlas, sheets, core, report["largest"]), vertices = frames, None
		report.update(kind=atlas["kind"], pages=len(sheets), core=core, all=texture_bytes(sheets), file=write(job.name, atlas, sheets, vertices))
	except Exception as e:
		report["error"] = f"{type(e).__name__}: {e}"
	finally:
		shutil.rmtree(folder, ignore_errors=True)
	report["notes"] = sorted(set(report["notes"]))
	report["peak"] = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss // 1024	# MB, largest Java process of this worker so far
	report["seconds"] = round(time.time() - started, 1)
	return report

def is_done(name):
	try:
		with open(os.path.join(OUT, name + ".json")) as f:
			return json.load(f).get("version") == VERSION
	except (OSError, ValueError):
		return False

def describe(r):
	if "error" in r:
		return f"{r['name']:32s} FAILED {r['error'][:300]}"
	line = f"{r['name']:32s} {r['kind']:6s} pages {r['pages']:3d}  file {r['file'] / 1e6:5.2f} MB  memory {r['core'] / 1e6:5.1f} MB, all {r['all'] / 1e6:5.1f} MB  {r['seconds']:5.0f} s"
	if "different" in r:
		line += f"  different {r['different']}%"
	line += f"  largest extra {r['largest'] / 1e6:.1f} MB"
	return line + "".join(f"\n	NOTE {note}" for note in r["notes"])

def main():
	parser = argparse.ArgumentParser()
	parser.add_argument("names", nargs="*")
	parser.add_argument("--saves", action="store_true")
	parser.add_argument("--all", action="store_true")
	parser.add_argument("--jobs", type=int, default=max(1, (os.cpu_count() or 2) // 2))
	parser.add_argument("--force", action="store_true", help="convert again what is already there")
	parser.add_argument("--write-list", metavar="FILE", help="only write what has to be known about the items, for bundle.sh")
	args = parser.parse_args()

	items = load_config()
	if args.write_list:
		with open(args.write_list, "w") as f:
			json.dump({id: {key: item[key] for key in ("img_name", "type", "size")} for id, item in items.items() if "img_name" in item}, f)
		return 0
	by_name = {item["img_name"]: item for item in items.values()}
	names = set(args.names)
	if args.saves:
		names.update(items[i]["img_name"] for i in used_in_saves() if i in items)
	if args.all:
		names.update(by_name)
	os.makedirs(OUT, exist_ok=True)
	jobs, missing = [], []
	for name in names:
		path = os.path.join(SPRITES, name + ".swf")
		if not os.path.exists(path) or not os.path.getsize(path):
			missing.append(name)
		elif args.force or not is_done(name):
			unit = by_name[name]["type"] == "u"
			jobs.append(Job(name, unit, unit and by_name[name]["size"] == "2"))
	# the slowest first, so that not a single one is left at the end
	jobs.sort(key=lambda job: (not job.huge, not job.unit, -os.path.getsize(os.path.join(SPRITES, job.name + ".swf"))))
	print(f"{len(jobs)} to convert, {len(names) - len(jobs) - len(missing)} already done, {len(missing)} without a file", flush=True)

	report_path = os.path.join(OUT, "report.json")
	try:
		with open(report_path) as f:
			reports = json.load(f)
	except (OSError, ValueError):
		reports = {}
	failed = 0
	raw = tempfile.mkdtemp(prefix="se_convert_")
	try:
		with ProcessPoolExecutor(args.jobs) as pool:
			running = {pool.submit(convert, job, raw): job for job in jobs}
			for number, future in enumerate(as_completed(running), 1):
				try:
					report = future.result()
				except Exception as e:	# the process died
					report = {"name": running[future].name, "error": repr(e), "notes": []}
				failed += "error" in report
				reports[report["name"]] = report
				print(f"[{number}/{len(jobs)}] {describe(report)}", flush=True)
				with open(report_path + ".tmp", "w") as f:
					json.dump(reports, f, indent="\t", sort_keys=True)
				os.replace(report_path + ".tmp", report_path)
	finally:
		shutil.rmtree(raw, ignore_errors=True)
	print(f"{len(jobs) - failed} converted, {failed} failed")
	failed += small.update(args.jobs) + figures.update(args.jobs)
	return 1 if failed else 0

if __name__ == "__main__":
	sys.exit(main())
