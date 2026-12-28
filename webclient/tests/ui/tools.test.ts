// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test } from "vitest";
import { fakeWorld, knight, setup, villager } from "./fakeWorld.ts";
import type { FakeWorld } from "./fakeWorld.ts";

let t: ReturnType<typeof setup>, world: FakeWorld;
beforeEach(() => { t = setup(); world = fakeWorld(); t.ui.attach(world); });
afterEach(() => { t.ui.destroy(); });
const items = (menu: string) => t.buttons(`.ui-menu-${menu} .ui-pennant`);
const open = (menu: string) => { t.find(`.ui-${menu}-button`)!.click(); return !t.find(`.ui-menu-${menu} .ui-pennant`)!.hidden; };
const use = (tool: FakeWorld["tool"]) => { world.tool = tool; world.emit({ type: "tool" }); };

test("the menu of the mouse", () => {
	for (const [i, tool] of (["collect", "remove", "select"] as const).entries()) {
		expect(open("mouse")).toBe(true);
		items("mouse")[i]!.click();
		expect(t.find(".ui-menu-mouse .ui-pennant")!.hidden).toBe(true);
		expect(t.actions().filter(({ type }) => type === "tool").at(-1)).toEqual({ type: "tool", tool });
	}
	expect(t.actions().at(-1)).toEqual({ type: "select", ids: [] });	// the multi tool also gives up the selection
	const before = t.actions().length;
	open("mouse");	// and the button itself
	expect(t.actions().slice(before)).toEqual([{ type: "select", ids: [] }]);
	open("mouse");
	use("collect");
	expect(t.find(".ui-mouse-button")!.getAttribute("aria-label")).toBe("Cancel");
	expect(open("mouse")).toBe(false);	// puts the tool away
	expect(t.actions().at(-1)).toEqual({ type: "tool", tool: "select" });
});

test("only one menu is open, a click somewhere else closes it", () => {
	open("mouse");
	open("world");
	expect(t.find(".ui-menu-mouse .ui-pennant")!.hidden).toBe(true);
	expect(open("world")).toBe(false);
	open("gift");
	document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
	expect(t.find(".ui-menu-gift .ui-pennant")!.hidden).toBe(true);
});

test("the square tool", () => {
	const square = t.find(".ui-box-button")!;
	square.click();
	use("box");
	expect(square.getAttribute("aria-pressed")).toBe("true");
	square.click();
	expect(t.actions()).toEqual([{ type: "tool", tool: "box" }, { type: "tool", tool: "select" }]);
});

test("what needs fights says so", () => {
	open("world");
	const tourney = items("world")[0]!;
	tourney.click();
	expect([tourney.getAttribute("aria-disabled"), tourney.dataset.tip]).toEqual(["true", "Not possible in this version yet"]);
	expect([t.actions(), t.dialog()]).toEqual([[], null]);
});

test("the number of stored things, and the storage", async () => {
	const count = t.find(".ui-gift-count")!;
	expect(count.hidden).toBe(true);
	world.change({ storage: [{ kind: 1, count: 20, sell: null }, { kind: 2, count: 1, sell: null }] });
	expect(count.textContent).toBe("21");
	open("gift");
	items("gift")[1]!.click();
	await new Promise(done => setTimeout(done));
	expect(t.dialog()).not.toBeNull();
});

test("all units", () => {
	world.put(1, villager);
	world.put(2, knight);
	world.put(3, knight);
	world.put(4, knight, null, false);
	open("gift");
	items("gift")[1]!.click();
	t.button("[role=dialog]", "Units on the map")!.click();
	const cards = t.buttons("[role=dialog] .ui-grid");
	expect(cards.map(card => card.getAttribute("aria-label"))).toEqual(["Select: Knight", "Select: Villager"]);
	cards[0]!.click();
	expect(t.actions()).toEqual([{ type: "select", ids: [2, 3] }]);
	expect(t.dialog()).toBeNull();
});

test("the cross asks before it sells", () => {
	world.emit({ type: "askToSell", thing: world.put(1, world.kind(1)!) });
	t.buttons("[role=alertdialog] .ui-buttons")[0]!.click();	// yes
	expect(t.actions()).toEqual([{ type: "sell", id: 1 }]);
});

test("hidden while something is placed or the village can only be looked at", () => {
	const bar = t.find(".ui-toolbar")!;
	world.place({});
	expect(bar.hidden).toBe(true);
	world.place(null);
	expect(bar.hidden).toBe(false);
	world.change({ readOnly: true });
	expect(bar.hidden).toBe(true);
});
