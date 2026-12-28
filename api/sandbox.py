"""
Sandboxes: villages to try things out. Everything is free there, units are placed like buildings, and there are no goals and no xp.
They are saves in a folder of their own, so the Flash client does not list them. The original has nothing like it.
"""
import copy

import sessions
from constants import Constant
from engine import timestamp_now
from get_game_config import get_game_config, get_item_from_id

from api import orders, quests, rules
from api.village import Village

RICH = 9_999_999	# of every resource, filled up after every command
_RESOURCES = ("coins", "wood", "stone", "food")
_FORBIDDEN = {"claimDaily", "skipGoal", "buyPack", "buyOffer", "buyCollected", "claimCollection", "finishPieces", "startIsland", "visit", "survived", "buyLife", "answerHelper", "setWaits"}
_NOT_PRICES = {"sell", "reward", "rewards", "days", "got", "drops", "goals"}	# what the player gets
# what a new village takes over from another one
_OF_TOWN = ("items", "expansions", "race", "skin", "level", "xp", "store", "increasedPopulation", "warehousedUnits", "warehouseAditionalCapacitySingle")
_OF_PLAYER = ("maps", "barracksQueues", "unlockedSkins")
_GROUPS = {Constant.SUBCATFUNC_UNIT_FOOTMAN: "infantry", Constant.SUBCATFUNC_UNIT_PEASANT: "infantry", Constant.SUBCATFUNC_UNIT_ARCHER: "archers",
	Constant.SUBCATFUNC_UNIT_MOUNTED: "cavalry", Constant.SUBCATFUNC_UNIT_SIEGE: "siege"}

def is_sandbox(save):
	return rules.is_sandbox(save["maps"][0])

def fill(save):
	"""Nothing is ever used up."""
	save["playerInfo"]["cash"] = RICH
	levels = get_game_config()["levels"]
	for town in save["maps"]:
		town[rules.SANDBOX] = True
		town.update(dict.fromkeys(_RESOURCES, RICH), xp=int(levels[max(0, town["level"] - 1)]["exp_required"]))

def check(command):
	if command["type"] in _FORBIDDEN:
		raise orders.Refused("notAllowed")

def _to_level(level):
	return min(max(1, level), len(get_game_config()["levels"]))

def set_level(village, command):
	if not village.sandbox:
		raise orders.Refused("notAllowed")
	village.town["level"] = _to_level(command["level"])
	return []

# new villages ---------------------------------------------------------------------------------------------------------

def _tidy(town):
	"""Without enemies and quests, nobody comes to fight here."""
	town.update(idCurrentTreasure=0, timestampLastTreasure=0, currentQuestVars={})

def _is_foreign(village, item):
	data = get_item_from_id(item[0])
	return data is None or quests.is_enemy(village, item, data) or rules.subcat(data) in quests.THINGS and not rules.is_unit(data)

def create(source, name, level=None, sandbox=True):
	"""Returns the id. `source`: a save or None for an empty village. A sandbox becomes a normal village in the same way."""
	save = sessions.fresh_village(name)
	if source is not None:
		for town, old in zip(save["maps"], source["maps"]):
			town.update({key: copy.deepcopy(old[key]) for key in _OF_TOWN if key in old})
		save["privateState"].update({key: copy.deepcopy(source["privateState"][key]) for key in _OF_PLAYER if key in source["privateState"]})
		save["playerInfo"].update({key: copy.deepcopy(source["playerInfo"][key]) for key in ("map_names", "map_sizes", "completed_tutorial") if key in source["playerInfo"]})
	save["playerInfo"]["map_names"][0] = name	# this one is shown in the game
	if sandbox:
		for number, town in enumerate(save["maps"]):
			village = Village(save, timestamp_now(), number=number)
			town["items"] = [item for item in town["items"] if not _is_foreign(village, item)]
			_tidy(town)
			if source is None:	# the soldiers of the beginning are not wanted either
				town["items"] = [item for item in town["items"] if get_item_from_id(item[0])["race"] == "n" or rules.subcat(get_item_from_id(item[0])) == rules.TOWN_HALL]
		if level is not None:
			save["maps"][0]["level"] = _to_level(level)
		fill(save)
	return sessions.add_village(save, sandbox)

# for the client -------------------------------------------------------------------------------------------------------

def _free(data, key=""):
	if type(data) is list:
		return [_free(entry, key) for entry in data]
	if type(data) is not dict:
		return data
	if data.keys() == {"resource", "amount"}:
		return {**data, "amount": 0}
	result = {name: value if name in _NOT_PRICES else _free(value, name) for name, value in data.items()}
	if key == "upgrade":
		result["level"] = 0
	if "sell" in data and (data.get("unit") or data.get("harvest")):
		result["sell"] = {"resource": "gold", "amount": 0}	# so it can be removed
	return result

def free(village, answer):
	"""The answer without prices, a copy if anything is different."""
	return _free(answer) if village.sandbox else answer

def units(race):
	"""[(item of the config, group in the shop)], the weakest first"""
	found = [data for data in get_game_config()["items"] if rules.is_unit(data) and rules.is_own_kind(data, race)]
	return [(data, _GROUPS.get(rules.subcat(data), "elite")) for data in sorted(found, key=lambda data: (rules.number(data, "attack"), int(data["id"])))]
