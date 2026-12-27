"""
Takes the skills that the player starts in the panel (IsoSpecialUnit and its classes in the Flash client) out of the ActionScript, and
writes src/game/original/skills.json. src/game/recipes.ts carries them out.

	java -cp <convert-tools/ffdec/*>:<classes> ExportScripts <SocialEmpires1.4.07sec_fixed.swf> <folder>
	python webclient/convert/skills.py <folder with full path> [class ...]

With classes it only prints what it finds. The methods are run with symbols instead of a real fight: "the attack of the unit", "everybody
in a range". Whatever is not known stops it, and the skill is in the list of what is missing. It never guesses.
by_hand.json has those that somebody has read instead, by class and number (or "limit", or "skills" for all), with the same steps.
"""
import copy
import glob
import json
import math
import os
import re
import sys
from collections import Counter

from as3 import Class

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(REPO, "webclient", "src", "game", "original", "skills.json")
ATLAS = os.path.join(REPO, "webclient", "atlas")
LIBRARY = {"IsoSpecialUnit", "IsoLimitUnit", "IsoUnit", "IsoFightingElement", "IsoInteractiveElement", "IsoElement", "Sprite", "Object", None}

class Unknown(Exception):
	pass

class Leave(Exception):
	"""return, break or continue"""
	def __init__(self, how, value=None):
		self.how, self.value = how, value

class Thing:
	"""Something of the game that is only a symbol here"""
	def __init__(self, what, **more):
		self.what = what
		self.__dict__.update(more)

	def __repr__(self):
		return f"<{self.what}>"

class Amount:
	"""times * attack, times * range, or a plain number that is shared by all that are hit"""
	def __init__(self, unit, times, shared=False, more=0):
		self.unit, self.times, self.shared, self.more = unit, times, shared, more

class Place:
	def __init__(self, of, axis, more=0):
		self.of, self.axis, self.more = of, axis, more

class Test:
	"""Only known in the fight. text: what is asked"""
	def __init__(self, ask, positive=True):
		self.ask, self.positive = ask, positive

class Both:
	def __init__(self, sign, left, right):
		self.sign, self.left, self.right = sign, left, right

class Call:
	"""A function. bound: names around a closure"""
	def __init__(self, function, owner=None, name="", bound=None):
		self.function, self.owner, self.name, self.bound = function, owner, name, bound

SELF, AIM, NOTHING = Thing("self"), Thing("one", of="aim", unit=False), Thing("nothing")	# nothing: only to look at

PICTURE, CLIP = Thing("picture"), Thing("clip")	# the animations of the unit, and the one that plays
classes = {}

def load(folder):
	for path in glob.glob(os.path.join(folder, "**", "*.as"), recursive=True):
		name = os.path.basename(path)[:-3]
		classes.setdefault(name, path)

def known(name):
	found = classes.get(name)
	if isinstance(found, str):
		try:
			with open(found, encoding="utf-8-sig") as file:
				found = Class(file.read())
		except SyntaxError:
			found = None
		classes[name] = found
	return found

def number(value, what="a number"):
	if isinstance(value, bool) or not isinstance(value, (int, float)):
		raise Unknown(f"{what}: {describe(value)}")
	return value

def describe(value):
	if isinstance(value, Amount):
		return f"{value.times} * {value.unit}"
	return repr(value) if isinstance(value, (Thing, int, float, str, bool, list, type(None))) else type(value).__name__

def tidy(value):
	if isinstance(value, Thing) and value.what == "random":
		return [tidy(value.low), tidy(value.high)]
	number(value)
	value = round(value, 4)
	return int(value) if value == int(value) else value

def amount(value):
	"""Amount in recipes.ts"""
	if isinstance(value, Amount):
		if value.unit == "part":
			raise Unknown("a part of nothing")
		return {value.unit: tidy(value.times), **({"plus": tidy(value.more)} if value.more else {}), **({"shared": True} if value.shared else {})}
	return tidy(number(value, "an amount"))

def leaves(body):
	"""Is there a return, break or continue that ends this block?"""
	return any(one[0] in ("return", "break", "continue") or one[0] == "if" and (leaves(one[2]) or leaves(one[3])) or one[0] == "block" and leaves(one[1]) for one in body)

