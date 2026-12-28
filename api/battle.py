"""
A battle on an island: Quest, QuestBase and the classes above the single islands in the Flash client (`rules` in island_data.py).
Islands where more happens have a class of their own in bosses.py.

An island is only in memory, with the session of the player. The client calculates the fight and says who died, like in the
village; what that is worth is decided here. Only the end of the battle changes the save: dead units, gold, xp, honor and stars.
"""
import copy
import json
import math
import random
from collections import Counter

from constants import Constant
from engine import add_store_item
from get_game_config import get_game_config, get_item_from_id
from op import cmd_end_quest
from quests import get_quest_map

from api import describe, drops, rules
from api.island_data import ISLANDS, NAMES
from api.orders import Refused

SIZE, PIECE, SEA = 100, 20, 5	# tiles of the map and of a piece of the ground, number of an empty piece
STARS = 3
OPEN = 2	# added to the orientation of a gate: IsoBuilding.abrirCerrarMuralla
VERSION = None	# of the Flash client, op.py does not use it for quests
_NEUTRAL = {Constant.SUBCATFUNC_TREASURE, Constant.SUBCATFUNC_BUILDING_DECO, Constant.SUBCATFUNC_ATREZZO}
_KAMIKAZES = {Constant.ID_UNIT_KAMIKAZE, Constant.ID_UNIT_SIEGE_FIRECANON}	# QuestIslaKamikazes: they fight for the player
_ANIMALS = {Constant.SUBCATFUNC_UNIT_COW, Constant.SUBCATFUNC_UNIT_SHEEP, Constant.SUBCATFUNC_UNIT_HORSE, Constant.SUBCATFUNC_UNIT_BOAR}

def settings():
	return get_game_config()["globals"]

def stars_of(save, number):
	return int(save["privateState"].get("questsRank", {}).get(number) or 0)

def gold_of(save, number, difficulty):
	"""QuestBase.divideReward"""
	share = settings()["QUEST_GOLD_REWARD_MULTYPLIERS"][difficulty - 1]
	again = settings()["QUEST_GOLD_REWARD_REPLAYED"] if stars_of(save, number) >= difficulty else 1
	return int(settings()["QUEST_GOLD_REWARD"].get(ISLANDS[number]["tag"], {"g": 0})["g"] * share * again)

def name_of(number):
	return str((number in NAMES and get_item_from_id(NAMES[number]) or {}).get("name", ""))

# the island -----------------------------------------------------------------------------------------------------------

class Thing:
	__slots__ = ("kind", "x", "y", "orientation", "own", "enemy", "guest", "ready", "group", "open", "look")

	def __init__(self, kind, x, y, orientation=0, own=False, enemy=False, guest=False):
		self.kind, self.x, self.y, self.orientation = int(kind), int(x), int(y), int(orientation)
		self.own, self.enemy, self.guest, self.ready = own, enemy, guest, None	# guest: does not belong to the player
		# number of the enemies that something waits for, an open gate, which of its pictures
		self.group, self.open, self.look = None, False, 0

	@property
	def data(self):
		return get_item_from_id(self.kind)

	@property
	def ref(self):
		return self.kind, self.x, self.y

	def describe(self):
		return {"kind": self.kind, "x": self.x, "y": self.y, "orientation": min(max(0, self.orientation), rules.orientations(self.data) - 1) + (OPEN if self.open else 0),
			"ready": self.ready, "own": self.own, "enemy": self.enemy, "activity": None, **({"look": self.look} if self.look else {})}

