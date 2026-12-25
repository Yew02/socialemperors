import { expect, test } from "vitest";
import { sizeAt } from "../../src/render/destination.ts";

test("the arrow grows and shrinks twice in 17 frames, and is gone after two rounds", () => {
	const frame = 17 / 30 / 4;
	expect([0, 1, 2, 3, 4, 5].map(n => Math.round(sizeAt(n * frame + 1e-9)! * 100) / 100)).toEqual([1, 1.3, 1, 1.3, 1, 1.3]);
	expect(sizeAt(8 * frame)).toBeNull();
	expect(sizeAt(Infinity)).toBeNull();
});
