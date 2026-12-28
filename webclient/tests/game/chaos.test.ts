import { expect, test } from "vitest";
import { activity, all, ARCHER, BARRACKS, connected, covered, FARM, HOUSE, INN, item, kind, KINDS as SMALL, kindOf, MILL, MIXER, PEN, positions, seeded, SHEEP, SOLDIER, TIME, training, TREE, WALL, WORKER } from "./helpers.ts";
import type { Action, Change, Command, Goal, ItemData, ItemRef, Thing, VillageData } from "../../src/game/types.ts";
import type { Item } from "./helpers.ts";

const KINDS: VillageData["kinds"] = { ...SMALL, [ARCHER]: kind(true, 2) };

const TROLL = 50;
const FIGHTS: VillageData["kinds"] = {
	...KINDS, [SOLDIER]: { ...KINDS[SOLDIER]!, fights: "seeker", attack: 15, life: 60 }, [ARCHER]: { ...KINDS[ARCHER]!, fights: "seeker", attack: 15, life: 60, range: 5, projectile: "arrow" },
	[WORKER]: { ...KINDS[WORKER]!, fights: "civilian", attack: 5, life: 30 }, [SHEEP]: { ...KINDS[SHEEP]!, fights: "civilian", attack: 1, life: 30 },
	[TROLL]: kind(true, 1, { fights: "seeker", attack: 12, life: 60, sell: null }),
};

const PRICE = { resource: "gold", amount: 5 } as const;
const GOAL: Goal = { id: 1, title: "", text: "", image: null, person: null, reward: null, done: 0, needed: 9, skip: null, watch: "zoom", possible: true };
const ANYTIME: Action[] = [
	{ type: "did", watch: "zoom" }, { type: "claimDaily" }, { type: "enlargeStorage" }, { type: "skipGoal", goal: 1 }, { type: "buyPack", pack: 1, count: 1 },
	{ type: "buyOffer", offer: 1, picks: [] }, { type: "nest", nest: "dragons", do: "step" },
];

/**
 * Fails if it had to refuse a command. Does commands like the real server: items are only known by kind and position, and the answer is in any order.
 * Units come out far away, so that they are not in the way of what the player plans.
 */
