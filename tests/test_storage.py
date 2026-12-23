import json
import os
import tempfile
import unittest
from unittest import mock

import storage

class StorageTest(unittest.TestCase):
	def setUp(self):
		tmp = tempfile.TemporaryDirectory()
		self.addCleanup(tmp.cleanup)
		self.path = os.path.join(tmp.name, "abc.save.json")

	def test_failed_write_keeps_old_file(self):
		storage.write_json(self.path, {"v": 1})
		with self.assertRaises(TypeError):
			storage.write_json(self.path, {"v": object()})
		# power loss / crash before the new file is complete
		with mock.patch("storage.os.fsync", side_effect=OSError):
			with self.assertRaises(OSError):
				storage.write_json(self.path, {"v": 2})
		self.assertEqual(storage.read_json(self.path), {"v": 1})

	def test_periodic_backup_is_throttled_and_rotated(self):
		storage.write_json(self.path, {"v": 0})
		self.assertIsNotNone(storage.backup_periodic(self.path, 60, 3))
		self.assertIsNone(storage.backup_periodic(self.path, 60, 3))
		migration = storage.backup_before_migration(self.path)
		for i in range(1, 6):
			storage.write_json(self.path, {"v": i})
			storage.backup_periodic(self.path, 0, 3)
		kept = [storage.read_json(b)["v"] for b in storage.list_backups(self.path, "auto")]
		self.assertEqual(kept, [5, 4, 3])
		self.assertTrue(os.path.exists(migration))

	def test_no_backup_if_disabled_or_missing(self):
		self.assertIsNone(storage.backup_periodic(self.path, 0, 3))
		storage.write_json(self.path, {})
		self.assertIsNone(storage.backup_periodic(self.path, 0, 0))

	def test_recover_skips_bad_backups(self):
		storage.write_json(self.path, {"good": True})
		storage.backup_periodic(self.path, 0, 5)
		with open(self.path, "w") as f:
			f.write('{"good": tr')
		storage.backup_periodic(self.path, 0, 5)	# newest backup is corrupted too
		data = storage.recover_from_backup(self.path, lambda d: "good" in d)
		self.assertEqual(data, {"good": True})
		self.assertEqual(storage.read_json(self.path), {"good": True})
		folder = os.path.dirname(self.path)
		self.assertEqual(len([f for f in os.listdir(folder) if f.endswith(".corrupt")]), 1)

	def test_recover_without_backup_leaves_file(self):
		with open(self.path, "w") as f:
			f.write("broken")
		self.assertIsNone(storage.recover_from_backup(self.path, lambda d: True))
		with open(self.path) as f:
			self.assertEqual(f.read(), "broken")

if __name__ == "__main__":
	unittest.main()
