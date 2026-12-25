import { describe, expect, test } from "vitest";
import { createWorld } from "../../src/game/world.ts";
import { all, ARCHER, arrive, at, connected, FARM, HOUSE, item, KINDS, positions, record, RESOURCES, run, SOLDIER, STATUE, TIME, village, WALL } from "./helpers.ts";
import type { Change, Refusal } from "../../src/game/types.ts";
import type { Item } from "./helpers.ts";

const ref = (kind: number, x: number, y: number) => ({ kind, x, y });
const changed = (from: [number, number, number], to: Item): Change => ({ type: "changed", from: ref(...from), item: item(to) });
const move = (from: [number, number, number], x: number, y: number) => ({ item: ref(...from), x, y, orientation: 0 });

describe("orders for units", () => {
	test("walk at once, one command with whole tiles for the group", async () => {
		const { world, commands, order, acceptMove, events } = connected([[SOLDIER, 10, 10], [ARCHER, 12, 10], [STATUE, 14, 10]]);
		order([1, 2, 3], 30, 30);
		run(world, 0.5);
		expect(at(world, 0).x).toBeGreaterThan(10);
		expect(commands).toHaveLength(1);
		const [command] = commands;
		if (command?.type !== "move") throw new Error();
		expect(command.moves.map(({ item }) => item)).toEqual([ref(SOLDIER, 10, 10), ref(ARCHER, 12, 10)]);

		const { x, y } = at(world, 0);
		await acceptMove();
		expect(at(world, 0)).toMatchObject({ x, y, animation: 1 });
		arrive(world, 15);
		expect(positions(all(world).slice(0, 2))).toEqual(command.moves.map(({ x, y }) => [x, y]));
		expect(events.map(event => event.type)).toEqual(["selection", "sent"]);
	});

	test("orders while waiting collapse, and start where the server has the unit then", async () => {
		const { world, commands, order, acceptMove, waiting } = connected([[SOLDIER, 10, 10]]);
		order([1], 20, 10);
		order([1], 30, 10);
		order([1], 40, 10);
		expect(commands).toHaveLength(1);
		run(world, 0.5);
		await acceptMove();
		expect(commands).toHaveLength(2);
		expect(commands[1]).toEqual({ type: "move", moves: [move([SOLDIER, 20, 10], 40, 10)] });
		await acceptMove();
		expect(waiting()).toBe(0);
		run(world, 15);
		expect(at(world, 0)).toMatchObject({ x: 40, y: 10, animation: 0 });
		order([1], 41, 10);
		expect(commands[2]).toEqual({ type: "move", moves: [move([SOLDIER, 40, 10], 41, 10)] });
	});

	test("only the unit with a newer order is taken out of a waiting one", async () => {
		const { commands, order, acceptMove } = connected([[SOLDIER, 10, 10], [ARCHER, 10, 20], [SOLDIER, 80, 80]]);
		order([3], 81, 80);
		order([1, 2], 30, 15);
		order([1], 50, 10);
		await acceptMove();
		expect(commands[1]).toMatchObject({ moves: [{ item: ref(ARCHER, 10, 20) }] });
		await acceptMove();
		expect(commands[2]).toEqual({ type: "move", moves: [move([SOLDIER, 10, 10], 50, 10)] });
	});

	test("nothing is sent for a unit that is already there", async () => {
		const { world, commands, order, acceptMove } = connected([[SOLDIER, 10, 10]]);
		order([1], 10, 10);
		expect(commands).toEqual([]);
		order([1], 20, 10);
		order([1], 20, 10);
		await acceptMove();
		expect(commands).toHaveLength(1);
		arrive(world, 5);
		expect(at(world, 0)).toMatchObject({ x: 20, y: 10 });
	});

	test("refused: walks back, and can get new orders", async () => {
		const { world, commands, order, refuse, events } = connected([[SOLDIER, 10, 10]]);
		order([1], 20, 10);
		run(world, 1);
		await refuse("occupied");
		expect(events.at(-1)).toEqual({ type: "refused", reason: "occupied" });
		expect(at(world, 0)).toMatchObject({ animation: 1, x: expect.closeTo(13.5) });
		run(world, 2);
		expect(at(world, 0)).toMatchObject({ x: 10, y: 10, animation: 0 });
		order([1], 5, 10);
		expect(commands[1]).toEqual({ type: "move", moves: [move([SOLDIER, 10, 10], 5, 10)] });
	});

	test("refused after a newer order: goes on with that one", async () => {
		const { world, commands, order, refuse, acceptMove } = connected([[SOLDIER, 10, 10]]);
		order([1], 20, 10);
		order([1], 10, 30);
		await refuse("occupied");
		expect(commands[1]).toEqual({ type: "move", moves: [move([SOLDIER, 10, 10], 10, 30)] });
		await acceptMove();
		run(world, 10);
		expect(at(world, 0)).toMatchObject({ x: 10, y: 30 });
	});

	test("refused with a place that can not be walked to: put there", async () => {
		const { world, order, refuse } = connected([[SOLDIER, 50, 50], [HOUSE, 51, 51]]);
		order([1], 60, 50);
		run(world, 3);
		await refuse("occupied");
		expect(at(world, 0)).toMatchObject({ x: 50, y: 50, animation: 0 });
	});

	test("a unit that was removed on the way", async () => {
		const { world, commands, order, accept } = connected([[SOLDIER, 10, 10], [ARCHER, 11, 10]]);
		world.dispatch({ type: "sell", id: 1 });
		order([1, 2], 30, 10);
		run(world, 0.5);
		await accept([{ type: "removed", item: ref(SOLDIER, 10, 10) }]);
		run(world, 0.5);
		expect([...world.things.keys()]).toEqual([2]);
		expect(commands[1]).toMatchObject({ moves: [{ item: ref(ARCHER, 11, 10) }] });
	});

	test("an order is dropped if all its units are gone", async () => {
		const { world, commands, order, accept } = connected([[SOLDIER, 10, 10]]);
		world.dispatch({ type: "sell", id: 1 });
		order([1], 30, 10);
		await accept([{ type: "removed", item: ref(SOLDIER, 10, 10) }]);
		expect(commands).toHaveLength(1);
		order([1], 40, 10);
		expect(commands).toHaveLength(1);
	});

	test("sold while walking: the server knows the unit at its new place", async () => {
		const { world, commands, order, acceptMove } = connected([[SOLDIER, 10, 10]]);
		order([1], 20, 10);
		world.dispatch({ type: "sell", id: 1 });
		run(world, 0.5);
		await acceptMove();
		expect(commands[1]).toEqual({ type: "sell", item: ref(SOLDIER, 20, 10) });
	});

	test("the server has another place for it: goes there", async () => {
		const { world, order, accept } = connected([[SOLDIER, 10, 10]]);
		order([1], 20, 10);
		await accept([changed([SOLDIER, 10, 10], [SOLDIER, 20, 12])]);
		run(world, 10);
		expect(at(world, 0)).toMatchObject({ x: 20, y: 12, animation: 0 });
	});
});

