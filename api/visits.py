"""
The player looks at the village of a neighbor and helps there (GameMode.NEIGHBOUR, StateNeighbour of the Flash client), and
says yes or no to those who helped at home.

A visit is a dict in the session: {"neighbor": id, "status": what the client gets}. It ends when a village is opened.
Flash sends all assists at the end, here every one is saved at once.
"""
import copy
import logging

import sessions
from engine import add_map_currency, player_assist_receive
from get_game_config import get_game_config, get_item_from_id

from api import describe, islands, magic, neighbors
from api.orders import Refused
from api.village import Village

log = logging.getLogger('__main__')

def start(village, neighbor):
	"""(the visit, VillageData)"""
	found = neighbors.find(str(village.save["playerInfo"]["pid"]), neighbor)
	if found is None:
		raise Refused("notFound")
	other = Village(copy.deepcopy(found), village.now)
	helpable = [describe.item_ref(item) for item, data in other.items() if neighbors.can_be_helped(data) and other.is_own(item, data)]
	left = neighbors.MOST_ASSISTS if neighbors.can_assist(village.save, neighbor, village.now) else 0
	is_king = neighbor in {number for _, number in neighbors.KING_MAPS}
	name = neighbors.KING if is_king else str(found["playerInfo"]["name"])
	status, there = look(village, other, visit={"id": neighbor, "name": name, "home": village.number, "left": left, "buildings": helpable})
	village.note("visited", 1, neighbor)
	return {"neighbor": neighbor, "status": status, "helped": []}, there

def look(village, other, **more):
	"""(status, VillageData) of another village. Nobody does anything there: no enemies to fight, nothing to collect"""
	status = {**islands.status(other), "land": [], "helpers": [], "magic": magic.describe(village.save), "sandbox": village.sandbox, **more}
	items = [{**describe.item_data(other, item, data), "ready": None, "own": False, "enemy": False, "activity": None} for item, data in other.items()]
	kinds = describe.kinds({item["kind"] for item in items} | magic.kinds(status), other.race)
	own = village.save["playerInfo"]
	return status, {
		"player": {"id": str(own["pid"]), "name": str(own["name"])},
		"readOnly": True,
		**status,
		"spellbook": magic.book(),
		"time": village.now,
		"items": items,
		"kinds": {number: {**kind, **islands.ONLY_IN_VILLAGE} for number, kind in kinds.items()},
	}

def assist(village, visit, ref):
	"""Helps in one building. Returns the visit after it."""
	now = visit["status"]["visit"]
	if now["left"] <= 0:
		raise Refused("limit")
	if ref not in now["buildings"]:
		raise Refused("notFound")
	config, neighbor = get_game_config()["globals"], visit["neighbor"]
	helped = visit["helped"] + [ref]
	add_map_currency(village.town, "coins", int(config["ASSIST_REWARD_GOLD"]))
	add_map_currency(village.town, "xp", int(config["ASSIST_REWARD_XP"]))
	assists = village.save["privateState"].get("neighborAssists")
	if type(assists) is not dict:
		assists = village.save["privateState"]["neighborAssists"] = {}
	assists[neighbor] = village.now
	if len(helped) == neighbors.MOST_ASSISTS:
		info = village.save["playerInfo"]
		info["honor_points"] = int(info.get("honor_points") or 0) + int(config["HONOR_POINT_HELP_FRIEND"])
	village.note("helped", 1)
	village.got += [{"resource": "gold", "amount": int(config["ASSIST_REWARD_GOLD"])}, {"resource": "xp", "amount": int(config["ASSIST_REWARD_XP"])}]
	left = {**now, "left": now["left"] - 1, "buildings": [other for other in now["buildings"] if other != ref]}
	return {**visit, "status": {**visit["status"], "visit": left}, "helped": helped}

def tell(village, visit):
	"""The neighbor hears of it, after the save of the player was written. Only other players of this server do."""
	try:
		sessions.assist_neighbor(visit["neighbor"], 0, [[ref["x"], ref["y"], ref["kind"]] for ref in visit["helped"]], str(village.save["playerInfo"]["pid"]))
	except Exception:
		log.exception("[WEB] CRASH: assist")

def answer(village, command):
	"""PopupFriendAssist: accept or not. Every building that is still there brings a quarter of what it makes."""
	received = village.town.get("receivedAssists")
	if type(received) is not dict or command["id"] not in received:
		raise Refused("notFound")
	buildings = received.pop(command["id"])
	if command["accept"]:
		there = {(int(item[1]), int(item[2]), int(item[0])) for item in village.town["items"]}
		before = _owned(village)
		for x, y, kind in buildings:
			data = get_item_from_id(kind)
			if data and (int(x), int(y), int(kind)) in there and neighbors.can_be_helped(data):
				player_assist_receive(village.save, village.town, kind)
		village.got += [{"resource": name, "amount": amount - before[name]} for name, amount in _owned(village).items() if amount > before[name]]
	return []

def _owned(village):
	town = village.town
	return {"gold": int(town["coins"]), "wood": int(town["wood"]), "stone": int(town["stone"]), "food": int(town["food"]),
		"cash": int(village.save["playerInfo"]["cash"]), "xp": int(town["xp"])}
