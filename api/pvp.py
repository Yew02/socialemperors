"""
Attacks on other villages: PVPManager, StateSpy and Assault in the Flash client. The rivals are the other saves of this server, sandboxes
and the villages that come with the game. The battle is one like on an island (battle.py), on a copy of the other village.

Only a normal save loses something: resources, no units or buildings. For it `tell` is called after the save of the player is written.
"""
import copy
import logging
import math
import random
from collections import Counter

import sessions
from constants import Constant
from engine import add_map_currency, handle_unit_loss, pvp_push_attack_log, pvp_steal_resources
from op import cmd_reset_shield
from server_config import get_server_config

from api import describe, islands, neighbors, orders, rules, visits
from api.battle import PIECE, VERSION, Island, Thing, settings
from api.village import Village

log = logging.getLogger('__main__')

MIN_LEVEL = 8	# Config.MIN_LEVEL_PVP
LOG = 20		# attacks that are shown
HONOR = {True: "HONOR_POINT_PVP_WIN_ATTACK", False: "HONOR_POINT_PVP_LOSE_ATTACK"}	# Flash multiplies the second one by 10, so losing would be worth more
OF_HALL = 0.25	# of the resources, the rest is in the buildings that make them: PVPManager.calculateResourcePerDamage
_START_PIECES = (2, 3, 4, 6, 10, 11, 15, 16, 20, 22, 23, 24)	# MapInitializer.arAssaultStartTiles
_MARKETS = {Constant.ID_BUILDING_MARKET_1, Constant.ID_BUILDING_MARKET_2, Constant.ID_BUILDING_MARKET_3, Constant.ID_BUILDING_MARKET_ALLIES,
	Constant.ID_BUILDING_TROLL_COLISEUM}	# buildingGivesResources: they count for gold
_IN_TOWN = {"g": "coins", "w": "wood", "s": "stone", "f": "food"}

def _of_level(name, level):
	"""PVPManager.getSearchEnemyCost: the entry of the first step above the level"""
	steps = sorted((int(step), int(value["g"])) for step, value in settings()[name].items())
	return next((value for step, value in steps if level < step), steps[-1][1])

def cost(village):
	return 0 if village.sandbox else _of_level("PVP_SEARCH_ENEMY_COST", village.town["level"])

# rivals ---------------------------------------------------------------------------------------------------------------

def _presets():
	kings = {number for _, number in neighbors.KING_MAPS}
	return kings | {str(one["pid"]) for one in sessions.neighbors(None)} - set(sessions.all_saves_userid())

def _find(player, rival):
	"""(save, "save", "sandbox" or "preset") or None. The save must not be changed."""
	if rival == player:
		return None
	if rival in sessions.all_saves_userid():
		return sessions.session(rival), "save"
	if rival in sessions.all_sandbox_userid():
		return sessions.session(rival), "sandbox"
	save = sessions.neighbor_save(rival) if rival in _presets() else None
	return save and (save, "preset")

def _shield(save, now):
	"""When it ends, or None"""
	until = int(save["privateState"].get("shieldEndTime") or 0)
	return until if until > now else None

def _has_hall(town):
	return any(rules.subcat(data) == rules.TOWN_HALL and rules.is_own(item, data, town) for item, data in rules.known_items(town))

def _rivals(village):
	player = str(village.save["playerInfo"]["pid"])
	result = []
	for rival in [*sessions.all_saves_userid(), *sessions.all_sandbox_userid(), *sorted(_presets())]:
		found = _find(player, rival)
		if found is None or not _has_hall(found[0]["maps"][0]):
			continue
		save, kind = found
		result.append({"id": rival, "name": str(save["playerInfo"]["name"]), "level": int(save["maps"][0]["level"]), "type": kind,
			"shield": _shield(save, village.now) if kind == "save" else None})
	return result

