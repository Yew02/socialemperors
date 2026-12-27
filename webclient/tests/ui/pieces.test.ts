// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { checkCollections } from "../../src/net/check.ts";
import { EVIL, fakeWorld, kind, setup, STATUS } from "./fakeWorld.ts";
import type { Collections, Trophy } from "../../src/game/types.ts";

const { id: _, ...yeti } = kind({ name: "Yeti", image: "yeti", unit: true });
const one = (id: number, counts: number[], more: Partial<Trophy> = {}): Trophy => ({
	id, name: `SET ${id}`, reward: 544, done: false, price: { resource: "cash", amount: 3 }, problem: counts.includes(0) ? "notReady" : null,
	pieces: counts.map((count, i) => ({ name: i ? `piece ${i}` : EVIL, count })), ...more,
});
let data: Collections, t: ReturnType<typeof setup>;
const load = vi.fn(async () => data);
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(() => {
	data = checkCollections({ collections: [], pieces: [one(1, [1, 0, 2, 0, 0]), one(2, [1, 1, 1, 1, 1]), one(3, [1, 1, 1, 1, 1], { problem: "limit", price: null, done: true }), one(4, [0, 0, 0, 0, 0])], kinds: { 544: yeti } });
	load.mockClear();
	t = setup({ loadCollections: load });
});
afterEach(() => { t.ui.destroy(); t.parent.remove(); });

async function open(cash = 3) {
	const world = fakeWorld({ resources: { ...STATUS.resources, cash } });
	t.ui.attach(world);
	[...t.parent.querySelectorAll<HTMLButtonElement>(".ui-menu button")].find(node => node.textContent === "Collect")!.click();
	await settle();
	return world;
}
const all = (selector: string) => [...t.parent.querySelectorAll<HTMLButtonElement>(selector)];

test("shows what was found, and what is missing without its name", async () => {
	await open();
	expect(all(".ui-collection").length).toBe(3);
	expect(all(".ui-pieces li").slice(0, 3).map(item => item.title)).toEqual([EVIL, "Not found yet", "piece 2"]);
	expect(all(".ui-pieces .ui-lime").map(claim => claim.getAttribute("aria-disabled") === "true")).toEqual([true, false, true]);
	expect(all(".ui-pieces .ui-green").length).toBe(2);
	all(".ui-pieces .ui-next")[0]!.click();
	expect(t.dialog()!.textContent).toContain("SET 4");
});

test("exchanges and buys, and loads again after that", async () => {
	const world = await open();
	all(".ui-pieces .ui-lime")[1]!.click();
	all(".ui-pieces .ui-green")[0]!.click();
	expect(t.actions()).toEqual([{ type: "finishPieces", collection: 2, buy: false }, { type: "finishPieces", collection: 1, buy: true }]);
	world.emit({ type: "got", by: "finishPieces", rewards: [{ kind: 544, count: 1 }] });
	await settle();
	expect(load).toHaveBeenCalledTimes(2);
});

test("without enough cash it can not be bought", async () => {
	await open(2);
	expect(all(".ui-pieces .ui-green")[0]!.getAttribute("aria-disabled")).toBe("true");
});

test("trolls have none", async () => {
	data = { ...data, pieces: [] };
	await open();
	expect(t.dialog()!.textContent).toContain("Trolls");
});
