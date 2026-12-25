import { expect, test, vi } from "vitest";
import { makeActivity, makeKind } from "./fixtures.ts";
import type { Activity } from "../../src/game/types.ts";

vi.stubGlobal("document", { createElement: () => ({}) });
const { progressOf, signOf } = await import("../../src/render/signs.ts");

const HOURS = [{ choice: 1, seconds: 60, amount: 5 }];
const collect = { resource: "food", amount: 5, seconds: 100 } as const;
const sign = (activity: Partial<Activity> | null, ready: number | null = null) => signOf({ kind: makeKind({ collect }), ready, activity: activity && makeActivity(activity) }, 1000);

test("signs", () => {
	expect([sign(null), sign(null, 1001), sign(null, 1000)]).toEqual([null, null, "food"]);
	expect([sign({ hours: HOURS, capacity: 2 }), sign({ hours: HOURS, capacity: 2, inside: [500] }), sign({ hours: HOURS })]).toEqual([null, "zz", "zz"]);
	expect(sign({ capacity: 2, inside: [500] })).toBeNull();
	expect(sign({ helpers: { names: [], hired: 0, price: { resource: "cash", amount: 1 } } })).toBe("helpers");
});

test("progress of training and harvest", () => {
	const training = { kind: 1, count: 2, limit: 5, started: 900, ready: 1100, speedUp: { resource: "cash", amount: 1 } } as const;
	const progress = (kind = makeKind(), ready: number | null = null, activity = makeActivity({ started: 975 })) => progressOf({ kind, ready, activity }, 1000);
	expect(progress(makeKind(), null, makeActivity({ training }))).toBe(0.5);
	expect(progress(makeKind(), null, makeActivity({ training: { ...training, ready: 950 } }))).toBe(1);
	const tree = makeKind({ harvest: true, collect });
	expect([progress(tree, 1075), progress(tree, 1000), progress(tree), progress(tree, 1500)]).toEqual([0.25, null, null, 25 / 525]);
	expect(progress(makeKind({ window: "mixer" }), null, makeActivity({ inside: [1, 2], training: { ...training, kind: null } }))).toBe(0.5);
	expect(progress(makeKind({ collect }), 1050)).toBeNull();	// a mill
});
