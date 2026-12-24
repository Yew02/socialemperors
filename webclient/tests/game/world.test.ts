import { describe, expect, test, vi } from "vitest";
import { createWorld } from "../../src/game/world.ts";
import { all, connected, HOUSE, item, kind, KINDS, seeded, SOLDIER, TIME, village } from "./helpers.ts";
import type { GameEvent, Thing } from "../../src/game/types.ts";
import type { Item } from "./helpers.ts";

const speed = (velocity: number) => ({ velocity });

/** Repeats these numbers. */
function sequence(...values: number[]) {
	let i = 0;
	return () => values[i++ % values.length]!;
}

/** The random number that gives a target this far away. */
const offset = (tiles: number) => (tiles + 6) / 12;

function walker(random: () => number, x = 50, y = 50, velocity = 10) {
	const world = createWorld(village([[SOLDIER, x, y, 0]], { kinds: { [SOLDIER]: kind(true, 1, speed(velocity)) } }), { random });
	world.dispatch({ type: "animate", animation: 1 });
	return { world, unit: all(world)[0]! };
}

describe("creating", () => {
	test("things keep the order of the save, unknown kinds are skipped", () => {
		const world = createWorld(village([[SOLDIER, 5, 6, 1], [99, 1, 1, 0], [HOUSE, 20, 30, 1], [HOUSE, 40, 41, 0]]));
		expect(world.size).toBe(100);
		expect(world.status.level).toBe(7);
		expect(all(world)).toMatchObject([
			{ kind: { id: SOLDIER }, x: 5, y: 6, orientation: 1, direction: 3, mirrored: false, animation: 0 },
			{ kind: { id: HOUSE }, x: 20, y: 30, orientation: 1, direction: 1, mirrored: false, animation: 0 },
			{ kind: { id: HOUSE }, x: 40, y: 41, orientation: 0, direction: 0, mirrored: false, animation: 0 },
		]);
		for (const [id, thing] of world.things) expect(thing.id).toBe(id);
	});

	test("an empty village works", () => {
		const world = createWorld(village([], { kinds: {} }));
		world.dispatch({ type: "animate", animation: 1 });
		world.dispatch({ type: "addUnits", count: 50 });
		world.update(0.1);
		expect(world.things.size).toBe(0);
	});
});

describe("the village", () => {
	test("has the state of the server", () => {
		const data = village([[HOUSE, 20, 20, 0, 1234]], { land: [{ x: 5, y: 5, width: 20, height: 20 }] });
		const world = createWorld(data);
		expect(world.land).toEqual(data.land);
		expect(world.status).toMatchObject({ player: { id: "1" }, readOnly: false, xp: 50, levelStart: 20, nextLevel: 100, resources: { gold: 100 } });
		expect(all(world)[0]!.ready).toBe(1234);
		expect(world.placement).toBeNull();
		expect(world.selection.size).toBe(0);
	});

	test("the clock is that of the server and goes on", async () => {
		const { world, wait, order, accept } = connected([[SOLDIER, 5, 5]]);
		expect(world.time()).toBe(TIME);
		wait(7);
		expect(world.time()).toBe(TIME + 7);
		order([1], 6, 6);
		await accept([], {}, { time: 5000 });
		expect(world.time()).toBe(5000);
		wait(1.5);
		expect(world.time()).toBe(5001.5);
	});

	test("a changed status is told once, new kinds can be used", async () => {
		const { world, order, accept, events } = connected([[SOLDIER, 5, 5]]);
		order([1], 6, 6);
		events.length = 0;
		await accept([{ type: "added", item: item([50, 30, 30]) }, { type: "added", item: item([51, 40, 40]) }],
			{ level: 8, xp: 120, levelStart: 100, nextLevel: 200 }, { kinds: { 50: kind(false, 2) } });
		expect(world.status).toMatchObject({ level: 8, xp: 120, levelStart: 100, nextLevel: 200, player: { id: "1" } });
		expect(events.map(event => event.type)).toEqual(["status", "added"]);
		expect(all(world)[1]).toMatchObject({ kind: { id: 50, width: 2 }, x: 30, y: 30 });

		order([1], 9, 9);
		events.length = 0;
		await accept([]);
		expect(events).toEqual([]);
	});

	test("overlapping buildings and things outside of the map or land break nothing", () => {
		const world = createWorld(village([[HOUSE, 20, 20], [HOUSE, 21, 20], [HOUSE, 0, 0], [HOUSE, 101, 101], [HOUSE, -30, 500], [SOLDIER, -4, 120]],
			{ land: [{ x: -5, y: 90, width: 300, height: 300 }] }));
		world.dispatch({ type: "select", ids: [6] });
		world.dispatch({ type: "walk", x: 3, y: 95 });
		for (let i = 0; i < 100; i++) world.update(0.5);
		expect(all(world)[5]).toMatchObject({ x: 3, y: 95 });
	});
});

