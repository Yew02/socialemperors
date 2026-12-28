"""
Makes api/pieces.py and the picture of all pieces of collections (popupCollections in the Flash client) from the decompiled client.

	python webclient/convert/pieces.py <folder with the decompiled scripts>
"""
import os
import re
import sys

from PIL import Image, ImageFilter

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

def constants(folder, *names):
	with open(os.path.join(folder, "core", *names)) as file:
		return {name: int(value) for name, value in re.findall(r"static const (\w+):\w+ = (\d+);", file.read())}

def main(folder):
	numbers, texts = constants(folder, "Constants.as"), constants(folder, "Language.as")
	with open(os.path.join(folder, "managers", "CollectableManager.as")) as file:
		source = file.read()
	table = re.search(r"arCollections:Array = \[(.*?)\]\]\];", re.sub(r"\n\s*", "", source), re.S)[1] + "]]"
	head, rest = table.split("],", 1)
	names = [texts[name] for name in re.findall(r"Language\.(\w+)", head)]
	collections = re.findall(r"\[Constants\.(\w+),(.*?)\]\](?:,(?=\[Constants)|$)", rest)
	assert len(collections) == len(names) == 23, (len(collections), len(names))
	sources = {name: int(value) for name, value in re.findall(r"static var SOURCE_(\w+):uint = (\d+)", source)}
	rates = {"EPIC": 0, "RARE": 1, "UNCOMMON": 2}
	lines = []
	for number, (name, (reward, pieces)) in enumerate(zip(names, collections), 1):
		pieces = re.findall(r"Language\.(\w+),SOURCE_(\w+),DROP_POS_(\w+)", pieces)
		assert len(pieces) == 5, number
		found = ", ".join(f"({texts[text]}, {sources[where]}, {rates[rate]})" for text, where, rate in pieces)
		lines.append(f"\t{number}: ({name}, {numbers[reward]}, [{found}]),\n")
	with open(os.path.join(REPO, "api", "pieces.py"), "w") as file:
		file.write("# Collections of pieces that are found. Made by webclient/convert/pieces.py from CollectableManager.arCollections.\n"
			"# number: (text, kind that is the reward, [(text, where: SOURCE_... of the original, 0 epic - 1 rare - 2 uncommon)])\n"
			"PIECES = {\n" + "".join(lines) + "}\n")
	sheet = Image.open(os.path.join(REPO, "assets", "images_new", "collectibles_new.png")).convert("RGBA")
	# the GlowFilter of Token: a white line around each, inside of its 60 x 60 px
	result = Image.new("RGBA", sheet.size)
	for x in range(0, sheet.width, 60):
		for y in range(0, sheet.height, 60):
			piece = sheet.crop((x, y, x + 60, y + 60))
			line = Image.new("RGBA", piece.size, "white")
			line.putalpha(piece.getchannel("A").point(lambda alpha: 255 if alpha > 100 else 0).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(0.6)))
			line.alpha_composite(piece)
			result.paste(line, (x, y))
	result.save(os.path.join(REPO, "webclient", "src", "ui", "original", "pieces.webp"), quality=85, method=6)
	# one more line on the map: five of the six materials for the Hell's Forge, the sixth is never found
	result = result.crop((0, 0, sheet.width, sheet.height + 60))
	for number in range(5):
		with Image.open(os.path.join(REPO, "assets", "externalized", "IslandForge", f"{number + 1}.png")) as material:
			material = material.convert("RGBA").resize((60, 60), Image.LANCZOS)
			result.paste(material, (60 * number, sheet.height))
	result.save(os.path.join(REPO, "webclient", "src", "render", "original", "pieces.webp"), quality=85, method=6)
	# the treasure map, for the menu
	result.crop((180, 60, 240, 120)).resize((90, 90), Image.LANCZOS).save(os.path.join(REPO, "webclient", "src", "ui", "original", "menu-pieces.webp"), quality=85, method=6)

main(sys.argv[1])
