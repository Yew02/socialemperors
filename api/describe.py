"""Describes a village in the format of the web client, see webclient/API.md. Changes nothing."""
from get_game_config import get_game_config, get_item_from_id

from api import collections, daily, fights, forge, goals, houses, magic, neighbors, nests, packs, quests, rules, sandbox, shelves, survival, towns, trophies, waits
from api.rules import price
from api.village import MARKET_RESET, MAX_QUEUE, MAX_TRADES

# kinds ----------------------------------------------------------------------------------------------------------------

def kind(data, race):
	sell, made, following = rules.sell_price(data, race), rules.production(data, race), rules.upgrade(data, race)
	unit = rules.trained_unit(data, race)
	return {
		"name": str(data["name"]),
		"image": str(data["img_name"]),
		"unit": rules.is_unit(data),
		"width": rules.number(data, "width"),
		"height": rules.number(data, "height"),
		"orientations": rules.orientations(data),
		"velocity": rules.number(data, "velocity"),
		"life": rules.number(data, "life"),
		"attack": rules.number(data, "attack"),
		**fights.fields(data),
		"sell": sell and price(*sell),
		"collect": made and {**price(made[0], made[1]), "seconds": made[2]},
		"accepts": rules.accepts(data, race),
		"trains": unit and int(unit["id"]),
		"upgrade": following and {
			"kind": int(following[0]["id"]),
			"name": str(following[0]["name"]),
			"price": price(following[1], following[2]),
			"level": rules.number(following[0], "min_level"),
		},
		"worker": rules.is_worker(data, race),
		"animal": rules.is_animal(data),
		"home": rules.home_of(int(data["id"])) is not None,
		"harvest": rules.is_harvest(data),
		"window": rules.window(data, race),
	}

def kinds(numbers, race, known=()):
	"""Of these numbers, what they train, call and can be upgraded to, but not the known ones."""
	result, waiting = {}, list(numbers)
	while waiting:
		number = str(waiting.pop())
		data = get_item_from_id(number) if number not in result and number not in known else None
		if data is not None:
			result[number] = kind(data, race)
			if result[number]["trains"] is not None:
				waiting.append(result[number]["trains"])
			if result[number]["upgrade"]:
				waiting.append(result[number]["upgrade"]["kind"])
			waiting += result[number]["summons"]
	return result

def rewarded_kinds(rewards):
	return {reward["kind"] for reward in rewards if "kind" in reward}

def named_kinds(status, items):
	"""Every kind that is named by its number in these, without the lists of `accepts`. `items`: ItemData"""
	numbers = {int(number) for number in status["training"]} | {stored["kind"] for stored in status["storage"]}
	if status["unitStorage"]:
		numbers |= {stored["kind"] for stored in status["unitStorage"]["units"]}
	numbers |= magic.kinds(status) | houses.kinds(status)
	if status["forge"]:
		numbers |= {prize["kind"] for prize in status["forge"]["prizes"]}
	if status["survival"]:
		numbers |= {prize["kind"] for arena in status["survival"]["arenas"] for prize in arena["prizes"]}
	numbers |= {nest["kind"] for nest in (status["dragons"], status["monsters"]) if nest}
	if status["daily"]:
		numbers |= rewarded_kinds(reward for day in status["daily"]["days"] for reward in day)
	for item in items:
		numbers.add(item["kind"])
		if item["activity"]:
			numbers.update(item["activity"]["inside"])
			if item["activity"]["result"]:
				numbers.add(item["activity"]["result"])
			if item["activity"]["training"] and item["activity"]["training"]["kind"] is not None:
				numbers.add(item["activity"]["training"]["kind"])
	return numbers

# items ----------------------------------------------------------------------------------------------------------------

def item_ref(item):
	return {"kind": int(item[0]), "x": int(item[1]), "y": int(item[2])}

def item_data(village, item, data):
	working = village.working(item, data)
	return {
		**item_ref(item),
		# the initial village has fields with orientation 2, Flash shows the last picture for them
		"orientation": min(max(0, int(item[3])), rules.orientations(data) - 1),
		"ready": working[0] if working else quests.ready(village, item, data),
		"own": village.is_own(item, data) and village.queue(item) is None,
		"enemy": quests.is_enemy(village, item, data),
		"activity": _activity(village, item, data, working),
	}

