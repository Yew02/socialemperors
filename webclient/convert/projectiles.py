"""
Takes the pictures of what flies in a fight (arrows, rocks, beams), of burning buildings and of special attacks out of the SWF files of the
Flash client, and writes src/render/original/projectiles.json with its pages.

	python webclient/convert/projectiles.py

Only needed after something here was changed: the results are part of the source code of the client. The Flash client loads
assets/fx/p.<name>.swf when it needs it (Projectiles.loadAsset), the fire is the symbol FireMC of the main SWF.
Uses the same tools as convert.py. Takes about 5 minutes; with the argument "spells" only the last page is made.

There are four pages: what normal units use, the rest, which is mostly from dragons and other special units, what
special attacks look like at the place where they hit and on the units that they hit, and the spells of the spellbook.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
SWF = os.path.join(REPO, "assets", "flash", "SocialEmpires1.4.07sec_fixed.swf")
FX = os.path.join(REPO, "assets", "fx")
OUT = os.path.join(REPO, "webclient", "src", "render", "original")
TOOLS = os.environ.get("SE_CONVERT_TOOLS", os.path.join(os.path.dirname(REPO), "convert-tools"))

COMMON = set("""arrow fireArrow royalArrow largeArrow largeArrowGold goldArrow elfArrow rock boulder cannonBall fireBall axes destral
	hugeFire napalm ink snow lightning chorrito chorrazo poisonSpit lightMiniBeam zombieHead lightBeam lightBall necroFire pumpkin
	crystalBall energyBall spear""".split())
# name: SWF, symbol, state (None: every state is a frame, up to 30)
MAGIC, STATES = os.path.join(REPO, "assets", "swf", "20131010_magicParticles.swf"), os.path.join(REPO, "assets", "swf", "120608_dynamic.swf")
SIGHTS = {
	"magicFire": (MAGIC, "MagicParticleMC", 0), "magicFlames": (MAGIC, "MagicParticleMC", 11),
	"slime": (MAGIC, "MagicParticleMC", 10), "magicStone": (MAGIC, "MagicParticleMC", 2), "magicFireArrow": (MAGIC, "MagicParticleMC", 20), "magicTail": (MAGIC, "MagicParticleMC", 23), "magicBoulder": (MAGIC, "MagicParticleMC", 25),
	"magicCrack": (os.path.join(REPO, "assets", "buildingsprites", "magic_crack.swf"), "magic_crack", None),
	"burning": (STATES, "FireUnitMC", 0), "poisoned": (STATES, "PoisonUnitMC", None), "electrified": (STATES, "ElectricityMC", 0),
	"blastDiamonds": (os.path.join(FX, "b.diamondGrowFromGround.swf"), "b.diamondGrowFromGround", 0),
	"tokenGold": (SWF, "TokenMC", 0), "tokenXp": (SWF, "TokenMC", 1),	# what the dead leave behind
	"blastExplosion": (os.path.join(FX, "b.explosion.swf"), "b.explosion", 0), "blastEnergy": (os.path.join(FX, "b.blueEnergy.swf"), "b.blueEnergy", 0),
}
# those of the special attacks that skills.py has found, by the number of the type
ATTACKS = ""
for name in ("skills", "autos"):
	with open(os.path.join(REPO, "webclient", "src", "game", "original", name + ".json")) as file:
		ATTACKS += file.read()
SIGHTS.update({f"magic{number}": (MAGIC, "MagicParticleMC", int(number) - 1) for number in sorted(set(re.findall(r'"(?:show|storm|drops)":(\d+)', ATTACKS)), key=int)})
# of the spellbook, MagicSpell.loadAsset: name, which frames, only the last ones are repeated
SPELLS = {"spellFire": ("magic_fire", "90"), "spellStone": ("magic_stone", "90"), "spellFrozen": ("magic_frozen", "90"), "spellHeal": ("magic_heal", "90"),
	"spellSummon": ("magic_golem", "90"), "spellPoison": ("magic_poison", "90"), "spellShield": ("magic_shield", "30-90"), "spellEnlarge": ("magic_enlarge", "90"),
	"spellPower": ("magic_full_limit", "90"), "spellHole": ("magic_black_hole", "30-31")}
SPRITES = os.path.join(REPO, "assets", "buildingsprites")
UPRIGHT = {"barril", "violetSkull", "iceWhirlwind", "necroTornado"}	# never turned: EightDirectionProjectile and ZeroRotationProjectile
SIDE = 2	# direction of those that have a picture for each

WIDTH = 2048
PAD = 2
QUALITY = [86, 78, 82, 78]	# of a page
# of a page: most frames of a picture, largest side, largest side of a beam
LIMITS = [(8, 220, 400), (3, 110, 190), (16, 160, 400), (16, 240, 400)]
LARGE = {"magicBoulder": 420}	# largest side: it is small and falls from high above
FIRES = 4

def render(raw, files, states=30, step=1):
	command = [os.path.join(TOOLS, "jdk", "bin", "java"), "-Xmx1500m", "-XX:+UseSerialGC", "-Djava.awt.headless=true",
		"-cp", os.path.join(TOOLS, "classes") + os.pathsep + os.path.join(TOOLS, "ffdec", "*"), "RenderSwf", raw, str(states), str(step), "1", "unit", *files]
	result = subprocess.run(command, capture_output=True, text=True)
	for line in result.stdout.splitlines():
		if line.startswith(("ERROR", "NOTE")):
			print(line)
	if result.returncode:
		sys.exit(result.stderr or "RenderSwf failed")

def read(folder):
	"""Frames per second, and for every state its frames: file, x, y, width, height."""
	with open(os.path.join(folder, "frames.txt")) as f:
		first, *lines = f.read().splitlines()
	states = {}
	for line in lines:
		state, n, *area = map(int, line.split())
		states.setdefault(state, []).append((os.path.join(folder, f"{state}_{n}.png"), *area))
	return float(first.split()[1]), list(states.values())

def choose(states, upright):
	if len(states) == 1:
		return states[0]
	return states[SIDE] if upright and len(states) == 5 else [frames[0] for frames in states]	# or the main timeline is the animation

def picture(name, fps, frames, page):
	"""The entry in the JSON, and its images."""
	most, largest, longest = LIMITS[page]
	largest = LARGE.get(name, largest)
	frames = [frame for frame in frames if frame[3]]
	if not frames:
		return None
	left, top = min(f[1] for f in frames), min(f[2] for f in frames)
	width, height = max(f[1] + f[3] for f in frames) - left, max(f[2] + f[4] for f in frames) - top
	# they begin where the unit is and reach to the target, all others fly with the tip at the origin
	beam = width > 200 and width > 1.3 * height and left > -0.12 * width
	count = min(most, len(frames))
	chosen = [frames[i * len(frames) // count] for i in range(count)]
	scale = min(1, (longest if beam else largest) / max(width, height))
	entry = {"page": page, "fps": round(fps * count / len(frames), 2), "scale": round(scale, 4), "frames": []}
	if beam:
		entry["length"] = left + width
	if name in UPRIGHT:
		entry["upright"] = True
	images = []
	for path, x, y, w, h in chosen:
		with Image.open(path) as png:
			image = png.convert("RGBA")
		if scale < 1:
			# premultiplied, or the colour of transparent pixels gets into the edges
			image = image.convert("RGBa").resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.Resampling.LANCZOS).convert("RGBA")
		images.append((image, round(x * scale), round(y * scale)))
	return entry, images

def pack(pictures):
	"""Puts all images on one page, the highest ones first."""
	items = [(image, x, y, entry["frames"], i) for entry, images in pictures for i, (image, x, y) in enumerate(images)]
	for entry, images in pictures:
		entry["frames"] += [None] * len(images)
	items.sort(key=lambda item: -item[0].height)
	left = top = row = 0
	places = []
	for image, x, y, frames, i in items:
		if left + image.width > WIDTH:
			left, top, row = 0, top + row + PAD, 0
		row = max(row, image.height)
		places.append((image, left, top))
		frames[i] = [left, top, image.width, image.height, x, y]
		left += image.width + PAD
	page = Image.new("RGBA", (WIDTH, top + row))
	for image, x, y in places:
		page.paste(image, (x, y))
	return page

def write(pages, result, sources):
	for name, fps, frames, page in sources:
		made = picture(name, fps, frames, page)
		if not made:
			print("NOTE nothing to see in", name)
			continue
		result[name] = made[0]
		pages[page].append(made)
	for number, pictures in enumerate(pages):
		if not pictures:
			continue
		path = os.path.join(OUT, f"projectiles{number or ''}.webp")
		page = pack(pictures)
		page.save(path, "WEBP", method=6, quality=QUALITY[number], alpha_quality=90)
		print(f"{path}: {page.width} x {page.height}, {len(pictures)} pictures, {os.path.getsize(path) / 1000:.0f} KB")
	with open(os.path.join(OUT, "projectiles.json"), "w") as f:
		f.write("{\n" + ",\n".join(f"\t{json.dumps(name)}: {json.dumps(entry, separators=(',', ':'))}" for name, entry in result.items()) + "\n}\n")

def spells(raw):
	def make(entry):
		link = os.path.join(raw, entry[0] + ".swf")
		os.symlink(os.path.join(SPRITES, os.path.basename(link)), link)
		render(raw, [link], entry[1], 3 if entry[0] == "magic_black_hole" else 1)	# this one is slow
	with ThreadPoolExecutor(3) as pool:
		list(pool.map(make, SPELLS.values()))
	for name, (symbol, _) in SPELLS.items():
		fps, states = read(os.path.join(raw, symbol))
		yield name, fps, states[0] if len(states) == 1 else [frames[0] for frames in states], 3

def main():
	if sys.argv[1:] == ["spells"]:
		with open(os.path.join(OUT, "projectiles.json")) as f:
			result = {name: entry for name, entry in json.load(f).items() if entry["page"] != 3}
		with tempfile.TemporaryDirectory() as raw:
			return write([[], [], [], []], result, spells(raw))
	names = sorted(name[2:-4] for name in os.listdir(FX) if name.startswith("p.") and name.endswith(".swf"))
	pages, result = [[], [], [], []], {}
	with tempfile.TemporaryDirectory() as raw:
		fire = os.path.join(raw, "FireMC.swf")	# the name says which symbol it is
		os.symlink(SWF, fire)
		symbols = {os.path.join(raw, symbol + ".swf"): swf for swf, symbol, _ in SIGHTS.values()}
		for link, swf in symbols.items():
			os.symlink(swf, link)
		magic = os.path.join(raw, "MagicParticleMC.swf")	# has a state for every type
		with ThreadPoolExecutor() as pool:
			pool.submit(render, raw, [magic], 100)
			render(raw, [fire, *(link for link in symbols if link != magic), *(os.path.join(FX, f"p.{name}.swf") for name in names)])
		fps, stages = read(os.path.join(raw, "FireMC"))
		sources = [(f"fire{i + 1}", fps, stages[i], 0) for i in range(FIRES)]
		for name in names:
			folder = os.path.join(raw, "p." + name)
			if os.path.exists(os.path.join(folder, "frames.txt")):
				fps, states = read(folder)
				sources.append((name, fps, choose(states, name in UPRIGHT), 0 if name in COMMON else 1))
		for name, (_, symbol, state) in SIGHTS.items():
			fps, states = read(os.path.join(raw, symbol))
			sources.append((name, fps, [frames[0] for frames in states] if state is None else states[min(state, len(states) - 1)], 2))
		sources += spells(raw)
		write(pages, result, sources)
	print("Without a picture:", " ".join(sorted(COMMON - set(result))) or "none")

if __name__ == "__main__":
	main()
