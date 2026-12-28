import { expect } from "vitest";
import { createWorld } from "../../src/game/world.ts";
import type {
	Activity, Change, Command, CommandResult, GameEvent, Goal, ItemData, Kind, Left, LevelUp, Refusal, Resource, Reward, Status, Thing, VillageData, World, WorldOptions,
} from "../../src/game/types.ts";

export type Item = [kind: number, x: number, y: number, orientation?: number, ready?: number | null, own?: boolean, activity?: Activity | null, enemy?: boolean];

export const kind = (unit: boolean, size = 1, more: Partial<Kind> = {}): Omit<Kind, "id"> => ({
	name: "name", image: "image", unit, width: size, height: size, orientations: unit ? 1 : 2, velocity: unit ? 10 : 0,
	life: 100, attack: 0, defense: 0, range: 1, interval: 1, fights: null, siege: false, freezes: 0, population: 1, boss: false, summons: [], projectile: null, sell: { resource: "gold", amount: 5 }, collect: null,
	accepts: null, trains: null, upgrade: null, worker: false, animal: false, home: false, harvest: false, window: null, ...more,
});

export const HOUSE = 1, SOLDIER = 2, WALL = 3, FARM = 4, STATUE = 5, ARCHER = 6;
export const WORKER = 7, MILL = 8, TREE = 9, BARRACKS = 10, CASTLE = 11, INN = 12, PEN = 13, SHEEP = 14, MIXER = 15;
export const KINDS: VillageData["kinds"] = {
	[HOUSE]: kind(false, 3), [SOLDIER]: kind(true), [WALL]: kind(false),
	[FARM]: kind(false, 2, { collect: { resource: "food", amount: 40, seconds: 60 } }),
	[STATUE]: kind(true, 1, { velocity: 0, sell: null }), [ARCHER]: kind(true),
	[WORKER]: kind(true, 1, { worker: true }),
	[MILL]: kind(false, 2, { accepts: "workers", collect: { resource: "wood", amount: 10, seconds: 60 } }),
	[TREE]: kind(false, 1, { harvest: true, sell: null, collect: { resource: "wood", amount: 5, seconds: 60 } }),
	[BARRACKS]: kind(false, 3, { trains: WORKER, upgrade: { kind: CASTLE, name: "Castle", price: { resource: "gold", amount: 5 }, level: 1 } }),
	[CASTLE]: kind(false, 3, { trains: SOLDIER }),
	[INN]: kind(false, 2, { accepts: "units", window: "unitStorage" }),
	[PEN]: kind(false, 2, { accepts: [SHEEP], home: true }),
	[SHEEP]: kind(true, 1, { animal: true }),
	[MIXER]: kind(false, 2, { accepts: "units", window: "mixer" }),
};
export const kindOf = (id: number): Kind => ({ ...KINDS[id]!, id });

export const RESOURCES: Record<Resource, number> = { gold: 100, wood: 100, stone: 100, food: 100, cash: 10 };
export const TIME = 1000;	// of the server when the village was opened

export const item = ([kind, x, y, orientation = 0, ready = null, own = true, activity = null, enemy = false]: Item): ItemData => ({ kind, x, y, orientation, ready, own, activity, enemy });
export const village = (items: Item[], more: Partial<VillageData> = {}): VillageData => ({
	time: TIME, player: { id: "1", name: "Player" }, readOnly: false, level: 7, xp: 50, levelStart: 20, nextLevel: 100, resources: RESOURCES,
	population: { used: 1, limit: 10 }, training: {}, storage: [], unitStorage: null, landOffer: null, market: null, goals: [], daily: null, forge: null, houses: {}, darts: null, terrain: "grass", survival: null, dragons: null, monsters: null, quest: null, towns: { current: 0, list: [{ race: "humans", level: 1, name: "" }], offer: null }, magic: { mana: 0, learned: {} }, island: null, visit: null, spy: null, helpers: [], sandbox: false, waits: null,
	spellbook: { spells: [], ranks: [25, 50], manaPrices: [], manaAmount: 5 },
	land: [{ x: 0, y: 0, width: 100, height: 100 }], items: items.map(item), kinds: KINDS, ...more,
});