describe("animate", () => {
	test("changes all units, also those added later, but no buildings", () => {
		const world = createWorld(village([[HOUSE, 20, 20, 1], [SOLDIER, 5, 5, 0]]));
		world.dispatch({ type: "animate", animation: 2 });
		world.dispatch({ type: "addUnits", count: 1 });
		expect(all(world).map(thing => thing.animation)).toEqual([0, 2, 2]);
	});

	test("units only move while walking and buildings never", () => {
		const world = createWorld(village([[HOUSE, 20, 20, 1], [SOLDIER, 50, 50, 0]]), { random: seeded(1) });
		const [house, soldier] = all(world) as [Thing, Thing];
		world.update(0.1);
		expect(soldier).toMatchObject({ x: 50, y: 50 });

		world.dispatch({ type: "animate", animation: 1 });
		world.update(0.1);
		const { x, y, direction } = soldier;
		expect([x, y]).not.toEqual([50, 50]);

		world.dispatch({ type: "animate", animation: 2 });
		world.update(0.1);
		expect(soldier).toMatchObject({ x, y, direction });
		expect(house).toMatchObject({ x: 20, y: 20, direction: 1, animation: 0 });
	});
});

describe("addUnits", () => {
	const kinds = {
		1: kind(false, 9), 2: kind(true, 1), 3: kind(true, 4), 4: kind(true, 2),
		5: kind(true, 3), 6: kind(true, 2), 7: kind(true, 2),
	};

	test("cycles over the 4 largest kinds of units", () => {
		const world = createWorld(village([], { kinds }));
		world.dispatch({ type: "addUnits", count: 6 });
		expect(all(world).map(thing => thing.kind.id)).toEqual([3, 5, 4, 6, 3, 5]);
	});

	test("uses what there is when the village has fewer kinds", () => {
		const world = createWorld(village([], { kinds: { [SOLDIER]: KINDS[SOLDIER]! } }));
		world.dispatch({ type: "addUnits", count: 3 });
		expect(all(world).map(thing => thing.kind.id)).toEqual([SOLDIER, SOLDIER, SOLDIER]);
	});

	test("does nothing in a village without units", () => {
		const world = createWorld(village([[HOUSE, 20, 20, 0]], { kinds: { [HOUSE]: kind(false) } }));
		world.dispatch({ type: "addUnits", count: 3 });
		expect(world.things.size).toBe(1);
	});

	test("places them near the middle", () => {
		const world = createWorld(village([], { kinds: { [SOLDIER]: KINDS[SOLDIER]! } }), { random: sequence(0, 0.5, 0.25, 0.75) });
		world.dispatch({ type: "addUnits", count: 2 });
		expect(all(world)).toMatchObject([{ x: 38, y: 50 }, { x: 44, y: 56 }]);
	});
});

describe("walking", () => {
	// x goes down right on the screen, y goes down left
	test.each([
		["up", -3, -3, 0, false],
		["up right", 0, -3, 1, false],
		["right", 3, -3, 2, false],
		["down right", 3, 0, 3, false],
		["down", 3, 3, 4, false],
		["down left", 0, 3, 3, true],
		["left", -3, 3, 2, true],
		["up left", -3, 0, 1, true],
	])("%s", (_, dx, dy, direction, mirrored) => {
		const { world, unit } = walker(sequence(offset(dx), offset(dy)));
		world.update(0.1);
		expect(unit).toMatchObject({ direction, mirrored });
		expect(Math.sign(unit.x - 50)).toBe(Math.sign(dx));
		expect(Math.sign(unit.y - 50)).toBe(Math.sign(dy));
	});

	test("the speed is velocity * 0.35 tiles per second", () => {
		const { world, unit } = walker(sequence(offset(3), offset(4)), 50, 50, 10);
		world.update(0.5);
		world.update(0.5);
		expect(Math.hypot(unit.x - 50, unit.y - 50)).toBeCloseTo(3.5);
	});

	test("stops at the target, then goes to a new one", () => {
		const { world, unit } = walker(sequence(offset(3), offset(0), offset(0), offset(-3)));
		world.update(1000);
		expect(unit.x).toBeCloseTo(53);
		expect(unit.y).toBeCloseTo(50);
		world.update(0.1);
		expect(unit.x).toBeCloseTo(53);
		expect(unit.y).toBeCloseTo(49.65);
		expect(unit).toMatchObject({ direction: 1, mirrored: false });
	});

	test("never moves further than its speed allows and stays on the map", () => {
		const items: Item[] = [[SOLDIER, 1, 1, 0], [SOLDIER, 98, 98, 0], [SOLDIER, 1, 98, 0], [SOLDIER, 50, 50, 0]];
		const world = createWorld(village(items), { random: seeded(5) });
		world.dispatch({ type: "animate", animation: 1 });
		const units = all(world);
		let furthest = 0, lowest = Infinity, highest = -Infinity;
		for (let i = 0; i < 5000; i++) {
			const before = units.map(({ x, y }) => ({ x, y }));
			world.update(0.1);
			units.forEach(({ x, y }, n) => {
				furthest = Math.max(furthest, Math.hypot(x - before[n]!.x, y - before[n]!.y));
				lowest = Math.min(lowest, x, y);
				highest = Math.max(highest, x, y);
			});
		}
		expect(furthest).toBeLessThanOrEqual(0.35 + 1e-9);
		expect(lowest).toBeGreaterThanOrEqual(1);
		expect(highest).toBeLessThanOrEqual(98);
	});

	test.each([[0, 1], [1, 98]])("targets are kept on the map (random %d)", (value, edge) => {
		const { world, unit } = walker(() => value, edge === 1 ? 3 : 96, edge === 1 ? 3 : 96);
		world.update(1000);
		expect(unit).toMatchObject({ x: edge, y: edge });
	});

	test("a velocity of 0 does not move", () => {
		const { world, unit } = walker(seeded(3), 50, 50, 0);
		for (let i = 0; i < 10; i++) world.update(0.1);
		expect(unit).toMatchObject({ x: 50, y: 50 });
	});
});

