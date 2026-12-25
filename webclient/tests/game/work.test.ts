import { describe, expect, it, test } from "vitest";
import { activity, all, ARCHER, arrive, at, BARRACKS, connected, HOUSE, INN, item, kind, KINDS, MILL, MIXER, PEN, positions, RESOURCES, run, SHEEP, SOLDIER, STATUE, TIME, training, TREE, WALL, WORKER } from "./helpers.ts";
import type { Activity, Change, World } from "../../src/game/types.ts";
import type { Item } from "./helpers.ts";

const mill = (capacity = 2, inside: number[] = [], x = 30, y = 30): Item => [MILL, x, y, 0, null, true, activity({ capacity, inside })];
const tree = (more: Partial<Activity> = {}, ready: number | null = null): Item => [TREE, 30, 30, 0, ready, false, activity({ capacity: 1, ...more })];
const ref = (kind: number, x: number, y: number) => ({ kind, x, y });
const changed = (to: Item): Change => ({ type: "changed", from: ref(to[0], to[1], to[2]), item: item(to) });
const enter = (world: World, ids: number[], id: number) => {
	world.dispatch({ type: "select", ids });
	world.dispatch({ type: "enter", id });
};
const types = (commands: readonly { type: string }[]) => commands.map(({ type }) => type);

