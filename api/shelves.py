"""Where a building is in the shop, and what its bubble says: BuildingWindow, ItemButtonLarge and InfoButtonOver in the Flash client."""
import math

from constants import Constant as C
from get_game_config import get_item_from_id, get_server_config

from api import rules
from api.rules import literal, number
from api.village import MAX_POPULATION

_SHELVES = {1: "buildings", 2: "defense", 3: "army", 4: "decorations", 5: "wonders", 12: "news"}	# by category_id
_GROUPS = {	# by subcategory_id, the names are in `categories` of the config
	11: "houses", 12: "resources", 13: "village", 14: "investigation", 21: "turrets", 22: "walls", 23: "castles", 24: "refuges",
	31: "infantry", 32: "archers", 33: "cavalry", 34: "siege", 35: "elite", 41: "trees", 42: "flowers", 43: "flags", 44: "statues", 45: "others",
	51: "wonders", 121: "limited"}
# The orcs are always for sale, so they are not limited but with the others of their function.
_OF_ORCS = {
	C.SUBCATFUNC_BUILDING_HOUSE: 11, C.SUBCATFUNC_BUILDING_MILL: 12, C.SUBCATFUNC_BUILDING_FARM: 12, C.SUBCATFUNC_BUILDING_TOWER: 21,
	C.SUBCATFUNC_BUILDING_WALL: 22, C.SUBCATFUNC_BUILDING_BARRACKS: 31, C.SUBCATFUNC_BUILDING_ARCHERY: 32, C.SUBCATFUNC_BUILDING_STABLE: 33,
	C.SUBCATFUNC_BUILDING_WORKSHOP: 34, C.SUBCATFUNC_BUILDING_DECO: 45}

def limited_days(now):
	"""Base.getLimitedDaysLeft, until get_game_config.apply_shop_rotation chooses others"""
	seconds = int(get_server_config()["shop"]["rotation_hours"] * 3600)
	return math.ceil((seconds - now % seconds) / (24 * 3600))

def describe(data):
	group = number(data, "subcategory_id")
	if int(data["id"]) in rules.ORC_BUILDINGS:
		group = _OF_ORCS.get(rules.subcat(data), 31)
	return {"shelf": _SHELVES[int(str(group)[:-1])], "group": _GROUPS[group], "isNew": number(data, "new_item") == 1, "xp": number(data, "xp"), "info": _info(data)}

def describe_unit(data, group):
	"""Only a sandbox sells units."""
	return {"shelf": "units", "group": group, "isNew": False, "xp": 0, "info": {"text": "", "facts": _of_unit(data), "trains": None, "note": ""}}

# the bubble -----------------------------------------------------------------------------------------------------------

def _named(names):
	"""{"NAME OTHER": text} -> {id: text}"""
	return {getattr(C, "ID_BUILDING_" + name): text for group, text in names.items() for name in group.split()}

# Numbers are literals of the language file, texts are written on the picture in the Flash client.
_NOTES = _named({
	"CHURCH_1 PHA_BARRACK_HEA": 70, "CATHEDRAL": 71, "TROLL_CHURCH": 72, "HARDWARE": 73, "DEMOLITION": 74, "ELEPHANT_PEN": 75, "EG_QUARTER1": 76,
	"TROLL_DRUMMER": 77, "TROLL_RHINO": 78, "MOBILE_WORKS": 79, "PYRAMID": 80, "TOWER_ICE": 81, "WATER_TOWER": 82, "FORTRESS_1": 83, "TOWER_OIL": 84})
_TEXTS = _named({
	"SACRIFICE": 53, "MINE_TREASURE": 54, "STABLE_TRAINING": 55, "HATCHERY": 56, "ZEPPELIN_TOWER TROLL_ZEPPELIN": 57, "DOCK TROLL_HARBOUR": 58,
	"FITNESS TROLL_COLISEUM": 59, "LEADERSHIPSTATUE": 60, "MINERY": 61, "FORESTRY": 62, "MARKET_ALLIES TROLL_MARKET_ALLIES": 63, "WEATHER_MACHINE": 64,
	"ALLIES_RECRUITMENT": 65, "ROUND_TABLE": 66, "WIZARDRY": 67, "GRAVEYARD": 1100, "DRAGON_NEST": 1101, "MONSTERS_NEST": 1135,
	"SURVIVAL_ARENA": 1180, "UNIT_WAREHOUSE": 1183, "WONDER_CASH": 1215, "DRAGON_RIDER_TRAINING": 1288, "DRAGON_TAMING": 1289,
	"BAHAMUT_SUPREME_INVOCATION_TEMPLE": 1429, "TIME_MACHINE": 1448, "SOUL_MIXER": 1862, "SUMMIT": 51, "HEROES_ALTAR": 85, "HEROES_GRAVEYARD": 86,
	"DOME_PROTECTION_CASH": 1303, "DOME_TOWER_ENHANCER_CASH": 1304})
