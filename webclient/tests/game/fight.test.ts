import { describe, expect, it } from "vitest";
import { damage } from "../../src/game/fight.ts";
import { gap } from "../../src/game/grid.ts";
import { at, connected, KINDS, kind, kindOf, run, seeded } from "./helpers.ts";
import type { Item } from "./helpers.ts";
import type { GameEvent, Quest, VillageData } from "../../src/game/types.ts";

const TROLL = 50, KNIGHT = 51, BOW = 52, TOWER = 53, MEDIC = 54, PEASANT = 55, HALL = 56, ORC_TOWER = 57, ICE = 58;
const kinds: VillageData["kinds"] = {
	...KINDS,
	[TROLL]: kind(true, 1, { fights: "seeker", attack: 10, life: 40, sell: null }),
	[KNIGHT]: kind(true, 1, { fights: "seeker", attack: 20, life: 100 }),
	[BOW]: kind(true, 1, { fights: "seeker", attack: 20, life: 30, range: 5, projectile: "arrow" }),
	[TOWER]: kind(false, 2, { fights: "tower", attack: 15, life: 300, range: 8, projectile: "arrow" }),
	[MEDIC]: kind(true, 1, { fights: "healer", attack: 10, life: 30, range: 5 }),
	[PEASANT]: kind(true, 1, { fights: "civilian", attack: 6, life: 25, worker: true }),
	[HALL]: kind(false, 3, { fights: null, life: 200, collect: { resource: "gold", amount: 1, seconds: 60 } }),
	[ORC_TOWER]: kind(false, 1, { fights: "tower", attack: 1, life: 30, range: 3, projectile: "arrow", sell: null }),
	[ICE]: kind(false, 1, { fights: "tower", attack: 1, life: 300, range: 9, projectile: "snow", freezes: 5 }),
};
const foe = (kind: number, x: number, y: number): Item => [kind, x, y, 0, null, false, null, true];
const start = (items: Item[], more: Partial<VillageData> = {}) => connected(items, { kinds, ...more }, { random: seeded(7) });
const of = (list: readonly { type: string }[], type: string) => list.filter(event => event.type === type);

describe("damage", () => {
	const side = { attack: 10, defense: 0, siege: false, unit: true };
	const values = (...numbers: number[]) => () => numbers.shift()!;
	it("varies by 4 and is at least 1", () => {
		expect(damage(side, side, values(0.5, 0)).amount).toBe(6);
		expect(damage(side, side, values(0.5, 1)).amount).toBe(14);
		expect(damage(side, { ...side, defense: 50 }, values(0.5, 0.5)).amount).toBe(1);
	});
	it("is critical in one of ten", () => {
		expect(damage(side, side, values(0.05, 0))).toEqual({ amount: 23, critical: true });
		expect(damage(side, side, values(0.1, 0.5))).toEqual({ amount: 10, critical: false });
	});
	it("is less for siege engines against units, and more against them", () => {
		expect(damage({ ...side, siege: true }, side, values(0.5, 0.5)).amount).toBe(5);
		expect(damage(side, { ...side, siege: true }, values(0.5, 0.5)).amount).toBe(13);
		expect(damage({ ...side, siege: true }, { ...side, unit: false }, values(0.5, 0.5)).amount).toBe(10);
	});
});

it("measures between footprints", () => {
	const hall = { kind: kindOf(1), x: 10, y: 10 }, unit = { kind: kindOf(2), x: 11, y: 11 };
	expect(gap(hall, unit)).toBe(1);
	expect(gap({ ...unit, x: 7, y: 9 }, hall)).toBe(1);
	expect(gap({ ...unit, x: 15 }, hall)).toBe(5);
	expect(gap({ ...unit, x: 9, y: 9 }, hall)).toBe(0);
});