describe("enter", () => {
	test("walks next to it, then goes inside: the server is told where the units are first", async () => {
		const { world, commands, events, acceptMove, accept } = connected([mill(), [WORKER, 20, 30], [WORKER, 20, 31]]);
		enter(world, [2, 3], 1);
		run(world, 1);
		expect(types(commands)).toEqual(["move"]);
		await acceptMove();
		arrive(world, 5);
		expect(types(commands)).toEqual(["move", "enter"]);
		const places = positions(all(world).slice(1));
		for (const [x] of places) expect(x).toBe(28);
		const [, command] = commands;
		if (command?.type !== "enter") throw new Error();
		expect(command.target).toEqual(ref(MILL, 30, 30));
		expect(command.units).toHaveLength(2);
		for (const [x, y] of places) expect(command.units).toContainEqual(ref(WORKER, x!, y!));

		events.length = 0;
		await accept([changed(mill(2, [WORKER, WORKER])), ...command.units.map((item): Change => ({ type: "removed", item }))]);
		expect([...world.things.keys()]).toEqual([1]);
		expect(world.selection.size).toBe(0);
		expect(types(events).sort()).toEqual(["changed", "removed", "removed", "selection", "selection"]);
	});

	test("the command waits for the move if that was not answered yet", async () => {
		const { world, commands, acceptMove } = connected([mill(), [WORKER, 25, 30]]);
		enter(world, [2], 1);
		run(world, 5);
		expect(types(commands)).toEqual(["move"]);
		await acceptMove();
		expect(commands[1]).toMatchObject({ type: "enter", units: [ref(WORKER, 28, 30)] });
	});

	test("only workers work, only as many as fit, the nearest ones", () => {
		const { world, commands } = connected([mill(3, [WORKER]), [SOLDIER, 27, 30], [WORKER, 10, 30], [WORKER, 24, 30], [WORKER, 22, 30], [WORKER, 23, 32, 0, null, false]]);
		enter(world, [2, 3, 4, 5, 6], 1);
		expect(commands).toMatchObject([{ type: "move", moves: [{ item: { x: 24 } }, { item: { x: 22 } }] }]);
		expect(all(world).map(({ animation }) => animation)).toEqual([0, 0, 0, 1, 1, 0]);
	});

	test("any unit goes into a building for units", () => {
		const { world, commands } = connected([[INN, 30, 30, 0, null, true, activity({ capacity: 5 })], [SOLDIER, 20, 30], [WORKER, 20, 31]]);
		enter(world, [2, 3], 1);
		expect(commands).toMatchObject([{ moves: [{}, {}] }]);
	});

	test("those on their way count, but not for themselves", async () => {
		const { world, events, commands } = connected([mill(1), [WORKER, 10, 30], [WORKER, 10, 31]]);
		enter(world, [2], 1);
		enter(world, [2], 1);
		expect(events).not.toContainEqual({ type: "refused", reason: "full" });
		enter(world, [3], 1);
		expect(events).toContainEqual({ type: "refused", reason: "full" });
		expect(at(world, 2).animation).toBe(0);
		expect(commands).toHaveLength(1);
	});

	test("nobody waits long for stragglers", async () => {
		const { world, commands, acceptMove, accept } = connected([mill(), [WORKER, 25, 30], [WORKER, 25, 60]]);
		enter(world, [2, 3], 1);
		await acceptMove();
		run(world, 3);
		expect(commands[1]).toMatchObject({ type: "enter", units: [{ x: 28 }] });
		await accept([changed(mill(2, [WORKER])), { type: "removed", item: ref(WORKER, 28, 30) }]);
		run(world, 10);
		expect(commands[2]).toMatchObject({ type: "enter" });
		expect(commands).toHaveLength(3);
	});

	test("another order cancels it, also if the unit has arrived", async () => {
		const { world, commands, acceptMove } = connected([mill(), [WORKER, 20, 30]]);
		enter(world, [2], 1);
		run(world, 1);
		world.dispatch({ type: "walk", x: 10, y: 30 });
		await acceptMove();
		await acceptMove();
		run(world, 10);
		enter(world, [2], 1);
		run(world, 10);	// arrived, but the move was not answered
		world.dispatch({ type: "walk", x: 12, y: 30 });
		await acceptMove();
		await acceptMove();
		run(world, 10);
		expect(types(commands)).toEqual(["move", "move", "move", "move"]);
		expect(at(world, 1)).toMatchObject({ x: 12, y: 30 });
	});

	test("the target disappears", async () => {
		const { world, commands, accept, acceptMove } = connected([mill(), [WORKER, 20, 30]]);
		world.dispatch({ type: "sell", id: 1 });
		enter(world, [2], 1);
		await accept([{ type: "removed", item: ref(MILL, 30, 30) }]);
		await acceptMove();
		run(world, 10);
		expect(types(commands)).toEqual(["sell", "move"]);
		expect(at(world, 0)).toMatchObject({ x: 28, y: 30, animation: 0 });
	});

	test("the target fills up, or it is refused: they stay", async () => {
		const { world, commands, events, accept, acceptMove, refuse } = connected([mill(1), [WORKER, 20, 30], [WALL, 60, 60]]);
		enter(world, [2], 1);
		await acceptMove();
		run(world, 1);
		world.dispatch({ type: "sell", id: 3 });
		await accept([changed(mill(1, [WORKER]))]);
		run(world, 10);
		expect(types(commands)).toEqual(["move", "sell"]);
		world.dispatch({ type: "sell", id: 3 });
		await accept([changed(mill(1))]);
		enter(world, [2], 1);
		run(world, 1);
		expect(types(commands)).toEqual(["move", "sell", "sell", "enter"]);
		await refuse("full");
		run(world, 5);
		expect(events.at(-1)).toEqual({ type: "refused", reason: "full" });
		expect(at(world, 1)).toMatchObject({ x: 28, y: 30, animation: 0 });
		expect(commands).toHaveLength(4);
	});

	test("a refused move: they go back and do not enter", async () => {
		const { world, commands, refuse } = connected([mill(), [WORKER, 20, 30]]);
		enter(world, [2], 1);
		run(world, 5);
		await refuse("occupied");
		run(world, 5);
		expect(types(commands)).toEqual(["move"]);
		expect(at(world, 1)).toMatchObject({ x: 20, y: 30 });
	});

	test("a building between others: from as near as possible", async () => {
		const walls: Item[] = [];
		for (let x = 28; x <= 31; x++) for (let y = 28; y <= 31; y++) if (x < 29 || x > 30 || y < 29 || y > 30) walls.push([WALL, x, y]);
		const { world, commands, acceptMove } = connected([mill(), [WORKER, 20, 30], ...walls]);
		enter(world, [2], 1);
		await acceptMove();
		run(world, 10);
		expect(types(commands)).toEqual(["move", "enter"]);
		const { x, y } = at(world, 1);
		expect(Math.hypot(x - 30, y - 30)).toBeLessThan(4);
	});

	test("what can not be entered is refused", () => {
		const { world, events, commands } = connected([[HOUSE, 30, 30], mill(2, [], 40, 40).with(5, false).with(6, null) as Item, [WORKER, 20, 30]]);
		events.length = 0;
		enter(world, [3], 1);
		world.dispatch({ type: "enter", id: 2 });
		expect(events.slice(1)).toEqual(Array(2).fill({ type: "refused", reason: "notAllowed" }));
		expect(commands).toEqual([]);
	});

	test("read-only: walks there and stays", () => {
		const { world, events } = connected([mill(), [WORKER, 20, 30]], { readOnly: true });
		enter(world, [2], 1);
		arrive(world, 10);
		expect(at(world, 1)).toMatchObject({ x: 28, y: 30 });
		expect(types(events)).toEqual(["selection", "sent"]);
		world.dispatch({ type: "callWorker", id: 1 });
		expect(events.at(-1)).toEqual({ type: "refused", reason: "readOnly" });
	});
});