def _activity(village, item, data, working):
	amount = working and working[1]
	if rules.is_harvest(data):
		harvest = village.harvests.get((int(item[0]), int(item[1]), int(item[2])))
		return harvest and {"inside": [kind for kind, _, _ in harvest["workers"]], "capacity": rules.capacity(data),
			"hours": None, "amount": amount, "started": harvest["started"],
			"mix": None, "result": None, "helpers": None, "training": None}
	if rules.is_unit(data) or not village.is_own(item, data):
		return None
	helpers = _helpers(village, item, data)
	training = _training(village, item)
	inside, capacity = village.inside(item), rules.capacity(data)
	if int(item[0]) == rules.WAREHOUSE:
		warehouse = village.warehouse()
		inside, capacity = ([kind for kind, count in warehouse[1].items() for _ in range(count)], warehouse[2]) if warehouse else ([], 0)
	if not (helpers or training or inside or capacity or rules.trained_unit(data, village.race)):
		return None
	hours = village.hours(item, data)
	return {
		"inside": inside,
		"capacity": capacity,
		"hours": hours and [{"choice": choice, "seconds": seconds, "amount": brings} for choice, seconds, brings in hours],
		"amount": amount,
		"started": int(item[4]) if working else None,
		"mix": price("cash", rules.power_up(village.mixing(item)["level"])[0]) if village.can_mix(item, data) else None,
		"result": village.mixed_kind(item, data),
		"helpers": helpers,
		"training": training,
	}

def _helpers(village, item, data):
	needed = rules.helpers(data) if village.is_unfinished(item) else None
	if needed is None:
		return None
	names, cost = needed
	hired = min(len(item[7]["si"]), len(names))
	# friends can be enough, then it only has to be opened
	return {"names": names, "hired": hired, "price": price("cash", cost if hired < len(names) else 0)}

def _training(village, item):
	queue = village.queue(item)
	if queue is None:
		return None
	ready, in_mixer = int(queue["ts"]) + village.queue_seconds(item, queue), int(item[0]) == rules.MIXER
	return {
		"kind": None if in_mixer and village.now < ready else int(queue["unit"]),
		"count": int(queue["amount"]),
		"limit": 1 if in_mixer else MAX_QUEUE,
		"started": int(queue["ts"]),
		"ready": ready,
		"speedUp": price("cash", village.speed_up_price(item, queue)),
	}

# status ---------------------------------------------------------------------------------------------------------------

def status(village, counts=None):
	"""What commands can change. `counts`: see goals.active"""
	town, levels = village.town, get_game_config()["levels"]
	level = int(town["level"])
	used, limit = village.population()
	return {
		"level": level,
		"xp": int(town["xp"]),
		"levelStart": int(levels[min(level, len(levels)) - 1]["exp_required"]) if level > 0 else 0,
		"nextLevel": int(levels[level]["exp_required"]) if level < len(levels) else None,
		"resources": {
			"gold": int(town["coins"]),
			"wood": int(town["wood"]),
			"stone": int(town["stone"]),
			"food": int(town["food"]),
			"cash": int(village.save["playerInfo"]["cash"]),
		},
		"population": {"used": used, "limit": limit},
		"training": _trainable(village),
		"storage": [{"kind": int(data["id"]), "count": count, "sell": _stored_price(data)} for data, count in village.storage()],
		"unitStorage": _unit_storage(village),
		"land": [rules.land_rect(number) for number in rules.owned_land(town)],
		"landOffer": _land_offer(village),
		"market": _market(village),
		"goals": [] if village.sandbox else goals.active(village, counts),
		"daily": None if village.sandbox else daily.describe(village.save),
		"dragons": nests.describe(village, "dragons"),
		"monsters": nests.describe(village, "monsters"),
		"quest": quests.describe(village),
		"forge": forge.describe_forge(village),
		"survival": survival.describe_survival(village),
		"houses": houses.describe_houses(village),
		"darts": houses.describe_darts(village),
		"terrain": houses.terrain(village),
		"magic": magic.describe(village.save),
		"towns": towns.describe(village),
		"island": None,	# see islands.py
		"visit": None,	# see visits.py
		"spy": None,	# see pvp.py
		"helpers": neighbors.helpers(village),
		"sandbox": village.sandbox,
		"waits": waits.describe(village),
	}

def _trainable(village):
	units = {}
	kinds = {int(item[0]): data for item, data in village.items()}
	training = {number for number, data in kinds.items() if rules.trained_unit(data, village.race)}
	for _, data in village.own_buildings(training):
		unit = rules.trained_unit(data, village.race)
		if unit and str(unit["id"]) not in units:
			units[str(unit["id"])] = {
				"prices": [price(rules.RESOURCES[resource], amount) for resource, amount in village.training_costs(unit).items()],
				"seconds": village.training_seconds(unit),
				"population": rules.number(unit, "population"),
			}
	return units

