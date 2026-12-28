// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { fakeWorld, knight, setup, villager } from "./fakeWorld.ts";
import type { Arenas, Island, StartIsland, Status } from "../../src/game/types.ts";

const later = Date.now() / 1000 + 5000;
const survival: Arenas = { level: 5, text: "Protect it", lives: 3, back: [], price: { resource: "cash", amount: 3 }, arenas: [
	{ id: "35", name: "Egypt", picture: "a.jpg", open: true, best: 61, prizes: [{ minutes: 5, kind: knight.id }] }, { id: "37", name: "Heaven", picture: "b.jpg", open: false, best: 0, prizes: [] }] };
const island: Island = { id: "35", name: "Egypt", text: "", difficulty: 1, terrain: "desert", ground: [], start: { x: 9, y: 9 }, goal: "relic", enemies: 0, gold: 0, xp: 0, bosses: [], waves: [],
	survival: { relic: { kind: 1, x: 5, y: 5 }, doors: [], waves: [] }, result: null };
afterEach(() => { document.body.replaceChildren(); });

function open(status: Partial<Status>) {
	const onDepart = vi.fn<(order: StartIsland) => Promise<null>>(async () => null), onReturn = vi.fn<() => void>();
	const page = setup({ onDepart, onReturn }), world = fakeWorld(status);
	page.ui.attach(world);
	page.ui.showMessage({ type: "loaded", seconds: 1, missing: [] });
	return { ...page, world, onDepart, onReturn };
}
async function arenas(status: Partial<Status> = {}) {
	const page = open({ survival, ...status });
	[...page.parent.querySelectorAll("button")].find(node => node.textContent === "Quests")!.click();
	[...document.querySelectorAll("button")].find(node => node.textContent === "Survival")!.click();
	return { ...page, arena: (name: string) => document.querySelector<HTMLButtonElement>(`.ui-arena[aria-label=${name}]`)! };
}

test("the player chooses an arena", async () => {
	const { arena, onDepart, find } = await arenas();
	expect(arena("Egypt").textContent).toBe("Best time: 00:01:01");
	expect(find(".ui-arena-prizes")!.textContent).toContain("5 min.");
	expect(find(".ui-arena-hearts")!.getAttribute("aria-label")).toBe("3 lives");
	arena("Heaven").click();
	expect(onDepart).not.toHaveBeenCalled();
	arena("Egypt").click();
	expect(onDepart).toHaveBeenCalledWith({ type: "startIsland", island: "35", difficulty: 1, army: [] });
});

test("without lives one has to be bought", async () => {
	const { arena, onDepart, find, actions, world } = await arenas({ survival: { ...survival, back: [later, later + 5, later + 9] } });
	expect(arena("Egypt").getAttribute("aria-disabled")).toBe("true");
	arena("Egypt").click();
	expect(onDepart).not.toHaveBeenCalled();
	expect(find(".ui-arena-next")!.textContent).toMatch(/^Next life in 1:/);
	[...document.querySelectorAll("button")].find(node => node.textContent!.startsWith("Buy life for"))!.click();
	expect(actions()).toContainEqual({ type: "buyLife" });
	world.change({ survival: { ...survival, lives: 4, back: [later, later + 5, later + 9] } });
	expect(find(".ui-arena-hearts")!.getAttribute("aria-label")).toBe("1 lives");
	expect(arena("Egypt").getAttribute("aria-disabled")).not.toBe("true");
});

test("the bar shows the relic, and at the end there is a prize", () => {
	const { world, find, dialog, onReturn, parent } = open({ island });
	const relic = world.put(1, villager);
	Object.assign(world, { survival: { seconds: 65, killed: 7, relic: { ...relic, life: relic.life / 2 }, attacked: true, coming: { boss: true, number: 2 } } });
	world.emit({ type: "survival" });
	const bar = parent.querySelector<HTMLElement>(".ui-arena-bar")!;
	expect(bar.hidden).toBe(false);
	expect(parent.querySelector<HTMLElement>(".ui-battle:not(.ui-arena-bar)")!.hidden).toBe(true);
	expect(find(".ui-arena-time")!.textContent).toBe("00:01:05");
	expect(find<HTMLElement>(".ui-arena-points i")!.style.width).toBe("50%");
	expect([".ui-arena-attacked", ".ui-arena-coming"].map(name => find(name)!.textContent)).toEqual(["ENEMIES ARE ATTACKING YOUR RELIC!!!", "BOSS 2 IS COMING!!!"]);
	world.change({ island: { ...island, result: { won: true, honor: 0, lost: [], recovered: 0, prizes: [{ kind: knight.id, count: 1 }], survived: { seconds: 301, best: true } } } });
	expect(dialog()!.textContent).toContain("Good Job!!");
	expect(find(".ui-arena-total")!.textContent).toBe("00:05:01");
	[...dialog()!.querySelectorAll("button")].find(node => node.textContent!.includes("village"))!.click();
	expect(onReturn).toHaveBeenCalled();
});
