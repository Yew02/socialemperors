// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { EVIL, entry, fakeWorld, kind, press, setup, STATUS } from "./fakeWorld.ts";
import type { FakeWorld } from "./fakeWorld.ts";
import type { CatalogEntry } from "../../src/game/types.ts";

let t: ReturnType<typeof setup>, world: FakeWorld;
const settle = () => new Promise(resolve => setTimeout(resolve));

function start(loadCatalog: () => Promise<readonly CatalogEntry[]>) {
	t = setup({ loadCatalog: async () => ({ entries: await loadCatalog(), limitedDays: 2, packs: [], offers: [], kinds: {} }) });
	world = fakeWorld();
	t.ui.attach(world);
	t.dispatch.mockImplementation(action => { if (action.type === "startBuilding") world.place({ kind: action.kind }); });
}
async function open(...entries: CatalogEntry[]) {
	start(async () => entries);
	t.find(".ui-build")!.focus();
	t.find(".ui-build")!.click();
	await settle();
}
const cards = () => t.buttons(".ui-cards");
const tabs = () => t.buttons("[role=tablist]");
const reasons = () => cards().map(card => [card.getAttribute("aria-disabled") === "true", card.querySelector(".ui-reason")!.textContent]);

afterEach(() => { t.ui.destroy(); t.parent.remove(); });

test("cards", async () => {
	await open(
		entry({ kind: kind({ name: EVIL }), price: { resource: "gold", amount: 12500 }, level: 3, left: 2 }),
		entry({ price: { resource: "cash", amount: 0 } }),
	);
	expect(t.dialog()!.getAttribute("aria-modal")).toBe("true");
	expect(cards().map(card => card.textContent)).toEqual([`${EVIL}XP GAINED: 3 expCOST: 12,500 `, "Mill IXP GAINED: 3 expCOST: Free "]);
	expect(cards()[0]!.querySelector<HTMLImageElement>(".ui-price img")!.alt).toBe("gold");
	const pictures = [...t.parent.querySelectorAll<HTMLImageElement>(".ui-cards .ui-thumb img")];
	expect(pictures.map(img => [img.getAttribute("src"), img.loading])).toEqual([["thumbs/mill.jpg", "lazy"], ["thumbs/mill.jpg", "lazy"]]);
});

test("why something can not be bought, also after the resources changed", async () => {
	await open(
		entry(), entry({ level: 13 }), entry({ price: { resource: "wood", amount: 1500 } }), entry({ left: 0, level: 50 }),
		entry({ price: { resource: "wood", amount: 200 }, level: 12, left: 1 }),
	);
	expect(reasons()).toEqual([[false, ""], [true, "Requires: Level 13"], [true, "Not enough wood"], [true, "Limit reached"], [false, ""]]);
	const before = cards();
	world.change({ level: 13, resources: { ...STATUS.resources, wood: 100 } });
	expect(reasons()).toEqual([[false, ""], [false, ""], [true, "Not enough wood"], [true, "Limit reached"], [true, "Not enough wood"]]);
	expect(cards()).toEqual(before);
	before[2]!.click();
	expect(t.dispatch).not.toHaveBeenCalled();
});

test("choosing one closes the shop and starts to build", async () => {
	const chosen = entry({ price: { resource: "wood", amount: 60 } });
	await open(chosen);
	cards()[0]!.click();
	expect(t.dialog()).toBeNull();
	expect(t.actions()).toEqual([{ type: "startBuilding", kind: chosen.kind }]);
	expect(t.text(".ui-placement .ui-price")).toBe("COST:  60");
	expect(document.activeElement).toBe(t.find(".ui-placement"));
});

test("categories", async () => {
	await open(entry({ shelf: "decorations", group: "trees", kind: kind({ name: "Tree" }) }), entry(), entry({ shelf: "wonders", group: "wonders", kind: kind({ name: "Nest" }) }));
	expect(tabs().map(tab => [tab.textContent, tab.getAttribute("aria-selected"), tab.tabIndex]))
		.toEqual([["Buildings", "true", 0], ["Decorations", "false", -1], ["Expand", "false", -1], ["Storage", "false", -1], ["Wonders", "false", -1]]);
	expect(document.activeElement).toBe(tabs()[0]);
	tabs()[1]!.click();
	expect(cards().map(card => card.querySelector(".ui-name")!.textContent)).toEqual(["Tree"]);
	tabs()[1]!.focus();
	press(tabs()[1]!, "ArrowRight");
	expect(document.activeElement).toBe(tabs()[2]);	// opens another window, only with a click
	expect(t.find("[role=tabpanel]")!.textContent).toContain("Tree");
	press(tabs()[2]!, "ArrowRight");
	expect(t.find("[role=tabpanel]")!.textContent).toBe("Your storage is empty.");
	press(tabs()[3]!, "ArrowRight");
	expect(document.activeElement).toBe(tabs()[4]);
	expect(t.find("[role=tabpanel]")!.textContent).toContain("Nest");
	press(tabs()[4]!, "ArrowRight");
	expect(document.activeElement).toBe(tabs()[0]);
	press(tabs()[0]!, "End");

	t.find(".ui-shop .ui-close")!.click();
	t.find(".ui-build")!.click();
	await settle();
	expect(t.find("[aria-selected=true]")!.textContent).toBe("Wonders");	// the same as before
});

