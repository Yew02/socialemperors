// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { zhTW } from "../../src/ui/texts.ts";
import { EVIL, fakeWorld, kind, knight, press, setup, STATUS } from "./fakeWorld.ts";
import type { FakeWorld } from "./fakeWorld.ts";
import type { Refusal, Status } from "../../src/game/types.ts";

let t: ReturnType<typeof setup>, world: FakeWorld;

function attach(status: Partial<Status> = {}) {
	world = fakeWorld(status);
	t.ui.attach(world);
}
const now = () => Date.now() / 1000;
const amount = (resource: string) => t.find(`[data-resource=${resource}]`)!;

beforeEach(() => {
	vi.useFakeTimers({ now: 1_800_000_000_000 });
	t = setup();
});
afterEach(() => {
	t.ui.destroy();
	t.parent.remove();
	vi.useRealTimers();
});

test("durations", () => {
	expect([-5, 0, 0.2, 59, 60, 61, 3600, 3725, 86400, 90061].map(zhTW.duration)).toEqual(
		["0 秒", "0 秒", "1 秒", "59 秒", "1 分", "1 分 1 秒", "1 小時", "1 小時 2 分", "1 天", "1 天 1 小時"]);
});

test("nothing of the village is shown before there is one", () => {
	expect(t.visible(t.find(".ui-bar"))).toBe(false);
	expect(t.visible(t.find(".ui-build"))).toBe(false);
	expect(t.visible(t.find(".ui-badge"))).toBe(false);
	expect(t.visible(t.find(".ui-selection"))).toBe(false);
	expect(t.visible(t.find(".ui-placement"))).toBe(false);
});

test("resource bar", () => {
	attach();
	expect(t.text(".ui-who")).toBe("Arthur等級 12");
	expect(t.text(".ui-xp")).toBe("經驗值 1,500 / 6,000");
	expect(t.find("[role=progressbar]")!.getAttribute("aria-valuenow")).toBe("25");
	expect(["gold", "wood", "stone", "food", "cash"].map(name => amount(name).textContent)).toEqual(["1,234,567", "200", "30", "4,000", "5"]);
	world.change({ nextLevel: null });
	expect(t.text(".ui-xp")).toBe("已達最高等級");
	expect(t.find("[role=progressbar]")!.getAttribute("aria-valuenow")).toBe("100");
	world.change({ player: null });
	expect(t.text(".ui-who .ui-name")).toBe("村莊");
	world.change({ player: { id: "1", name: EVIL } });
	expect(t.text(".ui-who .ui-name")).toBe(EVIL);
	expect(t.parent.querySelector("img")).toBeNull();
});

test("only numbers that change are highlighted, for a short time", () => {
	attach();
	const highlighted = () => [...t.parent.querySelectorAll<HTMLElement>(".ui-more, .ui-less")].map(e => `${e.dataset.resource} ${e.className}`);
	expect(highlighted()).toEqual([]);
	world.change({ resources: { ...STATUS.resources, gold: 1, food: 4250 } });
	expect(highlighted()).toEqual(["gold ui-number ui-less", "food ui-number ui-more"]);
	vi.advanceTimersByTime(1500);
	expect(highlighted()).toEqual([]);
	world.change({});
	expect(highlighted()).toEqual([]);
});

test("a building that counts down until it can be collected", () => {
	attach();
	world.put(1, kind(), now() + 62);
	world.select(1);
	expect(t.text(".ui-selection h2")).toBe("Mill I");
	expect(t.text(".ui-selection")).toContain("生命 1,200");
	expect(t.text(".ui-selection")).toContain("每 6 小時產出 250 食物");
	expect(t.text(".ui-selection")).not.toContain("攻擊");
	expect(t.find<HTMLImageElement>(".ui-selection img")!.getAttribute("src")).toBe("thumbs/mill.jpg");
	expect(t.buttons(".ui-selection").map(b => b.textContent)).toEqual(["收集", "搬移", "出售"]);
	const collect = t.button(".ui-selection", "收集")!;
	expect([t.text(".ui-ready"), collect.disabled]).toEqual(["1 分 2 秒後可以收集", true]);
	vi.advanceTimersByTime(1000);
	expect(t.text(".ui-ready")).toBe("1 分 1 秒後可以收集");
	vi.advanceTimersByTime(60_000);
	expect([t.text(".ui-ready"), collect.disabled]).toEqual(["1 秒後可以收集", true]);
	vi.advanceTimersByTime(1000);
	expect([t.text(".ui-ready"), collect.disabled]).toEqual(["可以收集", false]);
	expect(t.button(".ui-selection", "收集")).toBe(collect);	// not built again
	expect(vi.getTimerCount()).toBe(0);
	collect.click();
	expect(t.actions()).toEqual([{ type: "collect", id: 1 }]);

	// the object can be replaced by the game
	world.put(1, kind(), now() + 21600);
	world.emit({ type: "status" });
	expect([t.text(".ui-ready"), collect.disabled]).toEqual(["6 小時後可以收集", true]);
	world.select();
	expect(t.text(".ui-selection")).toBeNull();
	expect(vi.getTimerCount()).toBe(0);
});

