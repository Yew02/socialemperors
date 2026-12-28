// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { EVIL, fakeWorld, knight, setup } from "./fakeWorld.ts";
import type { Island, Refusal, Rivals, Spy, Status } from "../../src/game/types.ts";

const loot = (gold: number) => ({ gold, food: 2, wood: 3, stone: 4 });
const DATA: Rivals = {
	rivals: [{ id: "5", name: EVIL, level: 12, type: "save", shield: null }, { id: "6", name: "Safe", level: 13, type: "save", shield: 5000 }, { id: "7", name: "Playground", level: 30, type: "sandbox", shield: null }],
	cost: 25, level: 1, shield: null, army: [{ kind: knight.id, count: 25 }], attacks: [{ name: EVIL, level: 9, time: 1000, won: true, lost: loot(1234) }], kinds: {},
};
const SPY: Spy = { id: "5", name: EVIL, level: 12, resources: loot(4000), cost: 25, home: 0, shield: false, army: 25 };
const ISLAND: Island = { id: "5", name: "Kim", text: "", difficulty: 1, terrain: "grass", ground: [], start: { x: 9, y: 9 }, goal: "raid", enemies: 3, gold: 0, xp: 70, bosses: [], waves: [], survival: null,
	raid: { level: 12, seconds: 420, total: loot(4000), loot: [] }, result: null };
afterEach(() => { document.body.replaceChildren(); });

function start(status: Partial<Status> = {}, data: Partial<Rivals> = {}) {
	const onDepart = vi.fn<(order: any) => Promise<Refusal | null>>(async () => null), onReturn = vi.fn<() => void>();
	const page = setup({ loadRivals: async () => ({ ...DATA, ...data }), onDepart, onReturn }), world = fakeWorld(status);
	page.ui.attach(world);
	page.ui.showMessage({ type: "loaded", seconds: 1, missing: [] });
	return { ...page, world, onDepart, onReturn };
}
async function open(status: Partial<Status> = {}, data: Partial<Rivals> = {}) {
	const page = start(status, data);
	[...page.parent.querySelectorAll("button")].find(node => node.textContent === "Pvp")!.click();
	await vi.waitFor(() => expect(page.find(".ui-raids-army, .ui-raids-place .ui-empty-line")?.textContent).not.toBe("Loading…"));
	return page;
}

test("the window shows the army, whom to attack, and who came", async () => {
	const { find, dialog, button, onDepart } = await open();
	expect(find(".ui-raids-army .ui-count")!.textContent).toBe("25");
	button("[role=dialog]", "Search enemy")!.click();
	await vi.waitFor(() => expect(onDepart).toHaveBeenCalledExactlyOnceWith({ type: "spy", rival: "" }));
	button("[role=dialog]", "Choose rival")!.click();
	const rows = [...dialog()!.querySelectorAll(".ui-raids-list li")];
	expect(rows.map(row => row.querySelector("small")!.textContent)).toEqual(["Your save", "Has a shield", "Sandbox"]);
	expect(dialog()!.querySelector("[onerror]")).toBeNull();
	rows[1]!.querySelector("button")!.click();
	rows[2]!.querySelector("button")!.click();
	await vi.waitFor(() => expect(onDepart).toHaveBeenLastCalledWith({ type: "spy", rival: "7" }));
	expect(onDepart).toHaveBeenCalledTimes(2);
	button("[role=dialog]", "Attack log")!.click();
	expect(find(".ui-raids-log")!.textContent).toContain("1,234");
});

test("a search is not possible without gold or below the level", async () => {
	const poor = await open({}, { cost: 1e9 });
	poor.button("[role=dialog]", "Search enemy")!.click();
	expect(poor.onDepart).not.toHaveBeenCalled();
	document.body.replaceChildren();
	const low = await open({}, { level: 99 });
	expect(low.button("[role=dialog]", "Search enemy")!.dataset.tip).toContain("99");
});

test("the village of a rival: attack, find another one or go home", async () => {
	const { find, text, world, onDepart, onReturn, button } = start({ readOnly: true, spy: SPY });
	expect(text(".ui-spy .ui-raid-name")).toBe(EVIL);
	expect(text(".ui-spy .ui-raid-loot")).toContain("4,000");
	expect(text(".ui-resources")).toBeNull();
	expect(text(".ui-allies")).toBeNull();
	button(".ui-spy-choices", "Find next")!.click();
	await vi.waitFor(() => expect(onDepart).toHaveBeenCalledExactlyOnceWith({ type: "spy", rival: "" }));
	await new Promise(done => setTimeout(done));
	button(".ui-spy-choices", "Attack")!.click();
	await vi.waitFor(() => expect(onDepart).toHaveBeenLastCalledWith({ type: "raid" }));
	find(".ui-spy-home")!.click();
	expect(onReturn).toHaveBeenCalledOnce();
	world.change({ spy: { ...SPY, army: 0 } });
	expect(button(".ui-spy-choices", "Attack")!.getAttribute("aria-disabled")).toBe("true");
});

test("an attack with a shield asks first", async () => {
	const { button, onDepart } = start({ readOnly: true, spy: { ...SPY, shield: true } });
	button(".ui-spy-choices", "Attack")!.click();
	expect(onDepart).not.toHaveBeenCalled();
	button("[role=alertdialog]", "YES")!.click();
	await vi.waitFor(() => expect(onDepart).toHaveBeenCalledExactlyOnceWith({ type: "raid" }));
});

test("the bar of the battle and the result", () => {
	const { find, text, world, dialog, button, onReturn } = start();
	expect(find(".ui-raid:not(.ui-spy)")!.hidden).toBe(true);
	Object.assign(world, { raid: { level: 12, seconds: 25, stolen: loot(1000), left: loot(3000), percent: 40 } });
	world.change({ island: ISLAND });
	expect([text(".ui-raid-damage"), text(".ui-raid-time"), find(".ui-raid-time")!.classList.contains("ui-hurry")]).toEqual(["Damage 40%", "00:25", true]);
	expect([text(".ui-raid:not(.ui-spy) .ui-raid-red .ui-raid-loot")!.includes("3,000"), text(".ui-raid-blue .ui-raid-loot")!.includes("1,000")]).toEqual([true, true]);
	expect(text(".ui-battle")).toBeNull();
	Object.assign(world, { raid: { ...world.raid!, seconds: 24 } });
	world.emit({ type: "raid" });
	expect(text(".ui-raid-time")).toBe("00:24");
	world.change({ island: { ...ISLAND, result: { won: true, honor: 15, lost: [{ kind: knight.id, count: 2 }], recovered: 3, prizes: [], stolen: { resources: loot(4000), percent: 100, practice: false } } } });
	expect(dialog()!.textContent).toContain("You win!");
	expect(dialog()!.textContent).toContain("4,000");
	expect(dialog()!.textContent).toContain("+15 honor");
	button("[role=dialog]", "Back to the village")!.click();
	expect(onReturn).toHaveBeenCalledOnce();
});
