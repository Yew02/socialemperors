// Checks what the server sends, so that wrong data gives a clear message instead of a crash somewhere else.
import type { Catalog, CatalogEntry, Collections, CommandResult, Houses, IslandStart, Islands, ItemData, Kind, Neighbors, Rivals, Refusal, Resource, Reward, Status, VillageData, Watch, ShopFact } from "../game/types.ts";
import type { AtlasData } from "../render/types.ts";
import type { Created, Player } from "./types.ts";

/** The same as VERSION in convert/convert.py. */
export const ATLAS_VERSION = 3;

const DIRECTIONS = 5;
const CORE = 3;	// animations that share the first group of pages, see pack_rig() in convert.py

const RESOURCES: readonly Resource[] = ["gold", "wood", "stone", "food", "cash"];
const SHELVES: readonly CatalogEntry["shelf"][] = ["news", "buildings", "decorations", "defense", "army", "units", "wonders"];
const GROUPS: readonly CatalogEntry["group"][] = ["houses", "resources", "village", "investigation", "turrets", "walls", "castles", "refuges", "infantry", "archers",
	"cavalry", "siege", "elite", "trees", "flowers", "flags", "statues", "others", "wonders", "limited"];
const FACTS: readonly ShopFact["fact"][] = ["life", "attack", "range", "interval", "people", "speed", "xp", "time", "capacity", "discount", "healing",
	"gold", "wood", "stone", "food", "cash"];
const REWARDS: readonly string[] = [...RESOURCES, "xp", "mana", "potions"];
const ACCEPTS = ["workers", "units"];
const FIGHTS = ["seeker", "civilian", "tower", "healer"];
const HOUSES: readonly (keyof Houses)[] = ["graveyard", "altar", "fallen", "time", "themes", "recruits", "wonder", "knights", "allies", "table", "riders", "taming", "temple", "sacrifice"];
const WINDOWS: readonly Kind["window"][] = ["market", "unitStorage", "dragons", "monsters", "mixer", "spellbook", "forge", "islands", ...HOUSES];
const WATCHES: readonly Watch[] = ["zoom", "doubleClick", "box", "repair", "heal", "scorpion", "islands"];
/** Without "offline": only the client says that. */
const BEHAVIORS = ["flees", "surrenders", "guarded"];
const REFUSALS: readonly Refusal[] = ["notFound", "population", "full", "occupied", "outside", "notEnough", "notReady", "level", "limit", "notAllowed", "takenOver", "readOnly"];

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => Number.isFinite(value);
const isPositive = (value: unknown): value is number => isNumber(value) && value > 0;
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const isPair = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2 && value.every(isCount);

function wrong(field: string, expected: string): never {
	throw new Error(`${field} is not ${expected}`);
}

function check(correct: boolean, field: string, expected: string): asserts correct {
	if (!correct) wrong(field, expected);
}

const isOneOf = (list: readonly unknown[], value: unknown) => typeof value === "string" && list.includes(value);

const isText = (value: unknown) => typeof value === "string";
const isFlag = (value: unknown) => typeof value === "boolean";
const isNullable = (value: unknown) => value === null || isNumber(value);
const isNullableText = (value: unknown) => value === null || isText(value);

/** Large villages have to be checked before the code is optimized: no for-of here, and the path is only put together for the message. */
function checkFields(data: Fields, path: string, fields: readonly string[], isRight: (value: unknown) => boolean, expected: string) {
	for (let i = 0; i < fields.length; i++) {
		const field = fields[i]!;
		if (!isRight(data[field])) wrong(path ? `${path}.${field}` : field, expected);
	}
}

const checkNumbers = (data: Fields, path: string, fields: readonly string[]) => checkFields(data, path, fields, isNumber, "a number");
const checkNullable = (data: Fields, path: string, fields: readonly string[]) => checkFields(data, path, fields, isNullable, "a number or null");
const checkTexts = (data: Fields, path: string, fields: readonly string[]) => checkFields(data, path, fields, isText, "a text");
const checkNullableTexts = (data: Fields, path: string, fields: readonly string[]) => checkFields(data, path, fields, isNullableText, "a text or null");
const checkFlags = (data: Fields, path: string, fields: readonly string[]) => checkFields(data, path, fields, isFlag, "true or false");

function checkList(list: unknown, field: string, checkOne: (one: unknown, field: string) => void): asserts list is unknown[] {
	check(Array.isArray(list), field, "a list");
	for (let i = 0; i < list.length; i++) checkOne(list[i], `${field}[${i}]`);
}

/** For checkList: an object in which these fields are numbers. */
const numbersIn = (fields: readonly string[]) => (one: unknown, field: string) => {
	if (!isObject(one)) wrong(field, "an object");
	checkNumbers(one, field, fields);
};

const checkNumber = (value: unknown, field: string) => check(isNumber(value), field, "a number");
const checkText = (value: unknown, field: string) => check(isText(value), field, "a text");

function checkPrice(price: unknown, field: string): asserts price is Fields {
	if (!isObject(price)) wrong(field, "an object");
	if (!isOneOf(RESOURCES, price.resource)) wrong(`${field}.resource`, "a resource");
	checkNumbers(price, field, ["amount"]);
}

function checkPriceOrNull(price: unknown, field: string) {
	if (price !== null) checkPrice(price, field);
}

function checkReward(reward: unknown, field: string) {
	if (!isObject(reward)) wrong(field, "an object");
	if (reward.kind !== undefined) return checkNumbers(reward, field, ["kind", "count"]);
	if (!isOneOf(REWARDS, reward.resource)) wrong(`${field}.resource`, "a resource, \"xp\", \"mana\" or \"potions\"");
	checkNumbers(reward, field, ["amount"]);
}

const checkRewards = (rewards: unknown, field: string) => checkList(rewards, field, checkReward);
const checkKindNumbers = (kinds: unknown, field: string) => checkList(kinds, field, checkNumber);
const checkChance = numbersIn(["kind", "chance"]);

