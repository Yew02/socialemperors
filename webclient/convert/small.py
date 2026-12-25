"""
Makes a small still picture of everything in atlas/: units from one direction, buildings from every orientation. The web
client shows them until the real pictures are loaded.

	python webclient/convert/small.py			if something in atlas/ is newer
	python webclient/convert/small.py --force

convert.py calls this at the end. The result has the format of an atlas (kind "frames") with one more list:
	small_<n>.webp	many pictures, those with similar numbers in the game are together
	small.json		names[i] is the image whose pictures are in states[i]. They are not an animation: one for every
					orientation. The offset is relative to the thing on the map, also for buildings
"""
import argparse
import glob
import gzip
import hashlib
import json
import math
import os
import struct
import sys
from concurrent.futures import ProcessPoolExecutor

from PIL import Image, ImageChops

import convert

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), "atlas")
INDEX = os.path.join(OUT, "small.json")

VERSION = 3		# of the format, the same as in convert.py
DIRECTION = 3	# down side, the one that units have at first
ORIENTATIONS = 4	# terrain has more, but nobody can build it
SHEET = 2048, 1024	# px
FILL = 0.85	# of a sheet that can be used with pictures of different sizes
SCALE = 0.33		# px per px of the map
PART = struct.Struct("<4f12B")
QUALITY = 65

def resize(image, width, height):
	"""Premultiplied, or the color of clear pixels would be visible at the edges."""
	return image.convert("RGBa").resize((width, height), Image.Resampling.BOX).convert("RGBA")

class Sheets:
	"""The pages of an atlas, opened when needed."""
	def __init__(self, atlas):
		self.names, self.open = atlas["pages"], {}

	def __getitem__(self, page):
		if page not in self.open:
			with Image.open(os.path.join(OUT, self.names[page])) as image:
				self.open[page] = image.convert("RGBA")
		return self.open[page]

def from_frame(frame, sheets, scale):
	"""Returns the picture and its left upper corner, in px of the small picture."""
	page, x, y, w, h, left, top = frame
	factor = SCALE / scale
	image = sheets[page].crop((x, y, x + w, y + h))
	return resize(image, max(1, round(w * factor)), max(1, round(h * factor))), left * factor, top * factor

def colored(image, multiply, add):
	if multiply == (255, 255, 255, 255) and add == (0, 0, 0, 0):
		return image
	return Image.merge("RGBA", [band.point([max(0, min(255, round(value * m / 255 + a))) for value in range(256)])
		for band, m, a in zip(image.split(), multiply, add)])

def blended(image, mode):
	"""The blend modes of the shader in src/render/rig.ts, roughly: here, light can not be added without covering."""
	if mode == 0:
		return image
	light, alpha = image.convert("L"), image.getchannel("A")
	if mode == 2:	# multiply: a shadow
		black = Image.new("L", image.size, 0)
		return Image.merge("RGBA", (black, black, black, ImageChops.multiply(alpha, ImageChops.invert(light))))
	if mode in (1, 3):	# add, screen
		return Image.merge("RGBA", (*image.split()[:3], ImageChops.multiply(alpha, light)))
	return None	# overlay and hard light only change a little

def from_parts(first, count, sheets, vertices):
	"""Puts the parts of a rig together, like the shader. None: nothing to see"""
	parts = []
	for part in range(first, first + count):
		corners = [PART.unpack_from(vertices, (part * 4 + corner) * PART.size) for corner in range(4)]
		parts.append((corners, [(corner[0] * SCALE, corner[1] * SCALE) for corner in corners]))
	points = [point for _, corners in parts for point in corners]
	if not points:
		return None
	left, top = math.floor(min(x for x, _ in points)) - 1, math.floor(min(y for _, y in points)) - 1
	width, height = math.ceil(max(x for x, _ in points)) + 1 - left, math.ceil(max(y for _, y in points)) + 1 - top
	if width * height > 4_000_000:
		return None
	result = Image.new("RGBA", (width, height))
	for corners, ((x0, y0), (x1, y1), _, (x3, y3)) in parts:
		page, mode = corners[0][12:14]
		sheet = sheets[page]
		u, v = corners[0][2] * sheet.width, corners[0][3] * sheet.height
		w, h = round(corners[2][2] * sheet.width - u), round(corners[2][3] * sheet.height - v)
		across, down = math.hypot(x1 - x0, y1 - y0), math.hypot(x3 - x0, y3 - y0)
		if w < 1 or h < 1 or across < 0.1 or down < 0.1:
			continue
		image = sheet.crop((round(u), round(v), round(u) + w, round(v) + h))
		small = max(1, min(w, math.ceil(across))), max(1, min(h, math.ceil(down)))
		if small != (w, h):
			image = resize(image, *small)
			w, h = small
		image = blended(colored(image, corners[0][4:8], corners[0][8:12]), mode)
		if image is None:
			continue
		# from a pixel of the result to one of the part
		ax, ay, bx, by = (x1 - x0) / w, (y1 - y0) / w, (x3 - x0) / h, (y3 - y0) / h
		area = ax * by - ay * bx
		if abs(area) < 1e-6:
			continue
		box = [max(0, math.floor(min(x0, x1, x3, x1 + x3 - x0) - left) - 1), max(0, math.floor(min(y0, y1, y3, y1 + y3 - y0) - top) - 1)]
		size = min(width, math.ceil(max(x0, x1, x3, x1 + x3 - x0) - left) + 1) - box[0], min(height, math.ceil(max(y0, y1, y3, y1 + y3 - y0) - top) + 1) - box[1]
		if min(size) < 1:
			continue
		px, py = box[0] + left - x0, box[1] + top - y0
		inverse = (by / area, -bx / area, (by * px - bx * py) / area, -ay / area, ax / area, (ax * py - ay * px) / area)
		image = image.convert("RGBa").transform(size, Image.Transform.AFFINE, inverse, Image.Resampling.BILINEAR).convert("RGBA")
		result.alpha_composite(image, tuple(box))
	box = result.getbbox()
	if box is None:
		return None
	return result.crop(box), left + box[0], top + box[1]

