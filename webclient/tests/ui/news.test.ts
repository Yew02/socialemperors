// @vitest-environment jsdom
// Goals, the daily reward, packs, nests, the soul mixer and animals.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { activity, entry, EVIL, fakeWorld, kind, knight, press, setup, STATUS } from "./fakeWorld.ts";
import type { FakeWorld } from "./fakeWorld.ts";
import type { Catalog, Goal, LevelUp, Nest, Offer, Pack, Status } from "../../src/game/types.ts";

let t: ReturnType<typeof setup>, world: FakeWorld, catalog: Catalog;
const now = () => Date.now() / 1000;
const blocked = (node: HTMLElement | undefined) => node!.getAttribute("aria-disabled") === "true" ? node!.dataset.tip : null;
const title = () => t.dialog()?.querySelector(".ui-title")?.textContent ?? null;
const inDialog = (text: string) => t.button("[role=dialog]", text);
const names = (selector: string) => [...t.parent.querySelectorAll(`${selector} .ui-unit-name`)].map(one => one.textContent);
const wait = async (ms = 0) => { await vi.advanceTimersByTimeAsync(ms); };

const goal = (id: number, part: Partial<Goal> = {}): Goal => ({
	id, title: `Goal ${id}`, text: `Do ${id}`, image: null, person: null, reward: { resource: "gold", amount: 500 }, done: 1, needed: 3, skip: null, watch: null, possible: true, ...part,
});
const goals = (...ids: number[]) => ids.map(id => goal(id));
const daily: Status["daily"] = { today: 1, ready: true, days: [
	[{ resource: "gold", amount: 1000 }], [{ resource: "xp", amount: 50 }, { resource: "mana", amount: 5 }], [{ resource: "wood", amount: 9 }], [{ resource: "cash", amount: 1 }], [{ kind: 2, count: 1 }],
] };
const pack: Pack = { id: 4, name: "Hero Pack", text: "Heroes!", image: "hero.png", price: { resource: "cash", amount: 5 }, level: 1, left: 6,
	discounts: [{ count: 5, percent: 10 }, { count: 10, percent: 20 }], units: [{ kind: 2, chance: 12.5 }, { kind: 99, chance: .25 }] };
const offer: Offer = { id: 8, price: { resource: "cash", amount: 3 }, rewards: [{ resource: "gold", amount: 700 }], choices: [[2, 99], [3]], surprise: [{ kind: 2, chance: 100 }] };
const { id: _, ...ghost } = kind({ name: EVIL, image: "ghost", unit: true });

beforeEach(() => {
	vi.useFakeTimers({ now: 1_800_000_000_000 });
	catalog = { limitedDays: 1, entries: [entry()], packs: [pack], offers: [offer], kinds: { 99: ghost } };
	t = setup({ loadCatalog: async () => catalog });
	world = fakeWorld({ resources: { ...STATUS.resources, cash: 30 } });
});
afterEach(() => {
	t.ui.destroy();
	vi.advanceTimersByTime(40);
	expect(vi.getTimerCount()).toBe(0);
	t.parent.remove();
	vi.useRealTimers();
});
const open = async () => {
	t.find<HTMLButtonElement>(".ui-build")!.click();
	await wait();
};
const openPack = async (i = 0) => {
	await open();
	t.find("#ui-tab-news")!.click();
	t.button(".ui-pills", "Unit Packs")!.click();
	t.buttons(".ui-cards")[i]!.click();
};

test("the list of goals", () => {
	world.status = { ...world.status, goals: [...goals(1, 2, 3, 4, 5, 6), goal(7, { possible: false, title: EVIL })] };
	t.ui.attach(world);
	const rows = () => t.buttons(".ui-goal-list").map(one => one.querySelector(".ui-goal-title")!.textContent);
	expect(rows()).toEqual(["Goal 1", "Goal 2"]);	// the others come when one of these is finished
	expect(t.parent.querySelectorAll(".ui-goal-new:not([hidden])")).toHaveLength(0);
	const kept = t.buttons(".ui-goal-list")[1];

	world.change({ goals: [...goals(2, 3), goal(7)] });
	expect(rows()).toEqual(["Goal 2", "Goal 3"]);
	expect(t.buttons(".ui-goal-list")[0]).toBe(kept);
	expect(t.parent.querySelectorAll(".ui-goal-new:not([hidden])")).toHaveLength(1);
	world.change({ goals: [goal(2), goal(7, { possible: false, title: EVIL })] });
	expect(t.find(".ui-goals img[src=x]")).toBeNull();
	expect(t.find(".ui-impossible")!.getAttribute("aria-label")).toContain("Not possible in this version yet");
	world.change({ goals: goals(2, 3) });
	t.buttons(".ui-goal-list")[1]!.click();
	expect(t.parent.querySelectorAll(".ui-goal-new:not([hidden])")).toHaveLength(0);
	press(t.dialog()!, "Escape");
	world.change({ goals: [] });
	expect(t.visible(t.find(".ui-goals"))).toBe(false);
});

