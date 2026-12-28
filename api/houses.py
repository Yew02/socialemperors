"""
Buildings with a window of their own: graveyards, altar of the heroes, time and weather machine, those where friends help,
dragon riders, the temple of the Supreme Dragon. And the darts. What they show; the commands are in house_orders.py.

Friends are villagers here, for the price that the original has for those. Where it has none (`worker_cost` 0) they are free.
"""
import time
from collections import Counter

from constants import Constant
from engine import RESURRECT_MULTIPLIER, get_rider, get_sb_temple
from get_game_config import get_game_config, get_item_from_id, get_si_info

from api import rules

_ID = "ID_BUILDING_"
KINDS = {name: tuple(getattr(Constant, _ID + kind) for kind in kinds.split()) for name, kinds in {
	"graveyard": "GRAVEYARD", "altar": "HEROES_ALTAR", "fallen": "HEROES_GRAVEYARD", "time": "TIME_MACHINE", "themes": "WEATHER_MACHINE",
	"recruits": "ALLIES_RECRUITMENT", "wonder": "WONDER_SOCIAL", "knights": "SUMMIT TROLL_SUMMIT", "allies": "MARKET_ALLIES TROLL_MARKET_ALLIES",
	"table": "ROUND_TABLE", "riders": "DRAGON_RIDER_TRAINING", "taming": "DRAGON_TAMING", "temple": "BAHAMUT_SUPREME_INVOCATION_TEMPLE", "sacrifice": "SACRIFICE",
}.items()}
WINDOWS = {kind: name for name, kinds in KINDS.items() for kind in kinds}

# PopupHeroes.refreshItems, and what it says about them
HEROES = {getattr(Constant, "ID_UNIT_" + name): 459 + place for place, name in
	enumerate(("RANGER", "XENA", "ARTHUR", "MERLIN", "VALKIRIA", "WALLACE", "THOR", "HIGHELF"))}
# PopupWeather.themeIds: name, terrain
THEMES = {0: (535, "grass"), 1: (536, "desert"), 2: (537, "ice"), 4: (538, "mineral"), 5: (539, "jungle"), 6: (1115, "clouds")}
KNIGHT, KNIGHTS = Constant.ID_UNIT_ALLIANCE_KNIGHT, 9
GOODS = ("g", "w", "s", "f")	# of the market of the allies
FRIENDS = 4		# for every step of the great church, and the most for a prize
# PopupSocialFeeds.onOpenBuilding: how many are needed. The last one is one of the four.
TABLE = ((4, "gold", 1000), (6, "xp", 100), (8, None, 1))
TABLE_HEROES = tuple(HEROES)[:4]
RIDERS = tuple(getattr(Constant, f"ID_UNIT_DRAGON_RIDER_{number}") for number in (1, 2, 3))
RIDER_WAIT, GAINS = 15 * 3600, ((15, 100), (20, 150), (25, 200))	# PopupDragonRiders.arAttackGain, arLifeGain
# PopupBahamutSupremeInvocationTemple._configTemple: a resource, a dragon, and the heart
SUPREME, HEART, HEART_PIECES = Constant.ID_UNIT_BAHAMUT_SUPREME, Constant.ID_BUILDING_BAHAMUT_HEART, 23
OFFERINGS = (*((resource, 100000) for resource in "gswf"), ("m", 50), ("c", 50),
	*((None, getattr(Constant, "ID_UNIT_" + name)) for name in ("DRAGON_RED_BIG_PLAYER", "LIGHTNING_DRAGON", "SAYAN_DRAGON", "RED_BAHAMUT_DRAGON", "GOLDEN_BAHAMUT_DRAGON")),
	(None, HEART))
TEMPLE_WAIT, TEMPLE_SKIP = 48 * 3600, 5
BALLOONS = (0, 1, *(2, 3) * 4, *(4,) * 7, *(5,) * 8)	# PopupDarts.initBalloonItems: index of the prize
_FIELDS = {"potion", "resurrectableUnits", "deadHeroes", "countTimePacket", "unlockedSkins", "recruitmentPrices", "riderNumber", "templeStep", "dartsBalloonsShot"}

def config(name):
	return get_game_config()["globals"][name]

def find(village, name):
	"""(item, data) of the first building, or None"""
	for item, data in village.own_buildings(KINDS[name]):
		if not (rules.helpers(data) and village.is_unfinished(item)):
			return item, data
	return None

def dragons():
	"""{kind of a dragon: (number of its rider, kind of both)}"""
	return {int(kind): (int(one["rider"]), int(one["tamedId"])) for kind, one in config("DRAGONS").items()}

