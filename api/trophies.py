"""Collections of pieces that enemies, trees and stones leave: CollectableManager and popupCollections in the Flash client."""
from constants import Constant
from get_game_config import get_item_from_id

from api import rules
from api.pieces import PIECES

_PRICES = {10: 15, 20: 20, 21: 400, 22: 400}	# Config.PRIZE_COLLECTIONS_CASH, the others 5
_ONCE = {21, 22}
_NOT_FOR_SALE = {23}

def owned(save, number):
	"""[was the reward bought or claimed, how many of each piece]. Old saves can have fewer collections."""
	found = save["privateState"].setdefault("collections", [[]])
	while len(found) <= number:
		found.append([0] * 6)
	return found[number]

def _price(counts, number):
	"""getRealPrice: one less for every different piece, but not for 10 and 20"""
	price = _PRICES.get(number, 5)
	return price if number in (10, 20) else max(1, price - sum(count > 0 for count in counts[1:6]))

def _has_reward(save, kind):
	town = save["maps"][0]
	return town["store"].get(str(kind), 0) > 0 or any(rules.is_own(item, data, town) for item, data in rules.known_items(town) if int(item[0]) == kind)

def state(save, number):
	"""(price or None, why it can not be claimed or None)"""
	counts, kind = owned(save, number), PIECES[number][1]
	done = number in save["privateState"]["collectionsCompleted"]
	price = None if number in _NOT_FOR_SALE or counts[0] or done and number in _ONCE else _price(counts, number)
	if min(counts[1:6]) <= 0:
		return price, "notReady"
	if number in _ONCE:
		return price, "notAllowed" if done or save["maps"][0]["store"].get(str(kind), 0) else None
	is_decoration = rules.subcat(get_item_from_id(kind)) == Constant.SUBCATFUNC_BUILDING_DECO
	return price, "limit" if not is_decoration and _has_reward(save, kind) else None

def show(save):
	"""Trolls have none."""
	result = []
	for number, (name, kind, pieces) in PIECES.items() if save["maps"][0]["race"] != "t" else ():
		price, problem = state(save, number)
		counts = owned(save, number)
		result.append({"id": number, "name": rules.literal(name), "reward": kind, "done": bool(counts[0]) or number in _ONCE and number in save["privateState"]["collectionsCompleted"],
			"price": None if price is None else rules.price("cash", price), "problem": problem,
			"pieces": [{"name": rules.literal(text), "count": count} for (text, *_), count in zip(pieces, counts[1:6])]})
	return result
