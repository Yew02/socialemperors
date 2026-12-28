// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { activity, fakeWorld, kind, knight, setup } from "./fakeWorld.ts";
import { STATUS as SERVER } from "../net/helpers.ts";
import { texts } from "../../src/ui/texts.ts";
import type { Houses, Status } from "../../src/game/types.ts";

const ALL = SERVER.houses as Required<Houses>, resources = { gold: 9000, wood: 0, stone: 0, food: 0, cash: 50 };
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

/** Selects a building with this window and opens it from the panel. */
function open<K extends keyof Houses>(name: K, house: Houses[K], status: Partial<Status> = {}) {
	const page = setup(), world = fakeWorld({ resources, houses: { [name]: house }, ...status });
	const building = kind({ id: 50, name: "House", window: name, collect: null });
	world.kinds.set(50, building);
	world.put(9, building);
	page.ui.attach(world);
	page.ui.showMessage({ type: "loaded", seconds: 1, missing: [] });
	world.alter(9, { activity: activity() });
	world.select(9);
	const opener = [...page.parent.querySelectorAll<HTMLButtonElement>("button")].filter(page.visible).find(node => /^Open/i.test(node.textContent!.trim()));
	opener?.click();
	return { ...page, world, orders: () => page.actions().filter(({ type }) => type === "house"), press: (text: string) => page.button("[role=dialog]", text)!.click() };
}

test.each(Object.keys(ALL) as (keyof Houses)[])("the window of %s opens, and closes when the building is gone", name => {
	const { dialog, world } = open(name, ALL[name] as never);
	expect(dialog()).not.toBeNull();
	world.change({ houses: {} });
	expect(dialog()).toBeNull();
});

test("the dead come back for potions", () => {
	const { press, orders, world, button } = open("graveyard", { ...ALL.graveyard, units: [{ kind: 2, count: 4, potions: 3 }] });
	press("3");
	press("Buy 10");
	expect(orders()).toEqual([{ type: "house", do: "revive", id: 2 }, { type: "house", do: "buyPotions", id: 0 }]);
	world.change({ houses: { graveyard: { ...ALL.graveyard, potions: 2, units: [{ kind: 2, count: 3, potions: 3 }] } } });
	expect(button("[role=dialog]", "3")!.dataset.tip).toContain("potions");
	button("[role=dialog]", "3")!.click();
	expect(orders()).toHaveLength(2);
});

test("a hero needs a level", () => {
	const { button, dialog } = open("altar", [{ kind: 2, text: "Strong", level: 90, price: { resource: "cash", amount: 1 } }]);
	expect(button("[role=dialog]", "Get Hero")).toBeUndefined();
	expect(dialog()!.textContent).toContain("Level 90");
});

test("only owned time can be used", () => {
	const { buttons, orders } = open("time", [{ seconds: 3600, price: { resource: "cash", amount: 1 }, owned: 0 }, { seconds: 7200, price: { resource: "cash", amount: 99 }, owned: 1 }]);
	for (const one of buttons("[role=dialog] .ui-packet")) one.click();
	expect(orders()).toEqual([{ type: "house", do: "buyTime", id: 0 }, { type: "house", do: "useTime", id: 1 }]);
});

test("the friends of a building are hired and opened by its kind", () => {
	const { press, orders, world, button } = open("knights", { ...ALL.knights, hired: 4, kind: 2 });
	press("Recruit!");
	world.change({ houses: { knights: { ...ALL.knights, hired: 5, kind: 2 } } });
	press("Call the knights");
	expect(orders()).toEqual([{ type: "house", do: "hire", id: 50 }, { type: "house", do: "open", id: 50 }]);
	world.change({ population: { used: 20, limit: 20 } });
	expect(button("[role=dialog]", "Call the knights")!.dataset.tip).toContain("population");
});

test("the resource of the allies is chosen first and can be changed", () => {
	const { press, orders, world, button } = open("allies", ALL.allies);
	press("stone");
	expect(orders()).toEqual([{ type: "house", do: "goods", id: 2 }]);
	world.change({ houses: { allies: { ...ALL.allies, resource: "stone", ready: Date.now() / 1000 + 60 } } });
	expect(button("[role=dialog]", "Collect")!.getAttribute("aria-disabled")).toBe("true");
	press("Change resource");
	expect(button("[role=dialog]", "food")).toBeDefined();
});

test("a wait counts down and the window changes at its end", () => {
	vi.useFakeTimers();
	const now = Date.now() / 1000, training = { ...ALL.riders.training!, ready: now + 65 };
	const { dialog, find, world, button } = open("riders", { ...ALL.riders, training });
	expect(find(".ui-house-time")!.textContent).toBe("01:05");
	vi.advanceTimersByTime(5000);
	expect(find(".ui-house-time")!.textContent).toBe("01:00");
	world.change({ houses: { riders: { ...ALL.riders, training: { ...training, ready: null } } } });
	expect(dialog()!.querySelector(".ui-house-time")).toBeNull();
	expect(button("[role=dialog]", "Train")!.getAttribute("aria-disabled")).not.toBe("true");
});

