"""Commands: work, harvest, collect, helpers and training."""
from engine import (add_map_currency, building_activate, map_pop_unit_short, player_push_queue_unit, register_bought_unit,
	warehouse_add)
from constants import Constant
from get_game_config import get_item_from_id

from api import buildings, describe, rules
from api.orders import (Refused, add, changed, check_price, check_unit, find, find_building, give, let_out, pay, places_near, ref_key,
	remove)
from api.village import MAX_QUEUE, item_ref

_REGENERATING = {rules.STONE: Constant.ID_BUILDING_REGEN_STONE, rules.GOLD: Constant.ID_BUILDING_REGEN_GOLD}

# work -----------------------------------------------------------------------------------------------------------------

def _find_units(village, refs):
	available = {}
	for item, data in village.items():
		available.setdefault(item_ref(item), []).append((item, data))
	units = []
	for ref in refs:
		found = available.get(ref_key(ref))
		if not found:
			raise Refused("notFound")
		item, data = found.pop(0)
		if not rules.is_unit(data) or not village.is_own(item, data):
			raise Refused("notAllowed")
		units.append((item, data))
	return units

def enter(village, command):
	target, data = find(village, command["target"])
	units = _find_units(village, command["units"])
	is_harvest = rules.is_harvest(data)
	if not is_harvest:
		find_building(village, command["target"])
	accepts = "workers" if is_harvest else rules.accepts(data, village.race)
	if accepts is None or accepts == "workers" and not all(rules.is_worker(unit, village.race) for _, unit in units):
		raise Refused("notAllowed")
	activity = describe.item_data(village, target, data)["activity"]
	free = activity["capacity"] - len(activity["inside"]) if activity else rules.capacity(data)
	if free <= 0:
		raise Refused("full")
	units = [item for item, _ in units[:free]]

	changes = [{"type": "removed", "item": describe.item_ref(item)} for item in units]
	if is_harvest:
		village.start_harvest(target, units)
	elif int(target[0]) == rules.WAREHOUSE:
		for item in units:
			warehouse_add(village.town, item)
	else:
		if accepts == "workers" and not village.inside(target):
			building_activate(target, 0)	# the time starts with the first one, IsoBuilding.PushUnit
			target[4] = village.now
		for item in units:
			remove(village, item)
			target[6].append(int(item[0]))
	return [*changes, changed(village, target, data)]

def leave(village, command):
	item, data = find(village, command["item"])
	kind = command["kind"]
	if rules.is_harvest(data):
		return _stop_harvest(village, item, data, kind)
	if rules.is_unit(data) or not village.is_own(item, data) or village.queue(item) or int(item[0]) == Constant.ID_BUILDING_SOUL_MIXER:
		raise Refused("notAllowed")
	if int(item[0]) == rules.WAREHOUSE:
		if kind is None:
			raise Refused("notAllowed")
		return buildings.take_unit(village, {"kind": kind})
	units = village.inside(item)
	if not units or kind is not None and kind not in units:
		raise Refused("notFound")
	units = units if kind is None else [kind]
	changes = let_out(village, int(item[1]), int(item[2]), units)
	for unit in units:
		map_pop_unit_short(village.town, item, unit)
	if rules.accepts(data, village.race) == "workers" and not village.inside(item):
		building_activate(item, 0)	# the hours have to be chosen again, IsoBuilding.PopUnit
		item[4] = village.now
	return [*changes, changed(village, item, data)]

def _stop_harvest(village, item, data, kind):
	workers = village.harvests.get(item_ref(item), {"workers": []})["workers"]
	if not workers or kind is not None and all(kind != worker[0] for worker in workers):
		raise Refused("notFound")
	out = village.end_harvest(item, kind)
	return [*({"type": "added", "item": describe.item_data(village, unit, get_item_from_id(unit[0]))} for unit in out), changed(village, item, data)]

def hours(village, command):
	item, data = find_building(village, command["item"])
	if village.hours(item, data) is None or command["choice"] not in rules.HOUR_CHOICES:
		raise Refused("notAllowed")
	building_activate(item, command["choice"])
	item[4] = village.now
	return [changed(village, item, data)]

def collect(village, command):
	"""Not engine.building_collect: it does not check the time, trusts the number of workers, rounds in a different way,
	and the Flash client sends more commands after it (for animals, trees and the choice of hours)."""
	item, data = find(village, command["item"])
	working = village.working(item, data)
	if working is None:
		raise Refused("notAllowed")
	ready, amount = working
	if village.now < ready:
		raise Refused("notReady")
	costs = {"w": rules.farm_cost(data)}
	check_price(village, costs)	# without wood the Flash client removes the field

	pay(village, costs)
	give(village, data["collect_type"], amount)
	add_map_currency(village.town, "xp", rules.number(data, "collect_xp"))
	if rules.is_harvest(data):
		return _finish_harvest(village, item, data)
	item[4] = village.now
	item[7].pop("cp", None)	# PopupCollect.resetShit: the hours have to be chosen again
	if rules.subcat(data) == rules.RANCH:
		# one animal is used up, the client sends "pop_unit" for it
		animal = village.inside(item)[0]
		map_pop_unit_short(village.town, item, animal)
		register_bought_unit(village.save, animal)
	return [changed(village, item, data)]

