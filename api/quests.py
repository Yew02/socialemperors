"""
The quests on the border of the map: QuestsInMap, CustomQuest and CustomQuestNew of the Flash client, their tables are in map_quests.py.

A quest has activators (they can be collected when no enemy is near), then its bosses come, then there is a treasure. Some have no
treasure and end by themselves. The state is where Flash has it: idCurrentTreasure (the number), timestampLastTreasure and
currentQuestVars (keys of the activators that are done, indexes of dead bosses). Flash may remove the things of a quest when it loads
the map, so they come back as far as they are not done. Those of the "old" quests are the state themselves.

The oldest quests are a single camp or village of enemies, somewhere on the border: `camp` in the variables is its corner, `prisoner` the place
of the one to free. Trolls only have some of the quests.
"""
import functools
import random
from itertools import islice

from constants import Constant
from engine import TIMER_OGRES_VILLAGE, add_map_currency, map_add_item
from get_game_config import get_game_config, get_item_from_id

from api import orders, rules, waits	# orders needs describe, and describe needs this: only as modules
from api.map_quests import QUESTS

ACTIVATOR, TREASURE = 812, 811
THINGS = {ACTIVATOR, TREASURE}
_DECORATION, _ATREZZO = 411, 1011
_WALL = 221
_WALLS = {_WALL, 222}
_CORNERS = {1, 5, 21, 25}	# pieces of land
_BORDER = {number for number in range(1, 26) if number not in rules.INNER_LAND}
# IsoElement.<init>: these belong to nobody, although they stand on the border
_NEUTRAL = {Constant.ID_BUILDING_MOROCCO_DEALER, Constant.ID_BUILDING_MENVSWOMEN, Constant.ID_BUILDING_DRAGONCITY}

# QuestsInMap$.spawnCustomQuestTile: what is chosen by the level of the player or by the race if a quest has no `keep`
_CHOSEN_UNITS = {77, 78, 79, 80, 84, 85}
_HOUSES = {
	"h": (Constant.ID_BUILDING_TROLL_HOUSE_1, Constant.ID_BUILDING_TROLL_HOUSE_2, Constant.ID_BUILDING_TROLL_HOUSE_3),
	"t": (Constant.ID_BUILDING_HOUSE_1, Constant.ID_BUILDING_HOUSE_2, Constant.ID_BUILDING_HOUSE_3, Constant.ID_BUILDING_HOUSE_4),
}
_DOOR = 37
# MapInitializer$.getIds: what the enemies of a race have in a camp above this level
_CAMP_TOWERS = {
	"t": ((25, Constant.ID_BUILDING_TOWER_4), (16, Constant.ID_BUILDING_TOWER_3), (10, Constant.ID_BUILDING_TOWER_2), (0, Constant.ID_BUILDING_TOWER_1)),
	"h": ((16, Constant.ID_BUILDING_TROLL_TOWER_3), (10, Constant.ID_BUILDING_TROLL_TOWER_2), (0, Constant.ID_BUILDING_TROLL_TOWER_1)),
}
_CAMP_WALLS = {
	"t": ((25, Constant.ID_BUILDING_WALL_4), (16, Constant.ID_BUILDING_WALL_3), (10, Constant.ID_BUILDING_WALL_2), (0, Constant.ID_BUILDING_WALL_1)),
	"h": ((16, Constant.ID_BUILDING_TROLL_WALL_3), (10, Constant.ID_BUILDING_TROLL_WALL_2), (0, Constant.ID_BUILDING_TROLL_WALL_1)),
}
_VILLAGERS = (Constant.ID_UNIT_PEASANT_MALE, Constant.ID_UNIT_PEASANT_FEMALE)
_VILLAGE_SIZE = 15	# with the walls
_CAMP_SIZE = 20
# CQuestNeptunoCleopatra and CQuestElfosEnt: when all of these kinds are dead, the door at this place opens. Walls and doors are neutral.
_WAVES = {24: (((679,), 1508), ((680,), 710)), 25: (((675, 676, 677), 8711),)}
_TURNED_DOORS = {1508, 8711}
# loadQuestElements of the CQuest* classes: EVT_LOW_LIFE, canDie and isInvencible. The client does it, webclient/src/game/bosses.ts
_BEHAVIORS = {23: "flees", 24: "surrenders", 25: "guarded"}
_SAYS = {23: "POPUP_MISION_CHINOSDRAGON_BOSS_SAY"}
_DAMAGED = {23: (rules.HOUSE, rules.FARM, *_WALLS)}
_END_PLACE = {25: 9010}		# CQuestElfosEnt: treasurePos without a treasure
_REWARDS = ((5, 250, 50), (10, 350, 60), (15, 450, 70), (20, 550, 80), (25, 650, 90), (26, 750, 100))	# up to this level: gold, xp

