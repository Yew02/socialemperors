"""
The Hell's Forge Island: CollectGameManager and PopupIslandForge in the Flash client. Six materials are collected, for that there are dragons.

There it is an event of some days, here it is always open: its five islands would be gone with it.
"""
import math
import random

from constants import Constant
from engine import HELLFORGE_INVITE_ITEM
from event_system import hellforge_buy_all_price
from get_game_config import get_event_data, get_game_config, get_item_from_id
from op import cmd_hellforge_add_item

from api import describe, rules
from api.pieces import PIECES

EVENT, OFFER = 1, 2
AREA, CORNER = 10, 10	# spawnIsland: free tiles around it, where it looks for them
COPPER, FANG, IRON, SKULL, HORN, HAMMER = range(1, 7)
# ISLAND_FORGE_ITEM_* and ISLAND_FORGE_ITEM_*_TOOLTIP
_TEXTS = {COPPER: (1688, 1699), FANG: (1689, 1700), IRON: (1690, 1701), SKULL: (1692, 1703), HORN: (1693, 1704), HAMMER: (1691, 1702)}
_WAITS = {FANG, HAMMER}	# COPPER as well in the Flash client, but there is no waiting time for islands
_LEVEL = 2	# generate
_NAME = 1686

def items():
	return {int(number): item for number, item in get_game_config()["collect_game_items"].items()}

def count(save, number, item):
	state = save["privateState"]
	if number == HELLFORGE_INVITE_ITEM:
		return min(len(state["viralOffers"][str(OFFER)]["friends"]), int(item["required"]))
	return min(int(state["collectGame"][str(number)]["counter"]), int(item["required"]))

def ready_at(village, number, item):
	"""When it can be found again, None: now"""
	ready = int(village.save["privateState"]["collectGame"][str(number)]["timestamp"]) + int(item["cooldown"])
	return ready if number in _WAITS and ready > village.now else None

def prizes():
	"""{progress: kind}"""
	return {int(needed): int(kinds[0]) for needed, kinds in sorted(get_event_data(EVENT)["rewards"].items(), key=lambda entry: int(entry[0]))}

def price(item, found):
	return int(item["last_cost"] if found == int(item["required"]) - 1 else item["cost"])

def progress(save):
	return sum(count(save, number, item) for number, item in items().items())

def describe_forge(village):
	save, materials, given = village.save, items(), village.save["privateState"].get("collectGameGivenPrizes")
	if given is None:
		return None	# an old save that is only shown, see version.py
	entries, total = [], sum(int(item["required"]) for item in materials.values())
	for number, item in materials.items():
		found, needed = count(save, number, item), int(item["required"])
		is_done, ready = found >= needed, ready_at(village, number, item)
		entries.append({
			"id": number,
			"name": rules.literal(_TEXTS[number][0]),
			"text": rules.literal(_TEXTS[number][1]).strip(),
			"count": found,
			"needed": needed,
			"price": None if is_done or not price(item, found) else rules.price("cash", price(item, found)),
			"ready": None if is_done else ready,
			"skip": rules.price("cash", int(item["speedup_cost"])) if ready and not is_done else None,
		})
	return {
		"progress": sum(entry["count"] for entry in entries),
		"total": total,
		"items": entries,
		"prizes": [{"kind": kind, "needed": needed, "taken": kind in given} for needed, kind in prizes().items()],
		"all": None if all(kind in given for kind in prizes().values()) else rules.price("cash", hellforge_buy_all_price(save)),
	}

def place(village):
	"""IsoEngine.encontrarZonaProximaLibre. It is not in the save, so it can be somewhere else the next time."""
	used = village.used_tiles(village.items())
	def is_free(x, y):
		return not any((x - dx, y - dy) in used for dx in range(AREA) for dy in range(AREA))
	least, most = AREA - 1, rules.MAP_SIZE - 1
	places = [(x, y) for x in range(least, most) for y in range(least, most)]
	for x, y in sorted(places, key=lambda tile: max(abs(tile[0] - CORNER), abs(tile[1] - CORNER))):
		if is_free(x, y):
			margin = (AREA - rules.number(get_item_from_id(rules.FORGE), "width")) // 2
			return {"kind": rules.FORGE, "x": x - margin, "y": y - margin, "orientation": 0, "ready": None, "own": False, "enemy": False, "activity": None}
	return None

# collecting -----------------------------------------------------------------------------------------------------------

def add(village, number):
	"""One more, if it is not complete. How a piece of a collection is described, or None"""
	item = items()[number]
	if count(village.save, number, item) >= int(item["required"]):
		return None
	cmd_hellforge_add_item(village.save, None, [number, 0], None, village.number)
	village.save["privateState"]["collectGame"][str(number)]["timestamp"] = village.now
	return {"collection": len(PIECES) + 1, "place": number, "name": rules.literal(_TEXTS[number][0]), "of": rules.literal(_NAME),
		"owned": count(village.save, number, item), "count": int(item["required"])}

def look_for(village, ref, number, luck):
	"""CollectGameManager.generate: the more are missing, the better the chance (%)."""
	item = items()[number]
	missing = int(item["required"]) - count(village.save, number, item)
	if missing <= 0 or int(village.town["level"]) < _LEVEL or ready_at(village, number, item) or random.random() * 100 > luck * 3 ** (missing / 7):
		return
	village.drops.append({"item": describe.item_ref(ref), "gold": 0, "xp": 0, "piece": add(village, number)})

def killed(village, item):
	"""onEnemyKilled"""
	look_for(village, item, FANG, 0.25)

def collected(village, item, seconds):
	"""onResourceCollected: only of buildings where the player chooses the hours"""
	look_for(village, item, IRON, seconds / (8 * 3600))