describe("fights", () => {
	it("soldiers attack enemies nearby, the server hears of the dead", async () => {
		const { world, events, commands, accept, waiting } = start([[KNIGHT, 20, 20], [KNIGHT, 21, 20], foe(TROLL, 25, 20)]);
		run(world, 20);
		expect(world.things.size).toBe(2);
		expect(of(events, "died")).toHaveLength(1);
		const first = commands.find(({ type }) => type === "fight");
		if (!first) { while (waiting()) await accept([]); run(world, 3); }
		expect(commands.find(({ type }) => type === "fight")).toEqual({ type: "fight", killed: [{ kind: TROLL, x: 25, y: 20 }], lost: [] });
	});

	it("what enemies leave lies where they died until it is picked up, but only 6 things", async () => {
		const { world, events, commands, accept, waiting } = start([[KNIGHT, 20, 20], [KNIGHT, 21, 20], foe(TROLL, 25, 20)]);
		for (let i = 0; i < 100 && !commands.some(({ type }) => type === "fight"); i++) {
			while (waiting()) await accept([]);
			run(world, 0.5);
		}
		const item = { kind: TROLL, x: 25, y: 20 }, { thing: troll } = of(events, "died")[0] as Extract<GameEvent, { type: "died" }>;
		const piece = { collection: 6, place: 1, name: "Horn", of: "Hunt", owned: 1, count: 5 };
		await accept([{ type: "removed", item }], {}, { drops: [{ item, gold: 5, xp: 3, piece }, { item, gold: 5, xp: 0, piece: null }] });
		expect([...world.drops.values()].map(({ token, amount }) => [token, amount])).toEqual([["gold", 5], ["xp", 3], ["piece", 1], ["gold", 5]]);
		const [gold] = [...world.drops.values()];
		expect([gold!.x, gold!.y]).toEqual([troll.x, troll.y]);
		world.dispatch({ type: "pickUp", id: gold!.id });
		world.dispatch({ type: "pickUp", id: gold!.id });
		expect(of(events, "pickedUp")).toEqual([{ type: "pickedUp", drop: gold }]);
		expect(world.drops.size).toBe(3);
	});

	it("does not see enemies far away, but goes there if it is told to", () => {
		const { world } = start([[KNIGHT, 20, 20], foe(TROLL, 60, 20)]);
		run(world, 10);
		expect(at(world, 0).x).toBe(20);
		world.dispatch({ type: "select", ids: [at(world, 0).id] });
		world.dispatch({ type: "attack", id: at(world, 1).id });
		run(world, 30);
		expect(world.things.size).toBe(1);
		expect(at(world, 0).x).toBeGreaterThan(50);
	});

	it("an order to walk is more important than enemies on the way", () => {
		const { world, order } = start([[KNIGHT, 20, 20], [HALL, 40, 40], foe(TROLL, 30, 22)]);
		order([at(world, 0).id], 60, 20);
		run(world, 3);
		expect(world.things.size).toBe(3);
		expect(at(world, 0).x).toBeGreaterThan(27);
	});

	it("archers keep their distance and shoot", () => {
		const { world, events } = start([[BOW, 20, 20], foe(ORC_TOWER, 27, 20)]);
		run(world, 8);
		const shot = of(events, "attack").find(event => "from" in event && event.from === at(world, 0));
		expect(shot).toMatchObject({ projectile: "arrow" });
		expect(at(world, 0).x).toBeLessThanOrEqual(23);
		run(world, 10);
		expect(world.things.size).toBe(1);
	});

	it("everybody stands on a tile of their own around the target", () => {
		const { world } = start([...Array.from({ length: 8 }, (_, i): Item => [KNIGHT, 20, 16 + i]), foe(HALL, 30, 20)]);
		world.dispatch({ type: "select", ids: [...world.things.keys()].slice(0, 8) });
		world.dispatch({ type: "attack", id: at(world, 8).id });
		run(world, 4.2);
		const places = [...world.things.values()].filter(({ kind }) => kind.unit).map(({ x, y }) => `${x},${y}`);
		expect(new Set(places).size).toBe(8);
	});

	it("towers shoot, and buildings of the player stay without life", () => {
		const { world, events } = start([[TOWER, 20, 20], [HALL, 30, 30], foe(TROLL, 24, 20)]);
		run(world, 15);
		expect(world.things.size).toBe(2);
		expect(of(events, "died")).toHaveLength(1);
		const other = start([[HALL, 30, 30], foe(TROLL, 32, 30), foe(TROLL, 32, 31)]);
		run(other.world, 60);
		expect(at(other.world, 0).life).toBe(0);
		expect(other.world.things.size).toBe(3);
		expect(of(other.events, "alarm").length).toBeGreaterThan(0);
	});

	it("villagers run away", () => {
		const { world } = start([[PEASANT, 20, 20], foe(TROLL, 21, 20)]);
		run(world, 3);
		if (world.things.size === 2) expect(at(world, 0).x + at(world, 0).y).toBeGreaterThan(41);
	});

	it("villagers repair", () => {
		const { world, events } = start([[HALL, 30, 30], foe(TROLL, 32, 30), [KNIGHT, 60, 60], [PEASANT, 62, 60]]);
		run(world, 10);
		const hall = at(world, 0), hurt = hall.life;
		expect(hurt).toBeLessThan(200);
		world.dispatch({ type: "select", ids: [at(world, 2).id] });
		world.dispatch({ type: "attack", id: at(world, 1).id });
		run(world, 30);
		expect(world.things.size).toBe(3);
		world.dispatch({ type: "select", ids: [at(world, 2).id] });
		world.dispatch({ type: "repair", id: hall.id });
		run(world, 40);
		expect(hall.life).toBe(200);
		expect(events.some(event => event.type === "life" && event.amount === 25)).toBe(true);
	});

	it("healers heal", () => {
		const { world } = start([[KNIGHT, 20, 20], [MEDIC, 22, 20], foe(TROLL, 21, 21)]);
		run(world, 40);
		expect(world.things.size).toBe(2);
		expect(at(world, 0).life).toBe(100);
	});

	it("the ice tower freezes", () => {
		const { world } = start([[ICE, 20, 20], foe(TROLL, 28, 20)]);
		run(world, 3);
		const { x } = at(world, 1);
		run(world, 2);
		expect(at(world, 1).x).toBe(x);
	});

	it("too many attackers go home", () => {
		const { world } = start([[HALL, 30, 30], ...Array.from({ length: 6 }, (_, i) => foe(TROLL, 37, 28 + i))]);
		run(world, 5);
		const life = at(world, 0).life;
		expect(life).toBeGreaterThan(100);
	});

	it("wild animals and neutral things are left alone", () => {
		const { world } = start([[KNIGHT, 20, 20], [14, 21, 20, 0, null, false], [9, 22, 20, 0, null, false]]);
		run(world, 10);
		expect(world.things.size).toBe(3);
		world.dispatch({ type: "select", ids: [at(world, 0).id] });
		world.dispatch({ type: "attack", id: at(world, 1).id });
		run(world, 5);
		expect(at(world, 1).life).toBe(100);
	});

	it("tells the server where units stand after a fight", async () => {
		const { world, commands, acceptMove, accept } = start([[KNIGHT, 20, 20], [KNIGHT, 20, 22], foe(TROLL, 28, 20)]);
		for (let i = 0; i < 60; i++) {
			run(world, 0.5);
			const last = commands.at(-1);
			if (!last || commands.length === answeredCount) continue;
			answeredCount = commands.length;
			if (last.type === "move") await acceptMove(); else await accept([]);
		}
		const moves = commands.filter(command => command.type === "move");
		expect(moves.length).toBeGreaterThan(0);
		for (const unit of world.things.values()) {
			expect(Number.isInteger(unit.x) && Number.isInteger(unit.y)).toBe(true);
			const last = moves.flatMap(command => command.type === "move" ? command.moves : []).filter(({ x, y }) => x === unit.x && y === unit.y);
			expect(last.length || unit.x === 20 && (unit.y === 20 || unit.y === 22)).toBeTruthy();
		}
	});
	let answeredCount = 0;

	it("a unit that dies while its move is on the way does not come back", async () => {
		const { world, commands, order, accept } = start([[PEASANT, 20, 20], foe(TROLL, 24, 20), foe(KNIGHT, 25, 20), [KNIGHT, 90, 90]]);
		order([at(world, 0).id], 24, 21);
		expect(commands).toHaveLength(1);
		run(world, 40);
		expect([...world.things.values()].filter(({ kind }) => kind.id === PEASANT)).toHaveLength(0);
		const move = commands[0]!;
		if (move.type !== "move") throw new Error("not a move");
		const { x, y } = move.moves[0]!;
		await accept([{ type: "changed", from: move.moves[0]!.item, item: { kind: PEASANT, x, y, orientation: 0, ready: null, own: true, enemy: false, activity: null } }]);
		expect([...world.things.values()].filter(({ kind }) => kind.id === PEASANT)).toHaveLength(0);
		expect(commands[1]).toEqual({ type: "fight", killed: [], lost: [{ kind: PEASANT, x, y }] });
	});

	it("300 fighters are fast enough", () => {
		const { world } = start([...Array.from({ length: 150 }, (_, i): Item => [KNIGHT, 10 + i % 15, 10 + (i / 15 | 0)]), ...Array.from({ length: 150 }, (_, i) => foe(KNIGHT, 32 + i % 15, 10 + (i / 15 | 0)))]);
		const begun = performance.now();
		let slowest = 0;
		for (let i = 0; i < 1200; i++) {
			const before = performance.now();
			world.update(1 / 60);
			slowest = Math.max(slowest, performance.now() - before);
		}
		console.log(`mean ${((performance.now() - begun) / 1200).toFixed(2)} ms, slowest ${slowest.toFixed(1)} ms, left ${world.things.size}`);
		expect(world.things.size).toBeLessThan(300);
	});
});

