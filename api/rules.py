"""
Rules of the village, the same as in the Flash client (SocialEmpires1.4.07sec_fixed.swf). The names in the comments are
methods of it. Nothing here changes a save, and nothing knows about Flask or sessions.

An item in a save is [id, x, y, orientation, timestamp, level, units inside, attributes].
"""
import functools
import math

from constants import Constant
from engine import autohire_ignore_buildings
from get_game_config import get_game_config, get_item_from_id, get_si_info

MAP_SIZE = 100
LAND_SIZE = 20		# Config.EI_TILES_IN_BIGTILE, 5 x 5 pieces of land with the numbers 1 to 25
SELL_DIVISOR = 20
RESOURCES = {"g": "gold", "w": "wood", "s": "stone", "f": "food", "c": "cash"}
SANDBOX = "webSandbox"	# in a town of a sandbox, see sandbox.py. Only the web client uses it.
FORGE = 1530	# the Hell's Forge Island, it belongs to nobody
HOUR_CHOICES = {1: (5 * 60, 0.5), 2: (3600, 1), 3: (4 * 3600, 2), 4: (8 * 3600, 3)}	# Config.COLLECT_MINUTES, COLLECT_MULTIPLIER

FARM = Constant.SUBCATFUNC_BUILDING_FARM
RANCH = Constant.SUBCATFUNC_BUILDING_RANCH
TOWER = Constant.SUBCATFUNC_BUILDING_TOWER
HOUSE = Constant.SUBCATFUNC_BUILDING_HOUSE
TOWN_HALL = Constant.SUBCATFUNC_BUILDING_TOWNHALL
WAREHOUSE = Constant.ID_BUILDING_UNIT_WAREHOUSE
DRAGONS, MONSTERS, MIXER = Constant.ID_BUILDING_DRAGON_NEST, Constant.ID_BUILDING_MONSTERS_NEST, Constant.ID_BUILDING_SOUL_MIXER
NURSERY, STABLE, FORTRESS = Constant.ID_BUILDING_HATCHERY, Constant.ID_BUILDING_STABLE_TRAINING, Constant.ID_BUILDING_FORTRESS_1
TREE, STONE, GOLD = Constant.SUBCATFUNC_RESOURCE_TREE, Constant.SUBCATFUNC_RESOURCE_STONE, Constant.SUBCATFUNC_RESOURCE_GOLD
HARVEST = {TREE, STONE, GOLD}
_WORKPLACES = {Constant.SUBCATFUNC_BUILDING_MILL, FARM, Constant.SUBCATFUNC_BUILDING_MINE}
COW, SHEEP, HORSE, BOAR = (Constant.SUBCATFUNC_UNIT_COW, Constant.SUBCATFUNC_UNIT_SHEEP, Constant.SUBCATFUNC_UNIT_HORSE,
	Constant.SUBCATFUNC_UNIT_BOAR)
ANIMALS = {COW, SHEEP, HORSE, BOAR}
_HOMES = {	# IsoUnit.CanGetInside
	Constant.ID_BUILDING_RANCH_COW: COW, Constant.ID_BUILDING_RANCH_COW_2: COW, Constant.ID_BUILDING_RANCH_COW_3: COW,
	Constant.ID_BUILDING_RANCH_SHEEP: SHEEP, Constant.ID_BUILDING_RANCH_SHEEP_2: SHEEP, Constant.ID_BUILDING_RANCH_SHEEP_3: SHEEP,
	Constant.ID_BUILDING_TROLL_RANCH_BOAR_1: BOAR, Constant.ID_BUILDING_TROLL_RANCH_BOAR_2: BOAR, Constant.ID_BUILDING_TROLL_RANCH_BOAR_3: BOAR,
	STABLE: HORSE,
}
# IsoUnit.updateMove: who takes a horse out of the stable, and what they are then
RIDERS = {getattr(Constant, "ID_UNIT_" + walking): getattr(Constant, "ID_UNIT_" + riding) for number in range(1, 5)
	for walking, riding in ((f"ARCHER_{number}", f"ARCHER{number}_MOUNTED"), (f"FOOTMAN_{number}", f"MOUNTED_{number}"))}
INNER_LAND = (7, 8, 9, 12, 13, 14, 17, 18, 19)	# Base.prepareAvailableGrid

