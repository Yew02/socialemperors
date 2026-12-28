"""Commands: work, harvest, collect, helpers and training."""
import math
import random

from engine import (add_map_currency, building_activate, map_pop_unit_short, player_push_queue_unit, register_bought_unit,
	try_push_graveyard, warehouse_add)
from constants import Constant
from get_game_config import get_game_config, get_item_from_id

from api import buildings, describe, drops, forge, houses, quests, rules
from api.orders import (Refused, add, are_neighbors, changed, check_price, check_unit, find, find_building, give, let_out, pay, places_near, ref_key,
	remove)
from api.village import MAX_QUEUE, MIXING, item_ref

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
		item, data = found.pop(next((index for index, entry in enumerate(found) if village.is_own(*entry)), 0))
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
	if type(accepts) is list and not all(int(item[0]) in accepts for item, _ in units):
		raise Refused("notAllowed")
	if int(target[0]) == rules.STABLE and any(int(item[0]) in rules.RIDERS for item, _ in units):
		return _mount(village, target, data, units)
	if int(target[0]) == rules.NURSERY and len({*village.inside(target), *(int(item[0]) for item, _ in units)}) > 1:
		raise Refused("notAllowed")	# two of the same kind
	if int(target[0]) == Constant.ID_BUILDING_DRAGON_TAMING and None in houses.tamed([*village.inside(target), *(int(item[0]) for item, _ in units)])[:2] \
			and len(village.inside(target)) + len(units) > 1:
		raise Refused("notAllowed")	# two riders or two dragons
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
		if rules.production(data, village.race) and not village.inside(target):
			building_activate(target, 0)	# the time starts with the first one, IsoBuilding.PushUnit
			target[4] = village.now
		for item in units:
			remove(village, item)
			target[6].append(int(item[0]))
		if int(target[0]) == rules.NURSERY and len(village.inside(target)) == 2:
			building_activate(target, 0)
			target[4] = village.now
		prepare_mixing(village)
	return [*changes, changed(village, target, data)]

def _mount(village, stable, data, units):
	"""IsoUnit.updateMove: every one takes a horse out of the stable and is a rider then."""
	if not all(int(item[0]) in rules.RIDERS for item, _ in units) or not village.inside(stable):
		raise Refused("notAllowed")
	changes = []
	for item, _ in units[:len(village.inside(stable))]:
		rider = rules.RIDERS[int(item[0])]
		map_pop_unit_short(village.town, stable, village.inside(stable)[0])
		changes += [remove(village, item), add(village, rider, int(item[1]), int(item[2]), int(item[3]))]
		village.note("trained", 1, get_item_from_id(rider), rules.STABLE)
	return [*changes, changed(village, stable, data)]

