"""
The commands of the web client. Each one does all its checks first, then changes the save, and returns the changes.
The caller has the lock, writes the save and can undo everything.
"""
from engine import (add_map_currency, give_resource_type, map_add_item, map_pop_unit_short, pay_resource_type,
	register_bought_unit, timestamp_now)
from get_game_config import get_item_from_id

from api import describe, rules

MAX_MOVES = 5000

class Refused(Exception):
	def __init__(self, reason, resource=None):
		super().__init__(reason)
		self.answer = {"reason": reason, **({"resource": resource} if resource else {})}

# format ---------------------------------------------------------------------------------------------------------------

def _check(data, **fields):
	if type(data) is not dict or any(type(data.get(name)) is not expected for name, expected in fields.items()):
		raise ValueError("wrong command")

def _check_ref(ref):
	_check(ref, kind=int, x=int, y=int)

def check_format(command):
	"""Raises a ValueError. `type(...) is int`, because True is an int as well."""
	_check(command, type=str)
	if command["type"] == "move":
		_check(command, moves=list)
		if not 0 < len(command["moves"]) <= MAX_MOVES:
			raise ValueError("wrong number of moves")
		for move in command["moves"]:
			_check(move, item=dict, x=int, y=int, orientation=int)
			_check_ref(move["item"])
	elif command["type"] == "build":
		_check(command, kind=int, x=int, y=int, orientation=int)
	elif command["type"] in ("collect", "sell"):
		_check(command, item=dict)
		_check_ref(command["item"])
	else:
		raise ValueError("unknown command")

# checks ---------------------------------------------------------------------------------------------------------------

def _ref_key(ref):
	return ref["kind"], ref["x"], ref["y"]

def _find(town, ref):
	for item, data in rules.known_items(town):
		if _ref_key(describe.item_ref(item)) == _ref_key(ref):
			return item, data
	raise Refused("notFound")

def _check_orientation(data, orientation):
	if not 0 <= orientation < rules.orientations(data):
		raise Refused("notAllowed")

def _check_land(data, x, y, land):
	if not rules.is_on_map(data, x, y) or any(rules.land_number(*tile) not in land for tile in rules.footprint(data, x, y)):
		raise Refused("outside")

def _check_free(places):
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

# commands -------------------------------------------------------------------------------------------------------------

def move(save, command):
	town = save["maps"][0]
	available = {}
	for item, data in rules.known_items(town):
		available.setdefault(_ref_key(describe.item_ref(item)), []).append((item, data))

	targets = {}	# id(item) -> (item, data, move)
	for wanted in command["moves"]:
		found = available.get(_ref_key(wanted["item"]))
		if not found:
			raise Refused("notFound")
		item, data = found.pop(0)
		if not rules.is_own(item, data, town) or rules.is_training(item):
			raise Refused("notAllowed")
		_check_orientation(data, wanted["orientation"])
		targets[id(item)] = item, data, wanted

	land = rules.owned_land(town)
	places = []
	for item, data in rules.known_items(town):
		wanted = targets[id(item)][2] if id(item) in targets else None
		x, y = (wanted["x"], wanted["y"]) if wanted else (int(item[1]), int(item[2]))
		moved = (x, y) != (item[1], item[2])	# turning is always possible
		places.append((data, x, y, set(rules.footprint(data, item[1], item[2])) if moved else None))
		if not moved:
			continue
		if rules.is_unit(data):
			if not rules.is_on_map(data, x, y):
				raise Refused("outside")
			continue
		_check_land(data, x, y, land)
		# the Flash client checks the limits again for a moved building
		if rules.left_to_build(data, town, item) == 0:
			raise Refused("limit")
		if rules.subcat(data) == rules.TOWER and rules.has_too_many_towers(x, y, town, item):
			raise Refused("limit")
	_check_free(places)

	changes = []
	for item, data, wanted in targets.values():
		before = describe.item_ref(item)
		item[1:4] = wanted["x"], wanted["y"], wanted["orientation"]
		changes.append({"type": "changed", "from": before, "item": describe.item_data(item, data, town)})
	return changes

