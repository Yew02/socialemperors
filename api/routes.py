"""HTTP of the web client: /web/ and /web/api/, see webclient/API.md. Does not use the session cookie of the Flash client."""
import json
import logging
import pickle
from urllib.parse import urlsplit

from flask import Blueprint, request

import sessions
import storage
from daily_bonus import daily_bonus_process
from engine import timestamp_now
from get_game_config import config_refresh

from api import arrivals, commands, control, describe, files, goals, islands, magic, neighbors, pvp, sandbox, towns, visits
from api.village import Village

MAX_BODY = 1024 * 1024

log = logging.getLogger('__main__')

web = Blueprint("web", __name__, url_prefix="/web")

# pages ----------------------------------------------------------------------------------------------------------------

@web.route("/")
def page():
	return files.page()

@web.route("/assets/<path:path>")
def built(path):
	return files.built(path)

@web.route("/atlas/<path:path>")
def atlas(path):
	return files.atlas(path)

@web.route("/api/thumbs/<image>.jpg")
def thumbnail(image):
	return files.thumbnail(image)

@web.route("/api/pictures/<name>")
def picture(name):
	return files.picture(name)

# api ------------------------------------------------------------------------------------------------------------------

@web.before_request
def check_origin():
	"""Other web sites must not play. A browser asks before it sends JSON to another site, and gets no permission."""
	if request.method != "POST":
		return None
	origin = request.headers.get("Origin")
	if origin is not None and urlsplit(origin).netloc != request.host:
		return {"error": "origin"}, 403
	if request.mimetype != "application/json":
		return {"error": "contentType"}, 415
	return None

def _bad_request(message):
	return {"error": "badRequest", "message": message}, 400

def _body():
	"""The JSON object in the request, or None."""
	if request.content_length is None or request.content_length > MAX_BODY:
		return None
	try:
		data = json.loads(request.get_data())
	except (ValueError, RecursionError):
		return None
	return data if type(data) is dict else None

def _find_save(player):
	if player == "":
		saves = describe.newest_first(_saves())
		return saves[0] if saves else None
	return sessions.session(player)

def _saves():
	return [sessions.session(player) for player in sessions.all_saves_userid()]

def _town(save):
	return save["maps"][towns.find(save, request.args.get("town"))]

_NO_VILLAGE = {"error": "noVillage"}, 404

@web.route("/api/players")
def players():
	with storage.lock:
		return describe.players(_saves() + [sessions.session(player) for player in sessions.all_sandbox_userid()])

@web.route("/api/catalog")
def catalog():
	with storage.lock:
		save = _find_save(request.args.get("player", ""))
		if save is None:
			return _NO_VILLAGE
		config_refresh(timestamp_now())	# what is in the shop changes every few days
		return sandbox.free(Village(save, timestamp_now(), number=towns.find(save, request.args.get("town"))), describe.catalog(save, _town(save), timestamp_now()))

@web.route("/api/collections")
def unit_collections():
	with storage.lock:
		save = _find_save(request.args.get("player", ""))
		return _NO_VILLAGE if save is None else describe.unit_collections(save, _town(save))

@web.route("/api/islands")
def world_map():
	with storage.lock:
		save = _find_save(request.args.get("player", ""))
		return _NO_VILLAGE if save is None else islands.overview(Village(save, timestamp_now(), number=towns.find(save, request.args.get("town"))))

@web.route("/api/neighbors")
def all_neighbors():
	with storage.lock:
		save = _find_save(request.args.get("player", ""))
		return _NO_VILLAGE if save is None else neighbors.overview(Village(save, timestamp_now(), number=towns.find(save, request.args.get("town"))))

@web.route("/api/rivals")
def all_rivals():
	with storage.lock:
		save = _find_save(request.args.get("player", ""))
		return _NO_VILLAGE if save is None else pvp.overview(Village(save, timestamp_now(), number=towns.find(save, request.args.get("town"))))