function checkKind(kind: unknown, field: string): asserts kind is Fields {
	if (!isObject(kind)) wrong(field, "an object");
	checkTexts(kind, field, ["name", "image"]);
	checkFlags(kind, field, ["unit", "worker", "animal", "home", "harvest", "siege", "boss"]);
	checkNumbers(kind, field, ["width", "height", "orientations", "velocity", "life", "attack", "defense", "range", "interval", "freezes", "population"]);
	checkKindNumbers(kind.summons, `${field}.summons`);
	if (kind.fights !== null && !isOneOf(FIGHTS, kind.fights)) wrong(`${field}.fights`, "a way to fight or null");
	if (kind.projectile !== null) checkText(kind.projectile, `${field}.projectile`);
	checkPriceOrNull(kind.sell, `${field}.sell`);
	if (kind.collect !== null) {
		checkPrice(kind.collect, `${field}.collect`);
		checkNumbers(kind.collect, `${field}.collect`, ["seconds"]);
	}
	if (Array.isArray(kind.accepts)) checkKindNumbers(kind.accepts, `${field}.accepts`);
	else if (kind.accepts !== null && !isOneOf(ACCEPTS, kind.accepts)) wrong(`${field}.accepts`, "\"workers\", \"units\", a list or null");
	if (kind.window !== null && !isOneOf(WINDOWS, kind.window)) wrong(`${field}.window`, "the name of a window or null");
	checkNullable(kind, field, ["trains"]);
	if (kind.upgrade !== null) {
		if (!isObject(kind.upgrade)) wrong(`${field}.upgrade`, "an object");
		checkNumbers(kind.upgrade, `${field}.upgrade`, ["kind", "level"]);
		checkTexts(kind.upgrade, `${field}.upgrade`, ["name"]);
		checkPrice(kind.upgrade.price, `${field}.upgrade.price`);
	}
}

/** Numbers of the kinds the client has data of, and of those that were reported. */
export type KnownKinds = Set<string>;

function checkKinds(kinds: unknown, field: string, known: KnownKinds) {
	if (!isObject(kinds)) wrong(field, "an object");
	for (const [id, kind] of Object.entries(kinds)) {
		checkKind(kind, `${field}.${id}`);
		known.add(id);
	}
}

/** The game can go on without them, but the server should have sent them. One warning for each. */
function reportUnknown(named: Iterable<number | string>, known: KnownKinds) {
	const unknown = [...new Set(Array.from(named, String))].filter(id => !known.has(id));
	if (!unknown.length) return;
	console.warn(`The server named kinds without sending their data: ${unknown.join(", ")}`);
	for (const id of unknown) known.add(id);
}

function checkRef(item: unknown, field: string): asserts item is Fields {
	if (!isObject(item)) wrong(field, "an object");
	checkNumbers(item, field, ["kind", "x", "y"]);
}

function checkRect(rect: unknown, field: string): asserts rect is Fields {
	if (!isObject(rect)) wrong(field, "an object");
	checkNumbers(rect, field, ["x", "y", "width", "height"]);
}

const checkHours = numbersIn(["choice", "seconds", "amount"]);

function checkActivity(activity: unknown, field: string) {
	if (!isObject(activity)) wrong(field, "an object");
	const { hours, helpers, training } = activity;
	checkKindNumbers(activity.inside, `${field}.inside`);
	checkNumbers(activity, field, ["capacity"]);
	checkNullable(activity, field, ["amount", "started", "result"]);
	checkPriceOrNull(activity.mix, `${field}.mix`);
	if (hours !== null) checkList(hours, `${field}.hours`, checkHours);
	if (helpers !== null) {
		if (!isObject(helpers)) wrong(`${field}.helpers`, "an object");
		checkList(helpers.names, `${field}.helpers.names`, checkText);
		checkNumbers(helpers, `${field}.helpers`, ["hired"]);
		checkPrice(helpers.price, `${field}.helpers.price`);
	}
	if (training !== null) {
		if (!isObject(training)) wrong(`${field}.training`, "an object");
		checkNumbers(training, `${field}.training`, ["count", "limit", "started", "ready"]);
		checkNullable(training, `${field}.training`, ["kind"]);
		checkPrice(training.speedUp, `${field}.training.speedUp`);
	}
}

function checkItem(item: unknown, field: string) {
	checkRef(item, field);
	checkNumbers(item, field, ["orientation"]);
	checkNullable(item, field, ["ready"]);
	checkFlags(item, field, ["own", "enemy"]);
	if (item.look !== undefined) checkNumbers(item, field, ["look"]);
	if (item.activity !== null) checkActivity(item.activity, `${field}.activity`);
}

function checkStored(stored: unknown, field: string) {
	if (!isObject(stored)) wrong(field, "an object");
	checkNumbers(stored, field, ["kind", "count"]);
	checkPriceOrNull(stored.sell, `${field}.sell`);
}

function checkGoal(goal: unknown, field: string) {
	if (!isObject(goal)) wrong(field, "an object");
	checkNumbers(goal, field, ["id", "done", "needed"]);
	checkTexts(goal, field, ["title", "text"]);
	checkNullableTexts(goal, field, ["image", "person"]);
	checkPriceOrNull(goal.reward, `${field}.reward`);
	checkPriceOrNull(goal.skip, `${field}.skip`);
	if (goal.watch !== null && !isOneOf(WATCHES, goal.watch)) wrong(`${field}.watch`, "something to watch or null");
	checkFlags(goal, field, ["possible"]);
}

function checkQuest(quest: unknown, field: string) {
	if (!isObject(quest)) wrong(field, "an object");
	checkNumbers(quest, field, ["id", "step", "steps"]);
	checkTexts(quest, field, ["title", "text"]);
	checkNullable(quest, field, ["next"]);
	if (quest.place !== null) numbersIn(["x", "y"])(quest.place, `${field}.place`);
	if (quest.says !== null) checkTexts(quest, field, ["says"]);
	checkList(quest.damaged, `${field}.damaged`, checkNumber);
	checkBosses(quest, field);
}