function server(items: ItemData[], random: () => number) {
	const find = ({ kind, x, y }: ItemRef, isMeant = (_: ItemData) => true) => {
		// A wild animal can be where an own one is.
		const index = items.findIndex(item => item.kind === kind && item.x === x && item.y === y && isMeant(item));
		expect(index, `the server does not know ${kind} at ${x}, ${y}`).toBeGreaterThanOrEqual(0);
		return items.splice(index, 1)[0]!;
	};
	type Place = Pick<ItemData, "kind" | "x" | "y">;
	const tiles = ({ kind, x, y }: Place) => {
		const { width, height } = FIGHTS[kind]!;
		return Array.from({ length: width * height }, (_, i) => `${x - i % width},${y - Math.floor(i / width)}`);
	};
	/** The checks of api/commands.py: buildings block everybody, units block buildings that did not stand there before. */
	const check = (places: readonly Place[], before: readonly Place[]) => places.forEach((place, i) => {
		const old = before[i] && tiles(before[i]);
		for (const other of items) {
			if (places.includes(other) || FIGHTS[place.kind]!.unit && FIGHTS[other.kind]!.unit) continue;
			const shared = tiles(other).filter(tile => tiles(place).includes(tile));
			const wrong = FIGHTS[other.kind]!.unit ? shared.filter(tile => !old?.includes(tile)) : shared;
			expect(wrong, `${JSON.stringify(place)} is occupied by ${JSON.stringify(other)}`).toEqual([]);
		}
	});
	const comeOut = (kind: number): Change => {
		const unit = item([kind, 70 + Math.floor(random() * 20), 70 + Math.floor(random() * 20)]);
		items.push(unit);
		return { type: "added", item: unit };
	};
	/** Changes something about an item that stays where it is. */
	const change = (ref: ItemRef, make: (old: ItemData) => Partial<ItemData>, isMeant?: (item: ItemData) => boolean): Change => {
		const old = find(ref, isMeant), next = { ...old, ...make(old) };
		items.push(next);
		return { type: "changed", from: ref, item: next };
	};
	const isOwn = (item: ItemData) => item.own;
	return (command: Command): Change[] => {
		const copy = [...items];
		try {
			return execute(command);
		} catch (error) {	// a refused command changes nothing
			items.splice(0, Infinity, ...copy);
			throw error;
		}
	};
	function execute(command: Command): Change[] {
		if (command.type === "build" || command.type === "placeStored") {
			const added = item([command.kind, command.x, command.y, command.orientation]);
			check([added], []);
			items.push(added);
			return [{ type: "added", item: added }];
		}
		if (command.type === "enter") {
			const kinds = command.units.map(ref => find(ref, isOwn).kind), { accepts, harvest } = KINDS[command.target.kind]!, work = harvest || accepts === "workers";
			expect(kinds.length).toBeGreaterThan(0);
			if (work) expect(kinds.every(kind => KINDS[kind]!.worker)).toBe(true);
			else if (accepts !== "units") for (const kind of kinds) expect(accepts).toContain(kind);
			return [change(command.target, old => {
				const inside = [...old.activity!.inside, ...kinds];
				expect(inside.length).toBeLessThanOrEqual(old.activity!.capacity);
				return { activity: { ...old.activity!, inside, mix: old.kind === MIXER && inside.length === 2 ? PRICE : null }, ready: work ? TIME : null };
			}), ...command.units.map((item): Change => ({ type: "removed", item }))].sort(() => random() - 0.5);
		}
		if (command.type === "capture") {
			items.push(find(command.unit, isOwn));
			const { unit: { x, y }, target } = command, { width } = KINDS[command.unit.kind]!;
			expect(x - width <= target.x && target.x <= x + 1 && y - width <= target.y && target.y <= y + 1, "next to it").toBe(true);
			return [change(target, () => ({ own: true }), item => !item.own)];
		}
		if (command.type === "mix") {
			return [change(command.item, ({ activity: now }) => {
				expect(now!.mix).not.toBeNull();
				return { activity: { ...activity({ capacity: 2 }), training: { ...training(TIME).training!, kind: null } } };
			})];
		}
		if (["did", "claimDaily", "buyPack", "buyOffer", "nest", "skipGoal", "enlargeStorage"].includes(command.type)) return [];
		if (command.type === "fight") {	// what the server does not know is ignored, but only a unit that is inside by now can be that
			const known = [...command.killed.map(ref => [ref, false] as const), ...command.lost.map(ref => [ref, true] as const)].filter(([{ kind, x, y }, own]) => {
				const index = items.findIndex(item => item.kind === kind && item.x === x && item.y === y && item.own === own && item.enemy !== own);
				if (index < 0) expect(own).toBe(true);
				else items.splice(index, 1);
				return index >= 0;
			});
			return known.map(([item]) => ({ type: "removed", item }));
		}
		if (command.type === "leave") {
			let left: readonly number[] = [];
			const changed = change(command.item, old => {
				left = command.kind === null ? old.activity!.inside : [command.kind];
				const inside = [...old.activity!.inside];
				for (const kind of left) inside.splice(inside.indexOf(kind), 1);
				return { activity: { ...old.activity!, inside, mix: null, result: null }, ready: null };
			});
			return [changed, ...left.map(comeOut)];
		}
		if (command.type === "train") {
			return [change(command.item, ({ activity }) => ({ own: false, activity: training(TIME, (activity?.training?.count ?? 0) + 1, KINDS[command.item.kind]!.trains!) }))];
		}
		if (command.type === "finishTraining" || command.type === "cancelTraining") {
			let kind = 0;
			const changed = change(command.item, ({ kind: building, activity: old }) => {
				const { training: now } = old!;
				kind = now!.kind ?? SOLDIER;
				if (building === MIXER) return { activity: activity({ capacity: 2 }) };
				return now!.count > 1 ? { activity: training(TIME, now!.count - 1, kind) } : { own: true, activity: null };
			});
			return command.type === "finishTraining" ? [comeOut(kind), changed] : [changed];
		}
		if (command.type === "upgrade") return [change(command.item, () => ({ kind: KINDS[command.item.kind]!.upgrade!.kind }))];
		if (command.type === "sell" || command.type === "store") return [{ type: "removed", item: find(command.item) }];
		if (command.type === "collect" && KINDS[command.item.kind]!.harvest) {
			return [{ type: "removed", item: command.item }, ...find(command.item).activity!.inside.map(comeOut)];
		}
		if (command.type === "collect") {
			const changed = { ...find(command.item), ready: TIME + 1e6 };
			items.push(changed);
			return [{ type: "changed", from: command.item, item: changed }];
		}
		if (command.type !== "move") throw new Error(command.type);
		const moved = command.moves.map(({ item, x, y, orientation }) => ({ ...find(item, item => item.own || !KINDS[item.kind]!.animal), x, y, orientation }));
		const changed = moved.filter((item, i) => item.x !== command.moves[i]!.item.x || item.y !== command.moves[i]!.item.y);
		check(changed, changed.map(item => ({ ...item, ...command.moves[moved.indexOf(item)]!.item })));
		items.push(...moved);
		return moved
			.map((item, i): Change => ({ type: "changed", from: command.moves[i]!.item, item }))
			.sort(() => random() - 0.5);
	}
}

