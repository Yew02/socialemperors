"""The second town of a player: TownManager and PopupRaceSelector in the Flash client. Each has its own level, resources and units."""
from engine import TOWN_PRICE_CASH, TOWN_PRICE_GOLD, TROLL_RACE_REQUIRED_LEVEL
from op import cmd_buy_map

from api import orders, rules	# orders needs describe, and describe needs this: only as modules

SECOND = 1
TROLLS = "t"	# the original has no other choice
_PRICES = {"gold": TOWN_PRICE_GOLD, "cash": TOWN_PRICE_CASH}
_VERSION = None	# of the Flash client, op.py does not use it for this

def _count(save):
	"""The server puts the second map into every save, only `privateState` tells whether it was bought."""
	return min(len(save["privateState"].get("maps") or ()) or 1, len(save["maps"]))

def find(save, number):
	"""The first one if the player does not have this one."""
	try:
		number = int(number or 0)
	except (ValueError, TypeError):
		return 0
	return number if 0 <= number < _count(save) else 0

def describe(village):
	towns = village.save["maps"][:_count(village.save)]
	names = village.save["playerInfo"].get("map_names") or []
	return {
		"current": village.number,
		"list": [{"race": "trolls" if town["race"] == TROLLS else "humans", "level": int(town["level"]),
			"name": str(names[number]) if number < len(names) else ""} for number, town in enumerate(towns)],
		"offer": None if len(towns) > SECOND or len(village.save["maps"]) <= SECOND else {
			"level": TROLL_RACE_REQUIRED_LEVEL, "prices": [rules.price(resource, amount) for resource, amount in _PRICES.items()]},
	}

def buy(village, command):
	save, resource = village.save, command["resource"]
	if describe(village)["offer"] is None:
		raise orders.Refused("notAllowed")
	if village.town["level"] < TROLL_RACE_REQUIRED_LEVEL:
		raise orders.Refused("level")
	owned = save["playerInfo"]["cash"] if resource == "cash" else village.town["coins"]
	if owned < _PRICES[resource]:
		raise orders.Refused("notEnough", resource)
	if not cmd_buy_map(save, None, [SECOND, int(resource == "cash"), TROLLS, village.number], _VERSION, village.number):
		raise orders.Refused("notAllowed")
	if resource == "cash":
		village.note("spent", _PRICES[resource])
	return []
