"""The commands of the web client. The caller has the lock, writes the save and can undo everything."""
import random

from constants import Constant
from engine import add_mana, add_store_item, give_levelup_reward
from get_game_config import get_game_config, get_item_from_id

from api import arenas, arrivals, bonuses, buildings, describe, goals, house_orders, islands, magic, rules, sandbox, towns, units, visits, waits
from api.survival import ARENAS
from api.orders import Refused, add, remove

MAX_ITEMS = 5000	# in the list of a command
LEVEL_MAGIC = 15	# Config.LEVEL_MAGIC

_COMMANDS = {
	"move": (buildings.move, {"moves": list}),
	"build": (buildings.build, {"kind": int, "x": int, "y": int, "orientation": int}),
	"sell": (buildings.sell, {"item": dict}),
	"upgrade": (buildings.upgrade, {"item": dict}),
	"buyLand": (buildings.buy_land, {"id": int, "resource": str}),
	"store": (buildings.store, {"item": dict}),
	"placeStored": (buildings.place_stored, {"kind": int, "x": int, "y": int, "orientation": int}),
	"sellStored": (buildings.sell_stored, {"kind": int}),
	"takeUnit": (buildings.take_unit, {"kind": int}),
	"trade": (buildings.trade, {"resource": str, "buy": bool}),
	"collect": (units.collect, {"item": dict}),
	"enter": (units.enter, {"units": list, "target": dict}),
	"leave": (units.leave, {"item": dict, "kind": (int, type(None))}),
	"hours": (units.hours, {"item": dict, "choice": int}),
	"hire": (units.hire, {"item": dict}),
	"train": (units.train, {"item": dict}),
	"cancelTraining": (units.cancel_training, {"item": dict}),
	"finishTraining": (units.finish_training, {"item": dict}),
	"speedUp": (units.speed_up, {"item": dict}),
	"fight": (units.fight, {"killed": list, "lost": list}),
	"capture": (units.capture, {"unit": dict, "target": dict}),
	"mix": (units.mix, {"item": dict}),
	"powerUp": (units.power_up, {"item": dict}),
	"enlargeStorage": (buildings.enlarge_storage, {}),
	"buyCash": (bonuses.buy_cash, {"amount": int}),
	"claimDaily": (bonuses.claim_daily, {}),
	"skipGoal": (bonuses.skip_goal, {"id": int}),
	"did": (bonuses.did, {"watch": str, "count": int}),
	"buyPack": (bonuses.buy_pack, {"id": int, "count": int}),
	"buyOffer": (bonuses.buy_offer, {"id": int, "picks": list}),
	"buyCollected": (bonuses.buy_collected, {"collection": int, "kind": int}),
	"claimCollection": (bonuses.claim_collection, {"id": int}),
	"finishPieces": (bonuses.finish_pieces, {"id": int, "buy": bool}),
	"buyTown": (towns.buy, {"resource": str}),
	"forge": (bonuses.use_forge, {"do": str, "id": int}),
	"house": (house_orders.use, {"do": str, "id": int}),
	"rename": (house_orders.rename, {"name": str}),
	"setWaits": (waits.turn, {"on": bool}),
	"setLevel": (sandbox.set_level, {"level": int}),
	"nest": (bonuses.nest, {"nest": str, "do": str}),
	"buyMana": (magic.buy_mana, {"resource": str}),
	"learnSpell": (magic.learn, {"id": int, "resource": str}),
	"castSpell": (magic.cast, {"id": int}),
	"startIsland": (None, {"island": str, "difficulty": int, "army": list}),
	"leaveIsland": (None, {}),
	"visit": (None, {"neighbor": str}),
	"assist": (None, {"item": dict}),
	"spy": (None, {"rival": str}),
	"raid": (None, {}),
	"endRaid": (None, {"hurt": list}),
	"answerHelper": (visits.answer, {"id": str, "accept": bool}),
	"survived": (None, {"seconds": int}),
	"buyLife": (arenas.buy_life, {}),
}
_CHOICES = {
	**{(name, "resource"): {"gold", "cash"} for name in ("buyTown", "buyMana", "learnSpell")},
	("did", "watch"): set(goals.WATCH.values()),
	("forge", "do"): {"buy", "skip", "take", "prize", "all"},
	("house", "do"): set(house_orders.ORDERS),
	("nest", "nest"): {"dragons", "monsters"},
	("nest", "do"): {"activate", "step", "skip", "take"},
}

# format ---------------------------------------------------------------------------------------------------------------

def _check(data, fields):
	"""`type(...) is`, because True is an int as well."""
	if type(data) is not dict:
		raise ValueError("wrong command")
	for name, expected in fields.items():
		if name not in data or type(data[name]) not in (expected if type(expected) is tuple else (expected,)):
			raise ValueError(f"wrong {name}")

def _check_ref(ref):
	_check(ref, {"kind": int, "x": int, "y": int})