class Unit:
	"""Runs the methods of one class."""
	def __init__(self, name, kind, constants):
		self.kind, self.constants, self.chain = kind, constants, []
		while name not in LIBRARY:
			one = known(name)
			if one is None or not one.name:
				raise Unknown("class " + str(name))
			self.chain.append(one)
			name = one.parent
		self.state, self.steps, self.act, self.written, self.stack = {}, None, None, set(), []
		self.frame, self.depth, self.setup, self.finish, self.one, self.directional = None, 0, True, False, None, []
		self.loops = 0
		self.starting, self.always, self.shot = set(), [], None
		self.free, self.listeners, self.length, self.fps = False, [], None, 30
		self.budget = 20000

	def method(self, name, after=None):
		chain = self.chain if after is None else self.chain[self.chain.index(after) + 1:]
		for one in chain:
			if name in one.methods:
				return Call(one.methods[name], one, name)

	def field(self, name):
		if name in self.state:
			if not self.setup and not self.free and name in self.written:
				raise Unknown("state " + name)
			return self.state[name]
		for one in self.chain:
			if name in one.fields:
				value = one.fields[name]
				self.state[name] = None if value is None else self.value(value, {})
				return self.state[name]
			if name in one.getters:
				return self.run(Call(one.getters[name], one, name), [])
		raise KeyError(name)

	# ---- running ----

	def emit(self, step):
		if self.steps is None:
			raise Unknown("something happens too early")
		self.steps.append(step)
		return step

	def inside(self, does):
		"""The steps that happen in a function"""
		before, self.steps = self.steps, []
		try:
			does()
			return self.steps
		finally:
			self.steps = before

	def run(self, call, values):
		if isinstance(call, Thing) and call.what == "method":
			return self.on(call.of, call.name, values)
		if not isinstance(call, Call):
			raise Unknown("calls " + describe(call))
		if call.function is None:
			return self.library(call.name, values)
		if self.depth > 25:
			raise Unknown("calls itself")
		names, missing, body = call.function
		env = {} if call.bound is None else dict(call.bound)
		for i, name in enumerate(names):
			env[name] = values[i] if i < len(values) else None if missing[i] is None else self.value(missing[i], {})
		env["arguments"] = values
		self.stack.append(call.owner)
		self.depth += 1
		loops, self.loops = self.loops, 0
		try:
			self.block(body, env)
		except Leave as leave:
			if leave.how == "return":
				return leave.value
			raise
		finally:
			self.stack.pop()
			self.depth -= 1
			self.loops = loops

	def block(self, body, env):
		for i, one in enumerate(body):
			self.budget -= 1
			if self.budget < 0:
				raise Unknown("too long")
			kind = one[0]
			if kind == "do":
				self.value(one[1], env)
			elif kind == "var":
				for name, value in one[1]:
					if value is not None or name not in env:
						env[name] = None if value is None else self.value(value, env)
			elif kind == "block":
				self.block(one[1], env)
			elif kind == "if":
				test = self.truth(self.value(one[1], env))
				if isinstance(test, bool):
					chosen = one[2] if test else one[3]
					if leaves(chosen):
						return self.block(chosen + body[i + 1:], env)
					self.block(chosen, env)
				else:
					return self.fork(test, one[2], one[3], body[i + 1:], env)
			elif kind in ("return", "break", "continue"):
				raise Leave(kind, None if one[1] is None else self.value(one[1], env))
			elif kind == "while":
				self.loop(one, env)
			elif kind == "each":
				self.each(one, env)
			elif kind == "switch":
				self.switch(one, env)
			else:
				raise Unknown(kind)

	def fork(self, test, then, other, rest, env):
		"""What follows is part of both ways, only if they end differently."""
		if isinstance(test, Both):
			if test.sign == "&&":
				return self.fork(test.left, [("if", ("ready", test.right), then, other)], other, rest, env)
			return self.fork(test.left, then, [("if", ("ready", test.right), then, other)], rest, env)
		if not test.positive:
			return self.fork(Test(test.ask), other, then, rest, env)
		if rest and (leaves(then) or leaves(other)):
			return self.fork(test, then + rest, other + rest, [], env)
		ways = []
		for body in (then, other):
			mine, state, how = dict(env), dict(self.state), None
			def way():
				nonlocal how
				try:
					self.block(body, mine)
				except Leave as leave:
					how = leave
			steps = self.inside(way)
			ways.append((steps, mine, how, self.state))
			self.state = state
		(yes, env1, how1, state1), (no, env2, how2, state2) = ways
		same = how1 is None and how2 is None and all(env1.get(key) is env2.get(key) or type(env1.get(key)) in (int, float, str) and env1.get(key) == env2.get(key) for key in {*env1, *env2})
		if same:
			env.update(env1)
			self.state.update(state1)
			self.choose(test, yes, no)
			return self.block(rest, env)
		if how1 is not None and how2 is not None:
			if how1.how == how2.how == "return" and not yes and not no and how1.value is not how2.value:
				raise Leave("return", self.either(test, how1.value, how2.value))
			if how1.how != how2.how or how1.value is not how2.value and not isinstance(how1.value, (bool, type(None))):
				raise Unknown("leaves in two ways")
			self.choose(test, yes, no)
			if how1.how == "return" and isinstance(how1.value, bool) and isinstance(how2.value, bool) and how1.value != how2.value:
				raise Leave("return", test if how1.value else Test(test.ask, False))
			raise how1
		ends = []
		for steps, mine, how, _ in ways:
			def more():
				nonlocal how
				try:
					self.block(rest, mine)
				except Leave as leave:
					how = leave
			if how is None:
				steps += self.inside(more)
			ends.append(how)
		self.choose(test, yes, no)
		left = [how for how in ends if how is not None]
		if len(left) == 2 and left[0].how == left[1].how == "return" and not yes and not no and left[0].value is not left[1].value:
			raise Leave("return", self.either(test, left[0].value, left[1].value))
		if left:
			if left[0].how == "return" and len(left) == 2 and isinstance(left[0].value, bool) and isinstance(left[1].value, bool) and left[0].value != left[1].value:
				raise Leave("return", test if left[0].value else Test(test.ask, False))
			if len(left) == 2 and left[0].how != left[1].how or any(how.value is not None for how in left) and (len(left) < 2 or left[0].value is not left[1].value):
				raise Unknown("a value that depends on the fight")
			if len(left) == 1 and left[0].how == "continue":
				return
			if len(left) == 1 and self.loops:
				raise Unknown("leaves a loop only sometimes")
			raise left[0]
		env.update({key: value for key, value in env1.items() if env2.get(key) is value})

	def either(self, test, yes, no):
		"""test ? yes : no"""
		if not all(isinstance(one, (bool, Test, Both, type(None))) for one in (yes, no)):
			raise Unknown("a value that depends on the fight")
		return self.join("||", self.join("&&", test, lambda: yes), lambda: self.join("&&", self.refuse(test), lambda: no)) if no else self.join("&&", test, lambda: yes)

	def choose(self, test, yes, no):
		if yes or no:
			self.emit({"if": test.ask, "then": yes, **({"else": no} if no else {})})

	def loop(self, one, env):
		_, test, body, step = one
		if test[0] == "two" and test[1] in ("<", "!=", "<=") or test[0] == "two" and test[1] == ">":
			sizes = [self.value(side, env) for side in test[2:4]]
			if any(isinstance(size, Thing) and size.what == "count" for size in sizes):
				group = next(size.of for size in sizes if isinstance(size, Thing) and size.what == "count")
				name = next(side[1] if side[0] == "name" else None for side in test[2:4] if side[0] in ("name", "get"))
				mine = dict(env)
				if name in mine:
					mine[name] = Thing("index", of=group)
				return self.for_all(group, lambda one: self.once(body, mine))
			free = next((size for size in sizes if isinstance(size, Thing) and size.what == "free"), None)
			if free:
				steps = self.inside(lambda: self.once(body, dict(env)))
				if len(steps) != 1 or "call" not in steps[0]:
					raise Unknown("fills up")
				return self.emit({"call": steps[0]["call"], "upTo": tidy(free.most)}) and None
		for _ in range(600):
			go = self.truth(self.value(test, env))
			if not isinstance(go, bool):
				raise Unknown("a loop that depends on the fight")
			if not go:
				return
			self.loops += 1
			try:
				self.block(body, env)
			except Leave as leave:
				if leave.how == "break":
					return
				if leave.how == "return":
					raise
			finally:
				self.loops -= 1
			self.block(step, env)
		raise Unknown("a long loop")

	def each(self, one, env):
		_, name, values, body = one
		values = self.value(values, env)
		if isinstance(values, Thing) and values.what == "all":
			def body_for(one):
				env[name] = one
				self.once(body, env)
			return self.for_all(values, body_for)
		if values is None or values is NOTHING:
			return
		if not isinstance(values, list):
			raise Unknown("goes through " + describe(values))
		for value in values:
			env[name] = value
			self.loops += 1
			try:
				self.block(body, env)
			except Leave as leave:
				if leave.how == "break":
					return
				if leave.how == "return":
					raise
			finally:
				self.loops -= 1

	def once(self, body, env):
		try:
			self.block(body, env)
		except Leave as leave:
			if leave.how != "continue":
				raise Unknown("leaves a loop")

	def switch(self, one, env):
		value, active = self.value(one[1], env), False
		if isinstance(value, (Thing, Test)):
			raise Unknown("switch of " + describe(value))
		cases = one[2]
		if not any(test is not None and self.value(test, env) == value for test, _ in cases):
			cases = cases[next((i for i, (test, _) in enumerate(cases) if test is None), len(cases)):]
			active = True
		try:
			for test, body in cases:
				active = active or test is not None and self.value(test, env) == value
				if active:
					self.block(body, env)
		except Leave as leave:
			if leave.how != "break":
				raise

	# ---- values ----

	def truth(self, value):
		if isinstance(value, (Test, Both)):
			return value
		if isinstance(value, Thing):
			if value is NOTHING:
				raise Unknown("asks for something that is only to look at")
			return Test("aim") if value is AIM else True
		if isinstance(value, (Amount, Place)):
			return True
		return bool(value) if not isinstance(value, float) else value != 0 and not math.isnan(value)

	def refuse(self, value):
		value = self.truth(value)
		if isinstance(value, bool):
			return not value
		if isinstance(value, Both):
			return Both("||" if value.sign == "&&" else "&&", self.refuse(value.left), self.refuse(value.right))
		return Test(value.ask, not value.positive)

	def join(self, sign, left, right):
		if isinstance(left, bool):
			return right() if left == (sign == "&&") else left
		other = self.truth(right())
		if isinstance(other, bool):
			return left if other == (sign == "&&") else other
		if isinstance(left, Test) and isinstance(other, Test) and left.ask == other.ask and left.positive == other.positive:
			return left
		return Both(sign, left, other)

	def value(self, tree, env):
		kind = tree[0]
		if kind == "value":
			return tree[1]
		if kind == "ready":
			return tree[1]
		if kind == "name":
			return self.name(tree[1], env)
		if kind == "get":
			return self.get(self.value(tree[1], env), tree[2]) if tree[1] != ("name", "this") else self.own(tree[2])
		if kind == "at":
			return self.at(self.value(tree[1], env), self.value(tree[2], env))
		if kind == "list":
			return [self.value(one, env) for one in tree[1]]
		if kind == "object":
			return {key: self.value(one, env) for key, one in tree[1].items()}
		if kind == "function":
			return Call(tree[1:], self.stack[-1] if self.stack else None, "", env)
		if kind == "choose":
			test = self.truth(self.value(tree[1], env))
			if isinstance(test, bool):
				return self.value(tree[2] if test else tree[3], env)
			yes, no = self.value(tree[2], env), self.value(tree[3], env)
			if yes is no or isinstance(yes, (int, float)) and yes == no:
				return yes
			raise Unknown("a value that depends on the fight")
		if kind == "one":
			value = self.value(tree[2], env)
			if tree[1] == "!":
				return self.refuse(value)
			if value is NOTHING:
				return NOTHING
			if tree[1] == "-":
				return Amount(value.unit, -value.times, value.shared) if isinstance(value, Amount) else -number(value)
			return value
		if kind == "two":
			return self.two(tree[1], tree[2], tree[3], env)
		if kind == "set" or kind == "after":
			old = self.value(tree[1], env) if kind == "after" else None
			value = self.value(tree[2], env)
			self.set(tree[1], value, env)
			return old if kind == "after" else value
		if kind == "new":
			return self.new(tree[1], [self.value(one, env) for one in tree[2]])
		if kind == "call":
			return self.call(tree[1], tree[2], env)
		raise Unknown(kind)

	def two(self, sign, left, right, env):
		if sign in ("&&", "||"):
			return self.join(sign, self.truth(self.value(left, env)), lambda: self.value(right, env))
		a = self.value(left, env)
		if sign == "as":
			return a
		if sign == "is":
			return self.is_a(a, right[-1] if right[0] in ("name", "get") else None)
		b = self.value(right, env)
		if sign in ("==", "!=", "===", "!=="):
			same = self.same(a, b)
			if isinstance(same, Thing) and sign.startswith("!"):
				return Thing("team", foes=not same.foes)
			return same if sign.startswith("=") else self.refuse(same)
		if isinstance(a, Thing) and a.what == "close" and sign in ("<", "<="):
			return True	# what is thrown at somebody hits
		if a is NOTHING or b is NOTHING:
			return NOTHING
		if sign in ("<", ">", "<=", ">="):
			return self.compare(sign, a, b)
		if sign == "+" and (isinstance(a, str) or isinstance(b, str)):
			return str(a) + str(b)
		if isinstance(a, Thing) and a.what == "index" and sign in "+-":
			return a
		chance = next((one for one in (a, b) if isinstance(one, Thing) and one.what == "random"), None)
		if chance and isinstance(b if chance is a else a, (int, float)):
			ends = [self.two(sign, *(("ready", end if one is chance else one) for one in (a, b)), env) for end in (chance.low, chance.high)]
			return Thing("random", low=min(ends), high=max(ends))
		if chance and isinstance(a, Place) and sign in "+-" and isinstance(a.more, (int, float)):
			more = self.two(sign, ("ready", a.more), ("ready", chance), env)
			return Place(a.of, a.axis, more)
		if isinstance(a, Place) and isinstance(a.more, Thing) and isinstance(b, (int, float)) and sign in "+-":
			return Place(a.of, a.axis, self.two(sign, ("ready", a.more), ("ready", b), env))
		if isinstance(a, Amount) and a.unit == "range" and isinstance(b, (int, float)) and sign in "+-" and not isinstance(a.more, Thing):
			return Amount(a.unit, a.times, a.shared, a.more + (b if sign == "+" else -b))
		if isinstance(a, Place) and sign in "+-" and isinstance(b, (int, float)):
			return Place(a.of, a.axis, a.more + (b if sign == "+" else -b))
		if isinstance(b, Place) and sign == "+" and isinstance(a, (int, float)):
			return Place(b.of, b.axis, b.more + a)
		if sign == "*" and isinstance(a, Place) and b == 100 or sign == "+" and isinstance(a, Thing) and a.what == "index of a tile" and isinstance(b, Place):
			return Thing("index of a tile")
		if isinstance(a, Thing) and a.what == "minions" and sign in "+-" and isinstance(b, (int, float)):
			return Thing("minions", more=a.more + (b if sign == "+" else -b))
		if isinstance(b, Thing) and b.what == "minions" and sign == "-" and isinstance(a, (int, float)):
			return Thing("free", most=a - b.more)
		if isinstance(a, Amount) and isinstance(b, (int, float)) and sign in "*/":
			return Amount(a.unit, a.times * b if sign == "*" else a.times / b, a.shared)
		if isinstance(b, Amount) and isinstance(a, (int, float)) and sign == "*":
			return Amount(b.unit, a * b.times, b.shared)
		if sign == "/" and isinstance(b, Thing) and b.what == "count" and isinstance(a, Amount) and not a.shared:
			return Amount(a.unit, a.times, True)
		if sign == "/" and isinstance(b, Thing) and b.what == "count" and a == 1:
			return Amount("part", 1, True)
		if sign == "*" and isinstance(b, Amount) and b.unit == "part" and isinstance(a, Amount):
			return Amount(a.unit, a.times * b.times, True)
		if isinstance(a, Amount) and isinstance(b, Amount) and a.unit == b.unit and a.shared == b.shared and sign in "+-":
			return Amount(a.unit, a.times + (b.times if sign == "+" else -b.times), a.shared)
		number(a, "calculates with")
		number(b, "calculates with")
		return {"+": lambda: a + b, "-": lambda: a - b, "*": lambda: a * b, "/": lambda: a / b if b else math.inf, "%": lambda: math.fmod(a, b)}.get(sign, lambda: self.stop(sign))()

	def stop(self, why):
		raise Unknown(why)

	def is_a(self, value, name):
		if value is None:
			return False
		if isinstance(value, Thing) and value.what == "one" and name == "IsoUnit":
			return True if value.unit else Test("unit")
		if isinstance(value, Thing) and value.what == "one" and name in ("IsoFightingElement", "IsoElement"):
			return True
		if isinstance(value, Thing) and value.what == "one" and name in ("IsoBuilding",):
			return False if value.unit else Test("unit", False)
		if isinstance(value, Thing) and value.what == "one" and name in ("IsoSpecialUnit", "IsoLimitUnit"):
			raise Unknown("asks for special units")
		if value is SELF or value is NOTHING or isinstance(value, (Call, dict)) or isinstance(value, Thing):
			return True
		raise Unknown(f"is {name}")

	def same(self, a, b):
		if a is b:
			return True
		for one, other in ((a, b), (b, a)):
			if other is None:
				if one is AIM:
					return Test("aim", False)
				if isinstance(one, (Thing, Call, Place, Amount, list, dict, str, int, float)):
					return False
			if isinstance(one, Thing) and one.what == "player":
				if isinstance(other, Thing) and other.what == "its side":
					return True
				if not (isinstance(other, Thing) and other.what == "side"):
					raise Unknown("a player")
				return Thing("team", foes=other.foe if one.of is SELF else self.stop("the player of somebody"))
			if isinstance(one, Thing) and one.what == "count" and other == 0:
				return False
			if isinstance(one, Thing) and one.what == "subcat" and isinstance(other, int):
				names = known("Constants").fields
				if other == names["SUBCATFUNC_UNIT_BOSS"][1]:
					return Test("boss")
				if other == names["SUBCATFUNC_UNIT_PEASANT"][1]:
					return False	# they do not fight
				raise Unknown("asks for a kind of unit")
			if one in (NOTHING, PICTURE, CLIP) and other is None:
				return False
		if isinstance(a, Place) and isinstance(b, Place):
			raise Unknown("compares places")
		if isinstance(a, Thing) and isinstance(b, Thing) and a.what == b.what == "one":
			return Test("same") if a is not b else True
		if NOTHING in (a, b) if isinstance(a, Thing) or isinstance(b, Thing) else False:
			raise Unknown("asks for something that is only to look at")
		if type(a) in (Thing, Test) or type(b) in (Thing, Test):
			if isinstance(a, Test) and isinstance(b, bool):
				return a if b else self.refuse(a)
			raise Unknown(f"compares {describe(a)} and {describe(b)}")
		if isinstance(a, (Place, Amount, Call)) or isinstance(b, (Place, Amount, Call)):
			raise Unknown(f"compares {describe(a)} and {describe(b)}")
		return a == b

	def compare(self, sign, a, b):
		if isinstance(a, Thing) and a.what in ("aim life", "aim size") and sign in ("<", "<=", ">", ">="):
			return Test({"aim": {a.what[4:]: amount(b)}}, sign in ("<", "<="))
		if isinstance(a, Thing) and a.what == "random" and isinstance(b, (int, float)) and sign in ("<", "<=", ">", ">="):
			return Test({"chance": tidy((b - a.low) / (a.high - a.low))}, sign in ("<", "<="))
		if isinstance(a, Thing) and a.what in ("count", "index", "minions", "far", "life", "its attack", "within", "size", "population"):
			if a.what == "count":
				return True if b == 0 and sign == ">" else self.stop("compares how many there are")
			if a.what == "minions":
				most = number(b) - a.more
				if sign in ("<", "<="):
					return Test({"minions": tidy(most if sign == "<" else most + 1)})
				return Test({"minions": tidy(most if sign == ">=" else most + 1)}, False)
			if a.what == "its attack" and b == 0 and sign == ">":
				return True
			if a.what == "far":
				return Test({"near": amount(b)}, sign in ("<", "<="))
			if a.what in ("within", "size", "population") and sign in ("<", "<=", ">", ">="):
				return Test({a.what: amount(b)}, sign in ("<", "<="))
			if a.what == "life" and sign in ("<", "<=", ">", ">="):
				return Test({"life": amount(b)}, sign in ("<", "<="))
			raise Unknown("compares " + a.what)
		if isinstance(b, Thing) and b.what in ("count", "minions", "far", "life", "random", "within", "size", "population"):
			return self.compare({"<": ">", ">": "<", "<=": ">=", ">=": "<="}[sign], b, a)
		if isinstance(a, Place) or isinstance(b, Place):
			return Thing("team", foes=None) and True if sign in (">", ">=", "<", "<=") and (number(b if isinstance(a, Place) else a) in (0, 99, 100, -1)) else self.stop("compares places")
		number(a, "compares")
		number(b, "compares")
		return {"<": a < b, ">": a > b, "<=": a <= b, ">=": a >= b}[sign]

	def name(self, name, env):
		if name in env:
			return env[name]
		if name == "this":
			return SELF
		if name in ("PlayerID", "TargetElement", "Incapacitated"):
			return self.own(name)
		if name in ("undefined",):
			return None
		if name == "Infinity":
			return math.inf
		if name in ("Base", "Constants", "Math", "Config") or name[0].isupper() and name not in {key for one in self.chain for key in one.fields}:
			return Thing("class", name=name)
		return self.own(name)

	def own(self, name):
		"""this.name"""
		try:
			return self.field(name)
		except KeyError:
			pass
		method = self.method(name)
		if method:
			return method
		if name in ("uiAttack", "_uiAttack"):
			return Amount("attack", 1)
		if name in ("iAttackRange", "__iAttackRange"):
			return Amount("range", 1)
		if name == "TargetElement":
			return AIM
		if name == "delegate":
			return Thing("delegate")
		if name == "buildingReference":
			return Thing("reference", of=SELF)
		if name == "PlayerID":
			return Thing("player", of=SELF)
		if name == "minionsAlive":
			return Thing("minions", more=0)
		if name == "bDead":
			return False
		if name == "currentDirection":
			return 5	# only eggs ask for it, spawnMinionFromEgg knows where they go
		if name in ("maxMinionsToSpawn",):
			return 3
		if name in ("minionsList", "_minionsList"):
			return NOTHING
		if name in ("canBePushedInAir", "visible"):
			return True
		if name in ("Incapacitated", "_doingStuff", "isInvulnerable"):
			return False
		if name in ("ghostBuilding", "bmd"):
			return PICTURE
		if name in ("animClip", "currentAnimationMovieClip"):
			return CLIP
		if name == "iAnimation":
			return self.act["animation"] if self.act else 0
		if name == "animationLocked":
			return self.act is not None
		if name in ("parent", "x", "y", "height", "width", "filters", "mcShadow", "alpha", "limitColorDefinition", "stage",
				"stormParticleColorMatrix", "spriteBelow", "_limitColorDefinition"):
			return NOTHING
		if name.lstrip("_").startswith("sig") and name != "sigOnDirectionalHit":
			return Thing("signal", name=name)
		if name in ("sigOnDirectionalHit",):
			return Thing("directional")
		if name in ("limitDelegate",):
			return Thing("delegate")
		return Call(None, None, name)	# of the library

	def get(self, value, name):
		if value is SELF:
			return self.own(name)
		if value is NOTHING:
			return NOTHING
		if value is PICTURE or value is CLIP:
			if name == "currentFrame":
				if value is PICTURE:
					return self.act["animation"] + 1 if self.act else 1
				return self.frame if self.frame is not None else self.stop("asks for a frame")
			if name == "totalFrames" and value is CLIP:
				return self.length(self.act["animation"])
			return Thing("method", of=value, name=name) if name in ("getChildAt",) else NOTHING
		if isinstance(value, dict):
			return value.get(name)
		if isinstance(value, list):
			return len(value) if name == "length" else Thing("method", of=value, name=name)
		if value is None:
			return NOTHING if name in ("stop", "reset", "removeEventListener") else self.stop("nothing." + name)
		if not isinstance(value, Thing):
			raise Unknown(f"{describe(value)}.{name}")
		if value.what == "class":
			return self.static(value.name, name)
		if value.what == "reference":
			if name in ("tx", "ty"):
				return Place("self" if value.of is SELF else value.of, name)
			if name == "building":
				return Thing("data", of=value.of)
		if value.what == "data" and value.of is SELF:
			if name == "attack":
				return Amount("attack", 1)
			if name == "attack_range":
				return Amount("range", 1)
			if name == "id":
				return self.kind
			if name == "life":
				return Amount("life", 1)
		if value.what == "data":
			if name == "life":
				return self.asked(value.of, "size")
			if name == "subcat_functional":
				return Thing("subcat")
			if name == "population":
				return Thing("population")
		if value.what == "one":
			if name == "eContainer":
				return None
			if name in ("uiAttack", "maxLife") and name == "uiAttack":
				return Thing("its attack")
			if name == "bDead":
				return False
			if name == "buildingReference":
				return Thing("reference", of=value)
			if name in ("iHealth", "maxLife"):
				return self.asked(value, "life" if name == "iHealth" else "size")
			if name == "canBePushedInAir":
				return True if value.unit else Test("unit")
			if name in ("canBeFrozen", "canBeElectrocuted", "canBeIncinerated", "canBePoisoned", "encontrado", "visible"):
				return True
			if name in ("isFreezing", "isElectrocuting", "isIncinerating", "isPoisoned", "Incapacitated", "isEnlarged", "isInvulnerable"):
				return False
			if name in ("sigFinishedPushInAir", "sigFinishedAbsorb", "sigFinishedIncinerate", "sigFinishedFreeze"):
				return Thing("finished", of=value, name=name)
			if name == "PlayerID":
				return Thing("player", of=value)
			if name in ("bmd", "x", "y", "filters", "ghostBuilding", "alpha", "height", "width"):
				return NOTHING
			return Thing("method", of=value, name=name)
		if value.what == "all":
			if name == "length":
				return Thing("count", of=value)
			return Thing("method", of=value, name=name)
		if value.what == "place" and name in ("tx", "ty", "x", "y"):
			return value.x if name.endswith("x") else value.y
		if value.what == "place" and name == "tYx":
			return Thing("index of a tile")
		if value.what == "place" and name == "encontrado":
			return True
		if value.what in ("minion", "projectile") and name in ("bmd", "x", "y", "alpha", "buildingReference", "filters", "scaleX", "scaleY", "startPoint", "targetPoint", "def", "graphics"):
			return NOTHING
		if value.what == "made" and name in value.fields:
			return value.fields[name]
		return Thing("method", of=value, name=name)

	def asked(self, one, what):
		"""Something about somebody. Questions are always about the one that is hit just now, or the target."""
		if one is AIM:
			return Thing("aim " + what)
		if one is not self.one:
			raise Unknown("asks for somebody else")
		return Thing(what)

	def static(self, owner, name):
		if owner == "Constants" and name in ("PLAYER_ENEMY", "PLAYER_SELF"):
			return Thing("side", foe=name == "PLAYER_ENEMY")
		if owner == "Base":
			return Thing("base", name=name)
		if owner == "Language":
			return Thing("method", of=Thing("class", name=owner), name=name) if name == "getLiteral" else name
		if owner == "Math":
			return math.pi if name == "PI" else Thing("method", of=Thing("math"), name=name)
		if owner in ("ProjectilesNames",):
			value = known(owner).fields.get(name)
			return value[1] if value else self.stop(f"{owner}.{name}")
		one = known(owner)
		if one is not None and name in one.fields:
			value = one.fields[name]
			return None if value is None else self.value(value, {})
		return Thing("method", of=Thing("class", name=owner), name=name)

	def for_all(self, group, does):
		"""does(member): what happens to each of them"""
		before, one = (self.one, group.now), Thing("one", of=group, unit=group.step.get("units", False))
		self.one = group.now = one
		try:
			steps = self.inside(lambda: does(one))
		finally:
			self.one, group.now = before
		if steps:
			self.emit({**group.step, "does": steps})

	def effect(self, one, what):
		if one is self.one:
			return self.emit(what)
		if one is AIM:
			step = {"near": "aim"}
		elif isinstance(one.of, Thing) and one.of.step.get("most") == 1:
			step = one.of.step
		else:
			raise Unknown("somebody of another loop")
		last = self.steps[-1] if self.steps else {}
		if {key: value for key, value in last.items() if key != "does"} == step:
			last["does"].append(what)
		else:
			self.emit({**step, "does": [what]})
		return what

	def at(self, value, index):
		if value is NOTHING:
			return NOTHING
		if isinstance(value, Thing) and value.what == "all":
			if isinstance(index, Thing) and index.what == "index" and value.now:
				return value.now
			if index == 0:
				return Thing("one", of=Thing("all", step={**value.step, "most": 1}, now=None), unit=value.step.get("units", False))
			raise Unknown("one of many")
		if isinstance(value, Thing) and value.what in ("far", "within") and index == 0:
			return value
		if isinstance(value, dict):
			return value.get(index)
		if isinstance(value, list):
			return value[int(number(index))] if 0 <= number(index) < len(value) else None
		if value is None:
			raise Unknown("nothing[]")
		return self.get(value, index) if isinstance(index, str) else self.stop(f"{describe(value)}[]")

	def set(self, where, value, env):
		kind = where[0]
		if kind == "name" and where[1] in env:
			env[where[1]] = value
			return
		if kind == "name" or kind == "get" and where[1] == ("name", "this"):
			name = where[1] if kind == "name" else where[2]
			if name == "iAnimation":
				if isinstance(value, int) and value >= 6 and not self.setup:
					self.library("setForcedAnimation", [value, True])
				else:
					self.finish = True
				return
			if name == "animationLocked":
				if value is False:
					self.finish = True
				return
			if name in ("minionsAlive", "TargetElement", "iAttackRange", "Incapacitated", "bAttacking", "filters", "stormParticleColorMatrix", "canDie", "isInvencible", "alpha", "currentDirection", "minionsList", "tTimer"):
				return self.special(name, value)
			if not self.setup and self.steps is not None:
				self.written.add(name)
				if any(name in one.fields for one in self.chain) and not isinstance(value, Thing) and value is not None:
					before = self.state.get(name)
					if not self.free and isinstance(before, (int, float)) and before != value:
						raise Unknown("state " + name)
			if self.frame is None and self.steps is not None:
				self.starting.add(name)
			self.state[name] = value
			if isinstance(value, (Thing, list)) or value is None:
				self.written.discard(name)
			return
		target = self.value(where[1], env)
		if target is SELF and kind == "get":
			return self.set(("get", ("name", "this"), where[2]), value, env)
		if target in (PICTURE, CLIP) if isinstance(target, Thing) else False:
			return
		if target is NOTHING or isinstance(target, Thing) and target.what in ("minion", "projectile"):
			return
		if kind == "at" and isinstance(target, list):
			index = int(number(self.value(where[2], env)))
			target.extend([None] * (index + 1 - len(target)))
			target[index] = value
			return
		if isinstance(target, dict):
			target[where[2] if kind == "get" else self.value(where[2], env)] = value
			return
		if isinstance(target, Thing) and target.what == "one" and kind == "get" and where[2] in ("filters", "alpha", "visible"):
			return
		if isinstance(target, Thing) and target.what == "made" and kind == "get":
			target.fields[where[2]] = value
			return
		raise Unknown(f"{describe(target)}.{where[2] if kind == 'get' else '[]'} =")

	def special(self, name, value):
		if name == "Incapacitated" and self.steps is not None and self.act is not None and self.frame is None:
			self.act.setdefault("moves", False)
		if name == "tTimer":
			self.state[name] = value

