"""The API of the web client, with the real server code and made up saves in a temporary folder."""
import copy
import json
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
BARRACKS, HEALERS, HEALER, WAREHOUSE, MARKET = 44, 24, 502, 1284, 23

def setUpModule():
	global server, sessions, storage, files, get_item_from_id, _tmp, _cwd, _loaded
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
	from api import files
	from get_game_config import get_item_from_id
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
		return {"inside": [], "capacity": 0, "hours": None, "amount": None, "helpers": None, "training": None, **more}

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
		self.assertEqual(village["items"], [
			{"kind": TOWN_HALL, "x": 45, "y": 45, "orientation": 0, "ready": None, "own": True, "activity": self.activity()},
			{"kind": GOLD_MINE, "x": 50, "y": 50, "orientation": 0, "ready": 1300, "own": True, "activity": self.activity(inside=[PEASANT], capacity=2, amount=50 * 2)},
			{"kind": FIELD, "x": 55, "y": 55, "orientation": 1, "ready": None, "own": True, "activity": self.activity(capacity=1)}])
		self.assertEqual(village["kinds"][str(GOLD_MINE)]["collect"], {"resource": "gold", "amount": 200, "seconds": 3600})
		self.assertIsNone(village["kinds"][str(TOWN_HALL)]["sell"])
		self.assertEqual(village["resources"], {"gold": 100000, "wood": 100000, "stone": 100000, "food": 100000, "cash": 100})

	def test_players_and_unknown_player(self):
		self.assertIn({"id": self.player, "name": "Tester", "level": 20}, self.client.get("/web/api/players").json["players"])
		self.assertEqual(self.client.post("/web/api/open", json={"player": "nobody"}).json, {"error": "noVillage"})
		self.assertEqual(self.client.get("/web/api/catalog?player=nobody").status_code, 404)
		self.assertEqual(self.client.post("/web/api/open", json={"player": ""}).status_code, 200)
		self.assertEqual(self.client.get("/web/api/catalog?player=").status_code, 200)

	def test_catalog(self):
		entries = {entry["kind"]["id"]: entry for entry in self.client.get("/web/api/catalog?player=" + self.player).json["entries"]}
		self.assertEqual(entries[GOLD_MINE]["left"], 1)
		self.assertEqual(entries[GOLD_MINE]["category"], "resources")
		self.assertEqual((entries[HOUSE]["left"], entries[HOUSE]["category"]), (14, "houses"))
		self.assertEqual(entries[TOWER]["left"], 20)
		self.assertIsNone(entries[FIELD]["left"])
		self.assertNotIn(TREE, entries)
		self.assertNotIn(290, entries)	# for trolls
		self.assertFalse(any(entry["kind"]["unit"] for entry in entries.values()))
		for entry in entries.values():
			self.assertIn(entry["category"], ("houses", "resources", "village", "army", "defense", "decorations", "other"))
		for kind, category in ((38, "army"), (41, "army"), (44, "army"), (48, "army"), (24, "army"), (CASTLE, "defense"), (TOWER, "defense"), (WONDER, "other")):
			self.assertEqual(entries[kind]["category"], category, kind)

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
			"item": {"kind": SOLDIER, "x": 10, "y": 10, "orientation": 4, "ready": None, "own": True, "activity": None}})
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
		self.assertEqual(result["changes"], [{"type": "added", "item": {"kind": HOUSE, "x": 50, "y": 50, "orientation": 1, "ready": None, "own": True, "activity": None}}])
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
				"ready": self.time + 4, "own": False, "activity": self.activity(inside=[PEASANT], capacity=4, amount=20)}}])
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
			{"kind": SOLDIER, "count": 1, "started": self.time, "ready": self.time + 5, "speedUp": {"resource": "cash", "amount": 1}}))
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
		self.assertEqual(result["status"]["unitStorage"], {"units": [{"kind": SOLDIER, "count": 2, "sell": None}], "capacity": 50})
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
		self.assertEqual((self.save["playerInfo"]["cash"], self.town["store"]), (103, {"416": 1}))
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

	# files ------------------------------------------------------------------------------------------------------------
	def test_files(self):
		with tempfile.TemporaryDirectory() as folder:
			thumbs = os.path.join(folder, "thumbs")
			os.makedirs(os.path.join(folder, "dist", "assets"))
			os.mkdir(thumbs)
			for name in ("secret.jpg", os.path.join("thumbs", "a.jpg"), os.path.join("thumbs", "b.png"), os.path.join("dist", "assets", "x.js")):
				with open(os.path.join(folder, name), "w") as f:
					f.write("content")
			with mock.patch.multiple(files, WEBCLIENT=folder, THUMBS=thumbs):
				self.assertEqual(self.client.get("/web/").status_code, 503)
				with open(os.path.join(folder, "dist", "index.html"), "w") as f:
					f.write("page")
				for path, status in (("", 200), ("assets/x.js", 200), ("assets/../../secret.jpg", 404), ("atlas/none.json", 404),
						("api/thumbs/a.jpg", 200), ("api/thumbs/b.jpg", 200), ("api/thumbs/c.jpg", 404),
						("api/thumbs/../secret.jpg", 404), ("api/thumbs/..%2fsecret.jpg", 404), ("api/thumbs/..%5csecret.jpg", 404)):
					result = self.client.get("/web/" + path)
					self.assertEqual(result.status_code, status, path)
					result.close()

if __name__ == "__main__":
	unittest.main()