_MORE_PEOPLE = _named({"WONDER_POP1": 2119, "WONDER_POP2": 2120, "WONDER_POP3": 2121})	# they count twice
_DISCOUNT = 10	# percent, Config.REDUCTION_MULTIPLIER_...
_EAGLES = {C.ID_BUILDING_EAGLE_1: 200, C.ID_BUILDING_EAGLE_2: 400, C.ID_BUILDING_EAGLE_3: 800, C.ID_BUILDING_EAGLE_4: 10000,
	C.ID_BUILDING_TROLL_EAGLE_1: 200, C.ID_BUILDING_TROLL_EAGLE_2: 400, C.ID_BUILDING_TROLL_EAGLE_3: 800}	# Config.HEALTH_SPY_EAGLES
_TRAINING = {C.SUBCATFUNC_BUILDING_BARRACKS, C.SUBCATFUNC_BUILDING_ARCHERY, C.SUBCATFUNC_BUILDING_STABLE, C.SUBCATFUNC_BUILDING_WORKSHOP, C.SUBCATFUNC_BUILDING_CHURCH}

def _fact(fact, value):
	return {"fact": fact, "value": value}

def _strength(data):
	"""attack_interval is in ticks of the Flash client, this is what it shows"""
	return [_fact(fact, number(data, key)) for fact, key in (("life", "life"), ("attack", "attack"), ("range", "attack_range"), ("interval", "attack_interval"))]

def _of_unit(data):
	return [*_strength(data)[:3], _fact("people", number(data, "population")), _strength(data)[3], _fact("speed", number(data, "velocity"))]

def _made(data):
	return [_fact(rules.RESOURCES.get(data["collect_type"], "gold"), number(data, "collect")), _fact("time", number(data, "activation"))]

def _content(data):
	"""text, facts"""
	kind, function = int(data["id"]), rules.subcat(data)
	if kind in _TEXTS:
		return literal(_TEXTS[kind]), []
	if kind in _MORE_PEOPLE:
		return literal(_MORE_PEOPLE[kind]), [_fact("people", 2 * number(data, "population"))]
	if kind == C.ID_BUILDING_WONDER_SOCIAL:
		return literal(68), [_fact("people", number(data, "population"))]
	if function in _TRAINING:
		return "", []
	if function == C.SUBCATFUNC_BUILDING_HOUSE:
		return literal(896), [_fact("people", number(data, "population"))]
	if function in (C.SUBCATFUNC_BUILDING_MILL, C.SUBCATFUNC_BUILDING_FARM, C.SUBCATFUNC_BUILDING_MINE):
		return literal(895), [*_made(data), _fact("capacity", number(data, "unit_capacity"))]
	if function == C.SUBCATFUNC_BUILDING_RANCH:
		return literal(894), [*_made(data), _fact("capacity", number(data, "unit_capacity"))]
	if function == C.SUBCATFUNC_BUILDING_BLACKSMITH:
		return literal(893), [_fact("discount", _DISCOUNT)]
	if function == C.SUBCATFUNC_BUILDING_UNIVERSITY:
		return "Allows you to reduce the cost of producing siege weapons.", [_fact("discount", _DISCOUNT)]
	if function == C.SUBCATFUNC_BUILDING_COLLECT:
		return literal(897), _made(data)
	if function == C.SUBCATFUNC_BUILDING_EAGLE:
		return literal(898), [_fact("life", _EAGLES[kind])] if kind in _EAGLES else []
	if function == C.SUBCATFUNC_BUILDING_HEALING:
		return literal(1496), [_fact("healing", number(data, "attack"))]
	if function == C.SUBCATFUNC_BUILDING_MARKET:
		return literal(892), [_fact("gold", rules.MARKET_AMOUNTS[kind])] if kind in rules.MARKET_AMOUNTS else []
	if function == C.SUBCATFUNC_BUILDING_DRAGONKILLER:
		return literal(1444), _strength(data)
	if function in (C.SUBCATFUNC_BUILDING_CASTLE, C.SUBCATFUNC_BUILDING_TOWER, C.SUBCATFUNC_BUILDING_WALL):
		return literal(890), _strength(data)
	if function == C.SUBCATFUNC_BUILDING_DOOR:
		return "Defensive structure with possibility of open and close for control", _strength(data)
	if function == C.SUBCATFUNC_BUILDING_DECO:
		return "Decorations make your empire look great and provide XP", [_fact("xp", number(data, "xp"))]
	if function == C.SUBCATFUNC_BUILDING_REFUGE:
		return "Undestroyable building to keep your most valuable units safe from attacks", [_fact("capacity", number(data, "unit_capacity"))]
	if function == C.SUBCATFUNC_BUILDING_WONDER:
		people = number(data, "population")
		if people:
			return literal(87).replace("#0#", str(MAX_POPULATION)).replace("#1#", str(people)), []
		return literal(889), _made(data)
	return "", []

def _info(data):
	(text, facts), function = _content(data), rules.subcat(data)
	unit = get_item_from_id(data["trains"]) if function in _TRAINING | {C.SUBCATFUNC_BUILDING_CASTLE} else None
	return {
		"text": " ".join(text.split()),
		"facts": facts,
		"trains": unit and {"kind": int(unit["id"]), "facts": _of_unit(unit)},
		"note": " ".join(literal(_NOTES[int(data["id"])]).split()) if int(data["id"]) in _NOTES else "",
	}