# ---- the library: what the methods of IsoUnit, IsoEngine and so on do ----

VISUAL = {"MagicFilter", "ColorMatrixFilter", "GlowFilter", "ColorTransform", "BlurFilter", "DropShadowFilter", "Signal", "TimelineMax", "LimitColorDefinition", "ParticleSystem", "MovieClip", "Sprite", "Matrix"}
QUIET = {"cancelMovement", "updateAnimation", "acquireNewTarget", "updateUnitDirectionTile", "updateVida", "playShotAnimation", "say", "trace", "preloadProjectiles", "startBGMusic", "playSfx", "preloadSpell",
	"addChild", "removeChild", "addChildAt", "removeAll", "onInit", "activate", "getCurrentStateMovieClip", "updateFilters", "swapTargetElement", "removeTweens", "initTeleport", "enableTeleport", "initCombo", "gotoAndPlay", "gotoAndStop",
	"play", "clearTimeout", "clearInterval", "refreshLimitButton", "preloadAsset", "loadAsset", "setChildIndex", "updateUnitDirection", "startGlowAnimation", "stopGlowAnimation"}
END = {"removeCheckFrame", "unsetForcedAnimation", "clearAllSpecialAttacks", "stopSpecialAnimAndGoTo", "removeCheckToDoAction", "checkForFinalFrameToStopForcedAnimation", "stopSpecialAnim"}
TICKS = 30

