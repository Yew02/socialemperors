"""What the commands have in common. Every command does all its checks first, then changes the save."""
from itertools import islice

from engine import add_mana, add_map_currency, add_potions, add_store_item, map_add_item, register_bought_unit
from get_game_config import get_item_from_id

from api import describe, rules
from api.village import item_ref

class Refused(Exception):
	def __init__(self, reason, resource=None):
		super().__init__(reason)
		self.answer = {"reason": reason, **({"resource": resource} if resource else {})}

def ref_key(ref):
	return ref["kind"], ref["x"], ref["y"]

def find(village, ref):
	for item, data in village.items():
		if item_ref(item) == ref_key(ref):
			return item, data
	raise Refused("notFound")

def are_neighbors(item, data, other, other_data):
	"""Side by side or diagonal, with everything they cover"""
	return all(int(one[axis]) - rules.number(one_data, size) <= int(two[axis])
		for axis, size in ((1, "width"), (2, "height"))
		for one, one_data, two in ((item, data, other), (other, other_data, item)))

def find_building(village, ref):
	"""One that the player can use: not a unit, and it does not wait for helpers."""
	item, data = find(village, ref)
	if rules.is_unit(data) or not village.is_own(item, data) or village.is_unfinished(item):
		raise Refused("notAllowed")
	return item, data

# prices ---------------------------------------------------------------------------------------------------------------

_IN_MAP = {"g": "coins", "w": "wood", "s": "stone", "f": "food"}
TYPES = {resource: kind for kind, resource in rules.RESOURCES.items()}

def owned(village, resource):
	return village.save["playerInfo"]["cash"] if resource == "c" else village.town[_IN_MAP[resource]]

def check_price(village, costs):
	"""`costs`: {resource type: amount}"""
	for resource, amount in costs.items():
		if amount < 0 or owned(village, resource) < amount:
			raise Refused("notEnough", rules.RESOURCES[resource])

def pay(village, costs):
	for resource, amount in costs.items():
		if resource == "c":
			village.save["playerInfo"]["cash"] -= amount
			if amount > 0:
				village.note("spent", amount)
		else:
			village.town[_IN_MAP[resource]] -= amount

def give(village, resource, amount):
	pay(village, {resource: -amount})

# places ---------------------------------------------------------------------------------------------------------------

def check_orientation(data, orientation):
	if not 0 <= orientation < rules.orientations(data):
		raise Refused("notAllowed")

def check_land(data, x, y, land):
	if not rules.is_on_map(data, x, y) or any(rules.land_number(*tile) not in land for tile in rules.footprint(data, x, y)):
		raise Refused("outside")

def check_free(places):
	"""`places`: (data, x, y, tiles it had before or None if it does not need a check) of everything on the map. Like in the
	Flash client units are in the way of a building too (Base.checkOccupiedGrid), but not those who stood on it already."""
	buildings, units, walkable = {}, set(), set()
	for index, (data, x, y, _) in enumerate(places):
		if rules.number(data, "category_id") == 6:
			continue	# terrain
		for tile in rules.footprint(data, x, y):
			if rules.is_unit(data):
				units.add(tile)
			else:
				buildings.setdefault(tile, []).append(index)
				if rules.is_walkable(data):
					walkable.add(index)
	for index, (data, x, y, before) in enumerate(places):
		if before is None:
			continue
		for tile in rules.footprint(data, x, y):
			others = [other for other in buildings.get(tile, ()) if other != index]
			if rules.is_unit(data):
				others = [other for other in others if other not in walkable]
			elif tile in units and tile not in before:
				raise Refused("occupied")
			if others:
				raise Refused("occupied")

def check_place(village, data, x, y, orientation):
	"""For a new building"""
	check_orientation(data, orientation)
	if rules.left_to_build(data, village.town) == 0:
		raise Refused("limit")
	check_land(data, x, y, rules.owned_land(village.town))
	if rules.subcat(data) == rules.TOWER and rules.has_too_many_towers(x, y, village.town):
		raise Refused("limit")
	check_free([(other, int(item[1]), int(item[2]), None) for item, other in village.items()] + [(data, x, y, set())])

def check_unit(village, unit):
	"""Whether one more can live here"""
	if village.is_unit_limit_reached(unit):
		raise Refused("limit")
	if not village.has_room_for(unit):
		raise Refused("population")

# rewards --------------------------------------------------------------------------------------------------------------

def reward(village, rewards):
	"""Gives them. See Reward in types.ts"""
	for entry in rewards:
		if "kind" in entry:
			add_store_item(village.town, entry["kind"], entry["count"])
			register_bought_unit(village.save, entry["kind"])
		elif entry["resource"] == "xp":
			add_map_currency(village.town, "xp", entry["amount"])
		elif entry["resource"] == "mana":
			add_mana(village.save, entry["amount"])
		elif entry["resource"] == "potions":
			add_potions(village.save, entry["amount"])
		else:
			give(village, TYPES[entry["resource"]], entry["amount"])
	village.got += rewards

# changes --------------------------------------------------------------------------------------------------------------

def add(village, kind, x, y, orientation=0):
	map_add_item(village.town, kind, x, y, orientation=orientation, userid=village.save["playerInfo"]["pid"])
	register_bought_unit(village.save, kind)
	return {"type": "added", "item": describe.item_data(village, village.town["items"][-1], get_item_from_id(kind))}

def remove(village, item):
	village.town["items"][:] = [other for other in village.town["items"] if other is not item]
	return {"type": "removed", "item": describe.item_ref(item)}

def changed(village, item, data, before=None):
	return {"type": "changed", "from": before or describe.item_ref(item), "item": describe.item_data(village, item, data)}

def places_near(village, x, y, count):
	places = list(islice(village.free_tiles(x, y), count)) if count else []
	if len(places) < count:
		raise Refused("occupied")
	return places

def let_out(village, x, y, kinds):
	"""New units next to x, y"""
	return [add(village, kind, *place) for kind, place in zip(kinds, places_near(village, x, y, len(kinds)))]
