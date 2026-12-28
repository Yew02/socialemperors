// Upgrades, helpers, storage, land and market: the server does it, the world shows it.
import { describe, expect, test } from "vitest";
import { activity, all, at, BARRACKS, CASTLE, connected, HOUSE, item, kind, kindOf, MILL, MIXER, run, SOLDIER, STATUE, TIME, training, WALL, WORKER } from "./helpers.ts";
import type { Action, Activity, Change, Command, Goal, Price, Reward, Status, Watch, World } from "../../src/game/types.ts";
import type { Item } from "./helpers.ts";

const gold: Price = { resource: "gold", amount: 5 };
const barracks = (activity: Activity | null = null): Item => [BARRACKS, 30, 30, 0, null, activity === null, activity];
const helpers = (hired: number) => activity({ helpers: { names: ["Ann", "Bob", "Cid"], hired, price: gold } });
const here = { kind: BARRACKS, x: 30, y: 30 };
const changed = (to: Item): Change => ({ type: "changed", from: here, item: item(to) });

test.each<[Action, Command, Activity | null]>([
	[{ type: "leave", id: 1, kind: WORKER }, { type: "leave", item: here, kind: WORKER }, activity({ inside: [WORKER] })],
	[{ type: "leave", id: 1, kind: null }, { type: "leave", item: here, kind: null }, activity({ inside: [WORKER] })],
	[{ type: "hours", id: 1, choice: 2 }, { type: "hours", item: here, choice: 2 }, null],
	[{ type: "speedUp", id: 1 }, { type: "speedUp", item: here }, training(TIME + 50)],
	[{ type: "upgrade", id: 1 }, { type: "upgrade", item: here }, null],
	[{ type: "store", id: 1 }, { type: "store", item: here }, null],
	[{ type: "buyLand", land: 8, resource: "cash" }, { type: "buyLand", id: 8, resource: "cash" }, null],
	[{ type: "sellStored", kind: WALL }, { type: "sellStored", kind: WALL }, null],
	[{ type: "enlargeStorage" }, { type: "enlargeStorage" }, null],
	[{ type: "claimDaily" }, { type: "claimDaily" }, null],
	[{ type: "skipGoal", goal: 4 }, { type: "skipGoal", id: 4 }, null],
	[{ type: "buyPack", pack: 3, count: 5 }, { type: "buyPack", id: 3, count: 5 }, null],
	[{ type: "buyOffer", offer: 3, picks: [SOLDIER] }, { type: "buyOffer", id: 3, picks: [SOLDIER] }, null],
	[{ type: "powerUp", id: 1 }, { type: "powerUp", item: here }, activity({ inside: [SOLDIER, SOLDIER], mix: gold })],
	[{ type: "mix", id: 1 }, { type: "mix", item: here }, activity({ inside: [SOLDIER, SOLDIER], mix: gold })],
	[{ type: "nest", nest: "dragons", do: "activate", resource: "cash" }, { type: "nest", nest: "dragons", do: "activate", resource: "cash" }, null],
	[{ type: "nest", nest: "monsters", do: "step" }, { type: "nest", nest: "monsters", do: "step" }, null],
	[{ type: "takeUnit", kind: SOLDIER }, { type: "takeUnit", kind: SOLDIER }, null],
])("%o is sent once", async (action, command, busy) => {
	const { world, commands, waiting, refuse } = connected([barracks(busy)]);
	world.dispatch(action);
	world.dispatch(action);
	expect(commands).toEqual([command]);
	await refuse("notEnough");
	expect(waiting()).toBe(0);
	world.dispatch(action);
	expect(commands).toHaveLength(2);
});

