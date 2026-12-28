// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { EVIL, fakeWorld, knight, setup, villager } from "./fakeWorld.ts";
import type { Island, Islands, Refusal, Status } from "../../src/game/types.ts";

const one = (part: Partial<Islands["islands"][number]>): Islands["islands"][number] =>
	({ id: "6", name: "Trolls", x: 200, y: 300, stars: 0, locked: false, level: 0, playable: true, text: "Kill the trolls", gold: [100, 200, 300], team: null, ...part });
const DATA: Islands = {
	islands: [one({ stars: 1 }), one({ id: "7", name: EVIL, x: 900 }), one({ id: "8", name: "Far", x: 950, locked: true }), one({ id: "9", name: "High", x: 960, locked: true, level: 40 }), one({ id: "12", name: "Other", x: 1500, playable: false })],
	forge: [one({ id: "55", name: "Rock", gold: [0, 0, 0] }), one({ id: "54", name: "Fortress", locked: true })],
	army: [{ kind: knight.id, count: 25, limit: 0, god: false }, { kind: villager.id, count: 1, limit: 0, god: false }], kinds: {},
};
const island: Island = { id: "6", name: "Trolls", text: "", difficulty: 2, terrain: "desert", ground: [], start: { x: 9, y: 9 }, goal: "enemies", enemies: 3, gold: 50, xp: 70, bosses: [], waves: [], survival: null, raid: null, result: null };
afterEach(() => { document.body.replaceChildren(); });

async function open(status: Partial<Status> = {}, loadIslands = async () => DATA) {
	const onDepart = vi.fn<(order: any) => Promise<Refusal | null>>(async () => null), onReturn = vi.fn<() => void>(), look = vi.fn<(x: number, y: number) => void>();
	const page = setup({ loadIslands, onDepart, onReturn, look }), world = fakeWorld(status);
	page.ui.attach(world);
	page.ui.showMessage({ type: "loaded", seconds: 1, missing: [] });
	const isle = (name: string) => [...document.querySelectorAll<HTMLButtonElement>(".ui-isle")].find(node => node.textContent!.includes(name))!;
	return { ...page, world, onDepart, onReturn, look, isle, async map() {
		page.parent.querySelector<HTMLButtonElement>(".ui-tools [data-tool=quests], [data-value=quests]")?.click();
		if (!page.dialog()) [...page.parent.querySelectorAll("button")].find(node => node.textContent === "Quests")!.click();
		await vi.waitFor(() => { if (!document.querySelector(".ui-isle, .ui-empty-line button")) throw new Error("not there yet"); });
	} };
}

test("the map shows stars and what is locked, and begins where the player can go on", async () => {
	const { map, isle, dialog, actions, find } = await open();
	await map();
	expect(actions()).toContainEqual({ type: "did", watch: "islands" });
	expect(find(".ui-isle-total")!.textContent).toBe("1/15");
	expect(find<HTMLElement>(".ui-isle-pages")!.style.transform).toBe("translateX(-723px)");
	expect(isle(EVIL).querySelector("img[src=x]")).toBeNull();
	isle("Far").click();
	isle("High").click();
	isle("Other").click();
	expect(dialog()!.querySelector(".ui-isle-total")).not.toBeNull();	// still the map
	expect(isle("High").dataset.tip).toContain("40");
});

test("a team is small and needs its gods", async () => {
	const team = { most: 20, gods: 2 };
	const data = { ...DATA, islands: [one({ team })], army: [{ kind: knight.id, count: 25, limit: 0, god: false }, { kind: villager.id, count: 9, limit: 3, god: true }] };
	const { map, isle, dialog, button, find, onDepart } = await open({}, async () => data);
	await map();
	isle("Trolls").click();
	const list = () => [...dialog()!.querySelectorAll("li")].map(row => row.querySelector(".ui-count")!.textContent).sort();
	expect(list()).toEqual(["17/25", "3/3"]);	// the gods first
	expect(find(".ui-isle-army")!.textContent).toContain("20/20");
	const gods = [...dialog()!.querySelectorAll("li")].find(row => row.textContent!.includes("/3"))!, [less, more] = [...gods.querySelectorAll<HTMLButtonElement>(".ui-isle-count button")];
	expect(more!.disabled).toBe(true);
	less!.click();
	less!.click();
	expect(find(".ui-isle-army")!.textContent).toContain("Gods or colossi: 1/2");
	button("[role=dialog]", "Start Battle")!.click();
	expect(onDepart).not.toHaveBeenCalled();
	more!.click();
	button("[role=dialog]", "Start Battle")!.click();
	expect(onDepart.mock.calls[0]![0].army).toEqual([{ kind: knight.id, count: 17 }, { kind: villager.id, count: 2 }]);
});

