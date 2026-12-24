import { expect, test } from "vitest";
import { ARCHER, connected, HOUSE, SOLDIER } from "./helpers.ts";

const [house, house2, soldier, archer] = [1, 2, 3, 4] as const;

test.each<[string, number[], number[], boolean | undefined, number[]]>([
	["units together", [], [soldier, archer], false, [soldier, archer]],
	["a building", [], [house], false, [house]],
	["replaces", [soldier], [archer], undefined, [archer]],
	["a building replaces units", [soldier, archer], [house], false, [house]],
	["nothing", [soldier], [], false, []],
	["units win against buildings", [], [house, soldier, house2], false, [soldier]],
	["only one building", [], [house, house2], false, [house2]],
	["add a unit", [soldier], [archer], true, [soldier, archer]],
	["add takes away what is selected", [soldier, archer], [soldier], true, [archer]],
	["add nothing", [soldier], [], true, [soldier]],
	["add a building to units", [soldier], [house], true, [soldier]],
	["add a unit to a building", [house], [soldier], true, [soldier]],
	["add a building to a building", [house], [house2], true, [house2]],
	["add the same building", [house], [house], true, []],
	["unknown ids", [], [99, soldier, -1], false, [soldier]],
	["the same id twice", [], [soldier, soldier], false, [soldier]],
])("%s", (_, before, ids, add, after) => {
	const { world, events } = connected([[HOUSE, 20, 20], [HOUSE, 30, 30], [SOLDIER, 5, 5], [ARCHER, 6, 5]]);
	world.dispatch({ type: "select", ids: before });
	events.length = 0;
	world.dispatch({ type: "select", ids, add });
	expect([...world.selection].sort()).toEqual(after);
	const changed = before.length !== after.length || before.some(id => !after.includes(id));
	expect(events).toEqual(changed ? [{ type: "selection" }] : []);
});

test("removed things leave the selection", async () => {
	const { world, events, accept } = connected([[SOLDIER, 5, 5], [SOLDIER, 6, 5]]);
	world.dispatch({ type: "select", ids: [1, 2] });
	world.dispatch({ type: "sell", id: 1 });
	events.length = 0;
	await accept([{ type: "removed", item: { kind: SOLDIER, x: 5, y: 5 } }]);
	expect([...world.selection]).toEqual([2]);
	expect(events.map(event => event.type)).toEqual(["removed", "selection"]);
});
