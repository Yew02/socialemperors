// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { EVIL, fakeWorld, press, setup } from "./fakeWorld.ts";
import type { Neighbor, Refusal, Status } from "../../src/game/types.ts";

const one = (id: string, more: Partial<Neighbor> = {}): Neighbor => ({ id, name: `N${id}`, level: 6, xp: 354, picture: "/img/a.jpg", assist: false, ...more });
const VISIT = { id: "2", name: "AcidCaos", home: 1, left: 3, buildings: [] };
afterEach(() => { document.body.replaceChildren(); });

async function open(neighbors: Neighbor[], status: Partial<Status> = {}, answer: Refusal | null = null) {
	const onVisit = vi.fn(async () => answer), onReturn = vi.fn(), page = setup({ loadNeighbors: async () => ({ neighbors }), onVisit, onReturn }), world = fakeWorld(status);
	page.ui.attach(world);
	page.ui.showMessage({ type: "loaded", seconds: 1, missing: [] });
	await vi.waitFor(() => expect(page.parent.querySelectorAll(".ui-ally:not(.ui-no-ally)").length).toBe(Math.min(6, neighbors.length)));
	const cards = () => [...page.parent.querySelectorAll<HTMLButtonElement>(".ui-ally")];
	return { ...page, world, onVisit, onReturn, cards, names: () => cards().map(card => card.querySelector(".ui-ally-name")?.textContent ?? null) };
}

test("empty places are at the left, a neighbor can be visited", async () => {
	const { cards, names, find, onVisit, text } = await open([one("1", { name: EVIL, assist: true }), one("king", { name: "Arthur", xp: 46022 })]);
	expect(names()).toEqual([null, null, null, null, EVIL, "Arthur"]);
	expect(find(".ui-allies [onerror]")).toBeNull();
	expect(cards()[4]!.textContent).toContain("ASSIST!");
	expect(cards()[5]!.textContent).not.toContain("ASSIST!");
	expect(cards()[5]!.textContent).toContain("46,022");
	cards()[0]!.click();
	expect(text(".ui-notices")).toContain("ally");
	expect(find(".ui-visit")!.hidden).toBe(true);
	cards()[5]!.click();
	expect(press(document.activeElement!, "Escape")).toBe(false);
	expect(find(".ui-visit")!.hidden).toBe(true);
	expect(document.activeElement).toBe(cards()[5]);
	cards()[5]!.click();
	find(".ui-visit button")!.click();
	expect(onVisit).toHaveBeenCalledExactlyOnceWith("king");
});

test("says why a visit is not possible", async () => {
	const { cards, find, text } = await open([one("1")], {}, "notFound");
	cards()[5]!.click();
	find(".ui-visit button")!.click();
	await vi.waitFor(() => expect(text(".ui-notices")).toBeTruthy());
});

test("the arrows turn the pages", async () => {
	const { names, parent } = await open(Array.from({ length: 9 }, (_, i) => one(String(i))));
	const [page, back] = parent.querySelectorAll<HTMLButtonElement>(".ui-ally-turn"), [, , pageOn, on] = parent.querySelectorAll<HTMLButtonElement>(".ui-ally-turn");
	expect(names()[5]).toBe("N8");	// begins with the strongest
	expect(on!.disabled && pageOn!.disabled).toBe(true);
	back!.click();
	expect(names()[0]).toBe("N2");
	page!.click();
	expect(names()[0]).toBe("N0");
	expect(back!.disabled).toBe(true);
	pageOn!.click();
	expect(names()[0]).toBe("N3");
});

test("the bar makes way for what is selected", async () => {
	const { world, find } = await open([one("1")]);
	world.put(1, { ...world.kinds.get(1)!, id: 1 } as never);
	world.select(1);
	expect(find(".ui-allies")!.hidden).toBe(true);
	world.select();
	expect(find(".ui-allies")!.hidden).toBe(false);
});

test("a visit shows the neighbor and the way home", async () => {
	const { world, find, parent, onReturn, text, cards } = await open([one("1")], { readOnly: true, visit: VISIT });
	expect(text(".ui-name")).toBe("AcidCaos");
	expect(text(".ui-badge")).toBeNull();
	expect(parent.querySelectorAll(".ui-assists i:not(.ui-used)").length).toBe(3);
	expect(cards()[5]!.disabled).toBe(true);
	world.change({ visit: { ...VISIT, left: 0 } });
	expect(parent.querySelectorAll(".ui-assists i:not(.ui-used)").length).toBe(0);
	world.emit({ type: "refused", reason: "limit" });
	expect(text(".ui-notices")).toContain("tomorrow");
	find(".ui-go-home")!.click();
	expect(onReturn).toHaveBeenCalledOnce();
});

test("asks for every helper", async () => {
	const helpers = [{ id: "2", name: "Bob", picture: "/img/b.jpg", count: 5 }, { id: "3", name: "", picture: "/img/b.jpg", count: 1 }];
	const { world, dialog, button, actions } = await open([one("1")], { helpers });
	expect(dialog()!.textContent).toContain("Bob");
	button("[role=dialog]", "Accept")!.click();
	expect(actions()).toContainEqual({ type: "answerHelper", id: "2", accept: true });
	world.change({ helpers: helpers.slice(1) });
	expect(dialog()!.textContent).toContain("An ally");
	button("[role=dialog]", "NO")!.click();
	expect(actions()).toContainEqual({ type: "answerHelper", id: "3", accept: false });
	world.change({ helpers: [] });
	expect(dialog()).toBeNull();
});
