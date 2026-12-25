"""The nests: eggs are looked after in 10 steps, 6 hours each. PopupDragons and PopupMonstersNest in the Flash client."""
from engine import get_nest
from get_game_config import get_game_config

from api import rules

STEPS = 10			# TOTAL_STEPS_X_DRAGON, TOTAL_STEPS_X_MONSTER
STEP_TIME = 21600	# _stepTime
_NESTS = {	# building, kinds that hatch one after the other, name for the server, cash to go on now (two in turns: getCash)
	"dragons": (rules.DRAGONS, (638, 649, 651, 684, 698, 695), "dragon", (3, 15)),
	"monsters": (rules.MONSTERS, (717, 713, 742, 653), "monster", (7, 7)),
}

class Nest:
	"""None of its methods checks anything."""
	def __init__(self, village, name):
		self.village, self.state = village, village.save["privateState"]
		building, self.kinds, self.name, self.prices = _NESTS[name]
		self.keys = get_nest(self.name)
		self.exists = any(not village.is_unfinished(item) for item, _ in village.own_buildings((building,)))

	def _get(self, key):
		return int(self.state.get(self.keys[key], 0) or 0)

	def set(self, **values):
		for key, value in values.items():
			self.state[self.keys[key]] = value

	@property
	def number(self):
		return self._get("num")

	@property
	def active(self):
		return self._get("flag") != 0 and 0 <= self.number < len(self.kinds)

	@property
	def kind(self):
		return self.kinds[self.number] if self.active else self.kinds[0]

	@property
	def step(self):
		return min(self._get("step"), STEPS) if self.active else 0

	@property
	def ready(self):
		"""None: now"""
		since = self._get("ts") if self.active else 0
		return since + STEP_TIME if since and since + STEP_TIME > self.village.now else None

	@property
	def costs(self):
		"""To activate it: {resource type: amount}"""
		return {resource: int(get_game_config()["globals"][key]) for resource, key in self.keys["cost"].items()}

	@property
	def skip(self):
		return self.prices[self.number % 2]

	def take(self):
		"""After the last one the nest has to be bought again, desactivateNest."""
		kind, following = self.kind, self.number + 1
		more = following < len(self.kinds)
		self.set(flag=int(more), num=following if more else 0, step=0, ts=0)
		return kind

def describe(village, name):
	nest = Nest(village, name)
	return {
		"kind": nest.kind,
		"activate": None if nest.active else [rules.price(rules.RESOURCES[resource], amount) for resource, amount in nest.costs.items()],
		"step": nest.step,
		"steps": STEPS,
		"ready": nest.ready,
		"skip": rules.price("cash", nest.skip) if nest.ready else None,
	} if nest.exists else None
