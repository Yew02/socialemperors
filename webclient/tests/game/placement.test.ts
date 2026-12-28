import { describe, expect, test } from "vitest";
import { all, at, connected, FARM, HOUSE, item, kind, kindOf, RESOURCES, SOLDIER, WALL } from "./helpers.ts";
import type { World } from "../../src/game/types.ts";

const build = (world: World, kind: number, x?: number, y?: number) => {
	world.dispatch({ type: "startBuilding", kind: kindOf(kind) });
	if (x !== undefined && y !== undefined) world.dispatch({ type: "place", x, y });
};
const confirm = (world: World) => world.dispatch({ type: "confirm" });
const added = (kind: number, x: number, y: number, orientation = 0) => [{ type: "added" as const, item: item([kind, x, y, orientation]) }];

describe("starting", () => {
	test("a new building near the middle of the land, without a selection", () => {
		const { world, events } = connected([[SOLDIER, 5, 5]], { land: [{ x: 10, y: 20, width: 11, height: 11 }] });
		world.dispatch({ type: "select", ids: [1] });
		events.length = 0;
		build(world, HOUSE);
		expect(world.placement).toEqual({ kind: kindOf(HOUSE), thing: null, stored: false, x: 16, y: 26, orientation: 0, allowed: true, waiting: false });
		expect(world.selection.size).toBe(0);
		expect(events.map(event => event.type).sort()).toEqual(["placement", "selection"]);
	});

	test("at a free place if there is one", () => {
		const { world } = connected([[HOUSE, 51, 51]]);
		build(world, HOUSE);
		expect(world.placement!.allowed).toBe(true);
		expect(Math.hypot(world.placement!.x - 51, world.placement!.y - 51)).toBeLessThan(5);
	});

	test.each([[[]], [[{ x: 40, y: 40, width: 2, height: 2 }]]])("without enough land", land => {
		const { world } = connected([], { land });
		build(world, HOUSE);
		expect(world.placement).toMatchObject({ allowed: false });
	});

	test("a building starts where it stands, units can not be moved like this", () => {
		const { world } = connected([[HOUSE, 20, 20, 1], [SOLDIER, 5, 5]]);
		world.dispatch({ type: "startMoving", id: 2 });
		world.dispatch({ type: "startMoving", id: 99 });
		expect(world.placement).toBeNull();
		world.dispatch({ type: "startMoving", id: 1 });
		expect(world.placement).toEqual({ kind: at(world, 0).kind, thing: at(world, 0), stored: false, x: 20, y: 20, orientation: 1, allowed: true, waiting: false });
	});
});

describe("allowed", () => {
	const land = [{ x: 10, y: 10, width: 10, height: 10 }, { x: 20, y: 10, width: 5, height: 10 }];

	test.each([
		["corner of the land", 12, 12, true], ["left of it", 11, 12, false], ["above it", 12, 11, false],
		["over two parts", 21, 15, true], ["last corner", 24, 19, true], ["right of it", 25, 19, false], ["below it", 24, 20, false],
		["next to a building", 14, 15, true], ["on its corner", 15, 15, false], ["outside of the map", -5, 300, false],
	])("%s", (_, x, y, allowed) => {
		const { world } = connected([[WALL, 15, 15]], { land });
		build(world, HOUSE, x, y);
		expect(world.placement).toMatchObject({ x, y, allowed });
	});

	test("a moved building can overlap its old place, but not another one there", () => {
		const { world } = connected([[HOUSE, 20, 20], [HOUSE, 24, 20], [WALL, 20, 19]]);
		world.dispatch({ type: "startMoving", id: 1 });
		const allowed = (x: number, y: number) => {
			world.dispatch({ type: "place", x, y });
			return world.placement!.allowed;
		};
		expect(allowed(20, 22)).toBe(true);
		expect(allowed(20, 21)).toBe(false);
		expect(allowed(22, 23)).toBe(true);
		expect(allowed(22, 22)).toBe(false);
	});
});

