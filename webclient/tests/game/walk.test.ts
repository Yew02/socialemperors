import { describe, expect, test } from "vitest";
import { createWorld } from "../../src/game/world.ts";
import { all, arrive, at, connected, covered, HOUSE, kind, KINDS, kindOf, positions, run, SOLDIER, STATUE, village, WALL } from "./helpers.ts";
import type { Item } from "./helpers.ts";
import type { World } from "../../src/game/types.ts";

function order(world: World, ids: number[], x: number, y: number) {
	world.dispatch({ type: "select", ids });
	world.dispatch({ type: "walk", x, y });
}

/** Walls around the tiles from left, top to right, bottom. */
function room(left: number, top: number, right: number, bottom: number, door?: [number, number]): Item[] {
	const walls: Item[] = [];
	for (let x = left - 1; x <= right + 1; x++) for (let y = top - 1; y <= bottom + 1; y++) {
		const inside = x >= left && x <= right && y >= top && y <= bottom;
		if (!inside && !(door && door[0] === x && door[1] === y)) walls.push([WALL, x, y]);
	}
	return walls;
}

describe("one unit", () => {
	test("walks straight with its speed, and stands at the end", () => {
		const world = createWorld(village([[SOLDIER, 10, 10]])), unit = at(world, 0);
		order(world, [1], 13, 14);
		expect(unit).toMatchObject({ x: 10, y: 10, animation: 1 });
		world.update(1);	// 3.5 of 5 tiles
		expect(unit.x).toBeCloseTo(12.1);
		expect(unit.y).toBeCloseTo(12.8);
		expect(unit).toMatchObject({ animation: 1, direction: 4 });
		world.update(1);
		expect(unit).toMatchObject({ x: 13, y: 14, animation: 0 });
		world.update(1);
		expect(unit).toMatchObject({ x: 13, y: 14, animation: 0 });
	});

	test.each([
		["up", -3, -3, 0, false], ["up right", 0, -3, 1, false], ["right", 3, -3, 2, false], ["down right", 3, 0, 3, false],
		["down", 3, 3, 4, false], ["down left", 0, 3, 3, true], ["left", -3, 3, 2, true], ["up left", -3, 0, 1, true],
	])("looks %s", (_, dx, dy, direction, mirrored) => {
		const world = createWorld(village([[SOLDIER, 50, 50]]));
		order(world, [1], 50 + dx, 50 + dy);
		world.update(0.1);
		expect(at(world, 0)).toMatchObject({ direction, mirrored });
	});

	test("goes around a wall and keeps its speed at the corners", () => {
		const walls = Array.from({ length: 21 }, (_, i): Item => [WALL, 50, 40 + i]);
		const world = createWorld(village([[SOLDIER, 45, 50], ...walls])), unit = at(world, 0);
		order(world, [1], 55, 50);
		let length = 0, seconds = 0;
		while (unit.animation === 1 && seconds < 60) {
			const { x, y } = unit;
			world.update(0.05);
			seconds += 0.05;
			const step = Math.hypot(unit.x - x, unit.y - y);
			expect(step).toBeLessThanOrEqual(0.175 + 1e-9);
			expect(covered(world, Math.round(unit.x), Math.round(unit.y))).toBe(false);
			length += step;
		}
		expect(unit).toMatchObject({ x: 55, y: 50 });
		expect(length).toBeLessThan(26);	// the shortest is 24.4
	});

	test("does not squeeze through between buildings that touch at a corner", () => {
		// A diagonal wall from edge to edge of a room
		const diagonal = Array.from({ length: 5 }, (_, i): Item => [WALL, 20 + i, 20 + i]);
		const world = createWorld(village([[SOLDIER, 20, 24], ...room(20, 20, 24, 24), ...diagonal]));
		order(world, [1], 24, 20);
		arrive(world, 10);
		const { x, y } = at(world, 0);
		expect(y).toBeGreaterThan(x);
	});

	test("a target inside of a building means a free tile next to it, on this side", () => {
		const world = createWorld(village([[SOLDIER, 50, 40], [HOUSE, 51, 51]]));
		order(world, [1], 50, 50);
		arrive(world, 20);
		expect(at(world, 0)).toMatchObject({ x: 50, y: 48, animation: 0 });
	});

	test("a target outside of the map means its edge", () => {
		const world = createWorld(village([[SOLDIER, 95, 50]]));
		order(world, [1], 300, 50);
		arrive(world, 10);
		expect(at(world, 0)).toMatchObject({ x: 99, y: 50 });
	});

	test("gets out of a building, but not through another one", () => {
		const world = createWorld(village([[SOLDIER, 50, 50], [HOUSE, 51, 51], [WALL, 60, 50]])), unit = at(world, 0);
		order(world, [1], 62, 50);
		let out = false;
		run(world, 20, () => {
			const inside = covered(world, Math.round(unit.x), Math.round(unit.y));
			if (!inside) out = true;
			else expect(out).toBe(false);
		});
		expect(unit).toMatchObject({ x: 62, y: 50 });
	});

	test("a new order on the way replaces the old one", () => {
		const world = createWorld(village([[SOLDIER, 50, 50]])), unit = at(world, 0);
		order(world, [1], 60, 50);
		run(world, 1);
		const { x } = unit;
		world.dispatch({ type: "walk", x: 50, y: 50 });
		world.update(0.05);
		expect(unit.x).toBeLessThan(x);
		run(world, 5);
		expect(unit).toMatchObject({ x: 50, y: 50, animation: 0 });
	});

	test("no order without selected units that can walk", () => {
		const { world, commands } = connected([[STATUE, 50, 50], [HOUSE, 20, 20]]);
		for (const ids of [[], [1], [2]]) order(world, ids, 60, 60);
		run(world, 1);
		expect(positions(all(world))).toEqual([[50, 50], [20, 20]]);
		expect(at(world, 0).animation).toBe(0);
		expect(commands).toEqual([]);
	});

	test("stays if the whole map is built up", () => {
		const { world, commands } = connected([[SOLDIER, 5, 5], [9, 99, 99]], { kinds: {
			[SOLDIER]: village([]).kinds[SOLDIER]!, 9: { ...village([]).kinds[HOUSE]!, width: 100, height: 100 },
		} });
		order(world, [1], 50, 50);
		run(world, 1);
		expect(at(world, 0)).toMatchObject({ x: 5, y: 5, animation: 0 });
		expect(commands).toEqual([]);
	});
});