test("town halls are counted on the islands of the civilizations", async () => {
	const { find } = await open({ island: { ...island, goal: "halls", enemies: 1 } });
	expect(find(".ui-battle")!.textContent).toContain("1 town hall left");
});

test("difficulty and army are chosen before the battle", async () => {
	const { map, isle, dialog, onDepart, button, find } = await open();
	await map();
	isle("Trolls").click();
	const stars = [...dialog()!.querySelectorAll<HTMLButtonElement>(".ui-isle-star")];
	expect(stars.map(star => star.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
	expect(dialog()!.textContent).toContain("200");
	stars[2]!.click();	// needs 2 stars
	expect(stars[2]!.getAttribute("aria-pressed")).toBe("false");
	stars[0]!.click();
	expect(find(".ui-isle-few")!.textContent).toBe("");
	const [first, second] = [...dialog()!.querySelectorAll("li")];
	for (let i = 0; i < 6; i++) first!.querySelectorAll<HTMLButtonElement>(".ui-isle-count button")[0]!.click();
	second!.querySelector<HTMLButtonElement>(".ui-unit")!.click();
	expect(find(".ui-isle-few")!.textContent).not.toBe("");
	button("[role=dialog]", "Start Battle")!.click();
	expect(onDepart.mock.calls).toEqual([[{ type: "startIsland", island: "6", difficulty: 1, army: [{ kind: knight.id, count: 19 }] }]]);
});

test("nobody goes without an army, and a refusal is shown", async () => {
	const { map, isle, onDepart, button, parent } = await open();
	await map();
	isle("Trolls").click();
	button("[role=dialog]", "None")!.click();
	button("[role=dialog]", "Start Battle")!.click();
	expect(onDepart).not.toHaveBeenCalled();
	button("[role=dialog]", "All")!.click();
	onDepart.mockResolvedValue("offline");
	button("[role=dialog]", "Start Battle")!.click();
	await vi.waitFor(() => { if (!/server/i.test(parent.textContent!)) throw new Error("no message"); });
});

test("the map can be loaded again after an error", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	let count = 0;
	const { map, find, isle } = await open({}, async () => { if (!count++) throw new Error("no"); return DATA; });
	await map();
	find(".ui-empty-line button")!.click();
	await vi.waitFor(() => { if (!isle("Trolls")) throw new Error("not there yet"); });
});

test("on the island: enemies, retreat and no buttons of the village", async () => {
	const { find, visible, world, actions, text, look } = await open({ island });
	expect(text(".ui-battle")).toContain("3 enemies alive");
	expect(visible(find(".ui-box-button"))).toBe(true);
	for (const part of [".ui-build", ".ui-world-button", ".ui-gift-button"]) expect(visible(find(part))).toBe(false);
	for (const part of [".ui-resources", ".ui-goals", ".ui-experience"]) expect(visible(find(part))).toBe(false);
	expect(find(".ui-battle-place")!.textContent).toBe("Trolls");
	expect([find(".ui-battle-gold")!.textContent, find(".ui-battle-xp")!.textContent]).toEqual(["50", "70"]);
	world.put(1, knight);
	world.put(2, { ...knight, life: 5000 });
	world.put(3, knight, null, false);
	find(".ui-select-all")!.click();
	find(".ui-select-specials")!.click();
	expect(actions().filter(({ type }) => type === "select")).toEqual([{ type: "select", ids: [1, 2] }, { type: "select", ids: [2] }]);
	find(".ui-retreat")!.click();
	if (!actions().some(({ type }) => type === "leaveIsland")) [...document.querySelectorAll<HTMLButtonElement>(".ui-dialog .ui-buttons button")][0]!.click();
	expect(actions()).toContainEqual({ type: "leaveIsland" });
	world.put(9, { ...knight, id: 77, unit: false }, 5, false);
	world.change({ island: { ...island, enemies: 0 } });
	expect(text(".ui-battle")).toContain("Open the chest!");
	expect(look).toHaveBeenCalledWith(5, 5);
});

test("the result, and the way home", async () => {
	const { world, dialog, onReturn, find, visible, button } = await open({ island });
	world.change({ island: { ...island, result: { won: true, honor: 10, lost: [{ kind: knight.id, count: 4 }], recovered: 7, prizes: [] } } });
	expect(visible(find(".ui-retreat"))).toBe(false);
	for (const part of ["You win!", "×4", "Units recovered: 7", "+10 honor", "50", "70"]) expect(dialog()!.textContent).toContain(part);
	world.change({ gold: 1 } as object);
	expect(onReturn).not.toHaveBeenCalled();
	button("[role=dialog]", "Back to the village")!.click();
	expect(onReturn).toHaveBeenCalledTimes(1);
});

test("the islands of the forge have their own map, from the window of the forge", async () => {
	const forge: NonNullable<Status["forge"]> = {
		progress: 95, total: 110, all: { resource: "cash", amount: 9 }, prizes: [{ kind: knight.id, needed: 90, taken: false }, { kind: villager.id, needed: 110, taken: false }],
		items: [{ id: 1, name: "Copper", text: "From islands", count: 1, needed: 15, price: { resource: "cash", amount: 8 }, ready: null, skip: null },
			{ id: 6, name: "Hammer", text: "Forge it", count: 1, needed: 20, price: null, ready: 1e10, skip: { resource: "cash", amount: 3 } }],
	};
	const { map, isle, dialog, actions, find } = await open({ forge });
	await map();
	const press = (text: string) => [...dialog()!.querySelectorAll("button")].find(node => node.textContent === text)!.click();
	press("Hell's Forge Island");
	const visible = () => [...dialog()!.querySelectorAll<HTMLButtonElement>(".ui-forge-body button")].filter(node => !node.hidden).map(node => node.textContent!.trim());
	expect(visible()).toEqual(["Get", "Go Quests", expect.stringContaining("Buy 8"), expect.stringMatching(/^speed.*3/i), expect.stringContaining("Buy Now 9")]);
	expect(find(".ui-forge-progress")!.textContent).toContain("95/110");
	press("Get");
	expect(actions()).toContainEqual({ type: "forge", do: "prize", id: knight.id });
	press("Go Quests");
	await vi.waitFor(() => { if (!isle("Rock")) throw new Error("not there yet"); });
	expect(isle("Fortress").getAttribute("aria-disabled")).toBe("true");
	expect(isle("Trolls")).toBeUndefined();
	isle("Rock").click();
	expect(dialog()!.querySelector(".ui-material")).not.toBeNull();
});

test("after some islands the soldiers rest", async () => {
	const waits = { islands: { left: 0, most: 3, next: 1e12 }, forge: null };
	const { map, isle, button, find, onDepart, world } = await open({ waits });
	await map();
	expect(find(".ui-isle-wait")!.textContent).toContain("Next quest in");
	isle("Trolls").click();
	button("[role=dialog]", "Start Battle")!.click();
	expect(onDepart).not.toHaveBeenCalled();
	world.status = { ...world.status, waits: null };
	world.emit({ type: "status" } as any);
	button("[role=dialog]", "Start Battle")!.click();
	expect(onDepart).toHaveBeenCalled();
});

test("the waiting times can be turned off in the panel, but not on an island", async () => {
	const { find, actions, world } = await open({ waits: { islands: { left: 3, most: 3, next: null }, forge: null } });
	const box = find<HTMLInputElement>("input[name=waits]")!;
	expect([box.checked, box.disabled]).toEqual([true, false]);
	box.click();
	expect(actions()).toContainEqual({ type: "setWaits", on: false });
	world.status = { ...world.status, island };
	world.emit({ type: "status" } as any);
	expect(box.disabled).toBe(true);
});
