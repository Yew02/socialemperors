"""Commands for the buildings of houses.py. `do` says what, `id` is a kind or a number of something that is shown there."""
import random

from engine import finish_si, graveyard_remove, graveyard_remove_hero, player_fast_forward, remove_store_item
from get_game_config import get_game_config, get_item_from_id, get_si_info
from op import cmd_name_map

from api import houses, rules
from api.houses import Darts, Riding
from api.orders import Refused, changed, check_price, check_unit, give, let_out, pay, remove, reward

MAX_NAME = 30

def _building(village, name):
	building = houses.find(village, name)
	if building is None:
		raise Refused("notAllowed")
	return building

def _buy(village, resource, amount):
	check_price(village, {resource: amount})
	pay(village, {resource: amount})

def _beside(village, item, kind, checked=True):
	"""A new unit next to the building"""
	if checked:
		check_unit(village, get_item_from_id(kind))
	return let_out(village, int(item[1]), int(item[2]), [kind])

# the sacrifice altar --------------------------------------------------------------------------------------------------

def _sacrifice(village, number):
	"""IsoElement.collect: a part of the price comes back. There the unit walks in, waits a second and is gone."""
	_building(village, "sacrifice")
	if not houses.victims(village)[number]:
		raise Refused("notFound")
	unit, data = houses.temple_unit(village, number), get_item_from_id(number)
	changes = [remove(village, unit)]
	give(village, data["cost_type"], rules.refund(data)[1])
	village.note("sacrificed", 1)
	return changes

# the dead, time and weather -------------------------------------------------------------------------------------------

def _revive(village, number):
	item, _ = _building(village, "graveyard")
	state = village.save["privateState"]
	dead = next((kind for kind in state["resurrectableUnits"] if int(kind) == number), None)
	if dead is None:
		raise Refused("notFound")
	potions = rules.number(get_item_from_id(number), "potion")
	if int(state["potion"]) < potions:
		raise Refused("notEnough", "potions")
	changes = _beside(village, item, number)
	state["potion"] = int(state["potion"]) - potions
	graveyard_remove(village.save, dead)
	return changes

def _buy_potions(village, number):
	_building(village, "graveyard")
	more = houses.config("GRAVEYARD_POTIONS")
	_buy(village, "c", int(more["price"]["c"]))
	village.save["privateState"]["potion"] += int(more["amount"])
	return []

def _hero(village, name, number, dead):
	item, _ = _building(village, name)
	if number not in houses.HEROES:
		raise Refused("notFound")
	data = get_item_from_id(number)
	if not dead and int(village.town["level"]) < rules.number(data, "min_level"):
		raise Refused("level")
	if dead and int(village.save["privateState"]["deadHeroes"].get(str(number), 0)) <= 0:
		raise Refused("notFound")
	resource, amount = houses.hero_price(number, dead)
	check_price(village, {resource: amount})
	changes = _beside(village, item, number)
	pay(village, {resource: amount})
	if dead:
		graveyard_remove_hero(village.save, number)
	else:
		village.town["xp"] += rules.number(data, "xp")
	return changes

def _summon(village, number):
	return _hero(village, "altar", number, False)

def _revive_hero(village, number):
	return _hero(village, "fallen", number, True)

def _packet(village, number):
	_building(village, "time")
	packets = houses.config("TIME_MACHINE")
	if not 0 <= number < len(packets):
		raise Refused("notFound")
	return packets[number], village.save["privateState"]["countTimePacket"]

def _buy_time(village, number):
	packet, owned = _packet(village, number)
	_buy(village, "c", int(packet["price"]))
	owned[number] += 1
	return []

def _use_time(village, number):
	"""Everything has begun earlier then."""
	packet, owned = _packet(village, number)
	if owned[number] <= 0:
		raise Refused("notFound")
	owned[number] -= 1
	seconds = int(packet["hours"] * 3600)
	player_fast_forward(village.save, seconds, True)
	for harvest in village.harvests.values():
		harvest["started"] -= seconds
	return [changed(village, item, data) for item, data in village.items()
		if not rules.is_unit(data) and (village.is_own(item, data) or rules.is_harvest(data) and village.working(item, data))]

def _theme(village, number):
	_building(village, "themes")
	if number not in houses.THEMES:
		raise Refused("notFound")
	if not houses.has_theme(village, number):
		_buy(village, "c", int(houses.config("COST_UNLOCK_SKIN")))
		village.save["privateState"]["unlockedSkins"][str(number)] = True
	village.town["skin"] = str(number)
	return []

# friends --------------------------------------------------------------------------------------------------------------

def _friends(village, number):
	"""The building where they come or go, `number` is its kind."""
	name = houses.WINDOWS.get(number)
	if name not in ("recruits", "wonder", "knights", "allies", "table"):
		raise Refused("notFound")
	return name, *_building(village, name)

