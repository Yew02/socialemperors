import logging
import os
import shutil
import uuid
from http.client import HTTPException
from urllib.request import urlopen

log = logging.getLogger('__main__')

DOWNLOAD_TIMEOUT = 10	# seconds

def download_file(url, dest):
	"""Download `url` to `dest`. Returns False if it can't be fetched (offline, 404, bad URL...)."""
	tmp = f"{dest}.{uuid.uuid4().hex}.tmp"
	try:
		os.makedirs(os.path.dirname(dest), exist_ok=True)
		with urlopen(url, timeout=DOWNLOAD_TIMEOUT) as response, open(tmp, 'wb') as f:
			shutil.copyfileobj(response, f)
		os.replace(tmp, dest)
		return True
	except (OSError, HTTPException, ValueError) as err:
		log.info(f" * Download failed: {url} ({err})")
		if os.path.exists(tmp):
			os.remove(tmp)
		return False