@web.route("/api/create", methods=["POST"])
def create_village():
	"""A sandbox, empty or as a copy, or a normal village out of a sandbox. No other village changes."""
	body = _body()
	if (body is None or type(body.get("name")) is not str or type(body.get("sandbox")) is not bool or type(body.get("from")) not in (str, type(None))
			or type(body.get("level")) not in (int, type(None))):
		return _bad_request("name, sandbox, from or level is wrong")
	name = body["name"].strip()
	if not sessions.check_player_name(name)["ok"]:
		return {"ok": False, "reason": "name"}
	with storage.lock:
		source = None if body["from"] is None else sessions.session(body["from"])
		if body["from"] is not None and source is None:
			return _NO_VILLAGE
		if not body["sandbox"] and (source is None or not sandbox.is_sandbox(source)):
			return _bad_request("only a sandbox can become a village")
		player = sandbox.create(source, name, body["level"], body["sandbox"])
		log.info(f"[WEB] OK: new {'sandbox' if body['sandbox'] else 'village'} {name}")
		return {"ok": True, "player": player}

@web.route("/api/open", methods=["POST"])
def open_village():
	body = _body()
	if body is None or type(body.get("player", "")) is not str:
		return _bad_request("player is missing")
	with storage.lock:
		save = _find_save(body.get("player", ""))
		if save is None:
			return _NO_VILLAGE
		leave_island(save["playerInfo"]["pid"])
		number = towns.find(save, body.get("town"))
		village = _open(save, number)
		session = control.open_session(village["player"]["id"])
		session.town, session.kinds = number, set(village["kinds"])
		return {"session": session.token, "village": village}

def leave_island(player):
	"""Whoever has the village now loses it: a battle on an island ends with a retreat. Use it with storage.lock."""
	session, save = control.close_session(str(player)), sessions.session(str(player))
	if session is None or session.island is None or save is None:
		return
	before = pickle.dumps(save)
	try:
		if islands.abandon(session, save):
			sessions.save_session(str(player))
			pvp.tell(session.island)
	except Exception:
		_restore(save, before)
		log.exception("[WEB] CRASH: end of a battle")

def _open(save, number):
	village = Village(save, timestamp_now(), neighbors=_neighbors(save), number=number)
	before = pickle.dumps(save)
	try:
		if not village.sandbox:
			daily_bonus_process(save, village.now)
		commands.regenerate(village)
		if not village.sandbox:
			arrivals.arrive(village)
		if save != pickle.loads(before):
			sessions.save_session(save["playerInfo"]["pid"])
	except Exception:
		_restore(save, before)
		log.exception("[WEB] CRASH: open")
		village = Village(save, timestamp_now(), neighbors=_neighbors(save), number=number)
	return sandbox.free(village, describe.village(village))

def _neighbors(save):
	"""Base.loadPlayerInfoSuccess"""
	return sum(map(neighbors.is_neighbor, sessions.neighbors(save["playerInfo"]["pid"])))

@web.route("/api/command", methods=["POST"])
def command():
	body = _body()
	if body is None or type(body.get("player")) is not str or type(body.get("session")) is not str or type(body.get("number")) is not int:
		return _bad_request("player, session or number is missing")
	try:
		commands.check_format(body.get("command"))
	except ValueError as error:
		return _bad_request(str(error))

	player, number = body["player"], body["number"]
	with storage.lock:
		session, save = control.get_session(player, body["session"]), sessions.session(player)
		if session is None or save is None:
			return _refusal({"reason": "takenOver"})
		if number == session.number and session.answer is not None:
			return session.answer	# the browser sent the request twice
		if number != session.number + 1:
			return _bad_request("wrong number")
		answer = _run(player, save, session, body["command"])
		if answer is None:	# nothing was done, the same number can be used again
			return {"error": "notSaved"}, 503
		session.number, session.answer = number, answer
		return answer

def _refusal(details):
	return {"ok": False, "time": timestamp_now(), **details}