export const activity = (more: Partial<Activity> = {}): Activity => ({ inside: [], capacity: 0, hours: null, amount: null, started: null, mix: null, result: null, helpers: null, training: null, ...more });
export const training = (ready: number, count = 1, kind = WORKER): Activity =>
	activity({ training: { kind, count, limit: 5, started: TIME - 100, ready, speedUp: { resource: "cash", amount: 1 } } });

export const all = (world: World) => [...world.things.values()];
export const at = (world: World, index: number): Thing => all(world)[index]!;
export const positions = (things: readonly Thing[]) => things.map(({ x, y }) => [x, y]);

/** A repeatable source of many different numbers. */
export function seeded(seed: number) {
	return () => (seed = seed * 16807 % 2147483647) / 2147483647;
}

export function record(world: World) {
	const events: GameEvent[] = [];
	world.listen(event => { events.push(event); });
	return events;
}

export function run(world: World, seconds: number, check?: () => void) {
	for (let i = 0; i < seconds * 20; i++) {
		world.update(0.05);
		check?.();
	}
}

/** Whether a tile is under a building. */
export const covered = (world: World, x: number, y: number) => all(world).some(({ kind, x: right, y: bottom }) =>
	!kind.unit && x <= right && x > right - kind.width && y <= bottom && y > bottom - kind.height);

/** Walks until everybody stands, never through a building. */
export function arrive(world: World, seconds = 120) {
	run(world, seconds, () => {
		for (const { kind, x, y } of all(world)) if (kind.unit) expect(covered(world, Math.round(x), Math.round(y)), `${x}, ${y}`).toBe(false);
	});
}

/** A server that answers when the test wants it. */
export function connected(items: Item[], more: Partial<VillageData> = {}, options: WorldOptions = {}) {
	const commands: Command[] = [];
	const open: ((result: CommandResult) => void)[] = [];
	let clock = 0;
	const world = createWorld(village(items, more), {
		now: () => clock,
		send(command) {
			commands.push(structuredClone(command));
			return new Promise(resolve => open.push(resolve));
		},
		...options,
	});
	async function answer(result: CommandResult) {
		expect(open.length, "commands without an answer").toBe(1);
		open.shift()!(result);
		for (let i = 0; i < 5; i++) await Promise.resolve();
	}
	const status = (change: Partial<Status> = {}) => {
		const { player, readOnly, ...rest } = { ...world.status, ...change };
		return rest;
	};
	const accept = (changes: Change[], change: Partial<Status> = {}, more: { time?: number; kinds?: VillageData["kinds"]; levels?: readonly LevelUp[]; goals?: readonly Goal[]; got?: readonly Reward[]; drops?: readonly Left[] } = {}) =>
		answer({ ok: true, time: TIME + clock, status: status(change), changes, levels: [], goals: [], got: [], drops: [], kinds: {}, ...more });
	return {
		world, commands, accept, events: record(world),
		waiting: () => open.length,
		wait(seconds: number) { clock += seconds; },
		/** Does the last move. */
		acceptMove() {
			const command = commands.at(-1)!;
			if (command.type !== "move") throw new Error("not a move");
			return accept(command.moves.map(({ item, x, y, orientation }) =>
				({ type: "changed", from: item, item: { kind: item.kind, x, y, orientation, ready: null, own: true, enemy: false, activity: null } })));
		},
		refuse: (reason: Refusal, resource?: Resource) =>
			answer({ ok: false, time: reason === "offline" ? null : TIME + clock, reason, ...(resource && { resource }) }),
		order(ids: number[], x: number, y: number) {
			world.dispatch({ type: "select", ids });
			world.dispatch({ type: "walk", x, y });
		},
	};
}
