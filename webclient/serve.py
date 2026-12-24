"""
Read-only server for the web client: http://127.0.0.1:5051/

	/				the newest village (needs `npm run build`)
	/late/			a made up village with 200 kinds of units, to test the memory
	/prototype.html	the first prototype

It runs next to the game server and never writes to the saves.
"""
import glob
import json
import os
import random
import sys

from flask import Flask, abort, jsonify, send_from_directory

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
SAVES = os.path.join(REPO, "saves")

app = Flask(__name__, static_folder=None)
items = {}

def load_items():
	sys.path.insert(0, REPO)
	os.chdir(REPO)
	from get_game_config import get_game_config
	for item in get_game_config()["items"]:
		items[int(item["id"])] = item

def village(save):
	"""The parts of a save the client needs to draw the main town."""
	town = save["maps"][0]
	placed, kinds = [], {}
	for item_id, x, y, orientation, *_ in town["items"]:
		item = items.get(int(item_id))
		if item is None:
			continue
		placed.append([int(item_id), int(x), int(y), int(orientation)])
		kinds[int(item_id)] = describe(item)
	return {"level": town["level"], "items": placed, "kinds": kinds}

def describe(item):
	return {
		"name": item["name"],
		"image": item["img_name"],
		"unit": item["type"] == "u",
		"width": int(item["width"]),
		"height": int(item["height"]),
		"velocity": int(item["velocity"]),
	}

def late_village(has_atlas, units=200, buildings=100, each=3):
	"""What a player could have after years: many kinds, all over the map. The same every time."""
	chance = random.Random(1)
	found = {"u": {}, "b": {}}	# one item for every picture
	for item_id, item in sorted(items.items()):
		if item["type"] in found and has_atlas(item["img_name"]):
			found[item["type"]].setdefault(item["img_name"], item_id)
	chosen = []
	for kind, count in (("u", units), ("b", buildings)):
		ids = sorted(found[kind].values())
		chosen += chance.sample(ids, min(count, len(ids)))
	placed = [[item_id, chance.randrange(5, 95), chance.randrange(5, 95), 0] for item_id in chosen for _ in range(each)]
	return {"level": 100, "items": placed, "kinds": {item_id: describe(items[item_id]) for item_id in chosen}}

@app.route("/late/village.json")
def late_village_json():
	return jsonify(late_village(lambda image: os.path.exists(os.path.join(HERE, "atlas", image + ".json"))))

@app.route("/village.json")
def village_json():
	paths = sorted(glob.glob(os.path.join(SAVES, "*.save.json")), key=os.path.getmtime)
	if not paths:
		abort(404)
	with open(paths[-1], encoding="utf-8") as f:
		return jsonify(village(json.load(f)))

@app.route("/")
@app.route("/late/")
def index():
	if not os.path.exists(os.path.join(HERE, "dist", "index.html")):
		return "The web client is not built yet: run `npm install` and `npm run build` in webclient/", 503
	return send_from_directory(os.path.join(HERE, "dist"), "index.html", max_age=0)

@app.route("/assets/<path:path>")
@app.route("/late/assets/<path:path>")
def built(path):
	return send_from_directory(os.path.join(HERE, "dist", "assets"), path)

@app.route("/prototype.html")
def prototype():
	return send_from_directory(HERE, "prototype.html")

@app.route("/<any(js, vendor, atlas):folder>/<path:path>")
@app.route("/late/<any(atlas):folder>/<path:path>")
def files(folder, path):
	return send_from_directory(os.path.join(HERE, folder), path, max_age=0)

if __name__ == "__main__":
	load_items()
	app.run(host="127.0.0.1", port=5051, threaded=True)
