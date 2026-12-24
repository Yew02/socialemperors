// Checks what the server sends, so that wrong data gives a clear message instead of a crash somewhere else.
import type { VillageData } from "../game/types.ts";
import type { AtlasData } from "../render/types.ts";

/** The same as VERSION in convert/convert.py. */
export const ATLAS_VERSION = 3;

const DIRECTIONS = 5;
const CORE = 3;	// animations that share the first group of pages, see pack_rig() in convert.py

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => Number.isFinite(value);
const isPositive = (value: unknown): value is number => isNumber(value) && value > 0;
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const isPair = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2 && value.every(isCount);

function check(correct: boolean, field: string, expected: string): asserts correct {
	if (!correct) throw new Error(`${field} is not ${expected}`);
}

/** Throws an Error that names the wrong field. */
export function checkVillage(data: unknown): VillageData {
	check(isObject(data), "the village", "an object");
	check(isNumber(data.level), "level", "a number");
	check(Array.isArray(data.items), "items", "a list");
	data.items.forEach((item: unknown, i) => {
		check(Array.isArray(item) && item.length === 4 && item.every(isNumber), `items[${i}]`, "a list of 4 numbers");
	});
	check(isObject(data.kinds), "kinds", "an object");
	for (const [id, kind] of Object.entries(data.kinds)) {
		check(isObject(kind), `kinds.${id}`, "an object");
		for (const field of ["name", "image"]) check(typeof kind[field] === "string", `kinds.${id}.${field}`, "a text");
		check(typeof kind.unit === "boolean", `kinds.${id}.unit`, "true or false");
		for (const field of ["width", "height", "velocity"]) check(isNumber(kind[field]), `kinds.${id}.${field}`, "a number");
	}
	return data as unknown as VillageData;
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
