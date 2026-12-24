import copy
import importlib.util
import os
import struct
import tempfile
import unittest

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def load(name, *path):
	spec = importlib.util.spec_from_file_location(name, os.path.join(REPO, "webclient", *path))
	module = importlib.util.module_from_spec(spec)
	spec.loader.exec_module(module)
	return module

class TestVillage(unittest.TestCase):
	def test_village(self):
		serve = load("webclient_serve", "serve.py")
		serve.items[26] = {"name": "Town Hall", "img_name": "ayuntamiento", "type": "b", "width": "4", "height": "4", "velocity": "0"}
		save = {"maps": [{"level": 3, "items": [[26, 52, 51, 1, 0, 0, [], {}], [99999, 1, 1, 0, 0, 0, [], {}]]}]}
		before = copy.deepcopy(save)
		result = serve.village(save)
		self.assertEqual(result["items"], [[26, 52, 51, 1]])	# unknown items are skipped
		self.assertEqual(result["kinds"][26]["width"], 4)
		self.assertFalse(result["kinds"][26]["unit"])
		self.assertEqual(save, before)

class TestPacking(unittest.TestCase):
	def setUp(self):
		try:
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
				f.write("fps 24\nimage 0 -5 -10 0.5\nimage 1 0 0 1\n"
					f"frame 0\npart 0 1 0 0 1 100 200 0 {colors}\npart 1 0 1 -1 0 0 0 8 {colors}\n"
					f"frame 0\nframe 2\npart 1 1 0 0 1 0 0 3 {colors}\n")
			self.convert.java = lambda *args: None
			atlas, sheets, vertices = self.convert.pack_rig(("unit", 15, 1, 1, "unit"), raw)
		self.assertEqual(atlas["states"], [[[0, 2], [2, 0]], [], [[2, 1]]])
		self.assertEqual((len(sheets), sheets[0].size), (1, (12, 22)))	# stored once
		corners = list(struct.iter_unpack("<4f12B", vertices))
		self.assertEqual(len(corners), 3 * 4)
		self.assertEqual(corners[0][:2], (95, 190))	# moved
		self.assertEqual(corners[2][:2], (115, 230))	# 10 x 20 pixels at half size
		self.assertEqual(corners[6][:2], (-20, 10))	# turned by 90 degrees
		self.assertEqual([corner[7] for corner in corners[:1]], [128])	# alpha
		self.assertEqual([corners[i * 4][13] for i in range(3)], [0, 1, 2])	# normal, add, multiply