test("a building that produces nothing and can not be sold", () => {
	attach();
	world.put(1, kind({ collect: null, sell: null }));
	world.select(1);
	expect(t.buttons(".ui-selection").map(b => b.textContent)).toEqual(["搬移"]);
	expect(t.find(".ui-ready")).toBeNull();
	t.button(".ui-selection", "搬移")!.click();
	expect(t.actions()).toEqual([{ type: "startMoving", id: 1 }]);
});

test("one unit", () => {
	attach();
	world.put(1, knight);
	world.select(1);
	expect(t.text(".ui-selection")).toBe("Knight生命 90攻擊 35點一下地面，就會走過去");
	expect(t.buttons(".ui-selection")).toEqual([]);
});

test("several things are counted by kind", () => {
	attach();
	const mill = kind();
	for (let id = 1; id <= 12; id++) world.put(id, id <= 2 ? mill : knight);
	world.select(...world.things.keys());
	expect(t.text(".ui-selection h2")).toBe("已選取 12 個");
	expect([...t.parent.querySelectorAll<HTMLElement>(".ui-kinds li")].map(li => [li.title, li.textContent, li.querySelector("img")!.alt]))
		.toEqual([["Mill I", "×2", "Mill I"], ["Knight", "×10", "Knight"]]);
	expect(t.text(".ui-walk")).toBe("點一下地面，就會走過去");
	const list = t.find(".ui-kinds");
	world.change({});
	expect(t.find(".ui-kinds")).toBe(list);
	world.things.delete(12);
	world.emit({ type: "removed", thing: world.put(99, knight) });
	expect(t.text(".ui-kinds")).toBe("×2×9");
	world.select(1, 2);
	expect(t.find(".ui-walk")).toBeNull();
});

test("a missing picture becomes a drawing, and is not asked for again", () => {
	attach();
	world.put(1, kind());
	world.put(2, knight);
	world.select(1);
	t.find(".ui-selection img")!.dispatchEvent(new Event("error"));
	expect(t.find(".ui-selection img")).toBeNull();
	expect(t.find(".ui-selection .ui-thumb svg")).not.toBeNull();
	world.select(1, 2);
	expect([...t.parent.querySelectorAll(".ui-kinds img")].map(img => img.getAttribute("src"))).toEqual(["thumbs/knight.jpg"]);
	expect(t.find(".ui-kinds svg")!.getAttribute("aria-label")).toBe("Mill I");
});

test("selling asks first", () => {
	attach();
	world.put(1, kind({ name: EVIL }));
	world.select(1);
	const sell = t.button(".ui-selection", "出售")!;
	sell.focus();
	sell.click();
	expect(t.dispatch).not.toHaveBeenCalled();
	expect(t.dialog()!.textContent).toContain(`要出售 ${EVIL} 嗎？`);
	expect(t.dialog()!.textContent).toContain("你會得到 5 木材。");
	expect(document.activeElement!.textContent).toBe("取消");
	expect(t.find(".ui-main-layer")!.inert).toBe(true);
	t.button("[role=alertdialog]", "取消")!.click();
	expect(t.dialog()).toBeNull();
	expect(document.activeElement).toBe(sell);
	expect(t.find(".ui-main-layer")!.inert).toBe(false);

	sell.click();
	expect(press(document.body, "Escape")).toBe(false);	// the focus can be outside
	expect(t.dialog()).toBeNull();
	sell.click();
	t.button("[role=alertdialog]", "出售")!.click();
	expect(t.dialog()).toBeNull();
	expect(t.actions()).toEqual([{ type: "sell", id: 1 }]);
});

