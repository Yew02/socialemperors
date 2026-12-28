import { expect, test } from "vitest";
import { createWorld } from "../../src/game/world.ts";
import { at, record, village } from "./helpers.ts";
import type { Command, CommandResult, Visit } from "../../src/game/types.ts";

const place = (kind: number, x: number) => ({ kind, x, y: 50 });

function visiting(left: number) {
	const base = village([]), kind = Number(Object.entries(base.kinds).find(([, one]) => !one.unit)![0]);
	const buildings = [30, 40, 50].map(x => place(kind, x));
	const visit: Visit = { id: "2", name: "Bob", home: 0, left, buildings };
	const sent: Command[] = [], answers: ((result: CommandResult) => void)[] = [];
	const { time: _, items: __, kinds: ___, spellbook: ____, player: _____, readOnly: ______, ...status } = base;
	const world = createWorld(village([[kind, 30, 50, 0, null, false], [kind, 40, 50, 0, null, false], [kind, 50, 50, 0, null, false], [kind, 60, 50, 0, null, false]], { readOnly: true, visit }),
		{ send: command => { sent.push(command); return new Promise(done => { answers.push(done); }); } });
	const answer = async (part: Partial<Visit>) => {
		answers.shift()!({ ok: true, time: 1000, status: { ...status, visit: { ...visit, ...part } }, changes: [], levels: [], goals: [], got: [{ resource: "gold", amount: 10 }, { resource: "xp", amount: 3 }], drops: [], kinds: {} });
		await Promise.resolve(); await Promise.resolve();
	};
	return { world, sent, answers, answer, buildings, events: record(world) };
}

test("helps every building once, and nothing else can be done", async () => {
	const { world, sent, answer, buildings, events } = visiting(5), [first, second, , other] = [0, 1, 2, 3].map(i => at(world, i));
	expect([...world.helpable!]).toEqual([0, 1, 2].map(i => at(world, i).id));
	world.dispatch({ type: "assist", id: other!.id });
	world.dispatch({ type: "assist", id: first!.id });
	world.dispatch({ type: "assist", id: first!.id });	// a second click before the answer
	expect(sent).toEqual([{ type: "assist", item: buildings[0] }]);
	await answer({ left: 4, buildings: buildings.slice(1) });
	expect(world.status.visit!.left).toBe(4);
	expect(world.helpable!.has(first!.id)).toBe(false);
	expect(events).toContainEqual({ type: "collected", thing: first, gained: { resource: "gold", amount: 10 } });
	world.dispatch({ type: "sell", id: second!.id });
	expect(events.at(-1)).toEqual({ type: "refused", reason: "readOnly" });
	world.update(1);
	expect(sent.length).toBe(1);
});

test("does not send more than what is left", async () => {
	const { world, sent, answers, events } = visiting(1);
	world.dispatch({ type: "assist", id: at(world, 0).id });
	world.dispatch({ type: "assist", id: at(world, 1).id });
	expect(sent.length).toBe(1);
	expect(events).toEqual([{ type: "refused", reason: "limit" }]);
	answers.shift()!({ ok: false, time: null, reason: "takenOver" });
	await Promise.resolve(); await Promise.resolve();
	world.dispatch({ type: "assist", id: at(world, 1).id });
	expect(sent.length).toBe(1);
	expect(events.slice(1)).toEqual([{ type: "refused", reason: "takenOver" }, { type: "refused", reason: "takenOver" }]);
});

test("at home nobody can be helped", () => {
	expect(createWorld(village([])).helpable).toBeNull();
});