def _restore(save, before):
	"""In place, because other modules hold references to this save."""
	save.clear()
	save.update(pickle.loads(before))

def _run(player, save, session, data):
	"""None if the save could not be written. Then everything is as before."""
	before = pickle.dumps(save)
	try:
		village = Village(save, timestamp_now(), session.harvests, _neighbors(save), session.town)
		if session.island is not None:
			return _run_island(player, village, session, data)
		if session.visit is not None:
			return _run_visit(player, village, session, data)
		if village.sandbox:
			sandbox.check(data)
		if data["type"] == "spy":
			return _start_spy(player, village, session, data)
		if data["type"] == "raid":
			return _start_raid(player, village, session)
		if session.spy is not None:
			raise commands.Refused("notAllowed")
		if data["type"] == "visit":
			return _start_visit(player, village, session, data)
		if data["type"] == "startIsland":
			return _start_island(player, village, session, data)
		result = sandbox.free(village, commands.run(village, data, session.kinds))
		sessions.save_session(player)
		session.harvests = village.harvests
		session.kinds |= set(result["kinds"])
	except commands.Refused as refused:
		return _refusal(refused.answer)
	except Exception:
		_restore(save, before)
		log.exception(f"[WEB] CRASH: {player} -> {data['type']}")
		return None
	if result["levels"]:
		try:
			sessions.pvp_pool_modify(save)	# only in memory
		except Exception:
			log.exception("[WEB] CRASH: pvp pool")	# it is saved already
	log.info(f"[WEB] OK: [{save['playerInfo']['name']}] -> {data['type']}")
	return {"ok": True, "time": timestamp_now(), **result}

def _start_island(player, village, session, data):
	island = islands.start(village, data)
	answer = {"ok": True, "time": timestamp_now(), "village": islands.describe_island(village, island)}
	sessions.save_session(player)
	session.island = island
	log.info(f"[WEB] OK: [{village.save['playerInfo']['name']}] -> island {island.number}, {island.difficulty} stars")
	return answer

def _start_spy(player, village, session, data):
	spy, there = pvp.spy(village, session.spy, data["rival"])
	sessions.save_session(player)
	session.spy = spy
	return {"ok": True, "time": timestamp_now(), "village": there}

def _start_raid(player, village, session):
	if session.spy is None:
		raise commands.Refused("notAllowed")
	raid = pvp.start(village, session.spy)
	if not village.sandbox:
		goals.count(village)	# a finished one is told at the end
	answer = {"ok": True, "time": timestamp_now(), "village": islands.describe_island(village, raid)}
	sessions.save_session(player)
	session.island, session.spy = raid, None
	log.info(f"[WEB] OK: [{village.save['playerInfo']['name']}] -> attacks {raid.rival['name']}")
	return answer

def _start_visit(player, village, session, data):
	visit, there = visits.start(village, data["neighbor"])
	goals.count(village)	# a finished one is told at the next command
	sessions.save_session(player)
	session.visit = visit
	log.info(f"[WEB] OK: [{village.save['playerInfo']['name']}] -> visits {data['neighbor']}")
	return {"ok": True, "time": timestamp_now(), "village": there}

def _run_visit(player, village, session, data):
	visit, result = commands.run_visit(village, session.visit, data)
	sessions.save_session(player)
	session.visit = visit
	visits.tell(village, visit)
	return {"ok": True, "time": timestamp_now(), **result}

def _run_island(player, village, session, data):
	island = session.island.copy()
	result = commands.run_island(village, island, data)
	if data["type"] in magic.COMMANDS or result["drops"]:
		sessions.save_session(player)	# this happens in the village at once
	if island.result is not None:
		sessions.save_session(player)
		log.info(f"[WEB] OK: [{village.save['playerInfo']['name']}] -> end of island {island.number}, won: {island.result['won']}")
	session.island = island
	pvp.tell(island)
	return {"ok": True, "time": timestamp_now(), **result}
