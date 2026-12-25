// Special attacks: what the player starts in the panel, and what units do by themselves.
import { describe, expect, it } from "vitest";
import { at, connected, KINDS, kind, run, seeded } from "./helpers.ts";
import type { Item } from "./helpers.ts";
import type { GameEvent, Thing, VillageData, World } from "../../src/game/types.ts";

const COLOSSUS = 2094, MINION = 2092, DRAGON = 2016, DRAGGY = 2017, MANTICORA = 786, DARK = 2370, DIAMOND = 2256, WOLF = 2344;
const OGRE = 50, BOSS = 51, HALL = 52, ALLY = 53, DUMMY = 54;
const fighter = (attack: number, life: number, range = 1, more = {}) => kind(true, 1, { fights: "seeker", attack, life, range, ...more });
const kinds: VillageData["kinds"] = {
	...KINDS,
	[COLOSSUS]: fighter(95, 3450, 8, { summons: [MINION] }), [MINION]: fighter(20, 200),
	[DRAGON]: fighter(120, 3000, 6, { projectile: "crystalBall", summons: [DRAGGY] }), [DRAGGY]: fighter(20, 200),
	[MANTICORA]: fighter(47, 1500, 2), [DARK]: fighter(100, 3000, 5), 2371: fighter(5, 50), 2372: fighter(5, 50), 2373: fighter(5, 50), 2374: fighter(5, 50),
	[DIAMOND]: fighter(100, 3000, 6), 2257: fighter(5, 50), [WOLF]: fighter(100, 3000, 6), 2345: fighter(5, 50),
	[OGRE]: fighter(1, 5000), [BOSS]: fighter(1, 5000, 1, { boss: true }), [HALL]: kind(false, 3, { life: 200 }), [ALLY]: fighter(10, 300),
	[DUMMY]: fighter(1, 300, 1, { velocity: 0 }), 638: fighter(5, 100), 728: fighter(30, 500),
};
for (const id of [533, 534, 603, 608, 618, 645, 648, 647, 649, 652, 662, 722, 727, 771, 824, 856]) (kinds as Record<number, object>)[id] = fighter(60, 2000, 3, { summons: [] });

const foe = (kind: number, x: number, y: number): Item => [kind, x, y, 0, null, false, null, true];
const start = (...items: Item[]) => connected(items, { kinds }, { random: seeded(7) });
const use = (world: World, skill: number | "limit", index = 0) => world.dispatch({ type: "skill", id: at(world, index).id, skill });
const said = (events: readonly GameEvent[]) => events.flatMap(event => event.type === "says" ? [[event.text, event.refused]] : []);
const count = (world: World, id: number) => [...world.things.values()].filter(({ kind }) => kind.id === id).length;