def _hire(village, number):
	name, item, data = _friends(village, number)
	if name == "allies" and village.town.get("resourceAlliesMarket", "n") not in houses.GOODS:
		raise Refused("notAllowed")
	here, already = item[7].setdefault("si", []), 0
	most = houses.FRIENDS if name == "recruits" else houses.friends_needed(int(item[0]))
	if name == "wonder":
		already = houses.wonder_steps(village) * houses.FRIENDS
		most = min(most, already + houses.FRIENDS)
	if max(len(here), already) >= most:
		raise Refused("full")
	price = int(get_si_info(int(item[0]))["worker_cost"])
	_buy(village, "c", price)
	here += ["0"] * (max(len(here), already) + 1 - len(here))	# a new church still has the steps of the old one
	return [changed(village, item, data)]

def _open(village, number):
	name, item, data = _friends(village, number)
	count, changes = houses.friends(item), []
	if name == "recruits":
		raise Refused("notAllowed")
	if name in ("allies", "table") and houses.ready(village, item, data):
		raise Refused("notReady")
	if name == "wonder":
		steps = houses.wonder_steps(village)
		if steps >= int(houses.config("POPULATION_INCREASE_QTY")) or count < (steps + 1) * houses.FRIENDS:
			raise Refused("notReady")
		village.town["increasedPopulation"] = steps + 1
		return []
	if name == "knights":
		if count < houses.friends_needed(int(item[0])):
			raise Refused("notReady")
		used, limit = village.population()
		if used + houses.KNIGHTS * rules.number(get_item_from_id(houses.KNIGHT), "population") > limit:
			raise Refused("population")
		finish_si(village.save, village.town, item)
		changes = let_out(village, int(item[1]), int(item[2]), [houses.KNIGHT] * houses.KNIGHTS)
	elif name == "allies":
		resource = village.town.get("resourceAlliesMarket", "n")
		if resource not in houses.GOODS:
			raise Refused("notAllowed")
		first, more = houses.allies_amounts(resource)
		give(village, resource, first + more * count)
		item[7]["si"] = []
		item[4] = village.now
	else:
		won = [(resource, amount) for needed, resource, amount in houses.TABLE if count >= needed]
		if not won:
			raise Refused("notReady")
		finish_si(village.save, village.town, item)
		item[4] = village.now
		reward(village, [rules.price(resource, amount) if resource else {"kind": random.choice(houses.TABLE_HEROES), "count": amount} for resource, amount in won])
	village.note("opened", 1, data)
	return [*changes, changed(village, item, data)]

def _goods(village, number):
	"""PopupSelectResource: what the market of the allies brings, its time begins again."""
	item, data = _building(village, "allies")
	if not 0 <= number < len(houses.GOODS):
		raise Refused("notFound")
	village.town["resourceAlliesMarket"] = houses.GOODS[number]
	item[4], item[7]["si"] = village.now, []
	return [changed(village, item, data)]

def _recruit(village, number):
	item, data = _building(village, "recruits")
	taken = village.save["privateState"]["recruitmentPrices"]
	prize = next((one for one in get_game_config()["recruitment_prices"] if one["id"] == number and number not in taken), None)
	if prize is None:
		raise Refused("notFound")
	problem = houses.recruit_problem(village, prize)
	if problem:
		raise Refused(problem)
	needed = int(prize["num_recruitments"])
	if houses.friends(item) < needed:
		raise Refused("notReady")
	item[7]["si"] = item[7]["si"][:max(0, min(houses.FRIENDS, houses.friends(item)) - needed)]
	taken.append(number)
	kinds = [int(kind) for kind in prize["units"].split(",")]
	reward(village, [{"kind": kind, "count": kinds.count(kind)} for kind in dict.fromkeys(kinds)])
	return [changed(village, item, data)]

# dragons --------------------------------------------------------------------------------------------------------------

def _choose_rider(village, number):
	_building(village, "riders")
	info = houses.config("DRAGON_RIDERS").get(str(number))
	if info is None:
		raise Refused("notFound")
	if Riding(village).number:
		raise Refused("notAllowed")
	if int(village.town["level"]) < int(info["unlockLevel"]):
		raise Refused("level")
	Riding(village).set(flag=number, step=0, ts=0)
	return []

def _riding(village):
	item, _ = _building(village, "riders")
	riding = Riding(village)
	if not riding.number:
		raise Refused("notAllowed")
	return item, riding

def _train_rider(village, number):
	"""Without the game that has to be won in the Flash client, like with its button "Fast train"."""
	_, riding = _riding(village)
	if riding.ready or riding.step >= int(riding.info["steps"]):
		raise Refused("notReady" if riding.ready else "notAllowed")
	riding.set(step=riding.step + 1, ts=village.now)
	return []

