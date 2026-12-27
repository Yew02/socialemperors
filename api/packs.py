"""Surprise packages with units and offers of several things: UnitPacksManager and PromotionPacks in the Flash client."""
import math
import random

from get_game_config import get_game_config, get_item_from_id

from api import rules
from api.rules import price

DISCOUNTS = ((2, 10), (8, 15))	# UnitPacksManager: from this count on, percent
_PLAIN, _SURPRISE, _CHOICE = 0, 1, 2	# PromotionPacks.TYPE_...

def max_count():
	"""How many can be bought together"""
	return int(get_game_config()["globals"]["MAX_PACKS_ALLOWED_TO_BUY"])

# packs ----------------------------------------------------------------------------------------------------------------

def _on_sale(save, town, now):
	"""UnitPacksManager.getAvailablePacks, with those that need a higher level. One for each place in the shop."""
	level, places = town["level"], {}
	for pack in get_game_config()["unit_packs"]:
		if (int(pack["in_store"]) != 1 or not any(resource in pack["price"] for resource in "cg") or left(save, pack) == 0
				or int(pack["duration"]) and not int(pack["starts_at"]) <= now < int(pack["starts_at"]) + int(pack["duration"])
				or int(pack["max_level"]) and level > int(pack["max_level"])):
			continue
		other = places.get(pack["store_order"])
		if other is None or int(pack["slot_priority"]) < int(other["slot_priority"]):
			places[pack["store_order"]] = pack
	return [places[place] for place in sorted(places)]

def left(save, pack):
	most = int(pack["max_purchable"])
	return max(0, most - int(save["privateState"].get("unitPacks", {}).get(str(pack["id"]), 0))) if most else None

def find(save, town, now, number):
	return next((pack for pack in _on_sale(save, town, now) if int(pack["id"]) == number), None)

def costs(pack, count):
	"""Like op.cmd_buy_unit_pack, which rounds up. {resource type: amount}"""
	resource = "c" if "c" in pack["price"] else "g"
	percent = max((percent for least, percent in DISCOUNTS if count >= least), default=0)
	return {resource: math.ceil(int(pack["price"][resource]) * count * (100 - percent) / 100)}

def _categories(pack):
	"""{category: chance}. "custom": the special units of the pack, others: units with this number"""
	chances = {name: float(chance) for name, chance in pack["pack_category"].items() if float(chance) > 0}
	return {name: chance / sum(chances.values()) for name, chance in chances.items()}

def _units(pack, category):
	"""{kind: weight}"""
	units = {}
	if category == "custom":
		for unit in pack["custom"]:
			units[int(unit["id"])] = units.get(int(unit["id"]), 0) + float(unit["chances"])
	else:
		number = next((int(number) for number, chance in pack["pack_num"].items() if float(chance) > 0), 1)
		units = {int(data["id"]): float(data["pack_chance"] or 0) for data in get_game_config()["items"]
			if data.get("pack_category") is not None and int(data["pack_category"]) == int(category) and int(data["pack_num"] or 0) == number}
	return {kind: weight for kind, weight in units.items() if weight > 0 and get_item_from_id(kind)}

def draw(pack, count):
	"""UnitPacksManager.selectUnits: chooses a category, then a unit. Not the same one twice, as long as there are others."""
	categories, result = _categories(pack), []
	for _ in range(count * int(pack["units_given"])):
		units = _units(pack, random.choices(list(categories), list(categories.values()))[0])
		units = {kind: weight for kind, weight in units.items() if kind not in result} or units
		result.append(random.choices(list(units), list(units.values()))[0])
	return result

def packs(save, town, now):
	result = []
	for pack in _on_sale(save, town, now):
		(resource, amount), = costs(pack, 1).items()
		special = _units(pack, "custom") if "custom" in _categories(pack) else {}
		share = 100 * _categories(pack).get("custom", 0) / (sum(special.values()) or 1)
		result.append({
			"id": int(pack["id"]),
			"name": str(pack["name"]),
			"text": str(pack["description"]),
			"image": str(pack["img"]) if pack["img"] else None,
			"price": price(rules.RESOURCES[resource], amount),
			"level": int(pack["min_level"]),
			"left": left(save, pack),
			"discounts": [{"count": least, "percent": percent} for least, percent in DISCOUNTS],
			"units": [{"kind": kind, "chance": round(weight * share, 2)} for kind, weight in special.items()],
		})
	return result

# offers ---------------------------------------------------------------------------------------------------------------

_OFFER_RESOURCES = {"gold": "gold", "wood": "wood", "stone": "stone", "food": "food", "xp": "xp", "mana": "mana"}

def stored(kinds):
	"""Rewards that go to the storage, the same ones together"""
	return [{"kind": kind, "count": kinds.count(kind)} for kind in dict.fromkeys(kinds)]

def offers():
	"""PopupNews shows them in this order."""
	result = []
	for offer in sorted((offer for offer in get_game_config()["offer_packs"] if int(offer["enabled"]) == 1), key=lambda offer: int(offer["position"])):
		kind, items, surprise, before = int(offer["pack_type"]), offer["items"], [], 0
		if kind not in (_PLAIN, _SURPRISE, _CHOICE):
			continue	# opens a window about something else
		if kind == _SURPRISE:
			for unit, until in items:	# the chances add up to 100
				surprise.append({"kind": int(unit), "chance": until - before})
				before = until
		result.append({
			"id": int(offer["id"]),
			"price": price("cash", int(offer["cost_cash"])),
			"rewards": [price(resource, int(offer[key])) for key, resource in _OFFER_RESOURCES.items() if int(offer[key] or 0) > 0]
				+ (stored([int(item) for item in items]) if kind == _PLAIN else []),
			"choices": [[int(item) for item in choice] for choice in items] if kind == _CHOICE else [],
			"surprise": surprise,
		})
	return result

def open_offer(offer, picks):
	"""What the player gets"""
	chosen = list(picks)
	if offer["surprise"]:
		chosen += random.choices([unit["kind"] for unit in offer["surprise"]], [unit["chance"] for unit in offer["surprise"]])
	return offer["rewards"] + stored(chosen)
