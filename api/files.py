"""The files of the web client, for server.py and webclient/serve.py."""
import os

from flask import request, send_from_directory

_REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEBCLIENT = os.path.join(_REPO, "webclient")
THUMBS = os.path.join(_REPO, "assets", "buildingthumbs")

# send_from_directory answers 404 if a path leaves the folder

def page():
	dist = os.path.join(WEBCLIENT, "dist")
	if not os.path.exists(os.path.join(dist, "index.html")):
		return "The web client is not built yet: run `npm install` and `npm run build` in webclient/", 503
	return send_from_directory(dist, "index.html", max_age=0)

def built(path):
	return send_from_directory(os.path.join(WEBCLIENT, "dist", "assets"), path)

def atlas(path):
	response = send_from_directory(os.path.join(WEBCLIENT, "atlas"), path, max_age=0)
	if path.endswith(".bin") and "gzip" in request.accept_encodings and response.status_code == 200:
		# the files are gzip already: browsers unpack it in the background, without stopping the game
		response.headers["Content-Encoding"] = "gzip"
		response.vary.add("Accept-Encoding")
	return response

def thumbnail(image):
	"""Some of the pictures are PNG, the web client always asks for .jpg."""
	name = image + ".jpg"
	if not os.path.exists(os.path.join(THUMBS, name)):
		name = image + ".png"
	return send_from_directory(THUMBS, name, max_age=24 * 3600)