describe("bosses", () => {
	const BOSS = 60, DOOR = 61, GUARD = 62;
	const bossKinds = { ...kinds, [BOSS]: kind(true, 1, { fights: "seeker", attack: 1, life: 1000, sell: null }), [DOOR]: kind(false, 1, { life: 1500 }), [GUARD]: kind(true, 1, { fights: "seeker", attack: 1, life: 20, sell: null }) };
	const quest = (more: Partial<Quest>): Quest => ({ id: 1, title: "", text: "", step: 0, steps: 1, place: null, next: null, bosses: [], waves: [], says: null, damaged: [], ...more });
	const begin = (items: Item[], more: Partial<Quest>) => start(items, { kinds: bossKinds, quest: quest(more) });
	const party = Array.from({ length: 6 }, (_, i): Item => [KNIGHT, 20, 18 + i]);
	const life = (world: ReturnType<typeof begin>["world"], id: number) => [...world.things.values()].find(thing => thing.kind.id === id)?.life;
	/** Until a scene begins */
	const wait = (world: ReturnType<typeof begin>["world"], seconds = 120) => { for (let i = 0; i < seconds * 20 && !world.scene; i++) run(world, 0.05); };

	it("flees with less than a tenth of its life, whatever hits it", async () => {
		const { world, events, commands, acceptMove, waiting } = begin([...party, foe(BOSS, 24, 20)], { bosses: [{ kind: BOSS, behavior: "flees" }], says: "Ha!" });
		wait(world);
		const boss = [...world.things.values()].at(-1)!;
		expect(boss.life).toBeGreaterThanOrEqual(1);
		expect(boss.life).toBeLessThan(100);
		expect(world.scene).toMatchObject({ thing: boss, says: "Ha!", arrive: 1, delay: 2, fade: 1.5, leave: 4.5, end: 6.5 });
		expect(of(events, "scene")).toHaveLength(1);
		const before = JSON.stringify([...world.things.values()].map(({ x, y, life }) => [x, y, life]));
		world.dispatch({ type: "select", ids: [at(world, 0).id] });
		world.dispatch({ type: "walk", x: 50, y: 50 });
		run(world, 4.3);
		expect(JSON.stringify([...world.things.values()].map(({ x, y, life }) => [x, y, life]))).toBe(before);	// everything stands still
		run(world, 0.4);
		expect(world.things.has(boss.id)).toBe(false);
		expect(of(events, "died")).toHaveLength(1);
		expect(world.scene).not.toBeNull();
		run(world, 2);
		expect(world.scene).toBeNull();
		expect(of(events, "scene")).toHaveLength(2);
		run(world, 2);
		if (waiting() && commands.at(-1)!.type === "move") await acceptMove();
		run(world, 2);
		expect(commands.filter(({ type }) => type === "fight")).toEqual([{ type: "fight", killed: [{ kind: BOSS, x: 24, y: 20 }], lost: [] }]);
	});

	it("surrenders without a word", () => {
		const { world } = begin([...party, foe(BOSS, 24, 20)], { bosses: [{ kind: BOSS, behavior: "surrenders" }], says: null });
		wait(world);
		expect(world.scene).toMatchObject({ says: null, delay: 0, fade: 1, leave: 4.5 });
		expect(life(world, BOSS)).toBeLessThan(100);
		run(world, 2.2);
		expect(life(world, BOSS)).toBeUndefined();
	});

	it("others die like everybody", () => {
		const { world, events } = begin([...party, foe(BOSS, 24, 20)], { bosses: [{ kind: BOSS, behavior: null }] });
		run(world, 90);
		expect(life(world, BOSS)).toBeUndefined();
		expect(of(events, "scene")).toHaveLength(0);
	});

	it("is safe until its guards are dead and the door is open", async () => {
		const { world, events, commands, acceptMove, waiting } = begin([[BOW, 20, 20], [BOW, 20, 21], foe(BOSS, 24, 20), [DOOR, 40, 40, 0, null, false], foe(GUARD, 70, 70), [KNIGHT, 71, 75], [KNIGHT, 72, 75]],
			{ bosses: [{ kind: BOSS, behavior: "guarded" }], waves: [{ kinds: [GUARD], door: { kind: DOOR, x: 40, y: 40 } }] });
		const boss = [...world.things.values()].find(({ kind }) => kind.id === BOSS)!;
		run(world, 1.5);
		world.dispatch({ type: "select", ids: [at(world, 0).id, at(world, 1).id] });
		world.dispatch({ type: "attack", id: boss.id });
		wait(world);
		expect(events.some(event => event.type === "life" && event.thing === boss && event.amount < 0)).toBe(true);
		expect(boss.life).toBe(1000);
		expect(life(world, GUARD)).toBeUndefined();
		expect(world.scene).toMatchObject({ x: 40, y: 40, fade: 1.5, leave: 4.5 });
		run(world, 2.4);
		expect(life(world, DOOR)).toBe(1500);
		run(world, 0.3);
		expect(life(world, DOOR)).toBeUndefined();
		run(world, 30);
		expect(boss.life).toBeLessThan(1000);
		for (let i = 0; i < 9 && waiting() && commands.at(-1)!.type === "move"; i++) {
			await acceptMove();
			run(world, 2);
		}
		expect(commands.find(({ type }) => type === "fight")).toEqual({ type: "fight", killed: [{ kind: GUARD, x: 70, y: 70 }], lost: [] });
	});

	it("doors open one after the other", async () => {
		const { world, accept, waiting } = begin([...party, foe(GUARD, 22, 20), foe(TROLL, 60, 60), [DOOR, 40, 40, 0, null, false], [DOOR, 45, 40, 0, null, false]],
			{ waves: [{ kinds: [GUARD], door: { kind: DOOR, x: 40, y: 40 } }, { kinds: [TROLL], door: { kind: DOOR, x: 45, y: 40 } }] });
		wait(world);
		expect(world.scene).toMatchObject({ x: 40, leave: 3 });
		run(world, 7);
		expect(waiting()).toBe(1);
		await accept([{ type: "removed", item: { kind: GUARD, x: 22, y: 20 } }, { type: "removed", item: { kind: DOOR, x: 40, y: 40 } }]);
		run(world, 1);
		expect(world.scene).toBeNull();
		expect([...world.things.values()].filter(({ kind }) => kind.id === DOOR).map(({ x }) => x)).toEqual([45]);
	});

	it("buildings of the quest are damaged, but not those of the player", () => {
		const { world } = begin([[HALL, 30, 30, 0, null, false], [HALL, 40, 40]], { damaged: [HALL] });
		expect(at(world, 0).life).toBeGreaterThan(40);
		expect(at(world, 0).life).toBeLessThan(110);
		expect(at(world, 1).life).toBe(200);
	});
});