test("selling for nothing says so, and the question goes away with the building", () => {
	attach();
	const thing = world.put(1, kind({ sell: { resource: "cash", amount: 0 } }));
	world.select(1);
	t.button(".ui-selection", "出售")!.click();
	expect(t.text(".ui-gain")).toBe("你不會得到任何東西。");
	world.things.delete(1);
	world.emit({ type: "removed", thing });
	expect(t.dialog()).toBeNull();
	expect(t.text(".ui-selection")).toBeNull();
});

test("placing something new", () => {
	attach();
	world.put(1, kind());
	world.select(1);
	t.find(".ui-build")!.focus();
	world.place({ allowed: false });
	expect(document.activeElement).toBe(t.find(".ui-placement"));
	expect(t.text(".ui-selection")).toBeNull();
	expect(t.text(".ui-build")).toBeNull();
	expect(t.text(".ui-placement h2")).toBe("Mill I");
	expect([t.text(".ui-what"), t.text(".ui-state")]).toEqual(["新建築", "這裡不能放"]);
	const [rotate, confirm, cancel] = t.buttons(".ui-placement");
	expect([rotate, confirm, cancel].map(b => b!.textContent)).toEqual(["旋轉 R", "放這裡", "取消 Esc"]);
	expect(confirm!.disabled).toBe(true);
	world.place({ allowed: true });
	expect([t.text(".ui-state"), confirm!.disabled]).toEqual(["可以放在這裡", false]);
	for (const button of [rotate, confirm, cancel]) button!.click();
	expect(t.actions()).toEqual([{ type: "rotate" }, { type: "confirm" }, { type: "cancel" }]);
	world.place({ waiting: true });
	expect([t.text(".ui-state"), confirm!.disabled]).toEqual(["等待伺服器回應…", true]);
	world.place(null);
	expect(t.text(".ui-placement")).toBeNull();
	expect(t.text(".ui-selection h2")).toBe("Mill I");
	expect(document.activeElement).toBe(t.find(".ui-build"));
});

test("moving a building that has only one side", () => {
	attach();
	world.place({ thing: world.put(1, kind()), kind: kind({ orientations: 1 }) });
	expect(t.text(".ui-what")).toBe("搬移中");
	expect(t.text(".ui-price")).toBeNull();
	expect(t.buttons(".ui-placement").map(b => b.textContent)).toEqual(["放這裡", "取消 Esc"]);
	expect(document.activeElement).toBe(document.body);	// the player did not use the interface
});

test("keys on a button of the interface work like on the map, but only once", () => {
	attach();
	world.put(1, kind());
	world.select(1);
	const button = t.button(".ui-selection", "搬移")!;
	expect(press(button, "r")).toBe(false);
	expect(press(button, "Escape")).toBe(false);
	world.place({});
	expect(press(t.find(".ui-placement")!, "R")).toBe(false);
	expect(press(t.find(".ui-placement")!, "Escape")).toBe(false);
	expect(press(t.find("select[name=animation]")!, "r")).toBe(false);
	expect(t.actions()).toEqual([{ type: "select", ids: [] }, { type: "rotate" }, { type: "cancel" }]);
	expect(press(document.body, "r")).toBe(true);
});

const REFUSALS: Record<Exclude<Refusal, "takenOver" | "offline">, RegExp> = {
	notFound: /找不到/, occupied: /已經有別的東西/, outside: /不是你的土地/, notEnough: /資源不夠/, notReady: /還不能收集/,
	level: /等級還不夠/, limit: /數量上限/, notAllowed: /不能這樣做/, readOnly: /唯讀/,
};
test.each(Object.entries(REFUSALS))("refusal %s", (reason, text) => {
	attach();
	world.emit({ type: "refused", reason: reason as Refusal });
	expect(t.find("[aria-live=polite]")!.textContent).toMatch(text);
	expect(t.dialog()).toBeNull();
	vi.advanceTimersByTime(4000);
	world.emit({ type: "refused", reason: "notEnough", resource: "wood" });
	vi.advanceTimersByTime(4000);
	expect(t.text(".ui-notices")).toBe("木材不夠。");
	vi.advanceTimersByTime(1000);
	expect(t.text(".ui-notices")).toBe("");
});

