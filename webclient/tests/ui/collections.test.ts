// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { checkCollections } from "../../src/net/check.ts";
import { fakeWorld, kind, setup, STATUS } from "./fakeWorld.ts";
import type { Collection, Collections } from "../../src/game/types.ts";

const { id: _, ...soldier } = kind({ name: "Soldier", image: "soldier", unit: true });
const cash = (amount: number) => ({ resource: "cash", amount }) as const;
const one = (id: number, owned: boolean[], done = false): Collection => ({
	id, name: `LINE ${id}`, reward: cash(1), done, units: owned.map((has, i) => ({ kind: id * 10 + i, price: cash(2 + i), owned: has })),
});
let data: Collections, t: ReturnType<typeof setup>;
const load = vi.fn(async () => data);
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(() => {
	const collections = [one(1, [true, false]), one(2, [true, true]), one(3, [true], true), one(4, [false])];
	data = checkCollections({ collections, pieces: [], kinds: Object.fromEntries(collections.flatMap(({ units }) => units.map(unit => [unit.kind, soldier]))) });
	load.mockClear();
	t = setup({ loadCollections: load });
});
afterEach(() => { t.ui.destroy(); t.parent.remove(); });

async function open(money = 2) {
	const world = fakeWorld({ resources: { ...STATUS.resources, cash: money } });
	t.ui.attach(world);
	[...t.parent.querySelectorAll<HTMLButtonElement>(".ui-menu button")].find(node => node.textContent === "Units")!.click();
	await settle();
	return world;
}
const text = () => t.dialog()!.textContent!;

test("shows three lines on a page and what is missing", async () => {
	await open();
	expect(text()).toContain("Obtained: 4 / 6");
	expect(t.parent.querySelectorAll(".ui-collection").length).toBe(3);
	expect(t.parent.querySelectorAll(".ui-missing").length).toBe(1);
	expect(text()).toContain("Completed");
	t.parent.querySelector<HTMLButtonElement>(".ui-collections .ui-next")!.click();
	expect(text()).toContain("LINE 4");
	expect(text()).toContain("2/2");
});

test("buys a unit, claims a reward and loads again after that", async () => {
	const world = await open(3);
	t.parent.querySelector<HTMLButtonElement>(".ui-missing .ui-green")!.click();
	t.parent.querySelector<HTMLButtonElement>(".ui-collection .ui-lime")!.click();
	expect(t.actions()).toEqual([{ type: "buyCollected", collection: 1, kind: 11 }, { type: "claimCollection", collection: 2 }]);
	expect(load).toHaveBeenCalledTimes(1);
	data = { ...data, collections: [one(1, [true, true])] };
	world.emit({ type: "got", by: "buyCollected", rewards: [{ kind: 11, count: 1 }] });
	await settle();
	expect(load).toHaveBeenCalledTimes(2);
	expect(t.parent.querySelectorAll(".ui-missing").length).toBe(0);
});

test("without enough cash", async () => {
	await open(1);
	expect(t.parent.querySelector(".ui-missing .ui-green")!.getAttribute("aria-disabled")).toBe("true");
});
