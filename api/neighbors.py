"""
Who lives next to the player, and who came to help: FriendsWindow and the donkey cart of the Flash client.
Only describes, what the player does is in visits.py.
"""
from urllib.parse import urlsplit

import sessions
from constants import Constant
from get_game_config import get_game_config

from api import rules

KING, KING_PICTURE = "Arthur", "api/pictures/thumbrey.jpg"	# literal TUTORIAL_HOST_NAME_MALE
KING_MAPS = ((10, "100000030"), (20, "100000031"), (None, "100000032"))	# up to this level of the player, FriendButton.mouseUsed
KING_LEVEL = 1.2			# times the one of the player
NO_PICTURE = "/img/profile/default.jpg"
PAUSE = 24 * 3600			# FriendsWindow: until the same one can be helped again
MOST_ASSISTS = 5			# for one neighbor

def is_neighbor(neighbor):
	"""Base.loadPlayerInfoSuccess"""
	return neighbor.get("name") != "Best Empire"

def _picture(info):
	picture = str(info.get("pic") or NO_PICTURE)
	path = urlsplit(picture).path
	return path if path.startswith("/img/") else picture	# saved with the address of another server

def find(player, neighbor):
	"""The save of a neighbor, which must not be changed, or None"""
	return None if neighbor == player else sessions.neighbor_save(neighbor)

def can_assist(save, neighbor, now):
	return now - int((save["privateState"].get("neighborAssists") or {}).get(neighbor, 0)) >= PAUSE

def overview(village):
	"""The one with the most xp is the last one, only the king comes after them."""
	save, level = village.save, village.town["level"]
	pictures = {str(info["uid"]): info["pic_square"] for info in sessions.fb_friends_str(save["playerInfo"]["pid"])}
	entries = [{
		"id": str(one["pid"]),
		"name": str(one["name"]),
		"level": int(one["level"]),
		"xp": int(one["xp"]),
		"picture": _picture({"pic": pictures.get(str(one["pid"]))}),
		"assist": can_assist(save, str(one["pid"]), village.now),
	} for one in sorted(filter(is_neighbor, sessions.neighbors(save["playerInfo"]["pid"])), key=lambda one: int(one["xp"]))]
	king = next(number for most, number in KING_MAPS if most is None or level <= most)
	levels = get_game_config()["levels"]
	kings_level = min(int(level * KING_LEVEL + 0.5), len(levels) - 1)
	entries.append({"id": king, "name": KING, "level": kings_level, "xp": int(levels[kings_level]["exp_required"]), "picture": KING_PICTURE,
		"assist": can_assist(save, king, village.now)})
	return {"neighbors": entries}

def can_be_helped(data):
	"""GameStatic.isFriendAsistable"""
	function, number = rules.subcat(data), int(data["id"])
	if rules.is_unit(data):
		return False
	return (function == Constant.SUBCATFUNC_BUILDING_MINE and number not in (Constant.ID_BUILDING_MINE_TREASURE, Constant.ID_BUILDING_SACRIFICE)
		or function == Constant.SUBCATFUNC_BUILDING_WONDER and rules.number(data, "population") <= 0
		or function == Constant.SUBCATFUNC_BUILDING_RANCH and number not in (Constant.ID_BUILDING_HATCHERY, Constant.ID_BUILDING_STABLE_TRAINING)
		or function in (Constant.SUBCATFUNC_BUILDING_FARM, Constant.SUBCATFUNC_BUILDING_MILL, Constant.SUBCATFUNC_BUILDING_COLLECT))

def helpers(village):
	"""Who helped in this village since the last time: [{"id", "name", "picture", "count"}]"""
	received = village.town.get("receivedAssists") or {}
	result = []
	for number, buildings in received.items() if type(received) is dict else ():
		helper = find(None, str(number))
		info = helper["playerInfo"] if helper else {}
		result.append({"id": str(number), "name": str(info.get("name") or ""), "picture": _picture(info), "count": len(buildings)})
	return result