describe("units in the way", () => {
	const allowed = (world: World, x: number, y: number) => {
		world.dispatch({ type: "place", x, y });
		return world.placement!.allowed;
	};

	test("block with all of their tiles, test units do not", () => {
		const { world } = connected([[20, 30, 30]], { kinds: { 20: kind(true, 2) } });
		world.dispatch({ type: "addUnits", count: 500 });
		build(world, WALL);
		expect([allowed(world, 30, 30), allowed(world, 29, 29), allowed(world, 28, 29), allowed(world, 31, 30), allowed(world, 50, 50)])
			.toEqual([false, false, true, true, true]);
	});

	test("count where the server will have them", async () => {
		const { world, order, refuse } = connected([[SOLDIER, 30, 30], [SOLDIER, 60, 60]]);
		order([2], 61, 60);
		order([1], 40, 30);
		build(world, WALL);
		expect(allowed(world, 30, 30)).toBe(true);
		expect(allowed(world, 60, 60)).toBe(true);
		expect(allowed(world, 61, 60)).toBe(false);
		expect(allowed(world, 40, 30)).toBe(false);
		expect(allowed(world, 60, 60)).toBe(true);
		await refuse("occupied");
		expect(world.placement!.allowed).toBe(false);
	});

	test("a unit makes room before the building, also if it gets another order", async () => {
		const { world, commands, order, accept, acceptMove } = connected([[SOLDIER, 30, 30], [WALL, 5, 5]]);
		world.dispatch({ type: "sell", id: 2 });
		order([1], 40, 30);
		build(world, WALL, 30, 30);
		confirm(world);
		order([1], 50, 30);
		await accept([]);
		await acceptMove();
		await accept(added(WALL, 30, 30));
		await acceptMove();
		expect(commands.map(command => command.type)).toEqual(["sell", "move", "build", "move"]);
	});

	test("neither two buildings at the same place while waiting", () => {
		const { world } = connected([]);
		build(world, HOUSE, 30, 30);
		confirm(world);
		expect(world.placement).toMatchObject({ allowed: true, waiting: true });
		build(world, WALL);
		expect(allowed(world, 29, 29)).toBe(false);
		expect(allowed(world, 31, 30)).toBe(true);
	});

	test("not on the old tiles of a building that is moved", () => {
		const { world } = connected([[HOUSE, 30, 30], [SOLDIER, 30, 30], [SOLDIER, 32, 30]]);
		world.dispatch({ type: "startMoving", id: 1 });
		expect(allowed(world, 31, 30)).toBe(true);
		expect(allowed(world, 32, 30)).toBe(false);
	});

	test("a new building starts next to them", () => {
		const { world } = connected([[SOLDIER, 51, 51], [SOLDIER, 50, 50]]);
		build(world, HOUSE);
		expect(world.placement!.allowed).toBe(true);
	});
});

test("a building can be turned in place, whatever is there", () => {
	const { world, commands } = connected([[HOUSE, 30, 30], [HOUSE, 31, 30], [SOLDIER, 30, 30]], { land: [] });
	world.dispatch({ type: "startMoving", id: 1 });
	world.dispatch({ type: "rotate" });
	expect(world.placement!.allowed).toBe(true);
	confirm(world);
	expect(commands).toMatchObject([{ moves: [{ x: 30, y: 30, orientation: 1 }] }]);
});

test("a building turns without a placement, one step after the other", () => {
	const { world, commands } = connected([[HOUSE, 30, 30], [SOLDIER, 35, 35]], { land: [] });
	world.dispatch({ type: "turn", id: 1 });
	world.dispatch({ type: "turn", id: 1 });
	world.dispatch({ type: "turn", id: 2 });
	expect(world.placement).toBeNull();
	expect(commands).toMatchObject([{ type: "move", moves: [{ x: 30, y: 30, orientation: 1 }] }]);
});

test("place and rotate tell only about changes", () => {
	const { world, events } = connected([]);
	world.dispatch({ type: "place", x: 5, y: 5 });
	world.dispatch({ type: "rotate" });
	world.dispatch({ type: "cancel" });
	confirm(world);
	expect(events).toEqual([]);
	build(world, HOUSE, 30, 30);
	events.length = 0;
	world.dispatch({ type: "place", x: 30, y: 30 });
	expect(events).toEqual([]);
	world.dispatch({ type: "rotate" });
	expect(world.placement!.orientation).toBe(1);
	world.dispatch({ type: "rotate" });
	expect(world.placement!.orientation).toBe(0);
	world.dispatch({ type: "cancel" });
	expect(world.placement).toBeNull();
	expect(events).toEqual(Array(3).fill({ type: "placement" }));
});