def _pad(values, *missing):
	return [*values, *missing[len(values):]] if len(values) < len(missing) else list(values)

class Made(Thing):
	def __init__(self, name, **fields):
		super().__init__("made", name=name, fields=fields)

def particle_frames():
	"""{type of a MagicParticle: ticks until it hits}"""
	with open(classes["MagicParticle"] if isinstance(classes["MagicParticle"], str) else classes["MagicParticle path"], encoding="utf-8-sig") as file:
		text = file.read()
	fields, found, names = known("MagicParticle").fields, {}, []
	for case, frames in re.findall(r"case (MAGIC_TYPE_\w+):|this\.frameAttack = (-?\d+);", text[text.index("switch(this.tipoMagia)"):text.index("defaultOnAttack(param1:")]):
		if case:
			names.append(case)
		else:
			found.update({fields[name][1]: int(frames) for name in names})
			names = []
	return found

class Runner(Unit):
	def __init__(self, *more):
		super().__init__(*more[:2], None)
		self.shows, self.delegate, self.delegate_name, self.atlas = set(), None, more[2], more[3]
		self.length, self.fps = (lambda animation: length_of(self.atlas, animation)), atlas_of(self.atlas)["fps"]

	def call(self, function, trees, env):
		if function[0] == "name" and function[1] not in env and (function[1][0].isupper() or function[1] in ("int", "uint")) and len(trees) == 1:
			value = self.value(trees[0], env)
			return int(value) if function[1] in ("int", "uint") and isinstance(value, float) and math.isfinite(value) else value
		values = [self.value(one, env) for one in trees]
		if function[0] == "get" and function[1] == ("name", "super"):
			method = self.method(function[2], self.stack[-1])
			return self.run(method, values) if method else self.library(function[2], values)
		if function == ("name", "super"):
			return self.construct_parent(values)
		target = self.value(function, env)
		if isinstance(target, Call):
			return self.run(target, values) if target.function else self.library(target.name, values)
		if target is NOTHING:
			return NOTHING
		if isinstance(target, Thing) and target.what == "method":
			return self.on(target.of, target.name, values)
		raise Unknown("calls " + describe(target))

	def construct_parent(self, values):
		after = self.chain.index(self.stack[-1]) + 1
		if after < len(self.chain) and self.chain[after].name in self.chain[after].methods:
			one = self.chain[after]
			self.run(Call(one.methods[one.name], one, one.name), values)

	def by_delegate(self, name, v):
		if self.delegate is None:
			self.delegate = prepare(self.delegate_name, self.kind, self.atlas)
		one = self.delegate
		method = one.method(name)
		if not method:
			raise Unknown("delegate." + name)
		one.steps, one.act, one.setup, one.written, one.starting, one.directional = self.steps, self.act, False, set(), set(), []
		state = dict(one.state)
		try:
			return one.run(method, v)
		finally:
			self.act, self.finish = one.act, self.finish or one.finish
			self.shows |= one.shows
			one.steps, one.state = None, state

	# animations

	def animate(self, animation, moves, seconds=None):
		self.act = {"animation": number(animation, "an animation"), **({"moves": True} if moves else {}), "at": []}
		if seconds is not None:
			self.act["seconds"] = tidy(number(seconds))
		self.emit({"act": self.act})

	def frames(self, frames, function, again):
		act = self.act
		if act is None:
			raise Unknown("frames without an animation")
		if not isinstance(frames, list):
			raise Unknown("frames")
		functions = function if isinstance(function, list) else [function] * len(frames)
		found, before, free = [], dict(self.state), self.free
		self.free = not again
		for frame, one in zip(frames, functions):
			self.frame = int(number(frame))
			found.append(self.inside(lambda: self.run(one, [])))
			self.frame = None
		self.act, self.free = act, free
		changed = [name for name in self.state if name in before and self.state[name] is not before[name] and self.state[name] != before[name] and isinstance(before[name], (int, float))]
		if changed and not self.starting.issuperset(changed):
			raise Unknown("state " + changed[0])
		self.state = before
		if act["at"]:
			raise Unknown("two things during an animation")
		act["at"] = [int(frame) for frame in frames]
		if all(one == found[0] for one in found):
			act["does"] = found[0] if found else []
		else:
			act["each"] = found
		if again:
			act["again"] = True

	def ends(self, function):
		if isinstance(function, Call) and self.act is not None:
			act, steps = self.act, self.inside(lambda: self.run(function, []))
			self.act = act
			if steps:
				act["end"] = steps

	def after(self, seconds, function, values=()):
		"""Later. If it stops the animation, that is how long it takes."""
		if isinstance(function, Call) and function.function is None and function.name in END:
			self.act["seconds"] = tidy(seconds)
			return
		before, self.finish = self.finish, False
		act = self.act
		steps = self.inside(lambda: self.run(function, list(values)))
		self.act = act
		if self.finish and act is not None:
			act["seconds"] = tidy(seconds)
		self.finish = before
		if steps:
			self.emit({"later": tidy(seconds), "does": steps})

	def play(self):
		"""Runs what a class asks in every frame, second by second, until the animation is over."""
		act, tick, found = self.act, 0, []
		length, before = self.length(act["animation"]), dict(self.state)
		own_tick = self.method("tTick")
		self.free = True
		while self.act is act:
			tick += 1
			if tick > 30 * 40:
				raise Unknown("an animation without an end")
			self.frame, self.finish = math.floor((tick - 1) / 30 * self.fps) % length + 1, False
			def happens():
				for one in list(self.listeners):
					self.run(one, [None])
				if own_tick and tick % 30 == 0:
					self.run(own_tick, [None])
			steps = self.inside(happens)
			if steps:
				found.append((tick, steps))
			if self.finish or not self.listeners and not own_tick and tick >= length * 30 / self.fps:
				break
		self.free, self.frame, self.listeners, self.state = False, None, [], before
		if act.get("at"):
			raise Unknown("two things during an animation")
		act["seconds"] = tidy(tick / 30)
		if not found:
			return
		if self.act is not act:
			raise Unknown("one animation after the other")
		once = [math.floor(at / 30 * self.fps) + 1 for at, _ in found]
		if once[-1] <= length:
			act["at"] = once
			if all(steps == found[0][1] for _, steps in found):
				act["does"] = found[0][1]
			else:
				act["each"] = [steps for _, steps in found]
		else:
			for at, steps in found:
				self.emit({"later": tidy(at / 30), "does": steps})

	# groups

	def where(self, x, y):
		"""Tile in recipes.ts"""
		if isinstance(x, Place) and isinstance(y, Place) and x.of is y.of and x.axis[-1] == "x" and y.axis[-1] == "y":
			of = x.of
			if of is AIM:
				of = "aim"
			elif isinstance(of, Thing):
				if of is not self.one:
					raise Unknown("the place of somebody else")
				of = "one"
			return {"of": of, **({"dx": tidy(x.more)} if x.more else {}), **({"dy": tidy(y.more)} if y.more else {})}
		if x is NOTHING or y is NOTHING:
			raise Unknown("a place on the screen")
		raise Unknown("a place")

	def group(self, x, y, radius, most, foes, test, myself=True):
		step = {"near": self.where(x, y), "radius": amount(radius), "most": tidy(number(most, "how many")) if most is not None else 1000}
		if isinstance(foes, bool):
			foes = Thing("team", foes=not foes)
		if not (isinstance(foes, Thing) and foes.what == "team"):
			raise Unknown("whose units")
		if not foes.foes:
			step["friends"] = True
			if myself:
				step["myself"] = True
		if test is None or isinstance(test, Thing) and test.what == "method" and test.name in ("fCheckBattleUnit", "fCheckNearestUnits", "fCheckCanBePushedInAir"):
			step["units"] = True
		elif isinstance(test, Thing) and test.what == "method" and test.name == "fCheckNearestTarget":
			pass
		elif isinstance(test, Call) and test.function:
			group = Thing("all", step=step, now=None)
			one, before = Thing("one", of=group, unit=False), self.one
			self.one = one
			try:
				asked = self.truth(self.run(test, [one, Thing("its side")]))
			finally:
				self.one = before
			tests = []
			def split(ask):
				if isinstance(ask, Both) and ask.sign == "&&":
					split(ask.left)
					split(ask.right)
				elif isinstance(ask, Test) and ask.ask == "unit" and ask.positive:
					step["units"] = True
				elif isinstance(ask, Test) and ask.ask == "boss" and not ask.positive:
					step["bosses"] = False
				elif isinstance(ask, Test):
					tests.append({"ask": ask.ask, "is": ask.positive})
				elif ask is not True:
					raise Unknown("who")
			split(asked)
			if tests:
				step["tests"] = tests
		else:
			raise Unknown("who")
		return Thing("all", step=step, now=None)

	def around(self, x, y, radius, most, attack, test, push):
		def hurt(one):
			self.emit({"hit": amount(attack)})
			self.emit({"fly": tidy(number(push))})
		self.for_all(self.group(x, y, radius, most, Thing("team", foes=True), test), hurt)

	def me(self):
		return Place("self", "tx"), Place("self", "ty")

	# methods of the unit itself

	def library(self, name, values):
		v = values
		if name in ("setForcedAnimation", "setForcedAnimationWithTimeout"):
			if self.setup:
				raise Unknown("an animation too early")
			seconds = v.pop(1) if name.endswith("Timeout") else None
			v = _pad(v, 0, False, False)
			return self.animate(v[0], not v[1], seconds)
		if name == "setForcedAnimAndCheckFrames":
			v = _pad(v, 0, 0, [], None, False, False, None)
			self.animate(v[1], not v[4], v[0])
			self.frames(v[2], v[3], True)
			return self.ends(v[6])
		if name == "setForcedAnimAndCheckFramesTillEnd":
			v = _pad(v, 0, [], None, False, False, None)
			self.animate(v[0], not v[3])
			self.frames(v[1], v[2], False)
			return self.ends(v[5])
		if name == "checkForFrameToDoAction":
			return self.frames(v[0], v[1], len(v) > 2 and v[2] is False)
		if name == "checkForFrameToDoActionWithTimeout":
			return self.frames(v[0], v[2], len(v) > 3 and v[3] is False)
		if name == "checkForFinalFrameToStopForcedAnimation":
			self.finish = True
			return self.ends(v[1]) if len(v) > 1 else None
		if name in END:
			self.finish = True
			return None
		if name in QUIET or name == "tTick":
			return None
		if name == "hasTargetWithLife":
			v = _pad(v, 0, 0, -1)
			return self.join("&&", Test({"near": {"range": 1} if v[2] == -1 else amount(v[2])}), lambda: self.join("&&", Test({"aim": {"size": amount(v[1])}}),
				lambda: True if v[0] <= 1 else Test({"aim": {"size": tidy(v[0] - 1)}}, False)))
		if name in ("setTimeout",):
			return self.after(number(v[1]) / 1000, v[0], v[2:])
		if name == "addSpecialUnitAttack":
			fields = v[0].fields
			self.state.setdefault("arAttacks", [])
			attacks = self.state["arAttacks"]
			attacks.extend([None] * (fields["id"] + 1 - len(attacks)))
			attacks[fields["id"]] = None if fields.get("null") else v[0]
			return None
		if name == "spawnMinionFromEgg":
			v = _pad(v, 0, 4, 8)
			if v[1:] != [4, 8]:
				raise Unknown("an egg that flies far")
			return self.emit({"egg": self.unit_kind(v[0])}) and None
		if name == "spawnMinions":
			return self.minions(v)
		if name == "checkMaxMinions":
			return Test({"minions": tidy(number(self.own("maxMinionsToSpawn")))})
		if name == "hasTarget":
			return Test({"near": {"range": 1}})
		if name in ("hasTargetInRange", "hasTargetInFront"):
			return Test({"near": amount(v[0]) if v and v[0] != -1 else {"range": 1}})
		if name == "canAttack":
			return Test({"near": {"range": 1}})
		if name in ("attackCircularPushInAir", "attackCircularPushInAirAt"):
			x, y = self.me() if name.endswith("Air") else (v.pop(0), v.pop(0))
			v = _pad(v, 0, 0, 0, None, 3)
			return self.around(x, y, v[0], v[1], v[2], v[3], v[4])
		if name == "doDirectionalAttack":
			v = _pad(v, 0, 4, -1)
			group = Thing("all", step={"line": tidy(number(v[0])), "radius": tidy(number(v[1])), "most": 10, "units": True, **({"all": tidy(v[2])} if v[2] != -1 else {})}, now=None)
			functions, self.directional = self.directional, []
			return self.for_all(group, lambda one: [self.run(function, [one]) for function in functions])
		if name == "attackSpecialStormTimed":
			v = _pad(v, 0, 2, 0.5, 0.1, 2, None, 0)
			does = self.falling(v[0], v[5], Amount("attack", 1) if False else self.two("*", ("ready", Amount("attack", 1)), ("ready", v[2]), {}))
			self.emit({"storm": self.show(v[0]), "radius": amount(v[1]), "every": tidy(v[3]), "seconds": tidy(v[4]), "falls": self.falls(v[0], v[6]), "does": does})
			return Thing("place", x=NOTHING, y=NOTHING)
		if name == "attackSpecialStormSymmetric":
			v = _pad(v, 0, 2, 1, 20, 10)
			does = self.falling(v[0], None, self.two("*", ("ready", Amount("attack", 1)), ("ready", v[2]), {}))
			self.emit({"drops": self.show(v[0]), "count": 0, "radius": amount(v[1]), "ticks": [tidy(v[3]), tidy(v[4])], "falls": self.falls(v[0], 0), "does": does})
			return Thing("place", x=NOTHING, y=NOTHING)
		if name == "attackSpecialArrowStorm":
			v = _pad(v, 0, 10, 2, 1, 20, 10)
			does = self.falling(v[0], None, self.two("*", ("ready", Amount("attack", 1)), ("ready", v[3]), {}))
			self.emit({"drops": self.show(v[0]), "count": tidy(v[1]), "radius": amount(v[2]), "ticks": [tidy(v[4]), tidy(v[5])], "falls": self.falls(v[0], 0), "does": does})
			return Thing("place", x=NOTHING, y=NOTHING)
		if name == "shootProjectileExternal":
			return self.shoot_external(v)
		if name == "shootProjectil":
			return self.shoot(v)
		if name == "recibirVida":
			return self.emit({"heal": amount(v[0]), "self": True}) and None
		if name == "addEventListener":
			event = v[0].name if isinstance(v[0], Thing) else v[0]
			if self.setup:
				if event == "ENTER_FRAME":
					self.always.append(v[1])
				return None
			if event != "ENTER_FRAME" or self.act is None:
				raise Unknown(f"the event {event}")
			self.listeners.append(v[1])
			return None
		if name == "removeEventListener":
			event = v[0].name if isinstance(v[0], Thing) else v[0]
			if event == "ENTER_FRAME":
				self.listeners = [one for one in self.listeners if one.function is not getattr(v[1], "function", None)]
			return None
		if name == "getProjectilePoints":
			return NOTHING
		if name == "getMainChild":
			return NOTHING
		if name == "getFinishPoint":
			return NOTHING
		if name == "attackConstant":
			return Amount("attack", 1)
		if name == "distance" or name == "isUnitTurn":
			raise Unknown(name)
		raise Unknown(name + "()")

	def unit_kind(self, value):
		return int(number(value, "a kind of unit"))

	def minions(self, values):
		v = _pad(values, 0, 1, None, None)
		if v[2] is not None:
			raise Unknown("minions somewhere else")
		self.emit({"call": self.unit_kind(v[0]), "count": int(number(v[1], "how many minions"))})

	def show(self, kind):
		kind = int(number(kind, "a sight"))
		if kind in (6, 9, 16, 31):
			raise Unknown("an aura")
		self.shows.add(kind)
		return kind

	def falls(self, kind, delay):
		return tidy((max(0, FRAMES.get(kind, 15)) + number(delay)) / TICKS)

	def falling(self, kind, function, attack):
		"""What a particle does to the one below. The function gets attacker, target and damage."""
		one = Thing("one", of=Thing("all", step={"tile": True, "most": 1}, now=None), unit=False)
		before, self.one = self.one, one
		try:
			if function is None:
				return self.inside(lambda: self.emit({"hit": amount(attack)}))
			return self.inside(lambda: self.run(function, [SELF, one, attack]))
		finally:
			self.one = before

	# what flies

	def projectile(self, value):
		if isinstance(value, Thing) and value.what == "made":
			return str(value.fields.get("projectileID") or "").removeprefix("p.")
		if isinstance(value, (str,)):
			return value.removeprefix("p.")
		if isinstance(value, int):
			names = [name for name, one in known("ProjectileDefinition").fields.items() if one == ("value", value)]
			raise Unknown(f"projectile {value} {names[:2]}")
		raise Unknown("a projectile " + describe(value))

	def arrives(self, target, does):
		"""Steps for the one that it was thrown at"""
		one = Thing("one", of=Thing("all", step={"hit": True, "most": 1}, now=None), unit=getattr(target, "unit", False))
		before, self.one = self.one, one
		try:
			return self.inside(lambda: does(one))
		finally:
			self.one = before

	def shoot_external(self, values):
		v = _pad(values, None, "proyectilePoint", True, None, True, None)
		target = v[5] or AIM
		if v[3] is not None:
			raise Unknown("shoots at a place")
		if target is not AIM and target is not self.one:
			raise Unknown("shoots at somebody")
		step = self.emit({"shoot": self.projectile(v[0]), **({} if target is AIM else {"at": "one"}), "does": []})
		if v[2]:
			method = self.method("doProjectileDamage")
			if method:
				step["does"] = self.arrives(target, lambda one: self.run(method, [Made("shot", target=one, x=Place("land", "x"), y=Place("land", "y"), targetPoint=Thing("place", x=Place("land", "x"), y=Place("land", "y")), **{"def": NOTHING})]))
			else:
				step["does"] = [{"hit": {"attack": 1}}]
		self.shot = Thing("projectile", step=step, target=target)
		return self.shot

	def arrow(self, v):
		"""The older way to throw something: name, function, from, to, whom, attack, attacker"""
		kind, target = self.projectile(v[0]), v[6]
		if kind == "egg":
			steps = self.inside(lambda: self.run(v[1], [NOTHING, Thing("place", x=Place("self", "tx"), y=Place("self", "ty")), v[7], SELF]))
			if len(steps) != 1 or steps[0].get("count") != 1:
				raise Unknown("an egg")
			self.emit({"egg": steps[0]["call"]})
			return NOTHING
		if target is not AIM and target is not self.one:
			raise Unknown("shoots at somebody")
		does = self.arrives(target, lambda one: self.run(v[1], [NOTHING, one, v[7], SELF]))
		self.emit({"shoot": kind, **({} if target is AIM else {"at": "one"}), "does": does})
		return NOTHING

	def shoot(self, values):
		v = _pad(values, None, "", None, None, True, 0, 0, None)
		target = v[2]
		if target is None or v[7] is not None:
			raise Unknown("shoots at a place")
		if target is not AIM and target is not self.one:
			raise Unknown("shoots at somebody")
		attack = v[6]
		if attack == -1:
			attack = Amount("attack", 1)
		self.emit({"shoot": self.projectile(v[3]), **({} if target is AIM else {"at": "one"}), "does": [] if attack == 0 else [{"hit": amount(attack)}]})

	# methods of others

	def on(self, target, name, v):
		if target is NOTHING:
			return NOTHING
		if target is PICTURE:
			return CLIP
		if target is CLIP:
			return NOTHING
		if target is SELF:
			return self.own(name)
		if isinstance(target, list):
			return self.on_list(target, name, v)
		what = target.what
		if what == "one":
			return self.on_one(target, name, v)
		if what == "math":
			if name == "random":
				return Thing("random", low=0, high=1)
			if name in ("round", "floor", "ceil", "abs") and (isinstance(v[0], (Amount, Place)) or isinstance(v[0], Thing) and v[0].what == "random"):
				return v[0]
			if name in ("min", "max") and any(isinstance(one, Place) for one in v) and set(one for one in v if not isinstance(one, Place)) <= {0, 99, 100}:
				return next(one for one in v if isinstance(one, Place))
			if any(isinstance(one, (Amount, Thing, Place)) for one in v):
				raise Unknown("Math." + name)
			return {"round": lambda x: math.floor(x + 0.5), "floor": math.floor, "ceil": math.ceil, "abs": abs, "min": min, "max": max, "sqrt": math.sqrt,
				"sin": math.sin, "cos": math.cos, "pow": math.pow, "atan2": math.atan2}[name](*v)
		if what == "base":
			return Thing("method", of=Thing("engine", name=target.name), name=name) if not v else self.engine(target.name, name, v)
		if what == "class":
			return self.on_class(target.name, name, v)
		if what == "clip":
			return NOTHING
		if what == "signal":
			if name.startswith("add"):
				if self.shot is None or target.name not in ("sigOnProjHit", "sigOnEndShootProj"):
					raise Unknown("waits for a signal")
				return self.on_method(Thing("method", of=self.shot, name="finished"), name, v)
			return None
		if what == "delegate":
			if name == "checkForFrameToDoAction":
				return self.frames(v[0], v[1], len(v) > 2 and v[2] is True)
			if name == "setForcedAnimation":
				return self.library(name, [v[0], True, True])
			if name == "startTimedAttack":
				v = _pad(v, 0, None, 0, None, 500)
				steps = self.inside(lambda: self.run(v[1], []))
				self.act["seconds"] = tidy(v[0] + v[2] / TICKS)
				self.emit({"later": tidy(v[2] / TICKS), "does": [{"every": v[4] / 1000, "times": int(v[0] * 1000 / v[4]), "does": steps}]})
				return self.after(v[0] + v[2] / TICKS, v[3]) if v[3] else None
			if name in END or name in QUIET or name in ("spawnMinions",) or name == "checkForFinalFrameToStopForcedAnimation":
				return self.library(name, v)
			return self.by_delegate(name, v)
		if what == "directional":
			if name in ("add", "addOnce"):
				self.directional.append(v[0])
				return None
			return None if name in ("remove", "removeAll") else self.stop("directional." + name)
		if what == "finished":
			if name in ("add", "addOnce"):
				return self.when_finished(target, v[0])
			return None
		if what == "projectile":
			return self.on_projectile(target, name, v)
		if what == "minion":
			if name in ("pushInAir", "addEventListener", "cancelMovement", "updateAnimation", "moveTo", "dispatchEvent"):
				return None
			if name == "kill":
				return self.emit({"dismiss": True}) and None
			raise Unknown("minion." + name)
		if what == "method":	# something.name.other()
			return self.on_method(target, name, v)
		if what == "made":
			return self.on_made(target, name, v)
		if what == "all" and name in ("concat", "slice", "sort", "sortOn") and not (name == "concat" and v):
			return target
		if what in ("place",) and name == "clone":
			return target
		raise Unknown(f"{what}.{name}()")

	def on_list(self, target, name, v):
		if name == "push":
			target.extend(v)
			return len(target)
		if name == "concat":
			return target + [item for one in v for item in (one if isinstance(one, list) else [one])]
		if name in ("splice", "slice", "indexOf", "pop", "shift", "reverse") and not any(isinstance(one, Thing) for one in target):
			if name == "pop":
				return target.pop() if target else None
			if name == "shift":
				return target.pop(0) if target else None
			if name == "indexOf":
				return target.index(v[0]) if v[0] in target else -1
		raise Unknown(f"list.{name}()")

	def when_finished(self, target, function):
		steps = self.steps
		if target.of is AIM and steps and steps[-1].get("near") == "aim":
			steps = steps[-1]["does"]
		key = {"sigFinishedPushInAir": "fly", "sigFinishedAbsorb": "pull", "sigFinishedIncinerate": "ail", "sigFinishedFreeze": "ail"}[target.name]
		last = next((one for one in reversed(steps) if key in one), None)
		if last is None:
			raise Unknown("waits for " + target.name)
		before, self.one = self.one, target.of
		try:
			last["then"] = last.get("then", []) + self.inside(lambda: self.run(function, [target.of]))
		finally:
			self.one = before

	def on_one(self, one, name, v):
		if name == "recibirAtaque":
			return self.effect(one, {"hit": amount(v[0])}) and None
		if name == "pushInAir":
			if v[0] is not SELF:
				raise Unknown("thrown away from somebody else")
			if len(v) > 2 and v[2] is not None:
				raise Unknown("thrown in a direction")
			return self.effect(one, {"fly": tidy(number(v[1]))}) and None
		if name == "absorbAndPush":
			return self.effect(one, {"pull": tidy(number(v[1]))}) and None
		if name == "stun":
			return self.effect(one, {"stun": tidy(v[1] if len(v) > 1 else 4)}) and None
		if name == "poison":
			return self.effect(one, {"ail": "poisoned", "attack": amount(v[1]), "times": tidy(v[2]), "every": 3, "spreads": tidy(v[3])}) and None
		if name in ("incinerate", "freeze", "electrocute"):
			ailment = {"incinerate": "burning", "freeze": "frozen", "electrocute": "electrified"}[name]
			return self.effect(one, {"ail": ailment, "attack": amount(v[1]), "times": tidy(v[2]), "every": tidy(v[3] / 1000)}) and None
		if name == "petrify":
			return self.effect(one, {"ail": "held", "attack": 0, "times": 1, "every": tidy(v[0] / 1000)}) and None
		if name == "addDizzyStars":
			return self.effect(one, {"ail": "stunned", "attack": 0, "times": 1, "every": tidy(v[0] if v else 6)}) and None
		if name == "recibirVida":
			return self.effect(one, {"heal": amount(v[0])}) and None
		if name == "kill":
			return self.effect(one, {"kill": True}) and None
		if name in QUIET or name in ("setFilters", "removeFilters"):
			return None
		raise Unknown(f"one.{name}()")

	def on_method(self, target, name, v):
		of = target.of
		if name == "getItem":
			return Thing("item", kind=self.unit_kind(v[0]))
		if isinstance(of, Thing) and of.what == "projectile" and target.name in ("finished", "landed"):
			if name not in ("add", "addOnce"):
				return None
			step, land = of.step, Thing("place", x=Place("land", "x"), y=Place("land", "y"))
			self_one = of.target
			def happens(one):
				self.run(v[0], [Made("shot", target=one, x=Place("land", "x"), y=Place("land", "y"), targetPoint=Thing("place", x=Place("land", "x"), y=Place("land", "y")), **{"def": NOTHING}), land])
			step["does"] = step["does"] + self.arrives(self_one, happens)
			return None
		if isinstance(of, Thing) and of.what == "base":
			return self.engine(target.of.name + "." + target.name, name, v)
		raise Unknown(f"{target.name}.{name}()")

	def on_projectile(self, target, name, v):
		if name in QUIET:
			return None
		raise Unknown("projectile." + name)

	def engine(self, part, name, v):
		if name == "getNearestUnits":
			v = _pad(v, None, None, 0, 0, True, None, True)
			return self.group(v[0], v[1], v[2], v[3], v[6], v[5], v[4] is not False)
		if name in ("getNearestTarget", "getNearestEnemy"):
			v = _pad(v, None, None, True, 0, True, None)
			group = self.group(v[0], v[1], v[3], 1, v[2], v[5] or Thing("method", of=None, name="fCheckNearestTarget"), v[4] is not False)
			return Thing("one", of=group, unit=group.step.get("units", False))
		if name == "distance":
			if SELF in v[:2] and any(one is AIM for one in v[:2]):
				return Thing("far")
			if SELF in v[:2] and self.one is not None and any(one is self.one for one in v[:2]):
				return Thing("within")
			raise Unknown("a distance")
		if name in ("encontrarTileProximaLibre", "encontrarTileProximaLibreRandom"):
			return Thing("place", x=v[0], y=v[1])
		if name == "addElement":
			kind = v[1]
			if not (isinstance(kind, Thing) and kind.what == "item"):
				raise Unknown("a new thing")
			last = self.steps[-1] if self.steps else {}
			if last.get("call") == kind.kind:
				last["count"] += 1
			else:
				self.emit({"call": kind.kind, "count": 1})
			return Thing("minion")
		if name == "doWhirlwind":
			if v[0] is not SELF:
				raise Unknown("a whirlwind of somebody")
			v = _pad(v, SELF, 0.45, 1, 3)
			return self.around(*self.me(), v[3], 20, Amount("attack", v[1]), None, v[2])
		if name in QUIET or name in ("getLiteral", "addParticle", "push", "splice", "indexOf", "addComboUnit"):
			return None
		raise Unknown(f"{part}.{name}()")

	def on_class(self, owner, name, v):
		if owner == "Point" and name == "distance":
			return Thing("close")
		if name == "activate":
			return None
		if owner == "Language":
			return WORDS.get(v[0]) or self.stop(f"the text {v[0]}")
		if owner in ("Tweener", "TweenLite", "TweenMax"):
			if name in ("addTween", "to"):
				more = v[-1] if isinstance(v[-1], dict) else {}
				if v[0] is SELF or isinstance(v[0], Thing) and v[0].what == "one" and {"x", "y"} & set(more):
					raise Unknown("moves something")
				if isinstance(more.get("onComplete"), Call):
					self.after(number(more.get("time", v[1] if name == "to" else 0)) + number(more.get("delay", 0)), more["onComplete"], more.get("onCompleteParams") or [])
			return NOTHING
		if owner in ("Utils",):
			if name in ("TileToPixel", "TileToPixelPoint"):
				return Thing("place", x=NOTHING, y=NOTHING, tile=v)
			if name in ("PixelToTilePoint", "PixelToTile") and isinstance(v[0], Place):
				return Thing("place", x=v[0], y=v[1])
			raise Unknown("Utils." + name)
		if name == "getItem":
			return Thing("item", kind=self.unit_kind(v[0]))
		if owner in ("ManagerSfx", "SoundManager", "Tracing"):
			return None
		if name == "api" or owner == "StaticDataLibrary":
			return Thing("class", name="StaticDataLibrary")
		raise Unknown(f"{owner}.{name}()")

	# objects

	def new(self, name, v):
		name = name.split(".")[-1]
		if name in VISUAL or name.endswith("MC"):
			return NOTHING
		if name == "Array" or name == "Vector":
			return [None] * v[0] if len(v) == 1 and isinstance(v[0], int) else v
		if name in ("Dictionary", "Object"):
			return {}
		if name == "Point":
			v = _pad(v, 0, 0)
			return Thing("place", x=v[0], y=v[1])
		if name == "Timer":
			v = _pad(v, 0, 0)
			return Made("Timer", delay=v[0], count=v[1], ticks=[], ends=[], running=False)
		if name == "BeamDefinition":
			return Made("ProjectileDefinition", projectileID=v[0] if v else "")
		if name == "ProjectileDefinition":
			return Made("ProjectileDefinition", projectileID="")
		if name == "SpecialUnitAttack":
			v = _pad(v, 0, -1, 0, 0, "", "", "", None, None)
			return Made("SpecialUnitAttack", id=v[0], uses=v[1], cast=v[2], cooldown=v[3], attackName=v[4], image=v[5], refusal=v[6], does=v[7], can=v[8])
		if name == "SpecialUnitAttackCreator":
			return Made("SpecialUnitAttack", id=v[0], uses=-1, cast=0, cooldown=24, attackName="", image="", refusal="", does=None, can=None)
		if name == "FXArrowAnimation":
			return self.arrow(v)
		if name == "MagicParticle":
			return self.particle(v)
		if name.endswith("SpecialAttack") or name.endswith("Damage"):
			return Made(name, args=v[1:], more={})
		if name == "NumberParticle":
			return NOTHING
		raise Unknown("new " + name)

	def particle(self, v):
		v = _pad(v, None, None, None, 0, 0, 0, None, 0, False, None)
		if self.steps is None:
			raise Unknown("a particle too early")
		step = self.emit({"show": self.show(v[3]), "on": self.where(v[1], v[2])})
		if v[5]:
			step["delay"] = tidy(self.two("/", ("ready", v[5]), ("ready", TICKS), {}))
		if v[0] is not None and (v[4] != 0 or v[6]) and FRAMES.get(v[3], 15) >= 0:
			does = self.falling(v[3], v[6], v[4])
			if does:
				step.update(falls=self.falls(v[3], 0), does=does)
		return Thing("particle", step=step) and NOTHING

	def on_made(self, made, name, v):
		fields = made.fields
		if made.name == "Timer":
			return self.on_timer(made, name, v)
		if made.name == "ProjectileDefinition":
			if name == "set":
				fields.update(v[0])
			if name == "clone":
				return Made(made.name, **fields)
			return made
		if made.name == "SpecialUnitAttack":
			key = {"withNumAttacks": "uses", "withCastTime": "cast", "withCoolDownTime": "cooldown", "withAttackName": "attackName", "withImageThumbName": "image", "withCantMessage": "refusal",
				"withOnAttack": "does", "withCanAttack": "can", "withNullGenerator": "null"}.get(name)
			if not key:
				raise Unknown("attack." + name)
			fields[key] = v[0]
			return made
		if name.startswith(("with", "add")) or name in ("onDead", "followBmd"):
			if name == "addDamage":
				fields["more"].setdefault(name, []).append(v)
			else:
				fields["more"][name] = v[0] if v else True
			return made
		if made.name.endswith("SpecialAttack"):
			if name == "execute":
				return self.attack(made)
			if name == "canAttack" and made.name == "SpawnMinionSpecialAttack":
				return Test({"minions": tidy(_pad(made.fields["args"], 0, 0, 4)[2])})
			if name == "maxMinions":
				return _pad(made.fields["args"], 0, 0, 4)[2]
		raise Unknown(f"{made.name}.{name}()")

	def on_timer(self, timer, name, v):
		fields = timer.fields
		if name == "addEventListener":
			event = v[0].name if isinstance(v[0], Thing) and v[0].what == "method" else v[0]
			fields["ends" if event == "TIMER_COMPLETE" else "ticks" if event == "TIMER" else self.stop("a timer")].append(v[1])
		elif name == "start":
			if self.setup:
				return None
			seconds, count = number(fields["delay"]) / 1000, int(number(fields["count"]))
			if count == 0:
				for function in fields["ticks"]:
					fields["stopped"] = False
					self.inside(lambda: self.run(function, [None]))
					if not fields["stopped"]:
						raise Unknown("a timer without an end")
				count = 1
			for function in fields["ticks"]:
				if count == 1:
					self.after(seconds, function, [None])
				else:
					steps = self.inside(lambda: self.run(function, [None]))
					if steps:
						self.emit({"every": tidy(seconds), "times": count, "does": steps})
			for function in fields["ends"]:
				self.after(seconds * count, function, [None])
		elif name == "stop":
			fields["stopped"] = True
		elif name not in ("reset", "removeEventListener"):
			raise Unknown("timer." + name)

	# core/attacks: objects that describe an attack

	def hurts(self, damage, shared=False):
		"""Steps for one that is hit"""
		name, args, more = damage.name, damage.fields["args"], damage.fields["more"]
		shared = shared or more.get("withSharedDamage") is True
		if not set(more) <= {"withSharedDamage", "withColorMatrixArray", "withColorMatrix", "addColorMatrixArray", "withDizzyStarsColor", "addDamage", "withFilterFunction", "withIncapacited"}:
			raise Unknown(name + "." + ", ".join(more))
		def much(value, part=1):
			value = self.two("*", ("ready", value), ("ready", part), {}) if part != 1 else value
			if shared and isinstance(value, Amount):
				value = Amount(value.unit, value.times, True)
			elif shared and value != 0:
				return {"plain": tidy(number(value)), "shared": True}
			return amount(value)
		steps = []
		if name == "PushInAirDamage":
			steps = [*([{"hit": much(args[0])}] if args[0] != 0 else []), {"fly": tidy(number(args[1]))}]
		elif name in ("SimpleDamage", "DizzyDamage", "FreezeDamage", "PoisonDamage"):
			v = _pad(args, 0, 6, 5, True)
			ailment = {"SimpleDamage": "held", "DizzyDamage": "stunned", "FreezeDamage": "frozen", "PoisonDamage": "poisoned"}[name]
			if name == "SimpleDamage" and not v[3]:
				steps = [{"every": tidy(v[1] / v[2]), "times": v[2], "does": [{"hit": much(v[0], 1 / v[2])}]}]
			else:
				steps = [{"ail": ailment, "attack": much(v[0], 1 / v[2]), "times": v[2], "every": tidy(v[1] / v[2])}]
		elif name == "IncinerateDamage":
			steps = [{"ail": "burning", "attack": much(args[0]), "times": tidy(args[1]), "every": tidy(args[2] / 1000)}]
			if more.get("withIncapacited"):
				steps.append({"ail": "held", "attack": 0, "times": 1, "every": tidy(args[1] * args[2] / 1000)})
		elif name == "ElectrocuteDamage":
			steps = [{"ail": "electrified", "attack": much(args[0]), "times": tidy(args[1]), "every": tidy(args[2] / 1000)}]
		elif name == "DirectKillDamage":
			steps = [{"kill": True}] if not args or args[0] == -1 else [{"if": {"life": amount(args[0])}, "then": [{"kill": True}]}]
		elif name == "HealthDamage":
			steps = [{"heal": much(args[0])}]
		elif name == "HealthSelfDamage":
			steps = [{"heal": much(args[0]), "self": True}]
		elif name == "DelayedDamage":
			steps = [{"later": tidy(number(args[1]) / 1000), "does": self.hurts(args[0], shared)}]
		elif name == "SequencedDamage":
			steps = []
			for one, in reversed(more.get("addDamage", [])):
				first = self.hurts(one, shared)
				if steps:
					last = first[-1]
					if "fly" in last or "ail" in last or "pull" in last:
						last["then"] = steps
					elif "if" in last:
						last["else"] = steps
					elif "every" in last:
						first = first + [{"later": tidy(last["every"] * last["times"]), "does": steps}]
					else:
						first = first + steps
				steps = first
		elif name == "ChoosedByFilterDamage":
			for one, test in reversed(more.get("addDamage", [])):
				asked = self.ask_one(test)
				first = self.hurts(one, shared)
				if asked is True:
					steps = first
				else:
					yes, no = (first, steps) if asked.positive else (steps, first)
					steps = [{"if": asked.ask, "then": yes, **({"else": no} if no else {})}]
		elif name == "RandomizedFactorDamage":
			steps = [{"one of": [{"weight": tidy(number(weight)), "does": self.hurts(one, shared)} for one, weight in more.get("addDamage", [])]}]
		else:
			raise Unknown(name)
		if more.get("withFilterFunction"):
			asked = self.ask_one(more["withFilterFunction"])
			if asked is not True:
				if not asked.positive:
					raise Unknown("a filter")
				steps = [{"if": asked.ask, "then": steps}]
		return steps

	def ask_one(self, function):
		one, before = Thing("one", of=Thing("all", step={}, now=None), unit=True), self.one
		self.one = one
		try:
			asked = self.truth(self.run(function, [one, -1]))
		finally:
			self.one = before
		if asked is not True and not isinstance(asked, Test):
			raise Unknown("a filter")
		return asked

	def attack(self, made):
		name, v, more = made.name, made.fields["args"], made.fields["more"]
		if more.get("withInvulnerable") or more.get("withMultiAttackPoint") and False:
			raise Unknown(name + " invulnerable")
		allowed = {"withDamageShared", "withEndAttackFunction"}
		x, y = self.me()
		foes = Thing("team", foes=True)
		def near(damage, radius, most, center=(x, y)):
			group = self.group(*center, radius, most, foes, None)
			shared = more.get("withDamageShared") is True
			return {**group.step, "does": self.hurts(damage, shared)}
		if name in ("AreaDamageSpecialAttack", "WaypointAreaSpecialAttack"):
			names = v.pop(0) if name.startswith("Way") else None
			allowed |= {"withAttackPoint", "withMultiAttackPoint"}
			steps = [near(v[2], v[3], v[4])]
			if names or more.get("withAttackPoint"):	# a point of the picture, somewhere in front of it
				steps[0]["near"] = {"of": "self", "ahead": 2}
			self.library("setForcedAnimAndCheckFramesTillEnd", [v[0], v[1], Call(([], [], []), None), True, True])
			self.act["does"] = steps
		elif name == "WhirlwindSpecialAttack":
			allowed |= {"withEndWhirlDamage"}
			self.library("setForcedAnimation", [v[0]])
			steps = [near(v[3], v[4], v[5])]
			self.act["seconds"] = tidy(v[1] + v[2] / TICKS)
			end = next((one for key, one in more.items() if key not in ("withDamageShared", "withEndAttackFunction")), None)
			allowed |= {key for key in more if "End" in key or "end" in key}
			self.emit({"later": tidy(v[2] / TICKS), "does": [{"every": 1.5, "times": int(v[1] * 1000 / 1500), "does": steps}]})
			if isinstance(end, Thing):
				group = self.group(x, y, 10, v[5], foes, None)
				self.act["end"] = [{**group.step, "does": self.hurts(end, True)}]
		elif name == "SpawnMinionSpecialAttack":
			v = _pad(v, 0, 0, 4)
			if more.get("withRandomNumMinions"):
				raise Unknown("a random number of minions")
			allowed |= set(more)
			self.minions([v[0], v[1]])
			self.state["maxMinionsToSpawn"] = v[2]
		elif name == "RainSpecialAttack":
			v = _pad(v, 0, 0, 0, 0, None, 0)
			allowed |= {key for key in more if key.startswith("with")}
			keys = {key.lower(): one for key, one in more.items()}
			frames = next((one for one in more.values() if isinstance(one, list) and one and isinstance(one[0], int)), [30])
			delay = next((one for key, one in keys.items() if "delay" in key), 0.1)
			storm = {"storm": self.show(v[3]), "radius": amount(v[0]), "every": tidy(delay), "seconds": tidy(v[1]), "falls": self.falls(v[3], v[5]),
				"does": [{"if": "unit", "then": self.hurts(v[4])}]}
			self.library("setForcedAnimAndCheckFramesTillEnd", [v[2], frames, Call(([], [], []), None), True, True])
			self.act["does"] = [storm]
		elif name == "EnergyBallsSpecialAttack":
			v = _pad(v, 0, [], 0, None, None, 10, 5)
			allowed |= {"withProjectileClipName", "withProjectileDoDamage", "withProjectileCheckForTargetElement", "withTargetOffset", "withOnImpactParticle", "withImpactParticleColorMatrix"}
			step = {"shoot": self.projectile(v[3]), "does": []}
			if more.get("withProjectileCheckForTargetElement") is False:
				step["anyway"] = True
			if more.get("withProjectileDoDamage", True):
				step["does"].append({"hit": {"attack": 1}})
			if isinstance(v[4], Thing):
				step["does"].append({**self.group(Place("land", "x"), Place("land", "y"), v[5], v[6], foes, None).step, "does": self.hurts(v[4], True)})
			if "withOnImpactParticle" in more:
				step["does"].append({"show": self.show(more["withOnImpactParticle"]), "on": {"of": "land"}})
			self.library("setForcedAnimAndCheckFrames", [v[2], v[0], v[1], Call(([], [], []), None), True, True])
			self.act["does"] = [step]
		elif name == "ShootProjectilesSpecialAttack":
			v = _pad(v, 0, [], None, None, "", 1, 1, False)
			allowed |= {"withNumUnits", "withRange"}
			hurt = near(v[2], more.get("withRange", Amount("range", 1)), more.get("withNumUnits", 1))
			id_ = self.projectile(v[3]) if isinstance(v[3], Thing) else ""
			steps = [{"shoot": id_, "does": [hurt]}] * v[6] if id_ else [hurt]
			self.library("setForcedAnimAndCheckFramesTillEnd", [v[0], v[1], Call(([], [], []), None), False, v[7]])
			self.act["does"] = steps
		elif name == "SelfHealingSpecialAttack":
			self.library("setForcedAnimAndCheckFramesTillEnd", [v[0], v[1], Call(([], [], []), None), True, True])
			self.act["does"] = [{"heal": amount(v[2]), "self": True}]
		elif name == "HealthAreaSpecialAttack":
			group = self.group(x, y, v[2], v[3], Thing("team", foes=False), None, False)
			self.library("setForcedAnimAndCheckFramesTillEnd", [v[0], v[1], Call(([], [], []), None), True, True])
			self.act["does"] = [{**group.step, "does": [{"show": self.show(v[4]), "on": {"of": "one"}}, *self.hurts(v[5])]}]
		else:
			raise Unknown(name)
		if not set(more) <= allowed:
			raise Unknown(name + "." + ", ".join(set(more) - allowed))
		if isinstance(more.get("withEndAttackFunction"), Call):
			self.ends(more["withEndAttackFunction"])