test("the same random numbers give the same game", () => {
	const play = (seed: number) => {
		const world = createWorld(village([[SOLDIER, 50, 50, 0]]), { random: seeded(seed) });
		world.dispatch({ type: "addUnits", count: 20 });
		world.dispatch({ type: "animate", animation: 1 });
		for (let i = 0; i < 300; i++) world.update(1 / 60);
		return all(world).map(({ x, y, direction, mirrored }) => ({ x, y, direction, mirrored }));
	};
	const builtIn = vi.spyOn(Math, "random");
	expect(play(1)).toEqual(play(1));
	expect(play(1)).not.toEqual(play(2));
	expect(builtIn).not.toHaveBeenCalled();
	builtIn.mockRestore();
});

describe("listening", () => {
	test("tells about added units during the call, when they are already in the world", () => {
		const world = createWorld(village([[SOLDIER, 5, 5, 0]], { kinds: { [SOLDIER]: KINDS[SOLDIER]! } }));
		const events: GameEvent[] = [];
		world.listen(event => {
			if (event.type === "added") expect(world.things.get(event.thing.id)).toBe(event.thing);
			events.push(event);
		});
		world.dispatch({ type: "addUnits", count: 2 });
		expect(events).toEqual(all(world).slice(1).map(thing => ({ type: "added", thing })));
	});

	test("stops after unsubscribing", () => {
		const world = createWorld(village([], { kinds: { [SOLDIER]: KINDS[SOLDIER]! } }));
		const listener = vi.fn(), other = vi.fn();
		const stop = world.listen(listener);
		world.listen(other);
		stop();
		stop();
		world.dispatch({ type: "addUnits", count: 1 });
		expect(listener).not.toHaveBeenCalled();
		expect(other).toHaveBeenCalledTimes(1);
	});

	test("listeners can unsubscribe themselves and others during a call", () => {
		const world = createWorld(village([], { kinds: { [SOLDIER]: KINDS[SOLDIER]! } }));
		const first = vi.fn(() => { stopFirst(); stopSecond(); }), second = vi.fn(), third = vi.fn();
		const stopFirst = world.listen(first), stopSecond = world.listen(second);
		world.listen(third);
		world.dispatch({ type: "addUnits", count: 2 });
		expect(first).toHaveBeenCalledTimes(1);
		expect(second).not.toHaveBeenCalled();
		expect(third).toHaveBeenCalledTimes(2);
	});

	test("a listener added during a call only hears about later events", () => {
		const world = createWorld(village([], { kinds: { [SOLDIER]: KINDS[SOLDIER]! } }));
		const late = vi.fn();
		const stop = world.listen(() => { stop(); world.listen(late); });
		world.dispatch({ type: "addUnits", count: 2 });
		expect(late).toHaveBeenCalledTimes(1);
	});

	test("listeners can dispatch during a call", () => {
		const world = createWorld(village([], { kinds: { [SOLDIER]: KINDS[SOLDIER]! } }));
		const seen = new Set<number>();
		let again = true;
		world.listen(() => {
			if (!again) return;
			again = false;
			world.dispatch({ type: "addUnits", count: 2 });
			world.dispatch({ type: "animate", animation: 1 });
		});
		world.listen(event => { if (event.type === "added") seen.add(event.thing.id); });
		world.dispatch({ type: "addUnits", count: 2 });
		expect(world.things.size).toBe(4);
		expect([...seen].sort()).toEqual([...world.things.keys()].sort());
		expect(all(world).every(thing => thing.animation === 1)).toBe(true);
	});
});
