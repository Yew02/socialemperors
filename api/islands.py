"""
The islands on the map of the world: Quest, QuestBase and the classes above the single islands in the Flash client (`rules` in island_data.py).

An island is only in memory, with the session of the player. The client calculates the fight and says who died, like in the
village; what that is worth is decided here. Only the end of the battle changes the save: dead units, gold, xp, honor and stars.
"""
import copy
import json
import math
import random
from collections import Counter

from constants import Constant
from get_game_config import get_game_config, get_item_from_id
from op import cmd_end_quest, cmd_start_quest, cmd_start_quest_new
from quests import get_quest_map

from api import describe, drops, magic, rules
from api.island_data import ISLANDS, NAMES, PLACES, PLAYABLE
from api.orders import Refused

SIZE, PIECE, SEA = 100, 20, 5	# tiles of the map and of a piece of the ground, number of an empty piece
STARS = 3
VERSION = None	# of the Flash client, op.py does not use it for quests
_NEUTRAL = {Constant.SUBCATFUNC_TREASURE, Constant.SUBCATFUNC_BUILDING_DECO, Constant.SUBCATFUNC_ATREZZO}
_NO_SOLDIERS = {Constant.SUBCATFUNC_UNIT_PEASANT, Constant.SUBCATFUNC_UNIT_COW, Constant.SUBCATFUNC_UNIT_SHEEP, Constant.SUBCATFUNC_UNIT_HORSE,
	Constant.SUBCATFUNC_UNIT_SETTLER, Constant.SUBCATFUNC_UNIT_BOAR, Constant.SUBCATFUNC_UNIT_CART}

_KAMIKAZES = {Constant.ID_UNIT_KAMIKAZE, Constant.ID_UNIT_SIEGE_FIRECANON}	# QuestIslaKamikazes: they fight for the player
_ANIMALS = {Constant.SUBCATFUNC_UNIT_COW, Constant.SUBCATFUNC_UNIT_SHEEP, Constant.SUBCATFUNC_UNIT_HORSE, Constant.SUBCATFUNC_UNIT_BOAR}
TEAM = 20	# SelectionTeamWindow

def _globals():
	return get_game_config()["globals"]

# before the battle ----------------------------------------------------------------------------------------------------

def army(village):
	"""{kind: count} of the units that can go: IsoEngine.getCurrentArmy"""
	return Counter(int(item[0]) for item, data in village.items()
		if rules.is_unit(data) and village.is_own(item, data) and rules.subcat(data) not in _NO_SOLDIERS)

def _limit(kind):
	"""How many of a kind can be in a team, 0: any"""
	return rules.number(get_item_from_id(kind), "units_limit")

def _is_god(kind):
	"""QuestIslaGodGeneric.requiredGroups"""
	return get_item_from_id(kind).get("groups") in ("god", "colossus")

def _is_team(number, soldiers):
	"""SelectionTeamWindow.selectionComplete"""
	island = ISLANDS[number]
	return (not island["team"] or soldiers.total() <= TEAM and all(not _limit(kind) or count <= _limit(kind) for kind, count in soldiers.items())
		and sum(count for kind, count in soldiers.items() if _is_god(kind)) >= island["gods"])

def _stars(save, number):
	return int(save["privateState"].get("questsRank", {}).get(number) or 0)

def _level(number):
	return int(_globals()["QUESTS_MIN_LEVELS"].get(number) or 0)

def _is_locked(village, number):
	"""PopupQuestsManager. Islands that can not be played here are not in the way of the next one."""
	save = village.save
	order, unlocked = _globals()["ISLE_ORDER"], save["privateState"].get("unlockedQuestIndex")
	if number in _globals()["UNLOCKED_FOREVER_QUESTS"]:
		return False
	if _level(number) > int(village.town["level"]):
		return True
	index = order.index(number)
	before = next((place for place in range(index - 1, -1, -1) if order[place] in PLAYABLE), None)
	return index > int(unlocked or 0) and before is not None and not _stars(save, order[before])

