"""
Reads what units do by themselves while they attack from the delegates of the decompiled Flash client. skills.py has the runner: here onAttack
is called again and again, to see which attack is a special one. Writes src/game/original/autos.json for src/game/autos.ts. What it does not
understand is in autos_by_hand.json, read by people. auto_classes.json has the classes with their units.

	python webclient/convert/autos.py <folder with the decompiled scripts>
"""
import copy
import json
import os
import re
import sys

import skills
from skills import AIM, NOTHING, Place, Call, Delegate, SELF, Test, Thing, Unknown, effective, number, tidy

OUT = os.path.join(skills.REPO, "webclient", "src", "game", "original", "autos.json")
CALLS = 72	# attacks to look at
NORMAL = object()
# What the fields of IsoUnit are in the beginning
FIRST = {"DAMAGE_SPECIAL_GOLEM": 50, "specialStatus": 0, "unitsConverted": 0}

class Auto(Delegate):
	"""The delegate of a unit that has no skills for the player, or something besides them."""
	far, animation, range = 1, 2, 1

	def field(self, name):
		value = super().field(name)
		if value is None and name in self.state and self.state[name] is None:
			default = self.defaults().get(name)
			if default is not None:
				self.state[name] = value = default
		return value

	def source(self):
		with open(skills.paths[self.chain[0].name], encoding="utf-8-sig") as file:
			return file.read()

	def defaults(self):
		"""ActionScript gives numbers and truth values a first value."""
		if not hasattr(self, "_defaults"):
			self._defaults = {}
			for one in self.chain:
				with open(skills.paths[one.name], encoding="utf-8-sig") as file:
					self._defaults.update({name: False if kind == "Boolean" else 0 for name, kind in re.findall(r"(?:private|protected|public) var (\w+):(int|uint|Number|Boolean);", file.read())})
		return self._defaults

	def own(self, name):
		if name == "iAnimation":
			return self.animation
		if name in ("iAttackRange", "__iAttackRange"):
			return self.range
		if name.lstrip("_") == "doingStuff":
			return False
		if name in FIRST and name not in self.state:
			return FIRST[name]
		return super().own(name)

	def get(self, value, name):
		if value is None and name in ("target", "currentTarget"):
			return SELF	# of an event
		if isinstance(value, Call) and name in ("magicAsset", "area"):
			return NOTHING
		if value is skills.CLIP and name == "currentFrame" and self.frame is None:
			return 999	# long after its beginning
		if isinstance(value, Thing) and value.what == "one" and name == "iPopulationCount":
			return Thing("population")
		return super().get(value, name)

	def set(self, where, value, env):
		if where[0] == "get" and where[2] == "Incapacitated":
			one = self.value(where[1], env)
			if isinstance(one, Thing) and one.what == "one":
				if value is True:	# until it is eaten or let go
					self.effect(one, {"ail": "held", "attack": 0, "times": 1, "every": 2})
				return
		return super().set(where, value, env)

	def frames(self, frames, function, again):
		if not again or self.act is None or len(frames) != 1:
			return super().frames(frames, function, again)
		# the class counts until it is enough
		act, free, found = self.act, self.free, []
		self.finish, self.free = False, True
		while not self.finish:
			if len(found) > 60:
				# something else stops it
				self.free, self.act, self.finish = free, act, False
				return super().frames(frames, function, again)
			self.frame = int(number(frames[0]))
			steps = self.inside(lambda: self.run(function, []))
			self.frame, self.act = None, act
			found.append(steps)
		self.free, self.finish = free, False
		if any(steps != found[0] for steps in found[:-1]):
			raise Unknown("not the same every time")
		act.update(at=[int(frames[0])], does=found[0], again=True, seconds=tidy(((len(found) - 1) * self.length(act["animation"]) + frames[0] + 1) / self.fps))

	def compare(self, sign, a, b):
		if isinstance(a, Place) and isinstance(b, Place) and (a.of, a.axis) == (b.of, b.axis):
			a, b = a.more, b.more
		return super().compare(sign, a, b)

	def on_one(self, one, name, v):
		if name in ("pushInAirEnd", "getBounds", "hasEventListener", "addEventListener", "removeEventListener", "continueCurrentStateAnimation"):
			return NOTHING
		return super().on_one(one, name, v)

	def particle(self, v):
		if v[3] in (6, 9, 16, 31):
			return NOTHING
		return super().particle(v)

	def same(self, a, b):
		for one, other in ((a, b), (b, a)):
			if isinstance(one, Thing) and one.what == "random" and isinstance(other, (int, float)):
				return Test({"chance": tidy(1 / max(1, round(one.high - one.low)))})
		return super().same(a, b)

	def shoot(self, values):
		v = list(values) + [None] * (3 - len(values))
		return super().shoot([*v[:2], v[2] or AIM, *(v[3:] or [self.own("projectileDefinition"), True, 0, -1])] if len(v) < 4 or v[3] in (None, 0) else [*v[:2], v[2] or AIM, *v[3:]])

	def library(self, name, v):
		if name == "onAttack":
			method = self.method("onAttackAtDistance")
			return self.run(method, [SELF, self.far]) if method else True
		if name in ("onAttackAtDistance", "onUpdateMove", "onEnterTile"):
			return True
		if name == "onLeaveFight":
			return None
		if name == "checkForFrameToDoAction" and self.act is None:
			self.animate(2, True)
		if name == "hasEventListener":
			return False
		if name in ("updateDirection", "onUpdate", "removeCheckForFrame", "continueCurrentStateAnimation"):
			return None
		if name == "addEventListener" and not self.setup and self.act is None and (v[0].name if isinstance(v[0], Thing) else v[0]) == "ENTER_FRAME":
			self.animate(self.animation, True)
		if name == "dispararProjectil":
			steps = self.inside(lambda: self.shoot([]))
			return self.emit({"later": tidy(v[0] / 30), "does": steps} if v and v[0] else steps[0]) and None
		if name == "shootProjectileDelayed":
			steps = self.inside(lambda: self.shoot_external(v[1:]))
			return self.emit({"later": tidy(number(v[0]) / 30), "does": steps}) and None
		return super().library(name, v)

	def engine(self, part, name, v):
		if name == "distance" and len(v) > 1:
			return [self.far, 0, 0]
		return super().engine(part, name, v)

	def on_timer(self, timer, name, v):
		if name in ("start", "reset", "stop") and self.setup:
			return None
		if name == "start":
			flags = self.flags_of(lambda: [self.run(one, [None]) for one in (*timer.fields["ticks"], *timer.fields["ends"])])
			if flags:
				self.flags.update(dict.fromkeys(flags, tidy(number(timer.fields["delay"]) / 1000)))
				return None
		return super().on_timer(timer, name, v)

	def flags_of(self, does):
		"""Names of what is only switched on, None if something else happens"""
		before, act, finish = dict(self.state), self.act, self.finish
		try:
			steps = self.inside(does)
		except Unknown:
			steps = [None]
		found = [name for name, value in self.state.items() if value is True and before.get(name) is not True]
		self.state, self.act, self.finish = before, act, finish
		return None if steps else found

	def attack_once(self):
		"""The steps of the next attack, or NORMAL"""
		self.act, self.directional, self.written, self.budget, self.finish, self.frame = None, [], set(), 60000, False, None
		self.listeners, self.starting, self.free, self.one, self.stack, self.depth = [], set(), True, None, [], 0
		before, answer = {name: value for name, value in self.state.items() if isinstance(value, bool)}, None
		def go():
			nonlocal answer
			method = self.method("onAttack")
			answer = self.run(method, [SELF]) if method else self.library("onAttack", [SELF])
			self.free = False
			if self.listeners and self.act is not None and not self.act["at"] and "seconds" not in self.act:
				self.play()
		steps = self.inside(go)
		self.state.update(before)
		if not effective(steps):
			if answer is True or answer is False and not steps:
				return NORMAL if answer else "nothing"
			return steps if steps else NORMAL
		return NORMAL if is_normal(steps) else steps

