"""Commands: build, move, sell, upgrade and store buildings, buy land, trade."""
from engine import add_map_currency, add_resource_trades, add_store_item, remove_store_item, warehouse_reset
from get_game_config import get_item_from_id

from api import describe, rules
from api.orders import (TYPES, Refused, add, changed, check_free, check_land, check_orientation, check_place, check_price,
	check_unit, find, find_building, give, let_out, pay, ref_key, remove)
from api.village import MAX_TRADES, item_ref
from constants import Constant

_NO_LIMIT_FROM_STORAGE = {Constant.ID_UNIT_MUMMY, Constant.ID_UNIT_ENT}	# Base.mouseUsed

def move(village, command):
	town = village.town
	available = {}
	for item, data in village.items():
		available.setdefault(item_ref(item), []).append((item, data))

	targets = {}	# id(item) -> (item, data, move)
	for wanted in command["moves"]:
		found = available.get(ref_key(wanted["item"]))
		if not found:
			raise Refused("notFound")
		item, data = found.pop(0)
		if not village.is_own(item, data) or village.queue(item):
			raise Refused("notAllowed")
		check_orientation(data, wanted["orientation"])
		targets[id(item)] = item, data, wanted

	land = rules.owned_land(town)
	places = []
	for item, data in village.items():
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
		check_land(data, x, y, land)
		# the Flash client checks the limits again for a moved building
		if rules.left_to_build(data, town, item) == 0:
			raise Refused("limit")
		if rules.subcat(data) == rules.TOWER and rules.has_too_many_towers(x, y, town, item):
			raise Refused("limit")
	check_free(places)

	changes = []
	for item, data, wanted in targets.values():
		before = describe.item_ref(item)
		item[1:4] = wanted["x"], wanted["y"], wanted["orientation"]
		changes.append(changed(village, item, data, before))
		if not rules.is_unit(data):
			village.note("moved", 1, data)
	return changes

def _check_unit_place(village, data, x, y, orientation):
	check_orientation(data, orientation)
	if int(data["id"]) not in _NO_LIMIT_FROM_STORAGE and village.is_unit_limit_reached(data):
		raise Refused("limit")
	if not village.has_room_for(data):
		raise Refused("population")
	check_land(data, x, y, rules.owned_land(village.town))
	if not village.is_free(x, y):
		raise Refused("occupied")

def _build_in_sandbox(village, command):
	data, place = get_item_from_id(command["kind"]), (command["x"], command["y"], command["orientation"])
	if data is None or not (rules.is_unit(data) and rules.is_own_kind(data, village.race) or rules.is_in_shop(data, village.town)):
		raise Refused("notAllowed")
	(_check_unit_place if rules.is_unit(data) else check_place)(village, data, *place)
	change, item = add(village, command["kind"], *place), village.town["items"][-1]
	if rules.helpers(data) is not None and item[7].pop("si", None) is not None:	# nobody has to help
		change["item"] = describe.item_data(village, item, data)
	return [change]

def build(village, command):
	if village.sandbox:
		return _build_in_sandbox(village, command)
	data = get_item_from_id(command["kind"])
	if data is None or not rules.is_in_shop(data, village.town):
		raise Refused("notAllowed")
	if village.town["level"] < rules.needed_level(data, village.save):
		raise Refused("level")
	check_place(village, data, command["x"], command["y"], command["orientation"])
	costs = {data["cost_type"]: rules.number(data, "cost")}
	check_price(village, costs)

	pay(village, costs)
	add_map_currency(village.town, "xp", rules.number(data, "xp"))
	return [add(village, command["kind"], command["x"], command["y"], command["orientation"])]

def _take_away(village, item):
	"""IsoEngine.RemoveElement: the units come out."""
	changes = let_out(village, int(item[1]), int(item[2]), village.inside(item))
	if int(item[0]) in rules.ALLIES_MARKETS:
		village.town["resourceAlliesMarket"] = "n"
	return [remove(village, item), *changes]

def sell(village, command):
	item, data = find(village, command["item"])
	if village.sandbox and (rules.is_unit(data) or rules.is_harvest(data)):
		if item_ref(item) in village.harvests:
			raise Refused("notAllowed")	# there are workers inside
		return [remove(village, item)]
	price = rules.sell_price(data, village.race)
	if price is None or not village.is_own(item, data) or village.queue(item):
		raise Refused("notAllowed")
	changes = _take_away(village, item)
	give(village, data["cost_type"], price[1])
	return changes

