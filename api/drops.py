"""What enemies leave behind: Token and CollectableManager.getLoot in the Flash client. It belongs to the player at once, picking it up is only seen."""
import math
import random

from constants import Constant
from engine import add_map_currency

from api import describe, forge, rules, trophies
from api.pieces import PIECES

GOLD = 5	# as in engine.map_kill_item
ENEMIES, BOSSES, HARVEST, HARDCORE = 0, 1, 3, 5	# CollectableManager.SOURCE_
_RATES = (0.5, 2.5, 4)	# % for epic, rare and uncommon ones
_ENEMY_RACES = {"h": "t", "t": "h"}
_SEA_MONSTERS = {548, 549}

def _experience(data):
	"""IsoFightingElement.kill"""
	if rules.is_unit(data):
		return rules.number(data, "collect_xp")
	return math.ceil(rules.number(data, "cost") // 4 * 0.02) if data["cost_type"] == "s" else 0

def _find_piece(village, data, is_hard=False):
	if village.race == "t":
		return None
	source = ENEMIES
	if is_hard:
		source = HARDCORE
		if random.random() >= 0.5:
			return None
	elif rules.is_harvest(data):
		source = HARVEST
	elif data["race"] != _ENEMY_RACES.get(village.race) and int(data["id"]) not in _SEA_MONSTERS:
		if rules.subcat(data) != Constant.SUBCATFUNC_UNIT_BOSS:
			return None
		source = BOSSES
	luck = random.random() * (_RATES[1] if source == BOSSES else 100)
	for rarity, rate in enumerate(_RATES):
		found = [(number, place) for number, (_, _, pieces) in PIECES.items() for place, (_, *where) in enumerate(pieces, 1)
			if where == [source, rarity]]
		if luck < rate and found:
			return random.choice(found)
	return None

def _keep(village, number, place):
	"""As in op.cmd_add_collectable"""
	counts = trophies.owned(village.save, number)
	counts[place] += 1
	name, _, pieces = PIECES[number]
	return {"collection": number, "place": place, "name": rules.literal(pieces[place - 1][0]), "of": rules.literal(name),
		"owned": sum(count > 0 for count in counts[1:6]), "count": len(pieces)}

def leave(village, item, data):
	"""Something of an enemy is on the ground now. Buildings only have something if they can fight."""
	if not rules.is_unit(data) and not rules.number(data, "attack"):
		return
	xp = _experience(data)
	add_map_currency(village.town, "coins", GOLD)
	add_map_currency(village.town, "xp", xp)
	piece = _find_piece(village, data) if rules.is_unit(data) else None
	village.drops.append({"item": describe.item_ref(item), "gold": GOLD, "xp": xp, "piece": _keep(village, *piece) if piece else None})
	if rules.is_unit(data):
		forge.killed(village, item)

def harvested(village, item, data):
	"""IsoElement.tick: a tree, stones or gold can also have a piece."""
	piece = _find_piece(village, data)
	if piece:
		village.drops.append({"item": describe.item_ref(item), "gold": 0, "xp": 0, "piece": _keep(village, *piece)})

def on_island(village, ref, data, is_hard, always):
	"""Quest.elementKilled, QuestIslaHardGeneric.elementKilledExtra: only pieces. `always`: not only bosses have some."""
	for _ in range(always + (rules.subcat(data) == Constant.SUBCATFUNC_UNIT_BOSS)):
		piece = _find_piece(village, data, is_hard)
		if piece:
			village.drops.append({"item": describe.item_ref(ref), "gold": 0, "xp": 0, "piece": _keep(village, *piece)})
