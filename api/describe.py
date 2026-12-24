"""Describes a save in the format of the web client, see webclient/API.md. Changes nothing."""
from get_game_config import get_game_config

from api import rules

def kind(data, race):
	sell, made = rules.sell_price(data, race), rules.production(data, race)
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
		"sell": sell and {"resource": sell[0], "amount": sell[1]},
		"collect": made and {"resource": made[0], "amount": made[1], "seconds": made[2]},
	}

def item_ref(item):
	return {"kind": int(item[0]), "x": int(item[1]), "y": int(item[2])}

def item_data(item, data, town):
	collecting = rules.collecting(item, data, town)
	return {
		**item_ref(item),
		# the initial village has fields with orientation 2, Flash shows the last picture for them
		"orientation": min(max(0, int(item[3])), rules.orientations(data) - 1),
		"ready": collecting and collecting[0],
		"own": rules.is_own(item, data, town) and not rules.is_training(item),
	}

def status(save):
	"""What commands can change."""
	town, levels = save["maps"][0], get_game_config()["levels"]
	level = int(town["level"])
	return {
		# only the Flash client changes the level: it also gives the reward for it, new buildings and enemies
		"level": level,
		"xp": int(town["xp"]),
		"levelStart": int(levels[min(level, len(levels)) - 1]["exp_required"]) if level > 0 else 0,
		"nextLevel": int(levels[level]["exp_required"]) if level < len(levels) else None,
		"resources": {
			"gold": int(town["coins"]),
			"wood": int(town["wood"]),
			"stone": int(town["stone"]),
			"food": int(town["food"]),
			"cash": int(save["playerInfo"]["cash"]),
		},
	}

def village(save, now, read_only=False):
	town, size = save["maps"][0], rules.LAND_SIZE
	items, kinds = [], {}
	for item, data in rules.known_items(town):
		items.append(item_data(item, data, town))
		if str(item[0]) not in kinds:
			kinds[str(item[0])] = kind(data, town["race"])
	return {
		"player": {"id": str(save["playerInfo"]["pid"]), "name": str(save["playerInfo"]["name"])},
		"readOnly": read_only,
		**status(save),
		"time": now,
		"land": [{"x": (n - 1) % 5 * size, "y": (n - 1) // 5 * size, "width": size, "height": size} for n in rules.owned_land(town)],
		"items": items,
		"kinds": kinds,
	}

def newest_first(saves):
	return sorted(saves, key=lambda save: save["playerInfo"].get("last_logged_in") or 0, reverse=True)

def players(saves):
	return {"players": [{
		"id": str(save["playerInfo"]["pid"]),
		"name": str(save["playerInfo"]["name"]),
		"level": int(save["maps"][0]["level"]),
	} for save in newest_first(saves)]}

def _category(data):
	category, subcategory, function = (rules.number(data, key) for key in ("category_id", "subcategory_id", "subcat_functional"))
	if subcategory == 11 or function == rules.HOUSE:
		return "houses"
	if subcategory == 12 or function in (121, 122, 123, 124):
		return "resources"
	if category == 2 or function in (211, 221, 222, 231):	# also castles, which train units as well
		return "defense"
	if category == 3 or function in (131, 134, 311, 321, 331, 341) or rules.number(data, "trains"):	# 131, 134: upgrades
		return "army"
	if category == 1:
		return "village"
	if category == 4 or function == 411:
		return "decorations"
	return "other"	# wonders

def catalog(save):
	"""Also what needs a higher level: at the end of its category, like in the shop of the Flash client."""
	town = save["maps"][0]

	def order(data):
		level = rules.needed_level(data, save)
		locked = level > town["level"]
		return rules.number(data, "category_id"), locked, level if locked else 0, rules.number(data, "display_order")

	return {"entries": [{
		"kind": {"id": int(data["id"]), **kind(data, town["race"])},
		"price": {"resource": rules.RESOURCES[data["cost_type"]], "amount": rules.number(data, "cost")},
		"level": rules.needed_level(data, save),
		"category": _category(data),
		"left": rules.left_to_build(data, town),
	} for data in sorted((data for data in get_game_config()["items"] if rules.is_in_shop(data, town)), key=order)]}