test("the window of a goal", () => {
	world.status = { ...world.status, goals: [goal(1, { image: "goal_1.jpg", person: "nino", skip: { resource: "cash", amount: 40 } })] };
	t.ui.attach(world);
	t.buttons(".ui-goal-list")[0]!.click();
	expect(title()).toBe("Goal INFO");
	expect(t.text(".ui-goal-text")).toContain("Progress: 1/3");
	expect([...t.parent.querySelectorAll<HTMLImageElement>("[role=dialog] img[src^=pictures]")].map(one => one.getAttribute("src"))).toEqual(["pictures/nino", "pictures/goal_1.jpg"]);
	t.find(".ui-person img")!.dispatchEvent(new Event("error"));
	expect(t.find(".ui-person .ui-goal-icon")).not.toBeNull();
	expect(blocked(inDialog("COMPLETE"))).toBe("Not enough cash");
	world.change({ resources: { ...STATUS.resources, cash: 40 }, goals: [{ ...world.status.goals[0]!, done: 2 }] });
	expect(t.text(".ui-goal-text")).toContain("Progress: 2/3");
	inDialog("COMPLETE")!.click();
	expect(t.actions()).toEqual([{ type: "skipGoal", goal: 1 }]);
	world.change({ goals: [] });
	expect(t.dialog()).toBeNull();
});

test("finished goals together in one message, but not while something is placed", () => {
	t.ui.attach(world);
	world.place({});
	world.emit({ type: "goals", goals: [goal(1), goal(2, { reward: null })] });
	expect(t.text(".ui-goal-done")).toBe("");
	expect(t.visible(t.find(".ui-placement"))).toBe(true);
	world.place(null);
	expect(t.text(".ui-goal-done")).toBe("2 MISSIONS COMPLETED!Goal 1Goal 2500 gold reward");
	world.emit({ type: "goals", goals: [goal(3)] });
	vi.advanceTimersByTime(3500);
	expect(t.text(".ui-goal-done")).toBe("MISSION Goal 3 COMPLETED!500 gold reward");
	vi.advanceTimersByTime(3500);
	expect(t.text(".ui-goal-done")).toBe("");
});

test("the daily reward comes once, after loading and after other windows", async () => {
	world.status = { ...world.status, daily };
	t.ui.showMessage({ type: "loading" });
	t.ui.attach(world);
	expect(t.dialog()).toBeNull();
	world.emit({ type: "levelUp", levels: [{ level: 13, name: "Duke", reward: null, unlocked: [] } satisfies LevelUp] });
	t.ui.showMessage({ type: "loaded", seconds: 1, missing: [] });
	expect(title()).toContain("13");
	press(t.dialog()!, "Escape");
	await wait();
	expect(title()).toBe("Daily Bonus");
	expect([...t.parent.querySelectorAll(".ui-days li")].map(day => day.querySelector("em")?.textContent ?? "")).toEqual(["", "Today", "Tomorrow", "", ""]);
	expect(t.find(".ui-days li")!.querySelector('[alt="Claimed"]')).not.toBeNull();
	press(t.dialog()!, "Escape");
	await wait();
	world.change({});
	t.ui.showMessage({ type: "loaded", seconds: 1, missing: [] });
	expect(t.dialog()).toBeNull();

	t.button(".ui-goals", "")!.click();	// it can be had later as well
	inDialog("Get Prize")!.click();
	expect(t.actions()).toEqual([{ type: "claimDaily" }]);
	world.change({ daily: { ...daily, ready: false } });
	world.emit({ type: "got", by: "claimDaily", rewards: daily.days[1]! });
	expect(title()).toBe("Daily Bonus");
	expect(names(".ui-got")).toEqual(["XP", "mana"]);
	expect(inDialog("Open storage")).toBeUndefined();
	inDialog("OK")!.click();
	expect(t.visible(t.find(".ui-goals"))).toBe(false);
	await wait(5000);
});

