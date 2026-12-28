"""
A village in a save, as the commands and the description see it. Reads only. A player can have two, see towns.py.

While workers harvest a tree, the save still has them on the map: only the Flash client that sent them knows about it, too.
In the save they must not be inside of the tree, there it would lose them. So a harvest is kept with the session.
"""
import copy
import math

from constants import Constant
from engine import (MARKET_BASE_COSTS, MARKET_INCREMENT, MARKET_MAX_DECREMENTS, MARKET_MAX_INCREMENTS, MARKET_SELL_PERCENTAGE,
	SPEEDUP_COST_PER_HOUR, get_training_cost)
from get_game_config import get_game_config, get_item_from_id

from api import rules

MAX_POPULATION = 175		# Config.MAX_POPULATION, without wonders
MIXING = "webMixing"	# attribute of a soul mixer, the Flash client only looks for the names that it knows
MAX_QUEUE = 5				# BuildingQueueManager.addUnit
MAX_TRADES = 20				# Config.MARKET_MAX_NUM_TRADES
MARKET_RESET = 20 * 3600	# version.save_reset_stuff
FOOD_PER_COST = 2			# Config.FOOD_PER_GOLD_INTRAINING

def item_ref(item):
	return int(item[0]), int(item[1]), int(item[2])

class Village:
	"""`harvests`: (kind, x, y) of a tree -> {"started": time, "workers": [(kind, x, y)]}. `neighbors`: None if not known. `number`: of the town"""
	def __init__(self, save, now, harvests=None, neighbors=None, number=0):
		self.save, self.town, self.now, self.neighbors, self.number = save, save["maps"][number], now, neighbors, number
		self.race = self.town["race"]
		self.sandbox = rules.is_sandbox(self.town)
		self.harvests = copy.deepcopy(harvests or {})
		self._harvesting = self._find_harvesting()
		self.events = []	# what a command did, for the goals
		self.got = []		# rewards of the command
		self.drops = []		# what dead enemies left behind, see drops.py

	def note(self, *event):
		"""(name, how many, details), see goals.py"""
		self.events.append(event)

	def _find_harvesting(self):
		wanted, found = [ref for harvest in self.harvests.values() for ref in harvest["workers"]], []
		if wanted:
			for item in self.town["items"]:
				ref = item_ref(item)
				if ref in wanted:
					wanted.remove(ref)
					found.append(item)
		return found

	# harvest ----------------------------------------------------------------------------------------------------------

	def start_harvest(self, target, units):
		"""The workers wait next to it in the save, for the case that the Flash client is next."""
		harvest = self.harvests.setdefault(item_ref(target), {"started": self.now, "workers": []})
		for item in units:
			self._harvesting.append(item)
			item[1:3] = next(self.free_tiles(int(target[1]), int(target[2])), item[1:3])
			harvest["workers"].append(item_ref(item))

	def end_harvest(self, target, kind=None):
		"""The workers who come out: one of this kind or all"""
		ref = item_ref(target)
		workers = self.harvests[ref]["workers"]
		out = []
		for worker in [worker for worker in workers if kind in (None, worker[0])][:None if kind is None else 1]:
			workers.remove(worker)
			item = next((item for item in self._harvesting if item_ref(item) == worker), None)
			if item is not None:
				self._harvesting = [other for other in self._harvesting if other is not item]
				out.append(item)
		if not workers:
			del self.harvests[ref]
		return out

	def make_way(self):
		"""Nobody sees those who harvest, so a building can be on their place now."""
		if not self._harvesting:
			return
		used = self.used_tiles(self.items())
		for ref, harvest in self.harvests.items():
			for index, worker in enumerate(harvest["workers"]):
				item = next((item for item in self._harvesting if item_ref(item) == worker), None)
				if item is not None and worker[1:] in used:
					item[1:3] = next(self.free_tiles(ref[1], ref[2]), item[1:3])
					harvest["workers"][index] = item_ref(item)

	# items ------------------------------------------------------------------------------------------------------------

	def is_harvesting(self, item):
		return any(other is item for other in self._harvesting)

	def items(self):
		"""(item, data) of everything that is seen on the map."""
		for item, data in rules.known_items(self.town):
			if not (self._harvesting and self.is_harvesting(item)):
				yield item, data

	def is_own(self, item, data):
		return rules.is_own(item, data, self.town)

	def own_buildings(self, kinds):
		"""Of these kinds. They are checked first, because there can be a thousand others."""
		return ((item, data) for item, data in self.items() if item[0] in kinds and not rules.is_unit(data) and self.is_own(item, data))

	def has_building(self, kind):
		return any(self.own_buildings((kind,)))

	def is_unfinished(self, item):
		"""Base.IsBeingBuilt: waits for helpers. A click only opens the window for that."""
		return item[7].get("si") is not None

	def queue(self, item):
		"""The units that are trained in a building: {"ts", "amount", "unit", "r"} or None"""
		key = item[7].get("bq")
		queue = self.save["privateState"].get("barracksQueues", {}).get(str(key)) if key else None
		return queue if queue and int(queue["amount"]) > 0 and get_item_from_id(queue["unit"]) else None

	# work -------------------------------------------------------------------------------------------------------------

	def inside(self, item):
		"""IsoBuilding.initContainedUnits: only units count."""
		return [int(unit) for unit in item[6] if (get_item_from_id(unit) or {}).get("type") == "u"]

	def _amount(self, data, workers, factor=1):
		"""IsoElement.collect, with the same order of roundings"""
		amount = rules.production(data, self.race)[1]
		if rules.subcat(data) == rules.GOLD:
			level = self.town["level"]	# IsoEngine.getResourceMultiplier
			amount *= 1 + sum(level > step for step in (10, 15, 20, 25))
		if workers > 1:
			amount = math.floor(amount + (workers - 1) * amount * 0.2)
		return math.floor(amount * factor)

	def working(self, item, data):
		"""(time when it is ready, amount) or None if it does not work or can not be collected with a click."""
		if rules.is_harvest(data):
			harvest = self.harvests.get(item_ref(item))
			if harvest is None:
				return None
			return harvest["started"] + self._harvest_seconds(data), self._amount(data, len(harvest["workers"]))
		made = rules.production(data, self.race)
		if made is None or not self.is_own(item, data) or self.is_unfinished(item):
			return None
		seconds, factor, workers = made[2], 1, 1
		if rules.capacity(data):
			workers = min(len(self.inside(item)), rules.capacity(data))
			if workers == 0:
				return None
		if rules.has_hour_choice(data):
			choice = self.hour_choice(item)
			if choice is None:
				return None
			seconds, factor = rules.HOUR_CHOICES[choice]
		return int(item[4]) + seconds, self._amount(data, workers, factor)

	def _harvest_seconds(self, data):
		"""IsoElement.tick: 100 times faster with one of these buildings"""
		helper = Constant.ID_BUILDING_FORESTRY if rules.subcat(data) == rules.TREE else Constant.ID_BUILDING_MINERY
		return math.ceil(float(data["activation"]) / (101 if self.has_building(helper) else 1))

	def hour_choice(self, item):
		"""None: the player has to choose how long it works."""
		try:
			choice = int(item[7].get("cp") or 0)
		except (ValueError, TypeError):
			return None
		return choice if choice in rules.HOUR_CHOICES else None

	def hours(self, item, data):
		"""[(choice, seconds, amount)] if the player can choose now, else None. PopupCollect opens only with workers inside."""
		workers = min(len(self.inside(item)), rules.capacity(data))
		if (not workers or not rules.has_hour_choice(data) or rules.production(data, self.race) is None
				or not self.is_own(item, data) or self.is_unfinished(item) or self.hour_choice(item)):
			return None
		return [(choice, seconds, self._amount(data, workers, factor)) for choice, (seconds, factor) in rules.HOUR_CHOICES.items()]

	# population and training ------------------------------------------------------------------------------------------

	def population(self):
		"""(used, limit). PlayerStatus.updatePopulation, IsoEngine.getAdditionalPopulation"""
		used = limit = wonders = 0
		for item, data in rules.known_items(self.town):	# also those who harvest
			if not self.is_own(item, data):
				continue
			if rules.is_unit(data):
				used += rules.number(data, "population")
				continue
			limit += rules.number(data, "population")
			if item[0] == Constant.ID_BUILDING_WONDER_SOCIAL:
				wonders += int(self.town.get("increasedPopulation", 0)) * get_game_config()["globals"]["POPULATION_INCREASE"]
			elif rules.number(data, "category_id") == Constant.CAT_WONDER:
				wonders += rules.number(data, "population")	# counts twice
			if rules.capacity(data):
				used += sum(rules.number(get_item_from_id(unit), "population") for unit in self.inside(item))
			queue = self.queue(item)
			if queue and item[0] != Constant.ID_BUILDING_SOUL_MIXER:
				used += int(queue["amount"]) * rules.number(get_item_from_id(queue["unit"]), "population")
		return used, MAX_POPULATION if self.sandbox else min(limit, MAX_POPULATION) + wonders

	def has_room_for(self, unit):
		used, limit = self.population()
		return used + rules.number(unit, "population") <= limit

	def is_unit_limit_reached(self, unit):
		"""IsoEngine.checkUnitLimit, but together with those who are inside and in training."""
		limit, kind, count = rules.number(unit, "units_limit"), int(unit["id"]), 0
		if limit == 0:
			return False
		for item, data in rules.known_items(self.town):
			count += item[0] == kind
			if not rules.is_unit(data):
				count += self.inside(item).count(kind)
				queue = self.queue(item)
				count += int(queue["amount"]) if queue and int(queue["unit"]) == kind else 0
		return count >= limit

	def training_costs(self, unit):
		"""{resource type: amount}. IsoBuilding.UnitTrainingStart; villagers cost only food."""
		cost, resource = get_training_cost(unit, self.town), unit["cost_type"]
		costs = {resource: cost}
		if rules.subcat(unit) != Constant.SUBCATFUNC_UNIT_PEASANT:
			costs["f"] = costs.get("f", 0) + FOOD_PER_COST * cost
		return costs

	def training_seconds(self, unit, in_mixer=False):
		return in_mixer and rules.number(unit, "sm_training_time") or rules.number(unit, "training_time")

	def queue_seconds(self, item, queue):
		"""For one of them"""
		return self.training_seconds(get_item_from_id(queue["unit"]), int(item[0]) == rules.MIXER)

	def can_mix(self, item, data):
		return (int(item[0]) == rules.MIXER and self.is_own(item, data) and not self.is_unfinished(item)
			and self.queue(item) is None and len(self.inside(item)) == 2)

	def mixing(self, item):
		"""What will come out of a soul mixer, see units.prepare_mixing"""
		return item[7].get(MIXING) or {"kind": None, "level": 0}

	def mixed_kind(self, item, data):
		if int(item[0]) != rules.MIXER:
			return None
		queue = self.queue(item)
		return int(queue["unit"]) if queue else self.mixing(item)["kind"] if self.can_mix(item, data) else None

	def speed_up_price(self, item, queue):
		"""BuildingQueueData.speedUp: all of them are ready then."""
		left = int(queue["ts"]) + int(queue["amount"]) * self.queue_seconds(item, queue) - self.now
		return math.ceil(max(0, left) / 3600) * SPEEDUP_COST_PER_HOUR

	# land, storage and market -----------------------------------------------------------------------------------------

	def land_offer(self):
		"""(numbers of the pieces, {resource: price}) or None. Base.purchaseLand"""
		owned, prices = self.town["expansions"], get_game_config()["expansion_prices"]
		pieces = [n for n in rules.INNER_LAND if n not in rules.owned_land(self.town)]
		if not pieces or not 0 < len(owned) <= len(prices):
			return None
		price = prices[len(owned) - 1]
		offer = {"gold": int(price["coins"]), "cash": int(price["cash"])}
		if self.neighbors is not None and self.neighbors < int(price["neighbors"]):
			del offer["gold"]	# needs neighbors
		return pieces, offer

	def storage(self):
		"""[(data, count)]"""
		counts = ((get_item_from_id(kind), int(count)) for kind, count in self.town.get("store", {}).items())
		return [(data, count) for data, count in counts if data is not None and count > 0]

	def warehouse(self):
		"""(item, {kind: count}, capacity) of the building for units, or None"""
		for item, _ in self.own_buildings((rules.WAREHOUSE,)):
			if not self.is_unfinished(item):
				units = {int(kind): int(count) for kind, count in self.town.get("warehousedUnits", {}).items() if get_item_from_id(kind) and int(count) > 0}
				return item, units, int(self.town.get("warehouseAditionalCapacitySingle", 0))
		return None

	def trades_done(self):
		"""(number, {resource type: steps}) since the prices started again"""
		if self.now - int(self.town.get("timestampLastTrade", 0)) >= MARKET_RESET:
			return 0, {}
		return int(self.town["numTradesDone"]), self.town["resourcesTraded"]

	def market_offers(self):
		"""(amount, {resource type: (price to buy, price to sell)}) or None. ButtonMarket.refreshCost"""
		amount = None
		for item, data in self.own_buildings(rules.MARKET_AMOUNTS):
			if rules.window(data, self.race) == "market" and not self.is_unfinished(item):
				amount = rules.MARKET_AMOUNTS[int(item[0])]
		if amount is None:
			return None
		offers = {}
		for resource in ("w", "s", "f"):
			steps = max(-MARKET_MAX_DECREMENTS, min(MARKET_MAX_INCREMENTS, int(self.trades_done()[1].get(resource, 0))))
			base = MARKET_BASE_COSTS[resource] * amount / 100
			buy = math.floor(base + base * steps * MARKET_INCREMENT + 0.5)
			offers[resource] = buy, math.floor(buy * MARKET_SELL_PERCENTAGE + 0.5)
		return amount, offers

	# places -----------------------------------------------------------------------------------------------------------

	def used_tiles(self, items):
		return {tile for item, data in items if rules.number(data, "category_id") != 6	# terrain
			for tile in rules.footprint(data, int(item[1]), int(item[2]))}

	def is_free(self, x, y):
		return (x, y) not in self.used_tiles(self.items())

	def free_tiles(self, x, y):
		"""IsoEngine.encontrarTileProximaLibre: where units that come out of something at x, y can stand. The nearest first."""
		used = self.used_tiles(rules.known_items(self.town))
		for distance in range(rules.MAP_SIZE):
			ring = [(tile_x, tile_y) for tile_y in range(max(0, y - distance), min(rules.MAP_SIZE, y + distance + 1))
				for tile_x in range(max(0, x - distance), min(rules.MAP_SIZE, x + distance + 1))
				if max(abs(tile_x - x), abs(tile_y - y)) == distance and (tile_x, tile_y) not in used]
			yield from sorted(ring, key=lambda tile: (tile[0] - x) ** 2 + (tile[1] - y) ** 2)
