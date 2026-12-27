"""Collections of units: UnitCollectionsManager and PopupAllUnits in the Flash client. Who owned all units of one gets a reward."""
from get_game_config import get_game_config, get_item_from_id

from api import rules

REWARD = {"resource": "cash", "amount": 1}	# PopupAllUnits.getCollectionReward

def everything():
	"""{number: collection} in the order of the window"""
	found = sorted(get_game_config()["units_collections_categories"].values(), key=lambda one: int(one["position"]))
	return {int(one["category_id"]): one for one in found}

def units(one):
	"""{kind: price in cash}. Some have a price for each unit, the others one for all."""
	costs = one["costs"] or []
	return {int(kind): int(costs[index] if index < len(costs) and costs[index] is not None else one["cost"])
		for index, kind in enumerate(one["units"]) if kind is not None}

def _name(one):
	number = str(one["category_lang_id"])
	return next((str(text["text"]) for text in get_game_config()["localization_strings"] if str(text["id"]) == number), "")

def owned(save):
	"""What the player had once also counts."""
	town, had = save["maps"][0], {int(kind) for kind in save["privateState"]["boughtUnits"]}
	for item in town["items"]:
		data = get_item_from_id(item[0]) if int(item[0]) not in had else None
		if data and rules.is_unit(data) and rules.is_own(item, data, town):
			had.add(int(item[0]))
	return had | {int(kind) for kind in town["store"]}

def describe(save):
	had, done = owned(save), save["privateState"]["unitCollectionsCompleted"]
	return [{
		"id": number,
		"name": _name(one),
		"units": [{"kind": kind, "price": {"resource": "cash", "amount": cost}, "owned": kind in had} for kind, cost in units(one).items()],
		"reward": REWARD,
		"done": number in done,
	} for number, one in everything().items()]