def leave(village, command):
	item, data = find(village, command["item"])
	kind = command["kind"]
	if rules.is_harvest(data):
		return _stop_harvest(village, item, data, kind)
	if rules.is_unit(data) or not village.is_own(item, data) or village.queue(item):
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
	village.note("left", len(units), data)
	if rules.production(data, village.race) and not village.inside(item):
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
	village.note("hours", rules.HOUR_CHOICES[command["choice"]][0] // 60, data)
	item[4] = village.now
	return [changed(village, item, data)]

def collect(village, command):
	"""Not engine.building_collect: it does not check the time, trusts the number of workers, rounds in a different way,
	and the Flash client sends more commands after it (for animals, trees and the choice of hours)."""
	item, data = find(village, command["item"])
	if rules.subcat(data) in quests.THINGS and not rules.is_unit(data):
		return quests.collect(village, item, data)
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
	village.note("collected", 1, data)
	add_map_currency(village.town, "xp", rules.number(data, "collect_xp"))
	if rules.is_harvest(data):
		return _finish_harvest(village, item, data)
	choice = rules.has_hour_choice(data) and village.hour_choice(item)
	if choice:
		forge.collected(village, item, rules.HOUR_CHOICES[choice][0])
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
	drops.harvested(village, item, data)
	changes = [remove(village, item)]
	regenerating = _REGENERATING.get(rules.subcat(data))
	if regenerating:
		changes.append(add(village, regenerating, int(item[1]), int(item[2]), 1))
	out = village.end_harvest(item)
	return changes + [{"type": "added", "item": describe.item_data(village, unit, get_item_from_id(unit[0]))} for unit in out]

# fights ---------------------------------------------------------------------------------------------------------------

def fight(village, command):
	"""The client calculated it. Those who are not there (any more) are skipped, it can not take back a fight."""
	return quests.fight(village, lambda: _remove_dead(village, command))

def _remove_dead(village, command):
	"""IsoFightingElement.kill and checkPutToGraveyard"""
	available, dead = {}, []
	for item, data in village.items():
		available.setdefault(item_ref(item), []).append((item, data))

	def take(refs, fits):
		for ref in refs:
			here = available.get(ref_key(ref), [])
			found = next((entry for entry in here if fits(*entry)), None)
			if found:
				here.remove(found)
				yield found

	killed = list(take(command["killed"], lambda item, data: quests.is_enemy(village, item, data)))
	safe = quests.safe(village, [item for item, _ in killed])
	for item, data in killed:
		if id(item) in safe:
			continue
		dead.append(item)
		drops.leave(village, item, data)
		if rules.is_unit(data):
			village.note("killed", 1, data)
	for item, data in take(command["lost"], lambda item, data: rules.is_unit(data) and village.is_own(item, data)):
		dead.append(item)
		if not rules.is_animal(data) and rules.subcat(data) != Constant.SUBCATFUNC_UNIT_PEASANT:
			try_push_graveyard(village.save, int(data["id"]))
	gone = {id(item) for item in dead}
	village.town["items"][:] = [item for item in village.town["items"] if id(item) not in gone]
	return [{"type": "removed", "item": describe.item_ref(item)} for item in dead]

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
		village.note("opened", 1, data)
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
	if queue is None or not village.is_own(item, data):
		raise Refused("notAllowed")
	return item, data, queue

def _shorten(village, item, queue):
	queue["amount"] -= 1
	if queue["amount"] <= 0:
		del village.save["privateState"]["barracksQueues"][str(item[7].pop("bq"))]

def cancel_training(village, command):
	item, data, queue = _find_queue(village, command)
	if int(item[0]) == rules.MIXER:
		raise Refused("notAllowed")
	costs = (queue.get("r") or {}).pop(str(queue["amount"]), None) or village.training_costs(get_item_from_id(queue["unit"]))
	for resource, amount in costs.items():
		give(village, resource, amount)
	_shorten(village, item, queue)
	return [changed(village, item, data)]

def _finish_first(village, item, queue, seconds):
	"""Not engine.player_pop_queue_unit: it forgets what the last one had cost instead of the first one, and that the next
	one starts now (the Flash client makes them all at once then, after it was loaded again)."""
	if int(item[0]) == rules.MIXER:
		return _finish_mixing(village, item, queue)
	kind, prices = int(queue["unit"]), queue.get("r") or {}
	changes = let_out(village, int(item[1]), int(item[2]), [kind])
	add_map_currency(village.town, "xp", rules.number(get_item_from_id(kind), "xp"))
	village.note("trained", 1, get_item_from_id(kind), int(item[0]))
	queue["r"] = {str(int(number) - 1): costs for number, costs in prices.items() if int(number) > 1}
	queue["ts"] += seconds
	_shorten(village, item, queue)
	return changes

def _finish_mixing(village, item, queue):
	"""PopupSoulMixer.onBtnGet: those who were mixed come out as well."""
	parents = village.inside(item)
	changes = let_out(village, int(item[1]), int(item[2]), [int(queue["unit"]), *parents])
	for unit in parents:
		map_pop_unit_short(village.town, item, unit)
	_shorten(village, item, queue)
	return changes

def _check_mixed(village, item, queue):
	if int(item[0]) == rules.MIXER and not village.has_room_for(get_item_from_id(queue["unit"])):
		raise Refused("population")

def finish_training(village, command):
	item, data, queue = _find_queue(village, command)
	seconds = village.queue_seconds(item, queue)
	if village.now < queue["ts"] + seconds:
		raise Refused("notReady")
	_check_mixed(village, item, queue)
	return [*_finish_first(village, item, queue, seconds), changed(village, item, data)]

def speed_up(village, command):
	"""Finishes the whole queue, like BuildingQueueData.speedUp"""
	item, data, queue = _find_queue(village, command)
	costs = {"c": village.speed_up_price(item, queue)}
	check_price(village, costs)
	_check_mixed(village, item, queue)
	places_near(village, int(item[1]), int(item[2]), int(queue["amount"]) + len(village.inside(item)))
	pay(village, costs)
	changes = []
	for _ in range(int(queue["amount"])):
		changes += _finish_first(village, item, queue, 0)
	return [*changes, changed(village, item, data)]

# soul mixer -----------------------------------------------------------------------------------------------------------

# PopupSoulMixer.checkLegacy
_LEGACY = {Constant.ID_UNIT_GALAXY_DRAGON, Constant.ID_UNIT_RAINBOW_DRAGON, Constant.ID_UNIT_CRYSTAL_DRAGON, Constant.ID_UNIT_INFERNAL_DRAGON}
_LEGACY_LEVEL = 20
_STRONG = 400	# breeding_order

def _breeds():
	return sorted((rules.number(data, "breeding_order"), int(data["id"])) for data in get_game_config()["items"]
		if rules.is_unit(data) and rules.number(data, "breeding_order") > 0)

def _stronger(units, power, excluded):
	return next((place for place, (order, kind) in enumerate(units) if kind not in excluded and order >= power), len(units) - 1)

def _mixed(parents):
	"""PopupSoulMixer.generateResultUnit: the first one that is a bit stronger than the parents, with some luck"""
	units = _breeds()
	powers = [rules.number(get_item_from_id(unit), "breeding_order") for unit in parents]
	power = max(10, math.ceil(min(powers) * 0.3 + max(powers) * 0.7)) + random.randrange(12)
	if power == max(powers):
		power += 1
	if power > _STRONG:
		power = random.randrange(_STRONG, max(_STRONG + 1, units[-1][0]))
	return units[_stronger(units, power, parents)][1]

def prepare_mixing(village):
	"""The player sees the shadow of what will come out, as soon as two are inside."""
	for item, data in village.own_buildings((rules.MIXER,)):
		if not village.can_mix(item, data):
			item[7].pop(MIXING, None)
			continue
		parents = sorted(village.inside(item))
		if village.mixing(item).get("of") != parents:
			item[7][MIXING] = {"kind": _mixed(parents), "level": 0, "of": parents, "not": parents}

def _find_mixer(village, command):
	item, data = find_building(village, command["item"])
	if not village.can_mix(item, data):
		raise Refused("notAllowed")
	level = village.town["level"]
	if level < get_game_config()["globals"]["SOUL_MIXER_MIN_LEVEL"] or level < _LEGACY_LEVEL and _LEGACY.intersection(village.inside(item)):
		raise Refused("level")
	prepare_mixing(village)
	return item, data, village.mixing(item)

def power_up(village, command):
	"""PopupSoulMixer.applyPowerup. The Flash client takes the step of the next level, and so do we."""
	item, data, mixing = _find_mixer(village, command)
	costs = {"c": rules.power_up(mixing["level"])[0]}
	check_price(village, costs)
	pay(village, costs)
	units, level = _breeds(), mixing["level"] + 1
	excluded, power = [*mixing["not"], mixing["kind"]], rules.number(get_item_from_id(mixing["kind"]), "breeding_order")
	if power >= _STRONG:
		place = _stronger(units, random.randrange(_STRONG, max(_STRONG + 1, units[-1][0])), excluded)
	else:
		place = _stronger(units, power, excluded) + rules.power_up(level)[1]
		while place < len(units) - 1 and units[place][1] in excluded:
			place += 1
	item[7][MIXING] = {**mixing, "kind": units[min(place, len(units) - 1)][1], "level": level, "not": excluded}
	return [changed(village, item, data)]

def mix(village, command):
	"""The result is known from the beginning, like in the save of the Flash client."""
	item, data, mixing = _find_mixer(village, command)
	if village.is_unit_limit_reached(get_item_from_id(mixing["kind"])):
		raise Refused("limit")
	del item[7][MIXING]
	player_push_queue_unit(village.save, item, mixing["kind"], _new_queue_id(village), True)
	village.queue(item)["ts"] = village.now
	village.note("mixed", 1)
	return [changed(village, item, data)]

# animals --------------------------------------------------------------------------------------------------------------

def capture(village, command):
	"""IA.checkAnimalBehaviour: a caught animal walks to its ranch or to the town hall. It only stays with the player if it is on own
	land, because the save has nothing else that says so. So here it is there at once, and the client lets it walk."""
	unit, unit_data = _find_units(village, [command["unit"]])[0]
	target, data = next(((item, data) for item, data in village.items()
		if item_ref(item) == ref_key(command["target"]) and not village.is_own(item, data)), (None, None))
	if target is None:
		raise Refused("notFound")
	if not rules.is_animal(data) or not are_neighbors(unit, unit_data, target, data):
		raise Refused("notAllowed")
	place = _place_at_home(village, target, data)
	if place is None:
		raise Refused("occupied")
	before = describe.item_ref(target)
	target[1:3] = place
	village.note("captured", 1, data)
	return [changed(village, target, data, before)]

def _place_at_home(village, animal, data):
	"""Next to the nearest building for it, otherwise next to the town hall"""
	owned = set(rules.owned_land(village.town))
	def distance(item):
		return math.hypot(int(item[1]) - int(animal[1]), int(item[2]) - int(animal[2]))
	homes = [(rules.home_of(int(item[0])) != rules.subcat(data), distance(item), int(item[1]), int(item[2])) for item, building in village.items()
		if not rules.is_unit(building) and village.is_own(item, building)
		and (rules.home_of(int(item[0])) == rules.subcat(data) or rules.subcat(building) == rules.TOWN_HALL)]
	land = [rules.land_rect(number) for number in sorted(owned)]
	*_, x, y = min(homes) if homes else (0, land[0]["x"] + 10, land[0]["y"] + 10) if land else (0, 50, 50)
	return next((tile for tile in village.free_tiles(x, y) if rules.land_number(*tile) in owned), None)

def breed(village):
	"""IsoElement.collect of the nursery: two animals of a kind get a young one. Here it comes without a click, because a
	nursery brings no resource."""
	changes, data = [], get_item_from_id(rules.NURSERY)
	for item, _ in village.own_buildings((rules.NURSERY,)):
		inside = village.inside(item)
		if len(inside) != 2 or inside[0] != inside[1] or village.is_unfinished(item) or village.now < int(item[4]) + rules.number(data, "activation"):
			continue
		place = next(village.free_tiles(int(item[1]), int(item[2])), None)
		if place:
			item[4] = village.now
			add_map_currency(village.town, "xp", rules.number(data, "collect_xp"))
			changes.append(add(village, inside[0], *place))
	return changes
