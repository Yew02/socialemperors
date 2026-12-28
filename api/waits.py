"""
The waiting times of the Flash client for islands, arenas and the quests of the map. The player can turn them off, `webWaits` in the save.
Training, building and collecting always take their time.
"""
from get_game_config import get_game_config
from version import quest_entry_seconds

from api import orders	# only as a module, it needs describe

_MOST, _STATUE = 3, 366	# Quest.getMaxnumOfQuests: one more with ID_BUILDING_LEADERSHIPSTATUE
_FORGE_ITEM = "1"	# CollectGameManager.QUEST_ITEM, it also keeps the time of the islands of the Hell's Forge

def is_on(village):
	return not village.sandbox and village.save.get("webWaits", True) is not False

def turn(village, command):
	village.save["webWaits"] = command["on"]
	return []

def _islands(village):
	"""Quest.getNumQuestsAvailable: how many started one after the other with less than 6 hours between them"""
	most, used, before = _MOST + village.has_building(_STATUE), 0, village.now
	times = sorted(map(int, village.town.get("lastQuestTimes") or ()), reverse=True)
	for time in times:
		if before - time >= quest_entry_seconds:
			break
		used, before = used + 1, time
	return {"left": max(0, most - used), "most": most, "next": times[0] + quest_entry_seconds if used >= most else None}

def _forge(village):
	state = (village.save["privateState"].get("collectGame") or {}).get(_FORGE_ITEM)
	ready = int(state["timestamp"]) + int(get_game_config()["collect_game_items"][_FORGE_ITEM]["cooldown"]) if state else 0
	return ready if ready > village.now else None

def describe(village):
	"""None: they are off"""
	return {"islands": _islands(village), "forge": _forge(village)} if is_on(village) else None

def check(village, is_forge):
	if is_on(village) and (_forge(village) if is_forge else not _islands(village)["left"]):
		raise orders.Refused("notReady")

def started_forge(village):
	state = (village.save["privateState"].get("collectGame") or {}).get(_FORGE_ITEM)
	if state:
		state["timestamp"] = village.now
