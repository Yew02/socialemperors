"""Runs the real server code inside a temporary folder, the player's own saves are never touched."""
import copy
import json
import os
import shutil
import sys
import tempfile
import unittest
from unittest import mock
from urllib.error import URLError

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
API = "/dynamic.flash1.dev.socialpoint.es/appsfb/socialempiresdev/srvempires/"
ASSET = "/default01.static.socialpointgames.com/static/socialempires/"
VERSION = "SocialEmpires1.4.07sec_fixed.swf"

def setUpModule():
	global server, sessions, storage, command, downloads, _tmp, _cwd
	_cwd = os.getcwd()
	_tmp = tempfile.TemporaryDirectory()
	for name in ("config", "villages", "mods"):
		shutil.copytree(os.path.join(REPO, name), os.path.join(_tmp.name, name))
	shutil.copy(os.path.join(REPO, "server_config.json"), _tmp.name)
	os.chdir(_tmp.name)
	sys.path.insert(0, REPO)
	import server, sessions, storage, command, downloads
	server.app.secret_key = "test"

def tearDownModule():
	os.chdir(_cwd)
	_tmp.cleanup()

class ServerTest(unittest.TestCase):
	def setUp(self):
		self.uid = sessions.new_village("Tester")
		self.save = sessions.session(self.uid)
		self.path = os.path.join("saves", self.uid + ".save.json")
		self.client = server.app.test_client()
		self.client.post("/", data={"USERID": self.uid, "GAMEVERSION": VERSION, "RUNNER": "FLASH"})

	def disk(self):
		return storage.read_json(self.path)

	def send(self, *commands, tries=1):
		data = {"ts": 0, "first_number": 0, "accessToken": "", "tries": tries, "publishActions": 0,
			"commands": [{"cmd": c, "args": a} for c, a in commands]}
		return self.client.post(API + "command.php", data={"USERID": self.uid, "user_key": "", "language": "en",
			"client_id": 0, "data": "0" * 64 + ";" + json.dumps(data)})

	def reload(self):
		sessions.reload_saves()
		return sessions.session(self.uid)

	# commands ------------------------------------------------------------------------------------
	def test_successful_batch_is_saved(self):
		self.assertEqual(self.send(("set_strategy", [9])).status_code, 200)
		self.assertEqual(self.save["privateState"]["strategy"], 9)
		self.assertEqual(self.disk()["privateState"]["strategy"], 9)

	def test_failed_command_is_undone_but_earlier_ones_are_kept(self):
		def half_done(player, cmd, args, gameversion, last_town_id):
			player["maps"][0]["coins"] = -999
			player["privateState"]["junk"] = True
			if args[0] == "crash":
				raise KeyError("boom")
			return False

		coins = self.save["maps"][0]["coins"]
		for how in ("crash", "fail"):
			with self.subTest(how), mock.patch.dict(command.commands, {"half_done": half_done}):
				strategy = 9 if how == "crash" else 10
				result = self.send(("set_strategy", [strategy]), ("half_done", [how]), ("set_strategy", [7]))
				self.assertEqual(result.status_code, 403)
				self.assertIs(sessions.session(self.uid), self.save)
				for save in (self.save, self.disk()):
					self.assertEqual(save["maps"][0]["coins"], coins)
					self.assertNotIn("junk", save["privateState"])
					self.assertEqual(save["privateState"]["strategy"], strategy)

	def test_buy_unit_pack(self):
		self.save["playerInfo"]["cash"] = 1000
		self.assertEqual(self.send(("buy_unit_pack", [4, 8])).status_code, 200)
		self.assertEqual(self.save["playerInfo"]["cash"], 1000 - 170)	# 8 * 25 with 15% discount
		result = self.client.post(API + "get_up_data.php", data={"USERID": self.uid, "user_key": "", "language": "en",
			"data": server.construct_hash_and_payload({"n": 8})})
		self.assertEqual(result.status_code, 200)
		self.assertEqual(len(json.loads(result.text.split(";", 1)[1])["data"]), 8)

	def test_client_does_not_preload_unit_packs(self):
		from tools.patch_unit_pack_preload import patch
		with open(os.path.join(REPO, "assets", "flash", VERSION), "rb") as f:
			swf = f.read()
		self.assertEqual(patch(swf), swf)	# already patched

	# loading -------------------------------------------------------------------------------------
	def test_corrupted_save_is_restored(self):
		self.send(("set_strategy", [9]))	# backs up the version from new_village()
		with open(self.path, "w") as f:
			f.write('{"playerInfo": {')
		save = self.reload()
		self.assertEqual(save["playerInfo"]["name"], "Tester")
		self.assertEqual(self.disk()["playerInfo"]["pid"], self.uid)

	def test_original_is_kept_when_migrating_old_save(self):
		old = storage.read_json(os.path.join(REPO, "villages", "initial.json"))
		old["version"] = "0.04a"
		old["playerInfo"]["pid"] = self.uid
		storage.write_json(self.path, old)
		self.reload()
		self.assertNotIn("version", self.disk())
		backups = storage.list_backups(self.path, "migrate")
		self.assertEqual(len(backups), 1)
		self.assertEqual(storage.read_json(backups[0]), old)
		self.reload()	# already converted, no second copy
		self.assertEqual(len(storage.list_backups(self.path, "migrate")), 1)

	# pages ---------------------------------------------------------------------------------------
	def test_pages_and_player_info(self):
		for page in ("/play", "/play/ruffle", "/pvp/ranking", "/graveyard/potions", "/", "/reg"):
			self.assertEqual(self.client.get(page).status_code, 200, page)
		self.client.post("/", data={"USERID": self.uid, "GAMEVERSION": VERSION, "RUNNER": "FLASH"})
		info = self.client.post(API + "get_player_info.php",
			data={"USERID": self.uid, "user_key": "", "language": "en", "client_id": 0})
		self.assertEqual(json.loads(info.text.split(";", 1)[1])["playerInfo"]["name"], "Tester")

	def test_actions_are_sent_often_and_before_logout(self):
		for page in ("/play", "/play/ruffle"):
			text = self.client.get(page).text
			self.assertIn("&push_time=3&", text)
			self.assertIn('onclick="return logout(this, 3)"', text)
			self.assertIn('src="/js/external_interface.js"', text)
		self.assertIn("function logout(", self.client.get("/js/external_interface.js").text)

	def test_bad_player_name_shows_message(self):
		count = len(sessions.all_saves_userid())
		for name in ("ab", "x" * 17, "   a   ", "bad!name"):
			result = self.client.post("/reg/new", data={"playername": name, "AVATAR": "", "GAMEVERSION": VERSION, "RUNNER": "FLASH"})
			self.assertEqual(result.status_code, 200, name)
			self.assertIn("Player Name must be", result.text.split("Create a New Save")[1].split("<label>")[0])
		self.assertEqual(len(sessions.all_saves_userid()), count)

	# downloads -----------------------------------------------------------------------------------
	def test_downloaded_asset_is_served(self):
		import io
		with mock.patch("downloads.urlopen", return_value=io.BytesIO(b"swf")) as urlopen:
			for _ in range(2):
				result = self.client.get(ASSET + "test_only/new.swf")
				self.assertEqual((result.status_code, result.data), (200, b"swf"))
				result.close()
			self.assertEqual(urlopen.call_count, 1)

	def test_offline(self):
		self.save["playerInfo"]["pic"] = "http://example.invalid/a.png"
		with mock.patch("downloads.urlopen", side_effect=URLError("offline")):
			self.assertEqual(self.client.get(ASSET + "test_only/missing.swf").status_code, 404)
			avatar = self.client.get(API + f"graph.facebook.com/{self.uid}/picture?type=square")
			self.assertEqual(avatar.status_code, 200)	# default avatar
			avatar.close()

if __name__ == "__main__":
	unittest.main()