describe("changes", () => {
	/** Lets the server do something without a relation to the command. */
	async function apply(items: Item[], changes: Change[]) {
		const game = connected([...items, [WALL, 90, 90]]);
		game.world.dispatch({ type: "sell", id: items.length + 1 });
		game.events.length = 0;
		await game.accept(changes);
		return game;
	}

	test("keep the id", async () => {
		const { world, events } = await apply([[HOUSE, 20, 20], [SOLDIER, 5, 5]],
			[changed([SOLDIER, 5, 5], [SOLDIER, 8, 8]), changed([HOUSE, 20, 20], [HOUSE, 30, 30, 1, 777])]);
		expect(world.things.get(1)).toMatchObject({ x: 30, y: 30, orientation: 1, direction: 1, ready: 777 });
		expect(world.things.get(2)).toMatchObject({ x: 8, y: 8 });
		expect(events).toEqual([{ type: "changed", thing: at(world, 0) }]);
	});

	test.each([false, true])("one takes the place of another, reversed: %s", async reversed => {
		const changes = [changed([HOUSE, 20, 20], [HOUSE, 30, 20]), changed([HOUSE, 30, 20], [HOUSE, 40, 20])];
		const { world } = await apply([[HOUSE, 20, 20], [HOUSE, 30, 20]], reversed ? changes.reverse() : changes);
		expect(positions(all(world).slice(0, 2))).toEqual([[30, 20], [40, 20]]);
	});

	test("removed and added at the same place", async () => {
		const { world } = await apply([[HOUSE, 20, 20]], [{ type: "added", item: item([HOUSE, 20, 20]) }, { type: "removed", item: ref(HOUSE, 20, 20) }]);
		expect(world.things.has(1)).toBe(false);
		expect(all(world).filter(({ x, y }) => x === 20 && y === 20)).toHaveLength(1);
	});

	test("of identical things each is only used once", async () => {
		const { world } = await apply([[SOLDIER, 5, 5], [SOLDIER, 5, 5], [SOLDIER, 5, 5]],
			[{ type: "removed", item: ref(SOLDIER, 5, 5) }, changed([SOLDIER, 5, 5], [SOLDIER, 6, 6]), changed([SOLDIER, 5, 5], [SOLDIER, 7, 7])]);
		expect(positions(all(world).filter(thing => thing.kind.unit)).sort()).toEqual([[6, 6], [7, 7]]);
	});

	test("another kind is another thing", async () => {
		const { world, events } = await apply([[HOUSE, 20, 20]], [changed([HOUSE, 20, 20], [FARM, 20, 20])]);
		expect(world.things.has(1)).toBe(false);
		expect(events.map(event => event.type)).toEqual(["removed", "added"]);
	});

	test("things that are not known break nothing", async () => {
		const { world } = await apply([[SOLDIER, 5, 5]], [
			{ type: "removed", item: ref(HOUSE, 1, 1) }, { type: "added", item: item([99, 1, 1]) },
			changed([99, 2, 2], [99, 3, 3]), changed([HOUSE, 50, 50], [HOUSE, 60, 60]),
		]);
		expect(positions(all(world))).toContainEqual([60, 60]);
	});

	test("the unit that was ordered moves, not an identical one next to it", async () => {
		const { world, order, acceptMove } = connected([[SOLDIER, 5, 5], [SOLDIER, 5, 5], [SOLDIER, 5, 5]]);
		order([2, 3], 20, 5);
		await acceptMove();
		arrive(world, 10);
		expect(at(world, 0)).toMatchObject({ x: 5, y: 5 });
		expect(new Set(positions(all(world).slice(1)).map(String)).size).toBe(2);
	});

	test("a chain that the server made shorter", async () => {
		const { world, commands, order, accept } = connected([[SOLDIER, 50, 50], [SOLDIER, 51, 50]]);
		order([1, 2], 52, 50);
		expect(commands).toEqual([{ type: "move", moves: [move([SOLDIER, 50, 50], 51, 50), move([SOLDIER, 51, 50], 52, 50)] }]);
		await accept([changed([SOLDIER, 50, 50], [SOLDIER, 52, 50])]);	// as if the other one had not moved
		run(world, 3);
		expect(positions(all(world))).toEqual([[51, 50], [52, 50]]);
		order([1], 80, 80);
		expect(commands[1]).toMatchObject({ moves: [{ item: ref(SOLDIER, 51, 50) }] });
	});
});

