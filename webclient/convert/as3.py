"""Reads the ActionScript that ExportScripts.java writes: just enough of the language for the classes of the units. Trees are tuples."""
import re

_TOKEN = re.compile(r"""\s+|//[^\n]*|/\*.*?\*/|(?P<num>0x[0-9a-fA-F]+|\d+\.?\d*(?:e[-+]?\d+)?|\.\d+)|(?P<str>"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')
	|(?P<name>[A-Za-z_$][\w$]*)|(?P<op>\.<|>>>=|===|!==|>>>|<<=|>>=|&&=|\|\|=|\.\.\.|::|==|!=|<=|>=|&&|\|\||\+\+|--|\+=|-=|\*=|/=|%=|<<|>>|[-+*/%<>=!?:;,.(){}\[\]&|^~@])""", re.S | re.X)
_MODIFIERS = {"public", "private", "protected", "internal", "static", "override", "final", "native", "dynamic"}
_LEVELS = [["||"], ["&&"], ["|"], ["^"], ["&"], ["==", "!=", "===", "!=="], ["<", ">", "<=", ">=", "is", "as", "in", "instanceof"],
	["<<", ">>", ">>>"], ["+", "-"], ["*", "/", "%"]]
_ASSIGN = {"=", "+=", "-=", "*=", "/=", "%="}

def _tokens(text):
	at, found = 0, []
	while at < len(text):
		match = _TOKEN.match(text, at)
		if not match:
			raise SyntaxError(text[at:at + 40])
		if match.lastgroup:
			found.append((match.lastgroup, match.group()))
		at = match.end()
	return found + [("end", "")]

