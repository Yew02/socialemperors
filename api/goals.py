"""
Goals: GoalsManager and the classes of AbstractGoal in the Flash client.

Finished ones are in the save (completedMissions, rewardedMissions), but Flash counts the steps to them only in memory. Here
they are in save["webGoals"] {number of the goal: steps}, a place that the Flash client never gets and the server keeps.

Every town has its own goals. Flash only knows one list for the player: that is the one of the first town. The others are in
save["webTownGoals"] {number of the town: {"finished": [numbers], "steps": {number of the goal: steps}}}.
"""
import json
from collections import Counter

from engine import add_map_currency
from get_game_config import get_game_config, get_item_from_id

from api import rules
from api.island_data import PLAYABLE
from api.neighbors import KING
from api.rules import price

MAX_ACTIVE = 15		# GoalsManager.MAX_ACTIVE_GOALS
MAX_IMPOSSIBLE = 3
WATCH = {"zoom": "zoom", "double_click": "doubleClick", "use_selection_tool": "box",
	"repair_building": "repair", "heal_units_with_healing_spring": "heal", "kill_tower_with_scorpion": "scorpion", "popup_opened_quests": "islands"}

def _numbers(value):
	return {int(number) for number in (value if type(value) is list else [value])}

class _Goal:
	def __init__(self, data):
		self.data, self.id, self.type = data, int(data["id"]), data["types"]
		self.params = json.loads(data["params"] or "{}")
		self.kinds = _numbers(self.params.get("ids") or self.params.get("id") or [])	# or functions (subcat) of kinds
		self.unit = int(self.params.get("unit_subcat") or 0)
		amount = int(self.params.get("ammount") or 1)
		if self.type == "complete_quest":
			amount = 1	# the data has the stars there
		self.needed, self.sells = max(1, abs(amount)), amount < 0

_all = []

def _goals():
	if not _all:
		_all.extend(sorted((_Goal(data) for data in get_game_config()["goals"] if int(data["orders"]) > 0 and int(data["id"]) > 0),
			key=lambda goal: (int(goal.data["orders"]), goal.id)))
	return _all

# those that look at the village: Flash counts what is there already when it loads the map -------------------------------

class _Counts:
	"""Everything in one go, there can be a thousand buildings."""
	def __init__(self, village):
		self.village, self.kinds, self.subcats, self.inside = village, Counter(), Counter(), Counter()
		subcats = {}	# of kinds that count, None: does not
		for item in village.town["items"]:
			kind = item[0]
			if kind not in subcats:
				data = get_item_from_id(kind)
				is_building = data and not rules.is_unit(data) and not rules.is_special(data) and rules.is_own_kind(data, village.race)
				subcats[kind] = rules.subcat(data) if is_building else None
			subcat = subcats[kind]
			if subcat is None or rules.is_border(item[1], item[2]):
				continue
			self.kinds[kind] += 1
			self.subcats[subcat] += 1
			for unit in village.inside(item) if item[6] else ():
				function = rules.subcat(get_item_from_id(unit))
				self.inside["kind", kind, function] += 1
				self.inside["subcat", subcat, function] += 1

_STATES = {
	"built_id": lambda goal, counts: sum(counts.kinds[kind] for kind in goal.kinds),
	"built_subcatfunc": lambda goal, counts: sum(counts.subcats[subcat] for subcat in goal.kinds),
	"contained_id": lambda goal, counts: sum(counts.inside["kind", kind, goal.unit] for kind in goal.kinds),
	"contained_subcatfunc": lambda goal, counts: counts.inside["subcat", int(goal.params["building_subcat"]), goal.unit],
	"population": lambda goal, counts: counts.village.population()[0],
	"own_big_tiles": lambda goal, counts: len(counts.village.town["expansions"]),
	"buy_unit_pack": lambda goal, counts: sum(int(counts.village.save["privateState"].get("unitPacks", {}).get(str(pack), 0)) for pack in goal.kinds),
}