describe("harvest", () => {
	test("a tree is entered and collected, although it is not own", async () => {
		const { world, commands, events, accept, acceptMove, wait } = connected([tree(), [WORKER, 28, 30], [SOLDIER, 27, 27]]);
		enter(world, [2, 3], 1);
		await acceptMove();
		run(world, 3);
		expect(commands[1]).toMatchObject({ type: "enter", units: [{ kind: WORKER }], target: ref(TREE, 30, 30) });
		await accept([{ type: "removed", item: ref(WORKER, 29, 30) }, changed(tree({ inside: [WORKER], amount: 5 }, TIME + 60))]);
		world.dispatch({ type: "collect", id: 1 });
		expect(commands).toHaveLength(2);
		wait(60);
		world.dispatch({ type: "collect", id: 1 });
		world.dispatch({ type: "collect", id: 1 });
		const oak = at(world, 0);
		await accept([{ type: "removed", item: ref(TREE, 30, 30) }, { type: "added", item: item([WORKER, 30, 30]) }], { resources: { ...RESOURCES, wood: 105 } });
		expect(commands).toHaveLength(3);
		expect(events.at(-1)).toEqual({ type: "collected", thing: oak, gained: { resource: "wood", amount: 5 } });
		expect(all(world).map(({ kind }) => kind.id).sort()).toEqual([SOLDIER, WORKER]);
	});
});

test("only the kinds that the building accepts", () => {
	const { world, commands, events } = connected([[PEN, 30, 30, 0, null, true, activity({ capacity: 3 })], [SOLDIER, 25, 30], [SHEEP, 20, 30], [WORKER, 26, 30]]);
	enter(world, [2, 4], 1);
	expect(commands).toEqual([]);
	enter(world, [2, 3, 4], 1);
	expect(commands).toMatchObject([{ moves: [{ item: { kind: SHEEP } }] }]);
	world.dispatch({ type: "callWorker", id: 1 });
	expect(events.at(-1)).toEqual({ type: "refused", reason: "notAllowed" });
});