def _place(item):
	return int(item[2]) * 100 + int(item[1])

def _tile(place):
	return place % 100, place // 100

def _subcat(kind):
	return rules.subcat(get_item_from_id(kind))

@functools.cache
def _things(number, subcat):
	"""[(key of the tile, kind, place)] of the activators or the treasure"""
	return [(key, kind, place) for key, (_, things) in QUESTS[number].get("tiles", {}).items()
		for kind, places in things.items() if _subcat(kind) == subcat for place in places]

@functools.cache
def _texts():
	return {str(entry["name"]): str(entry["text"]) for entry in get_game_config()["localization_strings"]}

# state ----------------------------------------------------------------------------------------------------------------

def _number(village):
	return int(village.town.get("idCurrentTreasure") or 0)

def _last(village):
	return int(village.town.get("timestampLastTreasure") or 0)

def _wait(village):
	return TIMER_OGRES_VILLAGE if waits.is_on(village) else 0

def _is_due(village):
	"""As in op.cmd_collect_treasure"""
	return abs(village.now - _last(village)) >= _wait(village)

class _State:
	"""What of a quest is left. `standing`: {(kind, place): item}"""
	def __init__(self, village, number):
		self.number, self.data = number, QUESTS[number]
		self.old = self.data.get("old", False)
		self.vars = village.town.get("currentQuestVars") or {}
		self.standing = {(int(item[0]), _place(item)): item for item, _ in rules.known_items(village.town)}
		done = self.done("activators")
		self.activators = [thing for thing in _things(number, ACTIVATOR)
			if (thing[1:] in self.standing if self.old else thing[0] not in done)]
		dead = self.done("boss")
		self.bosses = [(index, tuple(boss)) for index, boss in enumerate(self.data["boss"])
			if (self.activators or tuple(boss) in self.standing if self.old else str(index) not in dead)]
		self.treasures = [thing[1:] for thing in _things(number, TREASURE)]
		self.camp = self.vars.get("camp") if _is_camp(number) else None
		if self.camp is not None:
			self.treasures = [(self.data["prisoner"][village.race], int(self.vars["prisoner"]))]

	def done(self, name):
		return {str(key) for key in self.vars.get(name) or ()}

	def add(self, name, value):
		self.vars[name] = [*(self.vars.get(name) or ()), value]

	def steps(self):
		"""(done, all)"""
		all = len(_things(self.number, ACTIVATOR)) + len(self.data["boss"]) + len(self.treasures)
		return all - len(self.activators) - len(self.bosses) - len(self.treasures), all

	def wave(self, kinds):
		"""Those who are alive"""
		return [self.standing[kind, place] for _, things in self.data["tiles"].values() for kind in kinds
			for place in things.get(kind, ()) if (kind, place) in self.standing]

def _running(village):
	"""The state of the quest that is on the map, or None"""
	number = _number(village)
	if not _is_played(number, village.race) or not _is_due(village):
		return None
	if _is_camp(number):
		state = _State(village, number)
		return state if state.camp is not None and state.treasures[0] in state.standing else None
	if not QUESTS[number].get("old"):
		return _State(village, number) if (village.town.get("currentQuestVars") or {}).get("spawned") else None
	state = _State(village, number)
	return state if state.treasures[0] in state.standing else None

def land(village):
	"""Numbers of the pieces that a quest needs now"""
	state = _running(village)
	if state is None or state.camp is None:
		return _CORNERS if state else set()
	x, y = _tile(state.camp)
	return {rules.land_number(x + right, y + down) for right in (0, _CAMP_SIZE - 1) for down in (0, _CAMP_SIZE - 1)}

# who is who -----------------------------------------------------------------------------------------------------------