describe("skills in the panel", () => {
	it("only units of the player that have some", () => {
		const { world } = start([COLOSSUS, 20, 20], [ALLY, 22, 20], [COLOSSUS, 80, 80, 0, null, false, null, true]);
		expect(at(world, 0).skills).toMatchObject({ left: 0, cooldown: 24, limit: { value: 0, full: 2000 } });
		expect(at(world, 0).skills!.all.map(({ image }) => image)).toEqual(["2094_1", "2094_2", "2094_3", "2094_4"]);
		expect([at(world, 1).skills, at(world, 2).skills]).toEqual([null, null]);
	});

	it("wait together, and the unit says why something is not possible", () => {
		const { world, events } = start([COLOSSUS, 20, 20], [HALL, 80, 80]);
		use(world, 1);
		run(world, 0.1);
		use(world, 0);
		run(world, 5);
		use(world, 3);
		run(world, 20);
		expect(at(world, 0).skills!.left).toBe(0);
		use(world, 3);
		run(world, 0.1);
		expect(said(events)).toEqual([["No valid target in range", true], ["Mega Slash", false], ["Not ready yet!", true], ["God Minions", false]]);
	});

	it("shows the animation once, and the unit stands still meanwhile", () => {
		const { world, order } = start([MANTICORA, 20, 20]), unit = at(world, 0);
		use(world, 2);
		run(world, 0.2);
		expect(unit.animation).toBe(8);
		order([unit.id], 30, 20);
		run(world, 1);
		expect([unit.x, unit.y]).toEqual([20, 20]);
		run(world, 1.5);
		expect(unit.animation).not.toBe(8);
	});

	it("minions land around it, are at most 6 and unknown to the server", () => {
		const { world, events, commands } = start([COLOSSUS, 20, 20]);
		for (let i = 0; i < 3; i++) {
			use(world, 3);
			run(world, 30);
		}
		const minions = [...world.things.values()].filter(({ kind }) => kind.id === MINION);
		expect(minions).toHaveLength(6);
		expect(said(events).at(-1)).toEqual(["6 Minions Max", true]);
		for (const { x, y, summoned, own, lift } of minions) {
			expect([summoned, own, lift]).toEqual([true, true, 0]);
			expect(Math.hypot(x - 20, y - 20)).toBeLessThan(12);
		}
		expect(JSON.stringify(commands)).not.toContain(String(MINION));
	});

	it("the fire ball throws enemies away and freezes them", () => {
		const { world } = start([COLOSSUS, 20, 20], foe(OGRE, 26, 20));
		run(world, 1);
		use(world, 1);
		run(world, 1.6);
		expect(at(world, 1).lift).toBeGreaterThan(0);
		run(world, 1);
		const { x, y, lift, ailments, life } = at(world, 1);
		expect([lift, ailments]).toEqual([0, ["frozen"]]);
		expect(life).toBeLessThan(5000);
		run(world, 3);
		expect([at(world, 1).x, at(world, 1).y]).toEqual([x, y]);
		run(world, 2);
		expect(at(world, 1).ailments).toEqual([]);
	});

	it("bosses can not be thrown", () => {
		const { world, events } = start([COLOSSUS, 20, 20], foe(BOSS, 23, 20));
		run(world, 1);
		use(world, 2);
		run(world, 12, () => { expect(at(world, 1).lift).toBe(0); });
		expect(events.some(event => event.type === "act")).toBe(true);
	});

	it("damage fills the LIMIT, at most one hit in a second", () => {
		const { world } = start([COLOSSUS, 20, 20], ...Array.from({ length: 8 }, (_, i) => foe(OGRE, 23, 17 + i))), { skills } = at(world, 0);
		use(world, "limit");
		run(world, 5);
		expect(at(world, 0).animation).not.toBe(10);
		expect(skills!.limit!.value).toBeGreaterThan(50);
		expect(skills!.limit!.value).toBeLessThan(5 * 250);
		run(world, 60);
		expect(skills!.limit!.value).toBe(2000);
		use(world, "limit");
		run(world, 0.1);
		expect(at(world, 0).animation).toBe(10);
		expect(skills!.limit!.value).toBe(0);
		run(world, 2.5);
		expect([...world.things.values()].some(({ lift }) => lift > 0)).toBe(true);
	});

	it("the tail poisons, again and again", () => {
		const { world } = start([MANTICORA, 20, 20], foe(OGRE, 21, 20));
		use(world, 0);
		run(world, 1);
		expect(at(world, 1).ailments).toContain("poisoned");
		run(world, 20);
		expect(at(world, 1).ailments).toEqual([]);
	});

	it("the shout stuns small units", () => {
		const { world } = start([MANTICORA, 20, 20], foe(OGRE, 21, 20));
		use(world, 1);
		run(world, 1.1);
		expect(at(world, 1)).toMatchObject({ ailments: ["stunned"], animation: 3 });
		run(world, 3);
		expect(at(world, 1).ailments).toEqual([]);
		expect(at(world, 1).animation).not.toBe(3);
	});

	it("deadly rain kills who has little life", () => {
		const { world, events } = start([DRAGON, 20, 20], foe(DUMMY, 25, 20), foe(OGRE, 26, 25));
		run(world, 0.1);
		use(world, 1);
		run(world, 1);
		expect(events.some(event => event.type === "died" && event.thing.kind.id === DUMMY)).toBe(true);
	});

	it("eggs become draggies", () => {
		const { world, events } = start([DRAGON, 20, 20]);
		use(world, 3);
		run(world, 4);
		expect(events.some(event => event.type === "throw" && event.projectile === "egg")).toBe(true);
		expect(count(world, DRAGGY)).toBe(1);
	});

	it("the dark dragon calls four kinds, the seal makes friends angry", () => {
		const { world, events } = start([DARK, 20, 20]);
		use(world, 0);
		run(world, 25);
		use(world, 0);
		use(world, 1);
		run(world, 2);
		expect([count(world, 2371), count(world, 2372)]).toEqual([10, 3]);
		expect(said(events)).toContainEqual(["10 Minions Max", true]);
		const wolf = start([WOLF, 20, 20], [ALLY, 22, 20], [ALLY, 60, 60]).world;
		use(wolf, 0);
		run(wolf, 2);
		expect([at(wolf, 1).ailments, at(wolf, 2).ailments]).toEqual([["angry"], []]);
		run(wolf, 12);
		expect(at(wolf, 1).ailments).toEqual([]);
	});

	it("dead minions make room for new ones", () => {
		const { world } = start([COLOSSUS, 20, 20], foe(OGRE, 80, 80));
		use(world, 3);
		run(world, 26);
		const minion = [...world.things.values()].find(({ kind }) => kind.id === MINION)!;
		world.dispatch({ type: "sell", id: minion.id });	// not possible
		run(world, 1);
		expect(count(world, MINION)).toBe(3);
	});
});