def upgrade(village, command):
	"""The Flash client puts the units outside and turns the building, here both stay as they are."""
	item, data = find_building(village, command["item"])
	following = rules.upgrade(data, village.race)
	if following is None or village.queue(item):
		raise Refused("notAllowed")
	target, resource, amount = following
	if village.town["level"] < rules.number(target, "min_level") and not village.sandbox:
		raise Refused("level")
	if len(item[6]) > rules.capacity(target):
		raise Refused("notAllowed")
	x, y = int(item[1]), int(item[2])
	places = [(other, int(it[1]), int(it[2]), None) for it, other in village.items() if it is not item]
	before = set(rules.footprint(data, x, y))
	if set(rules.footprint(target, x, y)) != before:
		check_land(target, x, y, rules.owned_land(village.town))
		check_free(places + [(target, x, y, before)])
	costs = {TYPES[resource]: amount}
	check_price(village, costs)

	pay(village, costs)
	returned, returned_amount = rules.refund(data)
	if returned and returned != resource:
		give(village, TYPES[returned], returned_amount)
	add_map_currency(village.town, "xp", rules.number(target, "xp"))
	orientation, units = min(max(0, int(item[3])), rules.orientations(target) - 1), item[6]
	removed = remove(village, item)
	add(village, int(target["id"]), x, y, orientation)
	new = village.town["items"][-1]
	new[6] = units
	return [{"type": "changed", "from": removed["item"], "item": describe.item_data(village, new, target)}]

def buy_land(village, command):
	offer = village.land_offer()
	if offer is None or command["id"] not in offer[0] or command["resource"] not in offer[1]:
		raise Refused("notAllowed")
	costs = {TYPES[command["resource"]]: offer[1][command["resource"]]}
	check_price(village, costs)
	pay(village, costs)
	village.town["expansions"].append(command["id"])
	return []

# storage --------------------------------------------------------------------------------------------------------------

def store(village, command):
	"""AbstractEpIsoElement.putItemInStorage. Units have no button for it."""
	item, data = find_building(village, command["item"])
	if rules.subcat(data) == rules.TOWN_HALL or village.queue(item):
		raise Refused("notAllowed")
	changes = _take_away(village, item)
	add_store_item(village.town, int(item[0]))
	village.note("stored", 1, data)
	if int(item[0]) == rules.WAREHOUSE:
		warehouse_reset(village.town)	# the units go to the storage as well, Base.storeItem
	return changes

def _find_stored(village, kind):
	for data, _ in village.storage():
		if int(data["id"]) == kind:
			return data
	raise Refused("notFound")

def place_stored(village, command):
	data, x, y = _find_stored(village, command["kind"]), command["x"], command["y"]
	if not rules.is_own_kind(data, village.race) or rules.is_special(data):
		raise Refused("notAllowed")
	if rules.is_unit(data):
		_check_unit_place(village, data, x, y, command["orientation"])
	else:
		check_place(village, data, x, y, command["orientation"])
	remove_store_item(village.town, command["kind"])
	return [add(village, command["kind"], x, y, command["orientation"])]

def sell_stored(village, command):
	data = _find_stored(village, command["kind"])
	resource, amount = rules.refund(data)
	if resource is None:
		raise Refused("notAllowed")
	remove_store_item(village.town, command["kind"])
	give(village, TYPES[resource], amount)
	return []

def take_unit(village, command):
	"""PopupUnitWarehouse.onUseClick"""
	warehouse = village.warehouse()
	if warehouse is None or command["kind"] not in warehouse[1]:
		raise Refused("notFound")
	item = warehouse[0]
	check_unit(village, get_item_from_id(command["kind"]))
	units = village.town["warehousedUnits"]
	changes = let_out(village, int(item[1]), int(item[2]), [command["kind"]])
	units[str(command["kind"])] -= 1
	if units[str(command["kind"])] <= 0:
		del units[str(command["kind"])]
	return [*changes, changed(village, item, get_item_from_id(item[0]))]

def enlarge_storage(village, command):
	warehouse = village.warehouse()
	if warehouse is None:
		raise Refused("notAllowed")
	if warehouse[2] >= rules.max_warehouse():
		raise Refused("limit")
	costs = {"c": rules.enlarge_price()}
	check_price(village, costs)
	pay(village, costs)
	village.town["warehouseAditionalCapacitySingle"] = warehouse[2] + 1
	return [changed(village, warehouse[0], get_item_from_id(rules.WAREHOUSE))]

# market ---------------------------------------------------------------------------------------------------------------

def trade(village, command):
	"""ButtonMarket.onTrade. Not op.cmd_market_trade_resource: it takes less than the Flash client shows for selling."""
	market, resource = village.market_offers(), TYPES.get(command["resource"])
	if market is None or resource not in market[1]:
		raise Refused("notAllowed")
	done, steps = village.trades_done()
	if done >= MAX_TRADES:
		raise Refused("limit")
	amount, (buy, sell_for) = market[0], market[1][resource]
	costs = {"g": buy} if command["buy"] else {resource: amount}
	check_price(village, costs)

	town = village.town
	if done == 0:
		town["timestampLastTrade"], town["resourcesTraded"] = village.now, dict(steps)
	pay(village, costs)
	give(village, *((resource, amount) if command["buy"] else ("g", sell_for)))
	add_resource_trades(town["resourcesTraded"], resource, 1 if command["buy"] else -1)
	town["numTradesDone"] = done + 1
	village.note("traded", amount if command["buy"] else -amount, resource)
	return []
