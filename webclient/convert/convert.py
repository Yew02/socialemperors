"""
Converts the SWF graphics of buildings and units to texture atlases (WebP + JSON) for the web client prototype.

	python webclient/convert/convert.py --saves			everything placed or stored in the villages in saves/
	python webclient/convert/convert.py trol1 casa1		only these

Drawing is done by JPEXS (see RenderSwf.java), this removes duplicated frames and packs the rest.
SE_CONVERT_TOOLS is the folder with jdk/, ffdec/ (ffdec_lib release) and classes/ (compiled RenderSwf).
"""
import argparse
import glob
import hashlib
import json
import os
import shutil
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

PAGE = 4096		# every GPU supports textures of this size
STEP = 2		# keep 1 of 2 frames: 12 - 15 per second
HUGE_STEP = 3
UNIT_STATES = 15	# idle, walk and attack in 5 directions, the other 3 are mirrored
BUILDING_STATES = 2
HUGE_SCALE = 0.6	# "size 2" units (dragons, colossi) are 600 px tall, the game shows them at 70% zoom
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

def render(job, raw):
	name, states, scale, step, kind = job
	command = [os.path.join(TOOLS, "jdk", "bin", "java"), "-Xmx800m", "-Djava.awt.headless=true",
		"-cp", os.path.join(TOOLS, "classes") + os.pathsep + os.path.join(TOOLS, "ffdec", "*"), "RenderSwf",
		raw, str(states), str(step), str(scale), kind, os.path.join(SPRITES, name + ".swf")]
	result = subprocess.run(command, capture_output=True, text=True)
	if "ERROR" in result.stdout or not os.path.exists(os.path.join(raw, name, "frames.txt")):
		raise RuntimeError(f"{name}: {result.stdout[-300:]} {result.stderr[-300:]}")
	for line in result.stdout.splitlines():
		if line.startswith("NOTE"):
			print(line)

def place(sizes):
	"""Shelf packing. Returns [(page, x, y)] and the size of every page."""
	order = sorted(range(len(sizes)), key=lambda i: -sizes[i][1])
	area = sum((w + 2) * (h + 2) for w, h in sizes)
	width = min(PAGE, max(max(w for w, h in sizes) + 2, int(area ** 0.5 * 1.05)))
	spots, pages = [None] * len(sizes), []
	page = x = y = shelf = 0
	used = [0, 0]
	for i in order:
		w, h = sizes[i][0] + 2, sizes[i][1] + 2	# 2 px gap, so neighbours do not bleed in when scaled
		if x + w > width:
			x, y, shelf = 0, y + shelf, 0
		if y + h > PAGE:
			pages.append(tuple(used))
			page, x, y, shelf, used = page + 1, 0, 0, 0, [0, 0]
		spots[i] = (page, x, y)
		x, shelf = x + w, max(shelf, h)
		used = [max(used[0], x), max(used[1], y + shelf)]
	pages.append(tuple(used))
	return spots, pages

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

def main():
	parser = argparse.ArgumentParser()
	parser.add_argument("names", nargs="*")
	parser.add_argument("--saves", action="store_true")
	parser.add_argument("--jobs", type=int, default=4)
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
		huge = unit and item["size"] == "2"
		jobs.append((name, UNIT_STATES if unit else BUILDING_STATES, HUGE_SCALE if huge else 1.0, HUGE_STEP if huge else STEP, "unit" if unit else "building"))

	raw = tempfile.mkdtemp(prefix="se_convert_")
	failed = memory = size = 0
	def work(job):
		try:
			render(job, raw)
			return pack(job, raw)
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
				total, unique, ram, disk = result
				memory, size = memory + ram[0], size + disk
				print(f"{job[0]:32s} frames {total:4d} unique {unique:4d}  file {disk / 1e6:5.2f} MB  decoded per animation " + " ".join(f"{r / 1e6:.1f}" for r in ram) + " MB", flush=True)
	finally:
		shutil.rmtree(raw, ignore_errors=True)
	print(f"{len(jobs) - failed} converted, {failed} failed, files {size / 1e6:.1f} MB, decoded {memory / 1e6:.0f} MB (first animation only)")
	return 1 if failed else 0

if __name__ == "__main__":
	sys.exit(main())