function checkBosses(quest: Record<string, unknown>, field: string) {
	checkList(quest.bosses, `${field}.bosses`, (boss, name) => {
		if (!isObject(boss)) wrong(name, "an object");
		checkNumbers(boss, name, ["kind"]);
		if (boss.behavior !== null && !isOneOf(BEHAVIORS, boss.behavior)) wrong(`${name}.behavior`, "a behavior or null");
	});
	checkList(quest.waves, `${field}.waves`, (wave, name) => {
		if (!isObject(wave)) wrong(name, "an object");
		checkList(wave.kinds, `${name}.kinds`, checkNumber);
		numbersIn(["kind", "x", "y"])(wave.door, `${name}.door`);
	});
}

const checkLoot = numbersIn(["gold", "food", "wood", "stone"]);

function checkIsland(island: unknown, field: string) {
	if (!isObject(island)) wrong(field, "an object");
	checkTexts(island, field, ["id", "name", "text", "terrain"]);
	checkNumbers(island, field, ["difficulty", "enemies", "gold", "xp"]);
	if (!isOneOf(["enemies", "halls", "keys", "gems", "braziers", "boss", "relic", "raid"], island.goal)) wrong(`${field}.goal`, "a goal");
	checkBosses(island, field);
	checkList(island.ground, `${field}.ground`, checkNumber);
	numbersIn(["x", "y"])(island.start, `${field}.start`);
	if (island.survival !== null) {
		const survival = island.survival, name = `${field}.survival`;
		if (!isObject(survival)) wrong(name, "an object or null");
		numbersIn(["kind", "x", "y"])(survival.relic, `${name}.relic`);
		checkList(survival.doors, `${name}.doors`, numbersIn(["x", "y"]));
		checkList(survival.waves, `${name}.waves`, (wave, place) => {
			if (!isObject(wave)) wrong(place, "an object");
			checkNumbers(wave, place, ["seconds", "count"]);
			checkNullable(wave, place, ["times"]);
			checkFlags(wave, place, ["boss"]);
			checkList(wave.kinds, `${place}.kinds`, checkNumber);
		});
	}
	if (island.raid !== null) {
		const raid = island.raid, name = `${field}.raid`;
		if (!isObject(raid)) wrong(name, "an object or null");
		checkNumbers(raid, name, ["level", "seconds"]);
		checkLoot(raid.total, `${name}.total`);
		checkList(raid.loot, `${name}.loot`, (part, place) => {
			numbersIn(["kind", "x", "y"])(part, place);
			checkLoot((part as { resources?: unknown }).resources, `${place}.resources`);
		});
	}
	if (island.result === null) return;
	const result = island.result, name = `${field}.result`;
	if (!isObject(result)) wrong(name, "an object or null");
	checkFlags(result, name, ["won"]);
	checkNumbers(result, name, ["honor", "recovered"]);
	for (const list of ["lost", "prizes"]) checkList(result[list], `${name}.${list}`, numbersIn(["kind", "count"]));
	if (result.stolen !== undefined) {
		if (!isObject(result.stolen)) wrong(`${name}.stolen`, "an object");
		checkLoot(result.stolen.resources, `${name}.stolen.resources`);
		checkNumbers(result.stolen, `${name}.stolen`, ["percent"]);
		checkFlags(result.stolen, `${name}.stolen`, ["practice"]);
	}
	if (result.survived !== undefined) {
		if (!isObject(result.survived)) wrong(`${name}.survived`, "an object");
		checkNumbers(result.survived, `${name}.survived`, ["seconds"]);
		checkFlags(result.survived, `${name}.survived`, ["best"]);
	}
	if (result.found !== undefined) {
		if (!isObject(result.found)) wrong(`${name}.found`, "an object");
		checkNumbers(result.found, `${name}.found`, ["place", "owned", "count"]);
		checkTexts(result.found, `${name}.found`, ["name"]);
	}
}

function checkTowns(towns: unknown, field: string) {
	if (!isObject(towns)) wrong(field, "an object");
	checkNumbers(towns, field, ["current"]);
	checkList(towns.list, `${field}.list`, (town, name) => {
		if (!isObject(town)) wrong(name, "an object");
		checkNumbers(town, name, ["level"]);
		checkTexts(town, name, ["name"]);
		if (!isOneOf(["humans", "trolls"], town.race)) wrong(`${name}.race`, "a race");
	});
	if (towns.offer === null) return;
	if (!isObject(towns.offer)) wrong(`${field}.offer`, "an object or null");
	checkNumbers(towns.offer, `${field}.offer`, ["level"]);
	checkList(towns.offer.prices, `${field}.offer.prices`, checkPrice);
}

function checkMagic(magic: unknown, field: string) {
	if (!isObject(magic)) wrong(field, "an object");
	checkNumbers(magic, field, ["mana"]);
	const { learned } = magic;
	if (!isObject(learned)) wrong(`${field}.learned`, "an object");
	checkNumbers(learned, `${field}.learned`, Object.keys(learned));
}

function checkSpellbook(book: unknown, field: string) {
	if (!isObject(book)) wrong(field, "an object");
	checkNumbers(book, field, ["manaAmount"]);
	checkList(book.ranks, `${field}.ranks`, checkNumber);
	checkList(book.manaPrices, `${field}.manaPrices`, checkPrice);
	checkList(book.spells, `${field}.spells`, (spell, name) => {
		if (!isObject(spell)) wrong(name, "an object");
		checkNumbers(spell, name, ["id", "mana", "level"]);
		checkTexts(spell, name, ["name", "text", "image"]);
		checkList(spell.prices, `${name}.prices`, checkPrice);
		checkKindNumbers(spell.summons, `${name}.summons`);
	});
}

