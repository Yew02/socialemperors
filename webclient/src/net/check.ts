// Checks what the server sends, so that wrong data gives a clear message instead of a crash somewhere else.
import type { CatalogEntry, CommandResult, Refusal, Resource, VillageData } from "../game/types.ts";
import type { AtlasData } from "../render/types.ts";
import type { Player } from "./types.ts";

/** The same as VERSION in convert/convert.py. */
export const ATLAS_VERSION = 3;

const DIRECTIONS = 5;
const CORE = 3;	// animations that share the first group of pages, see pack_rig() in convert.py

const RESOURCES: readonly Resource[] = ["gold", "wood", "stone", "food", "cash"];
const CATEGORIES: readonly CatalogEntry["category"][] = ["houses", "resources", "village", "army", "defense", "decorations", "other"];
/** Without "offline": only the client says that. */
const REFUSALS: readonly Refusal[] = ["notFound", "occupied", "outside", "notEnough", "notReady", "level", "limit", "notAllowed", "takenOver", "readOnly"];

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => Number.isFinite(value);
const isPositive = (value: unknown): value is number => isNumber(value) && value > 0;
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const isPair = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2 && value.every(isCount);

function check(correct: boolean, field: string, expected: string): asserts correct {
	if (!correct) throw new Error(`${field} is not ${expected}`);
}

const isOneOf = (list: readonly string[], value: unknown) => typeof value === "string" && list.includes(value);

function checkNumbers(data: Fields, path: string, fields: readonly string[]) {
	for (const field of fields) check(isNumber(data[field]), path + field, "a number");
}

function checkTexts(data: Fields, path: string, fields: readonly string[]) {
	for (const field of fields) check(typeof data[field] === "string", path + field, "a text");
}

function checkPrice(price: unknown, field: string): asserts price is Fields {
	check(isObject(price), field, "an object");
	check(isOneOf(RESOURCES, price.resource), `${field}.resource`, "a resource");
	checkNumbers(price, `${field}.`, ["amount"]);
}

function checkKind(kind: unknown, field: string): asserts kind is Fields {
	check(isObject(kind), field, "an object");
	checkTexts(kind, `${field}.`, ["name", "image"]);
	check(typeof kind.unit === "boolean", `${field}.unit`, "true or false");
	checkNumbers(kind, `${field}.`, ["width", "height", "orientations", "velocity", "life", "attack"]);
	if (kind.sell !== null) checkPrice(kind.sell, `${field}.sell`);
	if (kind.collect !== null) {
		checkPrice(kind.collect, `${field}.collect`);
		checkNumbers(kind.collect, `${field}.collect.`, ["seconds"]);
	}
}

function checkKinds(kinds: unknown, field: string) {
	check(isObject(kinds), field, "an object");
	for (const [id, kind] of Object.entries(kinds)) checkKind(kind, `${field}.${id}`);
}

function checkRef(item: unknown, field: string): asserts item is Fields {
	check(isObject(item), field, "an object");
	checkNumbers(item, `${field}.`, ["kind", "x", "y"]);
}

function checkItem(item: unknown, field: string) {
	checkRef(item, field);
	checkNumbers(item, `${field}.`, ["orientation"]);
	check(item.ready === null || isNumber(item.ready), `${field}.ready`, "a number or null");
	check(typeof item.own === "boolean", `${field}.own`, "true or false");
}

/** The part of Status that commands change. `path` is "" or ends with a dot. */
function checkProgress(status: Fields, path: string) {
	checkNumbers(status, path, ["level", "xp"]);
	check(isNumber(status.levelStart), `${path}levelStart`, "a number");
	check(status.nextLevel === null || isNumber(status.nextLevel), `${path}nextLevel`, "a number or null");
	check(isObject(status.resources), `${path}resources`, "an object");
	checkNumbers(status.resources, `${path}resources.`, RESOURCES);
}

// All of these throw an Error that names the wrong field.

export function checkVillage(data: unknown): VillageData {
	check(isObject(data), "the village", "an object");
	const { player, readOnly, land, items, kinds } = data;
	check(typeof readOnly === "boolean", "readOnly", "true or false");
	if (player !== null || !readOnly) {	// commands need the player
		check(isObject(player), "player", "an object");
		checkTexts(player, "player.", ["id", "name"]);
	}
	checkProgress(data, "");
	checkNumbers(data, "", ["time"]);
	check(Array.isArray(land), "land", "a list");
	land.forEach((rect: unknown, i) => {
		check(isObject(rect), `land[${i}]`, "an object");
		checkNumbers(rect, `land[${i}].`, ["x", "y", "width", "height"]);
	});
	check(Array.isArray(items), "items", "a list");
	items.forEach((item: unknown, i) => checkItem(item, `items[${i}]`));
	checkKinds(kinds, "kinds");
	return data as unknown as VillageData;
}

export function checkOpened(data: unknown): { session: string; village: VillageData } {
	check(isObject(data), "the answer", "an object");
	const village = checkVillage(data.village);
	if (village.readOnly) return { session: "", village };	// a server without commands needs no session
	check(typeof data.session === "string" && data.session !== "", "session", "a text with content");
	return { session: data.session, village };
}

export function checkPlayers(data: unknown): Player[] {
	check(isObject(data), "the answer", "an object");
	check(Array.isArray(data.players), "players", "a list");
	data.players.forEach((player: unknown, i) => {
		check(isObject(player), `players[${i}]`, "an object");
		checkTexts(player, `players[${i}].`, ["id", "name"]);
		checkNumbers(player, `players[${i}].`, ["level"]);
	});
	return data.players as Player[];
}

export function checkCatalog(data: unknown): CatalogEntry[] {
	check(isObject(data), "the answer", "an object");
	check(Array.isArray(data.entries), "entries", "a list");
	data.entries.forEach((entry: unknown, i) => {
		const field = `entries[${i}]`;
		check(isObject(entry), field, "an object");
		checkKind(entry.kind, `${field}.kind`);
		checkNumbers(entry.kind, `${field}.kind.`, ["id"]);
		checkPrice(entry.price, `${field}.price`);
		checkNumbers(entry, `${field}.`, ["level"]);
		check(isOneOf(CATEGORIES, entry.category), `${field}.category`, "a category");
		check(entry.left === null || isNumber(entry.left), `${field}.left`, "a number or null");
	});
	return data.entries as CatalogEntry[];
}

function checkChange(change: unknown, field: string) {
	check(isObject(change), field, "an object");
	switch (change.type) {
		case "added": return checkItem(change.item, `${field}.item`);
		case "removed": return checkRef(change.item, `${field}.item`);
		case "changed":
			checkRef(change.from, `${field}.from`);
			return checkItem(change.item, `${field}.item`);
		default: check(false, `${field}.type`, "\"added\", \"removed\" or \"changed\"");
	}
}

export function checkResult(data: unknown): CommandResult {
	check(isObject(data), "the result", "an object");
	check(typeof data.ok === "boolean", "ok", "true or false");
	if (data.ok) {
		checkNumbers(data, "", ["time"]);
		check(isObject(data.status), "status", "an object");
		checkProgress(data.status, "status.");
		check(Array.isArray(data.changes), "changes", "a list");
		data.changes.forEach((change: unknown, i) => checkChange(change, `changes[${i}]`));
		checkKinds(data.kinds, "kinds");
	} else {
		check(data.time === null || isNumber(data.time), "time", "a number or null");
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
