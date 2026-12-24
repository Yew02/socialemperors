"""
Read-only server for the web client prototype: http://127.0.0.1:5051/

It runs next to the game server and never writes to the saves.
"""
import glob
import json
import os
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
		kinds[int(item_id)] = {
			"name": item["name"],
			"image": item["img_name"],
			"unit": item["type"] == "u",
			"width": int(item["width"]),
			"height": int(item["height"]),
			"velocity": int(item["velocity"]),
		}
	return {"level": town["level"], "items": placed, "kinds": kinds}

@app.route("/village.json")
def village_json():
	paths = sorted(glob.glob(os.path.join(SAVES, "*.save.json")), key=os.path.getmtime)
	if not paths:
		abort(404)
	with open(paths[-1], encoding="utf-8") as f:
		return jsonify(village(json.load(f)))

@app.route("/")
def index():
	return send_from_directory(HERE, "index.html")

@app.route("/<any(js, vendor, atlas):folder>/<path:path>")
def files(folder, path):
	return send_from_directory(os.path.join(HERE, folder), path, max_age=0)

if __name__ == "__main__":
	load_items()
	app.run(host="127.0.0.1", port=5051, threaded=True)
