"""Commands: daily reward, goals, packs, offers, collections and nests, forge."""
from engine import HELLFORGE_INVITE_ITEM
from event_system import hellforge_buy_all_price
from get_game_config import get_item_from_id
from op import cmd_event_buy_friend, cmd_hellforge_add_item, cmd_hellforge_buy_all, cmd_hellforge_reward_given, cmd_hellforge_speed_up

from api import collections, daily, forge, goals, nests, packs, trophies
from api.orders import TYPES, Refused, check_price, give, pay, reward
from api.packs import stored
from api.pieces import PIECES

CASH_AMOUNTS = (20, 50, 100, 250, 500, 1300)	# AMOUNTS in ui/cash.ts. The last one is enough for the most expensive building

def buy_cash(village, command):
	"""Base.gotoCash opened a page of the publisher, which is gone. Its amounts are not known."""
	if command["amount"] not in CASH_AMOUNTS:
		raise Refused("notAllowed")
	give(village, "c", command["amount"])
	return []

def claim_daily(village, command):
	claimed = daily.claim(village.save, village.now)
	if claimed is None:
		raise Refused("notReady")
	units, everything = claimed
	reward(village, units)	# the others were given already
	village.got = everything
	return []

def skip_goal(village, command):
	"""GoalsManager.CAN_PAY_FOR_GOALS is false."""
	raise Refused("notAllowed")

def did(village, command):
	if goals.is_watched(village, command["watch"]):
		village.note(command["watch"], command["count"])
	return []

def buy_pack(village, command):
	"""Not op.cmd_buy_unit_pack: there the Flash client chooses the units, with random numbers that wait for it."""
	pack, count = packs.find(village.save, village.town, village.now, command["id"]), command["count"]
	if pack is None:
		raise Refused("notFound")
	if village.town["level"] < int(pack["min_level"]):
		raise Refused("level")
	left = packs.left(village.save, pack)
	if count > packs.max_count() or left is not None and count > left:
		raise Refused("limit")
	costs = packs.costs(pack, count)
	check_price(village, costs)
	pay(village, costs)
	bought = village.save["privateState"]["unitPacks"]
	bought[str(pack["id"])] = int(bought.get(str(pack["id"]), 0)) + count
	reward(village, stored(packs.draw(pack, count)))
	return []

def buy_offer(village, command):
	offer, picks = next((offer for offer in packs.offers() if offer["id"] == command["id"]), None), command["picks"]
	if offer is None:
		raise Refused("notFound")
	if len(picks) != len(offer["choices"]) or any(pick not in choice for pick, choice in zip(picks, offer["choices"])):
		raise Refused("notAllowed")
	costs = {"c": offer["price"]["amount"]}
	check_price(village, costs)
	pay(village, costs)
	reward(village, packs.open_offer(offer, picks))
	return []

def buy_collected(village, command):
	"""Not op.cmd_buy_stored_item_cash: there the Flash client says the price."""
	one = collections.everything().get(command["collection"])
	cost = collections.units(one).get(command["kind"]) if one else None
	if cost is None or get_item_from_id(command["kind"]) is None:
		raise Refused("notFound")
	if command["kind"] in collections.owned(village.save, village.town):
		raise Refused("notAllowed")
	check_price(village, {"c": cost})
	pay(village, {"c": cost})
	reward(village, stored([command["kind"]]))
	return []

def claim_collection(village, command):
	one, done = collections.everything().get(command["id"]), village.save["privateState"]["unitCollectionsCompleted"]
	if one is None:
		raise Refused("notFound")
	if command["id"] in done:
		raise Refused("notAllowed")
	if not set(collections.units(one)) <= collections.owned(village.save, village.town):
		raise Refused("notReady")
	done.append(command["id"])
	reward(village, [collections.REWARD])
	return []