FRAMES = {}
WORDS = {}	# Language

class Delegate(Runner):
	"""The LIMIT: methods of a class of LimitDelegate"""
	def __init__(self, *more):
		super().__init__(*more)
		self.limits = {}

	def name(self, name, env):
		return SELF if name == "__self" and name not in env else super().name(name, env)

	def own(self, name):
		beams = re.fullmatch(r"(lighting|healing)BeamsAttack(Animation|ShootFrames)", name)
		if beams and f"on{beams[1].title()}BeamsAttack" in self.limits:
			return self.limits[f"on{beams[1].title()}BeamsAttack"][1][beams[2] == "ShootFrames"]
		if name.lstrip("_") == "isInLimitAttack":
			return False
		return SELF if name in ("__self", "_self", "self") else super().own(name)

	def library(self, name, v):
		beams = re.fullmatch(r"init(Lighting|Healing)BeamsAttack", name)
		if beams:
			heals = beams[1] == "Healing"
			self.limits["on" + name[4:]] = ("beams", v, heals)
		elif name == "initSmashAttack":
			self.limits["onSmashAttack"] = ("smash", v, None)
		elif name == "initSpecialUnitAttack":
			self.limits["onSpecialAttack"] = ("special", v, None)
		elif name in ("onInit", "onAttack", "onUpdate", "onDead", "reset", "resetLimit"):
			return None
		elif name in ("_onLimitAttackLastFrame",):
			self.finish = True
			return None
		elif name == "setForcedAnimation":
			return super().library(name, [v[0], True, True])
		elif name == "checkForFrameToDoAction":
			return self.frames(v[0], v[1], len(v) > 2 and v[2] is True)
		elif name in ("_shootLightingBeam", "_shootHealingBeam"):
			self.emit(self.beams("on" + name[6:] + "sAttack"))
		elif name == "startTimedAttack":
			return self.on(Thing("delegate"), name, v)
		else:
			return super().library(name, v)

	def beams(self, wanted):
		_, v, heals = self.limits[wanted]
		v = _pad(v, 0, [], 0, 0, None, 0, "", False, 1, 0)
		return {"beams": self.projectile(v[4]), "count": v[3] * v[8], "every": tidy(v[2] / 1000), "seconds": v[5], **({"heals": True} if heals else {})}

	def limit(self, wanted):
		if wanted not in self.limits:
			raise Unknown("LIMIT " + wanted)
		how, v, heals = self.limits[wanted]
		if how == "beams":
			v = _pad(v, 0, [], 0, 0, None, 0, "", False, 1, 0)
			self.library("setForcedAnimation", [v[0]])
			self.act.update(at=v[1], does=[self.beams(wanted)])
		elif how == "smash":
			self.library("setForcedAnimation", [v[0]])
			self.act["at"] = v[1]
			x, y = self.me()
			step = self.group(x, y, v[3], 20, Thing("team", foes=True), None).step
			self.act["does"] = [{**step, "does": [{"fly": v[4]}, {"hit": {"attack": v[2]}}]}]
		else:
			self.library("setForcedAnimation", [v[0]])
			if not v[1] or v[1] == [0]:
				self.run(v[2], [])
			else:
				self.frames(v[1], v[2], False)

