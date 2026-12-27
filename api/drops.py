"""What enemies leave behind: Token and CollectableManager.getLoot in the Flash client. It belongs to the player at once, picking it up is only seen."""
import math
import random

from constants import Constant
from engine import add_map_currency

from api import describe, rules
from api.pieces import PIECES

GOLD = 5	# as in engine.map_kill_item
_ENEMIES, _BOSSES = 0, 1	# CollectableManager.SOURCE_
_RATES = (0.5, 2.5, 4)	# % for epic, rare and uncommon ones
_ENEMY_RACES = {"h": "t", "t": "h"}
_SEA_MONSTERS = {548, 549}

def _experience(data):
	"""IsoFightingElement.kill"""
	if rules.is_unit(data):
		return rules.number(data, "collect_xp")
	return math.ceil(rules.number(data, "cost") // 4 * 0.02) if data["cost_type"] == "s" else 0

def _find_piece(village, data):
	if village.race == "t":
		return None
	boss = False
	if data["race"] != _ENEMY_RACES.get(village.race) and int(data["id"]) not in _SEA_MONSTERS:
		if rules.subcat(data) != Constant.SUBCATFUNC_UNIT_BOSS:
			return None
		boss = True
	luck = random.random() * (_RATES[1] if boss else 100)
	for rarity, rate in enumerate(_RATES):
		found = [(number, place) for number, (_, _, pieces) in PIECES.items() for place, (_, *where) in enumerate(pieces, 1)
			if where == [_BOSSES if boss else _ENEMIES, rarity]]
		if luck < rate and found:
			return random.choice(found)
	return None

def _keep(village, number, place):
	"""As in op.cmd_add_collectable. Old saves can have fewer collections."""
	owned = village.save["privateState"].setdefault("collections", [[]])
	while len(owned) <= number:
		owned.append([0] * 6)
	owned[number][place] += 1
	name, _, pieces = PIECES[number]
	return {"collection": number, "place": place, "name": rules.literal(pieces[place - 1][0]), "of": rules.literal(name),
		"owned": sum(count > 0 for count in owned[number][1:6]), "count": len(pieces)}

def leave(village, item, data):
	"""Something of an enemy is on the ground now. Buildings only have something if they can fight."""
	if not rules.is_unit(data) and not rules.number(data, "attack"):
		return
	xp = _experience(data)
	add_map_currency(village.town, "coins", GOLD)
	add_map_currency(village.town, "xp", xp)
	piece = _find_piece(village, data) if rules.is_unit(data) else None
	village.drops.append({"item": describe.item_ref(item), "gold": GOLD, "xp": xp, "piece": _keep(village, *piece) if piece else None})