function checkArenas(survival: unknown, field: string) {
	if (survival === null) return;
	if (!isObject(survival)) wrong(field, "an object");
	checkNumbers(survival, field, ["level", "lives"]);
	checkTexts(survival, field, ["text"]);
	checkList(survival.back, `${field}.back`, checkNumber);
	checkPriceOrNull(survival.price, `${field}.price`);
	if (!survival.price) wrong(`${field}.price`, "a price");
	checkList(survival.arenas, `${field}.arenas`, (arena, place) => {
		if (!isObject(arena)) wrong(place, "an object");
		checkTexts(arena, place, ["id", "name", "picture"]);
		checkFlags(arena, place, ["open"]);
		checkNumbers(arena, place, ["best"]);
		checkList(arena.prizes, `${place}.prizes`, numbersIn(["minutes", "kind"]));
	});
}

function checkForge(forge: unknown, field: string) {
	if (forge === null) return;
	if (!isObject(forge)) wrong(field, "an object");
	checkNumbers(forge, field, ["progress", "total"]);
	checkList(forge.items, `${field}.items`, (item, place) => {
		if (!isObject(item)) wrong(place, "an object");
		checkNumbers(item, place, ["id", "count", "needed"]);
		checkTexts(item, place, ["name", "text"]);
		checkNullable(item, place, ["ready"]);
		for (const cost of ["price", "skip"]) checkPriceOrNull(item[cost], `${place}.${cost}`);
	});
	checkList(forge.prizes, `${field}.prizes`, (prize, place) => {
		if (!isObject(prize)) wrong(place, "an object");
		checkNumbers(prize, place, ["kind", "needed"]);
		checkFlags(prize, place, ["taken"]);
	});
	checkPriceOrNull(forge.all, `${field}.all`);
}

const isHouse = (name: string): name is keyof Houses => (HOUSES as readonly string[]).includes(name);

function checkFriends(house: Fields, field: string) {
	checkNumbers(house, field, ["hired", "needed"]);
	checkPrice(house.price, `${field}.price`);
}

const HOUSE_CHECKS: { readonly [K in keyof Houses]-?: (house: Fields, field: string) => void } = {
	graveyard(house, field) {
		checkNumbers(house, field, ["potions"]);
		if (!isObject(house.more)) wrong(`${field}.more`, "an object");
		checkNumbers(house.more, `${field}.more`, ["amount"]);
		checkPrice(house.more.price, `${field}.more.price`);
		checkList(house.units, `${field}.units`, numbersIn(["kind", "count", "potions"]));
	},
	altar: (house, field) => checkList(house, field, (hero, place) => {
		numbersIn(["kind", "level"])(hero, place);
		checkTexts(hero as Fields, place, ["text"]);
		checkPrice((hero as Fields).price, `${place}.price`);
	}),
	fallen: (house, field) => checkList(house, field, (hero, place) => {
		numbersIn(["kind", "count"])(hero, place);
		checkPrice((hero as Fields).price, `${place}.price`);
	}),
	time: (house, field) => checkList(house, field, (packet, place) => {
		numbersIn(["seconds", "owned"])(packet, place);
		checkPrice((packet as Fields).price, `${place}.price`);
	}),
	themes(house, field) {
		checkNumbers(house, field, ["current"]);
		checkList(house.list, `${field}.list`, (theme, place) => {
			numbersIn(["id"])(theme, place);
			checkTexts(theme as Fields, place, ["name", "terrain"]);
			checkPriceOrNull((theme as Fields).price, `${place}.price`);
		});
	},
	recruits(house, field) {
		checkFriends(house, field);
		checkList(house.prizes, `${field}.prizes`, (prize, place) => {
			numbersIn(["id", "needed", "level"])(prize, place);
			checkTexts(prize as Fields, place, ["text", "picture"]);
			checkKindNumbers((prize as Fields).kinds, `${place}.kinds`);
			checkFlags(prize as Fields, place, ["open"]);
		});
	},
	wonder(house, field) {
		checkFriends(house, field);
		checkNumbers(house, field, ["steps", "most", "each"]);
	},
	knights(house, field) {
		checkFriends(house, field);
		checkNumbers(house, field, ["kind"]);
	},
	allies(house, field) {
		checkFriends(house, field);
		if (house.resource !== null && !isOneOf(RESOURCES, house.resource)) wrong(`${field}.resource`, "a resource or null");
		checkNumbers(house, field, ["amount", "each"]);
		checkNullable(house, field, ["ready"]);
	},
	table(house, field) {
		checkFriends(house, field);
		checkNullable(house, field, ["ready"]);
		checkKindNumbers(house.heroes, `${field}.heroes`);
		checkList(house.rewards, `${field}.rewards`, (step, place) => {
			numbersIn(["needed"])(step, place);
			if ((step as Fields).reward !== null) checkReward((step as Fields).reward, `${place}.reward`);
		});
	},
	riders(house, field) {
		const { training } = house;
		checkList(house.list, `${field}.list`, (rider, place) => {
			numbersIn(["kind", "level", "attack", "life"])(rider, place);
			checkKindNumbers((rider as Fields).dragons, `${place}.dragons`);
		});
		if (training === null) return;
		if (!isObject(training)) wrong(`${field}.training`, "an object or null");
		checkNumbers(training, `${field}.training`, ["kind", "step", "steps"]);
		checkNullable(training, `${field}.training`, ["ready"]);
		checkPrice(training.skip, `${field}.training.skip`);
	},
	taming: (house, field) => checkNullable(house, field, ["rider", "dragon", "result"]),
	sacrifice: (house, field) => checkList(house, field, (victim, place) => {
		numbersIn(["kind", "count"])(victim, place);
		checkPrice((victim as Fields).reward, `${place}.reward`);
	}),
	temple(house, field) {
		checkNumbers(house, field, ["kind"]);
		checkNullable(house, field, ["ready"]);
		checkPrice(house.skip, `${field}.skip`);
		checkList(house.steps, `${field}.steps`, (step, place) => {
			if (!isObject(step)) wrong(place, "an object");
			checkFlags(step, place, ["done", "here"]);
			if (isObject(step.offer) && "kind" in step.offer) checkNumbers(step.offer, `${place}.offer`, ["kind"]);
			else checkReward(step.offer, `${place}.offer`);
		});
	},
};