class _Parser:
	def __init__(self, text):
		self.all, self.i = _tokens(text), 0

	def peek(self, ahead=0):
		return self.all[min(self.i + ahead, len(self.all) - 1)][1]

	def next(self):
		self.i += 1
		return self.all[self.i - 1]

	def take(self, text):
		if self.peek() == text and self.all[self.i][0] != "str":
			self.i += 1
			return True
		return False

	def want(self, text):
		if not self.take(text):
			raise SyntaxError(f"{text} expected: " + " ".join(token for _, token in self.all[self.i:self.i + 12]))

	def type(self):
		if self.take(":"):
			self.take("*") or self.name()

	def name(self):
		text = self.next()[1]
		while self.peek() in (".", "::", ".<"):
			if self.next()[1] == ".<":
				self.type_argument()
			else:
				text += "." + self.next()[1]
		return text

	def type_argument(self):
		depth = 1
		while depth:
			token = self.next()[1]
			depth += {".<": 1, "<": 1, ">": -1, ">>": -2}.get(token, 0)

	# statements

	def block(self):
		self.want("{")
		found = []
		while not self.take("}"):
			found.append(self.statement())
		return found

	def body(self):
		return self.block() if self.peek() == "{" else [self.statement()]

	def statement(self):
		word = self.peek()
		if word == "{":
			return ("block", self.block())
		if self.take(";"):
			return ("block", [])
		if word == "var" or word == "const":
			found = self.variables()
			self.take(";")
			return found
		if self.take("if"):
			self.want("(")
			test = self.expression()
			self.want(")")
			then = self.body()
			return ("if", test, then, self.body() if self.take("else") else [])
		if self.take("while"):
			self.want("(")
			test = self.expression()
			self.want(")")
			return ("while", test, self.body(), [])
		if self.take("for"):
			each = self.take("each")
			self.want("(")
			first = self.variables() if self.peek() == "var" else ("block", []) if self.peek() == ";" else ("do", self.expression())
			if not each and self.take(";"):
				test = self.expression()
				self.want(";")
				step = ("do", self.expression())
				self.want(")")
				return ("block", [first, ("while", test, self.body(), [step])])
			if first[0] == "var":
				self.want("in")
				first, values = first[1][0][0], self.expression()
			else:
				_, (_, _, first, values) = first
				first = first[1]
			self.want(")")
			return ("each" if each else "keys", first, values, self.body())
		if self.take("switch"):
			self.want("(")
			value = self.expression()
			self.want(")")
			self.want("{")
			cases = []
			while not self.take("}"):
				test = None if self.take("default") else (self.want("case"), self.expression())[1]
				self.want(":")
				inside = []
				while self.peek() not in ("case", "default", "}"):
					inside.append(self.statement())
				cases.append((test, inside))
			return ("switch", value, cases)
		if self.take("try"):
			inside = self.block()
			while self.take("catch"):
				while not self.take(")"):
					self.next()
				self.block()
			return ("block", inside)
		if word in ("return", "break", "continue", "throw"):
			self.next()
			value = self.expression() if word in ("return", "throw") and self.peek() not in (";", "}") else None
			self.take(";")
			return (word, value)
		found = ("do", self.expression())
		self.take(";")
		return found

	def variables(self):
		self.next()
		found = []
		while True:
			name = self.next()[1]
			self.type()
			found.append((name, self.expression() if self.take("=") else None))
			if not self.take(","):
				return ("var", found)

	# expressions

	def expression(self):
		left = self.binary(0)
		if self.take("?"):
			yes = self.expression()
			self.want(":")
			return ("choose", left, yes, self.expression())
		if self.peek() in _ASSIGN:
			sign = self.next()[1]
			value = self.expression()
			return ("set", left, value if sign == "=" else ("two", sign[:-1], left, value))
		return left

	def binary(self, level):
		if level == len(_LEVELS):
			return self.unary()
		left = self.binary(level + 1)
		while self.peek() in _LEVELS[level] and self.all[self.i][0] != "str":
			sign = self.next()[1]
			left = ("two", sign, left, self.binary(level + 1))
		return left

	def unary(self):
		word = self.peek()
		if self.all[self.i][0] != "str" and word in ("-", "+", "!", "~", "typeof", "delete", "++", "--"):
			self.next()
			value = self.unary()
			return ("set", value, ("two", word[0], value, ("value", 1))) if word in ("++", "--") else ("one", word, value)
		found = self.primary()
		while True:
			if self.take("."):
				self.take(".") or self.take("@")
				found = ("get", found, self.next()[1])
			elif self.take("::"):
				found = ("name", self.next()[1])
			elif self.take(".<"):
				self.type_argument()
			elif self.take("["):
				found = ("at", found, self.expression())
				self.want("]")
			elif self.take("("):
				found = ("call", found, self.list(")"))
			elif self.peek() in ("++", "--") and self.all[self.i][0] == "op":
				found = ("after", found, ("two", self.next()[1][0], found, ("value", 1)))
			else:
				return found

	def list(self, end):
		found = []
		while not self.take(end):
			found.append(self.expression())
			self.take(",")
		return found

	def primary(self):
		kind, text = self.next()
		if kind == "num":
			return ("value", int(text, 16) if text.startswith("0x") else float(text) if re.search(r"[.e]", text) else int(text))
		if kind == "str":
			return ("value", re.sub(r"\\(.)", r"\1", text[1:-1]))
		if text == "(":
			found = self.expression()
			self.want(")")
			return found
		if text == "[":
			return ("list", self.list("]"))
		if text == "{":
			found = {}
			while not self.take("}"):
				key = self.next()[1].strip("\"'")
				self.want(":")
				found[key] = self.expression()
				self.take(",")
			return ("object", found)
		if text == "function":
			if self.peek() != "(":
				self.next()
			return ("function", *self.function())
		if text == "new":
			name = self.new_name()
			return ("new", name, self.list(")") if self.take("(") else [])
		if text in ("true", "false", "null", "undefined"):
			return ("value", {"true": True, "false": False}.get(text))
		if kind == "name":
			return ("name", text)
		raise SyntaxError(text + " " + " ".join(token for _, token in self.all[self.i:self.i + 12]))

	def new_name(self):
		if self.take("<"):
			self.type_argument()
			return self.primary() and "Array"
		name = self.next()[1]
		while self.peek() in (".", ".<"):
			if self.next()[1] == ".<":
				self.type_argument()
			else:
				name += "." + self.next()[1]
		return name

	def function(self):
		"""(names, values if missing, statements)"""
		self.want("(")
		names, values = [], []
		while not self.take(")"):
			self.take("...")
			names.append(self.next()[1])
			self.type()
			values.append(self.expression() if self.take("=") else None)
			self.take(",")
		self.type()
		return names, values, self.block() if self.peek() == "{" else []

class Class:
	"""fields: {name: value or None}, methods: {name: function}, getters likewise"""
	def __init__(self, text):
		self.name = self.parent = None
		self.fields, self.methods, self.getters = {}, {}, {}
		start = re.search(r"^\s*(?:(?:public|internal|final|dynamic) )*class (\w+)", text, re.M)
		if not start:
			return
		read = _Parser(text[start.start():])
		while not read.take("class"):
			read.next()
		self.name = read.name()
		if read.take("extends"):
			self.parent = read.name().split(".")[-1]
		while not read.take("{"):
			read.next()
		while not read.take("}"):
			while read.peek() in _MODIFIERS or read.all[read.i][0] == "name" and read.peek(1) in ("function", "var", "const", "override", "static"):
				if read.peek() in ("function", "var", "const"):
					break
				read.next()
			if read.peek() in ("var", "const"):
				self.fields.update(read.variables()[1])
				read.take(";")
			elif read.take("function"):
				where = self.methods
				if read.peek() in ("get", "set") and read.peek(1) != "(":
					where = self.getters if read.next()[1] == "get" else {}
				name = read.next()[1]
				where[name] = read.function()
				read.take(";")
			else:
				read.statement()	# initializers of the class
