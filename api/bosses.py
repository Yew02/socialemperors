"""
Islands where more happens than a battle: QuestIslaHeroes and the QuestBoss* classes of the Flash client. What the bosses do is in
webclient/src/game/giants.ts.
"""
from constants import Constant

from api import forge, rules
from api.battle import Island, Thing, stars_of
from api.island_data import ISLANDS

class Heroes(Island):
	"""Seven parts of a fortress. When everybody in one of them is dead, its gate opens."""
	AREAS = ((54, 75, 71, 96), (19, 74, 36, 95), (19, 50, 37, 65), (54, 50, 73, 65), (54, 24, 71, 40), (19, 24, 35, 40), (30, 1, 60, 16))	# doorAreaOfInfluence

	def _is_neutral(self, subcat):
		return subcat != Constant.SUBCATFUNC_BUILDING_TOWER

	def _load(self):
		super()._load()
		for thing in self.things:
			if rules.is_unit(thing.data) or rules.subcat(thing.data) == Constant.SUBCATFUNC_BUILDING_DOOR:
				thing.group = next((number for number, (left, top, right, bottom) in enumerate(self.AREAS)
					if left <= thing.x <= right and top <= thing.y <= bottom), None)

	def _killed(self, killed):
		left, changes = {thing.group for thing in self._alive()}, []
		for gate in self.things:
			if rules.subcat(gate.data) == Constant.SUBCATFUNC_BUILDING_DOOR and not gate.open and gate.group not in left:
				gate.open = True
				changes.append(self._changed(gate))
		return changes

class Boss(Island):
	"""Nobody is there twice or three times, the boss is stronger instead."""
	recovers = "PERCENT_UNITS_RECOVERED_BOSS"
	BOSS = None	# its kind

	def _multiply(self):
		pass

	def _is_neutral(self, subcat):
		return subcat != rules.TOWN_HALL and subcat != Constant.SUBCATFUNC_BUILDING_TOWER

	def _add(self, kind, x, y, **sides):
		"""Next to a tile"""
		thing = Thing(kind, *self._free_tile(x, y), **sides)
		self.things.append(thing)
		return thing

	def _change(self, kind, **changed):
		self.stats[kind] = changed

	def _bosses(self):
		return [thing for thing in self.things if thing.enemy and thing.kind == self.BOSS]

	def _left(self):
		return self._bosses()

	def _goal(self):
		return "boss", int(self.result is None)

def _added(thing, after=0):
	return {"type": "added", "item": thing.describe(), **({"after": after} if after else {})}

class Activators(Boss):
	"""Every enemy belongs to one of four things. When all of its enemies are dead it can be collected, and after all four the boss comes."""
	GOAL, LIFE = None, (1, 2, 2)	# DIFFICULTY_MULT_*_LIFE, the attack stays the same
	SECOND = (3, 0)	# where another boss is with three stars

	def _load(self):
		super()._load()
		self.activators = {}
		for thing in self.things:
			group, subcat = self._group(thing.x, thing.y), rules.subcat(thing.data)
			if subcat == Constant.SUBCATFUNC_ACTIVATOR:
				self.activators[group] = thing	# the last one, others are only there
			elif thing.enemy and thing.kind != self.BOSS and self._counts(thing):
				thing.group = group
		for group, activator in self.activators.items():
			activator.group = group
		self.coming.add(self.BOSS)
		self._change(self.BOSS, life=int(self._life() * self.LIFE[self.difficulty - 1]))
		if self._bosses():
			self._call_second()

	def _life(self):
		return rules.number(Thing(self.BOSS, 0, 0).data, "life")

	def _counts(self, thing):
		return rules.is_unit(thing.data)

	def _call_second(self):
		boss = self._bosses()[0]
		return [self._add(self.BOSS, boss.x + self.SECOND[0], boss.y + self.SECOND[1], enemy=True)] if self.difficulty == 3 else []

	def _closed(self):
		return [thing for thing in self.things if thing.group is not None and rules.subcat(thing.data) == Constant.SUBCATFUNC_ACTIVATOR]

	def _killed(self, killed):
		left = {thing.group for thing in self.things if thing.enemy}
		return [self._make_ready(thing) for thing in self._closed() if thing.ready is None and thing.group not in left]

	def _xp(self, thing):
		return super()._xp(thing) if thing.group is not None else 0

	def _is_won(self):
		return not self._closed() and not self._bosses()

	def collect(self, village, ref):
		activator, changes = self._take_ready(ref)
		return changes + self._collected(activator) + (self._open() if not self._closed() else [])

	def _collected(self, activator):
		return []

	def _statue(self):
		return next(thing for thing in self.things if rules.subcat(thing.data) == Constant.SUBCATFUNC_STATUE_BOSS)

	def _remove(self, thing):
		self.things.remove(thing)
		self._used -= set(rules.footprint(thing.data, thing.x, thing.y))
		return {"type": "removed", "item": {"kind": thing.kind, "x": thing.x, "y": thing.y}}

	def _open(self):
		"""enableBoss"""
		raise NotImplementedError

	def _goal(self):
		closed = len(self._closed())
		return (self.GOAL, closed) if closed else super()._goal()

