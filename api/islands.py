"""The islands on the map of the world: which ones the player can go to, with whom, and the commands there. The battle is in battle.py and bosses.py."""
from collections import Counter

from constants import Constant
from get_game_config import get_item_from_id
from op import cmd_start_quest, cmd_start_quest_new

from api import arenas, bosses, describe, magic, rules, survival, waits
from api.battle import SIZE, STARS, VERSION, gold_of, name_of, settings, stars_of
from api.island_data import ISLANDS, PLACES, PLAYABLE
from api.orders import Refused

_NO_SOLDIERS = {Constant.SUBCATFUNC_UNIT_PEASANT, Constant.SUBCATFUNC_UNIT_COW, Constant.SUBCATFUNC_UNIT_SHEEP, Constant.SUBCATFUNC_UNIT_HORSE,
	Constant.SUBCATFUNC_UNIT_SETTLER, Constant.SUBCATFUNC_UNIT_BOAR, Constant.SUBCATFUNC_UNIT_CART}
TEAM = 20	# SelectionTeamWindow

# before the battle ----------------------------------------------------------------------------------------------------

def army(village):
	"""{kind: count} of the units that can go: IsoEngine.getCurrentArmy"""
	return Counter(int(item[0]) for item, data in village.items()
		if rules.is_unit(data) and village.is_own(item, data) and rules.subcat(data) not in _NO_SOLDIERS)

def _limit(kind):
	"""How many of a kind can be in a team, 0: any"""
	return rules.number(get_item_from_id(kind), "units_limit")

_COLOSSI = {764, 2162}	# Rodas and Genesis Wind Colossus: the data has them in other groups, so Flash does not count them

def _is_god(kind):
	"""QuestIslaGodGeneric.requiredGroups"""
	return kind in _COLOSSI or get_item_from_id(kind).get("groups") in ("god", "colossus")

def _is_team(number, soldiers):
	"""SelectionTeamWindow.selectionComplete"""
	island = ISLANDS[number]
	return (not island["team"] or soldiers.total() <= TEAM and all(not _limit(kind) or count <= _limit(kind) for kind, count in soldiers.items())
		and sum(count for kind, count in soldiers.items() if _is_god(kind)) >= island["gods"])

def _level(number):
	return int(settings()["QUESTS_MIN_LEVELS"].get(number) or 0)

FORGE = ("100000055", "100000054", "100000053", "100000052", "100000051")	# CollectGameManager.questsIDs, one after the other
_FORGE_PLACES = ((298, 236), (571, 272), (558, 450), (380, 553), (157, 460))	# PopupIslandQuestsManager.buttonCoords

def _is_locked(village, number):
	"""PopupQuestsManager. Islands that can not be played here are not in the way of the next one."""
	save = village.save
	if number in FORGE:
		index = FORGE.index(number)
		return index > 0 and not stars_of(save, FORGE[index - 1])
	order, unlocked = settings()["ISLE_ORDER"], save["privateState"].get("unlockedQuestIndex")
	if number in settings()["UNLOCKED_FOREVER_QUESTS"] or stars_of(save, number):	# also if one before it can be played here only now
		return False
	if _level(number) > int(village.town["level"]):
		return True
	index = order.index(number)
	before = next((place for place in range(index - 1, -1, -1) if order[place] in PLAYABLE), None)
	return index > int(unlocked or 0) and before is not None and not stars_of(save, order[before])

def _entry(village, number, x, y):
	save, is_playable = village.save, number in PLAYABLE
	return {
		"id": number,
		"name": name_of(number),
		"x": x,
		"y": y,
		"stars": stars_of(save, number),
		"locked": _is_locked(village, number),
		"level": _level(number),
		"playable": is_playable,
		"text": rules.literal(ISLANDS[number]["text"]).strip() if is_playable else "",
		"team": {"most": TEAM, "gods": ISLANDS[number]["gods"]} if is_playable and ISLANDS[number]["team"] else None,
		"gold": [gold_of(save, number, difficulty) for difficulty in range(1, STARS + 1)] if is_playable else [],
	}

