"""
Read-only server for the web client: http://127.0.0.1:5051/

	/				the villages in saves/ (needs `npm run build`)
	/late/			a made up village with 200 kinds of units, to test the memory
	/prototype.html	the first prototype

It runs next to the game server and never writes to the saves. It has the same API as the game server, see API.md, but
refuses every command.
"""
import glob
import json
import os
import random
import sys
import time

from flask import Flask, abort, request, send_from_directory

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
SAVES = os.path.join(REPO, "saves")

sys.path.insert(0, REPO)
os.chdir(REPO)	# the game config is read from the working directory
from api import describe, files, magic, rules
from api.village import Village
from get_game_config import get_game_config

app = Flask(__name__, static_folder=None)

# villages -------------------------------------------------------------------------------------------------------------

def read_saves():
	"""From the disk every time, the game server changes them."""
	saves = []
	for path in glob.glob(os.path.join(SAVES, "*.save.json")):
		try:
			with open(path, encoding="utf-8") as f:
				saves.append(json.load(f))
		except (OSError, ValueError):
			print(f"Can not read {path}")
	return describe.newest_first(saves)

def find_save(player):
	for save in read_saves():
		if player in ("", str(save["playerInfo"]["pid"])):
			return save
	abort(404)

def late_village(items, has_atlas, units=200, buildings=100, each=3):
	"""What a player could have after years: many kinds, all over the map. The same every time."""
	chance = random.Random(1)
	found = {"u": {}, "b": {}}	# one item for every picture
	for item in sorted(items, key=lambda item: int(item["id"])):
		if item["type"] in found and has_atlas(item["img_name"]):
			found[item["type"]].setdefault(item["img_name"], item)
	chosen = []
	for kind, count in (("u", units), ("b", buildings)):
		kinds = sorted(found[kind].values(), key=lambda item: int(item["id"]))
		chosen += chance.sample(kinds, min(count, len(kinds)))
	return {
		"player": {"id": "late", "name": "Late game"},
		"readOnly": True,
		"level": 100,
		"xp": 0,
		"levelStart": 0,
		"nextLevel": None,
		"resources": dict.fromkeys(rules.RESOURCES.values(), 0),
		"population": {"used": 0, "limit": 0},
		"training": {},
		"storage": [],
		"unitStorage": None,
		"landOffer": None,
		"market": None,
		"goals": [],
		"daily": None,
		"dragons": None,
		"monsters": None,
		"quest": None,
		"magic": {"mana": 0, "learned": {}},
		"spellbook": magic.book(),
		"towns": {"current": 0, "list": [{"race": "humans", "level": 100}], "offer": None},
		"island": None,
		"time": int(time.time()),
		"land": [{"x": 0, "y": 0, "width": rules.MAP_SIZE, "height": rules.MAP_SIZE}],
		"items": [{"kind": int(item["id"]), "x": chance.randrange(5, 95), "y": chance.randrange(5, 95), "orientation": 0, "ready": None, "own": True, "activity": None}
			for item in chosen for _ in range(each)],
		"kinds": describe.kinds([item["id"] for item in chosen], "h"),
	}

# api ------------------------------------------------------------------------------------------------------------------

def requested_player():
	body = request.get_json(force=True, silent=True)
	player = body.get("player", "") if type(body) is dict else None
	return player if type(player) is str else abort(400)

@app.errorhandler(404)
def not_found(error):
	return {"error": "noVillage" if request.path.endswith(("/open", "/catalog")) else "notFound"}, 404

@app.route("/api/players")
def players():
	return describe.players(read_saves())

@app.route("/late/api/players")
def late_players():
	return {"players": [{"id": "late", "name": "Late game", "level": 100}]}

@app.route("/api/open", methods=["POST"])
def open_village():
	return {"session": "", "village": describe.village(Village(find_save(requested_player()), int(time.time())), read_only=True)}

@app.route("/late/api/open", methods=["POST"])
def open_late_village():
	has_atlas = lambda image: os.path.exists(os.path.join(HERE, "atlas", image + ".json"))
	return {"session": "", "village": late_village(get_game_config()["items"], has_atlas)}

@app.route("/api/catalog")
def catalog():
	save = find_save(request.args.get("player", ""))
	return describe.catalog(save, save["maps"][0], int(time.time()))

@app.route("/late/api/catalog")
def late_catalog():
	return {"entries": [], "packs": [], "offers": [], "kinds": {}}

@app.route("/api/command", methods=["POST"])
@app.route("/late/api/command", methods=["POST"])
def command():
	return {"ok": False, "time": int(time.time()), "reason": "readOnly"}

@app.route("/api/thumbs/<image>.jpg")
@app.route("/late/api/thumbs/<image>.jpg")
def thumbnail(image):
	return files.thumbnail(image)

@app.route("/api/pictures/<name>")
@app.route("/late/api/pictures/<name>")
def picture(name):
	return files.picture(name)

# pages ----------------------------------------------------------------------------------------------------------------

@app.route("/")
@app.route("/late/")
def index():
	return files.page()

@app.route("/assets/<path:path>")
@app.route("/late/assets/<path:path>")
def built(path):
	return files.built(path)

@app.route("/atlas/<path:path>")
@app.route("/late/atlas/<path:path>")
def atlas(path):
	return files.atlas(path)

@app.route("/prototype.html")
def prototype():
	return send_from_directory(HERE, "prototype.html")

@app.route("/village.json")
def prototype_village():
	"""Older format, only for the prototype."""
	village = describe.village(Village(find_save(""), int(time.time())), read_only=True)
	return {
		"level": village["level"],
		"items": [[item["kind"], item["x"], item["y"], item["orientation"]] for item in village["items"]],
		"kinds": village["kinds"],
	}

@app.route("/<any(js, vendor):folder>/<path:path>")
def prototype_files(folder, path):
	return send_from_directory(os.path.join(HERE, folder), path, max_age=0)

if __name__ == "__main__":
	app.run(host="127.0.0.1", port=5051, threaded=True)