class Island:
	"""`soldiers`: {kind: count}"""
	recovers = "PERCENT_UNITS_RECOVERED_ISLE"	# getRecoveredUnitsPercentage
	needs_army = True	# it is over when nobody of the player is left
	opens_next = True	# set_unlocked_index
	prizes = {}	# race: {kind: count}, sendResults

	def __init__(self, save, number, difficulty, soldiers, town=0):
		self.number, self.difficulty, self.data = number, difficulty, ISLANDS[number]
		self.things, self.sent, self.killed = [], Counter(soldiers), Counter()
		self.gold = self.xp = 0
		self.town = town	# where the soldiers are from
		self.result = self.status = None
		self.stats = {}	# kind: what is different here
		self.coming = {kind for kinds in self.prizes.values() for kind in kinds}	# that appear later
		self._load()
		self._multiply()
		self._land()
		gold = gold_of(save, number, difficulty)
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
		guests, items = Counter(dict(self.data["guests"])), get_quest_map(self.number)["maps"][0]["items"]
		for item in items.values() if type(items) is dict else items:
			data = get_item_from_id(item[0])
			if data is None:
				continue
			is_neutral = not rules.is_unit(data) and self._is_neutral(rules.subcat(data))
			is_guest = guests[int(item[0])] > 0
			if self.data["class"] == "QuestIslaKamikazes":
				is_guest = int(item[0]) in _KAMIKAZES
			elif is_guest:
				guests[int(item[0])] -= 1
			self.things.append(Thing(*item[:4], own=is_guest, enemy=not is_neutral and not is_guest, guest=is_guest))
		self._used = {tile for thing in self.things for tile in rules.footprint(thing.data, thing.x, thing.y)}

	def _is_neutral(self, subcat):
		"""Of a building"""
		if self.data["class"] == "QuestIslaAtlantis":
			return subcat in {Constant.SUBCATFUNC_ATREZZO, Constant.SUBCATFUNC_BUILDING_WALL, Constant.SUBCATFUNC_BUILDING_DECO}
		return subcat == Constant.SUBCATFUNC_ATREZZO if self.data["rules"] == "civilization" else subcat in _NEUTRAL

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
				self.things[-1].group = thing.group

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

	def _xp(self, thing):
		return rules.number(thing.data, "collect_xp")

	def _killed(self, killed):
		"""Something happens because of these. Returns more changes."""
		if self.data["rules"] != "trolls" or self._alive():
			return []
		chests = [thing for thing in self.things if thing.ready is None and rules.subcat(thing.data) == Constant.SUBCATFUNC_TREASURE]
		return [self._make_ready(chest) for chest in chests]

	def _make_ready(self, thing):
		"""It can be collected now."""
		thing.ready = 1
		return self._changed(thing)

	def _changed(self, thing):
		return {"type": "changed", "from": describe.item_ref(thing.ref), "item": thing.describe()}

	def _is_won(self):
		"""By the dead. If there is a treasure, it has to be opened after it (QuestIslaTrollsGeneric)."""
		return self.data["rules"] != "trolls" and not self._left()

	def fight(self, village, command):
		"""QuestBase.elementKilled"""
		kind = self.data["rules"]
		killed = self._take(command["killed"], lambda thing: thing.enemy)
		lost = self._take(command["lost"], lambda thing: thing.own)
		for thing in killed:
			self.xp += self._xp(thing)
			if self._has_gold(thing):
				self.gold += self.gold_each
			drops.on_island(village, thing.ref, thing.data, kind in ("hard", "god"), kind == "hard")
		self.xp = min(self.xp, int(settings()["MAX_XP_GOD_QUEST" if kind == "god" else "MAX_XP_QUEST"]))
		for thing in lost:
			# healers come back in Flash as well, it does not count them
			if not thing.guest and rules.number(thing.data, "attack") > 0:
				self.killed[thing.kind] += 1
		changes = [{"type": "removed", "item": describe.item_ref(thing.ref)} for thing in killed + lost]
		if killed:
			changes += self._killed(killed)
			if self._is_won():
				self._win(village)
		return changes

	def _win(self, village):
		"""QuestBase.winEvent"""
		self.gold += self.gold_end
		self.finish(village.save, True)
		for kind, count in self.prizes.get(village.race, {}).items():
			add_store_item(village.town, kind, count)
			self.result["prizes"].append({"kind": kind, "count": count})
		village.note("island", 1, int(self.number), self.difficulty)

	def _take_ready(self, ref):
		thing = next((thing for thing in self.things if thing.ref == (ref["kind"], ref["x"], ref["y"])), None)
		if thing is None or thing.ready is None:
			raise Refused("notReady" if thing else "notFound")
		self.things.remove(thing)
		return thing, [{"type": "removed", "item": describe.item_ref(thing.ref)}]

	def collect(self, village, ref):
		"""The treasure"""
		_, changes = self._take_ready(ref)
		self._win(village)
		return changes

	def finish(self, save, won):
		"""Quest.end, recoverUnits, sendResults. The save has what happened after this."""
		dead = list(self.killed.elements())
		percent = int(settings()[self.recovers])
		lost = Counter(random.sample(dead, len(dead) - math.ceil(len(dead) * percent / 100)))
		info, before = save["playerInfo"], int(save["playerInfo"]["honor_points"])
		units = [[kind, count, self.killed[kind], self.killed[kind] - lost[kind]] for kind, count in self.sent.items()]
		cmd_end_quest(save, None, [json.dumps({"map": self.town, "resources": {"g": self.gold, "x": self.xp}, "units": units, "win": int(won),
			"voluntary_end": int(not won), "quest_id": self.number, "difficulty": self.difficulty, "set_unlocked_index": int(self.opens_next)})], VERSION, self.town)
		self.result = {
			"won": won,
			"honor": int(info["honor_points"]) - before,
			"lost": [{"kind": kind, "count": count} for kind, count in sorted(lost.items())],
			"recovered": len(dead) - lost.total(),
			"prizes": [],
		}

	def _goal(self):
		"""What the player has to do, and how often"""
		return "halls" if self.data["rules"] == "civilization" else "enemies", len(self._left())

	def describe(self):
		(x, y), (goal, count) = self.data["start"], self._goal()
		return {
			"id": self.number,
			"name": name_of(self.number),
			"text": rules.literal(self.data["text"]).strip(),
			"difficulty": self.difficulty,
			"terrain": self.data["terrain"],
			"ground": self.data["ground"],
			"start": {"x": x, "y": y},
			"goal": goal,
			"enemies": count,
			"bosses": [],
			"waves": [],
			"survival": None,
			"raid": None,
			"gold": self.gold,
			"xp": self.xp,
			"result": self.result,
		}