def _is_neutral(village, item, data):
	"""Whether a building belongs to a neutral part of the quest, or of the last one that still stands there."""
	number = _number(village)
	if not (village.town.get("currentQuestVars") or {}).get("spawned"):
		number = (number - 1) % len(QUESTS)
	if number in _WAVES:
		return rules.subcat(data) in _WALLS
	quest = QUESTS.get(number, {})
	land = rules.land_number(int(item[1]), int(item[2]))
	return any(rules.land_number(*_tile(quest["tiles"][key][0])) == land for key in quest.get("neutral", ()))

def is_enemy(village, item, data):
	"""IsoElement.<init>. On the border it does not matter of which race a building is."""
	if village.is_own(item, data):
		return False
	if rules.is_unit(data):
		return data["race"] != "n"
	if rules.is_special(data):
		return False
	if rules.is_border(int(item[1]), int(item[2])):
		return (rules.subcat(data) not in (rules.FARM, _DECORATION) and int(item[0]) not in _NEUTRAL
			and not _is_neutral(village, item, data))
	return not rules.is_own_kind(data, village.race) and data["race"] != "n"

def _is_guarded(village, place):
	x, y = _tile(place)
	return any(-7 <= int(item[1]) - x <= 6 and -7 <= int(item[2]) - y <= 6 and rules.is_unit(data) and is_enemy(village, item, data)
		for item, data in village.items())

def _enemies(village):
	"""IsoEngine.countTrolls"""
	return [item for item, data in village.items() if rules.is_unit(data) and is_enemy(village, item, data)]

def ready(village, item, data, state=None):
	"""0 if this activator or treasure can be collected now, else None"""
	if rules.subcat(data) not in THINGS:
		return None
	state = state or _running(village)
	thing = int(item[0]), _place(item)
	if state is None:
		return None
	if any(activator[1:] == thing for activator in state.activators):
		return None if _is_guarded(village, thing[1]) else 0
	if state.camp is not None and _enemies(village):
		return None
	return 0 if thing in state.treasures and not state.activators and not state.bosses else None

def describe(village):
	"""Quest in types.ts"""
	state, texts = _running(village), _texts()
	if state is None:
		if not _last(village):
			return None
		number = (_number(village) - 1) % len(QUESTS)
		if not _is_played(number, village.race):
			return None
		steps = _State(village, number).steps()[1]
		title, text = QUESTS[number]["texts"][2:]
		done, place, following = steps, None, _last(village) + _wait(village)
		special = {"bosses": [], "waves": [], "says": None, "damaged": []}
	else:
		number, (title, text) = state.number, state.data["texts"][:2]
		(done, steps), place, following = state.steps(), _next_place(village, state), None
		special = _special(state, texts)
	return {"id": number, "title": texts["POPUP_" + title], "text": texts["POPUP_" + text], "step": done, "steps": steps,
		"place": place, "next": following, **special}

def _special(state, texts):
	number = state.number
	return {
		"bosses": [{"kind": kind, "behavior": _BEHAVIORS.get(number)} for _, (kind, _) in state.bosses],
		"waves": [{"kinds": list(kinds), "door": dict(zip(("kind", "x", "y"), (_DOOR, *_tile(place))))}
			for kinds, place in _WAVES.get(number, ()) if (_DOOR, place) in state.standing],
		"says": texts[_SAYS[number]] if number in _SAYS else None,
		"damaged": sorted({kind for _, things in state.data.get("tiles", {}).values() for kind in things if _subcat(kind) in _DAMAGED.get(number, ())}),
	}

def safe(village, dead):
	"""ids of the bosses that can not die yet, if the items `dead` do: nothing can hurt them before their wave is dead."""
	state = _running(village)
	if state is None or _BEHAVIORS.get(state.number) != "guarded":
		return set()
	gone = {id(item) for item in dead}
	if all(id(item) in gone for kinds, _ in _WAVES[state.number] for item in state.wave(kinds)):
		return set()
	return {id(state.standing[boss]) for _, boss in state.bosses if boss in state.standing}