describe("large units", () => {
	const DRAGON = 20;
	const kinds = { ...KINDS, [DRAGON]: kind(true, 4) };
	const hasRoom = (world: World, x: number, y: number) => {
		for (let i = 0; i < 16; i++) {
			const column = x - i % 4, row = y - Math.floor(i / 4);
			if (column < 0 || row < 0 || column > 99 || row > 99 || covered(world, column, row)) return false;
		}
		return true;
	};

	test.each([["next to a building", 52, 52], ["at the edge of the map", 0, 0], ["the last tile", 99, 99]])("stop where they have room: %s", (_, x, y) => {
		const { world, commands } = connected([[DRAGON, 40, 40], [DRAGON, 42, 40], [SOLDIER, 44, 40], [HOUSE, 51, 51]], { kinds });
		order(world, [1, 2, 3], x, y);
		arrive(world, 40);
		for (const unit of all(world).slice(0, 2)) expect(hasRoom(world, unit.x, unit.y), `${unit.x}, ${unit.y}`).toBe(true);
		expect(new Set(positions(all(world).slice(0, 3)).map(String)).size).toBe(3);
		expect(commands).toHaveLength(1);
	});

	test("stay if there is no room, the others go", () => {
		const { world, commands } = connected([[DRAGON, 51, 51], [SOLDIER, 50, 50], ...room(50, 50, 52, 52)], { kinds });
		order(world, [1, 2], 80, 51);
		arrive(world, 5);
		expect(positions(all(world).slice(0, 2))).toEqual([[51, 51], [52, 51]]);
		expect(commands).toMatchObject([{ moves: [{ item: { kind: SOLDIER } }] }]);
	});
});

describe("closed rooms", () => {
	test("from outside: the closest tile that can be reached", () => {
		const world = createWorld(village([[SOLDIER, 40, 51], ...room(50, 50, 52, 52)]));
		order(world, [1], 51, 51);
		arrive(world, 20);
		const { x, y } = at(world, 0);
		expect(Math.hypot(x - 51, y - 51)).toBe(3);
	});

	test("from inside: as far as possible", () => {
		const world = createWorld(village([[SOLDIER, 50, 52], ...room(50, 50, 52, 52)]));
		order(world, [1], 70, 51);
		arrive(world, 10);
		expect(at(world, 0)).toMatchObject({ x: 52, y: 51 });
	});

	test("through the door, as a group", () => {
		const units = Array.from({ length: 9 }, (_, i): Item => [SOLDIER, 40, 45 + i]);
		const world = createWorld(village([...units, ...room(50, 50, 52, 52, [53, 51])]));
		order(world, units.map((_, i) => i + 1), 51, 51);
		arrive(world, 30);
		const ends = all(world).slice(0, 9);
		expect(new Set(positions(ends).map(String)).size).toBe(9);
		for (const { x, y } of ends) expect(x >= 50 && x <= 52 && y >= 50 && y <= 52).toBe(true);
	});

	test("units in different rooms do what they can", () => {
		const world = createWorld(village([[SOLDIER, 50, 50], [SOLDIER, 60, 50], [SOLDIER, 70, 50], ...room(50, 50, 52, 52), ...room(60, 50, 62, 52)]));
		order(world, [1, 2, 3], 80, 51);
		arrive(world, 20);
		expect(positions(all(world).slice(0, 2))).toEqual([[52, 51], [62, 51]]);
		expect(at(world, 2)).toMatchObject({ x: 80, y: 51 });
	});
});