describe("quick clicks", () => {
	test.each<[Action, Activity | null]>([
		[{ type: "train", id: 1 }, null], [{ type: "trade", resource: "wood", buy: true }, null],
		[{ type: "cancelTraining", id: 1 }, training(TIME + 50, 20)], [{ type: "hire", id: 1 }, helpers(0)],
	])("%o up to 10 times", async (action, busy) => {
		const { world, commands, accept, waiting } = connected([barracks(busy)]);
		for (let i = 0; i < 15; i++) world.dispatch(action);
		for (let i = 0; i < 10; i++) await accept([]);
		expect(waiting()).toBe(0);
		expect(commands).toHaveLength(10);
	});

	test("training only up to the limit, one more tells the player", async () => {
		const { world, commands, events, accept, refuse } = connected([barracks(training(TIME + 50, 3))]);
		for (let i = 0; i < 6; i++) world.dispatch({ type: "train", id: 1 });
		await accept([changed(barracks(training(TIME + 50, 4)))]);
		await accept([changed(barracks(training(TIME + 50, 5)))]);
		expect(commands).toHaveLength(2);
		world.dispatch({ type: "train", id: 1 });
		await refuse("limit");
		expect(events.at(-1)).toEqual({ type: "refused", reason: "limit" });
	});

	test("the rest is forgotten after a refusal", async () => {
		const { world, commands, events, refuse } = connected([barracks()]);
		for (let i = 0; i < 5; i++) world.dispatch({ type: "train", id: 1 });
		world.dispatch({ type: "trade", resource: "wood", buy: false });
		await refuse("notEnough", "food");
		expect(commands).toEqual([{ type: "train", item: here }, { type: "trade", resource: "wood", buy: false }]);
		expect(events).toEqual([{ type: "refused", reason: "notEnough", resource: "food" }]);
	});

	test("more helpers than needed", async () => {
		const { world, commands, events, accept } = connected([barracks(helpers(2))]);
		for (let i = 0; i < 3; i++) world.dispatch({ type: "hire", id: 1 });
		await accept([changed(barracks())]);
		expect(commands).toHaveLength(1);
		expect(events).toEqual([{ type: "changed", thing: at(world, 0) }]);
	});

	test("a building that is training is not own, but takes orders", async () => {
		const { world, commands, accept } = connected([barracks()]);
		world.dispatch({ type: "train", id: 1 });
		await accept([changed(barracks(training(TIME + 50)))]);
		expect(at(world, 0)).toMatchObject({ own: false, activity: { training: { count: 1 } } });
		world.dispatch({ type: "train", id: 1 });
		world.dispatch({ type: "cancelTraining", id: 1 });
		await accept([changed(barracks(training(TIME + 50, 2)))]);
		expect(commands.map(({ type }) => type)).toEqual(["train", "train", "cancelTraining"]);
	});
});

test("what is impossible or somebody else's is refused without asking", () => {
	const { world, commands, events } = connected([[HOUSE, 30, 30, 0, null, false], [HOUSE, 40, 40]]);
	const actions: Action[] = [
		{ type: "store", id: 1 }, { type: "leave", id: 1, kind: null }, { type: "hours", id: 1, choice: 1 }, { type: "hire", id: 1 }, { type: "speedUp", id: 1 },
		{ type: "train", id: 2 }, { type: "upgrade", id: 2 },
	];
	for (const action of actions) world.dispatch(action);
	world.dispatch({ type: "train", id: 99 });
	expect(commands).toEqual([]);
	expect(events).toEqual(actions.map(() => ({ type: "refused", reason: "notAllowed" })));
});

test("an upgrade is another thing, which is selected if the old one was", async () => {
	const { world, events, accept } = connected([barracks()]);
	world.dispatch({ type: "select", ids: [1] });
	world.dispatch({ type: "upgrade", id: 1 });
	events.length = 0;
	await accept([changed([CASTLE, 30, 30, 1])]);
	expect([...world.things.keys()]).toEqual([2]);
	expect([...world.selection]).toEqual([2]);
	expect(events.map(({ type }) => type)).toEqual(["removed", "added", "selection"]);
});

test("a worker on the way goes into the upgraded building", async () => {
	const kinds = { [MILL]: { ...kindOf(MILL), upgrade: { kind: 50, name: "", price: gold, level: 1 } }, 50: kind(false, 2, { accepts: "workers" }), [WORKER]: kindOf(WORKER) };
	const { world, commands, accept, acceptMove } = connected([[MILL, 30, 30, 0, null, true, activity({ capacity: 1 })], [WORKER, 20, 30]], { kinds });
	world.dispatch({ type: "upgrade", id: 1 });
	world.dispatch({ type: "callWorker", id: 1 });
	await accept([{ type: "changed", from: { kind: MILL, x: 30, y: 30 }, item: item([50, 30, 30, 0, null, true, activity({ capacity: 1 })]) }]);
	await acceptMove();
	for (let i = 0; i < 100; i++) world.update(0.1);
	expect(commands[2]).toMatchObject({ type: "enter", target: { kind: 50 } });
});