describe("collect", () => {
	const farm = (ready: number | null): Item => [FARM, 20, 20, 0, ready];

	test("tells what was gained", async () => {
		const { world, commands, events, accept } = connected([farm(TIME)]);
		world.dispatch({ type: "collect", id: 1 });
		expect(commands).toEqual([{ type: "collect", item: ref(FARM, 20, 20) }]);
		expect(at(world, 0).ready).toBe(TIME);
		expect(events).toEqual([]);
		await accept([changed([FARM, 20, 20], farm(TIME + 60))], { resources: { ...RESOURCES, food: 155, wood: 90 } });
		expect(at(world, 0).ready).toBe(TIME + 60);
		expect(events).toEqual([{ type: "status" }, { type: "changed", thing: at(world, 0) }, { type: "collected", thing: at(world, 0), gained: { resource: "food", amount: 55 } }]);
	});

	test("a building that can not be collected again without the player choosing something", async () => {
		const { world, commands, events, accept, wait } = connected([farm(TIME)]);
		world.dispatch({ type: "collect", id: 1 });
		await accept([changed([FARM, 20, 20], farm(null))], { resources: { ...RESOURCES, food: 101 } });
		expect(at(world, 0).ready).toBeNull();
		expect(events.at(-1)).toMatchObject({ type: "collected", gained: { resource: "food", amount: 1 } });
		wait(1e6);
		world.dispatch({ type: "collect", id: 1 });
		expect(commands).toHaveLength(1);
	});

	test("only when it is ready", () => {
		const { world, commands, events, wait } = connected([farm(TIME + 10), [FARM, 30, 30], [HOUSE, 40, 40, 0, TIME]]);
		for (const id of [1, 2, 3, 99]) world.dispatch({ type: "collect", id });
		expect(commands).toEqual([]);
		wait(10);
		world.dispatch({ type: "collect", id: 1 });
		expect(commands).toHaveLength(1);
		expect(events).toEqual([]);
	});

	test("a second time while waiting is ignored, also if it was not sent yet", async () => {
		const { world, commands, accept, refuse, waiting } = connected([farm(TIME), [FARM, 30, 30, 0, TIME]]);
		for (const id of [1, 2, 1, 2]) world.dispatch({ type: "collect", id });
		await accept([changed([FARM, 20, 20], farm(TIME + 60))]);
		world.dispatch({ type: "collect", id: 1 });
		world.dispatch({ type: "collect", id: 2 });
		await refuse("notEnough", "wood");
		expect(waiting()).toBe(0);
		expect(commands).toHaveLength(2);
		world.dispatch({ type: "collect", id: 2 });
		expect(commands).toHaveLength(3);
	});

	test("the refusal says what is missing", async () => {
		const { world, events, refuse } = connected([farm(TIME)]);
		world.dispatch({ type: "collect", id: 1 });
		await refuse("notEnough", "wood");
		expect(events).toEqual([{ type: "refused", reason: "notEnough", resource: "wood" }]);
		expect(at(world, 0).ready).toBe(TIME);
	});
});