function work({ id, kind, activity }: Thing, random: () => number): Action | undefined {
	const actions: Action[] = [];
	if (kind.harvest) actions.push({ type: "collect", id });
	if (kind.harvest || kind.accepts) actions.push({ type: "enter", id }, { type: "callWorker", id });
	if (activity?.inside.length && !kind.harvest) actions.push({ type: "leave", id, kind: random() < 0.5 ? null : activity.inside[0]! });
	if (kind.id === MIXER) actions.push({ type: "mix", id }, { type: "mix", id });
	if (kind.animal) return { type: "capture", id };
	if (kind.trains !== null) actions.push({ type: "train", id }, { type: "train", id }, { type: "cancelTraining", id });
	if (kind.upgrade && random() < 0.1) actions.push({ type: "upgrade", id });
	return actions[Math.floor(random() * actions.length)]!;
}

test.each([...Array.from({ length: 6 }, (_, i) => [i + 1, 0, 0] as const), ...Array.from({ length: 4 }, (_, i) => [i + 7, 0.25, 0] as const), ...Array.from({ length: 12 }, (_, i) => [i + 11, 0, 8] as const), [109, 0, 12] as const, [111, 0, 12] as const, [421, 0, 12] as const])("many actions at random (%d), part of the answers that are refusals: %d, enemies: %d", async (seed, refusals, enemies) => {
	const random = seeded(seed * 7919), whole = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
	const items: Item[] = [];
	for (let i = 0; i < 25; i++) items.push([i % 5 ? SOLDIER : ARCHER, whole(40, 60), whole(40, 60)]);	// some on the same tile
	for (let i = 0; i < 15; i++) items.push([[HOUSE, FARM, WALL][i % 3]!, whole(35, 65), whole(35, 65), 0, i % 3 === 1 ? TIME : null]);
	for (let i = 0; i < 8; i++) items.push([WORKER, whole(40, 60), whole(40, 60)]);
	for (const [kind, capacity] of [[MILL, 2], [MILL, 1], [INN, 6], [MIXER, 2], [PEN, 3]] as const) items.push([kind, whole(35, 65), whole(35, 65), 0, null, true, activity({ capacity })]);
	for (let i = 0; i < 8; i++) items.push([TREE, whole(35, 65), whole(35, 65), 0, null, false, activity({ capacity: 1 })]);
	for (let i = 0; i < 6; i++) items.push([SHEEP, whole(35, 65), whole(35, 65), 0, null, false]);
	for (const count of [0, 0, 3]) items.push([BARRACKS, whole(35, 65), whole(35, 65), 0, null, count === 0, count ? training(TIME, count) : null]);
	// Two trees at the same place with different workers can not be told apart, so this does not work with the real server either.
	const taken = new Set<string>();
	for (const place of items) {
		while (place[0] >= MILL && taken.has(`${place.slice(0, 3)}`)) place[1]++;
		taken.add(`${place.slice(0, 3)}`);
	}
	for (let i = 0; i < enemies; i++) items.push([TROLL, whole(28, 40), whole(28, 40), 0, null, false, null, true]);
	const { world, commands, waiting, accept, refuse } = connected(items, { kinds: enemies ? FIGHTS : KINDS, storage: [{ kind: SOLDIER, count: 9, sell: null }], goals: [GOAL] }, { random });
	const known = items.map(item), execute = server(known, random);
	const answer = async () => {
		if (!waiting()) return;
		if (random() < refusals && commands.at(-1)!.type !== "fight") return refuse("occupied");	// the server accepts every fight
		let changes;
		try {
			changes = execute(commands.at(-1)!);
		} catch (error) {
			if (!refusals) throw error;	// after a refusal a unit can still be where a building was planned
			return refuse("occupied");
		}
		await accept(changes);
	};
	for (let i = 0; i < 600; i++) {
		const ids = [...world.things.keys()], id = ids[whole(0, ids.length - 1)]!;
		const x = whole(35, 65), y = whole(35, 65), choice = random();
		if (choice < 0.1) {
			world.dispatch({ type: "select", ids: ids.filter(() => random() < 0.15) });
			world.dispatch({ type: "walk", x, y });
		} else if (choice < 0.14) world.dispatch({ type: "collect", id });
		else if (choice < 0.15) world.dispatch({ type: "sell", id });
		else if (choice < 0.22) world.dispatch(random() < 0.5 ? { type: "startMoving", id } : { type: "startBuilding", kind: kindOf(random() < 0.5 ? WALL : HOUSE) });
		else if (choice < 0.31) world.dispatch({ type: "place", x, y });
		else if (choice < 0.37) world.dispatch({ type: "confirm" });
		else if (choice < 0.38) world.dispatch({ type: "cancel" });
		else if (choice < 0.7) await answer();
		else if (choice < 0.71) world.dispatch(ANYTIME[whole(0, ANYTIME.length - 1)]!);
		else if (choice < 0.73) world.dispatch({ type: "startBuilding", kind: kindOf(SOLDIER), stored: true });
		else {
			const jobs = all(world).filter(({ kind, own }) => (kind.unit ? kind.animal && !own : true) && ![HOUSE, FARM, WALL].includes(kind.id));
			const target = jobs[whole(0, jobs.length - 1)];
			if (random() < 0.5) world.dispatch({ type: "select", ids: ids.filter(id => world.things.get(id)!.kind.unit && random() < 0.2) });
			const foe = all(world).find(({ enemy }) => enemy), action = foe && random() < 0.1 ? { type: "attack" as const, id: foe.id } : target && work(target, random);
			if (action) world.dispatch(action);
		}
		for (let n = whole(0, 10); n > 0; n--) world.update(0.1);
	}
	// Also those who are still on the way to work, and units that are trained
	for (let i = 0; i < 400; i++) {
		await answer();
		world.update(0.1);
	}
	expect(waiting()).toBe(0);
	for (let i = 0; i < 1200; i++) world.update(0.1);

	// Now both must agree, and nobody walks any more.
	const busy = (things: readonly { activity: ItemData["activity"] }[]) => things.map(({ activity }) => JSON.stringify(activity)).sort();
	expect(busy(all(world))).toEqual(busy(known));
	if (enemies) expect(commands.some(({ type }) => type === "fight")).toBe(true);
	const ownOnly = <T extends { enemy: boolean }>(things: readonly T[]) => things.filter(({ enemy }) => !enemy);	// enemies walk without the server
	expect(all(world).length).toBe(known.length);
	const list = (things: readonly { kind: number; x: number; y: number }[]) => things.map(({ kind, x, y }) => `${kind} ${x} ${y}`).sort();
	expect(list(ownOnly(all(world)).map(({ kind, x, y }) => ({ kind: kind.id, x, y })))).toEqual(list(ownOnly(known)));
	expect(ownOnly(all(world)).every(thing => thing.animation === 0 || enemies > 0 && thing.animation === 2)).toBe(true);
	const types = new Set(commands.map(({ type }) => type));
	for (const type of ["move", "enter", "train", "finishTraining", "capture"] as const) expect(types).toContain(type);
}, 30000);

