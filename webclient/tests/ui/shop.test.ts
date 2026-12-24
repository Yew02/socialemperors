// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { EVIL, entry, fakeWorld, kind, press, setup, STATUS } from "./fakeWorld.ts";
import type { FakeWorld } from "./fakeWorld.ts";
import type { CatalogEntry } from "../../src/game/types.ts";

let t: ReturnType<typeof setup>, world: FakeWorld;
const settle = () => new Promise(resolve => setTimeout(resolve));

function start(loadCatalog: () => Promise<readonly CatalogEntry[]>) {
	t = setup({ loadCatalog });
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
const reasons = () => cards().map(card => [card.disabled, card.querySelector(".ui-reason")!.textContent]);

afterEach(() => { t.ui.destroy(); t.parent.remove(); });

test("cards", async () => {
	await open(
		entry({ kind: kind({ name: EVIL }), price: { resource: "gold", amount: 12500 }, level: 3, left: 2 }),
		entry({ price: { resource: "cash", amount: 0 } }),
	);
	expect(t.dialog()!.getAttribute("aria-modal")).toBe("true");
	expect(cards().map(card => card.textContent)).toEqual([`${EVIL}12,500佔地 2 × 3等級 3還能蓋 2 個`, "Mill I免費佔地 2 × 3等級 1"]);
	expect(cards()[0]!.querySelector(".ui-price svg")!.getAttribute("aria-label")).toBe("金幣");
	const pictures = [...t.parent.querySelectorAll<HTMLImageElement>(".ui-cards img")];
	expect(pictures.map(img => [img.getAttribute("src"), img.loading])).toEqual([["thumbs/mill.jpg", "lazy"], ["thumbs/mill.jpg", "lazy"]]);
});

test("why something can not be bought, also after the resources changed", async () => {
	await open(
		entry(), entry({ level: 13 }), entry({ price: { resource: "wood", amount: 1500 } }), entry({ left: 0, level: 50 }),
		entry({ price: { resource: "wood", amount: 200 }, level: 12, left: 1 }),
	);
	expect(reasons()).toEqual([[false, ""], [true, "需要等級 13"], [true, "還缺 1,300 木材"], [true, "已達數量上限"], [false, ""]]);
	const before = cards();
	world.change({ level: 13, resources: { ...STATUS.resources, wood: 100 } });
	expect(reasons()).toEqual([[false, ""], [false, ""], [true, "還缺 1,400 木材"], [true, "已達數量上限"], [true, "還缺 100 木材"]]);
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
	expect(t.text(".ui-placement .ui-price")).toBe("60");
	expect(document.activeElement).toBe(t.find(".ui-placement"));
});

test("categories", async () => {
	await open(entry({ category: "decorations", kind: kind({ name: "Tree" }) }), entry(), entry({ category: "other", kind: kind({ name: "Nest" }) }));
	expect(tabs().map(tab => [tab.textContent, tab.getAttribute("aria-selected"), tab.tabIndex]))
		.toEqual([["房屋", "true", 0], ["裝飾", "false", -1], ["其他", "false", -1]]);
	expect(document.activeElement).toBe(tabs()[0]);
	tabs()[1]!.click();
	expect(cards().map(card => card.querySelector(".ui-name")!.textContent)).toEqual(["Tree"]);
	tabs()[1]!.focus();
	press(tabs()[1]!, "ArrowRight");
	expect(document.activeElement).toBe(tabs()[2]);
	expect(t.find("[role=tabpanel]")!.textContent).toContain("Nest");
	press(tabs()[2]!, "ArrowRight");
	expect(document.activeElement).toBe(tabs()[0]);
	press(tabs()[0]!, "End");

	t.button(".ui-head", "✕")!.click();
	t.find(".ui-build")!.click();
	await settle();
	expect(t.find("[aria-selected=true]")!.textContent).toBe("其他");	// the same as before
});

test("loading, error, retry and empty", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const answers: { resolve: (entries: CatalogEntry[]) => void; reject: (error: Error) => void }[] = [];
	start(() => new Promise((resolve, reject) => { answers.push({ resolve, reject }); }));
	t.find(".ui-build")!.click();
	expect(t.text(".ui-shelves")).toBe("正在載入商店…");
	await settle();
	answers[0]!.reject(new Error("offline"));
	await settle();
	expect(t.text(".ui-shelves")).toBe("無法載入商店，請再試一次。再試一次");
	const retry = t.button(".ui-shelves", "再試一次")!;
	retry.focus();
	retry.click();
	expect(t.text(".ui-shelves")).toBe("正在載入商店…");
	expect(document.activeElement).toBe(t.dialog());
	await settle();
	answers[1]!.resolve([]);
	await settle();
	expect(t.text(".ui-shelves")).toBe("目前沒有可以建造的東西。");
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
	t.button(".ui-head", "✕")!.click();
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
	await open(...Array.from({ length: 600 }, (_, i) => entry({ category: i % 2 ? "houses" : "other" })));
	expect(cards()).toHaveLength(300);
});
