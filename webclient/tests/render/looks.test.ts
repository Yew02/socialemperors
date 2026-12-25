import { expect, test } from "vitest";
import { lookOf, lookVariants } from "../../src/render/looks.ts";
import { chooseFrames } from "../../src/render/miniatures.ts";
import { Shelves } from "../../src/render/shelves.ts";
import type { Kind } from "../../src/game/types.ts";
import { makeActivity, makeKind } from "./fixtures.ts";

const look = (variants: number, inside: number[], capacity: number, ready: number | null = null, kind: Partial<Kind> = { accepts: "workers" }) =>
	lookOf({ kind: makeKind(kind), ready, activity: makeActivity({ inside, capacity }) }, variants, 100);

test("fields: a man or a woman works, until it is ready", () => {
	const looks = lookVariants(44);
	expect(looks.map(list => [list[0], list.length])).toEqual([[0, 20], [20, 22], [42, 1], [43, 1]]);
	expect([look(44, [], 1), look(44, [500], 1, 200), look(44, [580], 1), look(44, [501], 1, 200)]).toEqual([0, 1, 1, 2]);
	expect([look(44, [500], 1, 100), look(44, [501], 1, 50)]).toEqual([3, 4]);
});

test("ranches: one more animal for everybody inside", () => {
	const ranch = { accepts: [30, 31] };
	expect([0, 1, 6, 7].map(count => look(6, Array(count).fill(30), 6, null, ranch))).toEqual([0, 1, 6, 6]);
	expect(look(10, [30, 31], 6, null, ranch)).toBe(2);
	expect([look(0, [30], 1, null, ranch), look(44, [30], 1, null, ranch), look(6, [30], 6)]).toEqual([0, 0, 0]);
});

test("others do not change, but are half built while helpers are missing", () => {
	expect([look(1, [500], 2), look(39, [500, 500], 2), look(0, [500], 1), look(6, [500], 4, null, { harvest: true })]).toEqual([0, 0, 0, 0]);
	expect(lookVariants(39)).toEqual([]);
	const helpers = { names: ["a"], hired: 0, price: { resource: "cash", amount: 1 } } as const, kind = makeKind();
	expect(lookOf({ kind, ready: null, activity: makeActivity({ helpers }) }, 1, 0)).toBe(1);
	expect(lookOf({ kind, ready: null, activity: null }, 44, 0)).toBe(0);
});

test("frames of small pictures", () => {
	expect(chooseFrames(1, 6)).toEqual([0]);
	expect(chooseFrames(4, 6)).toEqual([0, 1, 2, 3]);
	expect(chooseFrames(60, 6)).toEqual([0, 8, 20, 28, 40, 48]);	// only every 4th has an exact area
	expect(chooseFrames(0, 6)).toEqual([]);
});

test("rectangles do not overlap and stay on the page", () => {
	const shelves = new Shelves(200, 200), placed: number[][] = [];
	for (let i = 0; i < 200; i++) {
		const width = 10 + i * 7 % 40, height = 10 + i * 13 % 50, spot = shelves.add(width, height);
		if (!spot) continue;
		expect(spot.x + width <= 200 && spot.y + height <= 200).toBe(true);
		for (const [x, y, w, h] of placed as [number, number, number, number][]) {
			expect(spot.x >= x + w || spot.x + width <= x || spot.y >= y + h || spot.y + height <= y).toBe(true);
		}
		placed.push([spot.x, spot.y, width, height]);
	}
	expect(placed.reduce((sum, [, , w, h]) => sum + w! * h!, 0)).toBeGreaterThan(200 * 200 * 0.6);
	expect(new Shelves(10, 10).add(11, 5)).toBeNull();
});
