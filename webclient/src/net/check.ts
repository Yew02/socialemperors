// Checks what the server sends, so that wrong data gives a clear message instead of a crash somewhere else.
import type { CatalogEntry, CommandResult, ItemData, LevelUp, Refusal, Resource, Status, VillageData } from "../game/types.ts";
import type { AtlasData } from "../render/types.ts";
import type { Player } from "./types.ts";

/** The same as VERSION in convert/convert.py. */
export const ATLAS_VERSION = 3;

const DIRECTIONS = 5;
const CORE = 3;	// animations that share the first group of pages, see pack_rig() in convert.py

const RESOURCES: readonly Resource[] = ["gold", "wood", "stone", "food", "cash"];
const CATEGORIES: readonly CatalogEntry["category"][] = ["houses", "resources", "village", "army", "defense", "decorations", "other"];
const ACCEPTS = ["workers", "units"];
const WINDOWS = ["market", "unitStorage"];
/** Without "offline": only the client says that. */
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

const isOneOf = (list: readonly string[], value: unknown) => typeof value === "string" && list.includes(value);

const isText = (value: unknown) => typeof value === "string";
const isFlag = (value: unknown) => typeof value === "boolean";
const isNullable = (value: unknown) => value === null || isNumber(value);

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
const checkFlags = (data: Fields, path: string, fields: readonly string[]) => checkFields(data, path, fields, isFlag, "true or false");

function checkList(list: unknown, field: string, checkOne: (one: unknown, field: string) => void): asserts list is unknown[] {
	check(Array.isArray(list), field, "a list");
	for (let i = 0; i < list.length; i++) checkOne(list[i], `${field}[${i}]`);
}

const checkNumber = (value: unknown, field: string) => check(isNumber(value), field, "a number");
const checkText = (value: unknown, field: string) => check(isText(value), field, "a text");

function checkPrice(price: unknown, field: string): asserts price is Fields {
	if (!isObject(price)) wrong(field, "an object");
	if (!isOneOf(RESOURCES, price.resource)) wrong(`${field}.resource`, "a resource");
	checkNumbers(price, field, ["amount"]);
}

function checkKind(kind: unknown, field: string): asserts kind is Fields {
	if (!isObject(kind)) wrong(field, "an object");
	checkTexts(kind, field, ["name", "image"]);
	checkFlags(kind, field, ["unit", "worker", "harvest"]);
	checkNumbers(kind, field, ["width", "height", "orientations", "velocity", "life", "attack"]);
	if (kind.sell !== null) checkPrice(kind.sell, `${field}.sell`);
	if (kind.collect !== null) {
		checkPrice(kind.collect, `${field}.collect`);
		checkNumbers(kind.collect, `${field}.collect`, ["seconds"]);
	}
	check(kind.accepts === null || isOneOf(ACCEPTS, kind.accepts), `${field}.accepts`, "\"workers\", \"units\" or null");
	check(kind.window === null || isOneOf(WINDOWS, kind.window), `${field}.window`, "\"market\", \"unitStorage\" or null");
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

function checkActivity(activity: unknown, field: string) {
	if (!isObject(activity)) wrong(field, "an object");
	const { hours, helpers, training } = activity;
	checkList(activity.inside, `${field}.inside`, checkNumber);
	checkNumbers(activity, field, ["capacity"]);
	checkNullable(activity, field, ["amount"]);
	if (hours !== null) {
		checkList(hours, `${field}.hours`, (choice, path) => {
			if (!isObject(choice)) wrong(path, "an object");
			checkNumbers(choice, path, ["choice", "seconds", "amount"]);
		});
	}
	if (helpers !== null) {
		if (!isObject(helpers)) wrong(`${field}.helpers`, "an object");
		checkList(helpers.names, `${field}.helpers.names`, checkText);
		checkNumbers(helpers, `${field}.helpers`, ["hired"]);
		checkPrice(helpers.price, `${field}.helpers.price`);
	}
	if (training !== null) {
		if (!isObject(training)) wrong(`${field}.training`, "an object");
		checkNumbers(training, `${field}.training`, ["kind", "count", "started", "ready"]);
		checkPrice(training.speedUp, `${field}.training.speedUp`);
	}
}

function checkItem(item: unknown, field: string) {
	checkRef(item, field);
	checkNumbers(item, field, ["orientation"]);
	checkNullable(item, field, ["ready"]);
	checkFlags(item, field, ["own"]);
	if (item.activity !== null) checkActivity(item.activity, `${field}.activity`);
}

function checkStored(stored: unknown, field: string) {
	if (!isObject(stored)) wrong(field, "an object");
	checkNumbers(stored, field, ["kind", "count"]);
	if (stored.sell !== null) checkPrice(stored.sell, `${field}.sell`);
}

/** The part of Status that commands change. `path`: "" or where it is. */
function checkStatus(status: Fields, path: string) {
	const prefix = path && `${path}.`;
	const { resources, population, training, unitStorage, landOffer, market } = status;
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
}

function checkLevelUp(level: unknown, field: string) {
	if (!isObject(level)) wrong(field, "an object");
	checkNumbers(level, field, ["level"]);
	checkTexts(level, field, ["name"]);
	if (level.reward !== null) checkPrice(level.reward, `${field}.reward`);
	checkList(level.unlocked, `${field}.unlocked`, checkNumber);
}

/** Kinds that are named besides those of the items, which can be unknown. Only for checked data. */
function* namedKinds(status: Omit<Status, "player" | "readOnly">, items: Iterable<ItemData>, levels: readonly LevelUp[] = []) {
	yield* Object.keys(status.training);
	for (const { kind } of status.storage) yield kind;
	for (const { kind } of status.unitStorage?.units ?? []) yield kind;
	for (const { activity } of items) {
		if (!activity) continue;
		yield* activity.inside;
		if (activity.training) yield activity.training.kind;
	}
	for (const { unlocked } of levels) yield* unlocked;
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

export function checkPlayers(data: unknown): Player[] {
	check(isObject(data), "the answer", "an object");
	checkList(data.players, "players", (player, field) => {
		if (!isObject(player)) wrong(field, "an object");
		checkTexts(player, field, ["id", "name"]);
		checkNumbers(player, field, ["level"]);
	});
	return data.players as Player[];
}

export function checkCatalog(data: unknown): CatalogEntry[] {
	check(isObject(data), "the answer", "an object");
	checkList(data.entries, "entries", (entry, field) => {
		if (!isObject(entry)) wrong(field, "an object");
		checkKind(entry.kind, `${field}.kind`);
		checkNumbers(entry.kind, `${field}.kind`, ["id"]);
		checkPrice(entry.price, `${field}.price`);
		checkNumbers(entry, field, ["level"]);
		if (!isOneOf(CATEGORIES, entry.category)) wrong(`${field}.category`, "a category");
		checkNullable(entry, field, ["left"]);
	});
	return data.entries as CatalogEntry[];
}

function checkChange(change: unknown, field: string) {
	if (!isObject(change)) wrong(field, "an object");
	switch (change.type) {
		case "added": return checkItem(change.item, `${field}.item`);
		case "removed": return checkRef(change.item, `${field}.item`);
		case "changed":
			checkRef(change.from, `${field}.from`);
			return checkItem(change.item, `${field}.item`);
		default: check(false, `${field}.type`, "\"added\", \"removed\" or \"changed\"");
	}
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
		checkKinds(data.kinds, "kinds", known);
		const { status, changes, levels } = data as unknown as Extract<CommandResult, { ok: true }>;
		reportUnknown(namedKinds(status, changes.flatMap(change => change.type === "removed" ? [] : [change.item]), levels), known);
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