test("a pack: prices, chances, opening, again, storage", async () => {
	t.ui.attach(world);
	await openPack();
	expect(title()).toBe("Hero Pack");
	expect(names(".ui-chances")).toEqual(["Knight", EVIL]);
	expect([...t.parent.querySelectorAll(".ui-chances .ui-note")].map(one => one.textContent)).toEqual(["13%", "0.25%"]);
	expect(t.find("[role=dialog] img[src=x]")).toBeNull();
	const buttons = t.buttons(".ui-buy");
	expect(buttons.map(one => one.parentElement!.textContent)).toEqual(["1 PackBuy 5 ", "5 Packs −10%Buy 23 "]);	// ten are not left
	buttons[1]!.click();
	expect(t.actions()).toEqual([{ type: "buyPack", pack: 4, count: 5 }]);
	world.emit({ type: "got", by: "buyPack", rewards: [2, 2, 99, 2, 2].map(id => ({ kind: id, count: 1 })) });
	await wait();
	expect(title()).toBe("Congratulations!");
	expect(t.parent.querySelectorAll(".ui-got li")).toHaveLength(5);
	press(t.dialog()!, "x");
	expect(t.find(".ui-got")!.classList.contains("ui-shown")).toBe(true);
	expect(inDialog("Buy again")).toBeUndefined();	// only one is left
	inDialog("Open storage")!.click();
	await wait();
	expect(t.find("#ui-tab-storage")!.getAttribute("aria-selected")).toBe("true");
});

test("one pack again, and back to the shop", async () => {
	t.ui.attach(world);
	await openPack();
	t.buttons(".ui-buy")[0]!.click();
	world.emit({ type: "got", by: "buyPack", rewards: [{ kind: 2, count: 1 }] });
	inDialog("Buy again")!.click();
	expect(t.actions()).toEqual([1, 1].map(count => ({ type: "buyPack", pack: 4, count })));
	press(t.dialog()!, "Escape");
	await wait();
	await openPack();
	press(t.dialog()!, "Escape");
	await wait();
	expect(t.button(".ui-pills", "Unit Packs")!.getAttribute("aria-pressed")).toBe("true");
});

test("packs that can not be bought", async () => {
	catalog = { ...catalog, packs: [{ ...pack, left: 0, text: "NOT SET UP\nDO NOT BUY" }, { ...pack, id: 5, level: 40, left: null }], offers: [] };
	t.ui.attach(world);
	await open();
	t.find("#ui-tab-news")!.click();
	t.button(".ui-pills", "Unit Packs")!.click();
	expect([...t.parent.querySelectorAll(".ui-pack .ui-reason")].map(one => one.textContent)).toEqual(["Limit reached", expect.stringContaining("40")]);
	expect(t.text(".ui-cards")).not.toContain("SET UP");
	t.buttons(".ui-cards")[1]!.click();
	expect(blocked(t.buttons(".ui-buy")[0])).toContain("40");
});

test("no tab without packs", async () => {
	catalog = { ...catalog, packs: [], offers: [] };
	t.ui.attach(world);
	await open();
	expect(t.find("#ui-tab-news")).toBeNull();
});

test("an offer with a choice", async () => {
	t.ui.attach(world);
	await openPack(1);
	expect(title()).toBe("Special Offer");
	const buy = t.buttons(".ui-buy")[0]!;
	expect(blocked(buy)).toBe("Choose first");
	t.buttons("[role=group]")[1]!.click();
	expect(t.buttons("[role=group]").map(one => one.getAttribute("aria-pressed"))).toEqual(["false", "true", "true"]);
	expect(blocked(buy)).toBeNull();
	buy.click();
	expect(t.actions()).toEqual([{ type: "buyOffer", offer: 8, picks: [99, 3] }]);
});