def _gold(save, number, difficulty):
	"""QuestBase.divideReward"""
	share = _globals()["QUEST_GOLD_REWARD_MULTYPLIERS"][difficulty - 1]
	again = _globals()["QUEST_GOLD_REWARD_REPLAYED"] if _stars(save, number) >= difficulty else 1
	return int(_globals()["QUEST_GOLD_REWARD"][ISLANDS[number]["tag"]]["g"] * share * again)

def _name(number):
	return str((get_item_from_id(NAMES.get(number)) or {}).get("name", ""))

def overview(village):
	"""For the map of the islands"""
	save, soldiers = village.save, army(village)
	return {
		"islands": [{
			"id": number,
			"name": _name(number),
			"x": x,
			"y": y,
			"stars": _stars(save, number),
			"locked": _is_locked(village, number),
			"level": _level(number),
			"playable": number in PLAYABLE,
			"text": rules.literal(ISLANDS[number]["text"]).strip() if number in PLAYABLE else "",
			"team": {"most": TEAM, "gods": ISLANDS[number]["gods"]} if number in PLAYABLE and ISLANDS[number]["team"] else None,
			"gold": [_gold(save, number, difficulty) for difficulty in range(1, STARS + 1)] if number in PLAYABLE else [],
		} for number, (x, y) in zip(_globals()["ISLE_ORDER"], PLACES)],
		"army": [{"kind": kind, "count": count, "limit": _limit(kind), "god": _is_god(kind)} for kind, count in sorted(soldiers.items())],
		"kinds": describe.kinds(soldiers, village.race),
	}

# the island -----------------------------------------------------------------------------------------------------------

class Thing:
	__slots__ = ("kind", "x", "y", "orientation", "own", "enemy", "guest", "ready")

	def __init__(self, kind, x, y, orientation=0, own=False, enemy=False, guest=False):
		self.kind, self.x, self.y, self.orientation = int(kind), int(x), int(y), int(orientation)
		self.own, self.enemy, self.guest, self.ready = own, enemy, guest, None	# guest: does not belong to the player

	@property
	def data(self):
		return get_item_from_id(self.kind)

	@property
	def ref(self):
		return self.kind, self.x, self.y

	def describe(self):
		return {"kind": self.kind, "x": self.x, "y": self.y, "orientation": min(max(0, self.orientation), rules.orientations(self.data) - 1),
			"ready": self.ready, "own": self.own, "enemy": self.enemy, "activity": None}

