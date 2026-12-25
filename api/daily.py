"""The reward for playing every day. The Flash client claims it by itself when it opens a village, both use the same data."""
import daily_bonus
from engine import DAILY_BONUS_REPEATABLE
from get_game_config import get_daily_bonus

from api import rules

DAYS = 5
_RESOURCES = {**rules.RESOURCES, "x": "xp", "m": "mana", "p": "potions"}

def _rewards(day):
	reward = get_daily_bonus(day)["reward"]
	return [{"kind": int(amount), "count": 1} if resource == "u" else rules.price(_RESOURCES[resource], int(amount))
		for resource, amount in reward.items()]

def _is_ready(state):
	return bool(state["showDailyBonus"]) and state["numDayLogged"] != state["lastDayRewarded"] and 1 <= state["numDayLogged"] <= DAYS

def describe(save):
	state = save["privateState"]
	if "lastDayRewarded" not in state:
		return None	# an old save, serve.py does not convert it
	ready = _is_ready(state)
	following = state["numDayLogged"] if ready else state["lastDayRewarded"] + 1
	if following > DAYS:
		if not DAILY_BONUS_REPEATABLE:
			return None
		following = 1
	return {"days": [_rewards(day) for day in range(1, DAYS + 1)], "today": max(0, following - 1), "ready": ready}

def claim(save, now):
	"""Returns the kinds that the player gets, which daily_bonus leaves to the client, and everything together. None: not now"""
	state = save["privateState"]
	if not _is_ready(state):
		return None
	rewards = _rewards(state["numDayLogged"])
	daily_bonus.claim_daily_bonus(save, now)
	return [entry for entry in rewards if "kind" in entry], rewards