def make(name, unit):
	"""Returns the pictures and their left upper corners, None: nothing to see"""
	with open(os.path.join(OUT, name + ".json")) as f:
		atlas = json.load(f)
	sheets, states, pictures = Sheets(atlas), atlas["states"], []
	if atlas["kind"] == "rig":
		with gzip.open(os.path.join(OUT, name + ".bin")) as f:
			vertices = f.read()
	for frames in states[min(DIRECTION, len(states) - 1):][:1] if unit else states[:ORIENTATIONS]:
		if atlas["kind"] == "rig":
			pictures.append(from_parts(*frames[0], sheets, vertices) if frames else None)
			continue
		frame = next((frame for frame in frames if frame), None)
		picture = frame and from_frame(frame, sheets, atlas["scale"])
		if picture and not unit:
			x, y = convert.building_offset(frames, atlas["scale"])
			picture = picture[0], picture[1] + x * SCALE, picture[2] + y * SCALE
		pictures.append(picture)
	return pictures

def pack(images):
	"""Returns the place (sheet, x, y) of every picture. What follows each other is on the same sheet, if possible."""
	spots, waiting, sheets = {}, list(range(len(images))), 0
	while waiting:
		page, area, taken = convert.Page(*SHEET), 0, []
		for i in waiting:
			area += (images[i].width + 2) * (images[i].height + 2)
			if taken and area > SHEET[0] * SHEET[1] * FILL:
				break
			taken.append(i)
		for i in sorted(taken, key=lambda i: -images[i].height):
			spot = page.add(images[i].width + 2, images[i].height + 2)
			if spot:
				spots[i] = (sheets, *spot)
		if not any(i in spots for i in taken):
			raise ValueError("a picture is larger than a sheet")
		waiting = [i for i in waiting if i not in spots]
		sheets += 1
	return [spots[i] for i in range(len(images))]

def is_done(names):
	try:
		with open(INDEX) as f:
			index = json.load(f)
		newest = max(os.path.getmtime(os.path.join(OUT, name + ".json")) for name in names)
		return index["version"] == VERSION and index["scale"] == SCALE and set(index["names"]) == set(names) and os.path.getmtime(INDEX) >= newest
	except (OSError, ValueError, KeyError):
		return False

def update(jobs=1, force=False):
	"""Returns how many pictures could not be made."""
	numbers, units = {}, set()
	for number, item in sorted(convert.load_config().items()):
		numbers.setdefault(item["img_name"], number)
		if item["type"] == "u":
			units.add(item["img_name"])
	existing = {os.path.basename(path)[:-5] for path in glob.glob(os.path.join(OUT, "*.json"))}
	names = sorted(existing & set(numbers), key=numbers.get)
	if not names or not force and is_done(names):
		return 0
	made, failed = {}, 0
	with ProcessPoolExecutor(jobs) as pool:
		for name, future in {name: pool.submit(make, name, name in units) for name in names}.items():
			try:
				made[name] = future.result()
			except Exception as e:
				failed += 1
				print(f"small picture of {name}: {type(e).__name__}: {e}", flush=True)
	images, states = [], []	# the same picture only once
	index = {}
	for pictures in made.values():
		frames = []
		for picture in pictures:
			if picture is None:
				frames.append(None)
				continue
			image, left, top = picture
			key = hashlib.sha1(image.tobytes() + str(image.size).encode()).digest()
			if key not in index:
				index[key] = len(images)
				images.append(image)
			frames.append((index[key], round(left, 1), round(top, 1)))
		states.append(frames)
	spots = pack(images)
	sheets = [Image.new("RGBA", SHEET) for _ in range(max((sheet for sheet, _, _ in spots), default=-1) + 1)]
	for image, (sheet, x, y) in zip(images, spots):
		sheets[sheet].paste(image, (x, y))
	for path in glob.glob(os.path.join(OUT, "small_*.webp")):
		if os.path.basename(path)[6:-5].isdigit():
			os.remove(path)
	files, size = [f"small_{number}.webp" for number in range(len(sheets))], 0
	for file, sheet in zip(files, sheets):
		path = os.path.join(OUT, file)
		sheet.crop((0, 0, SHEET[0], sheet.getbbox()[3])).save(path, quality=QUALITY, alpha_quality=QUALITY, method=6)
		size += os.path.getsize(path)
	data = {"kind": "frames", "version": VERSION, "fps": 1, "scale": SCALE, "pages": files, "names": list(made),
		"states": [[frame and [*spots[frame[0]], *images[frame[0]].size, *frame[1:]] for frame in frames] for frames in states]}
	with open(INDEX + ".tmp", "w") as f:
		json.dump(data, f, separators=(",", ":"))
	os.replace(INDEX + ".tmp", INDEX)
	print(f"small pictures of {len(made)}, {failed} failed: {len(files)} files with {size / 1e6:.1f} MB")
	return failed

def main():
	parser = argparse.ArgumentParser()
	parser.add_argument("--jobs", type=int, default=max(1, (os.cpu_count() or 2) // 2))
	parser.add_argument("--force", action="store_true")
	args = parser.parse_args()
	return 1 if update(args.jobs, args.force) else 0

if __name__ == "__main__":
	sys.exit(main())