describe("answers", () => {
	test("`changed` only if something is different, once", async () => {
		const { world, events, accept } = connected([barracks(training(TIME + 50)), [HOUSE, 60, 60], [SOLDIER, 5, 5], [WALL, 80, 80]]);
		const [first, house, soldier] = all(world);
		world.dispatch({ type: "sell", id: 4 });
		await accept([
			changed(barracks(training(TIME + 50))),
			{ type: "changed", from: { kind: HOUSE, x: 60, y: 60 }, item: item([HOUSE, 62, 60, 1, 99]) },
			{ type: "changed", from: { kind: SOLDIER, x: 5, y: 5 }, item: item([SOLDIER, 7, 7]) },
		]);
		expect(events).toEqual([{ type: "changed", thing: house }]);
		expect(soldier).toMatchObject({ x: 7 });
		world.dispatch({ type: "speedUp", id: 1 });
		await accept([changed(barracks(training(TIME + 90)))]);
		expect(events).toHaveLength(2);
		expect(events[1]).toEqual({ type: "changed", thing: first });
	});

	test("the whole status is taken over, a new level is told after it", async () => {
		const { world, events, accept } = connected([barracks()]);
		const levels = [{ level: 8, name: "Baron", reward: gold, unlocked: [WALL] }];
		const status: Partial<Status> = {
			level: 8, population: { used: 3, limit: 20 }, storage: [{ kind: WALL, count: 2, sell: gold }], unitStorage: { units: [], capacity: 5, enlarge: gold },
			training: { [WORKER]: { prices: [gold], seconds: 10, population: 1 } },
			market: { amount: 100, offers: [{ resource: "wood", buy: 9, sell: 3 }], left: 5, until: null },
		};
		world.listen(({ type }) => { if (type === "levelUp") expect(world.status.level).toBe(8); });
		world.dispatch({ type: "trade", resource: "wood", buy: true });
		await accept([], status, { levels, kinds: { 77: kind(true) } });
		expect(world.status).toMatchObject({ ...status, player: { id: "1" }, readOnly: false });
		expect(events).toEqual([{ type: "status" }, { type: "levelUp", levels }]);
		expect(world.kind(77)).toMatchObject({ id: 77, unit: true });
		expect(world.kind(78)).toBeNull();
	});

	test("bought land can be built on", async () => {
		const { world, accept } = connected([], { land: [{ x: 20, y: 20, width: 20, height: 20 }] });
		world.dispatch({ type: "startBuilding", kind: kindOf(HOUSE) });
		world.dispatch({ type: "place", x: 45, y: 30 });
		expect(world.placement!.allowed).toBe(false);
		world.dispatch({ type: "buyLand", land: 9, resource: "gold" });
		const land = [{ x: 20, y: 20, width: 20, height: 20 }, { x: 40, y: 20, width: 20, height: 20 }];
		await accept([], { land });
		expect(world.land).toEqual(land);
		expect(world.placement!.allowed).toBe(true);
	});
});

describe("goals, rewards and surprises", () => {
	const goal = (more: Partial<Goal> = {}): Goal => ({
		id: 4, title: "", text: "", image: null, person: null, reward: gold, done: 0, needed: 3, skip: null, watch: "zoom", possible: true, ...more,
	});

	test("are told after the status and before the level", async () => {
		const { world, events, accept } = connected([barracks()]);
		const got: Reward[] = [{ kind: SOLDIER, count: 2 }, { resource: "mana", amount: 1 }], levels = [{ level: 8, name: "", reward: null, unlocked: [] }];
		world.listen(({ type }) => { if (type === "got") expect(world.status.level).toBe(8); });
		for (const [action, by] of [
			[{ type: "buyPack", pack: 1, count: 1 }, "buyPack"], [{ type: "claimDaily" }, "claimDaily"],
			[{ type: "nest", nest: "dragons", do: "take" }, "nest"], [{ type: "buyOffer", offer: 1, picks: [] }, "buyOffer"],
		] as const) {
			world.dispatch(action);
			events.length = 0;
			await accept([], { level: 8, xp: world.status.xp + 1 }, { goals: [goal()], got, levels });
			expect(events).toEqual([{ type: "status" }, { type: "goals", goals: [goal()] }, { type: "got", by, rewards: got }, { type: "levelUp", levels }]);
		}
		world.dispatch({ type: "claimDaily" });
		events.length = 0;
		await accept([]);
		expect(events).toEqual([]);
	});

	const did = (world: World, times = 1, watch: Watch = "zoom") => { for (let i = 0; i < times; i++) world.dispatch({ type: "did", watch }); };

	test("`did` is collected and sent once per second", async () => {
		const { world, commands, waiting, accept } = connected([], { goals: [goal({ needed: 50 }), goal({ watch: "box" })] });
		did(world, 3);
		did(world, 1, "box");
		run(world, 0.5);
		expect(commands).toEqual([]);
		run(world, 0.6);
		expect(commands).toEqual([{ type: "did", watch: "zoom", count: 3 }]);
		did(world, 2);
		run(world, 3);
		await accept([]);
		expect(commands[1]).toEqual({ type: "did", watch: "box", count: 1 });
		run(world, 3);
		await accept([]);
		run(world, 0.1);
		expect(commands[2]).toEqual({ type: "did", watch: "zoom", count: 2 });
		await accept([], { goals: [] });
		run(world, 3);
		expect(waiting()).toBe(0);
	});

	test("`did` is not sent without such a goal, or if nothing can be sent", () => {
		for (const more of [{ goals: [] }, { goals: [goal({ done: 3 }), goal({ watch: null })] }, { goals: [goal()], readOnly: true }]) {
			const { world, commands, events } = connected([], more);
			did(world);
			run(world, 2);
			expect([commands, events]).toEqual([[], []]);
		}
	});

	test("a refused `did` is not told", async () => {
		const { world, commands, events, refuse } = connected([], { goals: [goal()] });
		did(world);
		run(world, 1.1);
		await refuse("notAllowed");
		expect(commands).toHaveLength(1);
		expect(events).toEqual([]);
	});

	test("the soul mixer: a surprise is trained and comes out", async () => {
		const mixer = (activity: Activity): Item => [MIXER, 30, 30, 0, null, true, activity], from = { kind: MIXER, x: 30, y: 30 };
		const { world, commands, events, accept } = connected([mixer(activity({ inside: [SOLDIER, SOLDIER], mix: gold }))]);
		world.dispatch({ type: "mix", id: 1 });
		const surprise = { ...training(TIME).training!, kind: null };
		await accept([{ type: "changed", from, item: item(mixer(activity({ training: surprise }))) }]);
		expect(events).toEqual([{ type: "changed", thing: at(world, 0) }]);
		world.update(0.1);
		expect(commands[1]).toEqual({ type: "finishTraining", item: from });
		world.dispatch({ type: "mix", id: 1 });
		await accept([{ type: "changed", from, item: item(mixer(activity())) }]);
		expect(commands).toHaveLength(2);	// nothing to mix any more
	});
});

