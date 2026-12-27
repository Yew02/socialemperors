"""
Reads the data of the quest islands from the decompiled ActionScript (see skills.py) and writes api/island_data.py.

	python webclient/convert/islands.py <folder of the .as files>

What happens on an island is in the methods of its class and written by hand: api/islands.py.
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(REPO, "api", "island_data.py")
TERRAINS = {"DESIERTO": "desert", "HIELO": "ice", "MINERAL": "mineral", "SELVA": "jungle", "MAR": "sea", "CLOUD": "clouds", "EXPANDABLE": "grass"}
PAGE_WIDTH = 723	# PopupQuestsManager
PLAYABLE = ("100000006", "100000007", "100000008", "100000012")

def main(folder):
	def read(*path):
		with open(os.path.join(folder, *path), encoding="utf-8") as f:
			return f.read()
	constants = dict(re.findall(r'const (\w+):\w+ = "?([-\w.]+)"?;', read("core", "Constants.as")))
	number = lambda name: int(constants[name.removeprefix("Constants.")])

	sources = {}	# class -> (source, class above it)
	for name in os.listdir(os.path.join(folder, "quest")):
		if name.endswith(".as"):
			source = read("quest", name)
			sources[name[:-3]] = source, (re.search(r"class \w+ extends (\w+)", source) or [None, None])[1]

	def method(name, wanted):
		"""The method of the class, or of the next one above that has it."""
		while name in sources:
			source, above = sources[name]
			found = re.search(r"function " + wanted + r"\(.*?\n      \}", source, re.S)
			if found:
				return found[0]
			name = above
		return ""

	def ground(name):
		while name in sources:
			source, above = sources[name]
			found = re.findall(r"\barr(?::Array)? = \[([\d,]+)\]", source)
			if found:
				return [int(piece) for piece in found[-1].split(",")]
			name = above
		return None

	manager = read("popups", "PopupQuestsManager.as")
	places = [(eval(x.replace("PAGE_WIDTH", str(PAGE_WIDTH))), int(y))	# only digits, + and *
		for x, y in re.findall(r"\[([\d+* ]*(?:PAGE_WIDTH)?[\d+* ]*),(\d+)\]", re.search(r"buttonCoords:Array = \[(.*?)\];", manager)[1])]
	names = {quest: number(kind) for quest, kind in re.findall(r'"(\d+)":(Constants\.\w+)', re.search(r"questIdConversor:Object = \{(.*?)\};", manager, re.S)[1])}

	loading, texts = read("popups", "PopupLoadingQuest.as"), {}
	literals = dict(re.findall(r"const (\w+):\w+ = (\d+);", read("core", "Language.as")))
	for quest, body in re.findall(r"currentFriend == Constants\.(\w+)\)\s*\{(.*?)\n         \}", loading, re.S):
		text = re.search(r"desc1,Language\.getLiteral\(Language\.(\w+)", body)
		if text:
			texts[constants[quest]] = int(literals[text[1]])

	islands = {}
	for tag, name in re.findall(r"== Constants\.(\w+)\)\s*\{\s*(?:sQuestName = [^\n]*\s*)?currentQuest = new (\w+)\(", read("quest", "Quest.as")):
		quest, terrain, start = constants.get(tag), re.search(r"ID_LAND_(\w+)", method(name, "getTerrainTileId")), method(name, "getInitTile")
		start = [int(value) for value in re.findall(r'"t[xy]":(\d+)', start)]
		pieces = ground(name)
		if not (quest and quest.isdigit() and terrain and len(start) == 2 and pieces):
			print("Left out:", tag, name)
			continue
		guests = [(number(kind), int(count)) for kind, count in re.findall(r"\[(Constants\.\w+),(\d+)\]", method(name, "getFreeUnits"))]
		islands[quest] = {"tag": tag, "class": name, "name": names.get(quest), "text": texts.get(quest), "terrain": TERRAINS[terrain[1]], "ground": pieces, "start": tuple(start), "guests": guests}
	with open(OUT, "w") as f:
		f.write('"""Made by webclient/convert/islands.py from the Flash client, do not edit."""\n\n')
		f.write("# number of the quest: its data. name: item with the name of the island; text: literal; ground: frames of 5 x 5 pieces, 5: sea\nISLANDS = {\n")
		f.writelines(f"\t{quest!r}: {island!r},\n" for quest, island in islands.items())
		f.write(f"}}\n\n# those of which api/islands.py has the rules\nPLAYABLE = {PLAYABLE!r}\n\n# On the map of the islands, in the order of ISLE_ORDER. A page is {PAGE_WIDTH} wide.\nPLACES = {places!r}\n# number of the quest: item with the name of the island\nNAMES = {names!r}\n")
	print(len(islands), "islands,", len(places), "places")

if __name__ == "__main__":
	main(sys.argv[1])