describe("building", () => {
	test("waits for the answer, then ends", async () => {
		const { world, commands, accept } = connected([]);
		build(world, HOUSE, 30, 30);
		world.dispatch({ type: "rotate" });
		confirm(world);
		confirm(world);
		world.dispatch({ type: "place", x: 40, y: 40 });
		world.dispatch({ type: "rotate" });
		expect(commands).toEqual([{ type: "build", kind: HOUSE, x: 30, y: 30, orientation: 1 }]);
		expect(world.placement).toMatchObject({ x: 30, y: 30, orientation: 1, waiting: true });
		expect(world.things.size).toBe(0);
		await accept(added(HOUSE, 30, 30, 1), { resources: { ...RESOURCES, gold: 50 } });
		expect(world.placement).toBeNull();
		expect(all(world)).toMatchObject([{ kind: { id: HOUSE }, x: 30, y: 30, orientation: 1 }]);
	});

	test("goes on with small ones", async () => {
		const { world, commands, accept } = connected([]);
		build(world, WALL, 30, 30);
		confirm(world);
		await accept(added(WALL, 30, 30));
		expect(world.placement).toMatchObject({ x: 30, y: 30, allowed: false, waiting: false });
		confirm(world);
		world.dispatch({ type: "place", x: 31, y: 30 });
		confirm(world);
		expect(commands).toHaveLength(2);
	});

	test("not where it is not allowed", () => {
		const { world, commands } = connected([[HOUSE, 30, 30]]);
		build(world, HOUSE, 30, 30);
		confirm(world);
		expect(commands).toEqual([]);
		expect(world.placement!.waiting).toBe(false);
	});

	test("stays after a refusal", async () => {
		const { world, commands, events, refuse } = connected([]);
		build(world, HOUSE, 30, 30);
		confirm(world);
		await refuse("notEnough", "gold");
		expect(events).toContainEqual({ type: "refused", reason: "notEnough", resource: "gold" });
		expect(world.placement).toMatchObject({ x: 30, y: 30, waiting: false });
		confirm(world);
		expect(commands).toHaveLength(2);
	});

	test("without a connection it ends with a refusal", () => {
		const { world, events } = connected([], {}, { send: undefined });
		build(world, HOUSE, 30, 30);
		confirm(world);
		expect(world.placement).toBeNull();
		expect(events).toContainEqual({ type: "refused", reason: "readOnly" });
	});

	test("cancelled while waiting: it is built, but the next placement is not touched", async () => {
		const { world, commands, accept } = connected([]);
		build(world, WALL, 30, 30);
		confirm(world);
		world.dispatch({ type: "cancel" });
		build(world, WALL, 30, 30);
		confirm(world);	// the same again
		expect(commands).toHaveLength(1);
		world.dispatch({ type: "cancel" });
		build(world, HOUSE, 31, 31);
		await accept(added(WALL, 30, 30));
		expect(world.things.size).toBe(1);
		expect(world.placement).toMatchObject({ kind: { id: HOUSE }, waiting: false, allowed: false });
	});

	test("cancelled before it was sent: nothing is built", async () => {
		const { world, commands, waiting, accept } = connected([[WALL, 5, 5]]);
		world.dispatch({ type: "sell", id: 1 });
		build(world, HOUSE, 30, 30);
		confirm(world);
		world.dispatch({ type: "cancel" });
		await accept([]);
		expect(commands).toHaveLength(1);
		expect(waiting()).toBe(0);
	});
});

describe("moving a building", () => {
	test("waits for the answer, keeps the id and frees the old place", async () => {
		const { world, commands, accept } = connected([[FARM, 20, 20, 0, 5000]]);
		world.dispatch({ type: "startMoving", id: 1 });
		world.dispatch({ type: "rotate" });
		world.dispatch({ type: "place", x: 40, y: 40 });
		confirm(world);
		expect(commands).toEqual([{ type: "move", moves: [{ item: { kind: FARM, x: 20, y: 20 }, x: 40, y: 40, orientation: 1 }] }]);
		expect(at(world, 0)).toMatchObject({ x: 20, y: 20, orientation: 0 });
		await accept([{ type: "changed", from: { kind: FARM, x: 20, y: 20 }, item: item([FARM, 40, 40, 1, 5000]) }]);
		expect(world.things.get(1)).toMatchObject({ x: 40, y: 40, orientation: 1, ready: 5000 });
		expect(world.placement).toBeNull();
		build(world, HOUSE, 20, 20);
		expect(world.placement!.allowed).toBe(true);
		world.dispatch({ type: "place", x: 40, y: 40 });
		expect(world.placement!.allowed).toBe(false);
	});

	test("to where it stands: nothing to do", () => {
		const { world, commands } = connected([[HOUSE, 20, 20]]);
		world.dispatch({ type: "startMoving", id: 1 });
		confirm(world);
		expect(world.placement).toBeNull();
		expect(commands).toEqual([]);
	});

	test("refused: it stays there and the player can try elsewhere", async () => {
		const { world, refuse } = connected([[HOUSE, 20, 20]]);
		world.dispatch({ type: "startMoving", id: 1 });
		world.dispatch({ type: "place", x: 40, y: 40 });
		confirm(world);
		await refuse("occupied");
		expect(at(world, 0)).toMatchObject({ x: 20, y: 20 });
		expect(world.placement).toMatchObject({ x: 40, y: 40, waiting: false, thing: at(world, 0) });
	});

	test("ends if the building is removed", async () => {
		const { world, commands, accept } = connected([[HOUSE, 20, 20]]);
		world.dispatch({ type: "sell", id: 1 });
		world.dispatch({ type: "startMoving", id: 1 });
		world.dispatch({ type: "place", x: 40, y: 40 });
		confirm(world);
		await accept([{ type: "removed", item: { kind: HOUSE, x: 20, y: 20 } }]);
		expect(world.placement).toBeNull();
		expect(commands).toHaveLength(1);
	});
});