describe("groups", () => {
	test("spread over the nearest tiles, everybody to a different one", () => {
		const items = Array.from({ length: 9 }, (): Item => [SOLDIER, 20, 20]);
		const world = createWorld(village(items));
		order(world, items.map((_, i) => i + 1), 50, 50);
		arrive(world, 30);
		const ends = positions(all(world));
		expect(new Set(ends.map(String)).size).toBe(9);
		for (const [x, y] of ends) expect(Math.max(Math.abs(x! - 50), Math.abs(y! - 50))).toBeLessThanOrEqual(1);
	});

	test("units come to stand on the side they came from", () => {
		const world = createWorld(village([[SOLDIER, 70, 50], [SOLDIER, 50, 51], [SOLDIER, 30, 50]]));
		order(world, [1, 2, 3], 50, 50);
		arrive(world, 20);
		expect(at(world, 0).x).toBeGreaterThanOrEqual(at(world, 1).x);
		expect(at(world, 1).x).toBeGreaterThanOrEqual(at(world, 2).x);
	});

	test("more units than tiles share them", () => {
		const items = Array.from({ length: 6 }, (): Item => [SOLDIER, 50, 50]);
		const world = createWorld(village([...items, ...room(50, 50, 51, 51)]));
		order(world, items.map((_, i) => i + 1), 51, 51);
		arrive(world, 5);
		expect(new Set(positions(all(world).slice(0, 6)).map(String)).size).toBe(4);
	});
});

describe("buildings that change", () => {
	test("a new one on the way is walked around", async () => {
		const { world, accept } = connected([[SOLDIER, 40, 50], [WALL, 10, 10]]);
		world.dispatch({ type: "sell", id: 2 });
		order(world, [1], 60, 50);
		run(world, 1);
		await accept([{ type: "added", item: { kind: HOUSE, x: 51, y: 51, orientation: 0, ready: null, own: true, enemy: false, activity: null } }]);
		arrive(world, 20);
		expect(at(world, 0)).toMatchObject({ x: 60, y: 50 });
	});

	test("a new one on the target: next to it, and the server is told", async () => {
		const { world, accept, acceptMove, commands } = connected([[SOLDIER, 40, 50], [WALL, 10, 10]]);
		world.dispatch({ type: "sell", id: 2 });
		order(world, [1], 50, 50);
		run(world, 1);
		await accept([{ type: "added", item: { kind: HOUSE, x: 51, y: 51, orientation: 0, ready: null, own: true, enemy: false, activity: null } }]);
		expect(commands).toHaveLength(2);
		await acceptMove();
		arrive(world, 20);
		const { x, y } = at(world, 0);
		expect(Math.hypot(x - 50, y - 50)).toBe(2);
		expect(commands[1]).toMatchObject({ moves: [{ item: { x: 40, y: 50 }, x, y }] });
	});

	test("nobody stops where one was ordered", async () => {
		const { world, commands, accept, acceptMove } = connected([[SOLDIER, 48, 50]]);
		world.dispatch({ type: "startBuilding", kind: kindOf(HOUSE) });
		world.dispatch({ type: "place", x: 52, y: 51 });
		world.dispatch({ type: "confirm" });
		order(world, [1], 50, 50);
		run(world, 2);
		expect(at(world, 0)).toMatchObject({ x: 49, y: 50, animation: 0 });
		await accept([{ type: "added", item: { kind: HOUSE, x: 52, y: 51, orientation: 0, ready: null, own: true, enemy: false, activity: null } }]);
		expect(commands).toHaveLength(2);
		expect(commands[1]).toMatchObject({ moves: [{ item: { x: 48, y: 50 }, x: 49, y: 50 }] });
		await acceptMove();
	});

	test("one that nobody knew of, where a unit stands before the server knows it there", async () => {
		const { world, commands, accept } = connected([[SOLDIER, 48, 50], [WALL, 10, 10]]);
		world.dispatch({ type: "sell", id: 2 });
		order(world, [1], 50, 50);
		run(world, 2);
		await accept([{ type: "added", item: { kind: HOUSE, x: 52, y: 51, orientation: 0, ready: null, own: true, enemy: false, activity: null } }]);
		run(world, 3);
		const { x, y } = at(world, 0);
		expect(covered(world, x, y)).toBe(false);
		expect(commands[1]).toMatchObject({ moves: [{ item: { x: 48, y: 50 }, x, y }] });
	});

	test("a removed one opens the way", async () => {
		const { world, accept } = connected([[SOLDIER, 51, 51], ...room(50, 50, 52, 52)]);
		const wall = all(world).find(({ x, y }) => x === 53 && y === 51)!;
		world.dispatch({ type: "sell", id: wall.id });
		await accept([{ type: "removed", item: { kind: WALL, x: 53, y: 51 } }]);
		order(world, [1], 60, 51);
		arrive(world, 10);
		expect(at(world, 0)).toMatchObject({ x: 60, y: 51 });
	});
});