def finish_pieces(village, command):
	"""op.cmd_finish_collection, but there the Flash client says the price, and does not tell that bought ones take the pieces too."""
	number, save = command["id"], village.save
	if number not in PIECES:
		raise Refused("notFound")
	if village.race == "t":
		raise Refused("notAllowed")
	price, problem = trophies.state(save, village.town, number)
	if command["buy"]:
		if price is None:
			raise Refused("notAllowed")
		check_price(village, {"c": price})
		pay(village, {"c": price})
	elif problem:
		raise Refused(problem)
	counts, done = trophies.owned(save, number), save["privateState"]["collectionsCompleted"]
	counts[:6] = [1, *(max(0, count - 1) for count in counts[1:6])]
	if number not in done:
		done.append(number)
	reward(village, [{"kind": PIECES[number][1], "count": 1}])
	return []

def nest(village, command):
	"""op._cmd_*_nest trust the Flash client with the price and the time."""
	state, order = nests.Nest(village, command["nest"]), command["do"]
	if not state.exists or state.active == (order == "activate"):
		raise Refused("notAllowed")
	if order == "activate":
		resource = TYPES.get(command["resource"])
		if resource not in state.costs:
			raise Refused("notAllowed")
		costs = {resource: state.costs[resource]}
		check_price(village, costs)
		pay(village, costs)
		state.set(flag=1, num=0, step=0, ts=0)
	elif order == "take":
		if state.step < nests.STEPS or state.ready:
			raise Refused("notReady")
		reward(village, [{"kind": state.take(), "count": 1}])
	elif order == "skip":
		if not state.ready:
			raise Refused("notAllowed")
		costs = {"c": state.skip}
		check_price(village, costs)
		pay(village, costs)
		state.set(ts=0)
		if state.step < nests.STEPS:
			_look_after(village, state)
	else:
		if state.ready or state.step >= nests.STEPS:
			raise Refused("notReady" if state.ready else "notAllowed")
		_look_after(village, state)
	return []

def _look_after(village, state):
	state.set(step=state.step + 1, ts=village.now)
	if state.name == "dragon":
		village.note("fed", 1)

def _pay_cash(village, amount, run, *args):
	"""The command of the old server takes the cash itself."""
	check_price(village, {"c": amount})
	if not run(village.save, None, list(args), None, village.number):
		raise Refused("notAllowed")

def _give_prizes(village, kinds):
	for kind in kinds:
		cmd_hellforge_reward_given(village.save, None, [kind], None, village.number)
	reward(village, [{"kind": kind, "count": 1} for kind in kinds])

def use_forge(village, command):
	"""PopupIslandForge"""
	number, given = command["id"], village.save["privateState"]["collectGameGivenPrizes"]
	if command["do"] == "prize":
		needed = next((needed for needed, kind in forge.prizes().items() if kind == number), None)
		if needed is None or number in given:
			raise Refused("notAllowed")
		if forge.progress(village.save) < needed:
			raise Refused("notReady")
		_give_prizes(village, [number])
		return []
	if command["do"] == "all":
		left = [kind for kind in forge.prizes().values() if kind not in given]
		if not left:
			raise Refused("notAllowed")
		_pay_cash(village, hellforge_buy_all_price(village.save), cmd_hellforge_buy_all, forge.EVENT)
		_give_prizes(village, left)
		return []
	item = forge.items().get(number)
	if item is None or forge.count(village.save, number, item) >= int(item["required"]):
		raise Refused("notAllowed")
	ready = forge.ready_at(village, number, item)
	if command["do"] == "take":
		if number != forge.HAMMER:
			raise Refused("notAllowed")
		if ready:
			raise Refused("notReady")
		forge.add(village, number)
	elif command["do"] == "skip":
		if not ready:
			raise Refused("notAllowed")
		_pay_cash(village, int(item["speedup_cost"]), cmd_hellforge_speed_up, number)
	else:
		cost = forge.price(item, forge.count(village.save, number, item))
		if not cost:
			raise Refused("notAllowed")
		_pay_cash(village, cost, cmd_hellforge_add_item, number, 1)
		if number == HELLFORGE_INVITE_ITEM:
			cmd_event_buy_friend(village.save, None, [forge.OFFER], None, village.number)
	return []