def accepted():
	return [*RIDERS, *dragons()]

# friends --------------------------------------------------------------------------------------------------------------

def friends(item):
	return len(item[7].get("si") or ())

def friends_needed(kind):
	return len(get_si_info(kind)["workers"].split(","))

def _hired(item, needed, done=0):
	info = get_si_info(int(item[0]))
	return {"hired": max(0, min(friends(item) - done, needed)), "needed": needed, "price": rules.price("cash", int(info["worker_cost"]))}

def ready(village, item, data):
	"""When the friends have finished, None: now"""
	end = int(item[4]) + rules.number(data, "activation")
	return end if end > village.now else None

def allies_amounts(resource):
	return int(config("ALLIES_MARKET_INITIAL_COLLECT")[resource]), int(config("ALLIES_MARKET_INCREMENTAL_COLLECT")[resource])

def wonder_steps(village):
	return int(village.town.get("increasedPopulation", 0))

def recruit_problem(village, prize):
	"""PopupRecruitment: a higher level is needed, or all prizes before it"""
	taken, prizes = village.save["privateState"]["recruitmentPrices"], get_game_config()["recruitment_prices"]
	if int(village.town["level"]) >= int(prize["unlock_level"]) or all(one["id"] in taken for one in prizes if one["id"] < prize["id"]):
		return None
	return "level"

def _recruits(village, item, data):
	taken = village.save["privateState"]["recruitmentPrices"]
	return {**_hired(item, FRIENDS), "prizes": [{
		"id": prize["id"],
		"text": rules.literal(rules_text(prize["description"])),
		"picture": f"recruit-{prize['img']}",
		"kinds": [int(kind) for kind in prize["units"].split(",")],
		"needed": int(prize["num_recruitments"]),
		"level": int(prize["unlock_level"]),
		"open": recruit_problem(village, prize) is None,
	} for prize in get_game_config()["recruitment_prices"] if prize["id"] not in taken]}

def rules_text(name):
	"""POPUP_RECRUIT_DESC_1 is the first of 12 texts."""
	return 1939 + int(name.rsplit("_", 1)[1])

def _wonder(village, item, data):
	steps, most, each = wonder_steps(village), int(config("POPULATION_INCREASE_QTY")), int(config("POPULATION_INCREASE"))
	return {**_hired(item, FRIENDS if steps < most else 0, steps * FRIENDS), "steps": steps, "most": most, "each": each}

def _knights(village, item, data):
	return {**_hired(item, friends_needed(int(item[0]))), "kind": KNIGHT}

def _allies(village, item, data):
	resource = village.town.get("resourceAlliesMarket", "n")
	chosen = resource in GOODS
	first, more = allies_amounts(resource) if chosen else (0, 0)
	return {**_hired(item, friends_needed(int(item[0]))), "resource": rules.RESOURCES[resource] if chosen else None,
		"amount": first + more * friends(item), "each": more, "ready": ready(village, item, data) if chosen else None}

def _table(village, item, data):
	return {**_hired(item, friends_needed(int(item[0]))), "ready": ready(village, item, data),
		"rewards": [{"needed": needed, "reward": rules.price(resource, amount) if resource else None} for needed, resource, amount in TABLE],
		"heroes": list(TABLE_HEROES)}

# the dead, time and weather -------------------------------------------------------------------------------------------

def _graveyard(village, item, data):
	state, counts = village.save["privateState"], {}
	for kind in map(int, state["resurrectableUnits"]):
		counts[kind] = counts.get(kind, 0) + 1
	return {
		"potions": int(state["potion"]),
		"more": {"amount": int(config("GRAVEYARD_POTIONS")["amount"]), "price": rules.price("cash", int(config("GRAVEYARD_POTIONS")["price"]["c"]))},
		"units": [{"kind": kind, "count": count, "potions": rules.number(get_item_from_id(kind), "potion")} for kind, count in counts.items() if get_item_from_id(kind)],
	}

def hero_price(kind, dead=False):
	cash = rules.number(get_item_from_id(kind), "cost_unit_cash")
	return ("g", cash * RESURRECT_MULTIPLIER) if dead else ("c", cash)

def _altar(village, item, data):
	return [{"kind": kind, "text": rules.literal(text), "level": rules.number(get_item_from_id(kind), "min_level"), "price": rules.price("cash", hero_price(kind)[1])}
		for kind, text in HEROES.items()]