def _attacks(save):
	entries = save["privateState"].get("PVPattacksReceived") or {}
	entries = sorted(entries.values() if type(entries) is dict else entries, key=lambda entry: -int(entry["attackTime"]))
	return [{"name": str(entry["name"]), "level": int(entry["level"]), "time": int(entry["attackTime"]), "won": str(entry["attackWinner"]) == str(entry["id"]),
		"lost": {rules.RESOURCES[kind]: int(entry["attackResourcesLost"].get(kind, 0)) for kind in _IN_TOWN}} for entry in entries[:LOG]]

def overview(village):
	army = islands.army(village)
	return {
		"rivals": sorted(_rivals(village), key=lambda rival: (abs(rival["level"] - village.town["level"]), rival["name"])),
		"cost": cost(village),
		"level": 0 if village.sandbox else MIN_LEVEL,
		"shield": _shield(village.save, village.now),
		"army": [{"kind": kind, "count": count} for kind, count in sorted(army.items())],
		"attacks": _attacks(village.save),
		"kinds": describe.kinds(army, village.race),
	}

def _search(village, last):
	"""sessions.pvp_enemy: somebody of about the same level, or whoever is nearest to it. Not the last one again, if there is another."""
	possible = [rival for rival in _rivals(village) if rival["shield"] is None]
	possible = [rival for rival in possible if rival["id"] != last] or possible
	if not possible:
		raise orders.Refused("notFound")
	step = get_server_config()["pvp"]["search"]["level_range"]
	distance = lambda rival: abs(rival["level"] - village.town["level"])
	width = max(1, math.ceil(min(map(distance, possible)) / step)) * step
	return random.choice([rival for rival in possible if distance(rival) <= width])

def _resources(save, kind):
	"""PvpPlayerManager: what can be stolen, {resource type: amount}"""
	town = save["maps"][0]
	most = _of_level("PVP_MAX_RESOURCES", town["level"])
	# a village that never loses anything has always the most
	return {resource: min(most, max(0, int(town[name]))) if kind == "save" else most for resource, name in _IN_TOWN.items()}

def _named(resources):
	return {rules.RESOURCES[resource]: int(amount) for resource, amount in resources.items()}

def _check_level(village):
	if not village.sandbox and village.town["level"] < MIN_LEVEL:
		raise orders.Refused("level")

def spy(village, last, wanted):
	"""(what the session keeps, VillageData). `wanted`: an id, or "" for a search that costs gold. `last`: what the session has, or None"""
	_check_level(village)
	if wanted:
		rival = next((rival for rival in _rivals(village) if rival["id"] == wanted), None)
		if rival is None:
			raise orders.Refused("notFound")
		if rival["shield"] is not None:
			raise orders.Refused("notReady")
	else:
		costs = {"g": cost(village)}
		orders.check_price(village, costs)
		rival = _search(village, last and last["id"])
		orders.pay(village, costs)
	save, kind = _find(str(village.save["playerInfo"]["pid"]), rival["id"])
	kept = {**rival, "resources": _resources(save, kind)}
	other = Village(copy.deepcopy(save), village.now)
	return kept, visits.look(village, other, spy={"id": rival["id"], "name": rival["name"], "level": rival["level"],
		"resources": _named(kept["resources"]), "cost": cost(village),
		"home": village.number, "shield": _shield(village.save, village.now) is not None, "army": islands.army(village).total()})[1]

# the battle -----------------------------------------------------------------------------------------------------------