def recipe(runner, function):
	runner.setup, runner.act, runner.directional, runner.written, runner.budget = False, None, [], set(), 60000
	runner.listeners, runner.starting, runner.free = list(runner.always), set(), False
	steps = runner.inside(lambda: runner.run(function, []) if isinstance(function, Call) and function.function else
		runner.on(function.of, function.name, []) if isinstance(function, Thing) and function.what == "method" else
		runner.library(function.name, []) if isinstance(function, Call) else runner.stop("no function"))
	if runner.listeners and runner.act is not None and not runner.act["at"] and "seconds" not in runner.act:
		steps = steps + runner.inside(runner.play)
	if not effective(steps):
		raise Unknown("does nothing")
	return steps

EFFECTS = {"hit", "fly", "pull", "stun", "ail", "heal", "kill", "dismiss", "egg", "call", "beams"}

def effective(steps):
	"""Is there more than something to look at?"""
	if isinstance(steps, dict):
		return bool(EFFECTS & set(steps)) or effective(list(steps.values()))
	return isinstance(steps, list) and any(effective(step) for step in steps)

def question(runner, function):
	if function is None:
		return None
	runner.setup = False
	runner.steps = []
	try:
		if isinstance(function, Call):
			asked = runner.run(function, []) if function.function else runner.library(function.name, [])
		else:
			asked = runner.on(function.of, function.name, [])
	finally:
		runner.steps = None
	def write(asked):
		if isinstance(asked, Both):
			return {"all" if asked.sign == "&&" else "any": [write(asked.left), write(asked.right)]}
		return asked.ask if asked.positive else {"not": asked.ask}
	asked = runner.truth(asked)
	return None if asked is True else write(asked) if not isinstance(asked, bool) else runner.stop("never possible")

