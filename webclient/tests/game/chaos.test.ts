import { expect, test } from "vitest";
import { all, ARCHER, connected, covered, FARM, HOUSE, item, kind, KINDS as SMALL, kindOf, positions, seeded, SOLDIER, TIME, WALL } from "./helpers.ts";
import type { Change, Command, ItemData, VillageData } from "../../src/game/types.ts";
import type { Item } from "./helpers.ts";

const KINDS: VillageData["kinds"] = { ...SMALL, [ARCHER]: kind(true, 2) };

/** Fails if it had to refuse a command. Does commands like the real server: items are only known by kind and position, and the answer is in any order. */
function server(items: ItemData[], random: () => number) {
	const find = ({ kind, x, y }: { kind: number; x: number; y: number }) => {
		const index = items.findIndex(item => item.kind === kind && item.x === x && item.y === y);
		expect(index, `the server does not know ${kind} at ${x}, ${y}`).toBeGreaterThanOrEqual(0);
		return items.splice(index, 1)[0]!;
	};
	type Place = Pick<ItemData, "kind" | "x" | "y">;
	const tiles = ({ kind, x, y }: Place) => {
		const { width, height } = KINDS[kind]!;
		return Array.from({ length: width * height }, (_, i) => `${x - i % width},${y - Math.floor(i / width)}`);
	};
	/** The checks of api/commands.py: buildings block everybody, units block buildings that did not stand there before. */
	const check = (places: readonly Place[], before: readonly Place[]) => places.forEach((place, i) => {
		const old = before[i] && tiles(before[i]);
		for (const other of items) {
			if (places.includes(other) || KINDS[place.kind]!.unit && KINDS[other.kind]!.unit) continue;
			const shared = tiles(other).filter(tile => tiles(place).includes(tile));
			const wrong = KINDS[other.kind]!.unit ? shared.filter(tile => !old?.includes(tile)) : shared;
			expect(wrong, `${JSON.stringify(place)} is occupied by ${JSON.stringify(other)}`).toEqual([]);
		}
	});
	return (command: Command): Change[] => {
		if (command.type === "build") {
			const added = item([command.kind, command.x, command.y, command.orientation]);
			check([added], []);
			items.push(added);
			return [{ type: "added", item: added }];
		}
		if (command.type === "sell") return [{ type: "removed", item: find(command.item) }];
		if (command.type === "collect") {
			const changed = { ...find(command.item), ready: TIME + 1e6 };
			items.push(changed);
			return [{ type: "changed", from: command.item, item: changed }];
		}
		const copy = [...items];
		const moved = command.moves.map(({ item, x, y, orientation }) => ({ ...find(item), x, y, orientation }));
		const changed = moved.filter((item, i) => item.x !== command.moves[i]!.item.x || item.y !== command.moves[i]!.item.y);
		try {
			check(changed, changed.map(item => ({ ...item, ...command.moves[moved.indexOf(item)]!.item })));
		} catch (error) {
			items.splice(0, Infinity, ...copy);
			throw error;
		}
		items.push(...moved);
		return moved
			.map((item, i): Change => ({ type: "changed", from: command.moves[i]!.item, item }))
			.sort(() => random() - 0.5);
	};
}

test.each([[1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [7, 0.25], [8, 0.25], [9, 0.25], [10, 0.25]])("many actions at random (%d), part of the answers that are refusals: %d", async (seed, refusals) => {
	const random = seeded(seed * 7919), whole = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
	const items: Item[] = [];
	for (let i = 0; i < 25; i++) items.push([i % 5 ? SOLDIER : ARCHER, whole(40, 60), whole(40, 60)]);	// some on the same tile
	for (let i = 0; i < 15; i++) items.push([[HOUSE, FARM, WALL][i % 3]!, whole(35, 65), whole(35, 65), 0, i % 3 === 1 ? TIME : null]);
	const { world, commands, waiting, accept, refuse } = connected(items, { kinds: KINDS }, { random });
	const known = items.map(item), execute = server(known, random);
	const answer = async () => {
		if (!waiting()) return;
		if (random() < refusals) return refuse("occupied");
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
		if (choice < 0.35) {
			world.dispatch({ type: "select", ids: ids.filter(() => random() < 0.3) });
			world.dispatch({ type: "walk", x, y });
		} else if (choice < 0.4) world.dispatch({ type: "collect", id });
		else if (choice < 0.42) world.dispatch({ type: "sell", id });
		else if (choice < 0.5) world.dispatch(random() < 0.5 ? { type: "startMoving", id } : { type: "startBuilding", kind: kindOf(random() < 0.5 ? WALL : HOUSE) });
		else if (choice < 0.6) world.dispatch({ type: "place", x, y });
		else if (choice < 0.65) world.dispatch({ type: "confirm" });
		else if (choice < 0.67) world.dispatch({ type: "cancel" });
		else if (choice < 0.8) await answer();
		for (let n = whole(0, 5); n > 0; n--) world.update(0.1);
	}
	while (waiting()) await answer();
	for (let i = 0; i < 1200; i++) world.update(0.1);

	// Now both must agree, and nobody walks any more.
	const list = (things: readonly { kind: number; x: number; y: number }[]) => things.map(({ kind, x, y }) => `${kind} ${x} ${y}`).sort();
	expect(list(all(world).map(({ kind, x, y }) => ({ kind: kind.id, x, y })))).toEqual(list(known));
	expect(all(world).every(thing => thing.animation === 0)).toBe(true);
	expect(commands.length).toBeGreaterThan(50);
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