class Raid(Island):
	needs_army = False	# the client says when it is over, and what is damaged

	def __init__(self, village, rival, other, soldiers):
		self.number, self.difficulty, self.rival, self.practice = rival["id"], 1, rival, village.sandbox
		x, y = (rival_piece := random.choice(_START_PIECES) - 1) % 5, rival_piece // 5
		middle = lambda n: 0 if n == 0 else 5 * PIECE - 1 if n == 4 else n * PIECE + PIECE // 2
		self.data = {"rules": "raid", "class": "", "ground": [1] * 25, "start": (middle(x), middle(y))}
		self.terrain = describe.status(other)["terrain"]
		self.sent, self.killed, self.stats, self.coming = Counter(soldiers), Counter(), {}, set()
		self.gold = self.xp = 0
		self.town, self.level = village.number, int(village.town["level"])
		self.result = self.status = self.owes = None
		self.things = [thing for item, data in other.items() if (thing := self._thing(other, item, data))]
		self._used = {tile for thing in self.things for tile in rules.footprint(thing.data, thing.x, thing.y)}
		self.loot = self._share(rival["resources"])
		self.left = dict(self.loot)
		self.stolen = Counter()
		self._land()

	def copy(self):
		result = super().copy()
		result.left, result.stolen = dict(self.left), Counter(self.stolen)
		return result

	def _thing(self, other, item, data):
		"""MapInitializer.cleanaAllMapForAssault: only the rival and what grows there"""
		is_own = other.is_own(item, data) and not rules.is_animal(data)
		if not is_own and not rules.is_harvest(data):
			return None
		can_fight = is_own and (rules.is_unit(data) or rules.number(data, "life") > 0)
		return Thing(*item[:4], enemy=can_fight)

	def _share(self, resources):
		"""{(kind, x, y): {resource type: amount}}"""
		halls, makers = [], {resource: [] for resource in _IN_TOWN}
		for thing in self.things:
			data = thing.data
			if not thing.enemy or rules.is_unit(data):
				continue
			if rules.subcat(data) == rules.TOWN_HALL:
				halls.append(thing)
			elif rules.number(data, "collect") > 0 and data["collect_type"] in makers:
				makers[data["collect_type"]].append(thing)
			elif thing.kind in _MARKETS:
				makers["g"].append(thing)
		result = {}
		life = lambda thing: rules.number(thing.data, "life")
		for resource, amount in resources.items():
			parts = ((halls, OF_HALL if makers[resource] else 1), (makers[resource], 1 - OF_HALL))
			for things, part in parts:
				all_life = sum(map(life, things))
				for thing in things:
					mine = result.setdefault(thing.ref, dict.fromkeys(_IN_TOWN, 0))
					mine[resource] += amount * part * life(thing) / all_life
		return result

	def fight(self, village, command):
		"""Assault.killed"""
		killed = self._take(command["killed"], lambda thing: thing.enemy)
		lost = self._take(command["lost"], lambda thing: thing.own)
		for thing in killed:
			if rules.number(thing.data, "attack") > 0:
				self.xp += self._xp(thing)
			self.stolen.update(self.left.pop(thing.ref, {}))
		self.killed.update(thing.kind for thing in lost)
		if killed and not self.left:	# PVPManager.RemoveResource
			self.finish(village.save, True)
			village.note("raidWon", 1)
		return [{"type": "removed", "item": describe.item_ref(thing.ref)} for thing in killed + lost]

	def end(self, village, hurt):
		"""The time is over, nobody is left or the player gives up. `hurt`: what buildings lost that still stand"""
		for ref in hurt:
			share = self.left.pop((ref["kind"], ref["x"], ref["y"]), None)
			if share is not None:
				self.stolen.update({resource: amount * min(max(0, ref["percent"]), 100) / 100 for resource, amount in share.items()})
		self.finish(village.save, False)

	def _recovered(self):
		"""Assault.recoverPlayerUnits, in percent"""
		return int(settings()["PERCENT_UNITS_RECOVERED_ATTACKER_" + ("L9" if self.level < 10 else "L16" if self.level > 15 else "L10_L15")])

	def finish(self, save, won):
		total = self.rival["resources"]
		stolen = {resource: min(total[resource], round(self.stolen[resource])) for resource in _IN_TOWN}
		percent = round(100 * sum(stolen.values()) / sum(total.values())) if sum(total.values()) else 100 if won else 0
		dead = list(self.killed.elements())
		lost = Counter() if self.practice else Counter(random.sample(dead, len(dead) - math.ceil(len(dead) * self._recovered() / 100)))
		honor = 0 if self.practice else int(settings()[HONOR[won]])
		if not self.practice:
			town, info, private, kind = save["maps"][self.town], save["playerInfo"], save["privateState"], "won" if won else "lost"
			for resource, name in _IN_TOWN.items():
				add_map_currency(town, name, stolen[resource])
			add_map_currency(town, "xp", self.xp)
			handle_unit_loss(save, town, [[kind_, count, count, 0] for kind_, count in lost.items()])
			info["honor_points"] = int(info["honor_points"]) + honor
			info["attacks_" + kind] = int(info.get("attacks_" + kind) or 0) + 1
			private["attacks" + kind.title()] = int(private.get("attacks" + kind.title()) or 0) + 1
			if self.rival["type"] == "save":
				self.owes = {"user_id": str(info["pid"]), "name": str(info["name"]), "level": self.level, "attacked_id": self.rival["id"],
					"winnerId": str(info["pid"]) if won else self.rival["id"], "resources": stolen}
		self.result = {"won": won, "honor": honor, "lost": [{"kind": kind, "count": count} for kind, count in sorted(lost.items())],
			"recovered": len(dead) - lost.total(), "prizes": [], "stolen": {"resources": _named(stolen), "percent": percent, "practice": self.practice}}

	def _goal(self):
		return "raid", len(self.left)

	def describe(self):
		x, y = self.data["start"]
		return {
			"id": self.number, "name": self.rival["name"], "text": "", "difficulty": 1, "terrain": self.terrain, "ground": self.data["ground"],
			"start": {"x": x, "y": y}, "goal": "raid", "enemies": len(self.left), "bosses": [], "waves": [], "survival": None, "gold": 0, "xp": self.xp,
			"raid": {
				"level": self.rival["level"], "seconds": int(settings()["PVP_TIMER_SECONDS"]), "total": _named(self.rival["resources"]),
				"loot": [{**describe.item_ref(ref), "resources": {rules.RESOURCES[resource]: amount for resource, amount in share.items()}} for ref, share in self.loot.items()],
			},
			"result": self.result,
		}