def convert(name, kind, delegate, atlas):
	"""{skills, limit} and why something is missing"""
	missing, shows = {}, set()
	runner = Runner(name, kind, delegate, atlas)
	runner.steps = None
	one = runner.chain[0]
	runner.run(Call(one.methods[one.name], one, one.name), [0, 0, None, 1])
	attacks = runner.state.get("arAttacks") or []
	skills, limit = [], None
	for number_, made in enumerate(attacks):
		if made is None:
			continue
		fields = made.fields
		if fields["id"] == 4 or number_ == 4:
			try:
				limit = limit_of(delegate, kind, fields["does"], shows, atlas)
			except (Unknown, KeyError, TypeError, AttributeError, IndexError, ValueError) as error:
				missing["limit"] = why(error)
			continue
		skill = {"name": fields["attackName"], "image": fields["image"], **({"refusal": fields["refusal"]} if fields["refusal"] else {}), "cooldown": tidy(fields["cooldown"] + fields["cast"])}
		try:
			if fields["uses"] != -1:
				raise Unknown("can be used only so often")
			before = dict(runner.state)
			asked = question(runner, fields["can"])
			if asked is not None:
				skill["can"] = asked
			skill["does"] = recipe(runner, fields["does"])
			runner.state = before
		except (Unknown, KeyError, TypeError, AttributeError, IndexError, ValueError) as error:
			runner.state, runner.steps, runner.stack, runner.one, runner.depth, runner.finish, runner.frame = before, None, [], None, 0, False, None
			missing[str(number_)] = why(error)
		skills.append(skill)
	return {"skills": skills, **({"limit": limit} if limit else {})}, missing, runner.shows | shows

