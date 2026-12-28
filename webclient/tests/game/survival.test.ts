// The survival arenas: src/game/survival.ts and how its enemies fight
import { expect, test } from "vitest";
import { all, connected, kind, KINDS, run } from "./helpers.ts";
import { Survival } from "../../src/game/survival.ts";
import type { Item } from "./helpers.ts";
import type { Island, VillageData } from "../../src/game/types.ts";
import type { Unit } from "../../src/game/units.ts";

const doors = Array.from({ length: 8 }, (_, i) => ({ x: i, y: 0 })), RELIC = 60, SMALL = 61, BOSS = 62, LAST = 63, KNIGHT = 64;
const waves = [{ kinds: [SMALL], seconds: 20, count: 8, boss: false, times: 2 }, { kinds: [BOSS], seconds: 5, count: 1, boss: true, times: 1 }, { kinds: [LAST], seconds: 3, count: 5, boss: false, times: null }];

function alone() {
	const came: { kind: number; x: number; boss: boolean; unit: Unit }[] = [];
	const survival = new Survival({ relic: { kind: RELIC, x: 0, y: 0 }, doors, waves }, {} as Unit, {
		random: () => 0.5, changed() {},
		spawn(kind, x, _y, boss) {
			const unit = { enemy: true, kind: { unit: true } } as Unit;
			came.push({ kind, x, boss, unit });
			return unit;
		},
	});
	const wait = (seconds: number) => { for (let i = 0; i < seconds * 10; i++) survival.update(0.1); };
	const kill = (count = Infinity, only = 0) => { for (const one of came.splice(0).filter(({ kind }) => !only || kind === only).slice(0, count)) survival.died(one.unit); };
	return { came, survival, wait, kill };
}

test("waves, the boss with its two waves, and kamikazes for ever", () => {
	const { came, survival, wait, kill } = alone();
	wait(0.1);
	expect([came.length, survival.coming]).toEqual([8, expect.objectContaining({ boss: false, number: 1 })]);
	const door = came[0]!.x;
	wait(6);
	expect(survival.coming).toBeNull();
	wait(12);
	expect(came.length).toBe(8);
	wait(3);
	expect(came.length).toBe(16);	// after 20 seconds
	expect(came[8]!.x).not.toBe(door);
	kill();
	expect(survival.killed).toBe(16);
	wait(0.1);	// nobody left: at once
	expect(came.map(({ kind, boss }) => [kind, boss])).toEqual([[BOSS, true]]);
	expect(survival.coming).toMatchObject({ boss: true, number: 1 });
	wait(5.2);
	expect(came.length).toBe(1 + 40);
	expect(new Set(came.slice(1).map(({ kind }) => kind))).toEqual(new Set([SMALL]));
	wait(20.2);
	expect(came.length).toBe(1 + 80);
	wait(100);
	expect(came.length).toBe(1 + 80);	// not before the boss is dead
	kill(1, BOSS);
	wait(4.8);
	expect(came.length).toBe(0);
	wait(0.4);
	expect([came.length, came[0]!.kind]).toEqual([40, LAST]);
	wait(60);
	expect(came.length).toBe(40);	// there are more than 80
});

test("enemies go to the relic, only a boss is not stopped by others, and its end is the end", async () => {
	const kinds: VillageData["kinds"] = {
		...KINDS, [RELIC]: kind(false, 3, { life: 300, sell: null }), [KNIGHT]: kind(true, 1, { life: 1e6, velocity: 10 }),
		[SMALL]: kind(true, 1, { fights: "seeker", attack: 60, life: 500, velocity: 20 }), [BOSS]: kind(true, 1, { fights: "seeker", attack: 60, life: 500, velocity: 20 }), [LAST]: kind(true, 1, { fights: "seeker", attack: 1 }),
	};
	const relic: Item = [RELIC, 50, 50], knight: Item = [KNIGHT, 40, 40];
	const island: Island = {
		id: "1", name: "Egypt", text: "", difficulty: 1, terrain: "desert", ground: Array.from({ length: 25 }, () => 1), start: { x: 50, y: 50 }, goal: "relic", enemies: 0, gold: 0, xp: 0,
		bosses: [], waves: [], survival: { relic: { kind: RELIC, x: 50, y: 50 }, doors: [{ x: 30, y: 50 }, { x: 50, y: 30 }], waves: [{ ...waves[0]!, count: 1 }, ...waves.slice(1)] }, raid: null, result: null,
	};
	const { world, commands, events } = connected([relic, knight], { kinds, island });
	run(world, 1);
	const [enemy] = all(world).filter(({ enemy }) => enemy);
	expect(enemy).toMatchObject({ kind: { id: SMALL } });
	run(world, 60);
	expect(events.some(event => event.type === "survival")).toBe(true);
	expect(world.survival!.relic.life).toBe(0);
	expect(commands).toEqual([{ type: "survived", seconds: world.survival!.seconds }]);
	const { seconds } = world.survival!, count = all(world).length;
	run(world, 30);
	expect([world.survival!.seconds, all(world).length, commands.length]).toEqual([seconds, count, 1]);
});

test("the player can leave with the time until now", () => {
	const kinds: VillageData["kinds"] = { ...KINDS, [RELIC]: kind(false, 3, { life: 1e9, sell: null }), [SMALL]: kind(true, 1, { fights: "seeker", attack: 1 }), [BOSS]: kind(true, 1), [LAST]: kind(true, 1) };
	const { world, commands } = connected([[RELIC, 50, 50]], { kinds, island: {
		id: "1", name: "Egypt", text: "", difficulty: 1, terrain: "desert", ground: [], start: { x: 50, y: 50 }, goal: "relic", enemies: 0, gold: 0, xp: 0, bosses: [], waves: [],
		survival: { relic: { kind: RELIC, x: 50, y: 50 }, doors, waves }, raid: null, result: null } });
	run(world, 12);
	world.dispatch({ type: "leaveIsland" });
	world.dispatch({ type: "leaveIsland" });
	expect(commands).toEqual([{ type: "survived", seconds: world.survival!.seconds }]);
	expect(world.survival!.seconds).toBeGreaterThanOrEqual(11);
});

test("many enemies are not sent back", () => {
	const kinds: VillageData["kinds"] = { ...KINDS, [RELIC]: kind(false, 3, { life: 1e9, sell: null }), [SMALL]: kind(true, 1, { fights: "seeker", attack: 1, velocity: 20 }), [BOSS]: kind(true, 1), [LAST]: kind(true, 1) };
	const { world } = connected([[RELIC, 50, 50]], { kinds, island: {
		id: "1", name: "Egypt", text: "", difficulty: 1, terrain: "desert", ground: [], start: { x: 50, y: 50 }, goal: "relic", enemies: 0, gold: 0, xp: 0, bosses: [], waves: [],
		survival: { relic: { kind: RELIC, x: 50, y: 50 }, doors: [{ x: 30, y: 50 }, { x: 50, y: 30 }], waves: [{ ...waves[0]!, times: 9 }] }, raid: null, result: null } });
	run(world, 18);
	const enemies = all(world).filter(({ enemy }) => enemy);
	expect(enemies.length).toBe(8);
	for (const { x, y } of enemies) expect(Math.hypot(x - 49, y - 49)).toBeLessThan(5);
});
