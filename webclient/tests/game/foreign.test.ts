// Monsters, neutral buildings, and buildings that are training: `own` is false.
import { describe, expect, test } from "vitest";
import { all, arrive, at, connected, FARM, HOUSE, item, KINDS, positions, run, SOLDIER, TIME, WALL } from "./helpers.ts";
import type { Item } from "./helpers.ts";

const foreign = (kind: number, x: number, y: number, ready: number | null = null): Item => [kind, x, y, 0, ready, false];

test.each<[string, number[], number[], boolean, number[]]>([
	["a single one, to look at it", [], [3], false, [3]],
	["a single building", [], [5], false, [5]],
	["a box only takes own units", [], [3, 1, 4, 2], false, [1, 2]],
	["a box with one own unit", [], [3, 1], false, [1]],
	["a box without own units takes the first", [], [4, 3], false, [4]],
	["not added to own units", [1], [3], true, [1]],
	["an own unit added to a foreign one", [3], [1], true, [1]],
	["a foreign one added to nothing", [], [3], true, [3]],
	["taken away again", [3], [3], true, []],
])("select: %s", (_, before, ids, add, after) => {
	const { world } = connected([[SOLDIER, 5, 5], [SOLDIER, 6, 5], foreign(SOLDIER, 7, 5), foreign(SOLDIER, 8, 5), foreign(HOUSE, 20, 20)]);
	world.dispatch({ type: "select", ids: before });
	world.dispatch({ type: "select", ids, add });
	expect([...world.selection]).toEqual(after);
});

test("a single foreign unit does not walk", () => {
	const { world, commands, events, order } = connected([foreign(SOLDIER, 5, 5)]);
	order([1], 20, 20);
	run(world, 1);
	expect(at(world, 0)).toMatchObject({ x: 5, y: 5, own: false, animation: 0 });
	expect(commands).toEqual([]);
	expect(events).toEqual([{ type: "selection" }]);
});

test("a selected unit that is not own any more is left out of the group", async () => {
	const { world, commands, order, accept } = connected([[SOLDIER, 5, 5], [SOLDIER, 8, 5], [WALL, 50, 50]]);
	world.dispatch({ type: "sell", id: 3 });
	order([1, 2], 20, 5);
	run(world, 1);
	await accept([{ type: "changed", from: { kind: SOLDIER, x: 5, y: 5 }, item: item(foreign(SOLDIER, 5, 5)) }]);
	// Its order was not sent yet
	expect(at(world, 0)).toMatchObject({ x: 5, y: 5, own: false, animation: 0 });
	expect(commands[1]).toMatchObject({ moves: [{ item: { x: 8, y: 5 } }] });
	world.dispatch({ type: "walk", x: 5, y: 30 });
	arrive(world, 20);
	expect(positions(all(world).slice(0, 2))).toEqual([[5, 5], [5, 30]]);
});

describe("startMoving, sell and collect", () => {
	const actions = [{ type: "startMoving", id: 1 }, { type: "sell", id: 1 }, { type: "collect", id: 1 }] as const;

	test.each(actions)("$type is refused without a command", action => {
		const { world, commands, events } = connected([foreign(FARM, 20, 20, TIME)]);
		world.dispatch(action);
		expect(events).toEqual([{ type: "refused", reason: "notAllowed" }]);
		expect(commands).toEqual([]);
		expect(world.placement).toBeNull();
	});

	test("are possible as soon as it is own, and the other way round", async () => {
		const { world, commands, events, accept } = connected([foreign(FARM, 20, 20), [FARM, 30, 30, 0, TIME], [WALL, 50, 50]]);
		world.dispatch({ type: "sell", id: 3 });
		await accept([
			{ type: "changed", from: { kind: FARM, x: 20, y: 20 }, item: item([FARM, 20, 20, 0, TIME]) },
			{ type: "changed", from: { kind: FARM, x: 30, y: 30 }, item: item(foreign(FARM, 30, 30)) },
			{ type: "added", item: item(foreign(HOUSE, 40, 40)) },
		]);
		expect(all(world).map(({ own }) => own)).toEqual([true, false, true, false]);
		events.length = 0;
		world.dispatch({ type: "collect", id: 1 });
		expect(events).toEqual([]);
		expect(commands).toHaveLength(2);
		world.dispatch({ type: "startMoving", id: 2 });
		expect(events).toEqual([{ type: "refused", reason: "notAllowed" }]);
	});
});

test("performance tests: all units wander, added ones are own", () => {
	const { world } = connected([foreign(SOLDIER, 50, 50), [SOLDIER, 20, 20]], { kinds: { [SOLDIER]: KINDS[SOLDIER]! } });
	world.dispatch({ type: "addUnits", count: 1 });
	expect(at(world, 2).own).toBe(true);
	const before = positions(all(world));
	world.dispatch({ type: "animate", animation: 1 });
	run(world, 1);
	positions(all(world)).forEach((position, i) => expect(position).not.toEqual(before[i]));
});
