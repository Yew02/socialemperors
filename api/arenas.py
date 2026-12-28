"""
The battles in the survival arenas: QuestSurvival in the Flash client.

The client makes the enemies, nobody else knows them. The server only looks that the time can be true. No soldier is lost.
"""
import json

from get_game_config import get_item_from_id
from op import cmd_survival_buy_life, cmd_survival_end, cmd_survival_start

from api import rules, survival
from api.battle import VERSION, Island, settings
from api.orders import Refused

RELIC = 1253
SOLDIERS = 30	# MAX_USER_UNITS_SURVIVAL
TAKES_LIVES = False	# a battle costs a life that is back after 3 hours. Off while the islands are tested, they have no waiting time either

def buy_life(village, command):
	if not cmd_survival_buy_life(village.save, None, [int(settings()["SURVIVAL_BUY_LIVE_CASH"])], VERSION, village.number):
		raise Refused("notEnough", "cash")
	return []

def strongest(soldiers):
	"""getUserArmy"""
	chosen, left = {}, SOLDIERS
	for kind in sorted(soldiers, key=lambda kind: -rules.number(get_item_from_id(kind), "attack")):
		if left:
			chosen[kind] = min(left, soldiers[kind])
			left -= chosen[kind]
	return chosen

def start(village, number, soldiers):
	if survival.ARENAS[number][3] is None or number not in village.save["privateState"]["survivalMaps"] or int(village.town["level"]) < survival.LEVEL or not soldiers:
		raise Refused("notAllowed")
	if TAKES_LIVES and not cmd_survival_start(village.save, None, [], VERSION, village.number):
		raise Refused("notReady")
	return Arena(village, number, strongest(soldiers))

class Arena(Island):
	needs_army = False

	def __init__(self, village, number, soldiers):
		super().__init__(village.save, number, 1, soldiers, village.number)
		self.started = village.now
		self.coming |= {kind for wave in survival.ARENAS[number][3] for kind in wave["kinds"]} | set(survival.ARENAS[number][2].values())

	def _is_neutral(self, subcat):
		return True

	def _load(self):
		super()._load()
		self.relic = next(thing for thing in self.things if thing.kind == RELIC)
		self.relic.own = self.relic.guest = True

	def _is_won(self):
		return False

	def fight(self, village, command):
		"""Only those of the player: the others are not known here. The relic is lost with `survived`."""
		return super().fight(village, {"killed": [], "lost": [ref for ref in command["lost"] if ref["kind"] != RELIC]})

	def survived(self, village, seconds):
		"""The relic is destroyed, or the player has enough. sendResults: the best unit for this time"""
		seconds = max(0, min(seconds, village.now - self.started))
		_, _, prizes, _ = survival.ARENAS[self.number]
		# `reward`: more than the first time, but the others exactly
		prize = next((kind for minutes, kind in reversed(prizes.items()) if seconds >= minutes * 60), None) if seconds > min(prizes) * 60 else None
		before = int(village.save["privateState"]["survivalMaps"][self.number]["tp"])
		cmd_survival_end(village.save, None, [self.number, seconds, json.dumps({str(prize): 1} if prize else None)], VERSION, self.town)
		self._end(seconds, seconds > before)
		if prize:
			self.result["won"] = True
			self.result["prizes"].append({"kind": prize, "count": 1})

	def _end(self, seconds, is_best):
		self.result = {"won": False, "honor": 0, "lost": [], "recovered": 0, "prizes": [], "survived": {"seconds": seconds, "best": is_best}}

	def finish(self, save, won):
		"""The player went away without a word."""
		self._end(0, False)

	def describe(self):
		name, _, _, waves = survival.ARENAS[self.number]
		return {
			**super().describe(),
			"name": rules.literal(name),
			"text": rules.literal(survival.TEXT).strip(),
			"goal": "relic",
			"survival": {"relic": {"kind": RELIC, "x": self.relic.x, "y": self.relic.y}, "doors": [{"x": x, "y": y} for x, y in survival.DOORS], "waves": waves},
		}
