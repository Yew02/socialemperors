// What the enemies of the quests on the map do by themselves, the LIMIT of the dragons with a rider, and units inside a fortress.
import { describe, expect, it } from "vitest";
import { activity, at, connected, KINDS, kind, run, seeded } from "./helpers.ts";
import type { Item } from "./helpers.ts";
import type { GameEvent, Thing, VillageData, World } from "../../src/game/types.ts";

const fighter = (attack: number, life: number, range = 1, more = {}) => kind(true, 1, { fights: "seeker", attack, life, range, ...more });
const MAN = 50, SMALL = 51, BOSS = 52, FORTRESS = 469, STILL = 53, HOUSE = 54, BOWMAN = 55;
const kinds: VillageData["kinds"] = {
	...KINDS,
	[MAN]: fighter(1, 5000, 1, { velocity: 0 }), [SMALL]: fighter(1, 340, 1, { velocity: 0 }), [BOSS]: fighter(1, 200, 1, { velocity: 0, boss: true }),
	[STILL]: fighter(1, 100000, 1, { velocity: 0 }), [HOUSE]: kind(false, 2, { accepts: "workers", life: 100, collect: { resource: "food", amount: 1, seconds: 60 } }), [BOWMAN]: fighter(5, 100, 6),
	[FORTRESS]: kind(false, 6, { fights: "tower", attack: 35, range: 11, interval: 35 / 30, life: 15000, projectile: "cannonBall", accepts: [BOWMAN] }),
	675: fighter(14, 5000, 6, { projectile: "fireArrow", interval: 20 / 30, velocity: 0 }), 690: fighter(15, 5000, 8, { projectile: "boulder", interval: 20 / 30, velocity: 0 }),
	683: fighter(15, 5000, 8, { projectile: "boulder", interval: 20 / 30, velocity: 0 }), 668: fighter(27, 5500, 6, { projectile: "poisonSpit", interval: 20 / 30, velocity: 0 }),
	665: fighter(28, 100000, 1, { velocity: 0, summons: [537] }), 537: fighter(15, 200, 1, { velocity: 0 }),
	670: fighter(26, 5000), 2018: fighter(100, 3000, 9, { velocity: 0 }), 2258: fighter(200, 8000, 9, { velocity: 0 }), 2346: fighter(269, 10150, 9, { velocity: 0 }), 2375: fighter(285, 10950, 9, { velocity: 0 }),
};
const foe = (kind: number, x: number, y: number): Item => [kind, x, y, 0, null, false, null, true];
const start = (...items: Item[]) => connected(items, { kinds }, { random: seeded(7) });
const sights = (events: readonly GameEvent[], sight: string) => events.filter(event => event.type === "sight" && event.sight === sight).length;
const hits = (events: readonly GameEvent[], thing: Thing) => events.flatMap(event => event.type === "life" && event.thing === thing ? [-event.amount] : []);
const count = (world: World, id: number) => [...world.things.values()].filter(({ kind }) => kind.id === id).length;