test("loading, error, retry and empty", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const answers: { resolve: (entries: CatalogEntry[]) => void; reject: (error: Error) => void }[] = [];
	start(() => new Promise((resolve, reject) => { answers.push({ resolve, reject }); }));
	t.find(".ui-build")!.click();
	expect(t.text(".ui-shelves")).toBe("Loading...");
	await settle();
	answers[0]!.reject(new Error("offline"));
	await settle();
	expect(t.text(".ui-shelves")).toBe("The store could not be loaded. Please try again.Try again");
	const retry = t.button(".ui-shelves", "Try again")!;
	retry.focus();
	retry.click();
	expect(t.text(".ui-shelves")).toBe("Loading...");
	expect(document.activeElement).toBe(t.dialog());
	await settle();
	answers[1]!.resolve([]);
	await settle();
	expect(t.text(".ui-shelves")).toBe("There is nothing to build at the moment.");
	vi.restoreAllMocks();
});

test("an answer after the shop was closed is ignored", async () => {
	let answer!: (entries: CatalogEntry[]) => void;
	start(() => new Promise(resolve => { answer = resolve; }));
	t.find(".ui-build")!.click();
	await settle();
	press(t.dialog()!, "Escape");
	answer([entry()]);
	await settle();
	expect(t.dialog()).toBeNull();
	expect(cards()).toEqual([]);
});

test("Escape, the cross and a click next to it close only the shop", async () => {
	await open(entry());
	const closed = () => { expect(t.dialog()).toBeNull(); expect(document.activeElement).toBe(t.find(".ui-build")); t.find(".ui-build")!.click(); };
	expect(press(document.activeElement!, "Escape")).toBe(false);
	closed();
	expect(press(window, "Escape")).toBe(false);
	closed();
	t.find(".ui-shop .ui-close")!.click();
	closed();
	t.dialog()!.click();
	expect(t.dialog()).not.toBeNull();
	t.find(".ui-layer")!.click();
	closed();
	expect(t.dispatch).not.toHaveBeenCalled();
	await settle();
});

test("nothing reaches the game below", async () => {
	await open(entry());
	const below = vi.fn();
	for (const type of ["pointerdown", "mousedown", "wheel", "contextmenu", "click"]) {
		t.parent.addEventListener(type, below);
		t.find(".ui-cards")!.dispatchEvent(new Event(type, { bubbles: true }));
		t.find(".ui-layer")!.dispatchEvent(new Event(type, { bubbles: true }));
	}
	expect(below).not.toHaveBeenCalled();
});

test("hundreds of entries: only the open category is built", async () => {
	await open(...Array.from({ length: 600 }, (_, i) => entry(i % 2 ? {} : { shelf: "wonders", group: "wonders" })));
	expect(cards()).toHaveLength(300);
});

test("the kinds of buildings share a tab and can be shown alone", async () => {
	const named = (name: string, group: CatalogEntry["group"], shelf: CatalogEntry["shelf"] = "buildings") => entry({ shelf, group, kind: kind({ name }) });
	await open(named("House", "houses"), named("Mill", "resources"), named("Church", "village"), named("Tower", "turrets", "defense"));
	const names = () => cards().map(card => card.querySelector(".ui-name")!.textContent);
	const pills = () => t.buttons(".ui-pills").map(pill => `${pill.textContent} ${pill.getAttribute("aria-pressed")}`);
	expect(names()).toEqual(["House", "Mill", "Church"]);
	expect(pills()).toEqual(["All true", "Houses false", "Resources false", "Miscellaneous false"]);
	const pill = t.button(".ui-pills", "Resources")!;
	pill.focus();
	pill.click();
	expect(names()).toEqual(["Mill"]);
	expect(document.activeElement!.textContent).toBe("Resources");
	tabs()[1]!.click();
	expect([names(), pills()]).toEqual([["Tower"], ["All true", "Turrets false"]]);
	tabs()[0]!.click();
	expect(names()).toHaveLength(3);
});

test("news: limited things only there, new ones and those for cash also on their shelf", async () => {
	const named = (name: string, part: Partial<CatalogEntry>) => entry({ kind: kind({ name }), ...part });
	await open(named("House", {}), named("Hut", { isNew: true }), named("Villa", { price: { resource: "cash", amount: 5 } }), named("Pagoda", { shelf: "news", group: "limited", isNew: true }));
	const names = () => cards().map(card => card.querySelector(".ui-name")!.textContent);
	expect(names()).toEqual(["House", "Hut", "Villa"]);
	expect(cards()[1]!.querySelector(".ui-new")!.textContent).toBe("NEW");
	tabs()[0]!.click();
	expect(names()).toEqual(["Hut", "Villa", "Pagoda"]);
	expect(t.buttons(".ui-pills").map(pill => pill.textContent)).toEqual(["All", "Limited Edition", "New", "Specials"]);
	t.button(".ui-pills", "Limited")!.click();
	expect(names()).toEqual(["Pagoda"]);
	expect(cards()[0]!.querySelector(".ui-limited")!.textContent).toBe("LIMITED 2 DAYS LEFT");
});