# PopupMarket.<init>: how much of a resource every trade is about
MARKET_AMOUNTS = {
	Constant.ID_BUILDING_MARKET_1: 100, Constant.ID_BUILDING_MARKET_2: 200, Constant.ID_BUILDING_MARKET_3: 300,
	Constant.ID_BUILDING_TROLL_MARKET_1: 100, Constant.ID_BUILDING_TROLL_MARKET_2: 200, Constant.ID_BUILDING_TROLL_MARKET_3: 300,
}

# terrain, resources on the map, treasures and other objects of quests, islands
_SPECIAL_SUBCATS = {6, 125, 126, 127, 128, 811, 812, 813, 814, 911, 1011, 1111}

ALLIES_MARKETS = {Constant.ID_BUILDING_MARKET_ALLIES, Constant.ID_BUILDING_TROLL_MARKET_ALLIES}

# mills, farms, ranches, mines, shops like the bakery, buildings with something special, wonders
_COLLECT_SUBCATS = {121, FARM, RANCH, 124, 138, 139, 511}
# IsoElement.collect does something else for these
_COLLECT_SPECIAL = {
	*ALLIES_MARKETS, Constant.ID_BUILDING_ROUND_TABLE,
	Constant.ID_BUILDING_SACRIFICE, Constant.ID_BUILDING_HATCHERY, Constant.ID_BUILDING_MINE_TREASURE,
}

def _ids(names):
	return {getattr(Constant, "ID_BUILDING_" + name) for name in names.split()}

# Base.checkBuildingConstructionLimit: how many of each
_LIMITS = dict.fromkeys(_ids("""
	MINE_STONE_1 MINE_STONE_2 MINE_STONE_3 MINE_STONE_4 TROLL_MINE_STONE_1 TROLL_MINE_STONE_2 TROLL_MINE_STONE_3
	MINE_GOLD_1 MINE_GOLD_2 MINE_GOLD_3 MINE_GOLD_4 TROLL_MINE_GOLD_1 TROLL_MINE_GOLD_2 TROLL_MINE_GOLD_3
	MINE_WOOD_1 MINE_WOOD_2 MINE_WOOD_3 MINE_WOOD_4 TROLL_LUMBERMILL_1 TROLL_LUMBERMILL_2 TROLL_LUMBERMILL_3
	WINDMILL_4 TROLL_MILL_1 TROLL_MILL_2 TROLL_MILL_3
	UNIVERSITY_1 BLACKSMITH_1 CHURCH_1 HEROES_ALTAR REFUGE_SMALL CATHEDRAL MINE_TREASURE LIBRARY FITNESS MINERY FORESTRY
	DOCK TROLL_HARBOUR ZEPPELIN_TOWER SURVIVAL_ARENA TROLL_ZEPPELIN SUMMIT BAKERY TEMPLE RESTAURANT TAVERN
	BAHAMUT_SUPREME_INVOCATION_TEMPLE HEALING WONDER_POP1 WONDER_POP2 WONDER_POP3 CN_MILL AZ_MILL VK_MINE EG_MINE AT_MILL
	NECRO_MILL PHA_MINE ELV_MILL GLA_MILL DORC_MILL MARKET_ALLIES TROLL_MARKET_ALLIES LEADERSHIPSTATUE TROLL_COLISEUM
	ROUND_TABLE PYRAMID ALLIES_RECRUITMENT NEPTUNE_PALACE ARCHANGEL DRAGON_NEST MONSTERS_NEST GRAVEYARD WONDER_SOCIAL
	WONDER_CASH DRAGON_RIDER_TRAINING DRAGON_TAMING UNIT_WAREHOUSE TIME_MACHINE"""), 1)
_LIMITS[Constant.ID_BUILDING_HATCHERY] = 3
_LIMITS[Constant.ID_BUILDING_SOUL_MIXER] = 2
_ONE_OF = (_ids("RANCH_SHEEP RANCH_SHEEP_2 RANCH_SHEEP_3"), _ids("RANCH_COW RANCH_COW_2 RANCH_COW_3"))
_ONE_OF_SUBCAT = {Constant.SUBCATFUNC_BUILDING_MARKET, Constant.SUBCATFUNC_BUILDING_EAGLE}
TOWERS_PER_LAND = 10

# BuildingWindow: only for "gold members", which templates/play.html turns off
_VIP = _ids("DIAMOND_CASTLE DRAGONKILLER_CASTLE")
_SHOP_CATEGORIES = {1, 2, 3, 4, 5, 12}