const nest = (part: Partial<Nest> = {}): Nest => ({ kind: 2, activate: null, step: 1, steps: 3, ready: now() + 60, skip: { resource: "cash", amount: 2 }, ...part });
test("a nest", () => {
	world.status = { ...world.status, dragons: nest({ kind: null, activate: [{ resource: "gold", amount: 9 }, { resource: "cash", amount: 31 }] }) };
	world.put(1, kind({ collect: null, window: "dragons" }));
	t.ui.attach(world);
	world.select(1);
	t.button(".ui-selection", "Open")!.click();
	expect(title()).toBe("Dragon Breeding Nest");
	const [gold, cash] = t.buttons("[role=dialog] .ui-foot");
	expect([blocked(gold), blocked(cash)]).toEqual([null, "Not enough cash"]);
	gold!.click();
	world.change({ dragons: nest() });
	expect(t.text(".ui-nest-progress")).toBe("Progress1/3");
	expect(t.text(".ui-countdown strong")).toBe("01:00");
	expect(blocked(inDialog("Take care"))).toMatch(/Not ready/);
	inDialog("SPEED UP")!.click();
	vi.advanceTimersByTime(60_000);
	expect(t.visible(t.find(".ui-countdown"))).toBe(false);
	inDialog("Take care")!.click();
	world.change({ dragons: nest({ step: 3, ready: null, skip: null }) });
	vi.advanceTimersByTime(1000);
	inDialog("Get Dragon!")!.click();
	expect(t.actions()).toEqual([
		{ type: "nest", nest: "dragons", do: "activate", resource: "gold" }, { type: "nest", nest: "dragons", do: "skip" }, { type: "nest", nest: "dragons", do: "step" }, { type: "nest", nest: "dragons", do: "take" },
	]);
	world.emit({ type: "got", by: "nest", rewards: [{ kind: 2, count: 1 }] });
	expect(names(".ui-got")).toEqual(["Knight"]);
	expect(inDialog("Open storage")).toBeDefined();
});

test("the soul mixer", () => {
	world.put(1, kind({ collect: null, accepts: "units", window: "mixer" }));
	world.alter(1, { activity: activity({ capacity: 2, inside: [2] }) });
	t.ui.attach(world);
	world.select(1);
	t.button(".ui-selection", "Open")!.click();
	expect([...t.parent.querySelectorAll(".ui-soul-name")].map(one => one.textContent)).toEqual(["Knight", "No Soul!"]);
	expect(t.visible(t.find(".ui-mix"))).toBe(false);
	t.button("[role=dialog] .ui-souls", "")!.click();
	world.alter(1, { activity: activity({ capacity: 2, inside: [2, 3], mix: { resource: "cash", amount: 1 }, result: 2 }) });
	expect(t.find(".ui-result")!.querySelector("img, .ui-icon")).not.toBeNull();
	inDialog("Powerup 1")!.click();
	inDialog("START MIXING")!.click();
	world.alter(1, { activity: activity({ capacity: 2, inside: [2, 3], training: { kind: null, count: 1, limit: 1, started: now(), ready: now() + 90, speedUp: { resource: "cash", amount: 1 } } }) });
	expect(t.text(".ui-remaining strong")).toBe("01:30");
	vi.advanceTimersByTime(1000);
	expect(t.text(".ui-remaining strong")).toBe("01:29");
	inDialog("SPEED UP")!.click();
	expect(t.actions()).toEqual([{ type: "leave", id: 1, kind: 2 }, { type: "powerUp", id: 1 }, { type: "mix", id: 1 }, { type: "speedUp", id: 1 }]);
});

test("powerups are not lost without a question", async () => {
	world.put(1, kind({ collect: null, accepts: [2, 3], window: "mixer" }));
	world.alter(1, { activity: activity({ capacity: 2, inside: [2, 3], mix: { resource: "cash", amount: 2 }, result: 2 }) });
	t.ui.attach(world);
	world.select(1);
	t.button(".ui-selection", "Open")!.click();
	t.find(".ui-soul-out")!.click();
	expect(t.actions()).toEqual([]);
	expect(t.dialog()!.textContent).toContain("You will lose your powerups");
	t.button("[role=alertdialog]", "YES")!.click();
	expect(t.actions()).toEqual([{ type: "leave", id: 1, kind: 2 }]);
	await vi.waitFor(() => expect(t.find(".ui-souls")).not.toBeNull());
});