def _stored_price(data):
	resource, amount = rules.refund(data)
	return price(resource, amount) if resource else None

def _unit_storage(village):
	warehouse = village.warehouse()
	return warehouse and {"units": [{"kind": kind, "count": count, "sell": None} for kind, count in warehouse[1].items()],
		"capacity": warehouse[2], "enlarge": price("cash", rules.enlarge_price()) if warehouse[2] < rules.max_warehouse() else None}

def _land_offer(village):
	offer = village.land_offer()
	return offer and {
		"pieces": [{"id": number, **rules.land_rect(number)} for number in offer[0]],
		"prices": [price(resource, amount) for resource, amount in offer[1].items()],
	}

def _market(village):
	market = village.market_offers()
	if market is None:
		return None
	done, _ = village.trades_done()
	return {
		"amount": market[0],
		"offers": [{"resource": rules.RESOURCES[resource], "buy": buy, "sell": sell} for resource, (buy, sell) in market[1].items()],
		"left": max(0, MAX_TRADES - done),
		"until": int(village.town["timestampLastTrade"]) + MARKET_RESET if done else None,
	}

def village(state, read_only=False):
	"""VillageData. `state`: village.Village"""
	info, state_status = state.save["playerInfo"], status(state)
	items = [item_data(state, item, data) for item, data in state.items()]
	forge_island = state_status["forge"] and forge.place(state)
	if forge_island:
		items.append(forge_island)
	return {
		"player": {"id": str(info["pid"]), "name": str(info["name"])},
		"readOnly": read_only,
		**state_status,
		"spellbook": magic.book(),
		"time": state.now,
		"items": items,
		"kinds": kinds(named_kinds(state_status, items), state.race),
	}

def newest_first(saves):
	return sorted(saves, key=lambda save: save["playerInfo"].get("last_logged_in") or 0, reverse=True)

def players(saves):
	return {"players": [{
		"id": str(save["playerInfo"]["pid"]),
		"name": str(save["playerInfo"]["name"]),
		"level": int(save["maps"][0]["level"]),
		"sandbox": rules.is_sandbox(save["maps"][0]),
	} for save in newest_first(saves)]}

def catalog(save, town, now):
	"""Also what needs a higher level: at the end, like in the shop of the Flash client."""
	is_sandbox = rules.is_sandbox(town)
	def needed(data):
		return 0 if is_sandbox else rules.needed_level(data, save)

	def order(data):
		level = needed(data)
		locked = level > town["level"]
		return locked, level if locked else rules.number(data, "display_order")

	entries = [{
		"kind": {"id": int(data["id"]), **kind(data, town["race"])},
		"price": {"resource": rules.RESOURCES[data["cost_type"]], "amount": rules.number(data, "cost")},
		"level": needed(data),
		**shelves.describe(data),
		"left": rules.left_to_build(data, town),
	} for data in sorted((data for data in get_game_config()["items"] if rules.is_in_shop(data, town)), key=order)]
	if is_sandbox:
		entries += [{
			"kind": {"id": int(data["id"]), **kind(data, town["race"])},
			"price": price("gold", 0), "level": 0, **shelves.describe_unit(data, group), "left": None,
		} for data, group in sandbox.units(town["race"])]
	surprises, offers = ([], []) if is_sandbox else (packs.packs(save, town, now), packs.offers())
	numbers = {unit["kind"] for pack in surprises for unit in pack["units"]} | {entry["info"]["trains"]["kind"] for entry in entries if entry["info"]["trains"]}
	for offer in offers:
		numbers |= rewarded_kinds(offer["rewards"]) | {unit["kind"] for unit in offer["surprise"]}
		numbers.update(kind for choice in offer["choices"] for kind in choice)
	return {"entries": entries, "limitedDays": shelves.limited_days(now), "packs": surprises, "offers": offers, "kinds": kinds(numbers, town["race"])}

def unit_collections(save, town):
	found = collections.describe(save, town)
	pieces = trophies.show(save, town)
	numbers = {unit["kind"] for one in found for unit in one["units"]} | {one["reward"] for one in pieces}
	return {"collections": found, "pieces": pieces, "kinds": kinds(numbers, town["race"])}
