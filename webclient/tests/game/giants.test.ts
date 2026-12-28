// The bosses of the islands: src/game/giants.ts
import { expect, test } from "vitest";
import { all, at, connected, kind, KINDS, record, run } from "./helpers.ts";
import type { Item } from "./helpers.ts";
import type { Island, VillageData } from "../../src/game/types.ts";

const KNIGHT = 50, VICTIM = 53, GATE = 37, ROCK = 945, GUARD = 739, EGG = 434, DEADLY = 1532, WORM = 566, SMALL = 567, DRAGON = 657, DRAGGY = 638;
const fighter = (more: object) => kind(true, 1, { fights: "seeker", velocity: 10, interval: 1, ...more });
const kinds: VillageData["kinds"] = {
	...KINDS, [KNIGHT]: fighter({ attack: 50, life: 1e6 }), [VICTIM]: fighter({ attack: 1, life: 1e5 }), [GATE]: kind(false, 3, { orientations: 2 }), [ROCK]: kind(false, 2), [EGG]: kind(false, 3, { life: 100 }),
	[GUARD]: fighter({ life: 100 }), [DEADLY]: fighter({ life: 30000, attack: 100, boss: true, size: 2 }), [WORM]: fighter({ life: 25000, attack: 22, range: 20, projectile: "napalm", velocity: 12, boss: true }),
	[SMALL]: fighter({ life: 10000, attack: 100, velocity: 2 }), [DRAGON]: fighter({ life: 12000, attack: 35, range: 8, projectile: "hugeFire", boss: true }), [DRAGGY]: fighter({ life: 250, attack: 20 }),
};
const island: Island = {
	id: "1", name: "", text: "", difficulty: 1, terrain: "desert", ground: Array<number>(25).fill(1), start: { x: 30, y: 30 }, goal: "boss", enemies: 1, gold: 0, xp: 0,
	bosses: [], waves: [], survival: null, raid: null, result: null,
};
const land = (items: Item[], more: Partial<Island> = {}) => connected(items, { kinds, island: { ...island, ...more } });
const enemy = (id: number, x: number, y: number): Item => [id, x, y, 0, null, false, null, true];
const of = (world: Parameters<typeof all>[0], id: number) => all(world).filter(thing => thing.kind.id === id);

test("the rock driller waits, stays where it is, dives after 15 seconds with a small worm and comes back", () => {
	const { world } = land([[KNIGHT, 60, 49], enemy(WORM, 49, 49)]);
	run(world, 20);
	const [worm] = of(world, WORM);
	expect([worm!.x, worm!.y, of(world, SMALL).length]).toEqual([49, 49, 0]);
	world.dispatch({ type: "select", ids: [at(world, 0).id] });
	world.dispatch({ type: "attack", id: worm!.id });
	run(world, 14);
	expect([worm!.x, worm!.y, of(world, SMALL).length]).toEqual([49, 49, 0]);
	expect(at(world, 0).life).toBeLessThan(1e6);
	expect(worm!.life).toBeLessThan(25000);
	let small = 0;	// the knight can kill it at once
	for (let i = 0; i < 80; i++) {
		run(world, 0.1);
		small = Math.max(small, of(world, SMALL).length);
	}
	expect(small).toBe(1);
	expect([worm!.x, worm!.y]).not.toEqual([49, 49]);
	expect(worm!.x >= 39 && worm!.x <= 60 && worm!.y >= 39 && worm!.y <= 60).toBe(true);
	run(world, 12);
	const { x, y } = worm!;
	run(world, 3);
	expect([worm!.x, worm!.y]).toEqual([x, y]);
});

test("when everybody is too far away the rock driller is healthy again and its worms are gone", () => {
	const { world, order } = land([[KNIGHT, 51, 49], enemy(WORM, 49, 49)]);
	run(world, 16.5);
	const [worm] = of(world, WORM);
	expect(of(world, SMALL).length).toBe(1);
	expect(worm!.life).toBeLessThan(25000);
	order([at(world, 0).id], 95, 95);
	run(world, 60);
	expect([worm!.life, of(world, SMALL).length]).toEqual([25000, 0]);
});

