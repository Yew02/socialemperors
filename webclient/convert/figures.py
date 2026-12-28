"""
Makes a moving picture of everything that buildings train or the soul mixer makes, for the bubble of the shop and the mixer: the photos in assets/buildingthumbs
only show the head. In the Flash client the unit walks there without leaving its place (InfoButtonOver.previewAnimationLoaded).

	python webclient/convert/figures.py			if something in atlas/ is newer
	python webclient/convert/figures.py --force

convert.py calls this at the end. Writes atlas/figure_<image>.webp
"""
import argparse
import gzip
import json
import math
import os
import sys
from concurrent.futures import ProcessPoolExecutor

from PIL import Image

import convert
import small

LARGEST = 160	# px, a bit more than the size in the bubble
QUALITY = 70
WALKING = 1 * 5 + small.DIRECTION	# state: to the lower right
FPS = 15	# at most

def path_of(name):
	return os.path.join(small.OUT, f"figure_{name}.webp")

def make(name):
	small.SCALE = 1	# in this process only
	with open(os.path.join(small.OUT, name + ".json")) as f:
		atlas = json.load(f)
	sheets, states = small.Sheets(atlas), atlas["states"]
	frames = [frame for frame in (states[WALKING] if len(states) > WALKING else states[-1]) if frame]
	step = max(1, round(atlas["fps"] / FPS))
	if atlas["kind"] == "rig":
		with gzip.open(os.path.join(small.OUT, name + ".bin")) as f:
			vertices = f.read()
		pictures = [small.from_parts(*frame, sheets, vertices) for frame in frames[::step]]
	else:
		pictures = [small.from_frame(frame, sheets, atlas["scale"]) for frame in frames[::step]]
	pictures = [picture for picture in pictures if picture]
	left, top = math.floor(min(x for _, x, _ in pictures)), math.floor(min(y for _, _, y in pictures))
	width, height = math.ceil(max(x + image.width for image, x, _ in pictures)) - left, math.ceil(max(y + image.height for image, _, y in pictures)) - top
	factor = min(1, LARGEST / max(width, height))
	moving = []
	for image, x, y in pictures:
		whole = Image.new("RGBA", (width, height))
		whole.paste(image, (round(x) - left, round(y) - top))
		moving.append(small.resize(whole, round(width * factor), round(height * factor)) if factor < 1 else whole)
	moving[0].save(path_of(name), save_all=True, append_images=moving[1:], duration=round(1000 * step / atlas["fps"]), loop=0,
		quality=QUALITY, alpha_quality=QUALITY, method=4)

def is_done(name):
	return os.path.exists(path_of(name)) and os.path.getmtime(path_of(name)) >= os.path.getmtime(os.path.join(small.OUT, name + ".json"))

def update(jobs=1, force=False):
	"""Returns how many pictures could not be made."""
	items, failed = {int(number): item for number, item in convert.load_config().items()}, 0
	names = {items[int(item["trains"])]["img_name"] for item in items.values() if item["type"] == "b" and int(item["trains"] or 0) in items}
	names |= {item["img_name"] for item in items.values() if item["type"] == "u" and int(item.get("breeding_order") or 0) > 0}
	names = [name for name in sorted(names) if os.path.exists(os.path.join(small.OUT, name + ".json")) and (force or not is_done(name))]
	if not names:
		return 0
	with ProcessPoolExecutor(jobs) as pool:
		for name, future in {name: pool.submit(make, name) for name in names}.items():
			try:
				future.result()
			except Exception as e:
				failed += 1
				print(f"figure of {name}: {type(e).__name__}: {e}", flush=True)
	print(f"figures of {len(names)} units, {failed} failed")
	return failed

def main():
	parser = argparse.ArgumentParser()
	parser.add_argument("--jobs", type=int, default=max(1, (os.cpu_count() or 2) // 2))
	parser.add_argument("--force", action="store_true")
	args = parser.parse_args()
	return 1 if update(args.jobs, args.force) else 0

if __name__ == "__main__":
	sys.exit(main())