# those that count what the player does: event of Village.note -> what it is worth ---------------------------------------

def _of_kind(goal, amount, data, *_):
	return amount if int(data["id"]) in goal.kinds else 0

def _of_subcat(goal, amount, data, *_):
	return amount if rules.subcat(data) in goal.kinds else 0

def _always(goal, amount, *_):
	return amount

_EVENTS = {	# type of the goal -> (event, steps)
	"trained_id": ("trained", lambda goal, amount, unit, building: _of_kind(goal, amount, unit) if building == int(goal.params["building_id"]) else 0),
	"subcatfunc_count": ("trained", _of_subcat),
	"train_ids_in_id": ("trained", lambda goal, amount, unit, building: amount if building == int(goal.params["id"]) else 0),	# Flash ignores "ids"
	"collected_id": ("collected", _of_kind),
	"collected_subcatfunc": ("collected", _of_subcat),
	"captured_subcatfunc": ("captured", _of_subcat),
	"select_time_id": ("hours", _of_kind),
	"select_time_subcatfunc": ("hours", _of_subcat),
	"pop_unit_subcatfunc": ("left", _of_subcat),
	"move_subcatfunc_building": ("moved", _of_subcat),
	"complete_social_id": ("opened", _of_kind),
	"complete_social_subcat": ("opened", _of_subcat),
	"store_subcatfuncs": ("stored", _of_subcat),
	"soulmixer_mix_unit": ("mixed", _always),
	"sacrifice_unit": ("sacrificed", _always),
	"dragons_nest_feed": ("fed", _always),
	"player_stats_modified": ("spent", _always),
	"killed_enemy": ("killed", lambda goal, amount, data: amount if -1 in goal.kinds or int(data["id"]) in goal.kinds else 0),	# only units
	"market_trade": ("traded", lambda goal, amount, resource: abs(amount) if resource == goal.params["cost_type"] and (amount < 0) == goal.sells else 0),
	"help_friend_id": ("visited", lambda goal, amount, neighbor: amount if str(neighbor) in map(str, goal.kinds) else 0),	# other saves have an id of letters
	"assist_neighbour_buildings": ("helped", _always),
	"attack_player": ("raided", _always),
	"assaults_won": ("raidWon", _always),
	"complete_quest": ("island", lambda goal, amount, island, difficulty: amount if island in goal.kinds and difficulty >= int(goal.params["difficulty"]) else 0),
	**{kind: (watch, _always) for kind, watch in WATCH.items()},
}

# ------------------------------------------------------------------------------------------------------------------------

def _is_possible(goal, race):
	"""Whether the web client has everything it needs. Buildings can still need a higher level."""
	def own(numbers):
		found = [get_item_from_id(number) for number in numbers]
		return [data for data in found if data is not None and rules.is_own_kind(data, race)]

	if goal.type not in _STATES and goal.type not in _EVENTS:
		return False
	if goal.type == "complete_quest":
		return all(str(island) in PLAYABLE for island in goal.kinds)
	if goal.type == "built_id":
		return bool(own(goal.kinds))
	if goal.type == "contained_id":
		return any(rules.accepts(data, race) for data in own(goal.kinds))
	if goal.type in ("collected_id", "select_time_id"):
		return any(rules.production(data, race) for data in map(get_item_from_id, goal.kinds) if data)
	if goal.type == "complete_social_id":
		return any(rules.helpers(data) for data in own(goal.kinds))
	if goal.type in ("trained_id", "train_ids_in_id"):
		building = int(goal.params["building_id" if goal.type == "trained_id" else "id"])
		trained = [rules.trained_unit(data, race) for data in own([building])]
		return building == rules.STABLE or any(unit and (goal.type != "trained_id" or int(unit["id"]) in goal.kinds) for unit in trained)
	return True

def _done(village, goal, counts):
	if goal.type in _STATES:
		return _STATES[goal.type](goal, counts)
	return int(_steps(village).get(str(goal.id), 0))

