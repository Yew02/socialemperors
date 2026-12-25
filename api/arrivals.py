"""
What comes to a village while the player is away: MapInitializer$.spawnRemainingResources, spawnAnimals and
spawnRemainingIdleTrolls. Only fills up what is missing, so nothing is added if the village is opened again and again.
"""
import heapq
import random

from constants import Constant
from engine import add_store_item, map_add_item
from get_game_config import get_game_config, get_item_from_id
from version import check_animals

from api import quests, rules

_TREES = (Constant.ID_BUILDING_TREE_1, Constant.ID_BUILDING_TREE_2, Constant.ID_BUILDING_TREE_3)
_STONES = (Constant.ID_BUILDING_STONE_1, Constant.ID_BUILDING_STONE_2, Constant.ID_BUILDING_STONE_3, Constant.ID_BUILDING_STONE_4)
_GOLD = (Constant.ID_BUILDING_GOLD_1, Constant.ID_BUILDING_GOLD_2, Constant.ID_BUILDING_GOLD_3, Constant.ID_BUILDING_GOLD_4)
_ANIMALS = {	# race of the village: (kind, how many there are, level of the player)
	"h": ((Constant.ID_UNIT_SHEEP_WHITE, 7, 0), (Constant.ID_UNIT_COW_WHITE, 7, 0), (Constant.ID_UNIT_HORSE, 6, 11)),
	"t": ((Constant.ID_UNIT_BOAR, 7, 0),),
}

def _units(names):
	return [getattr(Constant, "ID_UNIT_" + name) for name in names.split()]

_ENEMIES = {	# MapInitializer$.getEnemyIds: (level of the player, who comes too from then on)
	"h": ((0, _units("TROLL_1")), (4, _units("TROLL_2")), (8, _units("TROLL_3")), (12, _units("TROLL_6")), (16, _units("TROLL_7")),
		(20, _units("TROLL_4 TROLL_5")), (26, _units("TROLL_8")), (28, _units("TROLL_RHINORIDER")), (30, _units("TROLL_HEALER"))),
	"t": ((0, _units("FOOTMAN_1 ARCHER_1 MOUNTED_1")), (6, _units("FOOTMAN_2 ARCHER_2 MOUNTED_2")), (12, _units("FOOTMAN_3 ARCHER_3 MOUNTED_3")),
		(18, _units("FOOTMAN_4 ARCHER_4 MOUNTED_4")), (30, _units("CLERIC_HEALER CLERIC_MONK"))),
}
_CLUSTERS = 6					# of enemies
_CLUSTER_SIZE = {"h": 4, "t": 8}	# at most, a quarter less at least

class _Places:
	"""Free tiles outside of the own land and not beside something of the player."""
	def __init__(self, village):
		self.free = {(x, y) for x in range(rules.MAP_SIZE) for y in range(rules.MAP_SIZE)}
		owned = set(rules.owned_land(village.town))
		self.free -= {tile for tile in self.free if rules.land_number(*tile) in owned}
		for item, data in village.items():
			x, y, margin = int(item[1]), int(item[2]), int(village.is_own(item, data))
			for tile_x in range(x - rules.number(data, "width") + 1 - margin, x + 1 + margin):
				for tile_y in range(y - rules.number(data, "height") + 1 - margin, y + 1 + margin):
					self.free.discard((tile_x, tile_y))
		busy = owned | quests.land(village)
		self.pieces = [number for number in range(1, 26) if number not in busy]
		self.border = [number for number in self.pieces if number not in rules.INNER_LAND]

	def group(self, count, pieces):
		"""`count` tiles close together, somewhere on these pieces of land. Less if there are not enough."""
		if not pieces:
			return []
		land = rules.land_rect(random.choice(pieces))
		middle_x, middle_y = land["x"] + random.randrange(land["width"]), land["y"] + random.randrange(land["height"])
		if count == 1 and (middle_x, middle_y) in self.free:	# often, and much faster
			self.free.remove((middle_x, middle_y))
			return [(middle_x, middle_y)]
		free = [tile for tile in self.free if rules.land_number(*tile) in pieces]
		tiles = heapq.nsmallest(count, free, key=lambda tile: ((tile[0] - middle_x) ** 2 + (tile[1] - middle_y) ** 2, tile))
		self.free.difference_update(tiles)
		return tiles

def _add(village, tiles, choose):
	for x, y in tiles:
		map_add_item(village.town, choose(), x, y, timestamp=village.now)

def _count(village, kinds):
	return sum(item[0] in kinds for item in village.town["items"])

def _add_resources(village, places):
	trees = _count(village, _TREES)
	for _ in range(max(10 - trees // 18, 0)):
		_add(village, places.group(random.randint(16, 19), places.pieces), lambda: random.choice(_TREES))
	for _ in range(100 - trees):
		_add(village, places.group(1, places.pieces), lambda: random.choice(_TREES))
	for kinds, regenerating in ((_GOLD, Constant.ID_BUILDING_REGEN_GOLD), (_STONES, Constant.ID_BUILDING_REGEN_STONE)):
		for _ in range(max(3 - _count(village, {*kinds, regenerating}) // 6, 0)):
			_add(village, places.group(random.randint(5, 6), places.pieces), lambda: random.choice(kinds))

def _add_animals(village, places):
	"""Also limited for every day, together with those in ranches: the server counts them when the village is opened."""
	check_animals(village.save)
	today = village.save["privateState"]["arrayAnimals"]
	for kind, wanted, level in _ANIMALS.get(village.race, ()):
		if village.town["level"] < level:
			continue
		subcat = str(rules.subcat(get_item_from_id(kind)))
		missing = min(wanted - _count(village, {kind}), get_game_config()["globals"]["ANIMALS_PER_DAY"] - today.get(subcat, 0))
		for _ in range(missing):
			_add(village, places.group(1, places.pieces), lambda: kind)
			today[subcat] = today.get(subcat, 0) + 1

def _enemy_kinds(village):
	return [kind for level, units in _ENEMIES["t" if village.race == "t" else "h"] if village.town["level"] >= level for kind in units]

def _add_enemies(village, places):
	size = _CLUSTER_SIZE.get(village.race)
	if size is None:
		return
	busy = quests.land(village)
	present = sum(rules.is_unit(data) and not rules.is_animal(data) and not village.is_own(item, data)
		and rules.land_number(int(item[1]), int(item[2])) not in busy for item, data in village.items())
	kinds = _enemy_kinds(village)
	for _ in range(max(_CLUSTERS - present // size, 0)):
		_add(village, places.group(random.randint(size - size // 4, size), places.border), lambda: random.choice(kinds))

def give_mixer(village):
	"""IsoEngine.checkSoulMixer: everybody gets one"""
	data = get_item_from_id(rules.MIXER)
	if (village.town["level"] >= get_game_config()["globals"]["SOUL_MIXER_MIN_LEVEL"] and rules.is_own_kind(data, village.race)
			and not _count(village, {rules.MIXER})
			and not int(village.town["store"].get(str(rules.MIXER), 0)) and not village.save["privateState"]["gifts"].get(str(rules.MIXER))):
		add_store_item(village.town, rules.MIXER)

def arrive(village):
	quests.arrive(village, lambda: random.choice(_enemy_kinds(village)))	# first, because it cleans its land
	places = _Places(village)
	_add_resources(village, places)
	_add_animals(village, places)
	_add_enemies(village, places)
	give_mixer(village)
