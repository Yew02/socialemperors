import { describe, expect, test } from "vitest";
import { ACTION, Budget, IDLE, NEAR, NEEDED, READY, SPECIAL } from "../../src/render/budget.ts";
import type { Entry, Rank } from "../../src/render/budget.ts";

interface Named extends Entry { name: string }

function create(limit: number, ...entries: [name: string, rank: Rank, bytes: number, used?: number][]) {
	const budget = new Budget<Named>(limit);
	const all = new Map(entries.map(([name, rank, bytes, used = 0]) => [name, { name, rank, bytes, used }]));
	for (const entry of all.values()) budget.add(entry);
	return { budget, all, released: () => budget.excess().map(entry => entry.name) };
}

describe("excess", () => {
	test("nothing is released up to the limit", () => {
		expect(create(100, ["a", SPECIAL, 60], ["b", IDLE, 40]).released()).toEqual([]);
	});

	test("releases in the order of the ranks, not of the last use", () => {
		const { released } = create(0, ["near", NEAR, 1, 1], ["ready", READY, 1, 2], ["idle", IDLE, 1, 3], ["action", ACTION, 1, 4], ["special", SPECIAL, 1, 5]);
		expect(released()).toEqual(["special", "action", "idle", "ready", "near"]);
	});

	test("least recently used first within a rank", () => {
		expect(create(0, ["b", IDLE, 1, 20], ["a", IDLE, 1, 10], ["c", IDLE, 1, 30]).released()).toEqual(["a", "b", "c"]);
	});

	test("only as much as necessary", () => {
		expect(create(100, ["a", IDLE, 30, 1], ["b", IDLE, 30, 2], ["c", IDLE, 80, 3]).released()).toEqual(["a", "b"]);
	});

	test("what is on the screen is never released", () => {
		expect(create(100, ["a", NEEDED, 500], ["b", NEEDED, 500]).released()).toEqual([]);
		expect(create(100, ["a", NEEDED, 500], ["b", IDLE, 1]).released()).toEqual(["b"]);
	});

	test("things without memory are not released", () => {
		expect(create(1, ["a", IDLE, 0], ["b", IDLE, 2]).released()).toEqual(["b"]);
	});

	test("a lower limit takes effect", () => {
		const { budget, released } = create(100, ["a", IDLE, 50]);
		budget.limit = 40;
		expect(released()).toEqual(["a"]);
	});
});

describe("allows", () => {
	test("what is on the screen is always loaded", () => {
		expect(create(10, ["a", NEEDED, 100]).budget.allows(100, NEEDED)).toBe(true);
	});

	test("up to the limit", () => {
		const { budget } = create(100, ["a", NEEDED, 60]);
		expect(budget.allows(40, READY)).toBe(true);
		expect(budget.allows(41, READY)).toBe(false);
	});

	test("may replace only what has a lower rank", () => {
		const { budget } = create(100, ["idle", IDLE, 50], ["ready", READY, 50]);
		expect(budget.allows(50, READY)).toBe(true);
		expect(budget.allows(51, READY)).toBe(false);
		expect(budget.allows(100, NEAR)).toBe(true);
	});

	test("what was just released does not fit again", () => {
		const { budget, all, released } = create(100, ["screen", NEEDED, 70], ["a", NEAR, 20, 1], ["b", NEAR, 20, 2]);
		expect(released()).toEqual(["a"]);
		budget.remove(all.get("a")!);
		expect(budget.allows(20, NEAR)).toBe(false);
		expect(released()).toEqual([]);
	});
});

test("counts bytes through add, resize, remove and changed ranks", () => {
	const { budget, all } = create(100, ["a", IDLE, 10], ["b", IDLE, 20]);
	const a = all.get("a")!, b = all.get("b")!;
	budget.add(a);	// a second time
	expect(budget.used).toBe(30);
	budget.resize(a, 40);
	expect([budget.used, a.bytes]).toEqual([60, 40]);
	b.rank = NEEDED;
	budget.count();
	expect(budget.allows(80, READY)).toBe(true);
	expect(budget.allows(81, READY)).toBe(false);
	budget.remove(a);
	budget.remove(a);
	expect(budget.used).toBe(20);
	budget.resize(a, 7);	// not part of it any more
	expect([budget.used, a.bytes]).toEqual([20, 7]);
});
