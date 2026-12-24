import copy
import importlib.util
import os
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
		spots, pages = self.convert.place([(1000, 1000)] * 20)
		self.assertGreater(len(pages), 1)
		self.assertEqual(len({*spots}), 20)