describe("special attacks without an order", () => {
	it("come between normal ones", () => {
		const { world } = start([533, 20, 20], foe(OGRE, 21, 20)), seen = new Set<number>();
		run(world, 6, () => { seen.add(at(world, 0).animation); });
		expect(seen).toEqual(new Set([2, 6]));
	});

	it("the winged knight throws everybody around it away", () => {
		const { world } = start([662, 20, 20], foe(OGRE, 21, 20), foe(OGRE, 19, 20));
		let highest = 0;
		run(world, 7, () => { highest = Math.max(highest, at(world, 1).lift, at(world, 2).lift); });
		expect(highest).toBeGreaterThan(100);
	});

	it("the water wizard calls one whirlpool, that goes away", () => {
		const { world } = start([727, 20, 20], foe(BOSS, 22, 20));
		run(world, 6);
		expect(count(world, 728)).toBe(1);
		let least = 1;
		run(world, 22, () => { least = Math.min(least, count(world, 728)); });
		expect(least).toBe(0);
	});

	it("a black hole swallows weak units", () => {
		const { world } = start([771, 20, 20], foe(DUMMY, 22, 23), foe(BOSS, 22, 20));
		run(world, 18);
		expect(count(world, DUMMY)).toBe(0);
		expect(count(world, BOSS)).toBe(1);
	});
});

it("all of them together: nobody leaves the map or stays in the air", () => {
	const special = Object.keys(kinds).map(Number).filter(id => id >= 500), skilled = [COLOSSUS, DRAGON, MANTICORA, DARK, DIAMOND, WOLF];
	for (const seed of [1, 2, 3]) {
		const items: Item[] = special.flatMap((id, i): Item[] => [[id, 2 + i % 9, 2 + Math.floor(i / 9) * 2], foe(id, 14 + i % 9, 2 + Math.floor(i / 9) * 2)]);
		const { world } = connected([...items, [HALL, 12, 12]], { kinds }, { random: seeded(seed) });
		let round = 0;
		run(world, 60, () => {
			if (round++ % 40 === 0) for (const thing of [...world.things.values()]) {
				if (!thing.own || !skilled.includes(thing.kind.id)) continue;
				world.dispatch({ type: "skill", id: thing.id, skill: round % 7 === 0 ? "limit" : round / 40 % 4 | 0 });
			}
			for (const { x, y, life, lift } of world.things.values()) {
				if (!(x >= 0 && y >= 0 && x <= 99 && y <= 99 && life > 0 && lift >= 0)) expect({ x, y, life, lift }).toBe("possible");
			}
		});
		run(world, 40);
		expect(world.things.size).toBeGreaterThan(0);
	}
});