test("choosing a unit for the soul mixer", () => {
	world.put(1, kind({ collect: null, accepts: [2, 3], window: "mixer" }));
	world.alter(1, { activity: activity({ capacity: 2, inside: [3] }) });
	for (const id of [10, 11]) world.put(id, { ...knight, id: 2 });
	world.put(12, { ...knight, id: 2 }, null, false);
	world.put(13, { ...knight, id: 77 });
	world.alter(world.put(14, { ...knight, id: 3, name: "Called" }).id, { summoned: true });
	t.ui.attach(world);
	world.select(1);
	t.button(".ui-selection", "Open")!.click();
	const chooser = t.find(".ui-soul-chooser")!, choose = () => [...t.parent.querySelectorAll<HTMLElement>(".ui-soul-choose")];
	const cells = () => [...chooser.querySelectorAll<HTMLElement>(".ui-soul-cell")];
	expect(chooser.hidden).toBe(true);
	choose()[1]!.click();
	expect(chooser.hidden).toBe(false);
	expect(cells().map(cell => cell.textContent)).toEqual(["x2"]);
	cells()[0]!.dispatchEvent(new Event("pointerover", { bubbles: true }));
	expect(chooser.querySelector("[role=tooltip]")!.textContent).toMatch(/^KnightLife.*Attack Delay.*Attack Range.*Population/);
	cells()[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
	expect([chooser.hidden, title()]).toEqual([true, "SOUL MIXER"]);
	choose()[1]!.click();
	cells()[0]!.click();
	expect(chooser.hidden).toBe(true);
	expect(t.actions().at(-1)).toEqual({ type: "put", id: 1, kind: 2, instead: null });
	choose()[0]!.click();	// somebody is there: the other one comes out
	cells()[0]!.click();
	expect(t.actions().at(-1)).toEqual({ type: "put", id: 1, kind: 2, instead: 3 });
	world.alter(1, { activity: activity({ capacity: 2, inside: [3, 2] }) });
	const souls = () => [...t.parent.querySelectorAll(".ui-soul-name")].map(one => one.textContent);
	const both = souls();
	world.alter(1, { activity: activity({ capacity: 2, inside: [2] }) });	// the other one stays on its side
	expect(souls()[1]).toBe(both[1]);
	expect(souls()[0]).toBe("No Soul!");
});

test("animals", () => {
	world.put(1, kind({ accepts: [2, 3] }));
	world.alter(1, { activity: activity({ capacity: 2, inside: [2] }) });
	world.put(2, { ...knight, name: "Boar", animal: true }, null, false);
	t.ui.attach(world);
	world.select(1);
	expect(t.parent.querySelectorAll(".ui-places li")).toHaveLength(2);
	world.put(3, kind({ accepts: [2, 77], collect: null }));
	world.kinds.set(2, { ...knight, animal: true });
	world.alter(3, { activity: activity({ capacity: 2, inside: [2] }) });
	world.select(3);
	expect(t.text(".ui-ready")).toBe("Put a pair of the same animal to make them breed");
	world.select(2);
	expect(t.text(".ui-walk")).toBe("Send a unit to catch it");
	expect(t.buttons(".ui-selection")).toHaveLength(0);
});

test("one more slot in the warehouse", () => {
	world.status = { ...world.status, unitStorage: { units: [], capacity: 5, enlarge: { resource: "cash", amount: 3 } } };
	world.put(1, kind({ collect: null, window: "unitStorage" }));
	t.ui.attach(world);
	world.select(1);
	t.button(".ui-selection", "Open")!.click();
	inDialog("One more slot")!.click();
	expect(t.actions()).toEqual([{ type: "enlargeStorage" }]);
	world.change({ unitStorage: { units: [], capacity: 6, enlarge: null } });
	expect(inDialog("One more slot")).toBeUndefined();
});

test("a refusal can be read above an open window", async () => {
	t.ui.attach(world);
	await open();
	world.emit({ type: "refused", reason: "limit" });
	expect(t.text(".ui-over")).toMatch(/more of this/);
	await wait(6000);
	expect(t.text(".ui-over")).toBe("");
});
