"""
Makes a picture of the whole unit for everything that buildings train, for the bubble of the shop: the photos in
assets/buildingthumbs only show the head. The Flash client loads the unit itself there (InfoButtonOver.loadImage).

	python webclient/convert/figures.py			if something in atlas/ is newer
	python webclient/convert/figures.py --force

convert.py calls this at the end. Writes atlas/figure_<image>.webp
"""
import argparse
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import convert
import small

LARGEST = 220	# px, twice the size in the bubble
QUALITY = 80

def path_of(name):
	return os.path.join(small.OUT, f"figure_{name}.webp")

def make(name):
	small.SCALE = 1	# in this process only
	(picture, _, _), = small.make(name, True)
	factor = min(1, LARGEST / max(picture.size))
	if factor < 1:
		picture = small.resize(picture, round(picture.width * factor), round(picture.height * factor))
	picture.save(path_of(name), quality=QUALITY, alpha_quality=QUALITY, method=6)

def is_done(name):
	return os.path.exists(path_of(name)) and os.path.getmtime(path_of(name)) >= os.path.getmtime(os.path.join(small.OUT, name + ".json"))

def update(jobs=1, force=False):
	"""Returns how many pictures could not be made."""
	items, failed = {int(number): item for number, item in convert.load_config().items()}, 0
	names = {items[int(item["trains"])]["img_name"] for item in items.values() if item["type"] == "b" and int(item["trains"] or 0) in items}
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