class Yeti(Activators):
	"""It is behind a gate that needs four keys. Penguins come out where a key was."""
	BOSS, GOAL = Constant.ID_UNIT_BOSS_YETI, "keys"
	SECOND = (0, 3)
	PLACES = ((18, 38), (18, 59), (29, 79), (58, 78))
	PENGUINS = ((1, 1), (-2, 1), (1, -2))
	prizes = {"h": {Constant.ID_UNIT_MOUNTED_4: 1}, "t": {Constant.ID_UNIT_TROLL_BATTLE: 1}}

	def _load(self):
		super()._load()
		self.coming.add(Constant.ID_UNIT_PENGUIN)

	def _group(self, x, y):
		return min(range(4), key=lambda number: (x - self.PLACES[number][0]) ** 2 + (y - self.PLACES[number][1]) ** 2)

	def _collected(self, activator):
		changes = [_added(self._add(Constant.ID_UNIT_PENGUIN, activator.x + x, activator.y + y, own=True, guest=True)) for x, y in self.PENGUINS]
		if self._closed():
			gate = self._statue()
			gate.look += 1
			changes.append(self._changed(gate))
		return changes

	def _open(self):
		return [self._remove(self._statue())]

	def _is_won(self):
		"""Also if it was shot over the gate."""
		return not self._bosses()

class Golem(Activators):
	"""A statue comes to life."""
	BOSS, GOAL = Constant.ID_UNIT_BOSS_GOLEM, "gems"
	prizes = {race: {Constant.ID_UNIT_GOLEM: 1} for race in "ht"}

	def _load(self):
		super()._load()
		for number, gem in self.activators.items():
			gem.look = number

	def _group(self, x, y):
		return (x > 50) + 2 * (y > 54)

	def _open(self):
		statue = self._statue()
		changes = [self._remove(statue)]
		return changes + [_added(boss) for boss in (self._add(self.BOSS, statue.x, statue.y, enemy=True), *self._call_second())]

class Worm(Activators):
	"""It comes out of the ground in the middle."""
	BOSS, GOAL = Constant.ID_UNIT_BOSS_ROCKDRILLER, "braziers"
	LIFE = (0.8, 2, 2)
	WORMS = Constant.ID_UNIT_SANDDRILLER	# only in the client, it calls them
	prizes = {"h": {Constant.ID_UNIT_ARCHER4_MOUNTED: 3, Constant.ID_BUILDING_ROCKDRILLER_SKULL: 1},
		"t": {Constant.ID_UNIT_TROLL_RAVAGER: 3, Constant.ID_BUILDING_ROCKDRILLER_SKULL: 1}}

	def _load(self):
		super()._load()
		self.stats[self.BOSS].update(attack=22, interval=20 / 30)	# IARockdriller.INIT_*
		self.coming.add(self.WORMS)
		self._change(self.WORMS, life=10000, attack=100, interval=20 / 30, velocity=2)	# IASandDriller

	def _life(self):
		return 25000

	def _group(self, x, y):
		return (x >= 50) + 2 * (y >= 50)

	def _counts(self, thing):
		return thing.data["race"] in ("t", "e")

	def _has_gold(self, thing):
		return thing.kind != self.BOSS and super()._has_gold(thing)

	def _open(self):
		return [_added(boss) for boss in (self._add(self.BOSS, 49, 49, enemy=True), *self._call_second())]

class Dragon(Boss):
	"""When its egg is destroyed, the way out is closed and the dragon comes."""
	BOSS, EGG = Constant.ID_UNIT_BOSS_DRAGON, Constant.ID_BUILDING_HUGEEGG2
	ROCK, ROCKS = 946, [(61, y) for y in range(29, 19, -2)]
	STATS = ((35, 10, 12000), (40, 13, 20000), (47, 20, 30000))	# attack, velocity, life

	def _load(self):
		super()._load()
		self.egg = next(thing for thing in self.things if thing.kind == self.EGG)
		self.egg.enemy = True
		self.coming |= {self.BOSS, self.ROCK, Constant.ID_UNIT_DRAGGY}
		attack, velocity, life = self.STATS[self.difficulty - 1]
		self._change(self.BOSS, attack=attack, velocity=velocity, life=life)

	def __init__(self, *args):
		super().__init__(*args)
		self.gold_end *= 2

	def _xp(self, thing):
		return 0

	def _killed(self, killed):
		if not any(thing.kind == self.EGG for thing in killed):
			return []
		rocks = [Thing(self.ROCK, *place) for place in self.ROCKS]
		self.things += rocks
		for rock in rocks:
			self._used |= set(rules.footprint(rock.data, rock.x, rock.y))
		boss = self._add(self.BOSS, 49, 26, enemy=True)
		return [_added(thing, (i + 1) / 2) for i, thing in enumerate((*rocks, boss))]

	def _is_won(self):
		return not any(thing.kind in (self.EGG, self.BOSS) for thing in self.things)