def _finish_harvest(village, item, data):
	"""IsoElement.tick: trees disappear for ever, stones and gold come back after some hours."""
	changes = [remove(village, item)]
	regenerating = _REGENERATING.get(rules.subcat(data))
	if regenerating:
		changes.append(add(village, regenerating, int(item[1]), int(item[2]), 1))
	out = village.end_harvest(item)
	return changes + [{"type": "added", "item": describe.item_data(village, unit, get_item_from_id(unit[0]))} for unit in out]

# helpers --------------------------------------------------------------------------------------------------------------

def hire(village, command):
	item, data = find(village, command["item"])
	needed = rules.helpers(data)
	if needed is None or not village.is_own(item, data) or not village.is_unfinished(item):
		raise Refused("notAllowed")
	names, cost = needed
	if len(item[7]["si"]) < len(names):
		check_price(village, {"c": cost})
		pay(village, {"c": cost})
		item[7]["si"].append("0")
	if len(item[7]["si"]) >= len(names):
		del item[7]["si"]
	return [changed(village, item, data)]

# training -------------------------------------------------------------------------------------------------------------

def train(village, command):
	item, data = find_building(village, command["item"])
	unit, queue = rules.trained_unit(data, village.race), village.queue(item)
	if unit is None or queue and int(queue["unit"]) != int(unit["id"]):
		raise Refused("notAllowed")
	if queue and int(queue["amount"]) >= MAX_QUEUE:
		raise Refused("full")
	check_unit(village, unit)
	costs = village.training_costs(unit)
	check_price(village, costs)

	pay(village, costs)
	player_push_queue_unit(village.save, item, int(unit["id"]), item[7]["bq"] if queue else _new_queue_id(village), False, costs)
	if queue is None:
		village.queue(item)["ts"] = village.now
	return [changed(village, item, data)]

def _new_queue_id(village):
	"""BuildingQueueManager.generateQID"""
	used = [*village.save["privateState"]["barracksQueues"], *(item[7].get("bq", 0) for town in village.save["maps"] for item in town["items"])]
	return max((int(number) for number in used if str(number).isdigit()), default=0) + 1

def _find_queue(village, command):
	item, data = find(village, command["item"])
	queue = village.queue(item)
	if queue is None or int(item[0]) == Constant.ID_BUILDING_SOUL_MIXER or not village.is_own(item, data):
		raise Refused("notAllowed")
	return item, data, queue

def _shorten(village, item, queue):
	queue["amount"] -= 1
	if queue["amount"] <= 0:
		del village.save["privateState"]["barracksQueues"][str(item[7].pop("bq"))]

def cancel_training(village, command):
	item, data, queue = _find_queue(village, command)
	costs = (queue.get("r") or {}).pop(str(queue["amount"]), None) or village.training_costs(get_item_from_id(queue["unit"]))
	for resource, amount in costs.items():
		give(village, resource, amount)
	_shorten(village, item, queue)
	return [changed(village, item, data)]

def _finish_first(village, item, queue, seconds):
	"""Not engine.player_pop_queue_unit: it forgets what the last one had cost instead of the first one, and that the next
	one starts now (the Flash client makes them all at once then, after it was loaded again)."""
	kind, prices = int(queue["unit"]), queue.get("r") or {}
	changes = let_out(village, int(item[1]), int(item[2]), [kind])
	add_map_currency(village.town, "xp", rules.number(get_item_from_id(kind), "xp"))
	queue["r"] = {str(int(number) - 1): costs for number, costs in prices.items() if int(number) > 1}
	queue["ts"] += seconds
	_shorten(village, item, queue)
	return changes

def finish_training(village, command):
	item, data, queue = _find_queue(village, command)
	seconds = village.training_seconds(get_item_from_id(queue["unit"]))
	if village.now < queue["ts"] + seconds:
		raise Refused("notReady")
	return [*_finish_first(village, item, queue, seconds), changed(village, item, data)]

def speed_up(village, command):
	"""Finishes the whole queue, like BuildingQueueData.speedUp"""
	item, data, queue = _find_queue(village, command)
	costs = {"c": village.speed_up_price(queue)}
	check_price(village, costs)
	places_near(village, int(item[1]), int(item[2]), int(queue["amount"]))
	pay(village, costs)
	changes = []
	for _ in range(int(queue["amount"])):
		changes += _finish_first(village, item, queue, 0)
	return [*changes, changed(village, item, data)]