# The orcs, for humans and for trolls. The config calls them human, and there they are only for sale now and then.
ORC_BUILDINGS = {1433, 1435, 1436, 1437, 1438, 1439, 1441, 1442, 1443, 1444, 1445, 1474, 1475, 1482, 1483, 1484, 1485, 1486, 1491}
_ORC_UNITS = {2027, 2029, 2030, 2031, 2046, 2047, 2054, 2056, 2061, 2062, 2068, 2074}	# trained there

def price(resource, amount):
	"""As the web client gets it"""
	return {"resource": resource, "amount": amount}

def enlarge_price():
	return int(get_game_config()["globals"]["WAREHOUSE_CAPACITY_INCREASE_PRICE_SINGLE"])

def max_warehouse():
	return int(get_game_config()["globals"]["WAREHOUSE_MAX_CAPACITY"])

# kinds ----------------------------------------------------------------------------------------------------------------
# `data` is an item of the game config, its numbers are texts

@functools.cache
def _literals():
	return {str(text["id"]): str(text["text"]) for text in get_game_config()["localization_strings"]}

def literal(number):
	"""Language.getLiteral"""
	return _literals().get(str(number), "")

def number(data, key):
	value = data.get(key) or 0
	try:
		return int(value)
	except (ValueError, OverflowError):
		pass	# "32.4"
	try:
		return int(float(value))
	except (ValueError, OverflowError):
		return 0

def subcat(data):
	return number(data, "subcat_functional")

def is_unit(data):
	return data["type"] == "u"

def is_special(data):
	return not is_unit(data) and (number(data, "category_id") in (6, 8) or subcat(data) in _SPECIAL_SUBCATS)

def is_own_kind(data, race):
	"""IsoElement.<init>: everything else is an enemy or neutral, and can not be used."""
	return data["race"] in (race, "a") or race == "t" and int(data["id"]) in ORC_BUILDINGS | _ORC_UNITS

def orientations(data):
	return max(1, number(data, "max_frame"))

def is_walkable(data):
	"""IsoEngine.isTileWalkable, Base.processMap: units may stand on fields and in gates."""
	return subcat(data) in (FARM, Constant.SUBCATFUNC_BUILDING_DOOR) or number(data, "elevation") == 0

def sell_price(data, race):
	"""(resource, amount) or None. Units, the town hall and what does not belong to the player have no sell button."""
	if is_unit(data) or is_special(data) or subcat(data) == TOWN_HALL or not is_own_kind(data, race):
		return None
	resource = RESOURCES.get(data["cost_type"])
	if resource is None:
		return None
	return resource, 0 if resource == "cash" else max(0, number(data, "cost")) // SELL_DIVISOR	# Config.SELL_FOR_ZERO_CASH

def has_hour_choice(data):
	return int(data["id"]) in get_game_config()["globals"]["COLLECT_VARIABLE_IDS"]

def production(data, race):
	"""(resource, amount with 1 worker, seconds) or None. With a choice of hours: for 1 hour."""
	if is_unit(data) or int(data["id"]) in _COLLECT_SPECIAL:
		return None
	if not is_harvest(data) and not (subcat(data) in _COLLECT_SUBCATS and is_own_kind(data, race)):
		return None
	resource, amount = RESOURCES.get(data["collect_type"]), number(data, "collect")
	seconds = math.ceil(float(data["activation"] or 0))
	if resource is None or amount <= 0 or seconds <= 0:
		return None
	return resource, amount, HOUR_CHOICES[2][0] if has_hour_choice(data) else seconds

# The next functions tell what a kind of building can do for the player. The state of a single one is in village.py.

def is_worker(data, race):
	return is_unit(data) and subcat(data) == Constant.SUBCATFUNC_UNIT_PEASANT and is_own_kind(data, race)

def is_animal(data):
	return is_unit(data) and data["race"] == "n" and subcat(data) in ANIMALS

def is_harvest(data):
	"""IsoUnit.CanHarvest: trees, stones and gold"""
	return not is_unit(data) and subcat(data) in HARVEST

def capacity(data):
	return max(0, number(data, "unit_capacity"))

def accepts(data, race):
	"""IsoUnit.CanGetInside, a list: only these kinds. Without what does more with them (altars, dragon taming)."""
	if is_unit(data) or not capacity(data) or not is_own_kind(data, race):
		return None
	kind = int(data["id"])
	if kind == Constant.ID_BUILDING_DRAGON_TAMING:
		return houses.accepted()
	if kind in _HOMES or kind in (NURSERY, FORTRESS, MIXER):
		return list(_accepted_kinds(kind))
	if kind in _COLLECT_SPECIAL:
		return None
	if subcat(data) in _WORKPLACES:
		return "workers"
	return "units" if subcat(data) == Constant.SUBCATFUNC_BUILDING_REFUGE or int(data["id"]) == WAREHOUSE else None