def _next_place(village, state):
	enemies = _enemies(village) if state.camp is not None else ()
	if enemies:	# those of the camp first
		x, y = _tile(state.camp)
		item = min(enemies, key=lambda item: max(abs(int(item[1]) - x - _CAMP_SIZE // 2), abs(int(item[2]) - y - _CAMP_SIZE // 2)))
		return {"x": int(item[1]), "y": int(item[2])}
	for kinds, _ in _WAVES.get(state.number, ()):
		wave = state.wave(kinds)
		if wave:
			return {"x": sum(int(item[1]) for item in wave) // len(wave), "y": sum(int(item[2]) for item in wave) // len(wave)}
	places = [place for _, _, place in state.activators] or [place for _, (_, place) in state.bosses] or [place for _, place in state.treasures]
	if not places:
		return None
	x, y = _tile(places[0])
	return {"x": x, "y": y}

# begin ----------------------------------------------------------------------------------------------------------------

def _corrected(number, race):
	"""MapInitializer$.setCorrectQuest"""
	if race == "t":
		if number == 0 or number >= 15:
			return 1
		if 3 <= number <= 4:
			return 5
		if 6 <= number <= 9:
			return 10
	return {9: 10, 11: 12}.get(number, number)

def _is_played(number, race):
	quest = QUESTS.get(number, {})
	return "tiles" in quest or race in quest.get("prisoner", ())

def _is_camp(number):
	return "prisoner" in QUESTS[number]

def _next_number(number, race):
	"""Leaves out those that can not be played."""
	number = _corrected(number, race)
	while not _is_played(number, race):
		number = _corrected((number + 1) % len(QUESTS), race)
	return number

def _clean(village, pieces):
	"""MapInitializer$.safeAreaClean: also trees and wild animals disappear, but units of the player go to the town hall."""
	kept, own = [], []
	known = {id(item): data for item, data in rules.known_items(village.town)}
	for item in village.town["items"]:
		data = known.get(id(item))
		if data is None or rules.land_number(int(item[1]), int(item[2])) not in pieces:
			kept.append(item)
		elif village.is_own(item, data):
			kept.append(item)
			own.append(item)
	village.town["items"][:] = kept
	for item, place in zip(own, _places_at_town_hall(village, len(own))):
		item[1:3] = place

def _places_at_town_hall(village, count):
	if not count:
		return []
	place = next((item[1:3] for item, data in village.items() if rules.subcat(data) == rules.TOWN_HALL and village.is_own(item, data)), (50, 50))
	return list(islice(village.free_tiles(int(place[0]), int(place[1])), count))

def _build(village, number, key, choose_enemy):
	"""QuestsInMap$.spawnCustomQuestTile"""
	keep = QUESTS[number].get("keep")
	for kind, places in QUESTS[number]["tiles"][key][1].items():
		subcat = _subcat(kind)
		for place in places:
			chosen = kind
			if not keep and subcat in _CHOSEN_UNITS:
				chosen = choose_enemy()
			elif not keep and subcat == rules.TOWER:
				chosen = Constant.ID_BUILDING_TROLL_TOWER_1
			elif not keep and subcat == rules.HOUSE:
				chosen = random.choice(_HOUSES["t" if village.race == "t" else "h"])
			map_add_item(village.town, chosen, *_tile(place), orientation=int(kind == _DOOR and place in _TURNED_DOORS), timestamp=village.now)

def _build_camp(village, number, choose_enemy):
	"""QuestsInMap$.spawnSavedQuest"""
	along, across = random.randrange(100 - _CAMP_SIZE), random.choice((0, 100 - _CAMP_SIZE))
	corner, quest = random.choice((along * 100 + across, across * 100 + along)), QUESTS[number]
	level = int(village.town["level"])
	chosen = {subcat: next(kind for above, kind in table[village.race] if level > above or not above)
		for subcat, table in ((rules.TOWER, _CAMP_TOWERS), (_WALL, _CAMP_WALLS))}
	for kind, places in quest["camp"].items():
		is_unit, subcat = rules.is_unit(get_item_from_id(kind)), _subcat(kind)
		for place in places:
			new = choose_enemy() if is_unit else random.choice(_HOUSES[village.race]) if subcat == rules.HOUSE else chosen.get(subcat, kind)
			map_add_item(village.town, new, *_tile(corner + place), timestamp=village.now)
	_begin_camp(village, number, corner, corner + quest["at"])

def _begin_camp(village, number, corner, place):
	map_add_item(village.town, QUESTS[number]["prisoner"][village.race], *_tile(place), timestamp=village.now)
	village.town["currentQuestVars"] = {"spawned": True, "camp": corner, "prisoner": place}

def _build_village(village, number, choose_enemy):
	"""QuestsInMap$.spawnPrincessVillage, spawnTreasureVillage and spawnPrisonersVillage"""
	last, level, sort = _VILLAGE_SIZE - 1, int(village.town["level"]), QUESTS[number]["village"]
	along, across = random.randrange(100) - 7, random.choice((3, 83))
	along += 8 if along < 1 else -8 if along + last > 98 else 0
	left, top = random.choice(((along, across), (across, along)))
	used = set()
	def add(kind, x, y):
		data = get_item_from_id(kind)
		used.update((x - right, y - down) for right in range(int(data["width"])) for down in range(int(data["height"])))
		map_add_item(village.town, kind, left + x, top + y, timestamp=village.now)
	def add_near(kind, x, y):
		data = get_item_from_id(kind)
		size = [(right, down) for right in range(int(data["width"])) for down in range(int(data["height"]))]
		free = [(tile_x, tile_y) for tile_x in range(1, last) for tile_y in range(1, last)
			if all(tile_x - right > 0 and tile_y - down > 0 and (tile_x - right, tile_y - down) not in used for right, down in size)]
		if free:
			add(kind, *min(free, key=lambda tile: (tile[0] - x) ** 2 + (tile[1] - y) ** 2))
			return True
		return False
	def add_somewhere(kind, inside=4):
		return add_near(kind, 1 + random.randrange(last - inside), 1 + random.randrange(last - inside))

	wall, tower = Constant.ID_BUILDING_TROLL_WALL_2, Constant.ID_BUILDING_TROLL_TOWER_1
	for x in range(last + 1):
		add(wall, x, 0)
		if sort == "treasure":
			add(wall, x, last)
	for y in range(1, last):
		add(wall, 0, y)
		if sort != "treasure" or not 4 <= y <= 6:
			add(wall, last, y)
	if sort != "treasure":
		add(tower, last // 2, last)
	prisoner = QUESTS[number]["prisoner"][village.race]
	add_somewhere(prisoner)
	place = _place(village.town["items"].pop())	# _begin_camp puts it there
	hut, huts, towers, units = {
		"princess": (Constant.ID_BUILDING_TROLL_CAVE, 2, 0, 3 if level == 1 else max(-(-level // 4) + 1, 8)),
		"treasure": (Constant.ID_BUILDING_TROLL_HUT, 4, max(-(-level // 3), 2), -(-level // 4) + 4),
		"prisoners": (Constant.ID_BUILDING_TROLL_HUT, 2, 0, -(-level // 4) + 4),
	}[sort]
	for _ in range(huts):
		add_somewhere(hut)
	for _ in range(towers):
		add_somewhere(tower)
	if sort == "prisoners":
		for x, y in ((1, 1), (1, 13), (13, 1), (13, 13), (2, 1), (1, 12), (13, 2), (12, 13)):
			add_near(tower, x, y)
	for _ in range(units):
		add_somewhere(choose_enemy(), 2)
	_begin_camp(village, number, top * 100 + left, place)

def _call_bosses(village, state):
	return [orders.add(village, kind, *_tile(place)) for _, (kind, place) in state.bosses if (kind, place) not in state.standing]

def arrive(village, choose_enemy):
	"""When the village is opened: the next quest, or what is missing of this one. `choose_enemy`: kind for the level of the player"""
	if not _is_due(village):
		return
	town, number = village.town, _next_number(_number(village), village.race)
	if number != _number(village):
		town["idCurrentTreasure"], town["currentQuestVars"] = number, {}
	if _is_camp(number):
		if _running(village) is None:
			_clean(village, _BORDER)
			(_build_camp if "camp" in QUESTS[number] else _build_village)(village, number, choose_enemy)
	elif QUESTS[number].get("old"):
		if _running(village) is None:
			_clean(village, _BORDER)
			for key in QUESTS[number]["tiles"]:
				_build(village, number, key, choose_enemy)
	else:
		_continue(village, number, choose_enemy)

def _continue(village, number, choose_enemy):
	quest, state = QUESTS[number], _State(village, number)
	begins = not state.vars.get("spawned")
	if not begins and not state.activators and not state.bosses and (state.done("treasure") or not state.treasures):
		_finish(village, number, _END_PLACE.get(number))
		return
	if begins:
		_clean(village, _CORNERS)
	done = state.done("activators")
	for key, (corner, things) in quest["tiles"].items():
		# if the activator, the treasure or the boss still stands there, the rest of the tile is as the player left it
		signs = [(kind, place) for kind, places in things.items() if _subcat(kind) in THINGS for place in places] or quest["boss"]
		if key in done or not begins and any(tuple(sign) in state.standing for sign in signs):
			continue
		_clean(village, {rules.land_number(*_tile(corner))})
		_build(village, number, key, choose_enemy)
	if begins:
		village.town["currentQuestVars"] = {**state.vars, "spawned": True}
		helpers = quest.get("helpers", ())
		for kind, (x, y) in zip(helpers, _places_at_town_hall(village, len(helpers))):
			orders.add(village, kind, x, y)
	state = _State(village, number)
	if not state.activators:
		_call_bosses(village, state)

# end ------------------------------------------------------------------------------------------------------------------

def _finish(village, number, place=None):
	"""QuestsInMap$.finalizeQuest and CustomQuestNew.giveRewards. Units appear at `place`, without one they go to the storage."""
	town, quest = village.town, QUESTS.get(number, {})
	for level, gold, xp in _REWARDS:
		if town["level"] <= level:
			orders.reward(village, [rules.price("gold", gold), rules.price("xp", xp)])
			break
	town["timestampLastTreasure"], town["idCurrentTreasure"], town["currentQuestVars"] = village.now, (number + 1) % len(QUESTS), {}

	changes, rewards = [], quest["freed"][village.race] if _is_camp(number) else quest.get("rewards", ())
	rewards = [random.choice(_VILLAGERS) if kind == "villager" else kind for kind in rewards]
	for index, kind in enumerate(rewards):
		if place is None or not rules.is_unit(get_item_from_id(kind)):
			orders.reward(village, [{"kind": kind, "count": 1}])
			continue
		x, y = _tile(place)
		if quest.get("old"):
			x += index		# CQuest of the statues: placeSkeletonReward
		else:
			x, y = next(village.free_tiles(max(0, x - 1), max(0, y - 1)))
		changes.append(orders.add(village, kind, x, y))
		village.got.append({"kind": kind, "count": 1})
	return changes

def _with_ready(village, act):
	"""The changes of `act`, and those activators and treasures that can be collected now or not any more."""
	def look():
		state = _running(village)
		return [(item, data, ready(village, item, data, state)) for item, data in village.items() if rules.subcat(data) in THINGS] if state else []
	before = {id(item): is_ready for item, _, is_ready in look()}
	changes = act()
	return changes + [orders.changed(village, item, data) for item, data, is_ready in look() if before.get(id(item), is_ready) != is_ready]

def collect(village, item, data):
	"""Command: an activator or a treasure"""
	state, thing = _running(village), (int(item[0]), _place(item))
	if state is None or not (thing in state.treasures or any(activator[1:] == thing for activator in state.activators)):
		raise orders.Refused("notAllowed")
	if ready(village, item, data, state) is None:
		raise orders.Refused("notReady")
	if thing in state.treasures:
		return [orders.remove(village, item), *_finish(village, state.number, thing[1])]
	return _with_ready(village, lambda: _activate(village, state, thing))

def _activate(village, state, thing):
	key = next(key for key, *activator in state.activators if tuple(activator) == thing)
	around = [state.standing[kind, place] for kind, places in state.data["tiles"][key][1].items() if _subcat(kind) == _ATREZZO
		for place in places if (kind, place) in state.standing]
	changes = [orders.remove(village, item) for item in [state.standing[thing], *around]]
	add_map_currency(village.town, "xp", rules.number(get_item_from_id(thing[0]), "collect_xp"))
	if not state.old:
		state.add("activators", key)
	if len(state.activators) > 1:
		return changes
	if not state.data["boss"] and not state.treasures:
		return changes + _finish(village, state.number, thing[1])
	return changes + _call_bosses(village, state)

def fight(village, kill):
	"""`kill()` removes the dead and returns the changes. What the quest does then: doors, dead bosses, the end"""
	return _with_ready(village, lambda: kill() + _after_fight(village))

def _after_fight(village):
	state = _running(village)
	if state is None:
		return []
	changes = [orders.remove(village, state.standing[_DOOR, place]) for kinds, place in _WAVES.get(state.number, ())
		if (_DOOR, place) in state.standing and not state.wave(kinds)]
	if state.old or state.activators:
		return changes
	for index, boss in state.bosses:
		if boss not in state.standing:
			state.add("boss", index)
	if state.treasures or _State(village, state.number).bosses:
		return changes
	return changes + _finish(village, state.number, _END_PLACE.get(state.number))