describe("sell", () => {
	test("removes it after the answer", async () => {
		const { world, commands, events, accept } = connected([[HOUSE, 20, 20], [HOUSE, 20, 20]]);
		const second = at(world, 1);
		world.dispatch({ type: "sell", id: 2 });
		world.dispatch({ type: "sell", id: 2 });
		expect(world.things.size).toBe(2);
		await accept([{ type: "removed", item: ref(HOUSE, 20, 20) }], { resources: { ...RESOURCES, gold: 105 } });
		expect(commands).toHaveLength(1);
		expect([...world.things.keys()]).toEqual([1]);
		expect(events).toEqual([{ type: "status" }, { type: "removed", thing: second }]);
	});

	test("what can not be sold is refused without asking", () => {
		const { world, commands, events } = connected([[STATUE, 20, 20]]);
		world.dispatch({ type: "sell", id: 1 });
		world.dispatch({ type: "sell", id: 99 });
		expect(commands).toEqual([]);
		expect(events).toEqual([{ type: "refused", reason: "notAllowed" }]);
	});
});

describe.each<Refusal>(["takenOver", "readOnly", "offline"])("after %s", reason => {
	test("nothing is sent any more", async () => {
		const { world, commands, events, order, refuse } = connected([[SOLDIER, 10, 10], [FARM, 20, 20, 0, TIME], [SOLDIER, 40, 40]]);
		order([1], 15, 10);
		order([3], 50, 40);
		world.dispatch({ type: "sell", id: 2 });
		world.dispatch({ type: "startBuilding", kind: { ...KINDS[HOUSE]!, id: HOUSE } });
		run(world, 1);
		events.length = 0;
		await refuse(reason);
		expect(events).toEqual([{ type: "refused", reason }, { type: "placement" }]);
		expect(world.placement).toBeNull();
		run(world, 10);
		expect(positions(all(world))).toEqual([[10, 10], [20, 20], [40, 40]]);

		events.length = 0;
		world.dispatch({ type: "collect", id: 2 });
		world.dispatch({ type: "sell", id: 2 });
		order([1], 15, 10);
		world.dispatch({ type: "startMoving", id: 2 });
		world.dispatch({ type: "place", x: 60, y: 60 });
		world.dispatch({ type: "confirm" });
		run(world, 1);
		expect(events.filter(event => event.type === "refused")).toEqual(Array(4).fill({ type: "refused", reason }));
		expect(world.placement).toBeNull();
		expect(at(world, 0)).toMatchObject({ x: 10, y: 10 });
		expect(commands).toHaveLength(1);
	});
});

test("a connection that breaks the rules and rejects counts as offline", async () => {
	const world = createWorld(village([[HOUSE, 20, 20]]), { send: () => Promise.reject(new Error("broken")) });
	const events = record(world);
	world.dispatch({ type: "sell", id: 1 });
	await new Promise(resolve => setTimeout(resolve));
	expect(events).toEqual([{ type: "refused", reason: "offline" }]);
});

test.each(["without a connection", "with a save that can not be changed"])("%s units walk, the rest is refused", which => {
	const { world, commands, order, events } = connected([[SOLDIER, 10, 10], [FARM, 20, 20, 0, TIME], [HOUSE, 40, 40]],
		{ readOnly: true }, which === "without a connection" ? { send: undefined } : {});
	order([1], 15, 10);
	run(world, 5);
	expect(at(world, 0)).toMatchObject({ x: 15, y: 10 });
	expect(events).toMatchObject([{ type: "selection" }, { type: "sent" }]);
	world.dispatch({ type: "collect", id: 2 });
	world.dispatch({ type: "sell", id: 2 });
	expect(events.slice(2)).toEqual(Array(2).fill({ type: "refused", reason: "readOnly" }));
	expect(commands).toEqual([]);
});

test("a listener can give the next order during an answer", async () => {
	const { world, commands, order, accept } = connected([[SOLDIER, 10, 10], [WALL, 50, 50]]);
	world.listen(event => { if (event.type === "removed") order([1], 20, 10); });
	world.dispatch({ type: "sell", id: 2 });
	await accept([{ type: "removed", item: ref(WALL, 50, 50) }]);
	expect(commands[1]).toEqual({ type: "move", moves: [move([SOLDIER, 10, 10], 20, 10)] });
});