@functools.cache
def _accepted_kinds(building):
	units = [data for data in get_game_config()["items"] if is_unit(data)]
	if building == FORTRESS:
		units = [data for data in units if number(data, "attack_range") > 1 and subcat(data) != Constant.SUBCATFUNC_UNIT_SIEGE]
	elif building == MIXER:
		units = [data for data in units if number(data, "breeding_order") > 0]
	else:
		units = [data for data in units if is_animal(data) and subcat(data) in (ANIMALS if building == NURSERY else {_HOMES[building]})]
	return tuple(int(data["id"]) for data in units) + (tuple(RIDERS) if building == STABLE else ())

def home_of(building):
	"""The function (subcat) of the animals that live in a building of this kind, or None"""
	return _HOMES.get(building)

def trained_unit(data, race):
	"""The unit that a building trains, if it has the window for that (RecuadroInfoNew.initializeSelfPortrait)."""
	if is_unit(data) or not is_own_kind(data, race) or subcat(data) == Constant.SUBCATFUNC_BUILDING_FEATURE or not number(data, "trains"):
		return None
	unit = get_item_from_id(number(data, "trains"))
	return unit if unit and is_unit(unit) and is_own_kind(unit, race) and unit["cost_type"] in RESOURCES else None

def refund(data):
	"""(resource, amount) that the Flash client gets back for a building that it replaces."""
	resource = RESOURCES.get(data["cost_type"])
	return resource, 0 if resource in (None, "cash") else max(0, number(data, "cost")) // SELL_DIVISOR

def upgrade(data, race):
	"""(next building, resource, amount) or None. IsoBuilding.upgrade sells the old one and buys the next one."""
	if is_unit(data) or is_special(data) or not is_own_kind(data, race) or number(data, "upgrades_to") <= 0:
		return None
	following = get_item_from_id(number(data, "upgrades_to"))
	if following is None or is_unit(following) or not is_own_kind(following, race) or following["cost_type"] not in RESOURCES:
		return None
	resource, amount = RESOURCES[following["cost_type"]], max(0, number(following, "cost"))
	returned, returned_amount = refund(data)
	return following, resource, max(0, amount - returned_amount) if returned == resource else amount

def helpers(data):
	"""(names, price in cash) or None. Without the buildings that do something else with friends."""
	kind = int(data["id"])
	info = None if is_unit(data) or kind in autohire_ignore_buildings or kind == Constant.ID_BUILDING_WONDER_SOCIAL else get_si_info(kind)
	return info and ([name.strip() for name in info["workers"].split(",")], int(info["worker_cost"]))

def window(data, race):
	if int(data["id"]) == FORGE:
		return "forge"
	if is_unit(data) or not is_own_kind(data, race):
		return None
	if subcat(data) == Constant.SUBCATFUNC_BUILDING_MARKET and int(data["id"]) in MARKET_AMOUNTS:
		return "market"
	if int(data["id"]) in (Constant.ID_BUILDING_DOCK, Constant.ID_BUILDING_TROLL_HARBOUR):
		return "islands"
	return houses.WINDOWS.get(int(data["id"])) or {WAREHOUSE: "unitStorage", DRAGONS: "dragons", MONSTERS: "monsters", MIXER: "mixer", Constant.ID_BUILDING_WIZARDRY: "spellbook"}.get(int(data["id"]))

def power_up(level):
	"""(cash, how many places further) of the next one, SOUL_MIXER_POWERUPS_LEVELS"""
	levels = get_game_config()["globals"]["SOUL_MIXER_POWERUPS_LEVELS"]
	one = levels[min(level, len(levels) - 1)]
	return int(one["cash_cost"]), int(one["order_increment"])

def farm_cost(data):
	"""Wood to plant a field again after collecting it."""
	return math.floor(number(data, "collect") / 3 + 0.5) if subcat(data) == FARM else 0

# items on the map -----------------------------------------------------------------------------------------------------

def known_items(town):
	"""(item, data) of everything the config knows. The Flash client ignores the others as well."""
	for item in town["items"]:
		data = get_item_from_id(item[0])
		if data is not None:
			yield item, data