def overview(village):
	"""For the map of the islands, and the one of the Hell's Forge"""
	soldiers = army(village)
	return {
		"islands": [_entry(village, number, x, y) for number, (x, y) in zip(settings()["ISLE_ORDER"], PLACES)],
		"forge": [_entry(village, number, x, y) for number, (x, y) in zip(FORGE, _FORGE_PLACES)],
		"army": [{"kind": kind, "count": count, "limit": _limit(kind), "god": _is_god(kind)} for kind, count in sorted(soldiers.items())],
		"kinds": describe.kinds(soldiers, village.race),
	}

# commands -------------------------------------------------------------------------------------------------------------

def start(village, command):
	number, difficulty = command["island"], command["difficulty"]
	if number in survival.ARENAS:
		island = arenas.start(village, number, army(village))
		island.status = status(village)
		return island
	if number not in PLAYABLE or not 1 <= difficulty <= STARS or difficulty > stars_of(village.save, number) + 1 or _is_locked(village, number):
		raise Refused("notAllowed")
	available, soldiers = army(village), Counter()
	for entry in command["army"]:
		if entry["count"] <= 0:
			raise Refused("notAllowed")
		soldiers[entry["kind"]] += entry["count"]
	if any(count > available[kind] for kind, count in soldiers.items()):
		raise Refused("notFound")
	if not _is_team(number, soldiers):
		raise Refused("notAllowed")
	waits.check(village, number in FORGE)
	island = bosses.create(village.save, number, difficulty, soldiers, village.number)
	cmd_start_quest(village.save, None, [number, village.number], VERSION, village.number)
	if number in FORGE:
		waits.started_forge(village)
	else:
		cmd_start_quest_new(village.save, None, [], VERSION, village.number)
	island.status = status(village)
	return island

def status(village):
	"""Nothing of the village can be used on an island."""
	return {**describe.status(village), "training": {}, "storage": [], "unitStorage": None, "land": [{"x": 0, "y": 0, "width": SIZE, "height": SIZE}],
		"landOffer": None, "market": None, "goals": [], "daily": None, "dragons": None, "monsters": None, "quest": None, "forge": None, "survival": None,
		"houses": {}, "darts": None, "helpers": []}

ONLY_IN_VILLAGE = {"sell": None, "collect": None, "accepts": None, "trains": None, "upgrade": None, "window": None, "worker": False, "home": False, "harvest": False}

def describe_island(village, island):
	"""VillageData"""
	items, info = [thing.describe() for thing in island.things], village.save["playerInfo"]
	kinds = describe.kinds({thing.kind for thing in island.things} | island.coming | magic.kinds(island.status), village.race)
	for kind, changed in island.stats.items():
		kinds[str(kind)].update(changed)
	return {
		"player": {"id": str(info["pid"]), "name": str(info["name"])},
		"readOnly": False,
		**island.status,
		"island": island.describe(),
		"spellbook": magic.book(),
		"time": village.now,
		"items": items,
		"kinds": {number: {**kind, **ONLY_IN_VILLAGE} for number, kind in kinds.items()},
	}

def run(village, island, command):
	"""What the player does on an island. Returns the changes."""
	if island.result is not None:
		raise Refused("notAllowed")
	if command["type"] == "fight":
		changes = island.fight(village, command)
		if island.result is None and island.needs_army and not island._alive(own=True):
			island.finish(village.save, False)
		return changes
	if command["type"] == "collect":
		return island.collect(village, command["item"])
	if command["type"] == "survived" and isinstance(island, arenas.Arena):
		island.survived(village, command["seconds"])
		return []
	if command["type"] == "endRaid" and hasattr(island, "end"):
		island.end(village, command["hurt"])
		return []
	if command["type"] == "leaveIsland":
		island.finish(village.save, False)
		return []
	raise Refused("notAllowed")

def abandon(session, save):
	"""The player went away during the battle: a retreat. Whether the save was changed."""
	if session is None or session.island is None or session.island.result is not None or save is None:
		return False
	session.island.finish(save, False)
	return True