describe("capture", () => {
	const wild = (x = 30, y = 30): Item => [SHEEP, x, y, 0, null, false];
	const capture = (world: World, ids: number[], id = 1) => {
		world.dispatch({ type: "select", ids });
		world.dispatch({ type: "capture", id });
	};

	test("the nearest selected unit goes there, then the animal is own", async () => {
		const { world, commands, events, acceptMove, accept } = connected([wild(), [SOLDIER, 10, 30], [SOLDIER, 20, 30], [SOLDIER, 25, 30]]);
		capture(world, [2, 3]);
		expect(all(world).map(({ animation }) => animation)).toEqual([0, 0, 1, 0]);
		await acceptMove();
		run(world, 5);
		expect(commands[1]).toEqual({ type: "capture", unit: ref(SOLDIER, 29, 30), target: ref(SHEEP, 30, 30) });
		events.length = 0;
		await accept([{ type: "changed", from: ref(SHEEP, 30, 30), item: item([SHEEP, 30, 30]) }]);
		expect(at(world, 0).own).toBe(true);
		expect(events).toEqual([{ type: "changed", thing: at(world, 0) }]);
		expect(commands).toHaveLength(2);
	});

	const pen = (x: number, y: number, inside: number[] = []): Item => [PEN, x, y, 0, null, true, activity({ capacity: 1, inside })];

	test("the animal walks to the nearest pen with a free place and goes inside", async () => {
		const { world, commands, acceptMove, accept } = connected([wild(), [SOLDIER, 25, 30], pen(60, 30), pen(45, 30), pen(38, 30, [SHEEP])]);
		capture(world, [2]);
		await acceptMove();
		run(world, 5);
		await accept([{ type: "changed", from: ref(SHEEP, 30, 30), item: item([SHEEP, 36, 30]) }]);
		const sheep = at(world, 0);
		expect(sheep).toMatchObject({ x: 30, y: 30, animation: 1, own: true });
		run(world, 1);
		expect(sheep.x).toBeLessThan(36);
		await acceptMove();
		run(world, 10);
		expect(commands.at(-1)).toMatchObject({ type: "enter", units: [{ kind: SHEEP }], target: ref(PEN, 45, 30) });
	});

	test("without a pen it walks to where the server has it", async () => {
		const { world, commands, acceptMove, accept } = connected([wild(), [SOLDIER, 25, 30]]);
		capture(world, [2]);
		await acceptMove();
		run(world, 5);
		await accept([{ type: "changed", from: ref(SHEEP, 30, 30), item: item([SHEEP, 50, 40]) }]);
		expect(at(world, 0)).toMatchObject({ x: 30, y: 30, animation: 1 });
		run(world, 15);
		expect(at(world, 0)).toMatchObject({ x: 50, y: 40, animation: 0 });
		expect(types(commands)).toEqual(["move", "capture"]);
	});

	test("one is enough, and own animals or other things can not be caught", () => {
		const { world, commands, events } = connected([wild(), [SOLDIER, 10, 30], [SOLDIER, 20, 30], [SHEEP, 40, 40], [HOUSE, 50, 50]]);
		capture(world, [2]);
		capture(world, [3]);
		expect(at(world, 2).animation).toBe(0);
		expect(events.some(({ type }) => type === "refused")).toBe(false);
		capture(world, [3], 4);
		capture(world, [3], 5);
		expect(events.filter(({ type }) => type === "refused")).toEqual(Array(2).fill({ type: "refused", reason: "notAllowed" }));
		expect(commands).toHaveLength(1);
	});

	test("it is gone when the unit arrives", async () => {
		const { world, commands, acceptMove, accept } = connected([wild(), [SOLDIER, 20, 30], [WALL, 60, 60]]);
		capture(world, [2]);
		world.dispatch({ type: "sell", id: 3 });
		await acceptMove();
		await accept([{ type: "removed", item: ref(SHEEP, 30, 30) }]);
		run(world, 5);
		expect(types(commands)).toEqual(["move", "sell"]);
		expect(at(world, 0)).toMatchObject({ x: 29, y: 30, animation: 0 });
	});

	test("it is somewhere else: the unit follows", async () => {
		const { world, commands, acceptMove, accept } = connected([wild(), [SOLDIER, 20, 30], [WALL, 60, 60]]);
		capture(world, [2]);
		world.dispatch({ type: "sell", id: 3 });
		await acceptMove();
		await accept([{ type: "changed", from: ref(SHEEP, 30, 30), item: item(wild(30, 40)) }]);
		run(world, 5);
		await acceptMove();
		run(world, 5);
		expect(types(commands)).toEqual(["move", "sell", "move", "capture"]);
		expect(commands[3]).toMatchObject({ target: ref(SHEEP, 30, 40) });
		const { x, y } = at(world, 1);
		expect(Math.max(Math.abs(x - 30), Math.abs(y - 40))).toBe(1);
	});

	test("nobody can get to it", async () => {
		const { world, commands, events, acceptMove } = connected([wild(), [SOLDIER, 20, 30], [HOUSE, 31, 31]]);
		capture(world, [2]);
		await acceptMove();
		run(world, 5);
		expect(types(commands)).toEqual(["move"]);
		expect(events.at(-1)).toEqual({ type: "refused", reason: "occupied" });
	});

	test("another order cancels it; read-only: only walks there", async () => {
		const { world, commands, acceptMove } = connected([wild(), [SOLDIER, 20, 30]]);
		capture(world, [2]);
		world.dispatch({ type: "walk", x: 10, y: 30 });
		await acceptMove();
		await acceptMove();
		run(world, 10);
		expect(types(commands)).toEqual(["move", "move"]);

		const looking = connected([wild(), [SOLDIER, 20, 30]], { readOnly: true });
		capture(looking.world, [2]);
		run(looking.world, 5);
		expect(at(looking.world, 1)).toMatchObject({ x: 29, y: 30 });
		expect(types(looking.events)).toEqual(["selection", "sent"]);
	});
});

