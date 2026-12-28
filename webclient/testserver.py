"""
The game server with copies of the saves, to try out the web client: http://127.0.0.1:5052/web/

The real saves are only read. Everything is lost when it stops, unless a folder is given:

	python webclient/testserver.py [folder for the copies]
"""
import glob
import os
import shutil
import sys
import tempfile

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 5052

def main():
	real = os.path.join(REPO, "saves")
	folder = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else tempfile.mkdtemp(prefix="se_test_saves_")
	if os.path.realpath(folder) == os.path.realpath(real) or os.path.realpath(folder).startswith(os.path.realpath(real) + os.sep):
		sys.exit("Use another folder than the real saves")
	os.makedirs(folder, exist_ok=True)
	if not glob.glob(os.path.join(folder, "*.save.json")):
		for path in glob.glob(os.path.join(real, "*.save.json")):
			shutil.copy2(path, folder)

	sys.path.insert(0, REPO)
	os.chdir(REPO)
	import bundle
	bundle.SANDBOX_DIR = os.path.join(folder, "sandbox")
	bundle.SAVES_DIR = folder	# before sessions is imported, it takes the value from here
	# the server converts old villages in these folders and fills them, so it gets copies as well
	others = tempfile.mkdtemp(prefix="se_test_")
	for name in ("ENEMIES_DIR", "FRIENDS_DIR"):
		copy = os.path.join(others, name)
		if os.path.isdir(getattr(bundle, name)):
			shutil.copytree(getattr(bundle, name), copy)
		setattr(bundle, name, copy)
	import sessions
	import server
	from api import quests
	quests.TIMER_OGRES_VILLAGE = 0	# the next quest of the map can begin at once, the real game waits for 4 hours
	assert sessions.SAVES_DIR == folder
	print(f"Copies of the saves: {folder}", flush=True)
	# the page of the Flash client contains the address: without this it would play on the real server
	server.host, server.port = "127.0.0.1", PORT
	server.app.secret_key = "TEST"
	server.app.config["SESSION_COOKIE_NAME"] = "se_test"	# cookies are shared between ports, do not log out the real game
	server.app.run(host="127.0.0.1", port=PORT, threaded=True)

if __name__ == "__main__":
	main()
