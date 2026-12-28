// A battle on an island: the server only knows where everybody was at the beginning.
import { expect, test } from "vitest";
import { all, arrive, at, connected, kind, KINDS, run, TIME } from "./helpers.ts";
import type { Item } from "./helpers.ts";
import type { Island, VillageData } from "../../src/game/types.ts";

const KNIGHT = 50, TROLL = 51, CHEST = 52;
const kinds: VillageData["kinds"] = {
	...KINDS, [KNIGHT]: kind(true, 1, { fights: "seeker", attack: 60, life: 500, velocity: 10 }), [TROLL]: kind(true, 1, { fights: "seeker", attack: 1, life: 100 }), [CHEST]: kind(false, 2, { sell: null }),
};
const island: Island = {
	id: "1", name: "Trolls", text: "", difficulty: 1, terrain: "desert", ground: Array.from({ length: 25 }, (_, i) => i % 5 ? 1 : 5),	// the first 20 columns are the sea
	start: { x: 30, y: 30 }, goal: "enemies", enemies: 1, gold: 0, xp: 0, bosses: [], waves: [], survival: null, raid: null, result: null,
};
const knight: Item = [KNIGHT, 30, 30], troll: Item = [TROLL, 45, 30, 0, null, false, null, true];
const land = (items: Item[], more: Partial<Island> = {}) => connected(items, { kinds, island: { ...island, ...more } });

test("nobody tells the server where units walk, and the dead are named by their first place", () => {
	const { world, commands, order } = land([knight, troll]);
	order([at(world, 0).id], 44, 30);
	run(world, 60);
	expect(all(world).filter(({ enemy }) => enemy)).toEqual([]);
	expect(at(world, 0).x).toBeGreaterThan(35);
	expect(commands).toEqual([{ type: "fight", killed: [{ kind: TROLL, x: 45, y: 30 }], lost: [] }]);
});

test("nobody walks into the sea", () => {
	const { world, order, commands } = land([knight]);
	order([at(world, 0).id], 10, 30);
	arrive(world, 60);
	expect(at(world, 0).x).toBeGreaterThanOrEqual(19.5);
	expect(at(world, 0).x).toBeLessThan(23);
	expect(commands).toEqual([]);
});

test("the treasure is collected", () => {
	const { world, commands } = land([knight, [CHEST, 60, 60, 0, TIME - 1, false]], { enemies: 0 });
	world.dispatch({ type: "collect", id: at(world, 1).id });
	expect(commands).toEqual([{ type: "collect", item: { kind: CHEST, x: 60, y: 60 } }]);
});

test("after the retreat everything stands still", async () => {
	const { world, commands, accept, order } = land([knight, troll]);
	order([at(world, 0).id], 60, 60);
	run(world, 1);
	world.dispatch({ type: "leaveIsland" });
	expect(commands).toEqual([{ type: "leaveIsland" }]);
	await accept([], { island: { ...island, result: { won: false, honor: 0, lost: [], recovered: 0, prizes: [] } } });
	const { x, y } = at(world, 0);
	order([at(world, 0).id], 40, 40);
	world.dispatch({ type: "leaveIsland" });
	run(world, 5);
	expect([at(world, 0).x, at(world, 0).y]).toEqual([x, y]);
	expect(commands.length).toBe(1);
});

test("a village can not be left", () => {
	const { world, commands } = connected([knight], { kinds });
	world.dispatch({ type: "leaveIsland" });
	expect(commands).toEqual([]);
});
