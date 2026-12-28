import importlib.util
import json
import os
import struct
import sys
import tempfile
import unittest

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def load(name, *path):
	spec = importlib.util.spec_from_file_location(name, os.path.join(REPO, "webclient", *path))
	module = importlib.util.module_from_spec(spec)
	spec.loader.exec_module(module)
	return module

class TestServe(unittest.TestCase):
	"""The read-only server."""
	def setUp(self):
		self.serve = load("webclient_serve", "serve.py")
		self.client = self.serve.app.test_client()
		tmp = tempfile.TemporaryDirectory()
		self.addCleanup(tmp.cleanup)
		self.serve.SAVES = tmp.name

	def write(self, player, time):
		save = {
			"playerInfo": {"pid": player, "name": "Tester", "cash": 5, "last_logged_in": time},
			"maps": [{"level": 3, "xp": 50, "coins": 1, "wood": 2, "stone": 3, "food": 4, "race": "h", "expansions": [13],
				"items": [[26, 52, 51, 1, 0, 0, [], {}], [99999, 1, 1, 0, 0, 0, [], {}]]}],
			"privateState": {},
		}
		with open(os.path.join(self.serve.SAVES, player + ".save.json"), "w") as f:
			json.dump(save, f)

	def test_village(self):
		self.write("old", 1)
		self.write("new", 2)
		with open(os.path.join(self.serve.SAVES, "broken.save.json"), "w") as f:
			f.write("{")
		before = {name: os.stat(os.path.join(self.serve.SAVES, name)).st_mtime_ns for name in os.listdir(self.serve.SAVES)}
		self.assertEqual([player["id"] for player in self.client.get("/api/players").json["players"]], ["new", "old"])
		for player, expected in (("", "new"), ("old", "old")):
			answer = self.client.post("/api/open", json={"player": player}).json
			village = answer["village"]
			self.assertEqual((answer["session"], village["player"]["id"], village["readOnly"]), ("", expected, True))
			self.assertEqual(village["items"], [{"kind": 26, "x": 52, "y": 51, "orientation": 1, "ready": None, "own": True, "enemy": False,
				"activity": {"inside": [], "capacity": 0, "hours": None, "amount": None, "started": None, "mix": None, "result": None, "helpers": None, "training": None}}])	# unknown items are skipped
			self.assertEqual((village["population"], village["storage"], village["market"]), ({"used": 0, "limit": 5}, [], None))
			self.assertEqual((village["kinds"]["26"]["width"], village["kinds"]["26"]["unit"]), (4, False))
			self.assertEqual((village["daily"], village["dragons"], len(village["goals"])), (None, None, 15 + 3))
			catalog = self.client.get("/api/catalog?player=" + player).json
			self.assertTrue(catalog["entries"] and catalog["packs"] and catalog["offers"])
		self.assertEqual(self.client.get("/late/api/catalog").json, {"entries": [], "packs": [], "offers": [], "kinds": {}})
		self.assertEqual(self.client.get("/late/api/pictures/nobody.png").status_code, 404)
		self.assertEqual(self.client.post("/api/open", json={"player": "nobody"}).status_code, 404)
		self.assertEqual(self.client.post("/api/command", json={}).json["reason"], "readOnly")
		self.assertEqual(self.client.get("/village.json").json["items"], [[26, 52, 51, 1]])
		self.assertEqual({name: os.stat(os.path.join(self.serve.SAVES, name)).st_mtime_ns for name in os.listdir(self.serve.SAVES)}, before)

	def test_late_village(self):
		items = [{"id": str(i), "name": "x", "img_name": f"image{i // 2}", "type": "u" if i < 20 else "b", "race": "h", "width": "1",
			"height": "1", "velocity": "1", "cost": "1", "cost_type": "g", "subcat_functional": "411", "trains": "0", "upgrades_to": "0", "unit_capacity": "0"} for i in range(30)]
		make = lambda: self.serve.late_village(items, lambda image: image != "image0", units=5, buildings=100, each=2)
		result = make()
		self.assertEqual((result["items"], result["kinds"]), (make()["items"], make()["kinds"]))
		images = [result["kinds"][number]["image"] for number in {str(item["kind"]) for item in result["items"]}]
		self.assertEqual((len(images), len(set(images))), (5 + 5, 5 + 5))	# every picture once, only 5 buildings exist
		self.assertNotIn("image0", images)
		self.assertEqual(len(result["items"]), 20)
		self.assertTrue(self.client.post("/late/api/open", json={}).json["village"]["readOnly"])