test("walking units never cross buildings, whatever the village looks like", () => {
	for (let seed = 1; seed <= 10; seed++) {
		const random = seeded(seed * 104729), whole = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
		const items: Item[] = Array.from({ length: 20 }, () => [SOLDIER, whole(0, 99), whole(0, 99)]);
		for (let i = 0; i < 900; i++) items.push([random() < 0.8 ? WALL : HOUSE, whole(0, 101), whole(0, 101)]);
		const { world } = connected(items, { kinds: KINDS });
		const units = all(world).slice(0, 20), out = units.map(({ x, y }) => !covered(world, x, y));
		const tiles = new Set<number>();	// under buildings
		for (let tile = 0; tile < 10000; tile++) if (covered(world, tile % 100, Math.floor(tile / 100))) tiles.add(tile);
		world.dispatch({ type: "select", ids: units.map(({ id }) => id) });
		for (let order = 0; order < 4; order++) {
			world.dispatch({ type: "walk", x: whole(0, 99), y: whole(0, 99) });
			for (let i = 0; i < 200; i++) {
				world.update(0.07);
				units.forEach(({ x, y }, n) => {
					const inside = tiles.has(Math.round(y) * 100 + Math.round(x));
					if (!inside) out[n] = true;
					else if (out[n]) throw new Error(`seed ${seed}, unit ${n} at ${x}, ${y}`);
				});
			}
		}
		expect(positions(units).flat().every(value => value! >= 0 && value! <= 99)).toBe(true);
	}
}, 30000);