test.each<[Refusal, RegExp]>([["takenOver", /另一個視窗或 Flash/], ["offline", /無法確定最後一個動作/]])("%s stays until the village is opened again", (reason, text) => {
	attach();
	world.emit({ type: "refused", reason });
	world.emit({ type: "refused", reason });
	expect(t.parent.querySelectorAll("[role=alertdialog]")).toHaveLength(1);
	expect(t.dialog()!.textContent).toMatch(text);
	expect(press(document.body, "Escape")).toBe(false);
	expect(press(document.body, "r")).toBe(false);
	t.find(".ui-layer")!.click();
	vi.advanceTimersByTime(600_000);
	expect(t.dialog()).not.toBeNull();
	expect(document.activeElement!.textContent).toBe("重新載入");
	(document.activeElement as HTMLElement).click();
	expect(t.onReload).toHaveBeenCalledTimes(1);
});

test("that somebody else plays explains more than a lost connection", () => {
	attach();
	world.emit({ type: "refused", reason: "offline" });
	world.emit({ type: "refused", reason: "takenOver" });
	world.emit({ type: "refused", reason: "offline" });
	expect(t.dialog()!.textContent).toContain("村莊已在別處開啟");
});

test("what was collected is added up for a moment", () => {
	attach();
	const thing = world.put(1, kind());
	const collect = (resource: "food" | "gold", amount: number) => world.emit({ type: "collected", thing, gained: { resource, amount } });
	collect("food", 250);
	expect(t.text(".ui-collected")!.trim()).toBe("+250 食物");
	vi.advanceTimersByTime(1000);
	collect("food", 1000);
	collect("gold", 20);
	expect(t.text(".ui-collected")!.replace(/、\s*/, "、").trim()).toBe("+1,250 食物、+20 金幣");
	vi.advanceTimersByTime(3000);
	expect(t.find(".ui-collected")).toBeNull();
	collect("food", 5);
	expect(t.text(".ui-collected")!.trim()).toBe("+5 食物");
});

test("read only", () => {
	attach({ readOnly: true });
	expect(t.text(".ui-badge")).toMatch(/^唯讀.*不接受變更/);
	expect(t.text(".ui-build")).toBeNull();
	world.put(1, kind(), now() - 5);
	world.put(2, knight);
	world.select(1);
	expect(t.text(".ui-ready")).toBe("可以收集");
	expect(t.buttons(".ui-selection")).toEqual([]);
	world.select(2);
	expect(t.text(".ui-walk")).toBe("點一下地面，就會走過去");	// only in this window
	expect(t.buttons(".ui-selection")).toEqual([]);
});

test("the focus is not lost when the panel with the button goes away", () => {
	attach();
	world.put(1, kind());
	world.select(1);
	t.button(".ui-selection", "搬移")!.focus();
	world.selection = new Set();
	world.placement = { kind: kind(), thing: world.things.get(1)!, x: 1, y: 1, orientation: 0, allowed: true, waiting: false };
	world.emit({ type: "selection" });	// the game reports this first
	world.emit({ type: "placement" });
	expect(document.activeElement).toBe(t.find(".ui-placement"));
	world.place(null);
	world.select(1);
	t.button(".ui-selection", "搬移")!.focus();
	world.select();
	expect(document.activeElement).toBe(t.find(".ui-build"));
});

test("the old world is forgotten when another one is attached", () => {
	attach();
	const old = world;
	attach({ level: 40 });
	expect(old.listeners.size).toBe(0);
	expect(t.text(".ui-who .ui-level")).toBe("等級 40");
	expect(t.find(".ui-less, .ui-more")).toBeNull();
});

test("destroy leaves no timer, listener or element", () => {
	attach();
	world.put(1, kind(), now() + 500);
	world.select(1);
	world.change({ resources: { ...STATUS.resources, gold: 7 } });
	world.emit({ type: "collected", thing: world.things.get(1)!, gained: { resource: "food", amount: 1 } });
	world.emit({ type: "refused", reason: "occupied" });
	const move = t.button(".ui-selection", "搬移")!;
	move.click();
	expect(vi.getTimerCount()).toBe(4);
	t.ui.destroy();
	expect(vi.getTimerCount()).toBe(0);
	expect(world.listeners.size).toBe(0);
	expect(t.parent.childNodes).toHaveLength(0);
	move.click();
	expect(t.dispatch).toHaveBeenCalledTimes(1);
	t.ui.attach(world);
	expect(world.listeners.size).toBe(0);
});

test("destroy while a dialog is open gives the keys back", () => {
	attach();
	world.emit({ type: "refused", reason: "offline" });
	expect(press(document.body, "Escape")).toBe(false);
	t.ui.destroy();
	expect(press(document.body, "Escape")).toBe(true);
});