test("the dragon burns lanes and throws eggs", () => {
	const { world } = land([[KNIGHT, 50, 40], [KNIGHT, 10, 90], enemy(DRAGON, 49, 38)], { difficulty: 2 });
	const events = record(world);
	run(world, 19);
	expect(events.some(event => event.type === "sight")).toBe(false);
	run(world, 60);
	const fires = events.filter(event => event.type === "sight" && event.sight === "fire") as { x: number; y: number }[];
	expect(new Set(fires.map(({ y }) => y)).size).toBeGreaterThan(30);
	expect(events.filter(event => event.type === "throw").length).toBe(4);
	expect(events.filter(event => event.type === "added" && event.thing.kind.id === DRAGGY).length).toBe(4);
	expect(of(world, DRAGON)[0]!.life).toBeGreaterThan(0);
});

test("whoever stands in the fire dies", () => {
	const lanes = [42, 47, 52, 57].flatMap(x => Array.from({ length: 5 }, (_, i): Item => [VICTIM, x + i - 2, 45]));
	const { world } = land([...lanes, enemy(DRAGON, 49, 38)]);
	run(world, 45);
	expect(of(world, VICTIM).length).toBeLessThan(20);
});

test("the deadly dragon is only hurt by its eggs and dies with the last one", async () => {
	const waves = [{ kinds: [EGG], door: { kind: DEADLY, x: 80, y: 30 } }];
	const { world, commands, accept } = land([[KNIGHT, 60, 60], enemy(DEADLY, 80, 30), enemy(EGG, 64, 60), enemy(EGG, 64, 70)], { waves, bosses: [{ kind: DEADLY, behavior: "guarded" }] });
	const knight = at(world, 0), [dragon] = of(world, DEADLY), [first, second] = of(world, EGG);
	expect(dragon!.size).toBe(2);
	world.dispatch({ type: "select", ids: [knight.id] });
	world.dispatch({ type: "attack", id: first!.id });
	run(world, 12);
	expect(of(world, EGG)).toEqual([second]);
	await accept([{ type: "removed", item: { kind: EGG, x: 64, y: 60 } }]);
	expect(dragon!.life).toBe(30000 - 3650);
	expect(Math.hypot(dragon!.x - 80, dragon!.y - 30)).toBeGreaterThan(5);
	world.dispatch({ type: "select", ids: [knight.id] });
	world.dispatch({ type: "attack", id: dragon!.id });
	run(world, 5);
	expect(dragon!.life).toBe(30000 - 3650);
	world.dispatch({ type: "select", ids: [knight.id] });
	world.dispatch({ type: "attack", id: second!.id });
	run(world, 20);
	expect(world.things.has(dragon!.id)).toBe(false);
	expect(commands.flatMap(command => command.type === "fight" ? command.killed.map(({ kind }) => kind) : [])).toEqual([EGG, EGG, DEADLY]);
});

test("both rocks go away in one scene", () => {
	const door = (x: number) => ({ kinds: [GUARD], door: { kind: ROCK, x, y: 43 } });
	const { world } = land([[KNIGHT, 60, 60], enemy(GUARD, 62, 60), [ROCK, 29, 43, 0, null, false], [ROCK, 31, 43, 0, null, false]], { waves: [door(29), door(31)] });
	world.dispatch({ type: "select", ids: [at(world, 0).id] });
	world.dispatch({ type: "attack", id: of(world, GUARD)[0]!.id });
	run(world, 6);
	expect(of(world, ROCK)).toEqual([]);
	run(world, 4);
	expect(world.scene).toBeNull();
});

test("an open gate is no obstacle, and rocks can come later", async () => {
	const { world, order, accept } = land([[KNIGHT, 60, 60], [GATE, 40, 40, 0, null, false], enemy(GUARD, 61, 60)]);
	const gate = of(world, GATE)[0]!;
	world.dispatch({ type: "select", ids: [at(world, 0).id] });
	world.dispatch({ type: "attack", id: of(world, GUARD)[0]!.id });
	run(world, 6);
	const ref = { kind: GATE, x: 40, y: 40 }, item = { ...ref, orientation: 2, ready: null, own: false, enemy: false, activity: null };
	await accept([{ type: "changed", from: ref, item }, { type: "added", item: { ...item, kind: ROCK, x: 20, y: 20, orientation: 0 }, after: 2 }]);
	expect(of(world, ROCK).length).toBe(0);
	run(world, 3);
	expect(of(world, ROCK).length).toBe(1);
	expect(gate.orientation).toBe(2);
	order([at(world, 0).id], 39, 39);
	run(world, 20);
	expect([at(world, 0).x, at(world, 0).y]).toEqual([39, 39]);
});
