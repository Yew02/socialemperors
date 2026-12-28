// @vitest-environment jsdom
// Work, training, upgrades and the windows for them.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { activity, EVIL, fakeWorld, kind, knight, press, setup, STATUS, villager } from "./fakeWorld.ts";
import type { FakeWorld } from "./fakeWorld.ts";
import type { Activity, LevelUp, Status } from "../../src/game/types.ts";

let t: ReturnType<typeof setup>, world: FakeWorld;
const now = () => Date.now() / 1000;
const PANEL = ".ui-selection";
const labels = (selector: string) => t.buttons(selector).map(one => one.getAttribute("aria-label") ?? one.textContent);
const blocked = (node: HTMLElement | undefined) => node!.getAttribute("aria-disabled") === "true" ? node!.dataset.tip : null;

const HOURS: Activity["hours"] = [{ choice: 0, seconds: 3600, amount: 90 }, { choice: 1, seconds: 7200, amount: 180 }];
const mine = kind({ id: 10, name: "Gold Mine", accepts: "workers", collect: { resource: "gold", amount: 45, seconds: 3600 } });
const barracks = kind({ id: 11, name: "Barracks I", collect: null, trains: 2, upgrade: { kind: 12, name: "Barracks II", price: { resource: "wood", amount: 125 }, level: 12 } });
const COSTS: Status["training"] = { 2: { prices: [{ resource: "gold", amount: 60 }, { resource: "food", amount: 40 }], seconds: 300, population: 2 } };
const queue = (count: number) => activity({ training: { kind: 2, count, limit: 5, started: now() - 100, ready: now() + 200, speedUp: { resource: "cash", amount: 2 } } });

beforeEach(() => {
	vi.useFakeTimers({ now: 1_800_000_000_000 });
	t = setup();
	world = fakeWorld({ training: COSTS });
	world.kinds.set(12, kind({ id: 12, name: "Barracks II", image: "barracks2" }));
	t.ui.attach(world);
});
afterEach(() => {
	t.ui.destroy();
	vi.advanceTimersByTime(40);	// jsdom has short ones of its own for the focus
	expect(vi.getTimerCount()).toBe(0);
	t.parent.remove();
	vi.useRealTimers();
});

test("villagers in a building", () => {
	world.put(1, mine);
	world.alter(1, { activity: activity({ capacity: 3 }) });
	world.select(1);
	expect(t.text(".ui-ready")).toBe("Put villagers inside to produce resources");
	expect(labels(".ui-places")).toEqual(["Call a villager", "Call a villager", "Call a villager"]);
	const places = t.buttons(".ui-places");
	places[0]!.click();
	places[0]!.click();	// a double click calls only one
	expect(t.actions()).toEqual([{ type: "callWorker", id: 1 }]);
	world.alter(1, { activity: activity({ capacity: 3, inside: [villager.id] }) });
	expect(t.buttons(".ui-places")).toEqual(places);
	expect(labels(".ui-places")).toEqual(["Villager: send out", "Call a villager", "Call a villager"]);
	expect(t.text(".ui-capacity")).toBe("CAPACITY 1/3");
	vi.advanceTimersByTime(1000);
	places[0]!.click();
	expect(t.actions().at(-1)).toEqual({ type: "leave", id: 1, kind: villager.id });
});

test("nobody can be called", () => {
	world.put(1, mine);
	world.alter(1, { activity: activity({ capacity: 1 }) });
	world.select(1);
	t.dispatch.mockImplementation(() => world.emit({ type: "refused", reason: "notFound" }));
	t.buttons(".ui-places")[0]!.click();
	expect(t.text(".ui-notices")).toBe("There is no villager without work.");
	world.emit({ type: "refused", reason: "notFound" });
	expect(t.text(".ui-notices")).toBe("This is not there any more.");
});

