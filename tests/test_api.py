"""The API of the web client, with the real server code and made up saves in a temporary folder."""
import copy
import json
import math
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FLASH = "/dynamic.flash1.dev.socialpoint.es/appsfb/socialempiresdev/srvempires/"
VERSION = "SocialEmpires1.4.07sec_fixed.swf"

TOWN_HALL, FIELD, SHEEP_RANCH, GOLD_MINE, HOUSE, TREE, SOLDIER, PEASANT, SHEEP = 26, 10, 11, 13, 1, 19, 512, 500, 505
WONDER, TEMPLE, TOWER, CASTLE, STONE_MINE, ROUND_TABLE = 52, 229, 29, 28, 16, 389
SHEEP_RANCH_2, NURSERY, STABLE, FORTRESS, MIXER, DRAGONS, MONSTERS = 190, 226, 227, 469, 1529, 1233, 1255
COW, HORSE, ARCHER, RIDER = 504, 571, 516, 572
BARRACKS, HEALERS, HEALER, WAREHOUSE, MARKET, TROLL = 44, 24, 502, 1284, 23, 525

def setUpModule():
	global server, sessions, storage, files, arrivals, packs, rules, get_item_from_id, get_game_config, _tmp, _cwd, _loaded
	_cwd = os.getcwd()
	_tmp = tempfile.TemporaryDirectory()
	for name in ("config", "villages", "mods"):
		shutil.copytree(os.path.join(REPO, name), os.path.join(_tmp.name, name))
	shutil.copy(os.path.join(REPO, "server_config.json"), _tmp.name)
	os.chdir(_tmp.name)
	os.mkdir("saves")
	sys.path.insert(0, REPO)
	_loaded = set(sys.modules)
	import server, sessions, storage
	from api import arrivals, files, packs, rules
	from get_game_config import get_game_config, get_item_from_id
	server.app.secret_key = "test"
	assert os.path.realpath(sessions.SAVES_DIR).startswith(os.path.realpath(_tmp.name))

def tearDownModule():
	# the server uses the folder it was started in, the next test file has to load it again
	for name in set(sys.modules) - _loaded:
		if (getattr(sys.modules[name], "__file__", None) or "").startswith(REPO + os.sep):
			del sys.modules[name]
	os.chdir(_cwd)
	_tmp.cleanup()