def _fallen(village, item, data):
	dead = village.save["privateState"]["deadHeroes"]
	return [{"kind": kind, "count": int(dead.get(str(kind), 0)), "price": rules.price("gold", hero_price(kind, True)[1])} for kind in HEROES]

def _time(village, item, data):
	owned = village.save["privateState"]["countTimePacket"]
	return [{"seconds": int(packet["hours"] * 3600), "price": rules.price("cash", int(packet["price"])), "owned": int(count)}
		for packet, count in zip(config("TIME_MACHINE"), owned)]

def theme(village):
	"""Number of the theme of this village"""
	try:
		number = int(village.town.get("skin") or 0)
	except (ValueError, TypeError):
		return 0
	return number if number in THEMES else 0

def terrain(village):
	return THEMES[theme(village)][1]

def has_theme(village, number):
	# the Flash client asks for the word
	return number == 0 or str(village.save["privateState"]["unlockedSkins"].get(str(number))).lower() == "true"

def _themes(village, item, data):
	return {"current": theme(village), "list": [{"id": number, "name": rules.literal(name), "terrain": ground,
		"price": None if has_theme(village, number) else rules.price("cash", int(config("COST_UNLOCK_SKIN")))} for number, (name, ground) in THEMES.items()]}

# dragons --------------------------------------------------------------------------------------------------------------

class Riding:
	"""The rider in training. None of its methods checks anything."""
	def __init__(self, village):
		self.state, self.keys = village.save["privateState"], get_rider()
		self.number = self._get("flag") if 0 < self._get("flag") <= len(RIDERS) else 0
		self.info = config("DRAGON_RIDERS")[str(self.number)] if self.number else None
		self.step = self._get("step") if self.number else 0
		since = self._get("ts") if self.number else 0
		self.ready = since + RIDER_WAIT if since and since + RIDER_WAIT > village.now else None

	def _get(self, key):
		return int(self.state.get(self.keys[key]) or 0)

	def set(self, **values):
		for key, value in values.items():
			self.state[self.keys[key]] = value

def _riders(village, item, data):
	riding, fits = Riding(village), {}
	for kind, (number, _) in dragons().items():
		fits.setdefault(number, []).append(kind)
	return {
		"list": [{"kind": kind, "level": int(config("DRAGON_RIDERS")[str(number)]["unlockLevel"]), "attack": attack, "life": life, "dragons": fits.get(number, [])}
			for number, (kind, (attack, life)) in enumerate(zip(RIDERS, GAINS), 1)],
		"training": {"kind": RIDERS[riding.number - 1], "step": riding.step, "steps": int(riding.info["steps"]), "ready": riding.ready,
			"skip": rules.price("cash", int(riding.info["stepCost"]))} if riding.number else None,
	}

def tamed(kinds):
	"""(rider, dragon, what they become), each can be None. PopupDragonTaming.dragonTamingFits"""
	known = dragons()
	rider, dragon = next((kind for kind in kinds if kind in RIDERS), None), next((kind for kind in kinds if kind in known), None)
	fits = rider and dragon and RIDERS.index(rider) + 1 == known[dragon][0]
	return rider, dragon, known[dragon][1] if fits else None

def _taming(village, item, data):
	return dict(zip(("rider", "dragon", "result"), tamed(village.inside(item))))

def temple_state(village):
	"""(steps that are done, when the next one can be done or None)"""
	state, keys = village.save["privateState"], get_sb_temple()
	since = int(state.get(keys["ts"]) or 0)
	return {int(step) for step in state[keys["step"]] or ()}, since + TEMPLE_WAIT if since and since + TEMPLE_WAIT > village.now else None

def has_heart(village):
	return HEART_PIECES in village.save["privateState"]["collectionsCompleted"] and int(village.town["store"].get(str(HEART), 0)) > 0

def _is_victim(village, item, data):
	return (rules.is_unit(data) and village.is_own(item, data) and rules.subcat(data) != Constant.SUBCATFUNC_UNIT_SIEGE
		and rules.refund(data)[1] > 0)

def victims(village):
	"""{kind: number of units} for the sacrifice altar. In the Flash client those that did not cost gold (or food) die for nothing,
	here they can not be chosen."""
	return Counter(int(item[0]) for item, data in village.items() if _is_victim(village, item, data))

def _sacrifice(village, item, data):
	counts = victims(village)
	return [{"kind": kind, "count": counts[kind], "reward": rules.price(*rules.refund(get_item_from_id(kind)))} for kind in sorted(counts)]

def temple_unit(village, kind):
	return next((item for item, data in village.items() if int(item[0]) == kind and village.is_own(item, data)), None)

