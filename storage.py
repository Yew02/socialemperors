import json
import logging
import os
import shutil
import threading
import time

log = logging.getLogger('__main__')

BACKUP_DIR_NAME = "backups"
SAVE_SUFFIX = ".save.json"

# Flask serves requests from several threads, only one may touch the disk at a time
lock = threading.RLock()

def read_json(path):
	with open(path, 'r', encoding='utf-8') as f:
		return json.load(f)

def write_json(path, data):
	"""Write JSON so that `path` always holds either the old or the new content, never half of it."""
	# serialize first, if this fails the file on disk is left alone
	text = json.dumps(data, indent='\t')
	tmp = path + ".tmp"
	with lock:
		with open(tmp, 'w', encoding='utf-8') as f:
			f.write(text)
			f.flush()
			os.fsync(f.fileno())
		os.replace(tmp, path)

# Backups live in a "backups" folder next to the file:
#    <name>.<timestamp ns>.auto.json     periodic, only the newest ones are kept
#    <name>.<timestamp ns>.migrate.json  made before converting an old save, never deleted

def _backup_name(path):
	name = os.path.basename(path)
	for suffix in (SAVE_SUFFIX, ".json"):
		if name.endswith(suffix):
			return name[:-len(suffix)]
	return name

def list_backups(path, kind = None):
	"""Backups of `path`, newest first."""
	folder = os.path.join(os.path.dirname(path), BACKUP_DIR_NAME)
	if not os.path.isdir(folder):
		return []

	prefix = _backup_name(path) + "."
	found = []
	for file in os.listdir(folder):
		if not file.startswith(prefix):
			continue
		parts = file[len(prefix):].split(".")
		if len(parts) != 3 or not parts[0].isdigit() or parts[2] != "json":
			continue
		if kind and parts[1] != kind:
			continue
		found.append((int(parts[0]), os.path.join(folder, file)))

	return [file for _, file in sorted(found, reverse=True)]

def _backup_time(backup):
	return int(os.path.basename(backup).split(".")[-3]) / 1e9

def _copy_to_backups(path, kind):
	folder = os.path.join(os.path.dirname(path), BACKUP_DIR_NAME)
	os.makedirs(folder, exist_ok=True)
	dest = os.path.join(folder, f"{_backup_name(path)}.{time.time_ns()}.{kind}.json")
	tmp = dest + ".tmp"
	shutil.copyfile(path, tmp)
	os.replace(tmp, dest)
	return dest

def backup_before_migration(path):
	with lock:
		return _copy_to_backups(path, "migrate")

def backup_periodic(path, interval_seconds, keep):
	"""Back up the file on disk unless there is a recent backup already. Returns the new backup or None."""
	if keep <= 0:
		return None
	with lock:
		if not os.path.exists(path):
			return None
		backups = list_backups(path, "auto")
		if backups and 0 <= time.time() - _backup_time(backups[0]) < interval_seconds:
			return None
		created = _copy_to_backups(path, "auto")
		for old in list_backups(path, "auto")[keep:]:
			os.remove(old)
		return created

def recover_from_backup(path, is_valid):
	"""Restore the newest usable backup over a corrupted file. The corrupted file is kept as *.corrupt.
	Returns the restored data, or None if there is nothing to restore (the file is then left alone)."""
	with lock:
		for backup in list_backups(path):
			try:
				data = read_json(backup)
				if not is_valid(data):
					continue
			except (ValueError, OSError):
				continue
			os.replace(path, f"{path}.{time.time_ns()}.corrupt")
			write_json(path, data)
			log.warning(f" * Restored {os.path.basename(path)} from {os.path.basename(backup)}")
			return data
	return None
