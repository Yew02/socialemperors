"""
Who controls a village: the web client that opened it last, until the Flash client sends something.
Only in memory: after a restart of the server the village has to be opened again. Use it with storage.lock.
"""
import secrets

_sessions = {}	# player -> Session

class Session:
	def __init__(self):
		self.town = 0		# number of the map in the save
		self.island = None	# islands.Island while the player is on one
		self.visit = None	# see visits.py, while the player is there
		self.spy = None		# the rival that the player looks at, see pvp.py
		self.token = secrets.token_urlsafe(24)
		self.number = 0		# of the last command
		self.answer = None	# to it
		self.harvests = {}	# see village.Village
		self.kinds = set()	# numbers of the kinds that the client knows

def open_session(player):
	_sessions[player] = Session()
	return _sessions[player]

def get_session(player, token):
	"""None if somebody else has the village now."""
	session = _sessions.get(player)
	if session and secrets.compare_digest(session.token.encode(), token.encode("utf-8", "replace")):
		return session
	return None

def close_session(player):
	"""Nobody has the village then. Returns the session that ends, or None."""
	return _sessions.pop(player, None)
