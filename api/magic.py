"""The spellbook: PopupWizardry, SelectedMagic and MagicManager in the Flash client. What spells do is calculated by the web client."""
from constants import Constant
from engine import add_mana, pay_mana
from get_game_config import get_game_config

from api import orders
from api.rules import number, price

# SpellSummonGolem, SpellSummonYeti and SpellSummonDragon
_SUMMONS = {
	6: (Constant.ID_UNIT_SUMMONED_GOLEM,), 10: (Constant.ID_UNIT_SUMMONED_YETI,),
	12: (Constant.ID_UNIT_BAHAMUT_ELECTRIC, Constant.ID_UNIT_RED_BAHAMUT_DRAGON, Constant.ID_UNIT_GOLDEN_BAHAMUT_DRAGON,
		Constant.ID_UNIT_BLACK_BAHAMUT_DRAGON, Constant.ID_UNIT_GREEN_BAHAMUT_DRAGON),
}

def _spells():
	return {int(spell["id"]): spell for spell in get_game_config()["magics"]}

def _learned(save):
	return save["privateState"].get("magics") or {}

def book():
	"""What never changes: Spellbook"""
	config = get_game_config()["globals"]
	return {
		"spells": [{
			"id": spell_id,
			"name": str(spell["name"]),
			"text": str(spell["description"]),
			"image": str(spell["img_name"]),
			"mana": number(spell, "mana"),
			"level": number(spell, "level"),
			"prices": [price("gold", number(spell, "gold")), price("cash", number(spell, "cash"))],
			"summons": list(_SUMMONS.get(spell_id, ())),
		} for spell_id, spell in sorted(_spells().items(), key=lambda entry: number(entry[1], "level"))],
		"ranks": [int(config["NUM_SPELL_USES_LVL2"]), int(config["NUM_SPELL_USES_LVL3"])],
		"manaPrices": [price("gold", int(config["COST_MANA_GOLD"])), price("cash", int(config["COST_MANA_CASH"]))],
		"manaAmount": int(config["MANA_PER_PURCHASE"]),
	}

def describe(save):
	known = _spells()
	return {"mana": int(save["privateState"].get("mana") or 0), "learned": {str(key): int(uses) for key, uses in _learned(save).items() if int(key) in known}}

def kinds(status):
	"""That the learned spells call"""
	return {kind for key in status["magic"]["learned"] for kind in _SUMMONS.get(int(key), ())}

def buy_mana(village, command):
	config, resource = get_game_config()["globals"], command["resource"]
	costs = {orders.TYPES[resource]: int(config["COST_MANA_CASH" if resource == "cash" else "COST_MANA_GOLD"])}
	orders.check_price(village, costs)
	orders.pay(village, costs)
	add_mana(village.save, config["MANA_PER_PURCHASE"])
	return []

def learn(village, command):
	"""With cash also before the level is reached."""
	spell, resource, state = _spells().get(command["id"]), command["resource"], village.save["privateState"]
	if spell is None:
		raise orders.Refused("notFound")
	if str(command["id"]) in _learned(village.save):
		raise orders.Refused("notAllowed")
	if resource == "gold" and village.town["level"] < number(spell, "level"):
		raise orders.Refused("level")
	costs = {orders.TYPES[resource]: number(spell, resource)}
	orders.check_price(village, costs)
	orders.pay(village, costs)
	state["magics"] = {**_learned(village.save), str(command["id"]): 0}
	add_mana(village.save, spell["mana"])
	return []

def cast(village, command):
	spell, learned = _spells().get(command["id"]), _learned(village.save)
	if spell is None or str(command["id"]) not in learned:
		raise orders.Refused("notFound")
	if not pay_mana(village.save, spell["mana"]):
		raise orders.Refused("notAllowed")
	learned[str(command["id"])] += 1
	return []

COMMANDS = {"buyMana": buy_mana, "learnSpell": learn, "castSpell": cast}