def check_format(command):
	"""Raises a ValueError."""
	_check(command, {"type": str})
	if command["type"] not in _COMMANDS:
		raise ValueError("unknown command")
	fields = _COMMANDS[command["type"]][1]
	_check(command, fields)
	for name, expected in fields.items():
		if command[name] not in _CHOICES.get((command["type"], name), (command[name],)):
			raise ValueError(f"wrong {name}")
		if name == "count" and not 0 < command["count"] <= MAX_ITEMS:
			raise ValueError("wrong count")
		if name == "picks":
			if len(command["picks"]) > MAX_ITEMS or any(type(pick) is not int for pick in command["picks"]):
				raise ValueError("wrong picks")
		elif expected is dict:
			_check_ref(command[name])
		elif expected is list:
			if len(command[name]) > MAX_ITEMS or not command[name] and command["type"] not in ("fight", "endRaid") and command.get("island") not in ARENAS:
				raise ValueError(f"wrong number of {name}")
			for entry in command[name]:
				if name == "army":
					_check(entry, {"kind": int, "count": int})
					continue
				if name == "moves":
					_check(entry, {"item": dict, "x": int, "y": int, "orientation": int})
				if name == "hurt":
					_check(entry, {"percent": int})
				_check_ref(entry["item"] if name == "moves" else entry)
	if command["type"] == "fight" and not command["killed"] and not command["lost"]:
		raise ValueError("nobody died")
	if command["type"] == "nest" and (command["do"] == "activate" or "resource" in command):
		_check(command, {"resource": str})

# what happens by itself -----------------------------------------------------------------------------------------------

def regenerate(village):
	"""MapInitializer$.regenerateResources: stones and gold that were harvested come back as one of 4 pictures."""
	changes = []
	for kind, first in ((Constant.ID_BUILDING_REGEN_STONE, Constant.ID_BUILDING_STONE_1), (Constant.ID_BUILDING_REGEN_GOLD, Constant.ID_BUILDING_GOLD_1)):
		data = get_item_from_id(kind)
		for item in [item for item, _ in village.items() if item[0] == kind]:
			if data and village.now >= int(item[4]) + rules.number(data, "activation"):
				changes += [remove(village, item), add(village, first + random.randrange(4), int(item[1]), int(item[2]), 1)]
	units.prepare_mixing(village)
	return changes + units.breed(village)

def _level_up(village):
	"""PlayerStatus.checkForLevelUp and op.cmd_rt_level_up. One after the other, every level has its reward."""
	town, config, result = village.town, get_game_config(), []
	levels = config["levels"]
	while town["level"] < len(levels) and town["xp"] >= int(levels[town["level"]]["exp_required"]):
		town["level"] += 1
		level, reached = town["level"], levels[town["level"] - 1]
		give_levelup_reward(village.save, town, reached)
		if level >= config["globals"]["START_LEVEL_MANA_REWARD"]:
			add_mana(village.save, config["globals"]["MANA_REWARD_PER_LEVEL"])
		if level == LEVEL_MAGIC and village.race == "h":
			# the Flash client looks for a place for it, GuiManager.onLevelUp
			add_store_item(town, Constant.ID_BUILDING_WIZARDRY)
		resource = rules.RESOURCES.get(reached["reward_type"])
		result.append({
			"level": level,
			"name": str(reached["name"]),
			"reward": describe.price(resource, int(reached["reward_amount"])) if resource else None,
			"unlocked": [int(data["id"]) for data in config["items"] if rules.is_in_shop(data, town)
				and max(rules.needed_level(data, village.save), rules.number(data, "store_level")) == level],
		})
	return result

# ----------------------------------------------------------------------------------------------------------------------

def run(village, command, known_kinds=()):
	"""Answers with everything of a CommandResult but `ok` and `time`. Raises Refused if the command is not possible."""
	if _COMMANDS[command["type"]][0] is None:
		raise Refused("notAllowed")	# only for islands and visits
	if village.sandbox:
		sandbox.check(command)
	changes = _COMMANDS[command["type"]][0](village, command) + regenerate(village)
	village.make_way()
	if village.sandbox:
		finished, counts, levels = [], None, []
		sandbox.fill(village.save)
	else:
		finished, counts = goals.update(village)
		levels = _level_up(village)
	if levels:
		arrivals.give_mixer(village)
	status = describe.status(village, counts)
	numbers = describe.named_kinds(status, [change["item"] for change in changes if change["type"] != "removed"])
	numbers.update(kind for level in levels for kind in level["unlocked"])
	numbers |= describe.rewarded_kinds(village.got)
	return {"status": status, "changes": changes, "levels": levels, "goals": finished, "got": village.got, "drops": village.drops, "kinds": describe.kinds(numbers, village.race, known_kinds)}

def run_visit(village, visit, command):
	"""(the visit after it, the same as `run`). `status` is the one of the neighbor."""
	if command["type"] != "assist":
		raise Refused("notAllowed")
	visit = visits.assist(village, visit, {name: command["item"][name] for name in ("kind", "x", "y")})
	finished, _ = goals.update(village)
	levels = _level_up(village)
	return visit, {"status": visit["status"], "changes": [], "levels": levels, "goals": finished, "got": village.got, "drops": [],
		"kinds": describe.kinds({kind for level in levels for kind in level["unlocked"]}, village.race)}

def run_island(village, island, command):
	"""The same on an island. The village only changes at the end of the battle."""
	was_over = island.result is not None
	is_magic = command["type"] in magic.COMMANDS and not was_over
	changes = magic.COMMANDS[command["type"]](village, command) if is_magic else islands.run(village, island, command)
	if is_magic:
		island.status = islands.status(village)
	finished, levels, status = [], [], island.status
	if island.result is not None and not was_over and not village.sandbox:
		finished, _ = goals.update(village)
		levels = _level_up(village)
		status = island.status = islands.status(village)
	return {"status": {**status, "island": island.describe()}, "changes": changes, "levels": levels, "goals": finished, "got": [], "drops": village.drops,
		"kinds": describe.kinds({kind for level in levels for kind in level["unlocked"]} | (magic.kinds(status) if is_magic else set()), village.race)}