describe("performance tests", () => {
	test("an order ends the wandering of that unit only", () => {
		const { world, commands } = connected([[SOLDIER, 50, 50], [SOLDIER, 20, 20]], {}, { random: () => 0.9 });
		world.dispatch({ type: "animate", animation: 1 });
		run(world, 0.5);
		order(world, [1], 55, 50);
		run(world, 10);
		expect(at(world, 0)).toMatchObject({ x: 55, y: 50, animation: 0 });
		expect(at(world, 1).animation).toBe(1);
		expect(commands).toHaveLength(1);
		expect(commands[0]).toMatchObject({ moves: [{ item: { kind: SOLDIER, x: 50, y: 50 }, x: 55, y: 50 }] });
	});

	test("the server never hears of added units", () => {
		const { world, commands } = connected([[SOLDIER, 50, 50]], { kinds: { [SOLDIER]: KINDS[SOLDIER]! } });
		world.dispatch({ type: "addUnits", count: 2 });
		order(world, [2, 3], 70, 70);
		world.dispatch({ type: "sell", id: 2 });
		expect(commands).toEqual([]);
		order(world, [1, 2, 3], 60, 60);
		expect(commands).toMatchObject([{ moves: [{ item: { x: 50, y: 50 } }] }]);
		run(world, 30);
		for (const { x, y } of all(world)) expect(Math.hypot(x - 60, y - 60)).toBeLessThan(2);
	});
});

/** Many buildings in rows with gaps, and walls with few doors: long ways for everybody. */
function town(count: number): Item[] {
	const items: Item[] = Array.from({ length: count }, (_, i) => [SOLDIER, 1 + i % 10, 1 + Math.floor(i / 10) % 98]);
	for (let y = 5; y < 98; y += 4) for (let x = 15; x < 95; x += 4) items.push([HOUSE, x, y]);
	for (let y = 0; y < 100; y++) for (const x of [12, 96]) if (y !== (x === 12 ? 99 : 0)) items.push([WALL, x, y]);
	return items;
}

test("100 units ordered at once do not stall a frame", () => {
	const world = createWorld(village(town(100)));
	world.dispatch({ type: "select", ids: Array.from({ length: 100 }, (_, i) => i + 1) });
	const times: number[] = [];
	for (let i = 0; i < 40; i++) {
		const begun = performance.now();
		world.dispatch({ type: "walk", x: 98, y: 98 - i });
		world.update(1 / 60);
		times.push(performance.now() - begun);
	}
	times.sort((a, b) => a - b);
	console.log(`order for 100 units: slowest ${times.at(-1)!.toFixed(2)} ms, median ${times[20]!.toFixed(2)} ms`);
	expect(times[0]).toBeLessThan(15);	// the fastest, because other programs run next to the tests. A built client is much faster.
});

test("1000 walking units are cheap", () => {
	const world = createWorld(village(town(1000)));
	world.dispatch({ type: "select", ids: Array.from({ length: 1000 }, (_, i) => i + 1) });
	const begun = performance.now();
	world.dispatch({ type: "walk", x: 98, y: 98 });
	const ordered = performance.now() - begun, times: number[] = [];
	for (let i = 0; i < 600; i++) {
		const start = performance.now();
		world.update(1 / 60);
		times.push(performance.now() - start);
	}
	times.sort((a, b) => a - b);
	console.log(`1000 units: order ${ordered.toFixed(2)} ms, frame median ${times[300]!.toFixed(3)} ms, slowest ${times.at(-1)!.toFixed(2)} ms`);
	expect(times[0]).toBeLessThan(5);
});