class GoldenDragons(Boss):
	"""Rocks close the way until two dragons are dead. Nothing hurts the last one, it dies with its eggs."""
	BOSS, GUARD, EGG, ROCK = 1532, Constant.ID_UNIT_EVIL_GOLDEN_DRAGON, Constant.ID_BUILDING_HUGEEGG1, 945
	ROCKS = ((29, 43), (31, 43))
	GUARDS, HOME = ((12, 90), (16, 79)), (79, 33)
	EGGS = ((69, 52), (67, 55), (64, 53), (67, 49), (94, 54), (93, 50), (92, 7), (94, 10))
	STATS = ((40, 4, 8000), (45, 5, 10000), (50, 6, 12000))	# attack, velocity, life
	LAST = ((100, 7, 5000), (120, 8, 7000), (140, 9, 9000))	# attack, velocity, life of an egg
	LIFE = 30000

	def _load(self):
		super()._load()
		self.rocks = [Thing(self.ROCK, *place) for place in self.ROCKS]
		self.things += self.rocks
		for rock in self.rocks:
			self._used |= set(rules.footprint(rock.data, rock.x, rock.y))
		for place in self.GUARDS:
			self._add(self.GUARD, *place, enemy=True)
		self.last = self._add(self.BOSS, *self.HOME, enemy=True)
		for x, y in self.EGGS:
			egg = Thing(self.EGG, x, y, enemy=True)
			self.things.append(egg)
			self._used |= set(rules.footprint(egg.data, x, y))
		attack, velocity, life = self.STATS[self.difficulty - 1]
		self._change(self.GUARD, attack=attack, velocity=velocity, life=life, sight=20)
		attack, velocity, life = self.LAST[self.difficulty - 1]
		self._change(self.BOSS, attack=attack, velocity=velocity, life=self.LIFE, sight=25, size=2)
		self._change(self.EGG, life=life)

	def _xp(self, thing):
		return 0

	def _has_gold(self, thing):
		return thing.enemy and thing.kind in (self.GUARD, self.EGG)

	def _guards(self):
		return [thing for thing in self.things if thing.kind == self.GUARD]

	def _killed(self, killed):
		if self._guards() or not self.rocks:
			return []
		changes = [{"type": "removed", "item": {"kind": rock.kind, "x": rock.x, "y": rock.y}} for rock in self.rocks]
		self.things = [thing for thing in self.things if thing.kind != self.ROCK or (thing.x, thing.y) not in self.ROCKS]
		self.rocks = []
		return changes

	def describe(self):
		def door(thing):
			return {"kind": thing.kind, "x": thing.x, "y": thing.y}
		waves = [{"kinds": [self.GUARD], "door": door(rock)} for rock in self.rocks]
		if self._bosses():
			waves.append({"kinds": [self.EGG], "door": door(self.last)})
		return {**super().describe(), "bosses": [{"kind": self.BOSS, "behavior": "guarded"}], "waves": waves}

class ForgeIsland(Island):
	"""QuestCollectable1 to 5: there is only a piece of copper to win, once for every star."""
	opens_next = False

	def _xp(self, thing):
		return 0

	def _has_gold(self, thing):
		return False

	def _win(self, village):
		is_new = stars_of(village.save, self.number) < self.difficulty
		super()._win(village)
		found = forge.add(village, forge.COPPER) if is_new else None
		if found:
			self.result["found"] = {"place": found["place"], "name": found["name"], "owned": found["owned"], "count": found["count"]}

_CLASSES = {"QuestIslaHeroes": Heroes, "QuestBossYeti": Yeti, "QuestBossGolem": Golem, "QuestBossWorm": Worm, "QuestBossDragon": Dragon,
	"QuestBossDragon2": GoldenDragons}

def create(save, number, *args):
	data = ISLANDS[number]
	return _CLASSES.get(data["class"], ForgeIsland if data["rules"] == "forge" else Island)(save, number, *args)