test("Expand opens the window for land", async () => {
	await open(entry());
	t.button("[role=tablist]", "Expand")!.click();
	expect(t.find(".ui-shop")).toBeNull();
	expect(t.find(".ui-land")).not.toBeNull();
});

test("details of a card, also with the keyboard and when it can not be bought", async () => {
	const info = { text: "Defensive structure", facts: [{ fact: "life", value: 1200 }, { fact: "time", value: 21600 }, { fact: "discount", value: 10 }], trains: null, note: "Burns" } as const;
	await open(entry({ level: 50, left: 2 }), entry({ kind: kind({ name: "Tower" }), info }), entry({ kind: kind({ name: "Barracks" }), info: { text: "", facts: [], trains: { kind: 2, facts: [{ fact: "life", value: 90 }] }, note: "" } }));
	expect(t.text("[role=tooltip]")).toBeNull();
	cards()[0]!.focus();
	expect(document.activeElement).toBe(cards()[0]);
	expect(t.text("[role=tooltip]")).toBe("Available: 2");
	cards()[1]!.querySelector(".ui-name")!.dispatchEvent(new Event("pointerover", { bubbles: true }));
	expect(t.text("[role=tooltip]")).toBe("Defensive structure 1,200Timer 6 h 10%Burns");
	expect(t.find<HTMLImageElement>("[role=tooltip] img")!.alt).toBe("Life");
	cards()[2]!.dispatchEvent(new Event("pointerover", { bubbles: true }));
	expect(t.text("[role=tooltip]")).toBe("Allows you to train:Knight 90");
	expect(t.find("[role=tooltip] .ui-thumb img")!.getAttribute("src")).toBe("figures/knight.webp");
	t.find(".ui-cards")!.dispatchEvent(new Event("pointerleave"));
	expect(t.text("[role=tooltip]")).toBeNull();
});

test("the arrows turn the pages", async () => {
	await open(entry());
	const list = t.find(".ui-cards")!, [previous, next] = [...t.parent.querySelectorAll<HTMLButtonElement>("[role=dialog] .ui-arrow")];
	Object.defineProperties(list, { clientWidth: { value: 500 }, scrollWidth: { value: 1200 } });
	const scroll = () => { list.dispatchEvent(new Event("scroll")); return [list.scrollLeft, previous!.disabled, next!.disabled]; };
	expect(scroll()).toEqual([0, true, false]);
	next!.click();
	expect(scroll()).toEqual([426, false, false]);	// three whole cards
	list.scrollLeft = 700;
	expect(scroll()).toEqual([700, false, true]);
	previous!.click();
	expect(scroll()).toEqual([274, false, false]);
});

test("the storage: placing, selling and what changes meanwhile", async () => {
	start(async () => [entry()]);
	const tower = kind({ id: 9, name: "Tower", image: "tower" });
	world.kinds.set(9, tower);
	world.change({ storage: [{ kind: 9, count: 2, sell: { resource: "stone", amount: 7 } }, { kind: 2, count: 1, sell: null }, { kind: 77, count: 1, sell: null }] });
	t.find(".ui-build")!.focus();
	t.find(".ui-build")!.click();
	await settle();
	t.button("[role=tablist]", "Storage")!.click();
	expect(cards().map(one => one.getAttribute("aria-label"))).toEqual(["Place: Tower", "Sell: Tower", "Place: Knight"]);	// 77 is unknown
	const tile = t.find(".ui-stock")!;
	world.change({ level: 13 });
	expect(t.find(".ui-stock")).toBe(tile);	// not built again

	cards()[1]!.click();
	expect(t.dialog()!.textContent).toContain("Do you really want to sell this for 7 stone?");
	t.button("[role=alertdialog]", "YES")!.click();
	expect(t.actions()).toEqual([{ type: "sellStored", kind: 9 }]);
	await settle();
	expect(t.find("[aria-selected=true]")!.textContent).toBe("Storage");	// back in the shop
	world.change({ storage: [{ kind: 9, count: 1, sell: { resource: "stone", amount: 7 } }] });
	expect(t.text(".ui-stock .ui-count")).toBe("×1");

	cards()[0]!.click();
	expect(t.dialog()).toBeNull();
	expect(t.actions().at(-1)).toEqual({ type: "startBuilding", kind: tower, stored: true });
	world.place({ kind: tower, stored: true });
	expect([t.text(".ui-what"), t.text(".ui-placement .ui-price")]).toEqual(["From storage", null]);
});