class TestPacking(unittest.TestCase):
	def setUp(self):
		try:
			sys.path.append(os.path.join(REPO, "webclient", "convert"))	# it imports small.py
			self.convert = load("webclient_convert", "convert", "convert.py")
		except ImportError as e:
			self.skipTest(f"converter needs {e.name}")

	def test_images_do_not_overlap(self):
		sizes = [(30 + i * 37 % 300, 20 + i * 53 % 400) for i in range(300)]
		spots, pages = self.convert.place(sizes)
		for i, (page, x, y) in enumerate(spots):
			w, h = sizes[i]
			self.assertLessEqual(x + w, pages[page][0])
			self.assertLessEqual(y + h, pages[page][1])
			for (other, ox, oy), (ow, oh) in zip(spots[:i], sizes):
				self.assertFalse(page == other and x < ox + ow and ox < x + w and y < oy + oh and oy < y + h)
		self.assertTrue(all(max(size) <= self.convert.PAGE for size in pages))

	def test_more_than_one_page(self):
		spots, pages = self.convert.place([(500, 500)] * 20)
		self.assertGreater(len(pages), 1)
		self.assertEqual(len({*spots}), 20)

	def test_large_picture_gets_a_large_page(self):
		spots, pages = self.convert.place([(1500, 40), (30, 1300)])
		self.assertGreaterEqual(pages[spots[0][0]][0], 1500)
		self.assertGreaterEqual(pages[spots[1][0]][1], 1300)

	def test_rig(self):
		from PIL import Image
		with tempfile.TemporaryDirectory() as raw:
			folder = os.path.join(raw, "unit")
			os.mkdir(folder)
			Image.new("RGBA", (10, 20), (255, 0, 0, 255)).save(os.path.join(folder, "0.png"))
			Image.new("RGBA", (10, 20), (255, 0, 0, 255)).save(os.path.join(folder, "1.png"))	# the same picture
			colors = "1 1 1 0.5 0 0 0 0"
			with open(os.path.join(folder, "rig.txt"), "w") as f:
				f.write("fps 24\nimage 0 -5 -10 0.5 0\nimage 1 0 0 1 0\n"
					f"frame 0\npart 0 1 0 0 1 100 200 0 {colors}\npart 1 0 1 -1 0 0 0 1 {colors}\n"
					f"frame 0\nframe 2\npart 1 1 0 0 1 0 0 2 {colors}\ncheck 0 1.5\ncheck 2 0.5\n")
			atlas, sheets, vertices, core, worst, detail = self.convert.pack_rig(folder)
		self.assertEqual(atlas["states"], [[[0, 2], [2, 0]], [], [[2, 1]]])
		self.assertEqual((len(sheets), sheets[0].size), (1, (12, 22)))	# stored once
		self.assertEqual((atlas["groups"], core, worst), ([[0, 1]], 12 * 22 * 4, (1.5, 0)))
		corners = list(struct.iter_unpack("<4f12B", vertices))
		self.assertEqual(len(corners), 3 * 4)
		self.assertEqual(corners[0][:2], (95, 190))	# moved
		self.assertEqual(corners[2][:2], (115, 230))	# 10 x 20 pixels at half size
		self.assertEqual(corners[6][:2], (-20, 10))	# turned by 90 degrees
		self.assertEqual([corner[7] for corner in corners[:1]], [128])	# alpha
		self.assertEqual([corners[i * 4][13] for i in range(3)], [0, 1, 2])	# normal, add, multiply

	def test_rig_extra_animations(self):
		"""Special animations have pages of their own, and large effects in them get smaller."""
		from PIL import Image
		self.convert.MAX_EXTRA = 4000
		with tempfile.TemporaryDirectory() as raw:
			for name, size in (("0", (10, 20)), ("1", (60, 60)), ("2", (30, 30))):
				Image.new("RGBA", size, (255, 0, 0, 255)).save(os.path.join(raw, name + ".png"))
			colors = "1 1 1 1 0 0 0 0"
			with open(os.path.join(raw, "rig.txt"), "w") as f:
				f.write("fps 24\nimage 0 0 0 1 0\nimage 1 0 0 1 1\nimage 2 0 0 1 0\n"
					f"frame 0\npart 0 1 0 0 1 0 0 0 {colors}\n"
					f"frame 15\npart 0 1 0 0 1 0 0 0 {colors}\npart 1 1 0 0 1 0 0 0 {colors}\n"
					f"frame 20\npart 2 1 0 0 1 0 0 0 {colors}\n")
			atlas, sheets, vertices, core, worst, detail = self.convert.pack_rig(raw)
		self.assertEqual(atlas["groups"], [[0, 1], [1, 2], [2, 3]])
		self.assertEqual([sheet.size for sheet in sheets], [(12, 22), (33, 33), (32, 32)])	# only the effect is smaller
		corners = list(struct.iter_unpack("<4f12B", vertices))
		self.assertEqual([corners[i * 4][12] for i in range(4)], [0, 0, 1, 1])	# main page, then the one of the animation
		self.assertEqual(corners[2 * 4 + 2][:2], (60, 60))	# still as large on the screen