def _temple(village, item, data):
	done, waits = temple_state(village)
	names = {**rules.RESOURCES, "m": "mana"}
	return {
		"kind": SUPREME,
		"steps": [{"offer": rules.price(names[resource], what) if resource else {"kind": what}, "done": step in done,
			"here": resource is not None or (has_heart(village) if what == HEART else temple_unit(village, what) is not None)}
			for step, (resource, what) in enumerate(OFFERINGS)],
		"ready": waits,
		"skip": rules.price("cash", TEMPLE_SKIP),
	}

# darts ----------------------------------------------------------------------------------------------------------------

def _start(game):
	"""Local time, like in darts.py and Utils.getTimeStampFromString"""
	return int(time.mktime(time.strptime(game["start_date"], "%Y-%m-%d %H:%M:%S")))

def game(now):
	"""(the darts game of this week or None, start of the next one or None)"""
	current = following = None
	for one in get_game_config()["darts_items"]:
		if _start(one) > now:
			following = _start(one)
			break
		current = one
	return current if current and current["items"] else None, following

def balloons(seed):
	"""What is in each: GameStatic.shuffleArrayWithSeed with RandomGenerator, so that the Flash client finds the same."""
	left, result = list(BALLOONS), []
	while left:
		seed = seed * 16807 % 2147483647
		result.append(left.pop(int(seed / 2147483647 * len(left))))
	return result

class Darts:
	def __init__(self, village):
		state = village.save["privateState"]
		self.game, self.until = game(village.now)
		start, day = _start(self.game) if self.game else 0, 24 * 3600
		self.is_new = int(state["timeStampDartsReset"]) < start	# a new week, PopupDarts.checkForDartsReset
		self.shot = [] if self.is_new else [int(balloon) for balloon in state["dartsBalloonsShot"]]
		self.is_free = self.is_new or bool(state["dartsHasFree"]) or int(state["timeStampDartsNewFree"]) // day != village.now // day
		self.seed = int(state["dartsRandomSeed"])
		self.has_extra = not self.is_new and bool(state["dartsGotExtra"])

def describe_darts(village):
	if not {"dartsBalloonsShot", "timeStampDartsNewFree", "dartsRandomSeed"} <= village.save["privateState"].keys():
		return None	# an old save that is only shown, see version.py
	darts = Darts(village)
	if darts.game is None:
		return None
	inside = balloons(darts.seed) if darts.shot else []
	return {
		"prizes": [int(kind) for kind in darts.game["items"]],
		"extra": int(darts.game["extra_item"]),
		"hasExtra": darts.has_extra,
		"count": len(BALLOONS),
		"shot": [{"balloon": balloon, "prize": inside[balloon]} for balloon in darts.shot if balloon < len(inside)],
		"price": None if darts.is_free else rules.price("cash", int(config("DART_COST_CASH"))),
		"until": darts.until,
	}

# ----------------------------------------------------------------------------------------------------------------------

_DESCRIBE = {"graveyard": _graveyard, "altar": _altar, "fallen": _fallen, "time": _time, "themes": _themes, "recruits": _recruits, "wonder": _wonder,
	"knights": _knights, "allies": _allies, "table": _table, "riders": _riders, "taming": _taming, "temple": _temple, "sacrifice": _sacrifice}

def describe_houses(village):
	"""Only those that the player has"""
	if not _FIELDS <= village.save["privateState"].keys():
		return {}	# an old save that is only shown, see version.py
	found = {name: find(village, name) for name in _DESCRIBE}
	return {name: _DESCRIBE[name](village, *building) for name, building in found.items() if building}

def kinds(status):
	"""Every kind that is named in these"""
	houses, darts = status["houses"], status["darts"]
	numbers = {one["kind"] for one in houses.get("altar", []) + houses.get("sacrifice", []) + houses.get("fallen", []) + houses.get("graveyard", {}).get("units", [])}
	numbers |= {kind for prize in houses.get("recruits", {}).get("prizes", []) for kind in prize["kinds"]}
	numbers |= {kind for rider in houses.get("riders", {}).get("list", []) for kind in (rider["kind"], *rider["dragons"])}
	numbers |= {kind for kind in houses.get("taming", {}).values() if kind}
	numbers |= {step["offer"]["kind"] for step in houses.get("temple", {}).get("steps", []) if "kind" in step["offer"]}
	numbers |= {houses[name]["kind"] for name in ("knights", "temple") if name in houses} | set(houses.get("table", {}).get("heroes", []))
	return numbers | ({*darts["prizes"], darts["extra"]} if darts else set())