def _own(village):
	"""Of a town after the first one"""
	return village.save.get("webTownGoals", {}).get(str(village.number), {})

def _steps(village):
	return _own(village).get("steps", {}) if village.number else village.save.get("webGoals", {})

def _finished(village):
	if village.number:
		return set(_own(village).get("finished", ()))
	private = village.save["privateState"]	# serve.py reads saves that were not converted yet, they can be without the lists
	return {*(private.get("completedMissions") or ()), *(private.get("rewardedMissions") or ())}

def _keep_steps(village, steps):
	if village.number:
		village.save.setdefault("webTownGoals", {}).setdefault(str(village.number), {})["steps"] = steps
	else:
		village.save["webGoals"] = steps

def _finish(village, goal):
	if village.number:
		village.save.setdefault("webTownGoals", {}).setdefault(str(village.number), {}).setdefault("finished", []).append(goal.id)
		return
	private = village.save["privateState"]
	if goal.id not in private["completedMissions"]:
		private["completedMissions"].append(goal.id)
	private["rewardedMissions"].append(goal.id)

def _open(village):
	"""([possible ones], [others]) without the finished ones. Those that can not be done here must not be in the way."""
	possible, others = [], []
	finished = _finished(village)
	for goal in _goals():
		if goal.id not in finished:
			goals, most = (possible, MAX_ACTIVE) if _is_possible(goal, village.race) else (others, MAX_IMPOSSIBLE)
			if len(goals) < most:
				goals.append(goal)
			elif len(possible) == MAX_ACTIVE and len(others) == MAX_IMPOSSIBLE:
				break
	return possible, others

def _describe(village, goal, counts, is_possible=True):
	data = goal.data
	image, person = (None if data[key] in (None, "", "none") else str(data[key]) for key in ("image", "characters"))
	return {
		"id": goal.id,
		"title": str(data["title"]).replace("#0#", KING),
		"text": str(data["description"]).replace("#0#", KING),
		"image": image,
		"person": person,
		"reward": price("gold", int(data["reward"])) if int(data["reward"]) > 0 else None,
		"done": min(_done(village, goal, counts), goal.needed) if is_possible else 0,
		"needed": goal.needed,
		"skip": None,	# GoalsManager.CAN_PAY_FOR_GOALS is false
		"watch": WATCH.get(goal.type),
		"possible": is_possible,
	}

def active(village, counts=None):
	"""`counts`: from `update`, if nothing was changed since then"""
	possible, others = _open(village)
	counts = counts or _Counts(village)
	return [_describe(village, goal, counts) for goal in possible] + [_describe(village, goal, counts, False) for goal in others]

def is_watched(village, watch):
	return any(WATCH.get(goal.type) == watch for goal in _open(village)[0])

def count(village):
	"""Only counts what the player did, also for goals that come later."""
	finished, steps = _finished(village), _steps(village)
	for goal in _goals() if village.events else ():
		name, worth = _EVENTS.get(goal.type, (None, None))
		if name is None or goal.id in finished:
			continue
		gained = sum(worth(goal, *event[1:]) for event in village.events if event[0] == name)
		if gained:
			steps[str(goal.id)] = min(goal.needed, int(steps.get(str(goal.id), 0)) + gained)
			_keep_steps(village, steps)
	return steps

def update(village):
	"""Counts what the command did. Returns the goals that are finished now, and the counts."""
	private, steps = village.save["privateState"], count(village)

	counts = _Counts(village)
	result = [goal for goal in _open(village)[0] if _done(village, goal, counts) >= goal.needed]
	# the Flash client finishes a goal and gives the reward with two commands: the second one can be missing
	if not village.number:
		result += [goal for goal in _goals() if goal.id in private["completedMissions"] and goal.id not in private["rewardedMissions"]]
	described = [_describe(village, goal, counts) for goal in result]
	for goal in result:
		add_map_currency(village.town, "coins", int(goal.data["reward"]))
		_finish(village, goal)
		steps.pop(str(goal.id), None)
	return described, counts
