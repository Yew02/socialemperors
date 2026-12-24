import { describe, expect, test } from "vitest";
import { STRIDE } from "../../src/render/layout.ts";
import { AlphaMask, hitsFrame, pickFront, RigShape } from "../../src/render/picking.ts";
import type { RigData } from "../../src/render/types.ts";
import type { Candidate } from "../../src/render/picking.ts";

/** 4 x 4 squares of 8 pixels, only the ones of the list are solid. */
function mask(...solid: number[]) {
	const alpha = new Uint8Array(16);
	for (const i of solid) alpha[i] = 255;
	return new AlphaMask(4, 4, 8, alpha);
}

test("a mask", () => {
	const page = mask(5);
	expect([page.solid(8, 8), page.solid(15.9, 15.9), page.solid(16, 8), page.solid(7, 8)]).toEqual([true, true, false, false]);
	expect([page.solid(-1, 8), page.solid(40, 8), page.solid(8, 40)]).toEqual([false, false, false]);
	expect(new AlphaMask(1, 1, 8, new Uint8Array([60])).solid(1, 1)).toBe(false);	// a shadow
});

test("a frame: scale, offset and place on the page", () => {
	const frame = [0, 8, 8, 16, 16, -8, -16] as const;	// only its first quarter is solid
	const hits = (x: number, y: number) => hitsFrame(frame, 2, mask(5), x, y);
	expect([hits(-4, -8), hits(-0.5, -4.5), hits(0.5, -8), hits(-4.5, -8), hits(-4, -3)]).toEqual([true, true, false, false, false]);
	expect(hitsFrame(frame, 2, null, 3, -1)).toBe(true);	// no mask: the whole rectangle
	expect(hitsFrame(null, 1, null, 0, 0)).toBe(false);
});

describe("rigs", () => {
	interface Part { corners: number[]; page?: number; alpha?: number; add?: number; blend?: number }
	/** Always the whole page. The format is the one of convert.py: position, texture, multiply, add, page, blend mode. */
	function pack(parts: Part[]) {
		const data = new ArrayBuffer(parts.length * 4 * STRIDE), view = new DataView(data), uv = [0, 0, 1, 0, 1, 1, 0, 1];
		parts.forEach(({ corners, page = 0, alpha = 255, add = 0, blend = 0 }, part) => {
			for (let i = 0; i < 4; i++) {
				const at = (part * 4 + i) * STRIDE;
				[corners[i * 2]!, corners[i * 2 + 1]!, uv[i * 2]!, uv[i * 2 + 1]!].forEach((value, n) => view.setFloat32(at + n * 4, value, true));
				view.setUint8(at + 19, alpha);
				view.setUint8(at + 23, add);
				view.setUint8(at + 24, page);
				view.setUint8(at + 25, blend);
			}
		});
		return data;
	}
	function read(states: RigData["states"], parts: Part[]) {
		const shape = new RigShape(), data = pack(parts);
		for (let i = 1; i < states.length; i++) expect(shape.read(states, data, () => false)).toBe(false);	// one state each time
		expect(shape.read(states, data, () => false)).toBe(true);
		return shape;
	}
	const SQUARE = [0, 0, 32, 0, 32, 32, 0, 32], TURNED = [0, 0, 0, 32, -32, 32, -32, 0];

	test("the parts are tested with their page", () => {
		const shape = read([[[0, 2]]], [{ corners: SQUARE }, { corners: TURNED, page: 1 }]);
		const hits = (x: number, y: number) => shape.hits(0, 0, [mask(1), mask(1)], x, y);
		expect([hits(12, 4), hits(4, 4), hits(12, 12)]).toEqual([true, false, false]);
		expect([hits(-4, 12), hits(-12, 4), hits(-100, 12)]).toEqual([true, false, false]);
		expect(shape.hits(0, 0, [null, null], 30, 30)).toBe(true);
	});

	test("light and invisible parts can not be clicked", () => {
		const shape = read([[[0, 3]]], [{ corners: SQUARE, blend: 1 }, { corners: SQUARE, alpha: 20 }, { corners: [100, 0, 132, 0, 132, 32, 100, 32] }]);
		expect(shape.hits(0, 0, [null], 5, 5)).toBe(false);
		expect(shape.hits(0, 0, [null], 105, 5)).toBe(true);
	});

	test("every frame finds the kept one before it", () => {
		const parts = Array.from({ length: 6 }, (_, i) => ({ corners: SQUARE.map((value, n) => value + (n % 2 ? 0 : i * 100)) }));
		const shape = read([[[0, 1], [1, 1], [2, 1], [3, 1], [4, 1]], [[5, 1]]], parts);
		expect([0, 3, 4].map(frame => shape.hits(0, frame, [null], 5, 5))).toEqual([true, true, false]);
		expect(shape.hits(0, 4, [null], 405, 5)).toBe(true);
		expect(shape.hits(1, 0, [null], 505, 5)).toBe(true);
		expect(shape.hits(1, 4, [null], 505, 5)).toBe(false);
		expect(shape.hits(7, 0, [null], 5, 5)).toBe(false);
	});
});

describe("what is in front", () => {
	const thing = (depth: number, unit: boolean, left: number, right: number): Candidate => ({ depth, unit, hit: x => x >= left && x <= right });
	const pick = (x: number, ...things: Candidate[]) => things.indexOf(pickFront(things, x, 0, 8)!);

	test("the largest depth, the later one if equal", () => {
		expect(pick(5, thing(2, false, 0, 10), thing(1, false, 0, 10))).toBe(0);
		expect(pick(5, thing(1, false, 0, 10), thing(1, false, 0, 10))).toBe(1);
		expect(pick(50, thing(1, false, 0, 10))).toBe(-1);
	});

	test("a unit that is missed by a little", () => {
		const unit = thing(5, true, 0, 10);
		expect([17, 19].map(x => pick(x, unit))).toEqual([0, -1]);
		expect(pick(15, unit, thing(4, false, 0, 100))).toBe(0);	// before the building behind it
		expect(pick(15, unit, thing(6, false, 0, 100))).toBe(1);	// but not through one in front
		expect(pick(15, unit, thing(4, true, 12, 20))).toBe(1);	// one that is really hit is better
	});
});