function checkHouses(houses: unknown, field: string) {
	if (!isObject(houses)) wrong(field, "an object");
	for (const [name, house] of Object.entries(houses)) {
		if (!isHouse(name)) wrong(`${field}.${name}`, "the name of a window");
		if (typeof house !== "object" || house === null) wrong(`${field}.${name}`, "an object");
		HOUSE_CHECKS[name](house as Fields, `${field}.${name}`);
	}
}

function checkDarts(darts: unknown, field: string) {
	if (darts === null) return;
	if (!isObject(darts)) wrong(field, "an object");
	checkKindNumbers(darts.prizes, `${field}.prizes`);
	checkNumbers(darts, field, ["extra", "count"]);
	checkFlags(darts, field, ["hasExtra"]);
	checkList(darts.shot, `${field}.shot`, numbersIn(["balloon", "prize"]));
	checkPriceOrNull(darts.price, `${field}.price`);
	checkNullable(darts, field, ["until"]);
}

function* kindsOfHouses({ houses, darts }: Pick<Status, "houses" | "darts">) {
	for (const list of [houses.graveyard?.units, houses.altar, houses.fallen, houses.sacrifice, houses.riders?.list]) for (const { kind } of list ?? []) yield kind;
	for (const { kinds } of houses.recruits?.prizes ?? []) yield* kinds;
	for (const { dragons } of houses.riders?.list ?? []) yield* dragons;
	for (const { offer } of houses.temple?.steps ?? []) if ("kind" in offer) yield offer.kind;
	for (const kind of [houses.knights?.kind, houses.temple?.kind, ...Object.values(houses.taming ?? {}), ...houses.table?.heroes ?? []]) if (kind) yield kind;
	if (darts) yield* [...darts.prizes, darts.extra];
}

function checkNest(nest: unknown, field: string) {
	if (nest === null) return;
	if (!isObject(nest)) wrong(field, "an object");
	checkNumbers(nest, field, ["step", "steps"]);
	checkNullable(nest, field, ["kind", "ready"]);
	if (nest.activate !== null) checkList(nest.activate, `${field}.activate`, checkPrice);
	checkPriceOrNull(nest.skip, `${field}.skip`);
}

/** The part of Status that commands change. `path`: "" or where it is. */
function checkStatus(status: Fields, path: string) {
	const prefix = path && `${path}.`;
	const { resources, population, training, unitStorage, landOffer, market, daily } = status;
	checkNumbers(status, path, ["level", "xp", "levelStart"]);
	checkNullable(status, path, ["nextLevel"]);
	if (!isObject(resources)) wrong(`${prefix}resources`, "an object");
	checkNumbers(resources, `${prefix}resources`, RESOURCES);
	if (!isObject(population)) wrong(`${prefix}population`, "an object");
	checkNumbers(population, `${prefix}population`, ["used", "limit"]);
	if (!isObject(training)) wrong(`${prefix}training`, "an object");
	for (const [id, costs] of Object.entries(training)) {
		const field = `${prefix}training.${id}`;
		if (!isObject(costs)) wrong(field, "an object");
		checkList(costs.prices, `${field}.prices`, checkPrice);
		checkNumbers(costs, field, ["seconds", "population"]);
	}
	checkList(status.storage, `${prefix}storage`, checkStored);
	if (unitStorage !== null) {
		if (!isObject(unitStorage)) wrong(`${prefix}unitStorage`, "an object");
		checkList(unitStorage.units, `${prefix}unitStorage.units`, checkStored);
		checkNumbers(unitStorage, `${prefix}unitStorage`, ["capacity"]);
		checkPriceOrNull(unitStorage.enlarge, `${prefix}unitStorage.enlarge`);
	}
	checkList(status.land, `${prefix}land`, checkRect);
	if (landOffer !== null) {
		if (!isObject(landOffer)) wrong(`${prefix}landOffer`, "an object");
		checkList(landOffer.pieces, `${prefix}landOffer.pieces`, (piece, field) => {
			checkRect(piece, field);
			checkNumbers(piece, field, ["id"]);
		});
		checkList(landOffer.prices, `${prefix}landOffer.prices`, checkPrice);
	}
	if (market !== null) {
		if (!isObject(market)) wrong(`${prefix}market`, "an object");
		checkNumbers(market, `${prefix}market`, ["amount"]);
		checkList(market.offers, `${prefix}market.offers`, (offer, field) => {
			if (!isObject(offer)) wrong(field, "an object");
			if (!isOneOf(RESOURCES, offer.resource)) wrong(`${field}.resource`, "a resource");
			checkNumbers(offer, field, ["buy", "sell"]);
		});
		checkNullable(market, `${prefix}market`, ["left", "until"]);
	}
	checkList(status.goals, `${prefix}goals`, checkGoal);
	if (status.quest !== null) checkQuest(status.quest, `${prefix}quest`);
	checkTowns(status.towns, `${prefix}towns`);
	checkMagic(status.magic, `${prefix}magic`);
	if (status.island !== null) checkIsland(status.island, `${prefix}island`);
	if (status.visit !== null) {
		if (!isObject(status.visit)) wrong(`${prefix}visit`, "an object");
		checkTexts(status.visit, `${prefix}visit`, ["id", "name"]);
		checkNumbers(status.visit, `${prefix}visit`, ["home", "left"]);
		checkList(status.visit.buildings, `${prefix}visit.buildings`, checkRef);
	}
	if (status.spy !== null) {
		if (!isObject(status.spy)) wrong(`${prefix}spy`, "an object");
		checkTexts(status.spy, `${prefix}spy`, ["id", "name"]);
		checkNumbers(status.spy, `${prefix}spy`, ["level", "cost", "home", "army"]);
		checkFlags(status.spy, `${prefix}spy`, ["shield"]);
		checkLoot(status.spy.resources, `${prefix}spy.resources`);
	}
	checkFlags(status, path, ["sandbox"]);
	if (status.waits !== null) {
		if (!isObject(status.waits) || !isObject(status.waits.islands)) wrong(`${prefix}waits`, "an object");
		checkNumbers(status.waits.islands, `${prefix}waits.islands`, ["left", "most"]);
		for (const time of [status.waits.islands.next, status.waits.forge]) if (time !== null) checkNumber(time, `${prefix}waits`);
	}
	checkList(status.helpers, `${prefix}helpers`, (helper, field) => {
		if (!isObject(helper)) wrong(field, "an object");
		checkTexts(helper, field, ["id", "name", "picture"]);
		checkNumbers(helper, field, ["count"]);
	});
	if (daily !== null) {
		if (!isObject(daily)) wrong(`${prefix}daily`, "an object");
		checkList(daily.days, `${prefix}daily.days`, checkRewards);
		checkNumbers(daily, `${prefix}daily`, ["today"]);
		checkFlags(daily, `${prefix}daily`, ["ready"]);
	}
	checkNest(status.dragons, `${prefix}dragons`);
	checkForge(status.forge, `${prefix}forge`);
	checkArenas(status.survival, `${prefix}survival`);
	checkHouses(status.houses, `${prefix}houses`);
	checkDarts(status.darts, `${prefix}darts`);
	checkTexts(status, path, ["terrain"]);
	checkNest(status.monsters, `${prefix}monsters`);
}

