import type { FrameData } from "../../src/render/types.ts";
import { describe, expect, test } from "vitest";
import { ACTION, IDLE, SPECIAL } from "../../src/render/budget.ts";
import { FrameStats } from "../../src/render/frameStats.ts";
import { buildingOffset, createLayout, frameAt } from "../../src/render/layout.ts";
import { frame, frames, PAGE_BYTES, rig } from "./fixtures.ts";

describe("frame atlas", () => {
	test("every animation has its own pages", () => {
		const { groups, animations } = createLayout(frames("a", [[0], [1, 2], [3], [4]]));
		expect(groups.map(group => [group.level, group.pages])).toEqual([[IDLE, [0]], [ACTION, [1, 2]], [ACTION, [3]], [SPECIAL, [4]]]);
		expect(groups[1]!.sizes).toEqual([PAGE_BYTES, PAGE_BYTES]);
		expect(animations.map(animation => animation.groups)).toEqual([[0], [1], [2], [3]]);
		expect(animations[1]!.states).toHaveLength(5);
	});

	test("a shared page is in one group that both animations need", () => {
		const { groups, animations } = createLayout(frames("a", [[0, 1], [1, 2]]));
		expect(groups.map(group => group.pages)).toEqual([[0, 1], [2]]);
		expect(animations[1]!.groups).toEqual([0, 1]);
		expect(animations[1]!.pages).toEqual([0, 1, 2]);
	});

	test("the looks of a building have their own pages", () => {
		// the second orientation has no picture for the first look
		const data = { ...frames("a", [[0], [1]], false), variants: [[[frame(2)], null], [[frame(3)], [frame(4)]]] };
		const { groups, animations } = createLayout(data);
		expect(animations.map(animation => animation.states.map(state => (state as FrameData[]).map(frame => frame![0])))).toEqual([[[0], [1]], [[2], [1]], [[3], [4]]]);
		expect(animations.map(animation => animation.pages)).toEqual([[0, 1], [2, 0, 1], [3, 4]].map(pages => expect.arrayContaining(pages)));
		expect(groups.map(group => group.pages)).toEqual([[0, 1], [2], [3, 4]]);
		expect(animations.every(animation => animation.base === data.states)).toBe(true);
	});

	test("animations without pictures and incomplete ones", () => {
		const data = { ...frames("a", [[0]]), states: [...frames("a", [[0]]).states, [null], [null]] };
		const { groups, animations } = createLayout(data);
		expect(groups[1]!.pages).toEqual([]);
		expect(animations[1]!.groups).toEqual([]);
		expect(animations[1]!.states).toHaveLength(2);
	});
});

describe("rig atlas", () => {
	const { groups, animations } = createLayout(rig("a", [[0, 2], [2, 3], [3, 3], [3, 5]], 6));

	test("idle, walk and attack share the first group, the others have one in addition", () => {
		expect(groups.map(group => [group.level, group.pages])).toEqual([[IDLE, [0, 1]], [SPECIAL, [2]], [SPECIAL, []], [SPECIAL, [3, 4]]]);
		expect(animations.map(animation => animation.groups)).toEqual([[0], [0], [0], [0, 1], [0, 2], [0, 3]]);
		expect(animations[5]!.pages).toEqual([0, 1, 3, 4]);	// order of the shader
	});

	test("vertices count once, for the first group", () => {
		expect(groups.map(group => group.vertices)).toEqual([600 * 4 * 28, 0, 0, 0]);	// 6 animations * 5 directions * 2 frames * 10 parts
	});
});

test("frames repeat", () => {
	expect([0, 0.5, 0.99, 1, 2.5].map(seconds => frameAt(seconds, 4, 4))).toEqual([0, 2, 3, 0, 2]);
	expect(frameAt(5, 24, 0)).toBe(0);
});

test("buildings are placed by their first picture", () => {
	expect(buildingOffset([null, [0, 5, 5, 100, 60, 10, 20], [0, 0, 0, 999, 999, 0, 0]], 0.5)).toEqual([-110, 27 - 160]);
	expect(buildingOffset([null], 1)).toEqual([0, 0]);
});

test("statistics of a second", () => {
	const stats = new FrameStats();
	stats.finish();
	expect(stats.fps).toBe(0);
	for (let i = 0; i < 95; i++) stats.add(10, 1);
	for (let i = 0; i < 5; i++) stats.add(50, 3);
	stats.finish();
	expect(stats.fps).toBeCloseTo(1000 / 12);
	expect(stats.slowest).toBe(50);
	expect(stats.cpu).toBeCloseTo(1.1);
	stats.add(20, 2);
	stats.finish();
	expect([stats.fps, stats.slowest, stats.cpu]).toEqual([50, 20, 2]);
});

test("buildings with many orientations, and buildings made of parts", () => {
	const stands = frames("a", [[0], [0]]);	// 10 states
	expect(createLayout(stands).animations).toHaveLength(2);
	const { animations } = createLayout(stands, false);
	expect(animations).toHaveLength(1);
	expect(animations[0]!.states).toHaveLength(10);
	expect(animations[0]!.base).toBe(stands.states);
	const parts = createLayout(rig("a", [[0, 2], [2, 3]], 4), false);
	expect(parts.animations).toHaveLength(1);
	expect(parts.animations[0]).toMatchObject({ groups: [0, 1], pages: [0, 1, 2], base: [] });
});