def is_normal(steps):
	"""It only hits the target once, with its attack."""
	return steps == [{"near": "aim", "does": [{"hit": {"attack": 1}}]}] or steps == [{"hit": {"attack": 1}}]

def period(found):
	for size in range(1, len(found) // 2 + 1):
		if all(found[i] == found[i + size] for i in range(len(found) - size)):
			return found[:size]
	if found and len(found) > CALLS // 2:	# the first ones may be others
		return period(found[1:])
	raise Unknown("no order in its attacks")

def begin(name, kind, image, reach, far=1):
	runner = Auto(name, kind, name, image)
	runner.flags, runner.steps, runner.far, runner.range = {}, None, far, reach
	for hook in (None, "onInit"):
		for one in reversed(runner.chain):
			wanted = hook or one.name
			if wanted in one.methods:
				runner.run(Call(one.methods[wanted], one, wanted), [SELF] if hook else [])
	runner.setup = False
	return runner

def getter(runner, name):
	for one in runner.chain:
		if name in one.getters:
			return runner.run(Call(one.getters[name], one, name), [])

def timed_by_frames(runner, new):
	"""animationSpecialUnits: some ticks of normal attacks, then a special animation"""
	every, lasts = (getter(runner, f"arFramesSpecialAttacking{part}") for part in ("Interval", "Duration"))
	if not every or getter(runner, "bSpecialUnit") is not True:
		return None
	does = []
	for index in range(len(every)):
		one = new()
		one.animation = 6 + index
		steps = one.attack_once()
		does.append(None if steps is NORMAL else [] if steps == "nothing" else steps)
		runner.shows |= one.shows
	if all(one is None for one in does):
		raise Unknown("nothing special in its phases")
	return {"every": [tidy(one) for one in every], "lasts": [tidy(one) for one in lasts], "does": does}

def hooks(runner):
	"""What happens on every new tile"""
	method = runner.method("onEnterTile")
	if not method:
		return None
	runner.act, runner.directional, runner.written, runner.budget, runner.free, runner.listeners = None, [], set(), 60000, True, []
	steps = runner.inside(lambda: runner.run(method, [SELF]))
	return steps if effective(steps) else None

def auto(name, kind, image, reach):
	"""{phases, enters, zones: [{far: up to this distance, attacks: [null: a normal one, or steps], timed: [{every: seconds, does}]}]}, sights"""
	result, shows, zones = {}, set(), []
	new = lambda far=1: begin(name, kind, image, reach, far)
	first = new()
	phases, enters = timed_by_frames(first, new), hooks(new())
	if phases:
		result["phases"] = phases
	if enters:
		result["enters"] = enters
	for far in range(1, reach + 1):
		runner = new(far)
		found = [runner.attack_once() for _ in range(CALLS)]
		found = [None if one is NORMAL else [] if one == "nothing" else one for one in found]
		one = {"attacks": period(found)}
		for flag, seconds in runner.flags.items():
			special = new(far)
			special.state[flag] = True
			steps = special.attack_once()
			shows |= special.shows
			if steps is not NORMAL and steps != "nothing":
				one.setdefault("timed", []).append({"every": seconds, "does": steps})
		shows |= runner.shows
		if zones and {**zones[-1], "far": 0} == {**one, "far": 0}:
			zones[-1]["far"] = far
		else:
			zones.append({"far": far, **one})
	if len(zones) > 1 or zones[0]["attacks"] != [None] or "timed" in zones[0]:
		result["zones"] = zones
	if not result:
		raise Unknown("nothing special")
	died = first.method("onDead")
	if died:
		runner = new()
		runner.act, runner.directional, runner.written, runner.budget, runner.free, runner.listeners, runner.starting = None, [], set(), 60000, True, [], set()
		steps = runner.inside(lambda: runner.run(died, [None]))
		shows |= runner.shows
		if effective(steps):
			result["died"] = steps
	missed = {hook for hook in ("onInitBeam", "onEndProjectile", "onEndProjectileTime") if first.method(hook)}
	if "ENTER_FRAME" in first.source() and "phases" not in result and '"act"' not in json.dumps(result):
		missed.add("ENTER_FRAME")
	if missed:
		raise Unknown("also has " + " ".join(sorted(missed)))
	return result, shows | first.shows

def lengths(one, image):
	"""Adds how many frames the animations have. Units without a picture for the special attack show the last one they have, the normal attack."""
	if isinstance(one, list):
		for step in one:
			lengths(step, image)
	elif isinstance(one, dict):
		for value in one.values():
			lengths(value, image)
		if "animation" in one:
			try:
				one["length"] = skills.length_of(image, one["animation"])
			except Unknown:
				one.update(animation=2, length=skills.length_of(image, 2))
			if skills.atlas_of(image)["fps"] != 30:
				one["fps"] = tidy(skills.atlas_of(image)["fps"])

def look(one, summons):
	if isinstance(one, dict):
		summons.update(one[name] for name in ("call", "egg") if name in one)
		if "leaves" in one:
			summons.add(one["leaves"]["kind"])
	for step in one.values() if isinstance(one, dict) else one if isinstance(one, list) else ():
		look(step, summons)

def main(folder, only):
	skills.load(folder)
	skills.paths.update({name: one for name, one in skills.classes.items() if isinstance(one, str)})
	skills.classes["MagicParticle path"] = skills.classes["MagicParticle"]
	skills.FRAMES.update(skills.particle_frames())
	os.chdir(skills.REPO)
	sys.path.insert(0, skills.REPO)
	from get_game_config import get_game_config
	items = {int(item["id"]): item for item in get_game_config()["items"]}
	with open(os.path.join(skills.HERE, "autos_by_hand.json"), encoding="utf-8") as file:
		by_hand = json.load(file)
	with open(os.path.join(skills.HERE, "auto_classes.json"), encoding="utf-8") as file:
		wanted = json.load(file)
	good, bad = {}, {}
	for name, kinds in wanted.items():
		if only and name not in only:
			continue
		for kind in kinds:
			image, reach = items[kind]["img_name"], max(1, int(items[kind]["attack_range"]))
			try:
				one = copy.deepcopy(by_hand[name]) if name in by_hand else auto(name, kind, image, reach)[0]
				if "same as" in one:
					one = copy.deepcopy(by_hand[one["same as"]])
				one = one.get("by kind", {}).get(str(kind), one)
				if not one:
					raise Unknown("nothing special")
				lengths(one, image)
				good[kind] = one
			except (Unknown, KeyError, TypeError, AttributeError, IndexError, ValueError, FileNotFoundError) as error:
				if only:
					import traceback
					traceback.print_exc()
				bad[f"{name} {kind}"] = skills.why(error)
	return good, bad

def write(good):
	books, kinds, called = [], {}, {}
	for kind, one in sorted(good.items()):
		text = json.dumps(one, separators=(",", ":")).replace("fireBallDevil", "fireball_01")
		if text not in books:
			books.append(text)
		kinds[kind] = books.index(text)
		look(one, called.setdefault(kind, set()))
	with open(os.path.join(skills.REPO, "api", "minions.py"), "w") as file:
		file.write("# Which units others call by themselves. Made by webclient/convert/autos.py.\nMINIONS = {\n"
			+ "".join(f"\t{kind}: {tuple(sorted(minions))},\n" for kind, minions in called.items() if minions) + "}\n")
	with open(OUT, "w") as file:
		file.write('{"kinds":' + json.dumps(kinds, separators=(",", ":")) + ',\n"books":[\n' + ",\n".join(books) + "\n]}\n")

if __name__ == "__main__":
	good, bad = main(sys.argv[1], sys.argv[2:])
	if sys.argv[2:]:
		print(json.dumps(good, indent=1))
	else:
		write(good)
	print(len(good), "good", len(bad), "bad")
	for name, why in bad.items():
		print(name, "|", why)