function checkLevelUp(level: unknown, field: string) {
	if (!isObject(level)) wrong(field, "an object");
	checkNumbers(level, field, ["level"]);
	checkTexts(level, field, ["name"]);
	checkPriceOrNull(level.reward, `${field}.reward`);
	checkKindNumbers(level.unlocked, `${field}.unlocked`);
}

function* kindsOfRewards(rewards: readonly Reward[]) {
	for (const reward of rewards) if ("kind" in reward) yield reward.kind;
}

/** Kinds that are named besides those of the items, which can be unknown. Only for checked data. */
function* namedKinds(status: Omit<Status, "player" | "readOnly">, items: Iterable<ItemData>) {
	yield* Object.keys(status.training);
	for (const { kind } of status.storage) yield kind;
	for (const { kind } of status.unitStorage?.units ?? []) yield kind;
	for (const rewards of status.daily?.days ?? []) yield* kindsOfRewards(rewards);
	for (const { kind } of status.forge?.prizes ?? []) yield kind;
	for (const { prizes } of status.survival?.arenas ?? []) for (const { kind } of prizes) yield kind;
	yield* kindsOfHouses(status);
	for (const nest of [status.dragons, status.monsters]) if (nest && nest.kind !== null) yield nest.kind;
	for (const { activity } of items) {
		if (!activity) continue;
		yield* activity.inside;
		if (activity.result) yield activity.result;
		if (activity.training && activity.training.kind !== null) yield activity.training.kind;
	}
}

function* kindsOfCatalog({ packs, offers }: Catalog) {
	for (const { units } of packs) for (const { kind } of units) yield kind;
	for (const { rewards, choices, surprise } of offers) {
		yield* kindsOfRewards(rewards);
		yield* choices.flat();
		for (const { kind } of surprise) yield kind;
	}
}

// All of these throw an Error that names the wrong field.

/** Adds the kinds of the village to `known`. */
export function checkVillage(data: unknown, known: KnownKinds = new Set()): VillageData {
	check(isObject(data), "the village", "an object");
	const { player, readOnly } = data;
	checkFlags(data, "", ["readOnly"]);
	if (player !== null || !readOnly) {	// commands need the player
		check(isObject(player), "player", "an object");
		checkTexts(player, "player", ["id", "name"]);
	}
	checkStatus(data, "");
	checkSpellbook(data.spellbook, "spellbook");
	checkNumbers(data, "", ["time"]);
	checkList(data.items, "items", checkItem);
	checkKinds(data.kinds, "kinds", known);
	const village = data as unknown as VillageData;
	reportUnknown(namedKinds(village, village.items), known);
	return village;
}

export function checkOpened(data: unknown): { session: string; village: VillageData; known: KnownKinds } {
	check(isObject(data), "the answer", "an object");
	const known: KnownKinds = new Set();
	const village = checkVillage(data.village, known);
	if (village.readOnly) return { session: "", village, known };	// a server without commands needs no session
	check(typeof data.session === "string" && data.session !== "", "session", "a text with content");
	return { session: data.session, village, known };
}

export function checkCreated(data: unknown): Created {
	check(isObject(data), "the answer", "an object");
	checkFlags(data, "", ["ok"]);
	checkTexts(data, "", [data.ok ? "player" : "reason"]);
	return data as unknown as Created;
}

export function checkPlayers(data: unknown): Player[] {
	check(isObject(data), "the answer", "an object");
	checkList(data.players, "players", (player, field) => {
		if (!isObject(player)) wrong(field, "an object");
		checkTexts(player, field, ["id", "name"]);
		checkNumbers(player, field, ["level"]);
		checkFlags(player, field, ["sandbox"]);
	});
	return data.players as Player[];
}

function checkFact(fact: unknown, field: string) {
	if (!isObject(fact)) wrong(field, "an object");
	if (!isOneOf(FACTS, fact.fact)) wrong(`${field}.fact`, "a fact");
	checkNumbers(fact, field, ["value"]);
}

