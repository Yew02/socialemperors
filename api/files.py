"""The files of the web client, for server.py and webclient/serve.py."""
import os

from flask import abort, request, send_from_directory

from get_game_config import get_game_config

_REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEBCLIENT = os.path.join(_REPO, "webclient")
DIST = os.path.join(WEBCLIENT, "dist")
THUMBS = os.path.join(_REPO, "assets", "buildingthumbs")
_GOALS = os.path.join(_REPO, "assets", "images_new")
_PACKS = os.path.join(_REPO, "assets", "externalized", "UnitPacks", "buttons")
_RECRUITS = os.path.join(_REPO, "assets", "externalized", "Recruitment")
_DAILY = os.path.join(_REPO, "assets", "externalized", "DailyBonus", "imgs")

# send_from_directory answers 404 if a path leaves the folder

def page():
	if not os.path.exists(os.path.join(DIST, "index.html")):
		return "The web client is not built yet: run `npm install` and `npm run build` in webclient/", 503
	return send_from_directory(DIST, "index.html", max_age=0)

def built(path):
	return send_from_directory(os.path.join(DIST, "assets"), path)

def atlas(path):
	response = send_from_directory(os.path.join(WEBCLIENT, "atlas"), path, max_age=0)
	if path.endswith(".bin") and "gzip" in request.accept_encodings and response.status_code == 200:
		# the files are gzip already: browsers unpack it in the background, without stopping the game
		response.headers["Content-Encoding"] = "gzip"
		response.vary.add("Accept-Encoding")
	return response

def thumbnail(image):
	"""Some of the pictures are PNG, the web client always asks for .jpg."""
	name = image + ".jpg"
	if not os.path.exists(os.path.join(THUMBS, name)):
		name = image + ".png"
	return send_from_directory(THUMBS, name, max_age=24 * 3600)

_pictures = {}	# name -> folder

def picture(name):
	"""Of goals, people, packs, daily rewards and quests. Only names that are known."""
	if not _pictures:
		config = get_game_config()
		_pictures.update({str(goal[key]): _GOALS for goal in config["goals"] for key in ("image", "characters")})
		_pictures.update({name: _GOALS for name in os.listdir(_GOALS) if name.startswith(("quest_", "quests_manager_img_", "quests_island_manager_img_", "SURVIVAL_", "magic_", "prev_magic_")) and name.endswith(".jpg")})
		_pictures.update(dict.fromkeys(("TESORO.jpg", "mago_altar.png", "ataque_ganado.jpg", "ataque_perdido.jpg", "aldeana-regalos.png", "townHuman.png", "townTroll.png", "thumbrey.jpg",	# islands, towns
			"jaulaanimal_SCREEN.jpg", "prisontroll.png", "estatuaesqueletopopup.jpg"), _GOALS))	# quests of trolls
		_pictures.update({str(pack["img"]): _PACKS for pack in config["unit_packs"]})
		_pictures.update({str(day["img"]): _DAILY for day in config["daily_bonus"]})
		_pictures.update(dict.fromkeys(("CESPED.jpg", "DESIERTO.jpg", "NIEVE.jpg", "MINERAL.jpg", "SELVA.jpg", "nubes.jpg"), _GOALS))	# weather machine
		_pictures["470_maravilla_popup.jpg"] = os.path.join(_GOALS, "en")
		_pictures.update({name: THUMBS for name in os.listdir(THUMBS) if name.endswith(("_altar.png", "_training.png"))})	# heroes, dragon riders
		_pictures.update({f"recruit-{prize['img']}": _RECRUITS for prize in config["recruitment_prices"]})
	if name not in _pictures:
		abort(404)
	return send_from_directory(_pictures[name], name.removeprefix("recruit-"), max_age=24 * 3600)