def collect(save, command):
	"""Not engine.building_collect: it does not check the time, trusts the number of workers, rounds in a different way,
	and the Flash client sends more commands after it (for animals and the choice of hours)."""
	town = save["maps"][0]
	item, data = _find(town, command["item"])
	collecting = rules.collecting(item, data, town)
	if collecting is None:
		raise Refused("notAllowed")
	ready, amount = collecting
	now = timestamp_now()
	if now < ready:
		raise Refused("notReady")
	# without wood the Flash client removes the field
	if town["wood"] < rules.farm_cost(data):
		raise Refused("notEnough", "wood")

	before = describe.item_ref(item)
	town["wood"] -= rules.farm_cost(data)
	give_resource_type(save, town, data["collect_type"], amount)
	add_map_currency(town, "xp", rules.number(data, "collect_xp"))
	item[4] = now
	item[7].pop("cp", None)	# PopupCollect.resetShit: the hours have to be chosen again
	if rules.subcat(data) == rules.RANCH:
		# one animal is used up, the client sends "pop_unit" for it
		animal = next(unit for unit in item[6] if (get_item_from_id(unit) or {}).get("type") == "u")
		map_pop_unit_short(town, item, animal)
		register_bought_unit(save, animal)
	return [{"type": "changed", "from": before, "item": describe.item_data(item, data, town)}]

def build(save, command):
	town = save["maps"][0]
	data = get_item_from_id(command["kind"])
	if data is None or not rules.is_in_shop(data, town):
		raise Refused("notAllowed")
	x, y, cost, cost_type = command["x"], command["y"], rules.number(data, "cost"), data["cost_type"]
	_check_orientation(data, command["orientation"])
	if town["level"] < rules.needed_level(data, save):
		raise Refused("level")
	if rules.left_to_build(data, town) == 0:
		raise Refused("limit")
	_check_land(data, x, y, rules.owned_land(town))
	if rules.subcat(data) == rules.TOWER and rules.has_too_many_towers(x, y, town):
		raise Refused("limit")
	_check_free([(other, int(item[1]), int(item[2]), None) for item, other in rules.known_items(town)] + [(data, x, y, set())])
	if cost < 0 or not pay_resource_type(save, town, cost_type, cost):
		raise Refused("notEnough", rules.RESOURCES[cost_type])

	add_map_currency(town, "xp", rules.number(data, "xp"))
	map_add_item(town, command["kind"], x, y, orientation=command["orientation"], userid=save["playerInfo"]["pid"])
	register_bought_unit(save, command["kind"])
	return [{"type": "added", "item": describe.item_data(town["items"][-1], data, town)}]

def sell(save, command):
	town = save["maps"][0]
	item, data = _find(town, command["item"])
	price = rules.sell_price(data, town["race"])
	# with units inside: the Flash client lets them out first
	if price is None or not rules.is_own(item, data, town) or rules.is_training(item) or item[6]:
		raise Refused("notAllowed")

	town["items"][:] = [other for other in town["items"] if other is not item]
	give_resource_type(save, town, data["cost_type"], price[1])
	if int(item[0]) in rules.ALLIES_MARKETS:
		town["resourceAlliesMarket"] = "n"	# IsoEngine.RemoveElement
	return [{"type": "removed", "item": describe.item_ref(item)}]

_COMMANDS = {"move": move, "collect": collect, "build": build, "sell": sell}

def run(save, command):
	"""Answers with everything of a CommandResult but `ok` and `time`. Raises Refused if nothing was changed."""
	changes = _COMMANDS[command["type"]](save, command)
	kinds = {}
	for change in changes:
		if change["type"] == "added":
			new = change["item"]["kind"]
			kinds[str(new)] = describe.kind(get_item_from_id(new), save["maps"][0]["race"])
	return {"status": describe.status(save), "changes": changes, "kinds": kinds}