function checkEntry(entry: unknown, field: string) {
	if (!isObject(entry)) wrong(field, "an object");
	checkKind(entry.kind, `${field}.kind`);
	checkNumbers(entry.kind, `${field}.kind`, ["id"]);
	checkPrice(entry.price, `${field}.price`);
	checkNumbers(entry, field, ["level", "xp"]);
	if (!isOneOf(SHELVES, entry.shelf)) wrong(`${field}.shelf`, "a shelf");
	if (!isOneOf(GROUPS, entry.group)) wrong(`${field}.group`, "a group");
	checkFlags(entry, field, ["isNew"]);
	const { info } = entry, place = `${field}.info`;
	if (!isObject(info)) wrong(place, "an object");
	checkTexts(info, place, ["text", "note"]);
	checkList(info.facts, `${place}.facts`, checkFact);
	if (info.trains !== null) {
		if (!isObject(info.trains)) wrong(`${place}.trains`, "an object or null");
		checkNumbers(info.trains, `${place}.trains`, ["kind"]);
		checkList(info.trains.facts, `${place}.trains.facts`, checkFact);
	}
	checkNullable(entry, field, ["left"]);
}

const checkDiscount = numbersIn(["count", "percent"]);

function checkPack(pack: unknown, field: string) {
	if (!isObject(pack)) wrong(field, "an object");
	checkNumbers(pack, field, ["id", "level"]);
	checkTexts(pack, field, ["name", "text"]);
	checkNullableTexts(pack, field, ["image"]);
	checkPrice(pack.price, `${field}.price`);
	checkNullable(pack, field, ["left"]);
	checkList(pack.discounts, `${field}.discounts`, checkDiscount);
	checkList(pack.units, `${field}.units`, checkChance);
}

function checkOffer(offer: unknown, field: string) {
	if (!isObject(offer)) wrong(field, "an object");
	checkNumbers(offer, field, ["id"]);
	checkPrice(offer.price, `${field}.price`);
	checkRewards(offer.rewards, `${field}.rewards`);
	checkList(offer.choices, `${field}.choices`, checkKindNumbers);
	checkList(offer.surprise, `${field}.surprise`, checkChance);
}

/** `known`: from the last time, so that a kind is not reported whenever the shop is opened. */
export function checkCatalog(data: unknown, known: KnownKinds = new Set()): Catalog {
	check(isObject(data), "the answer", "an object");
	checkList(data.entries, "entries", checkEntry);
	checkNumbers(data, "", ["limitedDays"]);
	checkList(data.packs, "packs", checkPack);
	checkList(data.offers, "offers", checkOffer);
	checkKinds(data.kinds, "kinds", known);
	const catalog = data as unknown as Catalog;
	reportUnknown(kindsOfCatalog(catalog), known);
	return catalog;
}

export function checkCollections(data: unknown): Collections {
	check(isObject(data), "the answer", "an object");
	checkList(data.collections, "collections", (one, field) => {
		if (!isObject(one)) wrong(field, "an object");
		checkNumbers(one, field, ["id"]);
		checkTexts(one, field, ["name"]);
		checkFlags(one, field, ["done"]);
		checkPrice(one.reward, `${field}.reward`);
		checkList(one.units, `${field}.units`, (unit, place) => {
			if (!isObject(unit)) wrong(place, "an object");
			checkNumbers(unit, place, ["kind"]);
			checkFlags(unit, place, ["owned"]);
			checkPrice(unit.price, `${place}.price`);
		});
	});
	checkList(data.pieces, "pieces", (one, field) => {
		if (!isObject(one)) wrong(field, "an object");
		checkNumbers(one, field, ["id", "reward"]);
		checkTexts(one, field, ["name"]);
		checkFlags(one, field, ["done"]);
		checkPriceOrNull(one.price, `${field}.price`);
		check(one.problem === null || isOneOf(REFUSALS, one.problem), `${field}.problem`, "a reason or null");
		checkList(one.pieces, `${field}.pieces`, (piece, place) => {
			if (!isObject(piece)) wrong(place, "an object");
			checkTexts(piece, place, ["name"]);
			checkNumbers(piece, place, ["count"]);
		});
	});
	checkKinds(data.kinds, "kinds", new Set());
	return data as unknown as Collections;
}

function checkChange(change: unknown, field: string) {
	if (!isObject(change)) wrong(field, "an object");
	switch (change.type) {
		case "added":
			if (change.after !== undefined) checkNumbers(change, field, ["after"]);
			return checkItem(change.item, `${field}.item`);
		case "removed": return checkRef(change.item, `${field}.item`);
		case "changed":
			checkRef(change.from, `${field}.from`);
			return checkItem(change.item, `${field}.item`);
		default: check(false, `${field}.type`, "\"added\", \"removed\" or \"changed\"");
	}
}

function checkLeft(left: unknown, field: string) {
	if (!isObject(left)) wrong(field, "an object");
	checkRef(left.item, `${field}.item`);
	checkNumbers(left, field, ["gold", "xp"]);
	if (left.piece === null) return;
	if (!isObject(left.piece)) wrong(`${field}.piece`, "an object or null");
	checkNumbers(left.piece, `${field}.piece`, ["collection", "place", "owned", "count"]);
	checkTexts(left.piece, `${field}.piece`, ["name", "of"]);
}

/** `known` is the one of the village, new kinds are added. */
export function checkResult(data: unknown, known: KnownKinds = new Set()): CommandResult {
	check(isObject(data), "the result", "an object");
	checkFlags(data, "", ["ok"]);
	if (data.ok) {
		checkNumbers(data, "", ["time"]);
		check(isObject(data.status), "status", "an object");
		checkStatus(data.status, "status");
		checkList(data.changes, "changes", checkChange);
		checkList(data.levels, "levels", checkLevelUp);
		checkList(data.goals, "goals", checkGoal);
		checkRewards(data.got, "got");
		checkList(data.drops, "drops", checkLeft);
		checkKinds(data.kinds, "kinds", known);
		const { status, changes, levels, got } = data as unknown as Extract<CommandResult, { ok: true }>;
		const items = changes.flatMap(change => change.type === "removed" ? [] : [change.item]);
		reportUnknown([...namedKinds(status, items), ...levels.flatMap(level => level.unlocked), ...kindsOfRewards(got)], known);
	} else {
		checkNullable(data, "", ["time"]);
		check(typeof data.reason === "string", "reason", "a text");
		check(data.resource === undefined || isOneOf(RESOURCES, data.resource), "resource", "a resource");
		if (!isOneOf(REFUSALS, data.reason)) {
			console.warn(`The server refused a command with the unknown reason "${data.reason}"`);
			return { ...data, reason: "notAllowed" } as unknown as CommandResult;
		}
	}
	return data as unknown as CommandResult;
}