def footprint(data, x, y):
	"""Base.setOccupiedGrid. All buildings are square, so it does not depend on the orientation."""
	for tile_y in range(y - number(data, "height") + 1, y + 1):
		for tile_x in range(x - number(data, "width") + 1, x + 1):
			yield tile_x, tile_y

def is_on_map(data, x, y):
	return number(data, "width") - 1 <= x < MAP_SIZE and number(data, "height") - 1 <= y < MAP_SIZE

def land_number(x, y):
	"""Base.onUnownedLand"""
	return x // LAND_SIZE + 5 * (y // LAND_SIZE) + 1

def land_rect(number):
	return {"x": (number - 1) % 5 * LAND_SIZE, "y": (number - 1) // 5 * LAND_SIZE, "width": LAND_SIZE, "height": LAND_SIZE}

def is_border(x, y):
	"""IsoEngine.getLargeTile < 0: the outer pieces, nothing there belongs to the player"""
	return not (LAND_SIZE <= x < MAP_SIZE - LAND_SIZE and LAND_SIZE <= y < MAP_SIZE - LAND_SIZE)

def owned_land(town):
	"""Numbers of the pieces of land the player can build on."""
	pieces = {int(n) for n in town["expansions"]}
	return [n for n in INNER_LAND if n in pieces]

def is_own(item, data, town):
	if is_animal(data):
		# MapInitializer$.repatriarAnimalsEnElMeuTerritori: the save has nothing else that says so
		return land_number(int(item[1]), int(item[2])) in owned_land(town)
	return is_own_kind(data, town["race"]) and (is_unit(data) or not is_special(data) and not is_border(item[1], item[2]))

# building -------------------------------------------------------------------------------------------------------------

def is_sandbox(town):
	return bool(town.get(SANDBOX))

def is_in_shop(data, town):
	"""BuildingWindow.createButtons. Shows also what needs a higher level."""
	is_troll = town["race"] == "t"
	is_sold = int(data["id"]) in ORC_BUILDINGS or number(data, "in_store") in ((2, 4) if is_troll else (1, 3))
	return (not is_unit(data) and not is_special(data) and is_sold
		and number(data, "category_id") in _SHOP_CATEGORIES
		and (is_sandbox(town) or number(data, "store_level") <= town["level"])
		and int(data["id"]) not in _VIP
		and is_own_kind(data, town["race"])
		and data["cost_type"] in RESOURCES)

def needed_level(data, save):
	"""0 if the player paid to unlock it earlier."""
	return 0 if str(data["id"]) in map(str, save["privateState"].get("unlockedEarlyBuildings") or ()) else number(data, "min_level")

def is_counted_house(data):
	return subcat(data) == HOUSE and int(data["id"]) != Constant.ID_BUILDING_BATHS

def left_to_build(data, town, ignore=None):
	"""Base.checkBuildingConstructionLimit. None: no limit. `ignore`: the item that is moved."""
	kind, kind_subcat = int(data["id"]), subcat(data)
	others = [(int(item[0]), other) for item, other in known_items(town) if item is not ignore and not is_unit(other)]

	def left(limit, counts):
		return max(0, limit - sum(1 for other_id, other in others if counts(other_id, other)))

	results = []
	if kind_subcat == TOWER:
		results.append(left(len(town["expansions"]) * TOWERS_PER_LAND, lambda _, other: subcat(other) == TOWER))
	if is_counted_house(data):
		limits = get_game_config()["globals"].get("TOWNHALL_HOUSE_LIMIT", {})
		halls = [other_id for other_id, other in others if subcat(other) == TOWN_HALL]
		results.append(left(int(limits.get(str(halls[-1]), 0)) if halls else 0, lambda _, other: is_counted_house(other)))
	if kind_subcat in _ONE_OF_SUBCAT:
		results.append(left(1, lambda _, other: subcat(other) == kind_subcat))
	for group in _ONE_OF:
		if kind in group:
			results.append(left(1, lambda other_id, _: other_id in group))
	if kind in _LIMITS:
		results.append(left(_LIMITS[kind], lambda other_id, _: other_id == kind))
	return min(results, default=None)

def has_too_many_towers(x, y, town, ignore=None):
	"""Base.towerPerBigTileLimitReached counts the tiles of the towers, not the towers."""
	tiles = {tile for item, data in known_items(town) if item is not ignore and subcat(data) == TOWER
		for tile in footprint(data, item[1], item[2]) if land_number(*tile) == land_number(x, y)}
	return len(tiles) >= TOWERS_PER_LAND

from api import houses	# needs this module