describe("callWorker", () => {
	test("takes the nearest one that has nothing to do", () => {
		const { world, commands } = connected([mill(3), mill(3, [], 60, 30), [WORKER, 25, 30], [WORKER, 20, 30], [WORKER, 28, 40, 0, null, false], [SOLDIER, 28, 30]]);
		world.dispatch({ type: "callWorker", id: 1 });
		expect(at(world, 2).animation).toBe(1);
		world.dispatch({ type: "callWorker", id: 2 });
		expect(at(world, 3).animation).toBe(1);
		expect(commands).toHaveLength(1);
		expect(world.selection.size).toBe(0);
	});

	test("refused if there is none or no place", () => {
		const { world, events } = connected([mill(1), [WORKER, 25, 30], mill(1, [], 60, 60), mill(1, [WORKER], 70, 70)]);
		world.dispatch({ type: "callWorker", id: 1 });
		world.dispatch({ type: "callWorker", id: 1 });
		world.dispatch({ type: "callWorker", id: 3 });
		world.dispatch({ type: "callWorker", id: 4 });
		expect(events).toEqual([{ type: "refused", reason: "full" }, { type: "refused", reason: "notFound" }, { type: "refused", reason: "full" }]);
	});
});

describe("training that is over", () => {
	const barracks = (activity: Activity | null): Item => [BARRACKS, 30, 30, 0, null, activity === null, activity];

	test("is finished by itself, one after the other", async () => {
		const { world, commands, events, wait, accept } = connected([barracks(training(TIME + 10, 2))]);
		run(world, 1);
		expect(commands).toEqual([]);
		wait(10);
		run(world, 1);
		expect(commands).toEqual([{ type: "finishTraining", item: ref(BARRACKS, 30, 30) }]);
		await accept([changed(barracks(training(TIME + 20))), { type: "added", item: item([WORKER, 31, 31]) }]);
		run(world, 1);
		expect(commands).toHaveLength(1);
		wait(10);
		run(world, 1);
		await accept([changed(barracks(null)), { type: "added", item: item([WORKER, 31, 31]) }]);
		run(world, 1);
		expect(commands).toHaveLength(2);
		expect(all(world)).toHaveLength(3);
		expect(events.some(({ type }) => type === "refused")).toBe(false);
	});

	test("refused: told once, tried again after growing pauses", async () => {
		const { world, commands, events, wait, refuse } = connected([barracks(training(TIME - 5))]);
		const pauses = [];
		world.update(0.1);
		for (let i = 0; i < 6; i++) {
			await refuse("population");
			let seconds = 0;
			for (const count = commands.length; commands.length === count && seconds < 1000; seconds++) {
				wait(1);
				world.update(0.1);
			}
			pauses.push(seconds);
		}
		expect(pauses).toEqual([30, 60, 120, 240, 300, 300]);
		expect(events).toEqual([{ type: "refused", reason: "population" }]);
	});

	test("tried again at once when the status changes", async () => {
		const { world, commands, refuse, accept } = connected([barracks(training(TIME)), [HOUSE, 60, 60]]);
		world.update(0.1);
		await refuse("population");
		world.dispatch({ type: "sell", id: 2 });
		world.update(0.1);
		expect(types(commands)).toEqual(["finishTraining", "sell"]);
		await accept([{ type: "removed", item: ref(HOUSE, 60, 60) }], { population: { used: 1, limit: 20 } });
		world.update(0.1);
		expect(types(commands)).toEqual(["finishTraining", "sell", "finishTraining"]);
	});

	test("the clock of the server is a little behind: nobody hears of it", async () => {
		const { world, commands, events, wait, refuse } = connected([barracks(training(TIME))]);
		world.update(0.1);
		await refuse("notReady");
		wait(3);
		world.update(0.1);
		expect(commands).toHaveLength(2);
		expect(events).toEqual([]);
	});

	test("nothing is sent in read-only mode", () => {
		const { world, commands, events } = connected([barracks(training(TIME))], { readOnly: true });
		run(world, 1);
		expect([commands, events]).toEqual([[], []]);
	});
});