test("a sacrifice asks first", () => {
	const steps = [{ offer: { kind: 2 }, done: false, here: true }, { offer: { resource: "gold", amount: 10000 }, done: false, here: false }] as const;
	const { press, orders, parent, button } = open("temple", { ...ALL.temple, steps });
	expect(button("[role=dialog]", "Offering")!.dataset.tip).toContain("gold");
	press("Sacrifice");
	expect(orders()).toEqual([]);
	expect(parent.querySelector("[role=alertdialog]")!.textContent).toContain(knight.name);
	[...parent.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button")].find(node => node.textContent!.toLowerCase() === texts.yes.toLowerCase())!.click();
	expect(orders()).toEqual([{ type: "house", do: "offer", id: 0 }]);
});

const DARTS: NonNullable<Status["darts"]> = { prizes: [2, 2, 2, 2, 2, 2], extra: 2, hasExtra: false, count: 25, shot: [{ balloon: 3, prize: 1 }], price: null, until: null };

test("a unit is sacrificed after a question, and the window comes back", async () => {
	const { press, orders, find, dialog } = open("sacrifice", [{ kind: 2, count: 2, reward: { resource: "gold", amount: 5 } }]);
	press("Sacrifice");
	expect(orders()).toEqual([]);
	[...find("[role=alertdialog]")!.querySelectorAll("button")].find(node => node.textContent === texts.yes)!.click();
	expect(orders()).toEqual([{ type: "house", do: "sacrifice", id: 2 }]);
	await vi.waitFor(() => expect(dialog()!.textContent).toContain("Sacrifice Altar"));
});

test("a dart is thrown at one balloon", () => {
	const page = setup(), world = fakeWorld({ resources, darts: DARTS });
	page.ui.attach(world);
	page.ui.showMessage({ type: "loaded", seconds: 1, missing: [] });
	page.find("[data-tool=dart], .ui-menu-gift .ui-tool:last-child")!.click();
	const balloons = page.buttons(".ui-darts-board"), thrown = () => page.actions().filter(({ type }) => type === "house");
	expect(balloons).toHaveLength(25);
	balloons[0]!.click();
	expect(thrown()).toEqual([]);
	page.button(".ui-darts-play", "Play")!.click();
	balloons[3]!.click();	// popped
	balloons[0]!.click();
	balloons[1]!.click();	// one dart
	expect(thrown()).toEqual([{ type: "house", do: "dart", id: 0 }]);
	world.change({ darts: { ...DARTS, shot: [...DARTS.shot, { balloon: 0, prize: 4 }], price: { resource: "cash", amount: 99 } } });
	expect(page.find(".ui-darts-won")!.textContent).toContain("Knight");
	expect(page.parent.querySelectorAll(".ui-dart-prize.ui-here")).toHaveLength(2);
	expect(page.button(".ui-darts-play", "Play")!.dataset.tip).toContain("cash");
});

test("cash is added from the top of the screen", () => {
	const page = setup(), world = fakeWorld();
	page.ui.attach(world);
	page.ui.showMessage({ type: "loaded", seconds: 1, missing: [] });
	page.find(".ui-bar .ui-add-cash")!.click();
	const buy = [...page.parent.querySelectorAll<HTMLElement>(".ui-cash-shop .ui-offer button")];
	expect(buy).toHaveLength(6);
	buy[3]!.click();
	expect(page.actions()).toContainEqual({ type: "buyCash", amount: 250 });
	expect(page.dialog()).not.toBeNull();	// for the next one
});

test("the village gets another name", () => {
	const page = setup(), world = fakeWorld({ towns: { current: 0, list: [{ race: "humans", level: 1, name: "Camelot" }], offer: null } });
	page.ui.attach(world);
	page.ui.showMessage({ type: "loaded", seconds: 1, missing: [] });
	expect(page.text(".ui-name")).toBe("Camelot");
	page.find(".ui-name")!.click();
	const input = page.find<HTMLInputElement>("[role=dialog] input")!;
	input.value = "  ";
	input.dispatchEvent(new Event("input"));
	page.button("[role=dialog]", "OK")!.click();
	input.value = " New   Rome ";
	input.dispatchEvent(new Event("input"));
	page.button("[role=dialog]", "OK")!.click();
	expect(page.actions().filter(({ type }) => type === "rename")).toEqual([{ type: "rename", name: "New Rome" }]);
	expect(page.dialog()).toBeNull();
});