def _skip_rider(village, number):
	_, riding = _riding(village)
	if not riding.ready:
		raise Refused("notAllowed")
	_buy(village, "c", int(riding.info["stepCost"]))
	riding.set(ts=0)
	return []

def _take_rider(village, number):
	item, riding = _riding(village)
	if riding.ready or riding.step < int(riding.info["steps"]):
		raise Refused("notReady")
	changes = _beside(village, item, houses.RIDERS[riding.number - 1], checked=False)
	riding.set(flag=0, step=0, ts=0)
	return changes

def _tame(village, number):
	item, data = _building(village, "taming")
	result = houses.tamed(village.inside(item))[2]
	if result is None:
		raise Refused("notAllowed")
	changes = _beside(village, item, result, checked=False)
	item[6][:] = []
	return [*changes, changed(village, item, data)]

def _temple(village):
	item, _ = _building(village, "temple")
	return item, *houses.temple_state(village)

def _offer(village, number):
	"""op.cmd_sb_next_step believes the Flash client what was offered."""
	item, done, waits = _temple(village)
	if waits:
		raise Refused("notReady")
	if not 0 <= number < len(houses.OFFERINGS) or number in done:
		raise Refused("notAllowed")
	resource, what = houses.OFFERINGS[number]
	state, changes = village.save["privateState"], []
	if resource == "m":
		if int(state["mana"]) < what:
			raise Refused("notEnough", "mana")
		state["mana"] -= what
	elif resource:
		_buy(village, resource, what)
	elif what == houses.HEART:
		if not houses.has_heart(village):	# it is taken at the end
			raise Refused("notFound")
	else:
		unit = houses.temple_unit(village, what)
		if unit is None:
			raise Refused("notFound")
		changes = [remove(village, unit)]
	state["templeStep"] = [*sorted(done), number]
	state["timeStampTemple"] = village.now
	return changes

def _skip_temple(village, number):
	_, _, waits = _temple(village)
	if not waits:
		raise Refused("notAllowed")
	_buy(village, "c", houses.TEMPLE_SKIP)
	village.save["privateState"]["timeStampTemple"] = 0
	return []

def _take_supreme(village, number):
	item, done, waits = _temple(village)
	if waits or len(done) < len(houses.OFFERINGS):
		raise Refused("notReady")
	changes = _beside(village, item, houses.SUPREME, checked=False)
	remove_store_item(village.town, houses.HEART)
	village.save["privateState"].update({"templeStep": [], "timeStampTemple": 0})
	return changes

# ----------------------------------------------------------------------------------------------------------------------

def _dart(village, number):
	"""PopupDarts: `number` is the balloon. The first one of every day is free."""
	darts, state = Darts(village), village.save["privateState"]
	if darts.game is None or not 0 <= number < len(houses.BALLOONS) or number in darts.shot:
		raise Refused("notAllowed")
	if not darts.is_free:
		_buy(village, "c", int(houses.config("DART_COST_CASH")))
	elif darts.is_new or not state["dartsHasFree"]:
		state["timeStampDartsNewFree"] = village.now
	if darts.is_new:
		darts.seed = random.randrange(1, 2 ** 31 - 1)
		state.update({"timeStampDartsReset": village.now, "dartsRandomSeed": darts.seed, "dartsGotExtra": 0})
	inside, shot = houses.balloons(darts.seed), [*darts.shot, number]
	state["dartsBalloonsShot"], state["dartsHasFree"] = shot, 0
	won = [int(darts.game["items"][inside[number]])]
	if not darts.has_extra and {inside[balloon] for balloon in shot} == set(houses.BALLOONS):
		state["dartsGotExtra"] = 1
		won.append(int(darts.game["extra_item"]))
	reward(village, [{"kind": kind, "count": 1} for kind in won])
	return []

ORDERS = {
	"revive": _revive, "buyPotions": _buy_potions, "summon": _summon, "reviveHero": _revive_hero, "buyTime": _buy_time, "useTime": _use_time, "theme": _theme,
	"hire": _hire, "open": _open, "goods": _goods, "recruit": _recruit,
	"chooseRider": _choose_rider, "trainRider": _train_rider, "skipRider": _skip_rider, "takeRider": _take_rider, "tame": _tame,
	"sacrifice": _sacrifice, "offer": _offer, "skipTemple": _skip_temple, "takeSupreme": _take_supreme, "dart": _dart,
}

def use(village, command):
	return ORDERS[command["do"]](village, command["id"])

def rename(village, command):
	"""EnterNamePopUp"""
	name = " ".join(command["name"].split())
	if not 0 < len(name) <= MAX_NAME or not name.isprintable():
		raise Refused("notAllowed")
	if not cmd_name_map(village.save, None, [village.number, name], None, village.number):
		raise Refused("notAllowed")
	return []