describe("enemies of the quests", () => {
	it("675 Infernal Archer: ten burning arrows on different tiles, after 100 ticks for 60", () => {
		const { world, events } = start(foe(675, 24, 20), [MAN, 20, 20]);
		run(world, 3);
		expect(sights(events, "fireArrow")).toBe(0);
		run(world, 3.5);
		const arrows = events.flatMap(event => event.type === "sight" ? [event] : []);
		expect(arrows.length % 10).toBe(0);
		expect(arrows.length).toBeGreaterThanOrEqual(20);
		expect(arrows.every(({ x, y }) => Math.abs(x - 20) <= 2 && Math.abs(y - 20) <= 2)).toBe(true);
		expect(new Set(arrows.slice(0, 10).map(({ x, y }) => `${x} ${y}`)).size).toBeGreaterThan(5);
	});

	it("690 Earth Wizard: a crack that spares the player's units, then boulders; at most two cracks", () => {
		const { world, events } = start(foe(690, 26, 20), [STILL, 20, 20], [SMALL, 21, 21]);
		run(world, 6);
		expect([sights(events, "crack"), sights(events, "boulder")]).toEqual([1, 0]);
		expect(count(world, SMALL)).toBe(1);
		run(world, 8);
		expect([sights(events, "crack"), sights(events, "boulder")]).toEqual([1, 10]);
		run(world, 60);
		expect(sights(events, "crack")).toBe(2);
	});

	it("683, the player's own one: its crack swallows small enemies, not bosses", () => {
		const { world } = start([683, 26, 20], foe(STILL, 21, 20), foe(SMALL, 20, 21), foe(BOSS, 20, 19));
		run(world, 6);
		expect([count(world, SMALL), count(world, BOSS), count(world, STILL)]).toEqual([0, 1, 1]);
	});

	it("668 Giant Viper: after 12 s it eats up to five small units, and does not spit meanwhile", () => {
		const { world, events } = start(foe(668, 24, 20), [STILL, 18, 20], ...Array.from({ length: 7 }, (_, i): Item => [SMALL, 27 + i % 4, 22 + (i >> 2)]));	// it only looks at the nearest one
		run(world, 11.9);
		const before = count(world, SMALL);
		run(world, 7);
		expect(count(world, SMALL)).toBeGreaterThanOrEqual(before - 5);
		expect(before - count(world, SMALL)).toBeGreaterThanOrEqual(3);
		expect(sights(events, "tail")).toBe(5);
		const viper = at(world, 0);
		run(world, 4);
		expect(viper.animation).toBe(2);
		expect(sights(events, "tail")).toBe(5);
	});

	it("665 Golden Golem: shakes the ground, lets stones fall and calls nine small golems", () => {
		const { world, events, commands } = start(foe(665, 21, 20), [STILL, 20, 20], [STILL, 24, 23], [STILL, 21, 24]), [, , diagonal, straight] = [...world.things.values()] as [Thing, Thing, Thing, Thing];
		run(world, 11.5);
		expect(hits(events, diagonal).every(amount => amount > 90)).toBe(true);
		expect([hits(events, diagonal).length > 0, hits(events, straight).length, diagonal.x > 26]).toEqual([true, 0, true]);
		run(world, 17);
		expect(sights(events, "stone")).toBeGreaterThan(40);
		expect(count(world, 537)).toBe(0);
		run(world, 7);
		expect(count(world, 537) % 9).toBe(0);
		expect(count(world, 537)).toBeGreaterThanOrEqual(9);
		expect([...world.things.values()].filter(({ kind }) => kind.id === 537).every(({ enemy, summoned }) => enemy && summoned)).toBe(true);
		expect(commands.filter(({ type }) => type === "fight")).toEqual([]);
	});

	it("670 Evil Anubis: two copies for 21 s, that do not copy themselves and are nothing for the server", () => {
		const { world, commands } = start(foe(670, 21, 20), [STILL, 20, 20]);
		run(world, 9);
		expect(count(world, 670)).toBe(3);
		const copies = [...world.things.values()].filter(({ copy }) => copy);
		expect(copies.map(({ enemy, summoned }) => [enemy, summoned])).toEqual([[true, true], [true, true]]);
		run(world, 15);
		expect(count(world, 670)).toBe(3);
		run(world, 5.5);
		expect(copies.every(({ id }) => !world.things.has(id))).toBe(true);
		expect(count(world, 670)).toBeLessThanOrEqual(3);
		expect(commands.filter(({ type }) => type === "fight")).toEqual([]);
	});
});