/** null: made by another version of convert.py. Throws an Error that names the wrong field. */
export function checkAtlas(data: unknown): AtlasData | null {
	check(isObject(data), "the atlas", "an object");
	if (data.version !== ATLAS_VERSION) return null;
	const { kind, pages, states, groups, variants } = data;
	check(kind === "frames" || kind === "rig", "kind", "\"frames\" or \"rig\"");
	check(isPositive(data.fps), "fps", "a number above 0");
	check(Array.isArray(pages) && pages.every(page => typeof page === "string"), "pages", "a list of texts");
	check(Array.isArray(states) && states.length > 0, "states", "a list with content");

	const checkStates = (list: unknown[], field: string, isFrame: (frame: unknown) => boolean) => list.forEach((frames, i) => {
		check(Array.isArray(frames), `${field}[${i}]`, "a list");
		const wrong = frames.findIndex(frame => !isFrame(frame));
		check(wrong < 0, `${field}[${i}][${wrong}]`, "a frame");
	});

	if (kind === "rig") {
		checkStates(states, "states", isPair);
		check(Array.isArray(groups), "groups", "a list");
		groups.forEach((group: unknown, i) => {
			check(isPair(group) && group[0] <= group[1] && group[1] <= pages.length, `groups[${i}]`, "a range of pages");
		});
		const needed = Math.max(1, Math.ceil(states.length / DIRECTIONS) - CORE + 1);
		check(groups.length >= needed, "groups", `a list of ${needed} or more`);
	} else {
		const isFrame = (frame: unknown) => frame === null || Array.isArray(frame) && frame.length === 7 && frame.every(isNumber)
			&& isCount(frame[0]) && frame[0] < pages.length && isPositive(frame[3]) && isPositive(frame[4]);
		check(isPositive(data.scale), "scale", "a number above 0");
		checkStates(states, "states", isFrame);
		if (variants !== undefined) {
			check(Array.isArray(variants), "variants", "a list");
			variants.forEach((variant: unknown, i) => {
				check(Array.isArray(variant), `variants[${i}]`, "a list");
				// null: this variant does not have the orientation
				checkStates(variant.map((frames: unknown) => frames ?? []), `variants[${i}]`, isFrame);
			});
		}
	}
	return data as unknown as AtlasData;
}

/** The answer to "startIsland" */
export function checkStart(data: unknown, known: KnownKinds = new Set()): IslandStart {
	check(isObject(data), "the result", "an object");
	if (data.ok !== true) return checkResult(data, known) as Extract<CommandResult, { ok: false }>;
	checkNumbers(data, "", ["time"]);
	return { ok: true, time: data.time as number, village: checkVillage(data.village, known) };
}

export function checkNeighbors(data: unknown): Neighbors {
	check(isObject(data), "the answer", "an object");
	checkList(data.neighbors, "neighbors", (neighbor, field) => {
		if (!isObject(neighbor)) wrong(field, "an object");
		checkTexts(neighbor, field, ["id", "name", "picture"]);
		checkNumbers(neighbor, field, ["level", "xp"]);
		checkFlags(neighbor, field, ["assist"]);
	});
	return data as unknown as Neighbors;
}

export function checkRivals(data: unknown): Rivals {
	check(isObject(data), "the answer", "an object");
	checkList(data.rivals, "rivals", (rival, field) => {
		if (!isObject(rival)) wrong(field, "an object");
		checkTexts(rival, field, ["id", "name"]);
		checkNumbers(rival, field, ["level"]);
		checkNullable(rival, `${field}`, ["shield"]);
		if (!isOneOf(["save", "sandbox", "preset"], rival.type)) wrong(`${field}.type`, "a type");
	});
	checkNumbers(data, "", ["cost", "level"]);
	checkNullable(data, "", ["shield"]);
	checkList(data.army, "army", numbersIn(["kind", "count"]));
	checkList(data.attacks, "attacks", (attack, field) => {
		if (!isObject(attack)) wrong(field, "an object");
		checkTexts(attack, field, ["name"]);
		checkNumbers(attack, field, ["level", "time"]);
		checkFlags(attack, field, ["won"]);
		checkLoot(attack.lost, `${field}.lost`);
	});
	checkKinds(data.kinds, "kinds", new Set());
	return data as unknown as Rivals;
}

export function checkIslands(data: unknown): Islands {
	check(isObject(data), "the answer", "an object");
	for (const map of ["islands", "forge"]) checkList(data[map], map, (island, field) => {
		if (!isObject(island)) wrong(field, "an object");
		checkTexts(island, field, ["id", "name", "text"]);
		checkNumbers(island, field, ["x", "y", "stars", "level"]);
		checkFlags(island, field, ["locked", "playable"]);
		checkList(island.gold, `${field}.gold`, checkNumber);
		if (island.team !== null) numbersIn(["most", "gods"])(island.team, `${field}.team`);
	});
	checkList(data.army, "army", (entry, field) => {
		if (!isObject(entry)) wrong(field, "an object");
		checkNumbers(entry, field, ["kind", "count", "limit"]);
		checkFlags(entry, field, ["god"]);
	});
	checkKinds(data.kinds, "kinds", new Set());
	return data as unknown as Islands;
}