def prepare(delegate, kind, atlas):
	runner = Delegate(delegate, kind, delegate, atlas)
	runner.steps = None
	for one in reversed(runner.chain):
		if one.name in one.methods:
			runner.run(Call(one.methods[one.name], one, one.name), [])
	for one in reversed(runner.chain):
		if "onInit" in one.methods:
			runner.run(Call(one.methods["onInit"], one, "onInit"), [SELF])
	return runner

def limit_of(delegate, kind, wanted, shows, atlas):
	runner = prepare(delegate, kind, atlas)
	runner.setup, runner.written = False, set()
	name = wanted.name
	method = runner.method(name)
	steps = recipe(runner, method) if method else runner.inside(lambda: runner.limit(name))
	shows |= runner.shows
	return steps

def why(error):
	return str(error) if isinstance(error, Unknown) else f"{type(error).__name__} {error}"

LIBRARY |= {"LimitDelegate", "AbstractDelegate", "AbstractBeamDelegate", "AbstractMageDelegate"}

def units():
	"""{kind: (class, delegate)} of all that have skills"""
	names = {name: value[1] for name, value in known("Constants").fields.items() if name.startswith("ID_UNIT") and value and value[0] == "value"}
	read = lambda name: open(classes[name] if isinstance(classes[name], str) else paths[name], encoding="utf-8-sig").read()
	made, waiting = {}, []
	for asked, new in re.findall(r"building\.id == Constants\.(ID_UNIT_\w+)|= new (Iso\w+)\(", read("IsoEngine")):
		if asked:
			waiting.append(asked)
		else:
			made.update(dict.fromkeys(waiting, new))
			waiting = []
	delegates = {}
	for name, more in re.findall(r"registerDelegate\((\w+),([^;]*)\);", read("DelegatesManager")):
		delegates.update(dict.fromkeys(re.findall(r"ID_UNIT_\w+", more), name))
	return {names[name]: (one, delegates.get(name)) for name, one in made.items() if name in names}

paths = {}

_atlases = {}

def atlas_of(image):
	if image not in _atlases:
		with open(os.path.join(ATLAS, image + ".json")) as file:
			_atlases[image] = json.load(file)
	return _atlases[image]

def length_of(image, animation):
	states = atlas_of(image)["states"][animation * 5:animation * 5 + 5]
	if not states or not states[0]:
		raise Unknown(f"no animation {animation}")
	return max(len(state) for state in states)

def lengths(steps, image):
	"""Adds how many frames the animations have."""
	for step in steps:
		for value in step.values():
			if isinstance(value, list) and value and isinstance(value[0], dict):
				lengths(value, image)
		if "act" in step:
			act = step["act"]
			act["length"] = length_of(image, act["animation"])
			if atlas_of(image)["fps"] != 30:
				act["fps"] = tidy(atlas_of(image)["fps"])
			for part in [act.get("does", []), act.get("end", []), *act.get("each", [])]:
				lengths(part, image)

def write(found):
	"""Units with the same attacks, like dragons with and without rider, share them."""
	books, kinds = [], {}
	for kind, one in found.items():
		text = json.dumps(one, separators=(",", ":")).replace("fireBallDevil", "fireball_01")	# its file is lost
		if text not in books:
			books.append(text)
		kinds[kind] = books.index(text)
	summons = {}
	def look(kind, steps):
		if isinstance(steps, dict):
			summons.setdefault(kind, set()).update(steps[name] for name in ("call", "egg", "become") if type(steps.get(name)) is int)
			steps = list(steps.values())
		for step in steps if isinstance(steps, list) else ():
			look(kind, step)
	for kind, one in found.items():
		look(kind, one)
	with open(os.path.join(REPO, "api", "summons.py"), "w") as file:
		file.write("# Which units the special attacks of a unit call. Made by webclient/convert/skills.py.\nSUMMONS = {\n"
			+ "".join(f"\t{kind}: {tuple(sorted(minions))},\n" for kind, minions in summons.items() if minions) + "}\n")
	with open(OUT, "w") as file:
		file.write('{"kinds":' + json.dumps(kinds, separators=(",", ":")) + ',\n"books":[\n' + ",\n".join(books) + "\n]}\n")

# Seconds until those that are called go away again: LIFE_SCARABS, DURATION_MINION_WHIRLWIND and so on of these classes
LASTS = {"IsoMummy": {616: 10, 617: 20}, "IsoNeptune": {624: 10, 625: 20}, "IsoGodPoseidon": {624: 8}, "IsoLeonidas": {663: 20}, "IsoGreaterDemon": {659: 20},
	"IsoSpikySpider": {783: 15}, "IsoScarabRider": {898: 15}, "IsoColossusForest": {2083: 15}, "IsoHeaven": {2298: 15}, "IsoGodElementalEarth": {2154: 12},
	"IsoFourWingDragon": {2147: 11}, "IsoExtremeWindDragon": {2147: 11}, "IsoExtremeForestDragon": {2189: 15}, "IsoSwapMonster": {2146: 12}, "IsoCaesarGladiator": {2158: 20}}

def expire(steps, name):
	for step in steps.values() if isinstance(steps, dict) else steps:
		if isinstance(step, (dict, list)):
			expire(step, name)
	if isinstance(steps, dict) and steps.get("call") in LASTS.get(name, {}):
		steps["lasts"] = LASTS[name][steps["call"]]

def main():
	load(sys.argv[1])
	paths.update({name: one for name, one in classes.items() if isinstance(one, str)})
	classes["MagicParticle path"] = classes["MagicParticle"]
	FRAMES.update(particle_frames())
	os.chdir(REPO)
	sys.path.insert(0, REPO)
	from get_game_config import get_game_config
	config = get_game_config()
	images = {int(item["id"]): item["img_name"] for item in config["items"]}
	WORDS.update({text["name"]: text["text"] for text in config["localization_strings"]}, NO_VALID_TARGET_IN_RANGE="No valid target in range", MINIONS_MAX="Minions Max")
	with open(os.path.join(HERE, "by_hand.json"), encoding="utf-8") as file:
		by_hand = json.load(file)
	wanted, found, missing, shows = sys.argv[2:], {}, {}, Counter()
	for kind, (name, delegate) in sorted(units().items()):
		if wanted and name not in wanted or not known(name) or kind not in images:
			continue
		try:
			hand = copy.deepcopy(by_hand.get(name, {}))
			one, lacks, sights = ({"skills": hand.pop("skills")}, {}, []) if "skills" in hand else convert(name, kind, delegate, images[kind])
			one["skills"] = [skill for skill in one["skills"][:4] if skill["image"]]
			for part, more in hand.items():
				if part in ("full", "limitIf"):
					one[part] = more
				elif part != "limit":
					one["skills"][int(part)].update(more)
				elif part in lacks or "limit" in one:
					one["limit"] = more
				lacks.pop(part, None)
			for i, skill in enumerate(one["skills"]):
				if "does" in skill:
					try:
						lengths(skill["does"], images[kind])
					except Unknown as error:
						del skill["does"]
						lacks[str(i)] = why(error)
			if "limit" in one:
				try:
					lengths(one["limit"], images[kind])
				except Unknown as error:
					del one["limit"]
					lacks["limit"] = why(error)
			expire(one, name)
		except (Unknown, KeyError, TypeError, AttributeError, IndexError, ValueError, FileNotFoundError) as error:
			missing[kind] = {"all": why(error)}
			continue
		if not one["skills"] and not lacks:
			continue
		found[kind] = one
		shows.update(sights)
		if lacks:
			missing[kind] = lacks
	return found, missing, shows

if __name__ == "__main__":
	found, missing, shows = main()
	if sys.argv[2:]:
		print(json.dumps(found, indent=1))
	else:
		write(found)
	print(json.dumps(missing))
	total = sum(len(one["skills"]) for one in found.values())
	print(len(found), "units,", total, "skills,", sum("does" in skill for one in found.values() for skill in one["skills"]), "converted;",
		sum("limit" in one for one in found.values()), "LIMITs;", len(found) - len(set(missing) & set(found)), "units complete")
	print(Counter(re.sub(r"[-\d.]+", "#", reason) for one in missing.values() for reason in one.values()).most_common(60))
	print("sights", dict(shows))