test("units that can not walk are not sent", () => {
	const { world, commands } = connected([[INN, 30, 30, 0, null, true, activity({ capacity: 5 })], [STATUE, 20, 30]]);
	enter(world, [2], 1);
	expect(commands).toEqual([]);
});

describe("putting a unit into the soul mixer", () => {
	const kinds = { ...KINDS, [MIXER]: kind(false, 2, { accepts: [SOLDIER, ARCHER], window: "mixer" }) };
	const start = (inside: number[]) => connected([[MIXER, 50, 50, 0, null, true, activity({ capacity: 2, inside })], [SOLDIER, 10, 10], [ARCHER, 90, 90]], { kinds });

	it("needs no walking", () => {
		const { world, commands } = start([]);
		world.dispatch({ type: "put", id: at(world, 0).id, kind: ARCHER, instead: null });
		world.dispatch({ type: "put", id: at(world, 0).id, kind: ARCHER, instead: null });	// there is only one
		expect(commands).toEqual([{ type: "enter", units: [{ kind: ARCHER, x: 90, y: 90 }], target: { kind: MIXER, x: 50, y: 50 } }]);
	});

	it("the one in this place comes out first", async () => {
		const { world, commands, accept } = start([ARCHER, ARCHER]);
		const { id } = at(world, 0), item = { kind: MIXER, x: 50, y: 50 };
		world.dispatch({ type: "put", id, kind: SOLDIER, instead: null });
		expect(commands).toEqual([]);	// full
		world.dispatch({ type: "put", id, kind: SOLDIER, instead: ARCHER });
		expect(commands).toEqual([{ type: "leave", item, kind: ARCHER }]);
		await accept([{ type: "changed", from: item, item: { ...item, orientation: 0, ready: null, own: true, enemy: false, activity: activity({ capacity: 2, inside: [ARCHER] }) } }]);
		expect(commands.at(-1)).toEqual({ type: "enter", units: [{ kind: SOLDIER, x: 10, y: 10 }], target: item });
	});
});