class Island:
	"""`soldiers`: {kind: count}"""
	def __init__(self, save, number, difficulty, soldiers, town=0):
		self.number, self.difficulty, self.data = number, difficulty, ISLANDS[number]
		self.things, self.sent, self.killed = [], Counter(soldiers), Counter()
		self.gold = self.xp = 0
		self.town = town	# where the soldiers are from
		self.result = self.status = None
		self._load()
		self._multiply()
		self._land()
		gold = _gold(save, number, difficulty)
		self.gold_units = sum(self._has_gold(thing) for thing in self.things)
		self.gold_each = int(gold / 2 / self.gold_units) if self.gold_units else 0
		self.gold_end = int(gold / 2)

	def copy(self):
		"""For a command that could fail"""
		result = copy.copy(self)
		result.things, result.killed = [copy.copy(thing) for thing in self.things], Counter(self.killed)
		return result

	# building it

	def _load(self):
		"""mapLoaded"""
		is_civilization = self.data["rules"] == "civilization"
		neutral = _NEUTRAL
		if is_civilization:
			neutral = {Constant.SUBCATFUNC_ATREZZO}
			if self.data["class"] == "QuestIslaAtlantis":
				neutral |= {Constant.SUBCATFUNC_BUILDING_WALL, Constant.SUBCATFUNC_BUILDING_DECO}
		guests, items = Counter(dict(self.data["guests"])), get_quest_map(self.number)["maps"][0]["items"]
		for item in items.values() if type(items) is dict else items:
			data = get_item_from_id(item[0])
			if data is None:
				continue
			is_neutral = not rules.is_unit(data) and rules.subcat(data) in neutral
			is_guest = guests[int(item[0])] > 0
			if self.data["class"] == "QuestIslaKamikazes":
				is_guest = int(item[0]) in _KAMIKAZES
			elif is_guest:
				guests[int(item[0])] -= 1
			self.things.append(Thing(*item[:4], own=is_guest, enemy=not is_neutral and not is_guest, guest=is_guest))
		self._used = {tile for thing in self.things for tile in rules.footprint(thing.data, thing.x, thing.y)}

	def _is_sea(self, x, y):
		return self.data["ground"][y // PIECE * 5 + x // PIECE] == SEA

	def _free_tile(self, x, y):
		"""IsoEngine.encontrarTileProximaLibre: the nearest one. Nobody else gets it."""
		for distance in range(SIZE):
			ring = [(tile_x, tile_y) for tile_y in range(max(0, y - distance), min(SIZE, y + distance + 1))
				for tile_x in range(max(0, x - distance), min(SIZE, x + distance + 1))
				if max(abs(tile_x - x), abs(tile_y - y)) == distance and (tile_x, tile_y) not in self._used and not self._is_sea(tile_x, tile_y)]
			if ring:
				tile = min(ring, key=lambda tile: (tile[0] - x) ** 2 + (tile[1] - y) ** 2)
				self._used.add(tile)
				return tile
		return x, y

	def _multiply(self):
		"""QuestBase.difficulty: every enemy twice or three times"""
		for thing in self._alive():
			if self.data["rules"] == "civilization" and rules.subcat(thing.data) in _ANIMALS:
				continue
			for _ in range(self.difficulty - 1):
				self.things.append(Thing(thing.kind, *self._free_tile(thing.x, thing.y), enemy=True))

	def _land(self):
		"""MapInitializer.spawnAssaultArrayId"""
		for kind, count in self.sent.items():
			for _ in range(count):
				self.things.append(Thing(kind, *self._free_tile(*self.data["start"]), own=True))

	# during the battle

	def _alive(self, own=False):
		return [thing for thing in self.things if (thing.own if own else thing.enemy) and rules.is_unit(thing.data)]

	def _left(self):
		"""What has to be gone to win: winCondition"""
		if self.data["rules"] == "civilization":
			return [thing for thing in self.things if thing.enemy and rules.subcat(thing.data) == rules.TOWN_HALL]
		return self._alive()

	def _has_gold(self, thing):
		return thing.enemy and rules.number(thing.data, "attack") > 0 and rules.number(thing.data, "collect") == 0

	def _take(self, refs, fits):
		"""Those that are there, every one once."""
		wanted, found, rest = Counter((ref["kind"], ref["x"], ref["y"]) for ref in refs), [], []
		for thing in self.things:
			if wanted[thing.ref] > 0 and fits(thing):
				wanted[thing.ref] -= 1
				found.append(thing)
			else:
				rest.append(thing)
		self.things = rest
		return found

	def fight(self, village, command):
		"""QuestBase.elementKilled. Wins the battle if there is no treasure to be opened after it (QuestIslaTrollsGeneric)."""
		kind = self.data["rules"]
		killed = self._take(command["killed"], lambda thing: thing.enemy)
		lost = self._take(command["lost"], lambda thing: thing.own)
		for thing in killed:
			self.xp += rules.number(thing.data, "collect_xp")
			if self._has_gold(thing):
				self.gold += self.gold_each
			drops.on_island(village, thing.ref, thing.data, kind in ("hard", "god"), kind == "hard")
		self.xp = min(self.xp, int(_globals()["MAX_XP_GOD_QUEST" if kind == "god" else "MAX_XP_QUEST"]))
		for thing in lost:
			# healers come back in Flash as well, it does not count them
			if not thing.guest and rules.number(thing.data, "attack") > 0:
				self.killed[thing.kind] += 1
		changes = [{"type": "removed", "item": describe.item_ref(thing.ref)} for thing in killed + lost]
		if killed and not self._left() and kind != "trolls":
			self.gold += self.gold_end
			self.finish(village.save, True)
			village.note("island", 1, int(self.number), self.difficulty)
		elif killed and not self._alive():
			for chest in self.things:
				if chest.ready is None and rules.subcat(chest.data) == Constant.SUBCATFUNC_TREASURE:
					chest.ready = 1
					changes.append({"type": "changed", "from": describe.item_ref(chest.ref), "item": chest.describe()})
		return changes

	def open_chest(self, ref):
		chest = next((thing for thing in self.things if thing.ref == (ref["kind"], ref["x"], ref["y"])), None)
		if chest is None or chest.ready is None:
			raise Refused("notReady" if chest else "notFound")
		self.things.remove(chest)
		self.gold += self.gold_end
		return [{"type": "removed", "item": describe.item_ref(chest.ref)}]

	def finish(self, save, won):
		"""Quest.end, recoverUnits, sendResults. The save has what happened after this."""
		dead = list(self.killed.elements())
		percent = int(_globals()["PERCENT_UNITS_RECOVERED_ISLE"])
		lost = Counter(random.sample(dead, len(dead) - math.ceil(len(dead) * percent / 100)))
		info, before = save["playerInfo"], int(save["playerInfo"]["honor_points"])
		units = [[kind, count, self.killed[kind], self.killed[kind] - lost[kind]] for kind, count in self.sent.items()]
		cmd_end_quest(save, None, [json.dumps({"map": self.town, "resources": {"g": self.gold, "x": self.xp}, "units": units, "win": int(won),
			"voluntary_end": int(not won), "quest_id": self.number, "difficulty": self.difficulty, "set_unlocked_index": 1})], VERSION, self.town)
		self.result = {
			"won": won,
			"honor": int(info["honor_points"]) - before,
			"lost": [{"kind": kind, "count": count} for kind, count in sorted(lost.items())],
			"recovered": len(dead) - lost.total(),
		}

	def describe(self):
		x, y = self.data["start"]
		return {
			"id": self.number,
			"name": _name(self.number),
			"text": rules.literal(self.data["text"]).strip(),
			"difficulty": self.difficulty,
			"terrain": self.data["terrain"],
			"ground": self.data["ground"],
			"start": {"x": x, "y": y},
			"goal": "halls" if self.data["rules"] == "civilization" else "enemies",
			"enemies": len(self._left()),
			"gold": self.gold,
			"xp": self.xp,
			"result": self.result,
		}

# commands -------------------------------------------------------------------------------------------------------------

def start(village, command):
	number, difficulty = command["island"], command["difficulty"]
	if number not in PLAYABLE or not 1 <= difficulty <= STARS or difficulty > _stars(village.save, number) + 1 or _is_locked(village, number):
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
	island = Island(village.save, number, difficulty, soldiers, village.number)
	cmd_start_quest(village.save, None, [number, village.number], VERSION, village.number)
	cmd_start_quest_new(village.save, None, [], VERSION, village.number)
	island.status = status(village)
	return island

def status(village):
	"""Nothing of the village can be used on an island."""
	return {**describe.status(village), "training": {}, "storage": [], "unitStorage": None, "land": [{"x": 0, "y": 0, "width": SIZE, "height": SIZE}],
		"landOffer": None, "market": None, "goals": [], "daily": None, "dragons": None, "monsters": None, "quest": None}

_ONLY_IN_VILLAGE = {"sell": None, "collect": None, "accepts": None, "trains": None, "upgrade": None, "window": None, "worker": False, "home": False, "harvest": False}

def describe_island(village, island):
	"""VillageData"""
	items, info = [thing.describe() for thing in island.things], village.save["playerInfo"]
	kinds = describe.kinds({thing.kind for thing in island.things} | magic.kinds(island.status), village.race)
	return {
		"player": {"id": str(info["pid"]), "name": str(info["name"])},
		"readOnly": False,
		**island.status,
		"island": island.describe(),
		"spellbook": magic.book(),
		"time": village.now,
		"items": items,
		"kinds": {number: {**kind, **_ONLY_IN_VILLAGE} for number, kind in kinds.items()},
	}

def run(village, island, command):
	"""What the player does on an island. Returns the changes."""
	if island.result is not None:
		raise Refused("notAllowed")
	if command["type"] == "fight":
		changes = island.fight(village, command)
		if island.result is None and not island._alive(own=True):
			island.finish(village.save, False)
		return changes
	if command["type"] == "collect":
		changes = island.open_chest(command["item"])
		island.finish(village.save, True)
		village.note("island", 1, int(island.number), island.difficulty)
		return changes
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
