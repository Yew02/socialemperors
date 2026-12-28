// An attack on another village: what is stolen, and how it ends
import { expect, test } from "vitest";
import { all, at, connected, kind, KINDS, run } from "./helpers.ts";
import type { Item } from "./helpers.ts";
import type { Island, Loot, VillageData } from "../../src/game/types.ts";

const KNIGHT = 50, HALL = 51, MINE = 52, TOWER = 53;
const kinds: VillageData["kinds"] = {
	...KINDS, [KNIGHT]: kind(true, 1, { fights: "seeker", attack: 60, life: 500, velocity: 10 }), [HALL]: kind(false, 3, { life: 1000, sell: null }), [MINE]: kind(false, 2, { life: 3000, sell: null }),
	[TOWER]: kind(false, 1, { life: 100, fights: "tower", attack: 1000, range: 10, sell: null }),
};
const loot = (gold: number, wood = 0): Loot => ({ gold, wood, food: 0, stone: 0 });
const enemy = (id: number, x: number, y: number): Item => [id, x, y, 0, null, false, null, true];
const raid = { level: 9, seconds: 20, total: loot(100, 40), loot: [{ kind: HALL, x: 60, y: 60, resources: loot(25, 40) }, { kind: MINE, x: 40, y: 60, resources: loot(75) }] };
const island: Island = { id: "9", name: "Kim", text: "", difficulty: 1, terrain: "grass", ground: [], start: { x: 50, y: 50 }, goal: "raid", enemies: 2, gold: 0, xp: 0, bosses: [], waves: [], survival: null, raid, result: null };
const attack = (items: Item[], seconds = 20) => connected([...items, enemy(HALL, 60, 60), enemy(MINE, 40, 60)], { kinds, island: { ...island, raid: { ...raid, seconds } } });

test("damage steals a part, and the time ends the battle", () => {
	const { world, commands, events } = attack([[KNIGHT, 50, 50]]);
	const mine = all(world).find(({ kind }) => kind.id === MINE)!;
	expect(world.raid).toMatchObject({ seconds: 20, percent: 0, stolen: loot(0), left: loot(100, 40), level: 9 });
	Object.assign(mine, { life: 1500 });
	expect(world.raid).toMatchObject({ percent: 37, stolen: loot(38), left: loot(62, 40) });
	run(world, 19);
	expect(commands).toEqual([]);
	expect(events.filter(({ type }) => type === "raid").length).toBeGreaterThan(15);
	run(world, 5);
	expect(commands).toEqual([{ type: "endRaid", hurt: [{ kind: MINE, x: 40, y: 60, percent: 50 }] }]);
	expect(world.raid!.seconds).toBe(0);
});

test("the server hears of the destroyed building first", async () => {
	const { world, commands, accept } = attack([[KNIGHT, 50, 50]], 600);
	Object.assign(all(world).find(({ kind }) => kind.id === HALL)!, { life: 1 });
	world.dispatch({ type: "select", ids: [at(world, 0).id] });
	world.dispatch({ type: "attack", id: all(world).find(({ kind }) => kind.id === HALL)!.id });
	run(world, 8);
	expect(world.raid).toMatchObject({ percent: 25, stolen: loot(25, 40) });
	world.dispatch({ type: "leaveIsland" });
	world.dispatch({ type: "leaveIsland" });
	await accept([]);
	run(world, 1);
	expect(commands).toEqual([{ type: "fight", killed: [{ kind: HALL, x: 60, y: 60 }], lost: [] }, { type: "endRaid", hurt: [] }]);
});

test("it is over when nobody is left", async () => {
	const { world, commands, accept } = attack([[KNIGHT, 50, 50], enemy(TOWER, 52, 52)], 600);
	run(world, 10);
	await accept([]);
	run(world, 1);
	expect(commands).toEqual([{ type: "fight", killed: [], lost: [{ kind: KNIGHT, x: 50, y: 50 }] }, { type: "endRaid", hurt: [] }]);
});
