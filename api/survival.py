"""
The survival arenas: QuestSurvival and PopupSurvival in the Flash client. A relic has to be protected as long as possible, for some minutes there is a unit.

This is what does not change and what the save has, the battle is in arenas.py.
"""
from constants import Constant
from get_game_config import get_game_config

from api import rules, waits

LEVEL, LIVES = 20, 3	# MIN_LEVEL_SURVIVAL
TEXT = 1151
_KAMIKAZE = 743

def _waves(*all):
	"""createArrayEnemyIds: (kinds, seconds until the next one) of four waves, and after each of them the boss"""
	result = []
	for kinds, seconds, boss in all:
		result.append({"kinds": list(kinds), "seconds": seconds, "count": 8, "boss": False, "times": 4})
		result.append({"kinds": [boss], "seconds": 5, "count": 1, "boss": True, "times": 1})
	return [*result, {"kinds": [_KAMIKAZE], "seconds": 3, "count": 5, "boss": False, "times": None}]

# number: name, picture, {minutes: unit} (themeUnits), waves. None: "coming soon" in the Flash client as well
ARENAS = {
	Constant.QUEST_ISLA_SURVIVAL_MAP1: (1161, "SURVIVAL_DESIERTO.jpg", {5: 619, 8: 577, 12: 662, 15: 629},
		_waves(((593,), 20, 669), ((613, 594), 18, 538), ((614, 595), 15, 665), ((613, 596), 10, 671), ((612, 614, 597), 8, 753))),
	Constant.QUEST_ISLA_SURVIVAL_MAP2: (1162, "SURVIVAL_MINERAL.jpg", {5: 607, 8: 655, 12: 687, 15: 652},
		_waves(((558,), 20, 667), ((729, 643), 18, 742), ((730, 715), 15, 745), ((619, 687, 620), 10, 754), ((712, 621, 624), 8, 723))),
	Constant.QUEST_ISLA_SURVIVAL_MAP3: (1163, "SURVIVAL_NUBES.jpg", {}, None),
	Constant.QUEST_ISLA_SURVIVAL_MAP4: (1164, "SURVIVAL_NIEVE.jpg", {}, None),
	Constant.QUEST_ISLA_SURVIVAL_MAP5: (1165, "SURVIVAL_SELVA.jpg", {}, None),
}
# arrPositionsDefinition: where they come from
DOORS = ((5, 95), (95, 5), (95, 95), (5, 5), (50, 95), (95, 50), (50, 5), (5, 50))

def describe_survival(village):
	state = village.save["privateState"]
	if not {"survivalMaps", "survivalVidaTimeStamp", "survivalVidasExtra"} <= state.keys():
		return None	# an old save that is only shown, see version.py
	wait = int(get_game_config()["globals"]["SURVIVAL_HOURS_LIVE_REGENERATE"]) * 3600
	return {
		"level": LEVEL,
		"text": rules.literal(TEXT).strip(),
		"lives": LIVES + int(state["survivalVidasExtra"]),
		"back": sorted(time + wait for time in map(int, state["survivalVidaTimeStamp"]) if time + wait > village.now) if waits.is_on(village) else [],
		"price": rules.price("cash", int(get_game_config()["globals"]["SURVIVAL_BUY_LIVE_CASH"])),
		"arenas": [{
			"id": number,
			"name": rules.literal(name),
			"picture": picture,
			"open": waves is not None,
			"best": int((state["survivalMaps"].get(number) or {}).get("tp") or 0),
			"prizes": [{"minutes": minutes, "kind": kind} for minutes, kind in prizes.items()],
		} for number, (name, picture, prizes, waves) in ARENAS.items()],
	}