describe("LIMIT of the dragons with a rider", () => {
	const fill = (world: World) => { (at(world, 0).skills!.limit as { value: number }).value = 2000; };
	const use = (world: World) => world.dispatch({ type: "skill", id: at(world, 0).id, skill: "limit" });

	it("2018: 50 beams of a fifth of the damage in 5 s", () => {
		const { world, events } = start([2018, 20, 20], foe(STILL, 26, 20));
		fill(world);
		use(world);
		run(world, 0.1);
		expect(at(world, 0).animation).toBe(10);
		run(world, 6.5);
		const beams = events.filter(event => event.type === "throw" && event.projectile === "electricityRedBeam");
		expect(beams).toHaveLength(50);
		expect(hits(events, at(world, 1)).filter(amount => amount < 45).length).toBe(50);
		expect(at(world, 0).skills!.limit!.value).toBeLessThan(1000);
	});

	it("2258: heals wounded friends, not itself", () => {
		const { world, events } = start([2258, 20, 20], [STILL, 24, 20]), friend = at(world, 1) as { life: number };
		friend.life = 100;
		fill(world);
		use(world);
		run(world, 6);
		expect(friend.life).toBeCloseTo(100 + 50 * 120);
		expect(events.filter(event => event.type === "throw" && event.projectile === "healingBeamGreen")).toHaveLength(50);
	});

	it.each([[2346, 269], [2375, 285]])("%i: twice the damage for everybody within 8 tiles, and away with them", (id, attack) => {
		const { world, events } = start([id, 20, 20], foe(STILL, 26, 20), foe(STILL, 20, 25), foe(STILL, 32, 20));
		fill(world);
		use(world);
		run(world, 3);
		const [, near, second, far] = [...world.things.values()] as [Thing, Thing, Thing, Thing];
		for (const one of [near, second]) expect(Math.max(...hits(events, one))).toBeGreaterThan(attack * 2 - 5);
		expect(near.x).toBeGreaterThan(30);
		expect(second.y).toBeGreaterThan(30);
		expect(Math.max(0, ...hits(events, far))).toBeLessThan(attack * 2 - 5);
	});
});

describe("units inside a fortress", () => {
	const fortress = (inside: number[]): Item => [FORTRESS, 30, 30, 0, null, true, activity({ inside, capacity: 6 })];

	it("shoot an arrow with every shot, each at somebody else, with the damage of 1", () => {
		const { world, events } = start(fortress([BOWMAN, BOWMAN]), foe(STILL, 33, 28), foe(STILL, 33, 30));
		run(world, 5);
		const shots = events.flatMap(event => event.type === "guard" ? [event] : []), own = events.filter(event => event.type === "attack" && event.from.kind.id === FORTRESS);
		expect(shots).toHaveLength(own.length * 2);
		expect(shots.slice(0, 2).map(({ place, projectile }) => [place, projectile])).toEqual([[0, "arrow"], [1, "arrow"]]);
		expect(shots[0]!.to).not.toBe(shots[1]!.to);
		expect(Math.min(...hits(events, at(world, 1)), ...hits(events, at(world, 2)))).toBeLessThan(10);
	});

	it("nobody inside, no arrows; two inside and one enemy, one arrow", () => {
		for (const [inside, arrows] of [[[], 0], [[BOWMAN, BOWMAN], 1]] as const) {
			const { world, events } = start(fortress([...inside]), foe(STILL, 33, 28));
			run(world, 1);
			expect(events.filter(({ type }) => type === "guard")).toHaveLength(arrows);
		}
	});

	it("nobody can attack them; without life they come out, and it neither shoots nor takes anybody",  () => {
		const { world, commands, events } = start(fortress([BOWMAN, BOWMAN]), foe(2375, 33, 28), [BOWMAN, 60, 60]), tower = at(world, 0) as { life: number };
		tower.life = 1;
		run(world, 3);
		expect(tower.life).toBe(0);
		expect(commands.filter(({ type }) => type === "leave")).toEqual([{ type: "leave", item: { kind: FORTRESS, x: 30, y: 30 }, kind: null }]);
		const before = events.filter(({ type }) => type === "guard").length;
		run(world, 5);
		expect(events.filter(({ type }) => type === "guard")).toHaveLength(before);
		world.dispatch({ type: "select", ids: [at(world, 2).id] });
		world.dispatch({ type: "enter", id: at(world, 0).id });
		run(world, 0.1);
		expect(events).toContainEqual(expect.objectContaining({ type: "refused", reason: "notAllowed" }));
	});
});