describe("placing out of the storage", () => {
	const storage = (count: number, kind = WALL) => count ? [{ kind, count, sell: gold }] : [];

	test("goes on until nothing is left", async () => {
		const { world, commands, accept } = connected([], { storage: storage(2) });
		world.dispatch({ type: "startBuilding", kind: kindOf(WALL), stored: true });
		for (const x of [30, 31]) {
			world.dispatch({ type: "place", x, y: 30 });
			expect(world.placement).toMatchObject({ stored: true, allowed: true, waiting: false });
			world.dispatch({ type: "confirm" });
			await accept([{ type: "added", item: item([WALL, x, 30]) }], { storage: storage(31 - x) });
		}
		expect(commands).toEqual([30, 31].map(x => ({ type: "placeStored", kind: WALL, x, y: 30, orientation: 0 })));
		expect(world.placement).toBeNull();
	});

	test("not without a stock, and it ends when that is sold", async () => {
		const { world, events, accept } = connected([], { storage: storage(1) });
		world.dispatch({ type: "startBuilding", kind: kindOf(HOUSE), stored: true });
		expect(events).toEqual([{ type: "refused", reason: "notFound" }]);
		world.dispatch({ type: "startBuilding", kind: kindOf(WALL), stored: true });
		expect(world.placement).not.toBeNull();
		world.dispatch({ type: "sellStored", kind: WALL });
		await accept([], { storage: [] });
		expect(world.placement).toBeNull();
	});

	test("units only need a free tile of the map", async () => {
		const { world, commands } = connected([[HOUSE, 50, 50], [STATUE, 10, 10]], { land: [{ x: 40, y: 40, width: 20, height: 20 }], storage: storage(1, SOLDIER) });
		world.dispatch({ type: "startBuilding", kind: kindOf(SOLDIER), stored: true });
		expect(world.placement!.allowed).toBe(true);
		const allowed = ([[50, 50], [10, 10], [2, 90], [100, 5]] as const).map(([x, y]) => {
			world.dispatch({ type: "place", x, y });
			return world.placement!.allowed;
		});
		expect(allowed).toEqual([false, true, true, false]);
		world.dispatch({ type: "place", x: 2, y: 90 });
		world.dispatch({ type: "confirm" });
		expect(commands).toEqual([{ type: "placeStored", kind: SOLDIER, x: 2, y: 90, orientation: 0 }]);
	});
});

test("read-only: every order is refused", () => {
	const { world, commands, events } = connected([barracks()], { readOnly: true });
	const actions: Action[] = [{ type: "train", id: 1 }, { type: "upgrade", id: 1 }, { type: "buyLand", land: 1, resource: "gold" }, { type: "trade", resource: "wood", buy: true }];
	for (const action of actions) world.dispatch(action);
	expect(commands).toEqual([]);
	expect(events).toEqual(actions.map(() => ({ type: "refused", reason: "readOnly" })));
});