describe("teleporting", () => {
	const send = (world: World, x: number, y: number) => {
		world.dispatch({ type: "select", ids: [at(world, 0).id] });
		world.dispatch({ type: "walk", x, y });
	};
	const place = (world: World) => [at(world, 0).x, at(world, 0).y];

	it("a dragon vanishes and appears at the target, the server hears of it", async () => {
		const { world, commands, acceptMove } = start([DRAGON, 20, 20]);
		send(world, 70, 60);
		expect(at(world, 0).animation).toBe(6);
		run(world, 0.5);
		expect(place(world)).toEqual([20, 20]);
		run(world, 0.2);
		expect([...place(world), at(world, 0).animation]).toEqual([70, 60, 7]);
		expect(commands).toEqual([{ type: "move", moves: [expect.objectContaining({ item: { kind: DRAGON, x: 20, y: 20 }, x: 70, y: 60 })] }]);
		await acceptMove();
		run(world, 0.5);
		expect([at(world, 0).animation, at(world, 0).recharging, ...place(world)]).toEqual([0, true, 70, 60]);
		run(world, 3);
		expect(at(world, 0).recharging).toBe(false);
	});

	it("walks when it is too early, and says so once", () => {
		const { world, events } = start([DRAGON, 20, 20]);
		send(world, 70, 60);
		run(world, 1.2);
		send(world, 60, 60);
		send(world, 60, 60);
		expect(said(events)).toEqual([["Teleport not ready yet", true]]);
		run(world, 0.2);
		expect(at(world, 0).animation).toBe(1);
		expect(at(world, 0).x).toBeGreaterThan(60);
		run(world, 3);
		send(world, 20, 30);
		run(world, 1);
		expect(place(world)).toEqual([20, 30]);
	});

	it("not into buildings, two not to the same tile, and only some units", () => {
		const { world } = start([DRAGON, 20, 20], [DRAGON, 21, 20], [ALLY, 22, 20], [HALL, 60, 60]);
		world.dispatch({ type: "select", ids: [0, 1, 2].map(i => at(world, i).id) });
		world.dispatch({ type: "walk", x: 59, y: 59 });
		run(world, 1);
		const [first, second, ally] = [0, 1, 2].map(i => at(world, i)) as [Thing, Thing, Thing];
		for (const { x, y } of [first, second]) {
			expect(x > 57 && x <= 60 && y > 57 && y <= 60).toBe(false);
			expect(Math.max(Math.abs(x - 59), Math.abs(y - 59))).toBeLessThan(4);
		}
		expect([first.x, first.y]).not.toEqual([second.x, second.y]);
		expect(ally.x).toBeLessThan(30);
	});

	it("next to an enemy far away, and not if it is in range", () => {
		const { world, events } = start([DRAGON, 20, 20], foe(OGRE, 70, 70), foe(DUMMY, 25, 20));
		const attack = (index: number) => {
			world.dispatch({ type: "select", ids: [at(world, 0).id] });
			world.dispatch({ type: "attack", id: at(world, index).id });
		};
		attack(2);
		expect(at(world, 0).animation).toBe(0);
		attack(1);
		run(world, 1);
		expect(Math.max(Math.abs(at(world, 0).x - 70), Math.abs(at(world, 0).y - 70))).toBe(1);
		run(world, 3);
		expect(events.some(({ type }) => type === "attack")).toBe(true);
	});
});

it("healing shows the whole number, also with full life", () => {
	const { world, events } = start([COLOSSUS, 20, 20]);
	use(world, 0);
	run(world, 1);
	expect(events.filter(({ type }) => type === "life")).toEqual([expect.objectContaining({ amount: 500 })]);
	expect(at(world, 0).life).toBe(3450);
});

it("the colossus waits half as long with its friends", () => {
	const friends: Item[] = [[2350, 30, 30], [2093, 32, 30]];
	const left = (items: Item[]) => {
		const { world } = connected([[COLOSSUS, 20, 20], ...items], { kinds: { ...kinds, 2350: fighter(5, 100), 2093: fighter(5, 100) } });
		use(world, 0);
		run(world, 6);
		return at(world, 0).skills!.left;
	};
	expect(left(friends.slice(1))).toBeCloseTo(18, 0);
	expect(left(friends)).toBeCloseTo(12, 0);
});