class ApiTest(unittest.TestCase):
	def setUp(self):
		self.player = sessions.new_village("Tester")
		self.save = sessions.session(self.player)
		self.town = self.save["maps"][0]
		self.town.update(items=[], coins=100000, wood=100000, stone=100000, food=100000, level=20, xp=5000, expansions=[13, 14])
		self.save["playerInfo"]["cash"] = 100
		self.path = os.path.join("saves", self.player + ".save.json")
		self.put(TOWN_HALL, 45, 45)
		# tests of these begin with their own
		goals = [int(goal["id"]) for goal in get_game_config()["goals"]]
		self.save["privateState"].update(completedMissions=goals, rewardedMissions=list(goals))
		self.arrive = arrivals.arrive
		patch = mock.patch("api.arrivals.arrive")
		patch.start()
		self.addCleanup(patch.stop)
		self.time = 2000000000
		for target in ("api.routes.timestamp_now", "engine.timestamp_now"):
			patch = mock.patch(target, lambda: self.time)
			patch.start()
			self.addCleanup(patch.stop)
		sessions.save_session(self.player)
		self.client = server.app.test_client()
		self.open()

	def put(self, kind, x, y, units=(), time=0, **attributes):
		item = [kind, x, y, 0, time, 0, list(units), attributes]
		self.town["items"].append(item)
		return item

	def open(self):
		result = self.client.post("/web/api/open", json={"player": self.player})
		self.assertEqual(result.status_code, 200)
		self.session, self.number = result.json["session"], 0
		return result.json["village"]

	def post(self, command, **more):
		body = {"player": self.player, "session": self.session, "number": self.number + 1, "command": command, **more}
		return self.client.post("/web/api/command", json=body)

	def disk(self):
		return storage.read_json(self.path)

	def done(self, command):
		result = self.post(command)
		self.assertEqual((result.status_code, result.json["ok"]), (200, True), result.json)
		self.number += 1
		disk = self.disk()
		self.assertEqual(disk, json.loads(json.dumps(self.save)))
		self.assertTrue(sessions.is_valid_village(disk))
		for item in disk["maps"][0]["items"]:
			self.assertEqual([type(value) for value in item], [int] * 6 + [list, dict])
		return result.json

	def refused(self, command, reason, resource=None):
		memory, disk = copy.deepcopy(self.save), self.disk()
		result = self.post(command)
		self.assertEqual(result.status_code, 200)
		self.number += 1
		expected = {"ok": False, "time": self.time, "reason": reason}
		self.assertEqual(result.json, {**expected, "resource": resource} if resource else expected)
		self.assertEqual((self.save, self.disk()), (memory, disk))

	def move(self, *moves):
		return {"type": "move", "moves": [{"item": {"kind": kind, "x": x, "y": y}, "x": x2, "y": y2, "orientation": orientation}
			for kind, x, y, x2, y2, orientation in moves]}

	def on(self, kind, x, y, type):
		return {"type": type, "item": {"kind": kind, "x": x, "y": y}}

	def build(self, kind, x, y, orientation=0):
		return {"type": "build", "kind": kind, "x": x, "y": y, "orientation": orientation}

	def activity(self, **more):
		return {"inside": [], "capacity": 0, "hours": None, "amount": None, "started": None, "mix": None, "result": None, "helpers": None, "training": None, **more}

	def put_training(self, kind, x, y, unit):
		self.save["privateState"]["barracksQueues"]["1"] = {"ts": self.time, "amount": 1, "unit": unit, "r": {"1": {"g": 7}}}
		return self.put(kind, x, y, bq="1")

	def written(self):
		"""After a test changed the save"""
		sessions.save_session(self.player)

	# reading ----------------------------------------------------------------------------------------------------------
	def test_open(self):
		self.put(GOLD_MINE, 50, 50, [PEASANT], time=1000, cp=1)
		self.put(99999, 51, 57)
		self.put(FIELD, 55, 55)[3] = 2	# as in villages/initial.json
		village = self.open()
		self.assertEqual(village["player"], {"id": self.player, "name": "Tester"})
		self.assertEqual((village["readOnly"], village["time"], village["level"], village["xp"]), (False, self.time, 20, 5000))
		self.assertEqual(village["land"], [{"x": 40, "y": 40, "width": 20, "height": 20}, {"x": 60, "y": 40, "width": 20, "height": 20}])
		self.assertEqual(village["items"].pop()["kind"], 1530)	# the forge is in no save
		self.assertEqual(village["items"], [
			{"kind": TOWN_HALL, "x": 45, "y": 45, "orientation": 0, "ready": None, "own": True, "enemy": False, "activity": self.activity()},
			{"kind": GOLD_MINE, "x": 50, "y": 50, "orientation": 0, "ready": 1300, "own": True, "enemy": False, "activity": self.activity(inside=[PEASANT], capacity=2, amount=50 * 2, started=1000)},
			{"kind": FIELD, "x": 55, "y": 55, "orientation": 1, "ready": None, "own": True, "enemy": False, "activity": self.activity(capacity=1)}])
		self.assertEqual(village["kinds"][str(GOLD_MINE)]["collect"], {"resource": "gold", "amount": 200, "seconds": 3600})
		self.assertIsNone(village["kinds"][str(TOWN_HALL)]["sell"])
		self.assertEqual(village["resources"], {"gold": 100000, "wood": 100000, "stone": 100000, "food": 100000, "cash": 100})

	def test_players_and_unknown_player(self):
		self.assertIn({"id": self.player, "name": "Tester", "level": 20, "sandbox": False}, self.client.get("/web/api/players").json["players"])
		self.assertEqual(self.client.post("/web/api/open", json={"player": "nobody"}).json, {"error": "noVillage"})
		self.assertEqual(self.client.get("/web/api/catalog?player=nobody").status_code, 404)
		self.assertEqual(self.client.post("/web/api/open", json={"player": ""}).status_code, 200)
		self.assertEqual(self.client.get("/web/api/catalog?player=").status_code, 200)

	def test_catalog(self):
		entries = {entry["kind"]["id"]: entry for entry in self.client.get("/web/api/catalog?player=" + self.player).json["entries"]}
		self.assertEqual(entries[GOLD_MINE]["left"], 1)
		self.assertEqual((entries[GOLD_MINE]["shelf"], entries[GOLD_MINE]["group"]), ("buildings", "resources"))
		self.assertEqual((entries[HOUSE]["left"], entries[HOUSE]["group"]), (14, "houses"))
		self.assertEqual(entries[TOWER]["left"], 20)
		self.assertIsNone(entries[FIELD]["left"])
		self.assertNotIn(TREE, entries)
		self.assertNotIn(290, entries)	# for trolls
		self.assertFalse(any(entry["kind"]["unit"] for entry in entries.values()))
		for kind, shelf, group in ((38, "army", "infantry"), (41, "army", "archers"), (44, "army", "cavalry"), (48, "army", "siege"),
				(CASTLE, "defense", "castles"), (TOWER, "defense", "turrets"), (WONDER, "wonders", "wonders")):
			self.assertEqual((entries[kind]["shelf"], entries[kind]["group"]), (shelf, group), kind)
		for entry in entries.values():
			is_limited = get_item_from_id(entry["kind"]["id"])["category_id"] == "12" and entry["kind"]["id"] not in rules.ORC_BUILDINGS
			self.assertEqual(entry["shelf"] == "news", is_limited)

	def test_what_the_shop_says(self):
		catalog = self.client.get("/web/api/catalog?player=" + self.player).json
		entries = {entry["kind"]["id"]: entry for entry in catalog["entries"]}
		self.assertTrue(all(entry["info"]["text"] or entry["info"]["trains"] for entry in entries.values()))
		barracks = entries[38]
		self.assertEqual((barracks["xp"], barracks["info"]["text"], barracks["info"]["trains"]), (13, "", {"kind": 509, "facts": [
			{"fact": fact, "value": value} for fact, value in (("life", 40), ("attack", 8), ("range", 1), ("people", 1), ("interval", 35), ("speed", 3))]}))
		self.assertEqual(catalog["kinds"]["509"]["name"], "Spearman")
		self.assertEqual(entries[24]["info"]["note"], "Healers can restore the health of your units")
		self.assertEqual(entries[HOUSE]["info"]["facts"][0]["fact"], "people")
		castle = entries[CASTLE]["info"]
		self.assertEqual((castle["text"], [one["fact"] for one in castle["facts"]], castle["trains"] is None), ("Defensive structure", ["life", "attack", "range", "interval"], False))
		self.assertIn(catalog["limitedDays"], (1, 2))

	def test_levels(self):
		levels = [int(level["exp_required"]) for level in server.get_game_config()["levels"]]
		for level, start, following in ((1, 0, levels[1]), (2, levels[1], levels[2]), (100, levels[99], None)):
			self.town["level"] = level
			village = self.open()
			self.assertEqual((village["levelStart"], village["nextLevel"]), (start, following))
		self.put(HOUSE, 50, 50)
		self.assertEqual(self.done(self.on(HOUSE, 50, 50, "sell"))["status"]["levelStart"], levels[99])

	# move -------------------------------------------------------------------------------------------------------------
	def test_move(self):
		mine, soldier = self.put(GOLD_MINE, 50, 50, [PEASANT], time=77), self.put(SOLDIER, 41, 41)
		self.open()
		result = self.done(self.move((GOLD_MINE, 50, 50, 51, 50, 1), (SOLDIER, 41, 41, 10, 10, 4)))	# onto its own tiles
		self.assertEqual((mine, soldier), ([GOLD_MINE, 51, 50, 1, 77, 0, [PEASANT], {}], [SOLDIER, 10, 10, 4, 0, 0, [], {}]))
		self.assertEqual(result["changes"][1], {"type": "changed", "from": {"kind": SOLDIER, "x": 41, "y": 41},
			"item": {"kind": SOLDIER, "x": 10, "y": 10, "orientation": 4, "ready": None, "own": True, "enemy": False, "activity": None}})
		self.assertEqual(result["kinds"], {})

	def test_move_two_of_the_same(self):
		self.put(SOLDIER, 41, 41)
		self.put(SOLDIER, 41, 41)
		moves = ((SOLDIER, 41, 41, 42, 41, 0), (SOLDIER, 41, 41, 43, 41, 0))
		self.refused(self.move(*moves, (SOLDIER, 41, 41, 44, 41, 0)), "notFound")
		self.done(self.move(*moves))
		self.assertEqual([item[1] for item in self.town["items"][1:]], [42, 43])

	def test_swap(self):
		self.put(HOUSE, 50, 50)
		self.put(FIELD, 55, 50)
		self.done(self.move((HOUSE, 50, 50, 55, 50, 0), (FIELD, 55, 50, 50, 50, 0)))

	def test_move_refused(self):
		self.put(HOUSE, 50, 50)
		self.put(HOUSE, 55, 50)
		self.put(TREE, 58, 58)
		self.put(SOLDIER, 41, 50)
		self.put(311, 50, 58)	# belongs to trolls
		self.put_training(CASTLE, 57, 45, 508)
		self.refused(self.move((HOUSE, 49, 50, 51, 50, 0)), "notFound")
		self.refused(self.move((HOUSE, 50, 50, 54, 50, 0)), "occupied")
		self.refused(self.move((HOUSE, 50, 50, 58, 58, 0)), "occupied")	# tree
		self.refused(self.move((HOUSE, 50, 50, 42, 50, 0)), "occupied")	# unit
		self.refused(self.move((HOUSE, 50, 50, 40, 55, 0)), "outside")	# half of it
		self.refused(self.move((HOUSE, 50, 50, 50, 30, 0)), "outside")
		self.refused(self.move((HOUSE, 50, 50, -10 ** 30, 10 ** 30, 0)), "outside")
		self.refused(self.move((HOUSE, 50, 50, 52, 55, 9)), "notAllowed")
		self.refused(self.move((HOUSE, 50, 50, 52, 55, -1)), "notAllowed")
		self.refused(self.move((TREE, 58, 58, 57, 58, 0)), "notAllowed")
		self.refused(self.move((311, 50, 58, 52, 58, 0)), "notAllowed")
		self.refused(self.move((CASTLE, 57, 45, 57, 46, 0)), "notAllowed")	# trains a unit
		self.refused(self.move((SOLDIER, 41, 50, 50, 50, 0)), "occupied")
		self.refused(self.move((SOLDIER, 41, 50, 100, 50, 0)), "outside")
		self.refused(self.move((HOUSE, 50, 50, 52, 55, 0), (SOLDIER, 41, 50, 45, 45, 0)), "occupied")	# not even the first one
		self.refused(self.move((HOUSE, 50, 50, 50, 55, 0), (HOUSE, 55, 50, 51, 55, 0)), "occupied")	# each other

	def test_units_on_fields(self):
		self.put(FIELD, 50, 50)
		self.put(PEASANT, 41, 41)
		self.done(self.move((PEASANT, 41, 41, 50, 50, 0)))
		self.done(self.move((FIELD, 50, 50, 51, 50, 0)))	# who stands on it does not matter

	# collect ----------------------------------------------------------------------------------------------------------
	def test_collect_wonder(self):
		wonder = self.put(WONDER, 55, 55, time=self.time - 21600)
		result = self.done(self.on(WONDER, 55, 55, "collect"))
		self.assertEqual((self.town["coins"], self.town["xp"], wonder[4]), (100600, 5020, self.time))
		self.assertEqual(result["changes"][0]["item"]["ready"], self.time + 21600)
		self.assertEqual(result["status"]["resources"]["gold"], 100600)
		self.refused(self.on(WONDER, 55, 55, "collect"), "notReady")
		self.time += 21599
		self.refused(self.on(WONDER, 55, 55, "collect"), "notReady")
		self.time += 1
		self.done(self.on(WONDER, 55, 55, "collect"))

	def test_collect_mine_with_workers(self):
		for hours, workers, amount in ((1, 1, 100), (2, 2, 240), (3, 1, 400), (4, 2, 720), (4, 5, 720)):	# room for 2
			with self.subTest(hours=hours, workers=workers):
				mine, coins = self.put(GOLD_MINE, 50, 50, [PEASANT] * workers, cp=hours), self.town["coins"]
				result = self.done(self.on(GOLD_MINE, 50, 50, "collect"))
				self.assertEqual(self.town["coins"], coins + amount)
				self.assertEqual((mine[7], mine[6]), ({}, [PEASANT] * workers))
				self.assertIsNone(result["changes"][0]["item"]["ready"])	# the hours have to be chosen again
				self.refused(self.on(GOLD_MINE, 50, 50, "collect"), "notAllowed")
				self.town["items"].remove(mine)

	def test_collect_field(self):
		self.put(FIELD, 50, 50, [PEASANT], time=self.time - 32)
		self.refused(self.on(FIELD, 50, 50, "collect"), "notReady")	# 32.4 seconds
		self.time += 1
		self.town["wood"] = 4
		sessions.save_session(self.player)
		self.refused(self.on(FIELD, 50, 50, "collect"), "notEnough", "wood")
		self.town["wood"] = 5
		self.done(self.on(FIELD, 50, 50, "collect"))
		self.assertEqual((self.town["wood"], self.town["food"]), (0, 100015))

	def test_collect_ranch_uses_up_an_animal(self):
		ranch = self.put(SHEEP_RANCH, 50, 50, [SHEEP] * 3)
		self.done(self.on(SHEEP_RANCH, 50, 50, "collect"))
		self.assertEqual((self.town["food"], ranch[6]), (100140, [SHEEP] * 2))

	def test_collect_not_allowed(self):
		self.put(HOUSE, 50, 50)
		self.put(FIELD, 55, 50)	# nobody works there
		self.put(TEMPLE, 55, 55, si=["0"])	# needs helpers
		self.put(ROUND_TABLE, 50, 55)
		self.put(TREE, 58, 58, [PEASANT])
		self.put(GOLD_MINE, 58, 45, [PEASANT], cp=9)
		self.assertEqual({item["ready"] for item in self.open()["items"]}, {None})
		for item in self.town["items"]:
			self.refused(self.on(*item[:3], "collect"), "notAllowed")
		self.refused(self.on(HOUSE, 51, 50, "collect"), "notFound")

	# build ------------------------------------------------------------------------------------------------------------
	def test_build(self):
		data = get_item_from_id(HOUSE)
		result = self.done(self.build(HOUSE, 50, 50, 1))
		self.assertEqual(self.town["items"][-1], [HOUSE, 50, 50, 1, self.time, 0, [], {}])
		self.assertEqual((self.town["wood"], self.town["xp"]), (100000 - int(data["cost"]), 5000 + int(data["xp"])))
		self.assertEqual(result["changes"], [{"type": "added", "item": {"kind": HOUSE, "x": 50, "y": 50, "orientation": 1, "ready": None, "own": True, "enemy": False, "activity": None}}])
		self.assertEqual(result["kinds"][str(HOUSE)]["name"], data["name"])
		self.assertEqual(self.town["level"], 20)

	def test_build_with_helpers(self):
		self.done(self.build(STONE_MINE, 50, 50))
		self.assertIn("si", self.town["items"][-1][7])	# the same as cmd_buy

	def test_build_refused(self):
		self.put(TREE, 58, 58)
		self.put(SOLDIER, 41, 50)
		self.refused(self.build(HOUSE, 45, 45), "occupied")
		self.refused(self.build(HOUSE, 58, 58), "occupied")
		self.refused(self.build(HOUSE, 42, 50), "occupied")
		self.refused(self.build(HOUSE, 40, 55), "outside")
		self.refused(self.build(HOUSE, 50, 70), "outside")
		self.refused(self.build(HOUSE, 50, 50, 2), "notAllowed")
		for kind in (TREE, SOLDIER, TOWN_HALL, 290, 99999, -1):
			self.refused(self.build(kind, 50, 50), "notAllowed")
		self.town.update(level=1, wood=0)
		sessions.save_session(self.player)
		self.refused(self.build(GOLD_MINE, 50, 50), "level")
		self.refused(self.build(HOUSE, 50, 50), "notEnough", "wood")
		self.save["privateState"]["unlockedEarlyBuildings"] = {str(GOLD_MINE): 1}
		sessions.save_session(self.player)
		self.refused(self.build(GOLD_MINE, 50, 50), "notEnough", "wood")

	def test_limits(self):
		self.put(GOLD_MINE, 50, 50)
		self.refused(self.build(GOLD_MINE, 55, 55), "limit")
		self.town["items"] = self.town["items"][:1] + [[HOUSE, 90, 90, 0, 0, 0, [], {}] for _ in range(14)]
		sessions.save_session(self.player)
		self.refused(self.build(HOUSE, 55, 55), "limit")
		self.town["items"][:] = self.town["items"][:1]
		for i in range(10):
			self.done(self.build(TOWER, 41 + i, 58))
		self.refused(self.build(TOWER, 56, 55), "limit")	# too many on this piece of land
		self.done(self.build(TOWER, 70, 55))
		self.refused(self.move((TOWER, 70, 55, 56, 55, 0)), "limit")

	# sell -------------------------------------------------------------------------------------------------------------
	def test_sell(self):
		self.put(HOUSE, 50, 50)
		result = self.done(self.on(HOUSE, 50, 50, "sell"))
		self.assertEqual(self.town["wood"], 100000 + int(get_item_from_id(HOUSE)["cost"]) // 20)
		self.assertEqual(result["changes"], [{"type": "removed", "item": {"kind": HOUSE, "x": 50, "y": 50}}])
		self.assertEqual(len(self.town["items"]), 1)
		self.put(WONDER, 55, 55)	# paid with cash
		self.done(self.on(WONDER, 55, 55, "sell"))
		self.assertEqual(self.save["playerInfo"]["cash"], 100)

	def test_sell_refused(self):
		self.put(SOLDIER, 41, 41)
		self.put(TREE, 58, 58)
		self.put_training(CASTLE, 57, 45, 508)
		self.put(HOUSE, 10, 10)	# not on the land of the player
		for item in self.town["items"]:
			self.refused(self.on(*item[:3], "sell"), "notAllowed")
		self.refused(self.on(HOUSE, 50, 50, "sell"), "notFound")

	# work -------------------------------------------------------------------------------------------------------------
	def enter(self, target, *units):
		return {"type": "enter", "target": dict(zip(("kind", "x", "y"), target)), "units": [dict(zip(("kind", "x", "y"), unit)) for unit in units]}

	def leave(self, kind, x, y, unit=None):
		return {**self.on(kind, x, y, "leave"), "kind": unit}

	def test_work_in_mine(self):
		mine = self.put(GOLD_MINE, 50, 50)
		for x in (41, 42, 43):
			self.put(PEASANT, x, 41)
		self.put(SOLDIER, 44, 41)
		self.refused(self.enter((GOLD_MINE, 50, 50), (SOLDIER, 44, 41)), "notAllowed")
		self.refused(self.enter((GOLD_MINE, 50, 50), (PEASANT, 47, 41)), "notFound")
		self.refused(self.enter((GOLD_MINE, 50, 50), (PEASANT, 41, 41), (PEASANT, 41, 41)), "notFound")
		self.refused(self.enter((TOWN_HALL, 45, 45), (PEASANT, 41, 41)), "notAllowed")
		self.refused({**self.on(GOLD_MINE, 50, 50, "hours"), "choice": 1}, "notAllowed")	# nobody is there
		self.refused(self.leave(GOLD_MINE, 50, 50), "notFound")
		result = self.done(self.enter((GOLD_MINE, 50, 50), *((PEASANT, x, 41) for x in (41, 42, 43))))	# as many as fit
		self.assertEqual([change["type"] for change in result["changes"]], ["removed", "removed", "changed"])
		self.assertEqual((mine[6], mine[4]), ([PEASANT] * 2, self.time))
		self.assertEqual([len(result["changes"][2]["item"]["activity"][name]) for name in ("inside", "hours")], [2, 4])
		self.assertEqual(result["status"]["population"], {"used": 3 + 2, "limit": 5})
		self.refused(self.enter((GOLD_MINE, 50, 50), (PEASANT, 43, 41)), "full")
		self.refused({**self.on(GOLD_MINE, 50, 50, "hours"), "choice": 5}, "notAllowed")
		self.time += 10
		result = self.done({**self.on(GOLD_MINE, 50, 50, "hours"), "choice": 1})
		self.assertEqual(result["changes"][0]["item"]["ready"], self.time + 300)
		self.refused({**self.on(GOLD_MINE, 50, 50, "hours"), "choice": 2}, "notAllowed")
		self.time += 300
		self.done(self.leave(GOLD_MINE, 50, 50, PEASANT))	# the other one goes on
		self.assertEqual(mine[7], {"cp": 1})
		coins = self.town["coins"]
		self.assertIsNotNone(self.done(self.on(GOLD_MINE, 50, 50, "collect"))["changes"][0]["item"]["activity"]["hours"])
		self.assertEqual(self.town["coins"], coins + 100)
		self.done({**self.on(GOLD_MINE, 50, 50, "hours"), "choice": 1})
		result = self.done(self.leave(GOLD_MINE, 50, 50))
		self.assertEqual((mine[6], mine[7], result["changes"][-1]["item"]["ready"]), ([], {}, None))
		self.assertEqual(len({(item[1], item[2]) for item in self.town["items"] if item[0] == PEASANT}), 3)

	def test_time_starts_with_the_first_worker(self):
		field = self.put(FIELD, 50, 50)
		self.put(PEASANT, 41, 41)
		result = self.done(self.enter((FIELD, 50, 50), (PEASANT, 41, 41)))
		self.assertEqual((field[4], result["changes"][1]["item"]["ready"]), (self.time, self.time + 33))

	def test_harvest(self):
		self.put(TREE, 58, 58)
		for x in range(41, 47):
			self.put(PEASANT, x, 41)
		self.put(SOLDIER, 48, 41)
		self.refused(self.enter((TREE, 58, 58), (SOLDIER, 48, 41)), "notAllowed")
		self.refused(self.on(TREE, 58, 58, "collect"), "notAllowed")
		result = self.done(self.enter((TREE, 58, 58), (PEASANT, 41, 41)))
		self.assertEqual(result["changes"], [{"type": "removed", "item": {"kind": PEASANT, "x": 41, "y": 41}},
			{"type": "changed", "from": {"kind": TREE, "x": 58, "y": 58}, "item": {"kind": TREE, "x": 58, "y": 58, "orientation": 0,
				"ready": self.time + 4, "own": False, "enemy": False, "activity": self.activity(inside=[PEASANT], capacity=4, amount=20, started=self.time)}}])
		self.assertEqual([item[6] for item in self.town["items"]], [[]] * 9)	# Flash would lose them there
		self.assertEqual(result["status"]["population"]["used"], 6 + 2)
		self.refused(self.move((PEASANT, 41, 41, 42, 42, 0)), "notFound")
		self.time += 1
		result = self.done(self.enter((TREE, 58, 58), *((PEASANT, x, 41) for x in range(42, 47))))
		self.assertEqual((len(result["changes"]), result["changes"][-1]["item"]["ready"]), (4, self.time + 3))
		self.refused(self.enter((TREE, 58, 58), (PEASANT, 45, 41)), "full")
		self.assertEqual(len(self.done(self.leave(TREE, 58, 58, PEASANT))["changes"]), 2)
		self.time += 2
		self.refused(self.on(TREE, 58, 58, "collect"), "notReady")
		self.time += 1
		result = self.done(self.on(TREE, 58, 58, "collect"))
		self.assertEqual([change["type"] for change in result["changes"]], ["removed"] + ["added"] * 3)
		self.assertEqual((self.town["wood"], self.town["xp"]), (100000 + 28, 5001))
		self.assertEqual(sum(item[0] == PEASANT for item in self.town["items"]), 6)
		self.refused(self.on(TREE, 58, 58, "collect"), "notFound")

	def test_harvest_when_a_building_is_put_on_the_workers(self):
		self.put(TREE, 58, 58)
		self.put(PEASANT, 41, 41)
		self.done(self.enter((TREE, 58, 58), (PEASANT, 41, 41)))
		peasant = next(item for item in self.town["items"] if item[0] == PEASANT)
		self.done(self.build(HOUSE, peasant[1], peasant[2]))
		self.time += 4
		result = self.done(self.on(TREE, 58, 58, "collect"))
		house, place = self.town["items"][-1], result["changes"][1]["item"]
		self.assertFalse(house[1] - 1 <= place["x"] <= house[1] and house[2] - 1 <= place["y"] <= house[2])

	def test_gold_and_stone_come_back(self):
		for kind, regenerating, first, resource, amount in ((73, 80, 73, "coins", 30), (69, 81, 69, "stone", 10)):
			with self.subTest(kind=kind):
				self.town.update(level=20)
				self.put(kind, 58, 58)
				self.put(PEASANT, 41, 41)
				before = self.town[resource]
				self.done(self.enter((kind, 58, 58), (PEASANT, 41, 41)))
				self.time += 6
				self.refused(self.on(kind, 58, 58, "collect"), "notReady")
				self.time += 1
				self.done(self.on(kind, 58, 58, "collect"))
				self.assertEqual(self.town[resource], before + amount)
				self.assertEqual([item[0] for item in self.town["items"] if item[1:3] == [58, 58]], [regenerating])
				self.time += 10799
				self.assertIn(regenerating, [item["kind"] for item in self.open()["items"]])
				self.time += 1
				kinds = [item["kind"] for item in self.open()["items"] if (item["x"], item["y"]) == (58, 58)]
				self.assertTrue(len(kinds) == 1 and first <= kinds[0] < first + 4)
				self.assertEqual(self.disk(), json.loads(json.dumps(self.save)))
				self.town["items"][:] = self.town["items"][:1]

	def test_academy_makes_harvest_faster(self):
		self.put(223, 50, 50)
		self.put(TREE, 58, 58)
		self.put(PEASANT, 41, 41)
		result = self.done(self.enter((TREE, 58, 58), (PEASANT, 41, 41)))
		self.assertEqual(result["changes"][-1]["item"]["ready"], self.time + 1)

	def test_harvest_ends_when_the_village_is_opened_again(self):
		self.put(TREE, 58, 58)
		self.put(PEASANT, 41, 41)
		self.done(self.enter((TREE, 58, 58), (PEASANT, 41, 41)))
		items = {item["kind"]: item for item in self.open()["items"]}
		self.assertIsNone(items[TREE]["activity"])
		self.assertIn(PEASANT, items)

	def test_failing_save_while_harvesting(self):
		self.put(TREE, 58, 58)
		self.put(PEASANT, 41, 41)
		self.written()
		memory, enter = copy.deepcopy(self.save), self.enter((TREE, 58, 58), (PEASANT, 41, 41))
		with mock.patch("storage.os.fsync", side_effect=OSError("disk full")):
			self.assertEqual(self.post(enter).status_code, 503)
		self.assertEqual(self.save, memory)
		self.done(enter)
		self.time += 4
		with mock.patch("storage.os.fsync", side_effect=OSError("disk full")):
			self.assertEqual(self.post(self.on(TREE, 58, 58, "collect")).status_code, 503)
		self.done(self.on(TREE, 58, 58, "collect"))

	def test_helpers(self):
		self.put(MARKET, 55, 55, si=[])
		self.put(STONE_MINE, 50, 50, si=[])
		self.put(PEASANT, 41, 41)
		self.written()
		names = len(next(item for item in self.open()["items"] if item["kind"] == STONE_MINE)["activity"]["helpers"]["names"])
		for command in (self.enter((STONE_MINE, 50, 50), (PEASANT, 41, 41)), self.on(STONE_MINE, 50, 50, "store")):
			self.refused(command, "notAllowed")
		price = next(si for si in server.game_config()["social_items"] if si["id"] == STONE_MINE)["worker_cost"]
		for number in range(1, names + 1):
			activity = self.done(self.on(STONE_MINE, 50, 50, "hire"))["changes"][0]["item"]["activity"]
			self.assertEqual(activity["helpers"] and activity["helpers"]["hired"], number if number < names else None)
		self.assertEqual(self.save["playerInfo"]["cash"], 100 - names * int(price))
		self.refused(self.on(STONE_MINE, 50, 50, "hire"), "notAllowed")
		self.done(self.enter((STONE_MINE, 50, 50), (PEASANT, 41, 41)))
		self.save["playerInfo"]["cash"] = 0
		self.written()
		self.refused(self.on(MARKET, 55, 55, "hire"), "notEnough", "cash")
		self.put(ROUND_TABLE, 50, 58, si=[])
		self.refused(self.on(ROUND_TABLE, 50, 58, "hire"), "notAllowed")

	# training ---------------------------------------------------------------------------------------------------------
	def test_training(self):
		barracks = self.put(BARRACKS, 55, 55)
		for x in (90, 92, 94):
			self.put(HOUSE, x // 2, 57)
		train, unit = self.on(BARRACKS, 55, 55, "train"), get_item_from_id(SOLDIER)
		result = self.done(train)
		item = result["changes"][0]["item"]
		self.assertEqual((item["own"], item["activity"]["training"]), (False,
			{"kind": SOLDIER, "count": 1, "limit": 5, "started": self.time, "ready": self.time + 5, "speedUp": {"resource": "cash", "amount": 1}}))
		self.assertEqual((self.town["coins"], self.town["food"]), (100000 - 75, 100000 - 150))
		self.assertEqual(result["status"]["training"][str(SOLDIER)], {"prices": [{"resource": "gold", "amount": 75}, {"resource": "food", "amount": 150}], "seconds": 5, "population": 2})
		self.time += 2
		self.done(train)
		self.assertEqual(self.done(train)["status"]["population"]["used"], 6)
		for command in (self.on(BARRACKS, 55, 55, "sell"), self.on(BARRACKS, 55, 55, "store"), self.on(BARRACKS, 55, 55, "upgrade"), self.move((BARRACKS, 55, 55, 56, 55, 0))):
			self.refused(command, "notAllowed")
		self.done(self.on(BARRACKS, 55, 55, "cancelTraining"))
		self.assertEqual((self.town["coins"], self.town["food"]), (100000 - 150, 100000 - 300))
		self.refused(self.on(BARRACKS, 55, 55, "finishTraining"), "notReady")
		self.time += 3
		result = self.done(self.on(BARRACKS, 55, 55, "finishTraining"))
		self.assertEqual([change["type"] for change in result["changes"]], ["added", "changed"])
		training = result["changes"][1]["item"]["activity"]["training"]
		self.assertEqual((training["count"], training["started"], self.town["xp"]), (1, self.time, 5008))
		self.assertIn(SOLDIER, self.save["privateState"]["boughtUnits"])
		self.done(train)
		result = self.done(self.on(BARRACKS, 55, 55, "speedUp"))	# all of them
		self.assertEqual([change["type"] for change in result["changes"]], ["added", "added", "changed"])
		self.assertEqual((self.save["playerInfo"]["cash"], barracks[7], self.save["privateState"]["barracksQueues"]), (99, {}, {}))
		self.assertTrue(result["changes"][-1]["item"]["own"])
		self.assertEqual(len({(item[1], item[2]) for item in self.town["items"] if item[0] == SOLDIER}), 3)
		for name in ("cancelTraining", "speedUp", "finishTraining"):
			self.refused(self.on(BARRACKS, 55, 55, name), "notAllowed")

	def test_training_costs_the_same_as_in_flash(self):
		self.put_training(BARRACKS, 55, 55, SOLDIER)
		self.done(self.on(BARRACKS, 55, 55, "cancelTraining"))
		self.assertEqual(self.town["coins"], 100007)	# what was paid

	def test_training_villagers_costs_only_food(self):
		self.done(self.on(TOWN_HALL, 45, 45, "train"))
		self.assertEqual((self.town["coins"], self.town["food"]), (100000, 99950))

	def test_training_refused(self):
		self.put(BARRACKS, 55, 55)
		self.put(HOUSE, 50, 50)
		train = self.on(BARRACKS, 55, 55, "train")
		self.refused(self.on(HOUSE, 50, 50, "train"), "notAllowed")
		self.done(train)
		self.done(train)
		self.done(train)
		self.done(train)	# 8 of 8
		self.refused(train, "population")
		self.put(HOUSE, 50, 55)
		self.put(HOUSE, 50, 58)
		self.done(train)
		self.refused(train, "full")
		self.put(HEALERS, 57, 45)
		for i in range(5):
			self.put(HEALER, 41 + i, 41)
		for y in range(48, 60, 2):
			self.put(HOUSE, 78, y)
		self.refused(self.on(HEALERS, 57, 45, "train"), "limit")
		self.town["items"].pop(0)
		self.town["food"] = 0
		self.put(CASTLE, 70, 45)
		self.written()
		self.refused(self.on(CASTLE, 70, 45, "train"), "notEnough", "food")

	# upgrade ----------------------------------------------------------------------------------------------------------
	def test_upgrade_with_workers_inside(self):
		field = self.put(FIELD, 50, 50, [PEASANT], time=5)
		field[3] = 1
		kinds = self.open()["kinds"]
		kind = kinds[str(FIELD)]["upgrade"]
		self.assertIn(str(kind["kind"]), kinds)	# for its picture
		self.assertEqual((kind["kind"], kind["price"], kind["level"]), (8, {"resource": "wood", "amount": 120 - 3}, 9))
		result = self.done(self.on(FIELD, 50, 50, "upgrade"))
		self.assertEqual(len(result["changes"]), 1)
		change = result["changes"][0]
		self.assertEqual((change["type"], change["from"], change["item"]["kind"]), ("changed", {"kind": FIELD, "x": 50, "y": 50}, 8))
		self.assertEqual(self.town["items"][-1], [8, 50, 50, 1, self.time, 0, [PEASANT], {}])
		self.assertEqual((self.town["wood"], self.town["xp"]), (100000 - 117, 5000 + int(get_item_from_id(8)["xp"])))

	def test_upgrade_refused(self):
		self.put(HOUSE, 50, 50)
		self.put(GOLD_MINE, 55, 50)
		self.put(TEMPLE, 55, 55, si=[])
		self.refused(self.on(GOLD_MINE, 55, 50, "upgrade"), "notAllowed")
		self.refused(self.on(TEMPLE, 55, 55, "upgrade"), "notAllowed")
		self.town["wood"] = 57
		self.written()
		self.refused(self.on(HOUSE, 50, 50, "upgrade"), "notEnough", "wood")
		self.town.update(level=6, wood=1000)
		self.written()
		self.refused(self.on(HOUSE, 50, 50, "upgrade"), "level")

	# land, storage and market -----------------------------------------------------------------------------------------
	def test_buy_land(self):
		offer = self.open()["landOffer"]
		self.assertEqual([piece["id"] for piece in offer["pieces"]], [7, 8, 9, 12, 17, 18, 19])
		buy = lambda number, resource: {"type": "buyLand", "id": number, "resource": resource}
		for number, resource in ((13, "cash"), (1, "cash"), (8, "wood"), (99, "cash")):
			self.refused(buy(number, resource), "notAllowed")
		result = self.done(buy(8, "cash"))
		self.assertEqual((self.town["expansions"], self.save["playerInfo"]["cash"]), ([13, 14, 8], 75))
		self.assertIn({"x": 40, "y": 20, "width": 20, "height": 20}, result["status"]["land"])
		with mock.patch("sessions.neighbors", lambda user: [{"name": "Best Empire"}] + [{"name": "x"}] * 4):
			self.refused(buy(9, "gold"), "notAllowed")
		with mock.patch("sessions.neighbors", lambda user: [{"name": "x"}] * 5):
			self.done(buy(9, "gold"))
		self.assertEqual(self.town["coins"], 20000)
		self.save["playerInfo"]["cash"] = 0
		self.written()
		self.refused(buy(12, "cash"), "notEnough", "cash")

	def test_storage(self):
		self.put(GOLD_MINE, 50, 50, [PEASANT], cp=1)
		self.put(SOLDIER, 41, 41)
		self.town["store"] = {}
		self.refused(self.on(SOLDIER, 41, 41, "store"), "notAllowed")
		self.refused(self.on(TOWN_HALL, 45, 45, "store"), "notAllowed")
		result = self.done(self.on(GOLD_MINE, 50, 50, "store"))
		self.assertEqual([change["type"] for change in result["changes"]], ["removed", "added"])
		self.assertEqual(result["status"]["storage"], [{"kind": GOLD_MINE, "count": 1, "sell": {"resource": "wood", "amount": 5}}])
		place = {"type": "placeStored", "kind": GOLD_MINE, "x": 55, "y": 55, "orientation": 0}
		self.refused({**place, "x": 45, "y": 45}, "occupied")
		self.refused({**place, "x": 10}, "outside")
		self.refused({**place, "kind": HOUSE}, "notFound")
		self.done(place)
		self.assertEqual((self.town["store"], self.town["wood"], self.town["xp"]), ({}, 100000, 5000))
		self.town["store"] = {str(GOLD_MINE): 1, str(SOLDIER): 2, str(WONDER): 1}
		self.written()
		self.refused(place, "limit")
		unit = {**place, "kind": SOLDIER}
		self.refused(unit, "occupied")
		self.done({**unit, "x": 58, "y": 58})
		self.refused({**unit, "x": 57, "y": 58}, "population")
		self.done({"type": "sellStored", "kind": GOLD_MINE})
		self.assertEqual((self.town["wood"], self.town["store"]), (100005, {str(SOLDIER): 1, str(WONDER): 1}))
		self.refused({"type": "sellStored", "kind": GOLD_MINE}, "notFound")
		self.done({"type": "sellStored", "kind": WONDER})
		self.assertEqual(self.save["playerInfo"]["cash"], 100)

	def test_unit_storage(self):
		self.town["store"] = {}
		self.put(WAREHOUSE, 55, 55)
		self.put(SOLDIER, 41, 41)
		self.put(SOLDIER, 42, 41)
		take = {"type": "takeUnit", "kind": SOLDIER}
		self.refused(take, "notFound")
		result = self.done(self.enter((WAREHOUSE, 55, 55), (SOLDIER, 41, 41), (SOLDIER, 42, 41)))
		self.assertEqual(result["status"]["unitStorage"], {"units": [{"kind": SOLDIER, "count": 2, "sell": None}], "capacity": 50, "enlarge": {"resource": "cash", "amount": 2}})
		self.assertEqual(result["changes"][-1]["item"]["activity"]["inside"], [SOLDIER] * 2)
		self.assertEqual(result["status"]["population"]["used"], 0)
		self.done(take)
		for x in (41, 43):
			self.put(SOLDIER, x, 42)
		self.refused(take, "population")
		self.done(self.on(WAREHOUSE, 55, 55, "store"))
		self.assertEqual((self.town["store"], self.town["warehousedUnits"]), ({str(WAREHOUSE): 1, str(SOLDIER): 1}, {}))

	def test_market(self):
		trade = lambda resource, buy: {"type": "trade", "resource": resource, "buy": buy}
		self.refused(trade("wood", True), "notAllowed")
		self.put(MARKET, 55, 55)
		self.town.update(numTradesDone=20, timestampLastTrade=self.time - 72000, resourcesTraded={"w": 9})
		market = self.open()["market"]
		self.assertEqual(market, {"amount": 100, "left": 20, "until": None, "offers": [{"resource": "wood", "buy": 100, "sell": 75},
			{"resource": "stone", "buy": 150, "sell": 113}, {"resource": "food", "buy": 100, "sell": 75}]})
		result = self.done(trade("wood", True))
		self.assertEqual((self.town["coins"], self.town["wood"]), (99900, 100100))
		market = result["status"]["market"]
		self.assertEqual((market["left"], market["until"], market["offers"][0]["buy"]), (19, self.time + 72000, 102))
		self.done(trade("wood", False))
		self.assertEqual((self.town["coins"], self.town["wood"]), (99977, 100000))
		self.refused(trade("cash", True), "notAllowed")
		self.town["food"] = 99
		self.written()
		self.refused(trade("food", False), "notEnough", "food")
		self.time += 100
		for _ in range(18):
			self.done(trade("stone", False))
		self.refused(trade("stone", False), "limit")
		self.time += 72000 - 100
		self.done(trade("stone", False))

	# levels -----------------------------------------------------------------------------------------------------------
	def test_level_up_once(self):
		self.town.update(level=1, xp=28, wood=100, coins=0)
		result = self.done(self.build(HOUSE, 50, 50))
		self.assertEqual([(level["level"], level["name"], level["reward"]) for level in result["levels"]], [(2, "Servant", {"resource": "wood", "amount": 50})])
		self.assertEqual((self.town["level"], self.town["wood"], result["status"]["resources"]["wood"]), (2, 120, 120))
		self.assertTrue(all(str(kind) in result["kinds"] for kind in result["levels"][0]["unlocked"]))
		self.assertEqual(self.done(self.move((HOUSE, 50, 50, 51, 50, 0)))["levels"], [])

	def test_several_levels(self):
		self.town.update(level=13, xp=7100, store={})	# too much already
		result = self.done(self.move((TOWN_HALL, 45, 45, 46, 45, 0)))
		self.assertEqual([level["level"] for level in result["levels"]], [14, 15, 16])
		self.assertEqual((self.save["playerInfo"]["cash"], self.town["store"]), (103, {"416": 1, str(MIXER): 1}))
		self.town.update(level=35, xp=int(server.game_config()["levels"][35]["exp_required"]))
		mana = self.save["privateState"]["mana"]
		self.done(self.move((TOWN_HALL, 46, 45, 45, 45, 0)))
		self.assertEqual((self.town["level"], self.save["privateState"]["mana"]), (36, mana + 2))

	def test_kinds_are_sent_once(self):
		self.assertIn(str(HOUSE), self.done(self.build(HOUSE, 50, 50))["kinds"])
		self.assertEqual(self.done(self.build(HOUSE, 55, 50))["kinds"], {})
		self.assertIn(str(SOLDIER), self.done(self.build(BARRACKS, 55, 55))["kinds"])	# what it trains

	def test_malformed_new_commands(self):
		item = {"kind": HOUSE, "x": 1, "y": 1}
		for command in ({"type": "enter", "units": [], "target": item}, {"type": "enter", "units": [1], "target": item}, {"type": "leave", "item": item},
				{"type": "leave", "item": item, "kind": "1"}, {"type": "hours", "item": item, "choice": True}, {"type": "hire"}, {"type": "train", "item": 5},
				{"type": "buyLand", "id": 8, "resource": 5}, {"type": "placeStored", "kind": 1, "x": 1.5, "y": 1, "orientation": 0},
				{"type": "sellStored", "kind": None}, {"type": "takeUnit"}, {"type": "trade", "resource": "wood", "buy": 1}):
			with self.subTest(command=command):
				self.assertEqual(self.post(command).status_code, 400)

	def test_large_village_is_fast(self):
		kinds = [item for item in server.game_config()["items"] if int(item["id"]) != TOWN_HALL]
		units = [int(item["id"]) for item in kinds if item["type"] == "u"]
		for i in range(1000):
			self.put(HOUSE if i % 3 else units[i % len(units)], 60 + i % 20, 40 + i // 60)
		self.town["store"] = {item["id"]: 1 for item in kinds[:300]}
		self.written()
		self.open()
		start = time.perf_counter()
		for i in range(10):
			self.done(self.move((TOWN_HALL, 45 + i % 2, 45, 46 - i % 2, 45, 0)))
		self.assertLess((time.perf_counter() - start) / 10, 0.5)	# much less, but other programs may be running

	# sessions ---------------------------------------------------------------------------------------------------------
	def test_last_one_controls(self):
		self.put(HOUSE, 50, 50)
		old = self.session
		self.open()
		self.assertNotEqual(self.session, old)
		command = self.on(HOUSE, 50, 50, "sell")
		for session in (old, "", "\ud800", "x" * 5000):
			self.assertEqual(self.post(command, session=session).json, {"ok": False, "time": self.time, "reason": "takenOver"})
		self.assertEqual(self.post(command, player="nobody").json["reason"], "takenOver")
		self.done(command)

	def test_flash_takes_over(self):
		self.client.post("/", data={"USERID": self.player, "GAMEVERSION": VERSION, "RUNNER": "FLASH"})
		data = {"ts": 0, "first_number": 0, "accessToken": "", "tries": 1, "publishActions": 0, "commands": [{"cmd": "sell", "args": [50, 50, HOUSE, 0, 0, ""]}]}
		shared = {"USERID": self.player, "user_key": "", "language": "en", "client_id": 0}
		for page, form in (("get_player_info.php", shared), ("command.php", {**shared, "data": "0" * 64 + ";" + json.dumps(data)})):
			with self.subTest(page):
				self.town["items"][1:] = []
				self.put(HOUSE, 50, 50)
				self.open()
				self.done(self.move((HOUSE, 50, 50, 51, 50, 0)))
				self.done(self.move((HOUSE, 51, 50, 50, 50, 0)))
				self.assertEqual(self.client.post(FLASH + page, data=form).status_code, 200)
				self.refused(self.move((HOUSE, 50, 50, 51, 50, 0)), "takenOver")
		self.assertEqual(len(self.town["items"]), 1)	# the Flash client sold it

	def test_flash_works_with_the_save(self):
		"""The old functions read and change what the web client wrote."""
		self.done(self.build(HOUSE, 50, 50))
		sessions.reload_saves()
		town = sessions.session(self.player)["maps"][0]
		self.assertEqual(town["items"], self.town["items"])
		self.assertEqual(server.map_get_item(town, 50, 50, HOUSE), [town["items"][-1]])
		self.assertEqual(server.get_player_info(self.player, self.player)["map"], town)

	def test_numbers(self):
		self.put(HOUSE, 50, 50)
		self.put(HOUSE, 50, 50)
		command, wood = self.on(HOUSE, 50, 50, "sell"), self.town["wood"]
		for number in (0, 2, -1):
			self.assertEqual(self.post(command, number=number).status_code, 400)
		self.assertEqual(self.post({"type": "nothing"}).status_code, 400)	# does not use up the number
		first = self.post(command)
		self.assertTrue(first.json["ok"])
		self.time += 5
		self.assertEqual(self.post(command).json, first.json)
		self.assertEqual((len(self.town["items"]), self.town["wood"]), (2, wood + int(get_item_from_id(HOUSE)["cost"]) // 20))
		self.number = 1
		self.refused(self.on(HOUSE, 1, 1, "sell"), "notFound")	# uses it up
		self.assertEqual(self.post(command, number=2).json["reason"], "notFound")
		self.assertEqual(self.post(command, number=1).status_code, 400)
		self.done(command)
		self.open()
		self.assertEqual(self.post(command, number=4).status_code, 400)
		self.refused(command, "notFound")

	def at_the_same_time(self, bodies):
		barrier, answers = threading.Barrier(len(bodies)), []
		def send(body):
			client = server.app.test_client()
			barrier.wait()
			answers.append(client.post("/web/api/command", json=body))
		threads = [threading.Thread(target=send, args=(body,)) for body in bodies]
		for thread in threads:
			thread.start()
		for thread in threads:
			thread.join()
		return answers

	def test_the_same_request_twice_at_the_same_time(self):
		self.put(HOUSE, 50, 50)
		self.put(HOUSE, 50, 50)
		body = {"player": self.player, "session": self.session, "number": 1, "command": self.on(HOUSE, 50, 50, "sell")}
		answers = self.at_the_same_time([body] * 2)
		self.assertTrue(answers[0].json["ok"])
		self.assertEqual(answers[0].json, answers[1].json)
		self.assertEqual(len(self.town["items"]), 2)

	# what comes back --------------------------------------------------------------------------------------------------
	def come(self, count=1):
		"""Opens the village `count` times, with everything that comes while the player is away."""
		with mock.patch("api.arrivals.arrive", self.arrive):
			for _ in range(count):
				village = self.open()
		return village

	def number_of(self, *kinds):
		return sum(item[0] in kinds for item in self.town["items"])

	def test_arrivals(self):
		self.town.update(timestampLastTreasure=self.time)	# no quest now
		for x in range(42, 60, 2):
			self.put(SOLDIER, x, 40)	# at the edge of the own land
			self.put(HOUSE, x, 59)
		own = [item for item in self.town["items"]]
		self.come()
		first = [list(item[:3]) for item in self.town["items"]]
		self.assertEqual(self.disk()["maps"][0]["items"], self.town["items"])
		trees, animals = self.number_of(19, 20, 21), [self.number_of(kind) for kind in (SHEEP, COW, HORSE)]
		self.assertTrue(10 * 16 + 100 <= trees <= 10 * 19 + 100, trees)
		self.assertEqual(animals, [7, 7, 6])
		enemies = [item for item in self.town["items"] if item[0] in (*range(525, 532), 547)]
		self.assertTrue(6 * 3 <= len(enemies) <= 6 * 4)
		self.assertTrue(all(not (20 <= item[1] < 80 and 20 <= item[2] < 80) for item in enemies))
		taken = set()
		for item in self.town["items"][len(own):]:
			tile = (item[1], item[2])
			self.assertFalse(40 <= tile[0] < 80 and 40 <= tile[1] < 60, tile)	# own land
			self.assertNotIn(tile, taken)
			taken.add(tile)
			for other in own:
				size = int(get_item_from_id(other[0])["width"])
				self.assertFalse(other[1] - size <= tile[0] <= other[1] + 1 and other[2] - size <= tile[1] <= other[2] + 1, (tile, other))

		self.come(8)	# groups have different sizes, so one more can be needed
		self.assertEqual([item[:3] for item in self.town["items"][:len(own) + trees]], first[:len(own) + trees])
		self.assertEqual((self.number_of(19, 20, 21), [self.number_of(kind) for kind in (SHEEP, COW, HORSE)]), (trees, animals))
		self.assertTrue(18 <= self.number_of(73, 74, 75, 76) <= 23 and 18 <= self.number_of(69, 70, 71, 72) <= 23)
		self.assertTrue(24 <= self.number_of(*range(525, 532), 547) <= 27)
		full = [item[:3] for item in self.town["items"]]
		village = self.come(10)
		self.assertEqual([item[:3] for item in self.town["items"]], full)
		self.assertTrue(village["kinds"][str(SHEEP)]["animal"])
		self.assertTrue(all(not item["own"] for item in village["items"] if item["kind"] == SHEEP))

	def test_arrivals_fill_up(self):
		self.town.update(timestampLastTreasure=self.time)	# no quest now
		self.town["level"] = 5
		self.come()
		self.assertEqual((self.number_of(HORSE), self.number_of(527)), (0, 0))	# need a higher level
		removed = [item for item in self.town["items"] if item[0] == SHEEP][:3]
		self.town["items"][:] = [item for item in self.town["items"] if not any(item is other for other in removed)]
		self.come()
		self.assertEqual(self.number_of(SHEEP), 7)
		ranch = self.put(SHEEP_RANCH, 50, 50, [SHEEP] * 6)
		self.put(SHEEP_RANCH_2, 55, 50, [SHEEP] * 6)
		self.town["items"][:] = [item for item in self.town["items"] if item[0] != SHEEP]
		self.come()
		self.assertEqual(self.number_of(SHEEP), 7)
		ranch[6] = [SHEEP] * 13
		self.town["items"][:] = [item for item in self.town["items"] if item[0] != SHEEP]
		self.come()
		self.assertEqual(self.number_of(SHEEP), 1)	# not more than 20 together

	def test_free_mixer(self):
		self.town.update(timestampLastTreasure=self.time)	# no quest now
		self.town["level"] = 7
		self.come()
		self.assertNotIn(str(MIXER), self.town["store"])
		self.town["level"] = 8
		self.come(3)
		self.assertEqual(self.town["store"], {str(MIXER): 1})
		self.town["store"] = {}
		self.put(MIXER, 50, 50)
		self.come()
		self.assertEqual(self.town["store"], {})

	# animals ----------------------------------------------------------------------------------------------------------
	def capture(self, unit, target):
		names = "kind", "x", "y"
		return {"type": "capture", "unit": dict(zip(names, unit)), "target": dict(zip(names, target))}

	def test_capture(self):
		self.put(SOLDIER, 39, 39)
		self.put(SHEEP, 38, 38)
		self.put(SHEEP, 30, 30)
		self.put(SHEEP_RANCH, 55, 50)
		self.open()
		self.refused(self.capture((SOLDIER, 39, 39), (SHEEP, 30, 30)), "notAllowed")
		self.refused(self.capture((SOLDIER, 39, 39), (SHEEP, 1, 1)), "notFound")
		self.refused(self.capture((SHEEP, 30, 30), (SHEEP, 30, 30)), "notAllowed")
		self.refused(self.move((SHEEP, 38, 38, 45, 50, 0)), "notAllowed")
		change, = self.done(self.capture((SOLDIER, 39, 39), (SHEEP, 38, 38)))["changes"]
		self.assertEqual((change["from"], change["item"]["own"]), ({"kind": SHEEP, "x": 38, "y": 38}, True))
		x, y = change["item"]["x"], change["item"]["y"]
		self.assertTrue(max(abs(x - 55), abs(y - 50)) <= 4)
		self.refused(self.capture((SOLDIER, 39, 39), (SHEEP, x, y)), "notFound")	# it is own already
		self.assertTrue(next(item for item in self.open()["items"] if (item["x"], item["y"]) == (x, y))["own"])

		result = self.done({"type": "enter", "units": [{"kind": SHEEP, "x": x, "y": y}], "target": {"kind": SHEEP_RANCH, "x": 55, "y": 50}})
		ranch = result["changes"][-1]["item"]
		self.assertEqual((ranch["ready"], ranch["activity"]["inside"], ranch["activity"]["started"]), (self.time + 90, [SHEEP], self.time))
		self.refused(self.on(SHEEP_RANCH, 55, 50, "collect"), "notReady")
		self.time += 90
		self.done(self.on(SHEEP_RANCH, 55, 50, "collect"))
		self.assertEqual((self.town["food"], self.town["items"][-1][6]), (100100, []))

	def test_capture_goes_to_the_nearest_ranch(self):
		self.put(SOLDIER, 39, 39)
		self.put(SHEEP, 38, 38)
		self.put(SHEEP_RANCH, 44, 56)
		self.put(SHEEP_RANCH, 48, 44)
		kinds = self.open()["kinds"]
		self.assertEqual([kinds[str(kind)]["home"] for kind in (SHEEP_RANCH, SHEEP)], [True, False])
		change, = self.done(self.capture((SOLDIER, 39, 39), (SHEEP, 38, 38)))["changes"]
		self.assertTrue(max(abs(change["item"]["x"] - 48), abs(change["item"]["y"] - 44)) <= 4)

	def test_who_goes_where(self):
		self.put(SHEEP_RANCH, 50, 50)
		self.put(STABLE, 56, 50)
		self.put(FORTRESS, 50, 57)
		for x, kind in enumerate((SHEEP, COW, HORSE, ARCHER, SOLDIER)):
			self.put(kind, 60 + x, 45)
		kinds = self.open()["kinds"]
		self.assertEqual(kinds[str(SHEEP_RANCH)]["accepts"], [SHEEP])
		self.assertTrue({HORSE, ARCHER} <= set(kinds[str(STABLE)]["accepts"]))
		self.assertTrue(ARCHER in kinds[str(FORTRESS)]["accepts"] and SOLDIER not in kinds[str(FORTRESS)]["accepts"])
		enter = lambda kind, x, target, x2, y2: {"type": "enter", "units": [{"kind": kind, "x": x, "y": 45}], "target": {"kind": target, "x": x2, "y": y2}}
		self.refused(enter(COW, 61, SHEEP_RANCH, 50, 50), "notAllowed")
		self.refused(enter(SOLDIER, 64, FORTRESS, 50, 57), "notAllowed")
		self.refused(enter(ARCHER, 63, STABLE, 56, 50), "notAllowed")	# no horse
		self.done(enter(HORSE, 62, STABLE, 56, 50))
		result = self.done(enter(ARCHER, 63, STABLE, 56, 50))
		self.assertEqual([(change["type"], change["item"]["kind"]) for change in result["changes"]],
			[("removed", ARCHER), ("added", RIDER), ("changed", STABLE)])
		self.assertEqual((result["changes"][-1]["item"]["activity"]["inside"], self.number_of(HORSE, ARCHER)), ([], 0))
		self.assertIn(str(RIDER), result["kinds"])

	def test_fortress_as_in_flash(self):
		"""The save after going in and out is the same as after push_unit and pop_unit of the old client"""
		import op
		self.put(FORTRESS, 50, 57)
		for x in range(7):
			self.put(ARCHER, 60 + x, 45)
		old = copy.deepcopy(self.save)
		command = lambda name, *args: self.assertTrue(getattr(op, "cmd_" + name)(old, name, list(args), VERSION, 0))
		inside = lambda save: [item[6] for item in save["maps"][0]["items"] if item[0] == FORTRESS]
		units = lambda save: sorted(item[:4] + item[5:] for item in save["maps"][0]["items"] if item[0] == ARCHER)
		self.done(self.enter((FORTRESS, 50, 57), *((ARCHER, 60 + x, 45) for x in range(6))))
		for x in range(6):
			command("push_unit", 60 + x, 45, ARCHER, 50, 57, 0)
		self.assertEqual((inside(self.save), units(self.save)), (inside(old), units(old)))
		self.assertEqual(inside(old), [[ARCHER] * 6])
		result = self.done(self.leave(FORTRESS, 50, 57))	# what the client sends when it has no life left, popAll
		for change in result["changes"]:
			if change["type"] == "added":
				command("pop_unit", 50, 57, 0, ARCHER, change["item"]["x"], change["item"]["y"], 0)
		self.assertEqual((inside(self.save), units(self.save)), (inside(old), units(old)))
		self.assertEqual((inside(old), len(units(old))), ([[]], 7))

	def test_nursery(self):
		self.put(NURSERY, 50, 50)
		for x, kind in enumerate((SHEEP, SHEEP, COW)):
			self.put(kind, 60 + x, 45)
		self.open()
		enter = lambda kind, x: {"type": "enter", "units": [{"kind": kind, "x": x, "y": 45}], "target": {"kind": NURSERY, "x": 50, "y": 50}}
		self.done(enter(SHEEP, 60))
		self.refused(enter(COW, 62), "notAllowed")
		self.time += 100000
		self.done(enter(SHEEP, 61))
		self.time += 32399
		self.assertEqual(self.done({"type": "did", "watch": "zoom", "count": 1})["changes"], [])
		self.time += 1
		change, = self.done({"type": "did", "watch": "zoom", "count": 1})["changes"]
		self.assertEqual((change["type"], change["item"]["kind"], change["item"]["own"]), ("added", SHEEP, True))
		self.assertEqual(self.done({"type": "did", "watch": "zoom", "count": 1})["changes"], [])
		self.time += 10 * 32400
		self.open()
		self.assertEqual(self.number_of(SHEEP), 2)

	# soul mixer -------------------------------------------------------------------------------------------------------
	def test_mix(self):
		mixer = self.put(MIXER, 50, 50)
		self.put(HOUSE, 58, 58)
		self.put(SOLDIER, 60, 45)
		self.put(ARCHER, 61, 45)
		known = self.open()["kinds"]	# these are not sent again
		mix = self.on(MIXER, 50, 50, "mix")
		self.refused(mix, "notAllowed")
		units = [{"kind": SOLDIER, "x": 60, "y": 45}, {"kind": ARCHER, "x": 61, "y": 45}]
		result = self.done({"type": "enter", "units": units, "target": {"kind": MIXER, "x": 50, "y": 50}})
		self.assertEqual(result["changes"][-1]["item"]["activity"]["mix"], {"resource": "cash", "amount": 1})
		preview = result["changes"][-1]["item"]["activity"]["result"]
		self.assertIn(str(preview), {**known, **result["kinds"]})
		self.town["level"] = 7
		self.refused(mix, "level")
		self.town["level"] = 20
		activity = self.done(mix)["changes"][0]["item"]["activity"]
		unit = int(self.save["privateState"]["barracksQueues"][mixer[7]["bq"]]["unit"])
		seconds = int(get_item_from_id(unit)["sm_training_time"])
		self.assertEqual((unit, activity["result"]), (preview, preview))
		self.assertEqual((activity["mix"], activity["training"]), (None, {"kind": None, "count": 1, "limit": 1, "started": self.time,
			"ready": self.time + seconds, "speedUp": {"resource": "cash", "amount": -(-seconds // 3600)}}))
		self.assertNotIn(unit, (SOLDIER, ARCHER))
		self.assertTrue(17 <= int(get_item_from_id(unit)["breeding_order"]) <= 40)
		for order in ("mix", "cancelTraining", "sell", "store"):
			self.refused(self.on(MIXER, 50, 50, order), "notAllowed")
		self.refused({"type": "leave", "item": {"kind": MIXER, "x": 50, "y": 50}, "kind": None}, "notAllowed")
		self.refused(self.on(MIXER, 50, 50, "finishTraining"), "notReady")
		self.time += seconds
		with mock.patch("api.village.Village.has_room_for", lambda *_: False):
			self.refused(self.on(MIXER, 50, 50, "finishTraining"), "population")
		changes = self.done(self.on(MIXER, 50, 50, "finishTraining"))["changes"]
		self.assertEqual([change["item"]["kind"] for change in changes], [unit, SOLDIER, ARCHER, MIXER])	# nobody is lost
		self.assertEqual((mixer[6], mixer[7], self.save["privateState"]["barracksQueues"]), ([], {}, {}))

	def test_power_up(self):
		from api import units
		mixer = self.put(MIXER, 50, 50, [SOLDIER, ARCHER])
		self.save["playerInfo"]["cash"] = 100
		order = lambda kind: int(get_item_from_id(kind)["breeding_order"])
		activity = next(item["activity"] for item in self.open()["items"] if item["kind"] == MIXER)
		seen, prices, breeds = [activity["result"]], [activity["mix"]["amount"]], [kind for _, kind in units._breeds()]
		for _ in range(7):
			activity = self.done(self.on(MIXER, 50, 50, "powerUp"))["changes"][-1]["item"]["activity"]
			seen.append(activity["result"])
			prices.append(activity["mix"]["amount"])
		self.assertEqual((prices, self.save["playerInfo"]["cash"]), ([1, 2, 4, 8, 15, 20, 20, 20], 100 - 70))
		self.assertEqual((len(set(seen)), sorted(seen, key=order)), (8, seen))
		self.assertGreaterEqual(breeds.index(seen[1]) - breeds.index(seen[0]), 1)
		again = self.done({"type": "did", "watch": "zoom", "count": 1})
		self.assertEqual((again["changes"], mixer[7]["webMixing"]["kind"]), ([], seen[-1]))	# it stays the same
		self.save["playerInfo"]["cash"] = 19
		self.refused(self.on(MIXER, 50, 50, "powerUp"), "notEnough", "cash")
		self.done({"type": "leave", "item": {"kind": MIXER, "x": 50, "y": 50}, "kind": ARCHER})
		self.assertEqual(mixer[7], {})
		self.refused(self.on(MIXER, 50, 50, "powerUp"), "notAllowed")

	def test_mixed_kinds(self):
		from api import units
		order = lambda kind: int(get_item_from_id(kind)["breeding_order"])
		for luck, expected in ((0, 17), (11, 28)):	# ceil(10 * 0.3 + 19 * 0.7) = 17
			with mock.patch("random.randrange", lambda *_: luck):
				self.assertGreaterEqual(order(units._mixed([SOLDIER, ARCHER])), expected)
		strongest = max((data for data in get_game_config()["items"]), key=lambda data: int(data.get("breeding_order") or 0))
		for _ in range(20):
			self.assertGreaterEqual(order(units._mixed([int(strongest["id"])] * 2)), 400)

	def test_mix_speed_up(self):
		self.put(MIXER, 50, 50, [SOLDIER, SOLDIER])
		self.put(HOUSE, 58, 58)
		self.open()
		self.done(self.on(MIXER, 50, 50, "mix"))
		self.save["playerInfo"]["cash"] = 0
		self.refused(self.on(MIXER, 50, 50, "speedUp"), "notEnough", "cash")
		self.save["playerInfo"]["cash"] = 1000
		self.done(self.on(MIXER, 50, 50, "speedUp"))
		self.assertEqual((self.number_of(SOLDIER), len(self.town["items"])), (2, 6))	# also the new one

	# storage for units ------------------------------------------------------------------------------------------------
	def test_enlarge_storage(self):
		self.refused({"type": "enlargeStorage"}, "notAllowed")
		self.put(WAREHOUSE, 50, 50)
		self.town["warehouseAditionalCapacitySingle"] = 998
		self.save["playerInfo"]["cash"] = 5
		self.assertEqual(self.done({"type": "enlargeStorage"})["status"]["unitStorage"]["enlarge"], {"resource": "cash", "amount": 2})
		result = self.done({"type": "enlargeStorage"})
		self.assertEqual((result["status"]["unitStorage"]["capacity"], result["status"]["unitStorage"]["enlarge"]), (1000, None))
		self.assertEqual((self.save["playerInfo"]["cash"], result["changes"][0]["item"]["activity"]["capacity"]), (1, 1000))
		self.refused({"type": "enlargeStorage"}, "limit")
		self.town["warehouseAditionalCapacitySingle"] = 50
		self.refused({"type": "enlargeStorage"}, "notEnough", "cash")

	# daily reward -----------------------------------------------------------------------------------------------------
	def test_daily(self):
		claim, state, day = {"type": "claimDaily"}, self.save["privateState"], 86400
		from daily_bonus import claim_daily_bonus, daily_bonus_process
		daily = self.open()["daily"]
		self.assertEqual((daily["today"], daily["ready"], len(daily["days"]), daily["days"][1]), (0, True, 5, [{"kind": 722, "count": 1}]))
		result = self.done(claim)
		self.assertEqual((self.town["coins"], self.town["food"], len(result["got"])), (100250, 100250, 4))
		self.assertEqual((result["status"]["daily"]["today"], result["status"]["daily"]["ready"]), (1, False))
		self.refused(claim, "notReady")
		self.assertFalse(self.open()["daily"]["ready"])
		daily_bonus_process(self.save, self.time)
		claim_daily_bonus(self.save, self.time)	# Flash on the same day
		self.assertEqual(self.town["coins"], 100250)

		self.time += day
		self.refused(claim, "notReady")	# has to be opened again
		self.open()
		result = self.done(claim)
		self.assertEqual((result["got"], self.town["store"], result["kinds"].get("722")), ([{"kind": 722, "count": 1}], {"722": 1}, None))
		self.assertIn(722, state["boughtUnits"])
		self.time += day
		daily_bonus_process(self.save, self.time)
		claim_daily_bonus(self.save, self.time)	# Flash first
		self.assertEqual(self.save["playerInfo"]["cash"], 110)
		self.assertEqual((self.open()["daily"]["today"], self.open()["daily"]["ready"]), (3, False))
		self.refused(claim, "notReady")
		self.time += 5 * day
		self.open()
		self.assertEqual((self.done(claim)["got"], state["potion"]), ([{"resource": "potions", "amount": 25}], 25))
		self.time += day
		self.open()
		self.assertIsNone(self.done(claim)["status"]["daily"])
		self.time += day
		self.assertIsNone(self.open()["daily"])
		self.refused(claim, "notReady")

	# goals ------------------------------------------------------------------------------------------------------------
	def with_goals(self, *numbers):
		"""Only these are left."""
		others = [int(goal["id"]) for goal in get_game_config()["goals"] if int(goal["id"]) not in numbers]
		self.save["privateState"].update(completedMissions=others, rewardedMissions=list(others))
		self.save.pop("webGoals", None)
		return {goal["id"]: goal for goal in self.open()["goals"]}

	def test_goal_of_the_village(self):
		self.put(FIELD, 50, 50)
		goals = self.with_goals(1, 24)	# build a field, 5 fields together
		self.assertEqual([(goals[number]["done"], goals[number]["needed"], goals[number]["possible"], goals[number]["skip"]) for number in (1, 24)],
			[(1, 1, True, None), (1, 5, True, None)])
		reward = goals[1]["reward"]["amount"]
		result = self.done(self.build(FIELD, 55, 55))
		self.assertEqual([goal["id"] for goal in result["goals"]], [1])
		self.assertEqual((result["got"], [goal["id"] for goal in result["status"]["goals"]]), ([], [24]))
		cost = int(get_item_from_id(FIELD)["cost"])
		self.assertEqual(self.town["coins"], 100000 + reward - (cost if get_item_from_id(FIELD)["cost_type"] == "g" else 0))
		self.assertIn(1, self.save["privateState"]["rewardedMissions"])
		# Flash finishes it as well later
		self.with_flash("complete_goal", [1])
		self.with_flash("reward_goal", [0, 1])
		self.assertEqual((self.save["privateState"]["completedMissions"].count(1), self.save["privateState"]["rewardedMissions"].count(1)), (1, 1))
		coins = self.town["coins"]
		self.open()
		self.assertEqual(self.done({"type": "did", "watch": "zoom", "count": 1})["goals"], [])
		self.assertEqual(self.town["coins"], coins)

	def with_flash(self, name, args):
		import op
		coins = self.town["coins"]
		self.assertTrue(getattr(op, "cmd_" + name)(self.save, name, args, VERSION, 0))
		self.assertEqual(self.town["coins"], coins)

	def test_goal_that_counts(self):
		self.put(HOUSE, 58, 58)
		barracks = self.put(BARRACKS, 50, 50)
		unit = int(get_item_from_id(BARRACKS)["trains"])
		with mock.patch("api.goals._all", []):
			with mock.patch.dict(get_game_config(), goals=[{"id": 900, "orders": 1, "title": "t", "description": "d", "image": "none", "characters": "",
					"reward": 7, "types": "trained_id", "params": json.dumps({"building_id": BARRACKS, "ids": [unit], "ammount": 2})}]):
				self.assertEqual([(goal["done"], goal["needed"], goal["image"], goal["person"]) for goal in self.open()["goals"]], [(0, 2, None, None)])
				for done in (1, 2):
					self.done(self.on(BARRACKS, 50, 50, "train"))
					self.time += 3600
					result = self.done(self.on(BARRACKS, 50, 50, "finishTraining"))
					if done == 1:
						self.assertEqual(self.save["webGoals"], {"900": 1})
						self.assertEqual(self.open()["goals"][0]["done"], 1)	# is kept
				self.assertEqual([goal["id"] for goal in result["goals"]], [900])
				self.assertEqual((self.save["webGoals"], result["status"]["goals"]), ({}, []))
		self.assertEqual(barracks[7], {})

	def test_goals_that_are_watched(self):
		goals = self.with_goals(6, 18, 41)
		self.assertEqual([goals[number]["watch"] for number in (6, 18, 41)], ["zoom", "doubleClick", "box"])
		result = self.done({"type": "did", "watch": "zoom", "count": 14})
		self.assertEqual((result["goals"], result["status"]["goals"][0]["done"]), ([], 14))
		result = self.done({"type": "did", "watch": "zoom", "count": 5})
		self.assertEqual([goal["id"] for goal in result["goals"]], [6])
		self.done({"type": "did", "watch": "zoom", "count": 5})
		self.assertEqual(self.save["webGoals"], {})
		self.refused({"type": "skipGoal", "id": 18}, "notAllowed")

	def test_order_of_goals(self):
		goals = list(self.with_goals(*range(2000)).values())
		self.assertEqual([goal["possible"] for goal in goals], [True] * 15 + [False] * 3)
		self.assertEqual(goals[0]["id"], 1)
		self.save["privateState"]["completedMissions"].append(19)	# Flash finished it without the reward
		coins = self.town["coins"]
		result = self.done({"type": "did", "watch": "box", "count": 1})
		self.assertIn(19, [goal["id"] for goal in result["goals"]])
		self.assertEqual(self.town["coins"], coins + sum(goal["reward"]["amount"] for goal in result["goals"]))

	def test_goals_of_other_commands(self):
		"""Every command that is needed for a goal says so."""
		self.put(SHEEP, 38, 38)
		self.put(SOLDIER, 39, 39)
		self.put(MARKET, 58, 50)
		self.put(GOLD_MINE, 50, 50)
		self.put(PEASANT, 60, 45)
		self.put(TREE, 65, 50)
		self.put(PEASANT, 66, 50)
		self.with_goals(5, 21, 52, 66)
		progress = lambda: self.save.get("webGoals", {})
		self.assertEqual([goal["id"] for goal in self.done(self.capture((SOLDIER, 39, 39), (SHEEP, 38, 38)))["goals"]], [21])
		self.done({"type": "trade", "resource": "wood", "buy": True})
		self.assertIn(66, self.save["privateState"]["rewardedMissions"])	# 100 or more
		self.done({"type": "enter", "units": [{"kind": PEASANT, "x": 66, "y": 50}], "target": {"kind": TREE, "x": 65, "y": 50}})
		self.time += 10
		self.done(self.on(TREE, 65, 50, "collect"))
		self.assertEqual(progress(), {"5": 1})
		result = self.done({"type": "buyOffer", "id": 11, "picks": []})
		self.assertEqual([goal["id"] for goal in result["goals"]], [52])

	def test_every_goal_can_be_read(self):
		from api import goals
		from api.village import Village
		village = Village(self.save, self.time)
		counts, types = goals._Counts(village), {}
		for goal in goals._goals():
			types.setdefault(goals._is_possible(goal, "h"), set()).add(goal.type)
			goals._done(village, goal, counts)
			for name, details in {"trained": (get_item_from_id(SOLDIER), BARRACKS), "traded": ("w",), "spent": (),
					"killed": (get_item_from_id(525),)}.items():
				if goals._EVENTS.get(goal.type, (None,))[0] == name:
					goals._EVENTS[goal.type][1](goal, 1, *details)
		self.assertTrue(types[True] <= {*goals._STATES, *goals._EVENTS})
		self.assertIn("killed_enemy", types[True])
		self.assertIn("attack_player", types[True])

	# fights -----------------------------------------------------------------------------------------------------------
	def fight(self, killed=(), lost=()):
		return {"type": "fight", **{name: [{"kind": kind, "x": x, "y": y} for kind, x, y in refs] for name, refs in (("killed", killed), ("lost", lost))}}

	def test_how_kinds_fight(self):
		from api import describe
		def fields(kind, *names):
			data = describe.kind(get_item_from_id(kind), "h")
			return tuple(data[name] for name in names)
		self.assertEqual(fields(SOLDIER, "defense", "range", "interval", "fights", "projectile"), (1, 1, 35 / 30, "seeker", None))
		self.assertEqual(fields(ARCHER, "range", "fights", "projectile", "siege", "freezes"), (5, "seeker", "arrow", False, 0))
		self.assertEqual(fields(520, "fights", "projectile", "siege"), ("seeker", "largeArrow", True))
		self.assertEqual([fields(kind, "fights", "projectile") for kind in (PEASANT, SHEEP, HEALER, 197, TREE, HOUSE, TOWN_HALL)],
			[("civilian", None), (None, None), ("healer", None), ("healer", None), (None, None), (None, None), (None, None)])
		self.assertEqual([fields(kind, "fights", "projectile", "freezes") for kind in (139, CASTLE, 384, 214)],
			[("tower", "arrow", 0), ("tower", "cannonBall", 0), ("tower", "snow", 4), ("tower", "lightning", 0)])
		self.assertEqual([fields(kind, "projectile")[0] for kind in (538, 545, 652, 530, 633)], [None, None, "fireBall", "axes", "royalArrow"])
		self.assertEqual(fields(2094, "population", "boss", "summons"), (5, False, [2092]))
		self.assertEqual((fields(641, "summons"), fields(665, "summons")), (([537],), ([537],)))
		self.assertEqual([fields(kind, "boss")[0] for kind in (SOLDIER, HOUSE)], [False, False])
		self.assertTrue({"2094", "2092"} <= set(describe.kinds([2094], "h")))	# who can be called is known before that
		for data in get_game_config()["items"]:	# all can be described
			kind = describe.kind(data, "h")
			self.assertTrue(kind["interval"] > 0 or not kind["fights"], data["id"])

	def test_fight(self):
		self.put(TROLL, 10, 10)
		self.put(TROLL, 10, 10)
		self.put(307, 15, 15)	# a house of trolls
		for x in (41, 41, 42):
			self.put(SOLDIER, x, 41)
		self.put(PEASANT, 43, 41)
		self.put(SHEEP, 44, 41)
		self.put(SHEEP, 5, 5)
		village = self.open()
		self.assertEqual([item["enemy"] for item in village["items"]], [False, True, True, True] + [False] * 7)	# the last one is the forge
		graveyard = self.save["privateState"]["resurrectableUnits"] = []
		coins, xp = self.town["coins"], self.town["xp"]
		result = self.done(self.fight([(TROLL, 10, 10), (TROLL, 10, 10), (TROLL, 10, 10), (307, 15, 15), (SHEEP, 5, 5), (SOLDIER, 42, 41), (TREE, 0, 0)],
			[(SOLDIER, 41, 41), (PEASANT, 43, 41), (SHEEP, 44, 41), (TOWN_HALL, 45, 45), (99999, 1, 1), (TROLL, 10, 10)]))
		self.assertEqual([(change["type"], change["item"]["kind"]) for change in result["changes"]],
			[("removed", kind) for kind in (TROLL, TROLL, 307, SOLDIER, PEASANT, SHEEP)])
		self.assertEqual([item[:3] for item in self.town["items"]], [[TOWN_HALL, 45, 45], [SOLDIER, 41, 41], [SOLDIER, 42, 41], [SHEEP, 5, 5]])
		self.assertEqual((self.town["coins"], self.town["xp"]), (coins + 10, xp + 2 * int(get_item_from_id(TROLL)["collect_xp"])))
		self.assertEqual(graveyard, [SOLDIER])
		self.assertEqual(self.done(self.fight([(TROLL, 10, 10)]))["changes"], [])
		self.assertEqual(self.post(self.fight()).status_code, 400)
		self.assertEqual(self.post({"type": "fight", "killed": [{"kind": TROLL}], "lost": []}).status_code, 400)
		self.assertEqual(self.post({"type": "fight", "killed": [{"kind": TROLL, "x": 1, "y": 1}] * 5001, "lost": []}).status_code, 400)
		self.assertEqual(self.post({"type": "fight", "killed": []}).status_code, 400)

	def test_what_enemies_leave(self):
		from unittest.mock import patch
		boss = next(int(data["id"]) for data in get_game_config()["items"] if data["type"] == "u" and data["subcat_functional"] == "84" and data["race"] not in ("h", "t", "n"))
		tower = next(data for data in get_game_config()["items"] if data["type"] == "b" and data["race"] == "t" and data["cost_type"] == "s" and int(data["attack"]) > 0)
		self.save["privateState"]["collections"] = [[], [0] * 6]	# from an old save
		def kill(kind, luck, race="h"):
			self.town["race"] = race
			self.put(kind, 10, 10)
			self.open()
			with patch("api.drops.random.random", return_value=luck), patch("api.drops.random.choice", side_effect=lambda found: found[0]), patch("api.forge.look_for"):
				return self.done(self.fight([(kind, 10, 10)]))["drops"]
		xp = int(get_item_from_id(TROLL)["collect_xp"])
		self.assertEqual(kill(TROLL, 0.5), [{"item": {"kind": TROLL, "x": 10, "y": 10}, "gold": 5, "xp": xp, "piece": None}])
		piece, = kill(TROLL, 0.01)	# 1 of 100: a rare one
		self.assertEqual(piece["piece"], {"collection": 6, "place": 1, "name": "Leather Bracers", "of": "The Hunting Threat", "owned": 1, "count": 5})
		self.assertEqual([kill(TROLL, luck)[0]["piece"]["collection"] for luck in (0.004, 0.039)], [9, 15])
		self.assertEqual(self.save["privateState"]["collections"][6], [0, 1, 0, 0, 0, 0])
		self.assertEqual([kill(boss, luck)[0]["piece"]["name"] for luck in (0.1, 0.9)], ["Scimitar", "Sharp Axe"])	# always
		self.assertEqual((kill(int(tower["id"]), 0)[0]["xp"], kill(307, 0)), (math.ceil(int(tower["cost"]) // 4 * 0.02), []))	# a house has nothing
		self.assertEqual(kill(SOLDIER, 0, "t")[0]["piece"], None)

	def test_pieces(self):
		state = self.save["privateState"]
		state["collections"], state["collectionsCompleted"] = [[]] + [[0] * 6 for _ in range(23)], []
		load = lambda: {one["id"]: one for one in self.client.get("/web/api/collections?player=" + self.player).json["pieces"]}
		finish = lambda number, buy=False: {"type": "finishPieces", "id": number, "buy": buy}
		self.open()
		found = load()
		self.assertEqual((len(found), found[1]["name"], found[1]["reward"], found[1]["price"]["amount"], found[1]["problem"], found[23]["price"]),
			(23, "Mysteries of the Sand", 176, 5, "notReady", None))
		self.refused(finish(1), "notReady")
		self.refused(finish(24), "notFound")
		self.refused(finish(23, True), "notAllowed")
		state["collections"][1] = [0, 2, 1, 1, 1, 1]
		self.assertEqual((load()[1]["price"]["amount"], load()[1]["problem"]), (1, None))
		self.assertEqual(self.done(finish(1))["got"], [{"kind": 176, "count": 1}])
		self.assertEqual((state["collections"][1], state["collectionsCompleted"], self.town["store"]["176"]), ([1, 1, 0, 0, 0, 0], [1], 1))
		self.refused(finish(1, True), "notAllowed")	# only once
		self.save["playerInfo"]["cash"] = 3
		state["collections"][2] = [0, 1, 0, 0, 0, 0]
		self.refused(finish(2, True), "notEnough", "cash")
		self.save["playerInfo"]["cash"] = 4
		self.done(finish(2, True))
		self.assertEqual((self.save["playerInfo"]["cash"], state["collections"][2]), (0, [1, 0, 0, 0, 0, 0]))
		state["collections"][6] = [0, 2, 2, 2, 2, 2]	# a unit: only if there is none
		self.done(finish(6))
		self.refused(finish(6), "limit")
		self.town["store"].pop("551")
		self.put(551, 50, 50)
		self.open()
		self.refused(finish(6), "limit")
		self.town["race"] = "t"
		self.open()
		self.assertEqual(load(), {})
		self.refused(finish(1), "notAllowed")

	def test_goals_of_fights(self):
		goals = self.with_goals(19, 76, 101, 136, 208)	# 3 enemies, 5 of a kind, repair, scorpion, healing spring
		self.assertEqual([(goals[number]["possible"], goals[number]["watch"]) for number in (19, 76, 101, 136, 208)],
			[(True, None), (True, None), (True, "repair"), (True, "scorpion"), (True, "heal")])
		for x in range(3):
			self.put(TROLL if x else 526, x, 3)
		self.put(307, 15, 15)
		result = self.done(self.fight([(526, 0, 3), (TROLL, 1, 3), (307, 15, 15)]))
		self.assertEqual({goal["id"]: goal["done"] for goal in result["status"]["goals"]}, {19: 2, 76: 1, 101: 0, 136: 0, 208: 0})
		self.assertEqual([goal["id"] for goal in self.done(self.fight([(TROLL, 2, 3)]))["goals"]], [19])
		for number, watch in ((101, "repair"), (136, "scorpion"), (208, "heal")):
			self.assertEqual([goal["id"] for goal in self.done({"type": "did", "watch": watch, "count": 1})["goals"]], [number])

	# quests on the map ------------------------------------------------------------------------------------------------
	def quest(self, number, **state):
		self.town.update(idCurrentTreasure=number, timestampLastTreasure=self.time - 4 * 3600, currentQuestVars={}, **state)
		return self.come()

	def refs(self):
		return sorted(tuple(item[:3]) for item in self.town["items"])

	def units_near(self, x, y):
		"""Enemies who guard an activator"""
		return [tuple(item[:3]) for item in self.town["items"] if -7 <= item[1] - x <= 6 and -7 <= item[2] - y <= 6
			and get_item_from_id(item[0])["type"] == "u" and get_item_from_id(item[0])["race"] in "et"]

	def progress(self, result):
		quest = (result.get("status") or result)["quest"]
		return quest["id"], quest["step"], quest["steps"]

	def test_no_quest(self):
		self.assertIsNone(self.open()["quest"])
		for kind in (210, 211):
			self.put(kind, 11, 11)
			self.refused(self.on(kind, 11, 11, "collect"), "notAllowed")

	def test_skipped_quests(self):
		coins = self.town["coins"]
		village = self.quest(9)
		self.assertEqual((self.progress(village), village["quest"]["next"]), ((10, 0, 1), None))	# the first one that can be played
		self.assertEqual((self.town["idCurrentTreasure"], self.town["timestampLastTreasure"], self.town["coins"]), (10, self.time - 4 * 3600, coins))
		self.time += 60
		self.assertEqual(self.progress(self.come()), (10, 0, 1))
		# setCorrectQuest: 9 and 11 are for nobody, trolls play others
		for number, race, expected in ((0, "h", 0), (11, "h", 12), (0, "t", 1), (3, "t", 5), (6, "t", 10), (11, "t", 12), (13, "t", 13), (15, "t", 1), (20, "t", 1)):
			self.town["race"] = race
			self.quest(number)
			self.assertEqual(self.town["idCurrentTreasure"], expected, (number, race))
		self.town["race"] = "h"
		self.town.update(timestampLastTreasure=self.time, idCurrentTreasure=10)	# the last one was 9
		self.assertIsNone(self.come()["quest"])

	def test_quests_of_trolls(self):
		self.camps("t", "h", {1: [589] * 3, 2: [593, 594, 595], 5: [595], 10: [596, 597, 598, 600], 12: [586] * 3}, [1, 2, 5, 10, 12, 13, 14])
		self.assertEqual(self.quest(15)["quest"]["id"], 1)
		for name in ("jaulaanimal_SCREEN.jpg", "prisontroll.png", "estatuaesqueletopopup.jpg"):
			self.assertEqual(self.client.get("/web/api/pictures/" + name).status_code, 200)

	def test_camps_of_trolls(self):
		villagers = mock.patch("api.quests._VILLAGERS", (500,))
		villagers.start()
		self.addCleanup(villagers.stop)
		for level in (1, 12, 30):
			self.town["level"] = level
			self.camps("h", "t", {0: [533], 1: [535] * 3, 2: [510, 513, 517], 3: [], 4: [500] * 3, 5: [536], 6: [534], 8: [502] * 2, 10: [576] * 4, 12: [521] * 3},
				[0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 13])

	def camps(self, race, enemy, freed, expected):
		"""They are at the border, who is freed, and the next number."""
		self.town["race"] = race
		for name in ("_add_resources", "_add_animals", "_add_enemies", "give_mixer"):
			patch = mock.patch("api.arrivals." + name)
			patch.start()
			self.addCleanup(patch.stop)
		order = []
		number = 0
		for _ in expected:
			self.town["items"][:] = self.town["items"][:1]
			self.time += 5 * 3600
			village = self.quest(number)
			number = self.town["idCurrentTreasure"]
			order.append(number)
			if number not in freed:
				number += 1
				continue
			quest, corner = village["quest"], self.town["currentQuestVars"]["camp"]
			self.assertEqual((quest["step"], quest["steps"], quest["bosses"]), (0, 1, []))
			for item in self.town["items"][1:]:
				self.assertTrue(0 <= item[1] < 100 and 0 <= item[2] < 100 and not (20 <= item[1] < 80 and 20 <= item[2] < 80), item)
				self.assertTrue(0 <= item[1] - corner % 100 < 20 and 0 <= item[2] - corner // 100 < 20)
			enemies = [(item["kind"], item["x"], item["y"]) for item in village["items"] if item["enemy"]]
			units = [one for one in enemies if get_item_from_id(one[0])["type"] == "u"]
			self.assertTrue(units and all(get_item_from_id(kind)["race"] == enemy for kind, _, _ in units))
			prisoner = next(item for item in village["items"] if get_item_from_id(item["kind"])["subcat_functional"] == "811")
			self.assertIsNone(prisoner["ready"])
			before = self.refs()
			self.come()
			self.assertEqual(self.refs(), before)	# stays as it is
			cage = self.on(prisoner["kind"], prisoner["x"], prisoner["y"], "collect")
			self.refused(cage, "notReady")
			stranger = 510 if race == "t" else 525
			self.put(stranger, 50, 60)	# another enemy, far away
			self.done(self.fight(units))
			self.assertEqual(self.come()["quest"]["place"], {"x": 50, "y": 60})
			self.refused(cage, "notReady")
			result = self.done(self.fight([(stranger, 50, 60)]))
			self.assertIn('"ready": 0', json.dumps(result["changes"]))
			result = self.done(cage)
			self.assertEqual(sorted(got["kind"] for got in result["got"] if "kind" in got), freed[number])
			self.assertEqual([self.number_of(kind) for kind in set(freed[number])], [freed[number].count(kind) for kind in set(freed[number])])
			self.assertTrue(result["status"]["quest"]["next"])
			number = self.town["idCurrentTreasure"]
		self.assertEqual(order, expected)

	def test_old_quest(self):
		self.town["level"] = 30
		self.put(SOLDIER, 5, 30)	# on the border: must not get lost
		self.put(TREE, 5, 31)
		village = self.quest(7)
		self.assertEqual(self.progress(village), (7, 0, 4))
		self.assertEqual((village["quest"]["title"], village["quest"]["next"], village["quest"]["place"]), ("Mill in flames!", None, {"x": 11, "y": 11}))
		soldier = next(item for item in self.town["items"] if item[0] == SOLDIER)
		self.assertTrue(40 <= soldier[1] <= 50 and 40 <= soldier[2] <= 50, soldier)
		self.assertTrue({(210, 11, 11), (210, 11, 91), (210, 91, 91), (211, 90, 10)} <= set(self.refs()))
		self.assertEqual(self.town["currentQuestVars"], {})
		before = self.refs()
		self.come()
		wells = (210, 211, 9, 104, 114)
		self.assertEqual([ref for ref in self.refs() if ref[0] in wells], [ref for ref in before if ref[0] in wells])
		self.assertEqual({item["kind"]: item["enemy"] for item in village["items"] if item["kind"] in wells}, dict.fromkeys(wells, False))
		self.refused(self.on(211, 90, 10, "collect"), "notReady")
		for step, (x, y) in enumerate(((11, 11), (11, 91), (91, 91)), 1):
			self.refused(self.on(210, x, y, "collect"), "notReady")
			result = self.done(self.fight(self.units_near(x, y)))
			self.assertEqual([(change["item"]["kind"], change["item"]["ready"]) for change in result["changes"] if change["type"] == "changed"], [(210, 0)])
			xp = self.town["xp"]
			result = self.done(self.on(210, x, y, "collect"))
			self.assertEqual((self.progress(result), self.town["xp"]), ((7, step, 4), xp + 20))
			self.come()
			self.assertEqual(self.number_of(210), 3 - step)	# what is done does not come back
		self.assertEqual([(change["type"], change["item"]["kind"]) for change in result["changes"]], [("removed", 210), ("changed", 211)])
		result = self.done(self.on(211, 90, 10, "collect"))
		self.assertEqual((result["got"], result["changes"]), ([], [{"type": "removed", "item": {"kind": 211, "x": 90, "y": 10}}]))	# level 30
		self.assertEqual((result["status"]["quest"]["title"], result["status"]["quest"]["next"]), ("WELLS UNDER CONTROL!", self.time + 4 * 3600))
		self.assertEqual((self.town["idCurrentTreasure"], self.town["timestampLastTreasure"], self.progress(result)), (8, self.time, (7, 4, 4)))
		self.come()
		self.assertEqual(self.number_of(210, 211), 0)

	def test_quest_of_the_statues(self):
		self.quest(13)
		for x, y in ((5, 7), (5, 87), (85, 7)):
			self.done(self.fight(self.units_near(x, y) or [(TREE, 1, 1)]))
			result = self.done(self.on(258, x, y, "collect"))
		bosses = [(change["item"]["kind"], change["item"]["x"], change["item"]["y"]) for change in result["changes"] if change["type"] == "added"]
		self.assertEqual(bosses, [(558, 92, 90), (559, 92, 89), (558, 92, 88), (559, 92, 87), (558, 92, 86)])
		self.assertEqual(self.progress(result), (13, 3, 9))
		self.refused(self.on(259, 88, 89, "collect"), "notReady")
		self.assertEqual(self.progress(self.done(self.fight(bosses[:2]))), (13, 5, 9))
		self.come()
		self.assertEqual(len([ref for ref in self.refs() if ref in bosses]), 3)
		result = self.done(self.fight(bosses[2:]))
		self.assertEqual([change["item"]["ready"] for change in result["changes"] if change["type"] == "changed"], [0])
		result = self.done(self.on(259, 88, 89, "collect"))
		self.assertEqual([(change["type"], change["item"]["kind"], change["item"]["x"], change["item"]["y"]) for change in result["changes"]],
			[("removed", 259, 88, 89), ("added", 563, 88, 89), ("added", 563, 89, 89)])

	def test_quest_with_boss(self):
		"""3 gems, a mummy and its sarcophagus"""
		village = self.quest(21)
		self.assertEqual((self.progress(village), self.number_of(614), self.town["currentQuestVars"]), ((21, 0, 5), 1, {"spawned": True}))
		boss = next((kind, place % 100, place // 100) for kind, place in self.quests()[21]["boss"])
		activators = ((11, 91), (91, 91), (91, 11))
		for step, (x, y) in enumerate(activators, 1):
			self.assertNotIn(boss, self.refs())
			self.done(self.fight(self.units_near(x, y) or [(TREE, 1, 1)]))
			xp = self.town["xp"]
			result = self.done(self.on(498, x, y, "collect"))
			self.assertEqual((self.progress(result), self.town["xp"]), ((21, step, 5), xp))
		self.assertEqual(sorted(self.town["currentQuestVars"]["activators"]), ["1", "2", "3"])
		self.assertEqual([change["item"]["enemy"] for change in result["changes"] if change["type"] == "added"], [True])
		self.come()
		self.assertEqual(self.refs().count(boss), 1)
		self.refused(self.on(499, 10, 10, "collect"), "notReady")
		self.assertEqual(self.progress(self.done(self.fight([boss]))), (21, 4, 5))
		self.assertEqual(self.town["currentQuestVars"]["boss"], [0])
		self.come()
		self.assertNotIn(boss, self.refs())
		self.assertEqual(self.number_of(614), 1)
		result = self.done(self.on(499, 10, 10, "collect"))
		self.assertEqual(result["got"], [{"resource": "gold", "amount": 550}, {"resource": "xp", "amount": 80}])
		self.assertEqual((self.town["idCurrentTreasure"], self.town["currentQuestVars"]), (22, {}))
		self.refused(self.on(499, 10, 10, "collect"), "notFound")

	def quests(self):
		from api.map_quests import QUESTS
		return QUESTS

	def test_quest_with_waves(self):
		"""Neptune and Cleopatra"""
		village = self.quest(24)
		self.assertEqual(self.progress(village), (24, 0, 2))
		self.assertEqual({item["enemy"] for item in village["items"] if item["kind"] in (37, 425, 1204)}, {False})
		self.assertEqual(village["quest"]["bosses"], [{"kind": 678, "behavior": "surrenders"}])
		self.assertEqual([wave["kinds"] for wave in village["quest"]["waves"]], [[679], [680]])
		first, second = ([ref for ref in self.refs() if ref[0] == kind] for kind in (679, 680))
		boss = (678, 3, 6)
		self.assertTrue(boss in self.refs() and first and second)
		self.assertEqual(self.done(self.fight(first[1:]))["changes"][len(first) - 1:], [])
		self.assertEqual(self.done(self.fight(first[:1]))["changes"][1:], [{"type": "removed", "item": {"kind": 37, "x": 8, "y": 15}}])
		result = self.done(self.fight(second))
		self.assertEqual(result["changes"][len(second):], [{"type": "removed", "item": {"kind": 37, "x": 10, "y": 7}}])
		self.assertEqual(result["status"]["quest"]["place"], {"x": 3, "y": 6})
		self.come()
		self.assertEqual(self.number_of(37, 679, 680), 0)
		self.done(self.fight([boss]))
		result = self.done(self.on(1204, 4, 4, "collect"))
		self.assertEqual([reward for reward in result["got"] if "kind" in reward], [{"kind": 613, "count": 1}] * 2)
		self.assertEqual([change["item"]["kind"] for change in result["changes"]], [1204, 613, 613])

	def test_boss_that_flees(self):
		village = self.quest(23)
		quest = village["quest"]
		self.assertEqual((quest["bosses"], quest["waves"], quest["damaged"]), ([{"kind": 671, "behavior": "flees"}], [], [240, 242, 245]))
		self.assertTrue(quest["says"].startswith("YOU WON'T DEFEAT ME!"))
		for ref in [ref for ref in self.refs() if ref[0] == 1203]:
			self.done(self.fight(self.units_near(*ref[1:])))
			result = self.done(self.on(*ref, "collect"))
		self.assertEqual([change["item"]["kind"] for change in result["changes"] if change["type"] == "added"], [671])
		self.refused(self.on(1202, *next(ref for ref in self.refs() if ref[0] == 1202)[1:], "collect"), "notReady")
		result = self.done(self.fight([(671, 90, 14)]))
		self.assertEqual((self.progress(result), result["status"]["quest"]["bosses"]), ((23, 4, 5), []))
		result = self.done(self.on(1202, *next(ref for ref in self.refs() if ref[0] == 1202)[1:], "collect"))
		self.assertEqual([reward for reward in result["got"] if "kind" in reward], [{"kind": 577, "count": 1}] * 2)
		quest = result["status"]["quest"]
		self.assertEqual((quest["bosses"], quest["waves"], quest["says"], quest["damaged"]), ([], [], None, []))

	def test_quests_without_treasure(self):
		self.assertEqual(self.progress(self.quest(25)), (25, 0, 1))
		wave = [ref for ref in self.refs() if ref[0] in (675, 676, 677)]
		quest = self.open()["quest"]
		self.assertEqual((quest["bosses"], quest["waves"]),
			([{"kind": 681, "behavior": "guarded"}], [{"kinds": [675, 676, 677], "door": {"kind": 37, "x": 11, "y": 87}}]))
		gold = self.town["coins"]
		self.assertEqual(self.done(self.fight([(681, 10, 92)]))["changes"], [])	# nothing can hurt it now
		self.assertEqual((self.number_of(681), self.town["coins"]), (1, gold))
		self.assertEqual(len(self.done(self.fight([wave.pop(), (681, 10, 92)]))["changes"]), 1)
		result = self.done(self.fight(wave))
		self.assertEqual(result["status"]["quest"]["waves"], [])
		self.assertEqual(result["changes"][len(wave):], [{"type": "removed", "item": {"kind": 37, "x": 11, "y": 87}}])
		result = self.done(self.fight([(681, 10, 92)]))
		self.assertEqual([change["item"]["kind"] for change in result["changes"]], [681, 628, 628])
		self.assertEqual((self.town["idCurrentTreasure"], result["got"][0], self.progress(result)), (26, {"resource": "gold", "amount": 550}, (25, 1, 1)))

		self.assertEqual(self.progress(self.quest(26)), (26, 0, 4))
		for ref in [ref for ref in self.refs() if ref[0] == 1206]:
			self.done(self.fight(self.units_near(*ref[1:]) or [(TREE, 1, 1)]))
			result = self.done(self.on(*ref, "collect"))
		self.assertEqual((self.town["idCurrentTreasure"], self.town["store"].get("274")), (27, 1))	# a building
		self.assertIn({"kind": 274, "count": 1}, result["got"])

	def test_quest_that_flash_began(self):
		"""Flash removes everything from the border when it loads the map, only the variables stay."""
		self.put(SOLDIER, 5, 5)
		self.town.update(idCurrentTreasure=21, timestampLastTreasure=self.time - 5 * 3600, currentQuestVars={"spawned": True, "activators": ["1", "3"]})
		village = self.come()
		self.assertEqual((self.progress(village), self.number_of(498, 499), self.number_of(614)), ((21, 2, 5), 2, 0))
		self.assertEqual([item[1:3] for item in self.town["items"] if item[0] == 498], [[91, 91]])
		self.assertEqual(self.number_of(SOLDIER), 1)
		before = [item[:3] for item in self.town["items"] if item[0] != SOLDIER]
		self.come(3)
		self.assertEqual([item[:3] for item in self.town["items"] if item[0] != SOLDIER][:len(before)], before)
		# the boss is dead, but the treasure was not taken
		self.town["currentQuestVars"].update(activators=["1", "2", "3"], boss=[0])
		self.town["items"][:] = [item for item in self.town["items"] if item[1] >= 20]
		village = self.come()
		self.assertEqual(self.progress(village), (21, 4, 5))
		self.assertEqual([item["ready"] for item in village["items"] if item["kind"] == 499], [0])
		# it was taken, but Flash was closed before the end
		self.town["currentQuestVars"]["treasure"] = [0]
		self.come()
		self.assertEqual((self.town["idCurrentTreasure"], self.town["currentQuestVars"]), (22, {}))

	def test_all_quests(self):
		"""Everything is on the map once, the texts exist and it can be finished."""
		for number, quest in self.quests().items():
			if "tiles" not in quest:
				continue
			self.town["items"][:] = self.town["items"][:1]
			self.time += 5 * 3600
			village = self.quest(number)
			for step in range(20):
				if self.town["idCurrentTreasure"] != number:
					break
				self.assertTrue(village["quest"]["place"], number)
				enemies = [(item["kind"], item["x"], item["y"]) for item in village["items"] if item["enemy"]]
				self.done(self.fight(enemies or [(TREE, 1, 1)]))
				ready = [item for item in self.open()["items"] if item["ready"] == 0]
				if ready:
					self.done(self.on(ready[0]["kind"], ready[0]["x"], ready[0]["y"], "collect"))
				village = self.come()
			self.assertEqual(self.town["idCurrentTreasure"], (number + 1) % 30)
			self.assertEqual(village["quest"]["step"], village["quest"]["steps"])

	def test_random_enemies_and_quests(self):
		"""They come as well, but not to the land of the quest."""
		village = self.quest(28)
		corner = lambda item: not (20 <= item["x"] < 80 or 20 <= item["y"] < 80)
		self.assertTrue(18 <= sum(item["enemy"] and not corner(item) for item in village["items"]) <= 24)
		self.assertEqual({item["kind"] for item in village["items"] if corner(item)}, {kind for _, things in self.quests()[28]["tiles"].values() for kind in things})

	# packs and offers -------------------------------------------------------------------------------------------------
	def test_packs(self):
		catalog = self.client.get("/web/api/catalog?player=" + self.player).json
		pack = {pack["id"]: pack for pack in catalog["packs"]}[1]
		self.assertEqual((pack["price"], pack["left"], pack["discounts"]), ({"resource": "gold", "amount": 50}, 1, [{"count": 2, "percent": 10}, {"count": 8, "percent": 15}]))
		self.assertAlmostEqual(sum(unit["chance"] for unit in pack["units"]), 100, delta=0.5)
		self.assertTrue({str(unit["kind"]) for unit in pack["units"]} <= set(catalog["kinds"]))
		known = self.open()["kinds"]	# these are not sent again
		buy = lambda number, count: {"type": "buyPack", "id": number, "count": count}
		self.refused(buy(1, 2), "limit")
		self.refused(buy(999, 1), "notFound")
		result = self.done(buy(1, 1))
		got, = result["got"]
		self.assertIn(got["kind"], [unit["kind"] for unit in pack["units"]])
		self.assertEqual((self.town["store"], self.town["coins"], self.save["privateState"]["unitPacks"]), ({str(got["kind"]): 1}, 99950, {"1": 1}))
		self.assertIn(str(got["kind"]), {**known, **result["kinds"]})
		self.refused(buy(1, 1), "notFound")
		self.assertNotIn(1, [pack["id"] for pack in self.client.get("/web/api/catalog?player=" + self.player).json["packs"]])

		self.save["playerInfo"]["cash"] = 169
		self.refused(buy(4, 9), "limit")
		self.refused(buy(4, 8), "notEnough", "cash")	# 25 * 8 * 0.85
		self.save["playerInfo"]["cash"] = 170
		result = self.done(buy(4, 8))
		self.assertEqual((sum(entry["count"] for entry in result["got"]), len(result["got"]), self.save["playerInfo"]["cash"]), (8, 8, 0))
		self.save["playerInfo"]["cash"] = 11
		self.done(buy(3, 2))	# ceil(10.8)
		self.assertEqual(self.save["playerInfo"]["cash"], 0)

	def test_collections(self):
		state = self.save["privateState"]
		load = lambda: {one["id"]: one for one in self.client.get("/web/api/collections?player=" + self.player).json["collections"]}
		state["boughtUnits"], state["unitCollectionsCompleted"] = [572, 515], []
		found = load()
		self.assertEqual((len(found), found[3]["name"], found[3]["done"]), (128, "ARCHERS II", False))
		self.assertEqual([(unit["kind"], unit["price"]["amount"], unit["owned"]) for unit in found[3]["units"]], [(572, 2, True), (515, 2, True), (573, 2, False), (574, 2, False)])
		self.assertEqual([unit["price"]["amount"] for unit in found[6]["units"]], [5, 7, 9, 5])
		buy = lambda number, kind: {"type": "buyCollected", "collection": number, "kind": kind}
		claim = {"type": "claimCollection", "id": 3}
		self.save["playerInfo"]["cash"] = 3
		self.refused(claim, "notReady")
		self.refused(buy(3, 572), "notAllowed")
		self.refused(buy(3, 603), "notFound")
		self.refused(buy(999, 573), "notFound")
		self.assertEqual(self.done(buy(3, 573))["got"], [{"kind": 573, "count": 1}])
		self.assertEqual((self.save["playerInfo"]["cash"], self.town["store"]["573"]), (1, 1))
		self.refused(buy(3, 574), "notEnough", "cash")
		self.save["playerInfo"]["cash"] = 2
		self.done(buy(3, 574))
		self.assertEqual(self.done(claim)["got"], [{"resource": "cash", "amount": 1}])
		self.assertEqual((self.save["playerInfo"]["cash"], state["unitCollectionsCompleted"], load()[3]["done"]), (1, [3], True))
		self.refused(claim, "notAllowed")
		self.refused({"type": "claimCollection", "id": 0}, "notFound")

	def test_chance_of_packs(self):
		config = {pack["id"]: pack for pack in get_game_config()["unit_packs"]}
		special = {unit["id"] for unit in config[4]["custom"]}
		asked = []
		def choices(names, weights):
			asked.append((names, weights))
			return [names[0]]
		with mock.patch("random.choices", choices):
			packs.draw(config[4], 1)
		(categories, shares), (kinds, _) = asked
		self.assertEqual((categories, [round(share, 4) for share in shares], set(kinds)), (["custom", "2"], [0.15, 0.85], special))
		with mock.patch("random.choices", lambda names, weights: [names[-1]]):
			drawn = packs.draw(config[4], 3)
		self.assertEqual(len(set(drawn)), 3)
		self.assertTrue(all(int(get_item_from_id(kind)["pack_category"]) == 2 for kind in drawn))

	def test_offers(self):
		offers = {offer["id"]: offer for offer in self.client.get("/web/api/catalog?player=" + self.player).json["offers"]}
		self.assertEqual(list(offers), [65, 33, 11, 7, 6, 5, 3, 1])
		self.assertEqual([entry["chance"] for entry in offers[11]["surprise"]], [35, 35, 20, 10])
		buy = lambda number, *picks: {"type": "buyOffer", "id": number, "picks": list(picks)}
		self.save["playerInfo"]["cash"] = 1000
		self.refused(buy(2), "notFound")
		self.refused(buy(65), "notAllowed")
		self.refused(buy(65, 2016, 2016, 757), "notAllowed")
		self.refused(buy(1, 27), "notAllowed")
		mana = self.save["privateState"]["mana"]
		result = self.done(buy(65, 2016, 2055, 757))
		self.assertEqual((self.town["store"], self.save["privateState"]["mana"], self.save["playerInfo"]["cash"]), ({"2016": 1, "2055": 1, "757": 1}, mana + 5, 940))
		self.assertEqual(result["got"][0], {"resource": "xp", "amount": 1000})
		self.done(buy(5))
		self.assertEqual((self.town["store"]["575"], self.town["store"]["502"]), (4, 2))
		with mock.patch("random.choices", lambda names, weights: [names[weights.index(10)]]):
			self.assertEqual(self.done(buy(11))["got"][-1], {"kind": 651, "count": 1})
		self.save["playerInfo"]["cash"] = 24
		self.refused(buy(1), "notEnough", "cash")

	# nests ------------------------------------------------------------------------------------------------------------
	def nest(self, order, name="dragons", **more):
		return {"type": "nest", "nest": name, "do": order, **more}

	def test_nest(self):
		state, cash = self.save["privateState"], {"resource": "cash", "amount": 50}
		self.assertIsNone(self.open()["dragons"])
		self.refused(self.nest("activate", resource="cash"), "notAllowed")
		self.put(DRAGONS, 52, 55)
		state.update(dragonNestActive=0, dragonNumber=0, stepNumber=0, timeStampTakeCare=0)
		village = self.open()
		self.assertEqual(village["dragons"], {"kind": 638, "activate": [cash, {"resource": "gold", "amount": 100000}], "step": 0, "steps": 10, "ready": None, "skip": None})
		self.assertIn("638", village["kinds"])
		for order in ("step", "skip", "take"):
			self.refused(self.nest(order), "notAllowed")
		self.refused(self.nest("activate", resource="wood"), "notAllowed")
		self.assertEqual(self.post(self.nest("activate")).status_code, 400)
		self.done(self.nest("activate", resource="gold"))
		self.assertEqual(self.town["coins"], 0)
		self.refused(self.nest("activate", resource="cash"), "notAllowed")
		self.refused(self.nest("skip"), "notAllowed")
		nest = self.done(self.nest("step"))["status"]["dragons"]
		self.assertEqual((nest["step"], nest["ready"], nest["skip"]), (1, self.time + 21600, {"resource": "cash", "amount": 3}))
		self.refused(self.nest("step"), "notReady")
		self.assertEqual(self.done(self.nest("skip"))["status"]["dragons"]["step"], 2)
		self.assertEqual(self.save["playerInfo"]["cash"], 97)
		for step in range(3, 11):
			self.time += 21600
			nest = self.done(self.nest("step"))["status"]["dragons"]
			self.assertEqual(nest["step"], step)
		self.refused(self.nest("take"), "notReady")
		self.refused(self.nest("step"), "notReady")
		self.assertEqual(self.done(self.nest("skip"))["status"]["dragons"], {**nest, "ready": None, "skip": None})
		self.refused(self.nest("step"), "notAllowed")
		result = self.done(self.nest("take"))
		self.assertEqual((result["got"], self.town["store"]), ([{"kind": 638, "count": 1}], {"638": 1}))
		self.assertEqual((result["status"]["dragons"]["kind"], result["status"]["dragons"]["step"], state["dragonNumber"]), (649, 0, 1))
		self.done(self.nest("step"))
		self.assertEqual(self.done(self.nest("skip"))["status"]["dragons"]["skip"]["amount"], 15)

		state.update(dragonNumber=5, stepNumber=10, timeStampTakeCare=0)
		result = self.done(self.nest("take"))	# the last one
		self.assertEqual((result["got"][0]["kind"], result["status"]["dragons"]["activate"][0], state["dragonNestActive"]), (695, cash, 0))

	def test_nest_of_monsters(self):
		self.put(MONSTERS, 52, 55)
		self.save["privateState"].update(monsterNestActive=1, monsterNumber=1, stepMonsterNumber=4, timeStampTakeCareMonster=self.time)
		nest = self.open()["monsters"]
		self.assertEqual((nest["kind"], nest["step"], nest["ready"], nest["skip"]["amount"]), (713, 4, self.time + 21600, 7))
		self.done(self.nest("skip", "monsters"))
		self.assertEqual((self.save["privateState"]["stepMonsterNumber"], self.save["playerInfo"]["cash"]), (5, 93))

	# format and pictures ----------------------------------------------------------------------------------------------
	def test_wrong_bonuses(self):
		ref = {"kind": 1, "x": 1, "y": 1}
		before = copy.deepcopy(self.save)
		for command in ({"type": "did", "watch": "all", "count": 1}, {"type": "did", "watch": "zoom", "count": 0}, {"type": "did", "watch": "zoom", "count": True},
				{"type": "buyPack", "id": 1, "count": -1}, {"type": "buyPack", "id": "1", "count": 1}, {"type": "buyOffer", "id": 65, "picks": [1, "2"]},
				{"type": "buyOffer", "id": 65}, {"type": "nest", "nest": "birds", "do": "step"}, {"type": "nest", "nest": "dragons", "do": "sell"},
				{"type": "nest", "nest": "dragons", "do": "step", "resource": 1}, {"type": "capture", "unit": ref}, {"type": "mix", "item": 1}, {"type": "skipGoal"},
				{"type": "nest", "nest": ["dragons"], "do": "step"}):
			self.assertEqual(self.post(command).status_code, 400, command)
		self.assertEqual(self.save, before)

	def test_pictures(self):
		goal = next(goal for goal in get_game_config()["goals"] if goal["image"] != "none")
		for name in (goal["image"], goal["characters"], "first.png", "day3.png"):
			result = self.client.get("/web/api/pictures/" + name)
			self.assertEqual((name, result.status_code, result.mimetype.split("/")[0]), (name, 200, "image"))
			result.close()
		for name in ("none", "nothing.png", "..%2F..%2Fserver.py", "b_1.png", "frame.png"):	# the last two exist
			self.assertEqual(self.client.get("/web/api/pictures/" + name).status_code, 404, name)

	def test_speed_of_bonuses(self):
		for index in range(1000):
			self.put(HOUSE if index % 2 else SOLDIER, index % 100, index // 100)
		self.with_goals(*range(2000))
		start = time.perf_counter()
		for _ in range(5):
			self.done({"type": "did", "watch": "zoom", "count": 1})
		self.assertLess((time.perf_counter() - start) / 5, 0.5)	# much faster, but not on every computer

	def test_two_commands_at_the_same_time(self):
		self.town["wood"] = int(get_item_from_id(HOUSE)["cost"])	# enough for one
		body = {"player": self.player, "session": self.session, "number": 1}
		answers = self.at_the_same_time([{**body, "command": self.build(HOUSE, x, 50)} for x in (50, 55)])
		self.assertEqual(answers[0].json, answers[1].json)	# the same number, only one was done
		self.assertEqual((len(self.town["items"]), self.town["wood"]), (2, 0))
		self.assertEqual(self.disk()["maps"][0]["items"], self.town["items"])

	# errors -----------------------------------------------------------------------------------------------------------
	def test_failing_save(self):
		self.put(HOUSE, 50, 50)
		sessions.save_session(self.player)
		memory, disk = copy.deepcopy(self.save), self.disk()
		command = self.on(HOUSE, 50, 50, "sell")
		with mock.patch("storage.os.fsync", side_effect=OSError("disk full")):
			result = self.post(command)
		self.assertEqual((result.status_code, result.json), (503, {"error": "notSaved"}))
		self.assertIs(sessions.session(self.player), self.save)
		self.assertEqual((self.save, self.disk()), (memory, disk))
		self.town = self.save["maps"][0]
		self.done(command)	# the number was not used up

	def test_malformed_requests(self):
		self.put(HOUSE, 50, 50)
		item, good = {"kind": HOUSE, "x": 50, "y": 50}, {"x": 52, "y": 50, "orientation": 0}
		wrong = [None, [], "sell", {}, {"type": 1}, {"type": []}, {"type": "sell"}, {"type": "sell", "item": [HOUSE, 50, 50]},
			{"type": "move"}, {"type": "move", "moves": {}}, {"type": "move", "moves": []}, {"type": "move", "moves": [None]},
			{"type": "move", "moves": [{"item": item}]}, {"type": "move", "moves": [{"item": item, **good}] * 5001}, {"type": "__class__"}]
		for value in (True, None, "50", 50.0, [50], {}, float("nan"), float("inf")):
			wrong.append({"type": "collect", "item": {**item, "x": value}})
			wrong.append({"type": "sell", "item": {**item, "kind": value}})
			wrong.append({**self.build(HOUSE, 55, 55), "orientation": value})
			wrong.append({**self.build(HOUSE, 55, 55), "kind": value})
			wrong.append({"type": "move", "moves": [{"item": item, **good}, {"item": item, **good, "y": value}]})
		memory = copy.deepcopy(self.save)
		for command in wrong:
			with self.subTest(str(command)[:200]):
				self.assertEqual(self.post(command).status_code, 400)
		command = self.on(HOUSE, 50, 50, "sell")
		for field in ("player", "session", "number"):
			for value in (None, 1.5, True, [], {}):
				self.assertEqual(self.post(command, **{field: value}).status_code, 400, (field, value))
		for body in (b"", b"{", b"[]", b"null", b"\xff", b"[" * 100000, b'{"number": ' + b"9" * 5000 + b"}", b" " * 2000000):
			for page in ("open", "command"):
				self.assertEqual(self.client.post("/web/api/" + page, data=body, content_type="application/json").status_code, 400, body[:20])
		self.assertEqual(self.client.post("/web/api/open", json={"player": 5}).status_code, 400)
		self.assertEqual(self.save, memory)
		self.done(command)

	def test_other_sites_are_refused(self):
		self.put(HOUSE, 50, 50)
		body = json.dumps({"player": self.player, "session": self.session, "number": 1, "command": self.on(HOUSE, 50, 50, "sell")})
		for page in ("open", "command"):
			for content_type in ("text/plain", "application/x-www-form-urlencoded", None):
				self.assertEqual(self.client.post("/web/api/" + page, data=body, content_type=content_type).status_code, 415)
			for origin in ("http://example.com", "null", "http://localhost:5050", "http://localhost.example.com", ""):
				result = self.client.post("/web/api/" + page, data=body, content_type="application/json", headers={"Origin": origin})
				self.assertEqual(result.status_code, 403, origin)
				self.assertNotIn("Access-Control-Allow-Origin", result.headers)
		result = self.client.post("/web/api/command", data=body, content_type="application/json; charset=utf-8", headers={"Origin": "http://localhost"})
		self.assertTrue(result.json["ok"])
		self.assertNotIn("Set-Cookie", result.headers)

	# neighbors --------------------------------------------------------------------------------------------------------
	def neighbors(self):
		result = self.client.get("/web/api/neighbors", query_string={"player": self.player})
		self.assertEqual(result.status_code, 200)
		return result.json["neighbors"]

	def friend(self):
		"""Another save with a mill, two farms and more"""
		number = sessions.new_village("Friend")
		town = sessions.session(number)["maps"][0]
		town.update(items=[[kind, x, 45, 0, 0, 0, [], {}] for kind, x in ((TOWN_HALL, 45), (GOLD_MINE, 50), (GOLD_MINE, 55), (GOLD_MINE, 60), (SHEEP_RANCH, 65), (SHEEP_RANCH, 70), (STABLE, 40), (HOUSE, 35), (SOLDIER, 30), (TROLL, 31))],
			coins=77, level=9, xp=1234, expansions=[13, 14, 15])
		sessions.save_session(number)
		self.addCleanup(self.forget, number)
		return number

	def forget(self, number):
		os.remove(os.path.join("saves", number + ".save.json"))
		getattr(sessions, "__saves").pop(number)

	def test_neighbors(self):
		friend = self.friend()
		found = self.neighbors()
		self.assertNotIn(self.player, [one["id"] for one in found])
		king = found.pop()
		self.assertEqual((king["id"], king["name"], king["level"], king["xp"]), ("100000031", "Arthur", 24, int(get_game_config()["levels"][24]["exp_required"])))
		self.assertEqual(self.client.get("/web/" + king["picture"]).status_code, 200)
		self.assertEqual([one["xp"] for one in found], sorted(one["xp"] for one in found))
		self.assertEqual(next(one for one in found if one["id"] == friend), {"id": friend, "name": "Friend", "level": 9, "xp": 1234, "picture": "/img/profile/default.jpg", "assist": True})
		self.assertEqual(self.client.get("/img/profile/default.jpg").status_code, 200)
		self.assertIn("AcidCaos", [one["name"] for one in found])
		for level, number in ((10, "100000030"), (21, "100000032")):
			self.town["level"] = level
			self.assertEqual(self.neighbors()[-1]["id"], number)

	def test_every_neighbor_can_be_visited(self):
		for number in [one["id"] for one in self.neighbors()] + ["100000030", "100000032"]:
			before = json.dumps(sessions.neighbor_save(number))
			result = self.done({"type": "visit", "neighbor": number})
			village = result["village"]
			self.assertEqual((village["visit"]["id"], village["visit"]["left"], village["readOnly"]), (number, 5, True))
			self.assertTrue(village["items"])
			if number in ("AcidCaos", "100000030", "100000031", "100000032"):
				self.assertGreaterEqual(len(village["visit"]["buildings"]), 5)
			self.assertFalse(any(item["own"] or item["enemy"] or item["ready"] or item["activity"] for item in village["items"]))
			self.assertEqual(village["player"]["id"], self.player)
			self.assertEqual(json.dumps(sessions.neighbor_save(number)), before)
			self.assertIsNone(self.open()["visit"])
		for number in (self.player, "x", "../x", ""):
			self.refused({"type": "visit", "neighbor": number}, "notFound")

	def test_assist(self):
		friend = self.friend()
		self.refused(self.on(GOLD_MINE, 50, 45, "assist"), "notAllowed")
		visit = self.done({"type": "visit", "neighbor": friend})["village"]
		self.assertEqual([one["x"] for one in visit["visit"]["buildings"]], [50, 55, 60, 65, 70])
		self.assertEqual((visit["resources"]["gold"], visit["level"], visit["visit"]["name"]), (77, 9, "Friend"))
		self.refused(self.on(HOUSE, 35, 45, "assist"), "notFound")
		self.refused({"type": "claimDaily"}, "notAllowed")
		honor = self.save["playerInfo"].get("honor_points") or 0
		for index, (kind, x) in enumerate(((GOLD_MINE, 50), (GOLD_MINE, 55), (GOLD_MINE, 60), (SHEEP_RANCH, 65), (SHEEP_RANCH, 70))):
			result = self.done(self.on(kind, x, 45, "assist"))
			self.assertEqual((result["status"]["visit"]["left"], result["got"]), (4 - index, [{"resource": "gold", "amount": 10}, {"resource": "xp", "amount": 3}]))
			if index == 0:
				self.refused(self.on(kind, x, 45, "assist"), "notFound")
		self.refused(self.on(SHEEP_RANCH, 70, 45, "assist"), "limit")
		self.assertEqual((self.town["coins"], self.town["xp"], self.save["playerInfo"]["honor_points"]), (100050, 5015, honor + 1))
		self.assertEqual(sessions.session(friend)["maps"][0]["receivedAssists"], {self.player: [[50, 45, GOLD_MINE], [55, 45, GOLD_MINE], [60, 45, GOLD_MINE], [65, 45, SHEEP_RANCH], [70, 45, SHEEP_RANCH]]})
		self.assertFalse(next(one for one in self.neighbors() if one["id"] == friend)["assist"])
		self.open()
		self.assertEqual(self.done({"type": "visit", "neighbor": friend})["village"]["visit"]["left"], 0)
		self.time += 24 * 3600
		self.open()
		self.assertEqual(self.done({"type": "visit", "neighbor": friend})["village"]["visit"]["left"], 5)

	def test_answer_helper(self):
		friend = self.friend()
		self.put(GOLD_MINE, 50, 45)
		self.put(SHEEP_RANCH, 60, 45)
		self.town["receivedAssists"] = {friend: [[50, 45, GOLD_MINE], [60, 45, SHEEP_RANCH], [30, 30, GOLD_MINE], [45, 45, TOWN_HALL]], "gone": [[50, 45, GOLD_MINE]]}
		self.written()
		self.assertEqual(self.open()["helpers"], [{"id": friend, "name": "Friend", "picture": "/img/profile/default.jpg", "count": 4}, {"id": "gone", "name": "", "picture": "/img/profile/default.jpg", "count": 1}])
		result = self.done({"type": "answerHelper", "id": friend, "accept": True})
		gold, food = (int(get_item_from_id(kind)["collect"]) // 4 for kind in (GOLD_MINE, SHEEP_RANCH))
		self.assertEqual(result["got"], [{"resource": "gold", "amount": gold}, {"resource": "food", "amount": food}, {"resource": "xp", "amount": 20}])
		self.assertEqual([one["id"] for one in result["status"]["helpers"]], ["gone"])
		self.assertEqual(self.done({"type": "answerHelper", "id": "gone", "accept": False})["got"], [])
		self.assertEqual(self.town["receivedAssists"], {})
		self.refused({"type": "answerHelper", "id": friend, "accept": True}, "notFound")

	def test_goals_of_neighbors(self):
		private = self.save["privateState"]
		for name in ("completedMissions", "rewardedMissions"):
			private[name] = [number for number in private[name] if number not in (44, 102)]
		self.written()
		self.assertIn("Visit Arthur!", [goal["title"] for goal in self.open()["goals"]])
		friend = self.friend()	# another save, its id is no number
		self.assertEqual(self.done({"type": "visit", "neighbor": friend})["village"]["visit"]["id"], friend)
		self.assertNotIn("44", self.save.get("webGoals", {}))
		self.open()
		village = self.done({"type": "visit", "neighbor": "100000030"})["village"]
		self.assertEqual(village["goals"], [])
		buildings, finished = village["visit"]["buildings"], []
		for ref in buildings[:5]:
			finished += self.done({"type": "assist", "item": ref})["goals"]
		self.assertEqual([goal["id"] for goal in finished], [44, 102])

	# islands ----------------------------------------------------------------------------------------------------------
	TROLLS, SECOND, THIRD, FOURTH = "100000006", "100000007", "100000008", "100000012"

	def sail(self, count=3, island=TROLLS, difficulty=1):
		"""To an island with soldiers, which stand in the village already."""
		result = self.post({"type": "startIsland", "island": island, "difficulty": difficulty, "army": [{"kind": SOLDIER, "count": count}]})
		self.assertEqual((result.status_code, result.json["ok"]), (200, True), result.json)
		self.number += 1
		return result.json["village"]

	def on_island(self, command):
		result = self.post(command)
		self.assertEqual((result.status_code, result.json["ok"]), (200, True), result.json)
		self.number += 1
		self.assertEqual(self.disk(), json.loads(json.dumps(self.save)))
		return result.json

	@staticmethod
	def on_board(items, unit=True, **wanted):
		return [{key: item[key] for key in ("kind", "x", "y")} for item in items
			if (get_item_from_id(item["kind"])["type"] == "u") == unit and all(item[key] == value for key, value in wanted.items())]

	def trolls(self):
		"""Opens the second town."""
		self.save["privateState"]["maps"] = [{"r": "h"}, {"r": "t"}]
		result = self.client.post("/web/api/open", json={"player": self.player, "town": 1})
		self.session, self.number = result.json["session"], 0
		return result.json["village"]

	def test_buy_town(self):
		offer = {"level": 20, "prices": [{"resource": "gold", "amount": 100000}, {"resource": "cash", "amount": 22}]}
		self.assertEqual(self.open()["towns"], {"current": 0, "list": [{"race": "humans", "level": 20, "name": "My Empire"}], "offer": offer})
		opened = self.client.post("/web/api/open", json={"player": self.player, "town": 1}).json
		self.assertEqual(opened["village"]["towns"]["current"], 0)	# not bought yet
		self.open()
		self.town["level"] = 19
		self.refused({"type": "buyTown", "resource": "gold"}, "level")
		self.town.update(level=20, coins=99999)
		self.refused({"type": "buyTown", "resource": "gold"}, "notEnough", "gold")
		self.assertEqual(self.post({"type": "buyTown", "resource": "wood"}).status_code, 400)
		status = self.done({"type": "buyTown", "resource": "cash"})["status"]
		self.assertEqual((status["resources"]["cash"], status["resources"]["gold"]), (78, 99999))
		self.assertEqual((len(status["towns"]["list"]), status["towns"]["offer"]), (2, None))
		self.assertEqual(self.save["privateState"]["maps"], [{"r": "h"}, {"r": "t"}])
		self.refused({"type": "buyTown", "resource": "cash"}, "notAllowed")

	def test_buy_town_with_gold(self):
		self.assertEqual(self.done({"type": "buyTown", "resource": "gold"})["status"]["resources"]["gold"], 0)

	def test_second_town(self):
		first = copy.deepcopy(self.town)
		village, second = self.trolls(), self.save["maps"][1]
		self.assertEqual((village["towns"]["current"], village["level"]), (1, second["level"]))
		self.assertTrue(any(item["own"] for item in village["items"] if item["kind"] == 289))
		second.update(coins=5000, level=20, xp=5000)
		second["expansions"] = [13, 14]
		second["items"] = [item for item in second["items"] if item[0] == 289]
		self.trolls()
		result = self.done({"type": "build", "kind": 307, "x": 60, "y": 45, "orientation": 0})
		self.assertEqual(result["changes"][0]["item"]["kind"], 307)
		self.assertIn(307, [item[0] for item in second["items"]])
		self.assertEqual(self.town, first)
		self.assertEqual(self.disk()["maps"][0], json.loads(json.dumps(first)))

	def test_goals_of_each_town(self):
		self.save["privateState"]["maps"] = [0, 1]
		second = self.save["maps"][1]
		second.update(items=[], race="t", level=20, coins=1000)
		self.with_goals()	# the first one has finished all of them
		self.assertEqual(self.open()["goals"], [])
		before = copy.deepcopy(self.save["privateState"]["completedMissions"])
		opened = self.client.post("/web/api/open", json={"player": self.player, "town": 1}).json
		self.session, self.number = opened["session"], 0
		goals = {goal["id"]: goal for goal in opened["village"]["goals"]}
		self.assertIn(1, goals)
		self.assertEqual(goals[6]["done"], 0)
		self.assertEqual(self.done({"type": "did", "watch": "zoom", "count": 14})["goals"], [])
		self.assertEqual(self.save["webTownGoals"]["1"]["steps"], {"6": 14})
		self.assertEqual([goal["id"] for goal in self.done({"type": "did", "watch": "zoom", "count": 1})["goals"]], [6])
		self.assertEqual(self.save["webTownGoals"], {"1": {"steps": {}, "finished": [6]}})
		self.assertEqual(second["coins"], 1000 + goals[6]["reward"]["amount"])
		self.assertEqual((self.save["privateState"]["completedMissions"], self.save.get("webGoals", {})), (before, {}))
		again = self.client.post("/web/api/open", json={"player": self.player, "town": 1}).json["village"]["goals"]
		self.assertNotIn(6, [goal["id"] for goal in again])

	def test_shop_of_each_town(self):
		orc_house, crusher, troll_house = 1445, get_item_from_id(1433), 307
		self.trolls()
		self.save["maps"][1]["level"] = 20
		crusher["in_store"], before = "0", crusher["in_store"]	# the server changes this every few days
		try:
			kinds = [{entry["kind"]["id"]: entry["kind"] for entry in self.client.get(f"/web/api/catalog?player={self.player}&town={town}").json["entries"]} for town in (0, 1)]
			self.assertNotIn(troll_house, kinds[0])
			self.assertIn(troll_house, kinds[1])
			for shop in kinds:
				self.assertTrue(rules.ORC_BUILDINGS <= set(shop))
				self.assertEqual(shop[1433]["trains"], 2027)
			self.open()
			self.town.update(level=20, coins=100000)
			self.done({"type": "build", "kind": 1433, "x": 60, "y": 45, "orientation": 0})
			self.refused({"type": "build", "kind": troll_house, "x": 70, "y": 45, "orientation": 0}, "notAllowed")
		finally:
			crusher["in_store"] = before
		self.assertTrue(next(item["own"] for item in self.open()["items"] if item["kind"] == 1433))
		# the orcs that are trained there are soldiers of the humans
		self.put(1433, 50, 50)
		self.open()
		self.done(self.on(1433, 50, 50, "train"))
		self.time += 3 * 24 * 3600
		self.done(self.on(1433, 50, 50, "finishTraining"))
		self.assertTrue(next(item["own"] for item in self.open()["items"] if item["kind"] == 2027))

	def test_magic(self):
		state = self.save["privateState"]
		village = self.open()
		book = village["spellbook"]
		self.assertEqual(village["magic"], {"mana": state["mana"], "learned": {}})
		self.assertEqual((len(book["spells"]), book["ranks"], book["manaAmount"]), (15, [25, 50], 5))
		self.assertEqual({key: book["spells"][0][key] for key in ("id", "name", "mana", "level", "prices")}, {
			"id": 2, "name": "Fire Havoc", "mana": 5, "level": 35, "prices": [{"resource": "gold", "amount": 1000}, {"resource": "cash", "amount": 35}]})
		for name in ("magic_fire.jpg", "prev_magic_fire.jpg", "mago_altar.png"):
			self.assertEqual(self.client.get("/web/api/pictures/" + name).status_code, 200)

		self.refused({"type": "castSpell", "id": 2}, "notFound")
		self.refused({"type": "learnSpell", "id": 1, "resource": "gold"}, "notFound")
		self.refused({"type": "learnSpell", "id": 2, "resource": "gold"}, "level")
		self.save["playerInfo"]["cash"] = 50
		result = self.done({"type": "learnSpell", "id": 2, "resource": "cash"})	# at any level
		self.assertEqual((result["status"]["magic"], result["status"]["resources"]["cash"]), ({"mana": 5, "learned": {"2": 0}}, 15))
		self.refused({"type": "learnSpell", "id": 2, "resource": "cash"}, "notAllowed")
		self.refused({"type": "learnSpell", "id": 6, "resource": "cash"}, "notEnough", "cash")
		self.assertEqual(self.done({"type": "castSpell", "id": 2})["status"]["magic"], {"mana": 0, "learned": {"2": 1}})
		self.refused({"type": "castSpell", "id": 2}, "notAllowed")

		self.town.update(level=40, xp=int(get_game_config()["levels"][39]["exp_required"]), coins=45100)
		result = self.done({"type": "learnSpell", "id": 6, "resource": "gold"})
		self.assertEqual((result["status"]["magic"]["mana"], result["status"]["resources"]["gold"]), (15, 20100))
		self.assertEqual(result["kinds"]["630"]["name"], "Summoned Golem")
		self.assertEqual(self.done({"type": "buyMana", "resource": "gold"})["status"]["magic"]["mana"], 20)
		self.refused({"type": "buyMana", "resource": "gold"}, "notEnough", "gold")
		result = self.done({"type": "buyMana", "resource": "cash"})["status"]
		self.assertEqual((result["magic"]["mana"], result["resources"]["cash"], result["resources"]["gold"]), (25, 14, 100))
		self.assertIn("630", self.open()["kinds"])
		self.assertEqual(self.post({"type": "buyMana", "resource": "wood"}).status_code, 400)

	def test_magic_on_an_island(self):
		"""It is paid at once, also if the battle is lost."""
		self.save["privateState"].update(mana=12, magics={"2": 3, "6": 0})
		for n in range(3):
			self.put(SOLDIER, 40 + n, 50)
		self.open()
		village = self.sail()
		self.assertEqual((village["magic"]["mana"], len(village["spellbook"]["spells"])), (12, 15))
		self.assertIn("630", village["kinds"])
		status = self.done({"type": "castSpell", "id": 2})["status"]
		self.assertEqual((status["magic"], status["storage"], status["island"]["result"]), ({"mana": 7, "learned": {"2": 4, "6": 0}}, [], None))
		self.refused({"type": "castSpell", "id": 6}, "notAllowed")
		self.done({"type": "leaveIsland"})
		self.refused({"type": "castSpell", "id": 2}, "notAllowed")
		self.assertEqual(self.save["privateState"]["mana"], 7)

	def test_island_from_the_second_town(self):
		self.trolls()
		second, first = self.save["maps"][1], copy.deepcopy(self.town)
		second["level"] = 20
		second["items"] += [[528, 60 + n, 60, 0, 0, 0, [], {}] for n in range(3)]
		self.trolls()
		coins, xp = second["coins"], second["xp"]
		result = self.post({"type": "startIsland", "island": self.TROLLS, "difficulty": 1, "army": [{"kind": 528, "count": 3}]})
		self.assertTrue(result.json["ok"], result.json)
		self.number += 1
		self.assertEqual(len(self.on_board(result.json["village"]["items"], own=True)), 3)
		enemies = self.on_board(result.json["village"]["items"], enemy=True)
		self.on_island({"type": "fight", "killed": enemies[:3], "lost": []})
		self.on_island({"type": "leaveIsland"})
		self.assertGreater((second["coins"], second["xp"]), (coins, xp))
		self.assertEqual(self.town, first)

	def test_island(self):
		for n in range(5):
			self.put(SOLDIER, 40 + n, 50)
		self.put(PEASANT, 40, 51)
		private, info = self.save["privateState"], self.save["playerInfo"]
		overview = self.client.get("/web/api/islands?player=" + self.player).json
		self.assertEqual(overview["army"], [{"kind": SOLDIER, "count": 5, "limit": 0, "god": False}])
		first, second = overview["islands"][:2]
		self.assertEqual((first["id"], first["locked"], first["playable"], first["stars"], first["gold"]), (self.TROLLS, False, True, 0, [2250, 3375, 4500]))
		self.assertTrue(second["locked"])
		self.assertEqual(len(overview["islands"]), 28)

		for more, reason in (({"island": self.SECOND}, "notAllowed"), ({"difficulty": 2}, "notAllowed"), ({"difficulty": 0}, "notAllowed"), ({"island": "1"}, "notAllowed"),
				({"army": [{"kind": SOLDIER, "count": 6}]}, "notFound"), ({"army": [{"kind": SOLDIER, "count": 3}] * 2}, "notFound"), ({"army": [{"kind": PEASANT, "count": 1}]}, "notFound"),
				({"army": [{"kind": SOLDIER, "count": -1}]}, "notAllowed")):
			self.refused({"type": "startIsland", "island": self.TROLLS, "difficulty": 1, "army": [{"kind": SOLDIER, "count": 1}], **more}, reason)
		self.refused({"type": "leaveIsland"}, "notAllowed")

		before, village = copy.deepcopy(self.town["items"]), self.sail()
		self.assertEqual(self.town["items"], before)
		island, items = village["island"], village["items"]
		self.assertEqual((island["enemies"], island["gold"], island["terrain"], island["start"]), (6, 0, "desert", {"x": 72, "y": 40}))
		own, enemies = self.on_board(items, own=True), self.on_board(items, enemy=True)
		self.assertEqual((len(own), len(enemies)), (3, 6))
		self.assertEqual(len({(ref["x"], ref["y"]) for ref in own}), 3)
		self.assertTrue(all(abs(ref["x"] - 72) < 3 and abs(ref["y"] - 40) < 3 for ref in own))
		self.assertIsNone(village["kinds"][str(SOLDIER)]["sell"])
		chest = next(item for item in items if item["kind"] == 82)
		self.assertEqual((chest["own"], chest["enemy"], chest["ready"]), (False, False, None))
		chest = {"type": "collect", "item": {key: chest[key] for key in ("kind", "x", "y")}}

		self.refused(chest, "notReady")
		self.refused(self.build(HOUSE, 45, 50), "notAllowed")
		coins, honor = self.town["coins"], info["honor_points"]
		result = self.on_island({"type": "fight", "killed": enemies[:2] + enemies[:1] + own[:1], "lost": own[:2] + enemies[:1]})
		self.assertEqual(len(result["changes"]), 4)
		self.assertEqual((result["status"]["island"]["enemies"], self.town["coins"], self.town["items"]), (4, coins, before))
		walls = self.on_board(items, unit=False, enemy=True)
		result = self.on_island({"type": "fight", "killed": enemies[2:] + walls, "lost": []})
		self.assertEqual([change["item"]["ready"] is None for change in result["changes"] if change["type"] == "changed"], [False])
		self.assertIsNone(result["status"]["island"]["result"])
		with mock.patch("random.sample", lambda dead, count: dead[:count]):
			result = self.on_island(chest)
		island = result["status"]["island"]
		self.assertEqual(island["result"], {"won": True, "honor": 10, "lost": [], "recovered": 2, "prizes": []})	# 60% of 2, rounded up
		gold = result["status"]["resources"]["gold"]
		self.assertEqual((self.town["coins"], self.town["items"], info["honor_points"]), (gold, before, honor + 10))
		self.assertEqual(gold - coins, island["gold"])
		self.assertTrue(2240 < island["gold"] <= 2250)
		self.assertEqual((private["unlockedQuestIndex"], private["questsRank"][self.TROLLS]), (1, 1))
		self.refused(chest, "notAllowed")
		self.open()
		overview = self.client.get("/web/api/islands?player=" + self.player).json["islands"]
		self.assertEqual([island["locked"] for island in overview[:3]], [False, False, True])

	def test_island_difficulty(self):
		self.put(SOLDIER, 40, 50)
		self.save["privateState"]["questsRank"][self.TROLLS] = 2
		village = self.sail(1, difficulty=3)
		enemies = self.on_board(village["items"], enemy=True)
		self.assertEqual((village["island"]["enemies"], len(enemies)), (18, 18))
		self.assertEqual(len({(ref["x"], ref["y"]) for ref in enemies}), 18)

	def test_island_lost(self):
		for n in range(5):
			self.put(SOLDIER, 40 + n, 50)
		own = self.on_board(self.sail(5)["items"], own=True)
		result = self.on_island({"type": "fight", "killed": [], "lost": own})
		result = result["status"]["island"]["result"]
		self.assertEqual(result, {"won": False, "honor": 0, "lost": [{"kind": SOLDIER, "count": 2}], "recovered": 3, "prizes": []})
		self.assertEqual(sum(item[0] == SOLDIER for item in self.town["items"]), 3)
		self.assertIsNone(self.save["privateState"]["questsRank"][self.TROLLS])

	def test_island_retreat(self):
		"""Also by closing the window, or with the Flash client."""
		from api.routes import leave_island
		def flash():
			with storage.lock:
				leave_island(self.player)
		for end in (lambda: self.on_island({"type": "leaveIsland"}), self.open, flash):
			self.open()
			self.town["items"] = [item for item in self.town["items"] if item[0] != SOLDIER]
			for n in range(5):
				self.put(SOLDIER, 40 + n, 50)
			items = self.sail(5)["items"]
			own, enemies = self.on_board(items, own=True), self.on_board(items, enemy=True)
			self.on_island({"type": "fight", "killed": enemies[:1], "lost": own[:4]})
			coins = self.town["coins"]
			end()
			self.assertEqual(sum(item[0] == SOLDIER for item in self.disk()["maps"][0]["items"]), 4)
			self.assertGreater(self.town["coins"], coins)
			end = None

	def test_island_guest(self):
		"""Willy Wallace fights for the player, but does not belong to them."""
		self.put(SOLDIER, 40, 50)
		self.save["privateState"].update(unlockedQuestIndex=1)
		own = self.on_board(self.sail(1, self.SECOND)["items"], own=True)
		self.assertEqual({ref["kind"] for ref in own}, {SOLDIER, 555})
		guest = [ref for ref in own if ref["kind"] == 555]
		result = self.on_island({"type": "fight", "killed": [], "lost": guest})
		self.assertIsNone(result["status"]["island"]["result"])
		result = self.on_island({"type": "leaveIsland"})
		self.assertEqual(result["status"]["island"]["result"]["lost"], [])

	def test_island_without_the_one_before(self):
		"""An island that can not be played here is not in the way of the next one."""
		from api import islands
		self.save["privateState"].update(unlockedQuestIndex=2)
		locked = lambda: self.client.get("/web/api/islands?player=" + self.player).json["islands"][4]["locked"]
		ranks = self.save["privateState"]["questsRank"]
		self.assertTrue(locked())
		ranks[self.THIRD] = 1
		self.assertTrue(locked())
		with mock.patch.object(islands, "PLAYABLE", tuple(number for number in islands.PLAYABLE if number != "100000002")):
			self.assertFalse(locked())
		ranks["100000002"] = 1
		self.assertFalse(locked())

	def test_goal_of_an_island(self):
		self.put(SOLDIER, 40, 50)
		for goal in (82, 108):
			for key in ("completedMissions", "rewardedMissions"):
				self.save["privateState"][key].remove(goal)
		items = self.sail(1)["items"]
		self.on_island({"type": "fight", "killed": self.on_board(items, enemy=True), "lost": []})
		result = self.on_island({"type": "collect", "item": self.on_board(items, unit=False, kind=82)[0]})
		self.assertEqual([goal["id"] for goal in result["goals"]], [82])

	def test_all_islands(self):
		"""Everybody stands on land and nobody on a building."""
		from api import bosses, islands
		for number in islands.PLAYABLE:
			for difficulty in (1, 3):
				island = bosses.create(self.save, number, difficulty, {SOLDIER: 60})
				used = {tile for thing in island.things if get_item_from_id(thing.kind)["type"] == "b"
					for tile in islands.rules.footprint(thing.data, thing.x, thing.y)}
				own = [thing for thing in island.things if thing.own and not thing.guest]
				self.assertEqual(len(own), 60)
				for thing in own:
					self.assertFalse(island._is_sea(thing.x, thing.y), number)
					self.assertNotIn((thing.x, thing.y), used)
				if island.data["rules"] == "trolls":
					self.assertEqual(sum(thing.ref[0] == 82 for thing in island.things), 1)

	def places(self, things):
		return [{"kind": thing.kind, "x": thing.x, "y": thing.y} for thing in things]

	def test_all_islands_can_be_won(self):
		"""The battle ends with the last enemy or the last town hall, except where a treasure is opened after it."""
		from api import battle, bosses, islands
		from api.village import Village
		self.assertEqual(len(islands.PLAYABLE), 33)
		for number in islands.PLAYABLE:
			data = islands.ISLANDS[number]
			if data["rules"] == "boss":
				continue
			for difficulty in (1, 3):
				save = copy.deepcopy(self.save)
				village = Village(save, self.time)
				rank, coins = save["privateState"]["questsRank"], save["maps"][0]["coins"]
				rank.pop(number, None)
				rank[number] = difficulty - 1
				island = bosses.create(save, number, difficulty, {SOLDIER: 2})
				full = battle.gold_of(save, number, difficulty)
				self.assertTrue(battle.name_of(number) and island.describe()["text"], number)
				self.assertEqual(full > 0, data["rules"] != "forge")
				left = island._left()
				self.assertGreater(len(left), 0, number)
				if data["rules"] == "civilization":
					self.assertEqual((len(left), island.describe()["goal"]), (1, "halls"), number)
				else:
					self.assertEqual(len(left) % difficulty, 0, number)
				if len(left) > 1:
					island.fight(village, {"killed": self.places(left[1:]), "lost": []})
				self.assertIsNone(island.result, number)
				result = islands.run(village, island, {"type": "fight", "killed": self.places(left[:1]), "lost": []})
				if data["rules"] == "trolls":
					self.assertIsNone(island.result)
					chest = next(change["item"] for change in result if change["type"] == "changed")
					islands.run(village, island, {"type": "collect", "item": chest})
				self.assertTrue(island.result["won"], number)
				self.assertEqual(island.describe()["enemies"], 0)
				self.assertEqual(rank[number], difficulty)
				self.assertTrue(full / 2 - 1 <= island.gold <= full, number)
				self.assertEqual(save["maps"][0]["coins"], coins + island.gold)
				self.assertLessEqual(island.xp, 8500)

	def boss_island(self, number, difficulty=1, soldiers=2):
		"""village, island, a function that kills things and one that collects a thing"""
		from api import bosses, islands
		from api.village import Village
		self.save["privateState"]["questsRank"][number] = difficulty - 1
		village = Village(self.save, self.time)
		island = bosses.create(self.save, number, difficulty, {SOLDIER: soldiers})
		def kill(things):
			return islands.run(village, island, {"type": "fight", "killed": self.places(things), "lost": []})
		def collect(thing):
			return islands.run(village, island, {"type": "collect", "item": self.places([thing])[0]})
		return village, island, kill, collect

	def test_four_things_before_a_boss(self):
		"""The groups of enemies, what is collected after them, the boss and its prize."""
		from api import battle, islands
		for number, goal, boss, life, prizes in (("100000002", "keys", 545, (15000, 30000, 30000), {541: 1}), ("100000003", "gems", 538, (6500, 13000, 13000), {537: 1}),
				("100000011", "braziers", 566, (20000, 50000, 50000), {574: 3, 288: 1})):
			for difficulty in (1, 2, 3):
				self.save["maps"][0]["store"] = {}
				full = battle.gold_of(self.save, number, difficulty)
				_, island, kill, collect = self.boss_island(number, difficulty)
				self.assertEqual(island.stats[boss]["life"], life[difficulty - 1])
				closed = island._closed()
				self.assertEqual((len(closed), island.describe()["goal"], island.describe()["enemies"]), (4, goal, 4))
				for done, activator in enumerate(closed, 1):
					with self.assertRaises(islands.Refused):
						collect(activator)
					group = [thing for thing in island.things if thing.enemy and thing.group == activator.group]
					self.assertGreater(len(group), 0)
					self.assertEqual({thing.data["type"] for thing in group}, {"u"})	# not the towers
					kill(group[1:])
					self.assertIsNone(activator.ready)
					changes = kill(group[:1])
					self.assertIn(("changed", activator.ref), [(change["type"], (change["item"]["kind"], change["item"]["x"], change["item"]["y"])) for change in changes])
					before = len(island._alive(own=True))
					collect(activator)
					self.assertEqual(len(island._alive(own=True)) - before, 3 if goal == "keys" else 0)
					self.assertIsNone(island.result)
					self.assertEqual(island.describe()["enemies"], 4 - done or 1)
				bosses = island._bosses()
				self.assertEqual((island.describe()["goal"], len(bosses)), ("boss", 2 if difficulty == 3 else 1))
				self.assertFalse(any(thing.kind in (147, 89) for thing in island.things))
				kill([thing for thing in island.things if thing.enemy and thing not in bosses])
				self.assertIsNone(island.result)
				kill(bosses)
				self.assertTrue(island.result["won"])
				self.assertEqual({int(kind): count for kind, count in self.save["maps"][0]["store"].items()}, prizes)
				self.assertEqual({one["kind"]: one["count"] for one in island.result["prizes"]}, prizes)
				self.assertGreaterEqual(island.gold, full - 40)

	def test_islands_of_the_forge(self):
		"""One after the other, and copper for every new star."""
		from api import bosses, islands
		from api.village import Village
		order = islands.FORGE
		def entries():
			return self.client.get("/web/api/islands?player=" + self.player).json["forge"]
		self.assertEqual([(one["id"], one["locked"], one["name"]) for one in entries()][:2], [(order[0], False, "Vulcano Rock"), (order[1], True, "Demon Fortress")])
		unlocked = self.save["privateState"]["unlockedQuestIndex"]
		for number in order:
			_, island, kill, _ = self.boss_island(number)
			enemies = island._alive()
			kill(enemies[1:])
			self.assertIsNone(island.result)
			kill(enemies[:1])
			self.assertTrue(island.result["won"])
			self.assertEqual((island.gold, island.xp, island.result["found"]["place"]), (0, 0, 1))
		copper = self.save["privateState"]["collectGame"]["1"]
		self.assertEqual((copper["counter"], self.save["privateState"]["unlockedQuestIndex"]), (5, unlocked))
		self.assertFalse(any(one["locked"] for one in entries()))
		again = bosses.create(self.save, order[0], 1, {SOLDIER: 1})	# the same star
		islands.run(Village(self.save, self.time), again, {"type": "fight", "killed": self.places(again._alive()), "lost": []})
		self.assertTrue(again.result["won"])
		self.assertNotIn("found", again.result)
		self.assertEqual(copper["counter"], 5)

	# buildings with a window of their own ------------------------------------------------------------------------------
	def use(self, do, number=0):
		return {"type": "house", "do": do, "id": number}

	def house(self, name, kind, **attributes):
		"""Puts one there. A function that shows it and one for a command"""
		item = self.put(kind, 60, 50, **attributes)
		self.written()
		shown = self.open()["houses"][name]
		def do(what, number=0):
			return self.done(self.use(what, number))["status"]["houses"][name]
		return item, shown, do

	def units(self, kind):
		return [item[0] for item in self.town["items"]].count(kind)

	def test_sacrifice(self):
		from constants import Constant
		self.put(SOLDIER, 60, 45)
		self.put(SOLDIER, 61, 45)
		data = get_item_from_id(SOLDIER)
		siege, free = (next(int(one["id"]) for one in get_game_config()["items"] if one["type"] == "u" and one["race"] == "h" and test(one)) for test in
			(lambda one: int(one["subcat_functional"]) == Constant.SUBCATFUNC_UNIT_SIEGE, lambda one: one["cost_type"] == "c"))
		self.put(siege, 62, 45)
		self.put(free, 63, 45)
		_, shown, do = self.house("sacrifice", Constant.ID_BUILDING_SACRIFICE)
		amount = int(data["cost"]) // 20
		self.assertEqual(shown, [{"kind": SOLDIER, "count": 2, "reward": {"resource": "gold", "amount": amount}}])
		gold = self.town["coins"]
		self.assertEqual(do("sacrifice", SOLDIER)[0]["count"], 1)
		self.assertEqual((self.units(SOLDIER), self.town["coins"]), (1, gold + amount))
		for kind in (siege, free):
			self.refused(self.use("sacrifice", kind), "notFound")
		self.assertEqual(do("sacrifice", SOLDIER), [])

	def test_houses_need_their_building(self):
		from api.house_orders import ORDERS
		self.assertEqual(self.open()["houses"], {})
		for do in ORDERS:
			if do != "dart":
				self.assertFalse(self.post(self.use(do, 234)).json["ok"], do)
				self.number += 1
		self.assertEqual(self.post(self.use("wrong")).status_code, 400)

	def test_graveyard(self):
		state = self.save["privateState"]
		state.update(resurrectableUnits=[38, SOLDIER, 38], potion=0)
		_, shown, do = self.house("graveyard", 486)
		self.assertEqual({unit["kind"]: unit["count"] for unit in shown["units"]}, {38: 2, SOLDIER: 1} if SOLDIER != 38 else {38: 3})
		price = next(unit["potions"] for unit in shown["units"] if unit["kind"] == 38)
		self.assertGreater(price, 0)
		self.refused(self.use("revive", 38), "notEnough", "potions")
		self.refused(self.use("revive", 39), "notFound")
		self.assertEqual(do("buyPotions")["potions"], 25)
		self.assertEqual(self.save["playerInfo"]["cash"], 95)
		self.put(CASTLE, 55, 55)
		self.save["maps"][0]["items"] += [[HOUSE, 50, 58, 0, 0, 0, [], {}]]
		before = self.units(38)
		self.assertEqual(do("revive", 38)["potions"], 25 - price)
		self.assertEqual(self.units(38), before + 1)

	def test_heroes(self):
		state = self.save["privateState"]
		state["deadHeroes"] = {"535": 1}
		self.put(HOUSE, 50, 58)
		item, shown, do = self.house("altar", 150)
		self.assertEqual([hero["kind"] for hero in shown], [535, 533, 534, 550, 554, 555, 556, 557])
		do("summon", 535)
		self.assertEqual((self.units(535), self.save["playerInfo"]["cash"]), (1, 97))
		self.refused(self.use("summon", 556), "level")
		self.refused(self.use("summon", 38), "notFound")
		self.refused(self.use("reviveHero", 535), "notAllowed")
		item[0] = 239
		_, shown, do = self.house("fallen", 239)
		self.assertEqual((shown[0]["count"], shown[0]["price"]), (1, {"resource": "gold", "amount": 1500}))
		self.assertEqual(do("reviveHero", 535)[0]["count"], 0)
		self.assertEqual((self.units(535), self.town["coins"], state["deadHeroes"]), (2, 98500, {}))
		self.refused(self.use("reviveHero", 535), "notFound")

	def test_time_machine(self):
		mine = self.put(GOLD_MINE, 50, 50, [PEASANT], time=self.time, cp=2)
		_, shown, do = self.house("time", 1463)
		self.assertEqual([(packet["seconds"], packet["price"]["amount"], packet["owned"]) for packet in shown][:2], [(1800, 2, 0), (3600, 4, 0)])
		self.refused(self.use("useTime", 1), "notFound")
		self.refused(self.use("buyTime", 6), "notFound")
		self.assertEqual(do("buyTime", 1)[1]["owned"], 1)
		result = self.done(self.use("useTime", 1))
		self.assertEqual(result["status"]["houses"]["time"][1]["owned"], 0)
		self.assertEqual(mine[4], self.time - 3600)
		changed = next(change["item"] for change in result["changes"] if change["item"]["kind"] == GOLD_MINE)
		self.assertEqual(changed["ready"], self.time)

	def test_themes(self):
		self.assertEqual(self.open()["terrain"], "grass")
		_, shown, do = self.house("themes", 373)
		self.assertEqual([(theme["terrain"], theme["price"] is None) for theme in shown["list"]],
			[("grass", True), ("desert", False), ("ice", False), ("mineral", False), ("jungle", False), ("clouds", False)])
		self.assertEqual(do("theme", 2)["current"], 2)
		do("theme", 0)
		do("theme", 2)
		self.assertEqual((self.save["playerInfo"]["cash"], self.town["skin"], self.open()["terrain"]), (80, "2", "ice"))
		self.refused(self.use("theme", 3), "notFound")

	def test_market_of_the_allies(self):
		item, shown, do = self.house("allies", 266, si=[])
		self.assertEqual((shown["resource"], shown["needed"], shown["price"]["amount"]), (None, 8, 2))
		self.refused(self.use("hire", 266), "notAllowed")
		do("goods", 1)
		shown = do("hire", 266)
		self.assertEqual((shown["resource"], shown["hired"], shown["amount"], shown["ready"]), ("wood", 1, 250, self.time + 86400))
		self.refused(self.use("open", 266), "notReady")
		self.time += 86400
		shown = do("open", 266)
		self.assertEqual((self.town["wood"], shown["hired"], shown["ready"], self.save["playerInfo"]["cash"]), (100250, 0, self.time + 86400, 98))

	def test_allies_building(self):
		self.save["playerInfo"]["cash"] = 27
		item, shown, do = self.house("knights", 234, si=[])
		self.assertEqual((shown["kind"], shown["needed"]), (576, 9))
		self.refused(self.use("open", 234), "notReady")
		for _ in range(9):
			do("hire", 234)
		self.refused(self.use("hire", 234), "full")
		self.refused(self.use("open", 234), "population")
		self.save["maps"][0]["items"] += [[WONDER, 55, 58, 0, 0, 0, [], {}]]
		self.town["items"] += [[HOUSE, 41 + 3 * place, 42, 0, 0, 0, [], {}] for place in range(4)]
		self.assertEqual(do("open", 234)["hired"], 0)
		self.assertEqual((self.units(576), item[7], self.save["playerInfo"]["cash"]), (9, {"si": []}, 0))

	def test_round_table(self):
		item, shown, do = self.house("table", 389, time=self.time, si=[], sif={})
		self.assertEqual((shown["needed"], shown["price"]["amount"]), (8, 0))
		self.refused(self.use("open", 389), "notReady")
		self.time += 86400
		for _ in range(4):
			do("hire", 389)
		do("open", 389)
		self.assertEqual((self.town["coins"], self.town["xp"], item[7]["si"], item[4]), (101000, 5000, [], self.time))
		self.time += 86400
		for _ in range(8):
			do("hire", 389)
		got = self.done(self.use("open", 389))["got"]
		self.assertEqual((got[:2], got[2]["count"]), ([{"resource": "gold", "amount": 1000}, {"resource": "xp", "amount": 100}], 1))
		self.assertIn(got[2]["kind"], (533, 534, 535, 550))

	def test_recruitment(self):
		item, shown, do = self.house("recruits", 387, si=[])
		self.assertEqual([(prize["id"], prize["needed"], prize["open"]) for prize in shown["prizes"]][4:8], [(5, 2, True), (6, 3, True), (7, 3, True), (8, 4, False)])
		self.assertTrue(shown["prizes"][0]["text"].startswith("Strike your foes"))
		self.refused(self.use("recruit", 4), "notReady")
		for _ in range(4):
			do("hire", 387)
		self.refused(self.use("hire", 387), "full")
		self.refused(self.use("recruit", 8), "level")
		shown = do("recruit", 4)
		self.assertEqual((shown["hired"], len(shown["prizes"]), self.town["store"]["569"]), (2, 11, 2))
		self.refused(self.use("recruit", 4), "notFound")

	def test_great_church(self):
		self.put(HOUSE, 50, 58)
		item, shown, do = self.house("wonder", 470, si=["0"] * 3)
		limit = self.open()["population"]["limit"]
		self.refused(self.use("open", 470), "notReady")
		do("hire", 470)
		self.refused(self.use("hire", 470), "full")
		result = self.done(self.use("open", 470))["status"]
		self.assertEqual((result["population"]["limit"], result["houses"]["wonder"]["steps"], result["houses"]["wonder"]["hired"]), (limit + 10, 1, 0))
		item[7]["si"] = []	# built again
		self.assertEqual(do("hire", 470)["hired"], 1)

	def test_dragon_riders(self):
		self.town["level"] = 41
		item, shown, do = self.house("riders", 1345)
		self.assertEqual([(rider["kind"], rider["level"]) for rider in shown["list"]], [(822, 35), (823, 40), (824, 45)])
		self.refused(self.use("chooseRider", 3), "level")
		do("chooseRider", 2)
		self.refused(self.use("chooseRider", 1), "notAllowed")
		self.refused(self.use("takeRider"), "notReady")
		for step in range(1, 7):
			training = do("trainRider")["training"]
			self.assertEqual((training["step"], training["ready"]), (step, self.time + 15 * 3600))
			self.refused(self.use("trainRider"), "notReady")
			self.time += 15 * 3600
		self.refused(self.use("trainRider"), "notAllowed")
		self.assertIsNone(do("takeRider")["training"])
		self.assertEqual(self.units(823), 1)

	def test_dragon_taming(self):
		item, _, do = self.house("taming", 1346)
		self.put(822, 55, 50), self.put(823, 56, 50), self.put(649, 57, 50)
		def enter(*units):
			return {"type": "enter", "units": [{"kind": kind, "x": x, "y": 50} for kind, x in units], "target": {"kind": 1346, "x": 60, "y": 50}}
		self.refused(enter((822, 55), (823, 56)), "notAllowed")
		self.done(enter((823, 56), (649, 57)))
		self.assertEqual(self.open()["houses"]["taming"], {"rider": 823, "dragon": 649, "result": None})
		self.refused(self.use("tame"), "notAllowed")
		self.done({**self.on(1346, 60, 50, "leave"), "kind": 823})
		self.done(enter((822, 55)))
		self.assertEqual(self.open()["houses"]["taming"]["result"], 832)
		self.assertEqual(do("tame"), {"rider": None, "dragon": None, "result": None})
		self.assertEqual((self.units(832), self.units(649), item[6]), (1, 0, []))

	def test_supreme_temple(self):
		state = self.save["privateState"]
		state["mana"], state["collectionsCompleted"] = 50, [23]
		self.town["store"]["1410"] = 1
		self.put(649, 55, 50)
		_, shown, do = self.house("temple", 1394)
		self.assertEqual([step["here"] for step in shown["steps"]], [True] * 7 + [False] * 4 + [True])
		do("offer", 4)
		self.assertEqual(state["mana"], 0)
		self.refused(self.use("offer", 0), "notReady")
		do("skipTemple")
		self.assertEqual(self.save["playerInfo"]["cash"], 95)
		self.refused(self.use("offer", 4), "notAllowed")
		do("offer", 6)
		self.assertEqual(self.units(649), 0)
		self.time += 48 * 3600
		self.refused(self.use("offer", 7), "notFound")
		self.refused(self.use("takeSupreme"), "notReady")
		do("offer", 11)
		self.assertEqual(self.town["store"]["1410"], 1)
		self.time += 48 * 3600
		state["templeStep"] = list(range(12))
		do("takeSupreme")
		self.assertEqual((self.units(2003), "1410" in self.town["store"], state["templeStep"]), (1, False, []))

	def test_darts(self):
		games = [{"id": 1, "start_date": "2033-05-16 00:00:00", "items": [735, 849, 687, 683, 633, 774], "extra_item": 837},
			{"id": 2, "start_date": "2033-05-23 00:00:00", "items": [], "extra_item": 0}]
		with mock.patch.dict(get_game_config(), {"darts_items": games}):
			darts = self.open()["darts"]
			self.assertEqual((darts["prizes"], darts["extra"], darts["price"], darts["shot"]), (games[0]["items"], 837, None, []))
			self.save["playerInfo"]["cash"] = 24 * 20
			prizes = []
			for balloon in range(25):
				result = self.done(self.use("dart", balloon))
				prizes += [reward["kind"] for reward in result["got"]]
			self.assertEqual({kind: prizes.count(kind) for kind in prizes}, {735: 1, 849: 1, 687: 4, 683: 4, 633: 7, 774: 8, 837: 1})
			self.assertEqual((self.save["playerInfo"]["cash"], result["status"]["darts"]["hasExtra"], len(result["status"]["darts"]["shot"])), (0, True, 25))
			self.refused(self.use("dart", 3), "notAllowed")
			self.time += 86400 * 7
			self.assertIsNone(self.open()["darts"])

	def test_buy_cash(self):
		cash = self.save["playerInfo"]["cash"]
		status = self.done({"type": "buyCash", "amount": 250})["status"]
		self.assertEqual((status["resources"]["cash"], self.save["playerInfo"]["cash"]), (cash + 250, cash + 250))
		for amount in (0, -20, 21, 10 ** 9):
			self.refused({"type": "buyCash", "amount": amount}, "notAllowed")
		self.assertEqual(self.post({"type": "buyCash", "amount": "20"}).status_code, 400)
		self.assertEqual(self.save["playerInfo"]["cash"], cash + 250)

	def test_rename(self):
		status = self.done({"type": "rename", "name": "  Neues   Reich "})["status"]
		self.assertEqual((status["towns"]["list"][0]["name"], self.save["playerInfo"]["map_names"][0]), ("Neues Reich", "Neues Reich"))
		for name in ("", "   ", "x" * 31, "a\u0000b"):
			self.refused({"type": "rename", "name": name}, "notAllowed")
		self.assertEqual(self.post({"type": "rename", "name": 5}).status_code, 400)

	def test_forge(self):
		def use(do, number=0):
			return {"type": "forge", "do": do, "id": number}
		info, state = self.save["playerInfo"], self.save["privateState"]["collectGame"]
		info["cash"] = 1000
		village = self.open()
		self.assertEqual([item["kind"] for item in village["items"]].count(1530), 1)
		self.assertEqual((village["forge"]["progress"], village["forge"]["total"], [prize["kind"] for prize in village["forge"]["prizes"]]), (0, 110, [2272, 2269]))
		self.assertEqual([item["name"] for item in village["forge"]["items"]], ["Copper", "Fang", "Iron", "Skull", "Horn", "Hammer"])
		hammer = self.done(use("take", 6))["status"]["forge"]["items"][5]
		self.assertEqual((hammer["count"], hammer["ready"], hammer["skip"]["amount"]), (1, self.time + 90000, 3))
		self.refused(use("take", 6), "notReady")
		self.done(use("skip", 6))
		self.done(use("take", 6))
		self.refused(use("buy", 6), "notAllowed")
		for number, cost in ((1, 8), (2, 5), (3, 5), (4, 8), (5, 10)):
			before = info["cash"]
			self.assertEqual(self.done(use("buy", number))["status"]["forge"]["items"][number - 1]["count"], 1)
			self.assertEqual(before - info["cash"], cost)
		self.refused(use("take", 1), "notAllowed")
		self.refused(use("prize", 2272), "notReady")
		self.refused(use("prize", 5), "notAllowed")
		for number, count in ((1, 15), (2, 25), (3, 25), (4, 20), (6, 5)):
			state[str(number)]["counter"] = count
		self.refused(use("prize", 2269), "notReady")
		self.assertEqual(self.done(use("prize", 2272))["got"], [{"kind": 2272, "count": 1}])
		self.refused(use("prize", 2272), "notAllowed")
		self.refused(use("buy", 1), "notAllowed")	# complete
		price = self.open()["forge"]["all"]["amount"]
		info["cash"] = price - 1
		self.refused(use("all"), "notEnough", "cash")
		info["cash"] = price
		result = self.done(use("all"))
		self.assertEqual((result["got"], result["status"]["forge"]["progress"], result["status"]["forge"]["all"], info["cash"]), ([{"kind": 2269, "count": 1}], 110, None, 0))
		self.assertEqual(self.town["store"], {"2272": 1, "2269": 1})
		self.refused(use("all"), "notAllowed")

	def test_fangs_and_iron(self):
		"""A fang at most every 5 minutes"""
		from unittest.mock import patch
		for x in (10, 12, 14):
			self.put(TROLL, x, 10)
		self.put(GOLD_MINE, 50, 50, [PEASANT], time=1000, cp=1)
		self.open()
		with patch("api.forge.random.random", return_value=0.05), patch("api.drops._find_piece", return_value=None):
			names = lambda result: [drop["piece"]["name"] for drop in result["drops"] if drop["piece"]]
			self.assertEqual(names(self.done(self.fight([(TROLL, 10, 10), (TROLL, 12, 10)]))), ["Fang"])
			self.time += 301
			self.assertEqual(names(self.done(self.fight([(TROLL, 14, 10)]))), ["Fang"])
		with patch("api.forge.random.random", return_value=0.005):	# 5 minutes: 0.5 %
			self.assertEqual(names(self.done(self.on(GOLD_MINE, 50, 50, "collect"))), ["Iron"])

	def test_survival(self):
		"""A relic is protected as long as possible, the server only knows the time."""
		from api import arenas
		state, info = self.save["privateState"], self.save["playerInfo"]
		start = lambda number="100000035": self.post({"type": "startIsland", "island": number, "difficulty": 1, "army": []})
		for x in range(40):
			self.put(SOLDIER, 41 + x % 15, 55 + x // 15)
		self.put(PEASANT, 41, 41)
		village = self.open()
		self.assertEqual((village["survival"]["lives"], village["survival"]["back"], [arena["open"] for arena in village["survival"]["arenas"]]), (3, [], [True, True, False, False, False]))
		self.assertEqual(start("100000037").json["reason"], "notAllowed")
		self.open()
		self.save["webWaits"] = False
		before = copy.deepcopy(self.town)
		def play(seconds, waits, **answers):
			"""The player says `seconds`, after `waits` of them"""
			self.open()
			island = start().json["village"]
			self.number = 1
			self.assertIsNone(island["survival"])
			self.assertEqual([(item["own"], item["x"], item["y"]) for item in island["items"] if item["kind"] == arenas.RELIC], [(True, 50, 49)])
			soldiers = [item for item in island["items"] if item["kind"] == SOLDIER]
			self.assertEqual((len(soldiers), sum(item["enemy"] for item in island["items"]), island["island"]["goal"]), (30, 0, "relic"))
			for wave in island["island"]["survival"]["waves"]:
				self.assertTrue(all(str(kind) in island["kinds"] for kind in wave["kinds"]))
			dead = self.post({"type": "fight", "killed": [], "lost": [{key: item[key] for key in ("kind", "x", "y")} for item in soldiers]})
			self.number += 1
			self.assertIsNone(dead.json["status"]["island"]["result"])	# the relic is still there
			self.time += waits
			result = self.post({"type": "survived", "seconds": seconds}).json["status"]["island"]["result"]
			self.number += 1
			return result
		self.assertEqual([play(seconds, 2000)["prizes"] for seconds in (0, 300, 301, 480, 900)],
			[[], []] + [[{"kind": kind, "count": 1}] for kind in (619, 577, 629)])
		self.assertEqual(play(5000, 100)["survived"], {"seconds": 100, "best": False})	# no longer than it was
		self.assertEqual((state["survivalMaps"]["100000035"]["tp"], self.town["store"]), (900, {"619": 1, "577": 1, "629": 1}))
		self.assertEqual(self.town["items"], before["items"])	# nobody is lost
		self.assertEqual((self.town["xp"], self.town["coins"]), (before["xp"], before["coins"]))
		info["cash"] = 4
		self.open()
		self.assertEqual(self.done({"type": "buyLife"})["status"]["survival"]["lives"], 4)
		self.refused({"type": "buyLife"}, "notEnough", "cash")
		self.refused({"type": "survived", "seconds": 5}, "notAllowed")
		self.save["webWaits"] = True
		with mock.patch("op.timestamp_now", lambda: self.time):
			for _ in range(4):
				self.open()
				self.assertTrue(start().json["ok"])
			village = self.open()
			self.assertEqual((village["survival"]["lives"], village["survival"]["back"]), (3, [self.time + 3 * 3600] * 3))
			self.assertEqual(start().json["reason"], "notReady")
			self.time += 3 * 3600
			self.assertEqual(self.open()["survival"]["back"], [])
			self.assertTrue(start().json["ok"])
		self.town["level"] = 19
		self.open()
		self.assertEqual(start().json["reason"], "notAllowed")

	def test_yeti_shot_over_its_gate(self):
		_, island, kill, _ = self.boss_island("100000002")
		kill(island._bosses())
		self.assertTrue(island.result["won"])

	def test_dragon_of_an_egg(self):
		from api import battle
		full = battle.gold_of(self.save, "100000028", 1)
		_, island, kill, _ = self.boss_island("100000028")
		changes = kill([island.egg])
		self.assertEqual([(change["item"]["kind"], change["after"]) for change in changes[1:]], [(946, 0.5), (946, 1), (946, 1.5), (946, 2), (946, 2.5), (657, 3)])
		self.assertEqual([change["item"]["y"] for change in changes[1:6]], [29, 27, 25, 23, 21])
		self.assertIsNone(island.result)
		kill(island._bosses())
		self.assertTrue(island.result["won"])
		self.assertTrue(full - 1 <= island.gold <= full and island.xp == 0)

	def test_golden_dragons(self):
		_, island, kill, _ = self.boss_island("100000033", 2)
		self.assertEqual([wave["kinds"] for wave in island.describe()["waves"]], [[739], [739], [434]])
		guards, eggs = island._guards(), [thing for thing in island.things if thing.kind == 434]
		self.assertEqual((len(guards), len(eggs)), (2, 8))
		self.assertEqual(len(kill(guards[:1])), 1)
		self.assertEqual([change["type"] for change in kill(guards[1:])], ["removed"] * 3)
		self.assertEqual([wave["kinds"] for wave in island.describe()["waves"]], [[434]])
		kill(eggs)
		self.assertIsNone(island.result)
		kill(island._bosses())
		self.assertTrue(island.result["won"])

	def test_gates_of_the_heroes(self):
		for difficulty in (1, 3):
			_, island, kill, _ = self.boss_island("100000018", difficulty)
			opened = 0
			for group in range(7):
				gone = [thing for thing in island.things if thing.enemy and thing.group == group]
				self.assertGreater(len(gone), 0)
				self.assertEqual(len(gone) % difficulty, 0)
				gates = [change["item"] for change in kill(gone) if change["type"] == "changed"]
				self.assertEqual([gate["orientation"] >= 2 for gate in gates], [True])
				opened += 1
			self.assertEqual(sum(thing.open for thing in island.things), 7)
			self.assertEqual(bool(island._alive()), island.result is None)

	def test_sides_on_islands(self):
		from api import battle, islands
		def island(number, difficulty=1):
			return battle.Island(self.save, number, difficulty, {})
		kamikazes = island("100000020", 3)
		own = [thing for thing in kamikazes.things if thing.own]
		self.assertEqual({thing.kind for thing in own}, battle._KAMIKAZES)
		self.assertTrue(all(thing.guest for thing in own) and len(own) == len([thing for thing in island("100000020").things if thing.own]))
		self.assertFalse(any(thing.enemy for thing in island("100000023").things if islands.rules.subcat(thing.data) == islands.Constant.SUBCATFUNC_BUILDING_WALL))
		self.assertTrue(any(thing.enemy for thing in island("100000021").things if islands.rules.subcat(thing.data) == islands.Constant.SUBCATFUNC_BUILDING_WALL))
		cows = [sum(islands.rules.subcat(thing.data) in battle._ANIMALS for thing in island("100000015", difficulty).things) for difficulty in (1, 3)]
		self.assertTrue(cows[0] == cows[1] > 0)

	def test_team_for_an_island(self):
		god, number = 2079, "100000092"
		self.town["items"] = []
		for i in range(30):
			self.put(SOLDIER, 40 + i % 10, 50 + i // 10)
		for i in range(5):
			self.put(god, 50 + i, 60)
		self.open()
		overview = self.client.get("/web/api/islands?player=" + self.player).json
		entry = next(one for one in overview["islands"] if one["id"] == number)
		self.assertEqual((entry["team"], entry["locked"], overview["islands"][0]["team"]), ({"most": 20, "gods": 5}, False, None))
		self.assertEqual({one["kind"]: one["god"] for one in overview["army"]}, {SOLDIER: False, god: True})
		def start(gods, soldiers):
			return {"type": "startIsland", "island": number, "difficulty": 1, "army": [{"kind": kind, "count": count} for kind, count in ((god, gods), (SOLDIER, soldiers)) if count]}
		for wrong in (start(4, 10), start(0, 20), start(5, 16)):
			self.refused(wrong, "notAllowed")
		self.assertTrue(self.post(start(5, 15)).json["ok"])

	def test_waiting_times(self):
		"""Quest.getNumQuestsAvailable: three islands, then 6 hours after the last one. All of it can be turned off."""
		patch = mock.patch("op.timestamp_now", lambda: self.time)
		patch.start()
		self.addCleanup(patch.stop)
		self.save["privateState"]["collectGame"]["1"]["timestamp"] = 0
		for x in range(9):
			self.put(SOLDIER, 41 + x, 55)
		start = lambda island=self.TROLLS: self.post({"type": "startIsland", "island": island, "difficulty": 1, "army": [{"kind": SOLDIER, "count": 1}]}).json
		waits = lambda: self.open()["waits"]
		for left in (3, 2, 1):
			self.assertEqual(waits(), {"islands": {"left": left, "most": 3, "next": None}, "forge": None})
			self.assertTrue(start()["ok"])
			self.time += 3600
		last = self.time - 3600
		self.assertEqual(waits()["islands"], {"left": 0, "most": 3, "next": last + 6 * 3600})
		self.assertEqual(start()["reason"], "notReady")
		self.open()
		self.assertTrue(start("100000055")["ok"])	# the forge has its own time
		self.assertEqual(waits()["forge"], self.time + 20 * 3600)
		self.assertEqual(start("100000055")["reason"], "notReady")
		self.put(366, 60, 60)	# the statue: one more
		self.assertEqual(waits()["islands"], {"left": 1, "most": 4, "next": None})
		self.town["items"].pop()
		self.open()
		self.assertIsNone(self.done({"type": "setWaits", "on": False})["status"]["waits"])
		for island in (self.TROLLS, "100000055") * 3:
			self.open()
			self.assertTrue(start(island)["ok"])
		self.assertEqual((self.open()["survival"]["back"], self.save["webWaits"]), ([], False))
		self.assertEqual(self.done({"type": "setWaits", "on": True})["status"]["waits"]["islands"]["left"], 0)
		self.time += 6 * 3600
		self.assertEqual(waits()["islands"]["left"], 3)

	def test_every_colossus_counts_for_the_team(self):
		"""Two of them have another group in the data."""
		from api import islands
		units = [data for data in get_game_config()["items"] if rules.is_unit(data) and data["name"].endswith(" Colossus")]
		self.assertGreater(len(units), 8)
		self.assertEqual([data["name"] for data in units if not islands._is_god(int(data["id"]))], [])
		self.assertFalse(islands._is_god(2095))	# Heaven Colossus Minion

	def test_pieces_on_a_hard_island(self):
		"""They belong to the player at once, also if the battle is lost later."""
		from api import battle, islands
		from api.village import Village
		with mock.patch("random.random", return_value=0.01):
			for number, found in (("100000041", True), ("100000090", False)):
				village = Village(self.save, self.time)
				island = battle.Island(self.save, number, 1, {SOLDIER: 1})
				enemy = next(thing for thing in island._alive() if islands.rules.subcat(thing.data) != islands.Constant.SUBCATFUNC_UNIT_BOSS)
				island.fight(village, {"killed": self.places([enemy]), "lost": []})
				self.assertEqual([(drop["gold"], drop["piece"]["collection"] in (21, 22)) for drop in village.drops], [(0, True)] if found else [])

	# files ------------------------------------------------------------------------------------------------------------
	def test_files(self):
		with tempfile.TemporaryDirectory() as folder:
			thumbs = os.path.join(folder, "thumbs")
			os.makedirs(os.path.join(folder, "dist", "assets"))
			os.mkdir(thumbs)
			for name in ("secret.jpg", os.path.join("thumbs", "a.jpg"), os.path.join("thumbs", "b.png"), os.path.join("dist", "assets", "x.js")):
				with open(os.path.join(folder, name), "w") as f:
					f.write("content")
			with mock.patch.multiple(files, WEBCLIENT=folder, DIST=os.path.join(folder, "dist"), THUMBS=thumbs):
				self.assertEqual(self.client.get("/web/").status_code, 503)
				with open(os.path.join(folder, "dist", "index.html"), "w") as f:
					f.write("page")
				for path, status in (("", 200), ("assets/x.js", 200), ("assets/../../secret.jpg", 404), ("atlas/none.json", 404),
						("api/thumbs/a.jpg", 200), ("api/thumbs/b.jpg", 200), ("api/thumbs/c.jpg", 404),
						("api/thumbs/../secret.jpg", 404), ("api/thumbs/..%2fsecret.jpg", 404), ("api/thumbs/..%5csecret.jpg", 404)):
					result = self.client.get("/web/" + path)
					self.assertEqual(result.status_code, status, path)
					result.close()

	# sandboxes --------------------------------------------------------------------------------------------------------

	def create(self, name, source=None, sandbox=True, level=None):
		result = self.client.post("/web/api/create", json={"name": name, "from": source, "sandbox": sandbox, "level": level})
		self.assertEqual((result.status_code, result.json["ok"]), (200, True), result.json)
		return result.json["player"]

	def play(self, player):
		self.player, self.save = player, sessions.session(player)
		self.town = self.save["maps"][0]
		folder = "sandbox" if self.town.get("webSandbox") else "saves"
		self.path = os.path.join(folder, player + ".save.json")
		return self.open()

	def test_sandbox_is_free(self):
		village = self.play(self.create("Playground", level=30))
		self.assertEqual((village["sandbox"], village["level"], village["population"]["limit"], village["goals"], village["daily"]), (True, 30, 175, [], None))
		self.assertEqual({item["kind"] for item in village["items"] if item["own"]}, {TOWN_HALL})
		rich = village["resources"]
		result = self.done(self.build(SOLDIER, 56, 50))
		self.assertEqual((result["status"]["population"]["used"], result["status"]["resources"], result["status"]["xp"]), (2, rich, village["xp"]))
		self.refused(self.build(SOLDIER, 56, 50), "occupied")
		self.done(self.build(TEMPLE, 55, 55))
		self.assertFalse(any("si" in item[7] for item in self.town["items"]))
		result = self.done(self.on(SOLDIER, 56, 50, "sell"))
		self.assertEqual(result["status"]["population"]["used"], 0)
		offer = result["status"]["landOffer"]
		self.assertEqual({price["amount"] for price in offer["prices"]}, {0})
		self.done({"type": "buyLand", "id": offer["pieces"][0]["id"], "resource": "gold"})
		for command in ({"type": "startIsland", "island": "100000001", "difficulty": 1, "army": [{"kind": SOLDIER, "count": 1}]},
				{"type": "visit", "neighbor": "100000000"}, {"type": "claimDaily"}):
			self.refused(command, "notAllowed")
		self.assertEqual(self.done({"type": "setLevel", "level": 500})["status"]["level"], len(get_game_config()["levels"]))

	def test_sandbox_population(self):
		self.play(self.create("Playground"))
		self.town["items"] += [[SOLDIER, 40 + i % 20, 41 + i // 20, 0, 0, 0, [], {}] for i in range(87)]	# each counts as 2
		self.town["items"] = [item for item in self.town["items"] if item[0] in (SOLDIER, TOWN_HALL)]
		self.written()
		self.refused(self.build(SOLDIER, 58, 59), "population")
		self.done(self.build(PEASANT, 59, 59))
		self.refused(self.build(PEASANT, 58, 59), "population")

	def test_sandbox_catalog(self):
		player = self.create("Playground")
		catalog = self.client.get("/web/api/catalog?player=" + player).json
		self.assertEqual({(entry["price"]["amount"], entry["level"]) for entry in catalog["entries"]}, {(0, 0)})
		units = [entry for entry in catalog["entries"] if entry["shelf"] == "units"]
		self.assertGreater(len(units), 600)
		self.assertTrue(all(entry["kind"]["sell"] == {"resource": "gold", "amount": 0} for entry in units))
		self.assertFalse(any(entry["shelf"] == "units" for entry in self.client.get("/web/api/catalog?player=" + self.player).json["entries"]))

	def test_sandbox_from_and_to_a_village(self):
		self.put(BARRACKS, 50, 50)
		self.put(SOLDIER, 55, 55)
		self.put(TROLL, 5, 5)
		self.written()
		before, first = copy.deepcopy(self.save), self.player
		sandbox = self.create("Playground", first)
		self.assertEqual(sessions.session(first), before)
		self.play(sandbox)
		self.assertEqual((self.town["level"], sorted(item[0] for item in self.town["items"])), (20, sorted([TOWN_HALL, BARRACKS, SOLDIER])))
		self.done(self.build(ARCHER, 57, 57))
		listed = {one["id"]: one["sandbox"] for one in self.client.get("/web/api/players").json["players"]}
		self.assertEqual((listed[first], listed[sandbox]), (False, True))
		self.assertNotIn(sandbox, sessions.all_saves_userid())
		self.assertNotIn(sandbox, [one["pid"] for one in sessions.neighbors(first)])

		normal = self.create("Kingdom", sandbox, sandbox=False)
		village = self.play(normal)
		self.assertIn(normal, sessions.all_saves_userid())
		self.assertFalse(village["sandbox"])
		self.assertEqual((village["level"], village["resources"]["gold"] < 1000, village["player"]["name"]), (20, True, "Kingdom"))
		self.assertEqual((village["towns"]["list"][0]["name"], sessions.session(sandbox)["playerInfo"]["map_names"][0]), ("Kingdom", "Playground"))
		self.assertNotIn("webSandbox", json.dumps(self.save))
		self.assertEqual(sorted(item[0] for item in self.town["items"]), sorted([TOWN_HALL, BARRACKS, SOLDIER, ARCHER]))
		self.assertEqual((self.save["playerInfo"]["honor_points"], self.save["privateState"]["completedMissions"]), (0, []))
		self.refused(self.build(SOLDIER, 40, 40), "notAllowed")

	def test_sandbox_survives_a_restart(self):
		player = self.create("Playground")
		sessions.load_sandboxes()
		self.assertTrue(self.play(player)["sandbox"])

	def rival(self, soldiers=2, name="Rival"):
		"""Another save with a town hall, a gold mine and soldiers"""
		rival = sessions.new_village(name)
		save = sessions.session(rival)
		save["maps"][0].update(level=20, coins=4000, wood=1000, stone=100000, food=0, items=[[TOWN_HALL, 45, 45, 0, 0, 0, [], {}], [GOLD_MINE, 50, 50, 0, 0, 0, [], {}],
			[TREE, 58, 58, 0, 0, 0, [], {}], *([SOLDIER, 40 + n, 55, 0, 0, 0, [], {}] for n in range(soldiers))])
		sessions.save_session(rival)
		return rival

	def raid(self, rival, soldiers=5):
		self.town["items"] = [item for item in self.town["items"] if item[0] != SOLDIER]
		for n in range(soldiers):
			self.put(SOLDIER, 40 + n, 50)
		self.on_island({"type": "spy", "rival": rival})
		return self.on_island({"type": "raid"})["village"]

	def test_rivals(self):
		rival = self.rival()
		sandbox = self.create("Target", level=21)
		self.put(SOLDIER, 40, 50)
		overview = self.client.get("/web/api/rivals?player=" + self.player).json
		rivals = {one["id"]: one for one in overview["rivals"]}
		self.assertEqual(rivals[rival], {"id": rival, "name": "Rival", "level": 20, "type": "save", "shield": None})
		self.assertEqual((rivals[sandbox]["type"], rivals["100000030"]["type"]), ("sandbox", "preset"))
		self.assertNotIn(self.player, rivals)
		self.assertEqual((overview["cost"], overview["level"], overview["shield"], overview["attacks"]), (50, 8, None, []))
		self.assertEqual(overview["army"], [{"kind": SOLDIER, "count": 1}])

	def test_spy(self):
		rival = self.rival()
		coins = self.town["coins"]
		self.refused({"type": "raid"}, "notAllowed")
		self.refused({"type": "spy", "rival": self.player}, "notFound")
		village = self.on_island({"type": "spy", "rival": rival})["village"]
		self.assertEqual(self.town["coins"], coins)
		most = int(get_game_config()["globals"]["PVP_MAX_RESOURCES"]["21"]["g"])
		self.assertEqual(village["spy"], {"id": rival, "name": "Rival", "level": 20, "resources": {"gold": 4000, "wood": 1000, "stone": min(most, 100000), "food": 0}, "cost": 50,
			"home": 0, "shield": False, "army": 0})
		self.assertFalse(any(item["own"] or item["enemy"] for item in village["items"]))
		self.refused(self.on(TOWN_HALL, 45, 45, "sell"), "notAllowed")
		found = self.on_island({"type": "spy", "rival": ""})["village"]["spy"]
		self.assertNotIn(found["id"], (rival, self.player))
		self.assertEqual(self.town["coins"], coins - 50)
		self.refused({"type": "raid"}, "notAllowed")	# without an army
		self.open()
		self.town["coins"] = 10
		self.written()
		self.refused({"type": "spy", "rival": ""}, "notEnough", "gold")
		self.town["level"] = 5
		self.written()
		self.refused({"type": "spy", "rival": rival}, "level")

	def test_raid_won(self):
		rival = self.rival()
		other = sessions.session(rival)
		items = copy.deepcopy(other["maps"][0]["items"])
		self.save["privateState"]["shieldEndTime"] = self.time + 5000
		before = copy.deepcopy(self.town)
		honor = int(self.save["playerInfo"]["honor_points"])
		village = self.raid(rival)
		self.assertEqual(self.save["privateState"]["shieldEndTime"], 0)
		island = village["island"]
		self.assertEqual((island["goal"], island["enemies"], island["raid"]["seconds"], island["raid"]["level"]), ("raid", 2, 420, 20))
		loot = {part["kind"]: part["resources"] for part in island["raid"]["loot"]}
		self.assertEqual((loot[TOWN_HALL]["gold"], loot[GOLD_MINE]["gold"], loot[TOWN_HALL]["wood"]), (1000, 3000, 1000))
		own, enemies = self.on_board(village["items"], own=True), self.on_board(village["items"], enemy=True)
		self.assertEqual((len(own), len(enemies)), (5, 2))
		buildings = self.on_board(village["items"], unit=False, enemy=True)
		result = self.on_island({"type": "fight", "killed": enemies + buildings[:1], "lost": own[:4]})
		self.assertIsNone(result["status"]["island"]["result"])
		result = self.on_island({"type": "fight", "killed": buildings[1:], "lost": []})["status"]["island"]["result"]
		stone = island["raid"]["total"]["stone"]
		self.assertEqual(result["stolen"], {"resources": {"gold": 4000, "wood": 1000, "stone": stone, "food": 0}, "percent": 100, "practice": False})
		self.assertEqual((result["won"], result["honor"], result["lost"], result["recovered"]), (True, 15, [{"kind": SOLDIER, "count": 2}], 2))
		self.assertEqual((self.town["coins"] - before["coins"], self.town["stone"] - before["stone"]), (4000, stone))
		self.assertEqual(sum(item[0] == SOLDIER for item in self.town["items"]), 3)
		self.assertGreater(self.town["xp"], before["xp"])
		self.assertEqual(int(self.save["playerInfo"]["honor_points"]), honor + 15)
		self.assertEqual((self.save["privateState"]["attacksWon"], other["privateState"]["attacksLost"]), (1, 1))
		# the other one
		town = other["maps"][0]
		self.assertEqual((town["items"], town["coins"], town["wood"], town["stone"]), (items, 0, 0, 100000 - stone))
		self.assertEqual(storage.read_json(os.path.join("saves", rival + ".save.json")), json.loads(json.dumps(other)))
		self.assertGreater(other["privateState"]["shieldEndTime"], 0)
		attack = self.client.get("/web/api/rivals?player=" + rival).json["attacks"][0]
		self.assertEqual((attack["name"], attack["level"], attack["won"], attack["lost"]["gold"]), ("Tester", 20, True, 4000))
		self.refused({"type": "leaveIsland"}, "notAllowed")
		other["privateState"]["shieldEndTime"] = self.time + 100
		self.open()
		self.refused({"type": "spy", "rival": rival}, "notReady")

	def test_raid_lost(self):
		rival = self.rival()
		other = sessions.session(rival)
		coins = self.town["coins"]
		village = self.raid(rival)
		own = self.on_board(village["items"], own=True)
		result = self.on_island({"type": "fight", "killed": [], "lost": own})
		self.assertIsNone(result["status"]["island"]["result"])	# the client tells what is damaged
		mine = next(part for part in village["island"]["raid"]["loot"] if part["kind"] == GOLD_MINE)
		hurt = {**{key: mine[key] for key in ("kind", "x", "y")}, "percent": 50}
		result = self.on_island({"type": "endRaid", "hurt": [hurt, hurt, {**hurt, "x": 1, "percent": 100}]})["status"]["island"]["result"]
		self.assertEqual((result["won"], result["honor"], result["stolen"]["resources"]["gold"], result["recovered"]), (False, 5, 1500, 3))
		self.assertEqual((self.town["coins"], other["maps"][0]["coins"]), (coins + 1500, 2500))
		self.assertEqual((self.save["privateState"]["attacksLost"], other["privateState"]["attacksWon"]), (1, 1))

	def test_raid_left(self):
		"""The window was closed: what was destroyed counts."""
		rival = self.rival()
		village = self.raid(rival)
		mine = [ref for ref in self.on_board(village["items"], unit=False, enemy=True) if ref["kind"] == GOLD_MINE]
		self.on_island({"type": "fight", "killed": mine, "lost": []})
		self.assertEqual(sessions.session(rival)["maps"][0]["coins"], 4000)
		self.open()
		self.assertEqual(sessions.session(rival)["maps"][0]["coins"], 1000)

	def test_raid_on_a_sandbox_and_on_arthur(self):
		sandbox = self.create("Target", level=21)
		for rival in (sandbox, "100000030"):
			find = sessions.session if rival == sandbox else sessions.neighbor_save
			before, coins = copy.deepcopy(find(rival)), self.town["coins"]
			self.open()
			village = self.raid(rival)
			result = self.on_island({"type": "fight", "killed": self.on_board(village["items"], unit=False, enemy=True), "lost": []})["status"]["island"]["result"]
			self.assertTrue(result["won"])
			self.assertEqual(self.town["coins"] - coins, village["island"]["raid"]["total"]["gold"])
			if rival == sandbox:
				self.assertEqual(village["island"]["raid"]["total"], dict.fromkeys(("gold", "wood", "stone", "food"), 12500))
			self.assertEqual(find(rival), before)

	def test_raid_from_a_sandbox(self):
		rival = self.rival()
		before = copy.deepcopy(sessions.session(rival))
		self.play(self.create("Playground", level=30))
		self.put(SOLDIER, 56, 50)
		self.written()
		own = copy.deepcopy(self.save)
		village = self.raid(rival, 5)
		self.assertTrue(village["sandbox"])
		result = self.on_island({"type": "fight", "killed": self.on_board(village["items"], unit=False, enemy=True), "lost": self.on_board(village["items"], own=True)})
		result = result["status"]["island"]["result"]
		self.assertEqual((result["won"], result["lost"], result["honor"], result["stolen"]["practice"]), (True, [], 0, True))
		self.assertEqual(sessions.session(rival), before)
		self.assertEqual(sum(item[0] == SOLDIER for item in self.town["items"]), 5)
		self.assertEqual(self.save["playerInfo"], own["playerInfo"])

	def test_create_refuses(self):
		for body, status in (({"name": "x", "from": None, "sandbox": True}, 200), ({"name": "Kingdom", "from": self.player, "sandbox": False}, 400),
				({"name": "Kingdom", "from": None, "sandbox": False}, 400), ({"name": "Kingdom", "from": "nobody", "sandbox": True}, 404), ({"name": 5}, 400)):
			result = self.client.post("/web/api/create", json=body)
			self.assertEqual(result.status_code, status)
			if status == 200:
				self.assertEqual(result.json, {"ok": False, "reason": "name"})

if __name__ == "__main__":
	unittest.main()