test("the choice of the hours opens by itself, but only once", () => {
	world.put(1, mine);
	world.alter(1, { activity: activity({ capacity: 3, hours: HOURS }) });
	world.select(1);
	expect(t.dialog()).toBeNull();	// nobody is inside
	expect(blocked(t.button(PANEL, "Select Time"))).toBe("Put villagers inside to produce resources");
	t.button(PANEL, "Select Time")!.click();
	expect(t.dialog()).toBeNull();
	world.select();
	world.alter(1, { activity: activity({ capacity: 3, hours: HOURS, inside: [3, 3] }) });
	world.select(1);
	expect(labels("[role=dialog] .ui-grid")).toEqual(["Select: Some gold, 1 h", "Select: Gold, 2 h"]);
	expect([...t.parent.querySelectorAll(".ui-hour .ui-number")].map(one => one.textContent)).toEqual(["90", "180"]);
	press(document.body, "Escape");
	world.emit({ type: "selection" });
	world.change({});
	expect(t.dialog()).toBeNull();
	t.button(PANEL, "Select Time")!.click();
	t.buttons("[role=dialog] .ui-grid")[1]!.click();
	expect(t.dialog()).toBeNull();
	expect(t.actions()).toEqual([{ type: "hours", id: 1, choice: 1 }]);

	world.alter(1, { ready: now() + 5400, activity: activity({ started: now() - 1800, capacity: 3, hours: HOURS, inside: [3, 3], amount: 180 }) });
	expect([t.text(".ui-earns"), t.text(".ui-ready")]).toEqual(["Earns:  180", "Next Collection: 1 h 30 min"]);
	expect(t.find(".ui-time .ui-fill")!.style.clipPath).toMatch(/^inset\(0(px)? 75(\.0)?% /);
	expect(t.button(PANEL, "Select Time")).toBeUndefined();
	world.alter(1, { ready: now() });
	t.button(PANEL, "Collect")!.click();
	expect(t.actions().at(-1)).toEqual({ type: "collect", id: 1 });
});

test("the window of the hours closes when the building works or is gone", () => {
	const inside = activity({ capacity: 3, hours: HOURS, inside: [3] });
	world.put(1, mine);
	world.alter(1, { activity: inside });
	world.select(1);
	world.alter(1, { ready: now() + 60 });
	expect(t.dialog()).toBeNull();
	world.alter(1, { ready: null });
	t.button(PANEL, "Select Time")!.click();
	const thing = world.things.get(1)!;
	world.things.delete(1);
	world.emit({ type: "removed", thing });
	expect(t.dialog()).toBeNull();
});

test("a tree", () => {
	world.put(1, kind({ name: "Tree", harvest: true, sell: null, accepts: "workers", collect: { resource: "wood", amount: 50, seconds: 60 } }), null, false);
	world.select(1);
	expect([t.text(".ui-earns"), t.text(".ui-ready")]).toEqual(["Earns:  50", "Select a villager and click this resource to harvest it"]);
	expect(labels(PANEL)).toEqual(["Call a villager"]);
	t.buttons(PANEL)[0]!.click();
	expect(t.actions()).toEqual([{ type: "callWorker", id: 1 }]);
	world.alter(1, { ready: now() + 30, activity: activity({ amount: 50 }) });
	expect(t.text(".ui-ready")).toBe("Next Collection: 30 s");
	world.alter(1, { ready: now() });
	t.button(PANEL, "Collect")!.click();
	expect(t.actions().at(-1)).toEqual({ type: "collect", id: 1 });
});

test("training: quick clicks, the queue, cancel and speed up", () => {
	world.put(1, barracks);
	world.select(1);
	const train = t.button(PANEL, "TRAIN")!;
	expect(train.textContent).toBe("TRAIN 60 4005:00");
	expect([...train.querySelectorAll("img")].map(img => img.alt)).toEqual(["gold", "food"]);
	train.focus();
	for (let i = 0; i < 3; i++) train.click();
	expect(t.actions()).toEqual(Array(3).fill({ type: "train", id: 1 }));

	world.alter(1, { own: false, activity: queue(3) });	// busy now, but the same buttons
	expect(t.button(PANEL, "TRAIN")).toBe(train);
	expect(document.activeElement).toBe(train);
	expect(t.parent.querySelectorAll(".ui-queued .ui-thumb")).toHaveLength(3);
	expect(t.text(".ui-queue")).toBe("3 in training");
	expect(t.text(".ui-rest")).toBe("03:20");
	vi.advanceTimersByTime(1000);
	expect(t.text(".ui-rest")).toBe("03:19");
	expect(t.buttons(".ui-tools")).toEqual([]);
	const first = t.find(".ui-queued .ui-thumb");
	world.alter(1, { activity: queue(5) });
	expect(t.find(".ui-queued .ui-thumb")).toBe(first);
	expect(blocked(train)).toBe("The training queue is full.");
	train.click();

	const cancel = t.buttons(".ui-queue")[0]!;
	cancel.click();
	cancel.click();
	const speedUp = t.button(PANEL, "SPEED UP")!;
	expect(speedUp.textContent).toBe("SPEED UP 2 ");
	speedUp.click();
	speedUp.click();	// costs cash, not twice by mistake
	expect(t.actions().slice(3)).toEqual([{ type: "cancelTraining", id: 1 }, { type: "cancelTraining", id: 1 }, { type: "speedUp", id: 1 }]);
	world.change({ resources: { ...STATUS.resources, cash: 1 } });
	expect(blocked(speedUp)).toBe("Not enough cash");
	world.alter(1, { own: true, activity: activity() });
	expect(t.text(".ui-rest")).toBeNull();
	expect(t.button(PANEL, "SPEED UP")).toBeUndefined();
});

test("why nothing can be trained", () => {
	world.put(1, barracks);
	world.select(1);
	const train = t.button(PANEL, "TRAIN")!;
	expect(blocked(train)).toBeNull();
	world.change({ resources: { ...STATUS.resources, food: 39 } });
	expect([blocked(train), t.text(".ui-orders .ui-bad")]).toEqual(["Not enough food", "Not enough food"]);
	train.click();
	expect(t.dispatch).not.toHaveBeenCalled();
	world.change({ population: { used: 19, limit: 20 } });
	expect(blocked(train)).toBe("You can't accommodate more population. Build more houses.");
	world.change({ resources: STATUS.resources, population: { used: 18, limit: 20 } });
	expect(blocked(train)).toBeNull();
});

test("upgrade", () => {
	world.put(1, barracks);
	world.select(1);
	t.button(PANEL, "Upgrade")!.click();
	expect(t.dialog()!.textContent).toContain("Upgrade to Barracks II?");
	expect([...t.parent.querySelectorAll(".ui-steps figure")].map(one => one.textContent)).toEqual(["Barracks I", "Barracks II"]);
	expect(document.activeElement!.textContent).toBe("NO");
	const yes = t.button("[role=alertdialog]", "YES")!;
	world.change({ level: 11 });
	expect(t.text(".ui-upgrade .ui-reason")).toBe("You need to be level 12 to upgrade this building.");
	world.change({ level: 12, resources: { ...STATUS.resources, wood: 124 } });
	expect(t.text(".ui-upgrade .ui-reason")).toBe("Not enough wood");
	yes.click();
	expect(t.dispatch).not.toHaveBeenCalled();
	world.change({ resources: STATUS.resources });
	yes.click();
	expect([t.actions(), t.dialog()]).toEqual([[{ type: "upgrade", id: 1 }], null]);
	world.alter(1, { kind: world.kind(12)! });
	expect(t.text(`${PANEL} h2`)).toBe("Barracks II");
	expect(t.button(PANEL, "Upgrade")).toBeUndefined();
});

test("a building that trains shows both names, and its attack is not in the way", () => {
	world.put(1, kind({ name: "Castle I", trains: 2, attack: 22 }));
	world.select(1);
	expect([t.text(`${PANEL} h2`), t.text(".ui-names strong")]).toEqual(["Castle I", "Knight"]);
	expect(t.find(`${PANEL} .ui-facts`)).toBeNull();
});

test("into the storage", () => {
	world.put(1, kind());
	world.select(1);
	t.openTools();
	t.button(PANEL, "Put in storage")!.click();
	t.button(PANEL, "Put in storage")!.click();
	expect(t.actions()).toEqual([{ type: "store", id: 1 }]);
});

test("helpers", () => {
	const helpers = (hired: number) => activity({ helpers: { names: ["Bors", EVIL, "Galahad"], hired, price: { resource: "cash", amount: 3 } } });
	world.put(1, kind({ collect: null }));
	world.alter(1, { activity: helpers(1) });
	world.select(1);
	expect(t.text(".ui-ready")).toBe("Workers 1/3");
	t.button(PANEL, "Hire")!.click();
	expect([...t.parent.querySelectorAll(".ui-helpers li")].map(one => one.textContent)).toEqual(["BorsHired", EVIL, "Galahad"]);
	const hire = t.button("[role=dialog]", "Hire")!;
	hire.click();
	world.alter(1, { activity: helpers(2) });
	hire.click();
	expect(t.actions()).toEqual([{ type: "hire", id: 1 }, { type: "hire", id: 1 }]);
	expect(t.text(".ui-count-line")).toBe("Workers 2/3");
	world.change({ resources: { ...STATUS.resources, cash: 2 } });
	expect(blocked(hire)).toBe("Not enough cash");
	world.alter(1, { activity: activity() });
	expect(t.dialog()).toBeNull();
});

test("market", () => {
	const market = { amount: 500, offers: [{ resource: "wood" as const, buy: 500, sell: 375 }, { resource: "food" as const, buy: 750, sell: 560 }], left: 2, until: now() + 3600 };
	world.put(1, kind({ collect: null, window: "market" }));
	world.select(1);
	const open = t.button(PANEL, "Open")!;
	expect(blocked(open)).toContain("needs to be staffed");
	open.click();
	expect(t.dialog()).toBeNull();
	world.change({ market });
	expect(blocked(open)).toBeNull();
	t.button(PANEL, "Open")!.click();
	expect(labels("[role=dialog] .ui-grid")).toEqual(["Buy 500 wood", "Buy 500 food", "Sell 500 wood", "Sell 500 food"]);
	const [buyWood, , sellWood, sellFood] = t.buttons("[role=dialog] .ui-grid");
	expect([blocked(sellWood), blocked(sellFood)]).toEqual(["Not enough wood", null]);	// has 200 wood
	buyWood!.click();
	buyWood!.click();
	sellWood!.click();
	sellFood!.click();
	expect(t.actions()).toEqual([
		{ type: "trade", resource: "wood", buy: true }, { type: "trade", resource: "wood", buy: true }, { type: "trade", resource: "food", buy: false }]);
	expect([t.text(".ui-trades"), t.text(".ui-reset")]).toEqual(["Trades left today: 2", "Prices start again in 1 h"]);
	vi.advanceTimersByTime(60_000);
	expect(t.text(".ui-reset")).toBe("Prices start again in 59 min");
	world.change({ market: { ...market, left: 0 } });
	expect(blocked(buyWood)).toBe("Market resources have been exhausted.");
	world.change({ market: null });
	expect(t.dialog()).toBeNull();
});

test("units in the warehouse", () => {
	world.put(1, kind({ collect: null, accepts: "units", window: "unitStorage" }));
	world.change({ unitStorage: { units: [{ kind: 2, count: 2, sell: null }, { kind: 3, count: 1, sell: null }], capacity: 20, enlarge: null } });
	world.select(1);
	t.button(PANEL, "Open")!.click();
	expect(t.text(".ui-units dl")).toBe("SLOTS USED:3EMPTY SLOTS:17");
	const use = t.buttons("[role=dialog] .ui-grid")[0]!;
	use.focus();
	use.click();
	world.change({ unitStorage: { units: [{ kind: 2, count: 1, sell: null }, { kind: 3, count: 1, sell: null }], capacity: 20, enlarge: null } });
	expect(t.buttons("[role=dialog] .ui-grid")[0]).toBe(use);
	use.click();
	expect(t.actions()).toEqual([{ type: "takeUnit", kind: 2 }, { type: "takeUnit", kind: 2 }]);
	world.change({ unitStorage: { units: [{ kind: 3, count: 1, sell: null }], capacity: 20, enlarge: null } });
	expect(document.activeElement!.getAttribute("aria-label")).toBe("USE UNIT: Villager");
	world.change({ unitStorage: { units: [], capacity: 20, enlarge: null } });
	expect(t.text(".ui-empty-line")).toContain("click on the warehouse");
	expect(document.activeElement).toBe(t.dialog());
});

test("land", () => {
	const cell = (x: number, y: number) => ({ x: x * 20, y: y * 20, width: 20, height: 20 });
	const piece = (x: number, y: number) => ({ id: y * 5 + x + 1, ...cell(x, y) });
	const expand = () => t.find<HTMLButtonElement>(".ui-menu-world .ui-tool:last-child")!;
	expect(expand().hidden).toBe(true);
	const prices = [{ resource: "gold", amount: 4000 }, { resource: "cash", amount: 20 }] as const;
	world.change({ land: [cell(1, 1)], landOffer: { pieces: [piece(1, 0), piece(2, 1), piece(4, 4)], prices } });
	t.find(".ui-world-button")!.click();
	expect(t.find(".ui-menu-world .ui-pennant")!.hidden).toBe(false);
	expand().click();
	expect(t.find(".ui-menu-world .ui-pennant")!.hidden).toBe(true);
	expect(labels(".ui-map")).toEqual(["Far Northeast 1", "Northeast", "number 25"]);
	const [gold, cash] = t.buttons("[role=dialog] .ui-foot");
	gold!.click();
	expect(t.text(".ui-no-gold")).toBeNull();
	expect(blocked(gold)).toBe("Click on a sign to expand your Town");
	const wanted = t.buttons(".ui-map")[1]!;
	expect([wanted.style.left, wanted.style.top, wanted.style.width]).toEqual(["40%", "20%", "20%"]);
	wanted.click();
	expect([wanted.getAttribute("aria-pressed"), t.text(".ui-hint-line")]).toEqual(["true", "Buy your Northeast expansion with:"]);
	expect([blocked(gold), blocked(cash)]).toEqual([null, "Not enough cash"]);
	gold!.click();
	gold!.click();
	expect(t.actions()).toEqual([{ type: "buyLand", land: 8, resource: "gold" }]);
	world.change({ land: [cell(1, 1), cell(2, 1)], landOffer: { pieces: [piece(1, 0)], prices: [prices[1]] } });
	expect(labels("[role=dialog] .ui-foot")).toEqual(["Buy 20 "]);
	expect(t.text(".ui-no-gold")).toBe("You need more neighbors to buy this with gold.");
	expect(t.parent.querySelectorAll(".ui-owned")).toHaveLength(2);
	expect(t.text(".ui-hint-line")).toBe("Click on a sign to expand your Town");
	world.change({ landOffer: null });
	expect([t.text(".ui-hint-line"), expand().hidden]).toEqual(["There is no more land to buy.", true]);
});

const level = (part: Partial<LevelUp> = {}): LevelUp => ({ level: 13, name: "Knight", reward: { resource: "gold", amount: 500 }, unlocked: [1, 99], ...part });

test("levels are shown one after another", () => {
	world.emit({ type: "levelUp", levels: [level(), level({ level: 14, reward: null, unlocked: [] })] });
	expect(t.dialog()!.textContent).toBe("LEVEL 13!You've reached Knight rankLEVEL REWARD500 UNLOCKED!Mill IOK");
	(document.activeElement as HTMLElement).click();
	expect(t.dialog()!.textContent).toBe("LEVEL 14!You've reached Knight rankOK");
	expect(t.find(".ui-main-layer")!.inert).toBe(true);
	press(document.body, "Escape");
	expect(t.dialog()).toBeNull();
	expect(t.find(".ui-main-layer")!.inert).toBe(false);
});

test("a level does not disturb a placement or another window", () => {
	world.place({ waiting: true });
	world.emit({ type: "levelUp", levels: [level()] });
	expect(t.dialog()).toBeNull();
	world.place(null);
	expect(t.dialog()!.textContent).toContain("LEVEL 13!");
	press(document.body, "Escape");

	world.put(1, kind());
	world.select(1);
	t.openTools();
	t.button(PANEL, "Sell")!.click();
	world.emit({ type: "levelUp", levels: [level({ level: 14 })] });
	expect(t.dialog()!.textContent).toContain("Do you really");
	t.button("[role=alertdialog]", "NO")!.click();
	expect(t.dialog()!.textContent).toContain("LEVEL 14!");
	world.emit({ type: "levelUp", levels: [level({ level: 15 })] });
	t.ui.attach(fakeWorld());	// another village
	expect(t.dialog()).toBeNull();
});

test("population", () => {
	expect(t.text(".ui-population")).toBe("8/20");
	expect(t.find(".ui-population")!.classList.contains("ui-bad")).toBe(false);
	world.change({ population: { used: 20, limit: 20 } });
	expect(t.find(".ui-population")!.classList.contains("ui-bad")).toBe(true);
});

test("read only: everything can be seen, nothing can be ordered", () => {
	const other = fakeWorld({ readOnly: true, training: COSTS });
	t.ui.attach(other);
	other.put(1, mine);
	other.put(2, barracks);
	other.alter(1, { activity: activity({ capacity: 3, inside: [3], hours: HOURS }) });
	other.alter(2, { activity: queue(2), own: false });
	other.select(1);
	expect(t.dialog()).toBeNull();
	expect(t.buttons(PANEL).filter(one => !one.disabled)).toEqual([]);
	expect(t.parent.querySelectorAll(".ui-taken")).toHaveLength(1);
	other.select(2);
	expect(t.buttons(PANEL).map(one => one.className)).toEqual([]);
	expect(t.text(".ui-rest")).toBe("03:20");
	expect(knight.name).toBe(t.text(".ui-names strong"));
});