def start(village, rival):
	"""PVPManager.loadMap: everybody goes"""
	_check_level(village)
	army = islands.army(village)
	if not army:
		raise orders.Refused("notAllowed")
	found = _find(str(village.save["playerInfo"]["pid"]), rival["id"])
	if found is None:
		raise orders.Refused("notFound")
	raid = Raid(village, rival, Village(copy.deepcopy(found[0]), village.now), army)
	if not village.sandbox:
		cmd_reset_shield(village.save, None, [], VERSION, village.number)
		village.note("raided", 1)
	raid.status = islands.status(village)
	return raid

def tell(raid):
	"""Assault on a save of this server, after the save of the player was written: it loses the resources and gets a shield."""
	if raid is None or getattr(raid, "owes", None) is None:
		return
	request, raid.owes = raid.owes, None
	try:
		save = sessions.session(request["attacked_id"])
		if save is None:
			return
		town, private = save["maps"][0], save["privateState"]
		taken = {resource: min(amount, max(0, int(town[_IN_TOWN[resource]]))) for resource, amount in request["resources"].items()}
		if get_server_config()["pvp"]["resource_stealing_enabled"]:
			pvp_steal_resources(save, 0, taken, request["winnerId"] == request["user_id"])
		hours = float(get_server_config()["pvp"]["shield_hours_after_attack_pvp"])
		private["shieldEndTime"] = max(int(private.get("shieldEndTime") or 0), sessions.timestamp_now() + int(hours * 3600))
		pvp_push_attack_log(save, {**request, "resources": taken}, None, None)
		sessions.pvp_pool_modify(save)
		sessions.save_session(request["attacked_id"], False)
	except Exception:
		log.exception("[WEB] CRASH: attacked village")
