"""The API of the web client, with the real server code and made up saves in a temporary folder."""
import copy
import json
import os
import shutil
import sys
import tempfile
import threading
import unittest
from unittest import mock

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FLASH = "/dynamic.flash1.dev.socialpoint.es/appsfb/socialempiresdev/srvempires/"
VERSION = "SocialEmpires1.4.07sec_fixed.swf"

TOWN_HALL, FIELD, SHEEP_RANCH, GOLD_MINE, HOUSE, TREE, SOLDIER, PEASANT, SHEEP = 26, 10, 11, 13, 1, 19, 512, 500, 505
WONDER, TEMPLE, TOWER, CASTLE, STONE_MINE, ROUND_TABLE = 52, 229, 29, 28, 16, 389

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
		for target in ("api.commands.timestamp_now", "api.routes.timestamp_now", "engine.timestamp_now"):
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
			{"kind": TOWN_HALL, "x": 45, "y": 45, "orientation": 0, "ready": None, "own": True},
			{"kind": GOLD_MINE, "x": 50, "y": 50, "orientation": 0, "ready": 1300, "own": True},
			{"kind": FIELD, "x": 55, "y": 55, "orientation": 1, "ready": None, "own": True}])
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
		result = self.done(self.move((GOLD_MINE, 50, 50, 51, 50, 1), (SOLDIER, 41, 41, 10, 10, 4)))	# onto its own tiles
		self.assertEqual((mine, soldier), ([GOLD_MINE, 51, 50, 1, 77, 0, [PEASANT], {}], [SOLDIER, 10, 10, 4, 0, 0, [], {}]))
		self.assertEqual(result["changes"][1], {"type": "changed", "from": {"kind": SOLDIER, "x": 41, "y": 41},
			"item": {"kind": SOLDIER, "x": 10, "y": 10, "orientation": 4, "ready": None, "own": True}})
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
		self.put(CASTLE, 57, 45, bq="1")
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
		self.assertEqual(result["changes"], [{"type": "added", "item": {"kind": HOUSE, "x": 50, "y": 50, "orientation": 1, "ready": None, "own": True}}])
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
		self.put(FIELD, 50, 50, [PEASANT])	# the unit would be lost
		self.put(CASTLE, 57, 45, bq="1")
		self.put(HOUSE, 10, 10)	# not on the land of the player
		for item in self.town["items"]:
			self.refused(self.on(*item[:3], "sell"), "notAllowed")
		self.refused(self.on(HOUSE, 50, 50, "sell"), "notFound")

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
