// @vitest-environment jsdom
// The quest on the map, the alarm and the life in the panel.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { questPhoto } from "../../src/ui/quest.ts";
import { fakeWorld, knight, setup, STATUS } from "./fakeWorld.ts";
import type { Quest, Status } from "../../src/game/types.ts";

const NOW = 1_700_000_000;
const quest: Quest = { id: 13, title: "The undead", text: "Kill them", step: 1, steps: 4, place: { x: 30, y: 40 }, next: null, bosses: [], waves: [], says: null, damaged: [] };
const over: Quest = { ...quest, title: "Well done", text: "They are gone", step: 4, place: null, next: NOW + 3700 };

beforeEach(() => { vi.useFakeTimers({ now: NOW * 1000 }); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

function open(status: Partial<Status>, stored = new Map<string, string>()) {
	const look = vi.fn<(x: number, y: number) => void>(), world = fakeWorld(status);
	const page = setup({ look, storage: { getItem: key => stored.get(key) ?? null, setItem: (key, value) => { stored.set(key, value); } } });
	page.ui.attach(world);
	page.ui.showMessage({ type: "loaded", seconds: 1, missing: [] });
	return { ...page, look, world, stored };
}

test("a new quest opens once, and shows where to go", () => {
	const { dialog, text, button, look, stored, ui } = open({ quest });
	expect(dialog()!.textContent).toContain("The undead");
	expect(dialog()!.textContent).toContain("1/4");
	expect(dialog()!.querySelector("img")!.getAttribute("src")).toBe("pictures/quest_undead.jpg");
	button("[role=dialog]", "Show me")!.click();
	expect(look).toHaveBeenCalledWith(30, 40);
	expect(dialog()).toBeNull();
	expect(text(".ui-quest-button")).toBe("1/4");
	ui.destroy();
	const again = open({ quest }, stored);
	expect(again.dialog()).toBeNull();
	again.find(".ui-quest-button")!.click();
	expect(again.dialog()!.textContent).toContain("Kill them");
});

test("nothing is there without a quest, and nothing opens in a village of somebody else", () => {
	expect(open({}).text(".ui-quest-button")).toBeNull();
	document.body.replaceChildren();
	const { dialog, text } = open({ quest, readOnly: true });
	expect(dialog()).toBeNull();
	expect(text(".ui-quest-button")).toBe("1/4");
});

test("the time until the next quest is counted down", () => {
	const { dialog, text, find, button, onReload } = open({ quest: over });
	expect(dialog()).toBeNull();	// it is not new
	expect(text(".ui-quest-button")).toBe("1:01:40");
	vi.advanceTimersByTime(1000);
	expect(text(".ui-quest-button")).toBe("1:01:39");
	find(".ui-quest-button")!.click();
	expect(dialog()!.textContent).toContain("COMPLETED!");
	expect(dialog()!.textContent).toContain("Next quest in 1:01:39");
	expect(button("[role=dialog]", "Show me")).toBeUndefined();
	expect(button("[role=dialog]", "Open")).toBeUndefined();
	vi.advanceTimersByTime(3700 * 1000);
	expect(text(".ui-quest-button")).toBe("New Mission!");
	expect(dialog()!.textContent).toContain("A new quest is ready");
	const buttons = [...dialog()!.querySelectorAll<HTMLButtonElement>(".ui-buttons button")].filter(one => !one.hidden);
	buttons[0]!.click();
	expect(onReload).toHaveBeenCalledOnce();
});

test("the treasure: what was won, and the quest is over", () => {
	const { world, dialog, find } = open({ quest }, new Map([["socialemperors.quest.7", "13"]]));
	world.change({ quest: over });
	world.emit({ type: "got", by: "collect", rewards: [{ resource: "gold", amount: 5000 }, { kind: 2, count: 1 }] });
	expect(dialog()!.textContent).toContain("You found the treasure!");
	expect(dialog()!.textContent).toContain("5,000");
	expect(dialog()!.textContent).toContain("Knight");
	expect(dialog()!.textContent).not.toContain("storage");	// the units are on the map
	expect(find(".ui-quest-label")!.textContent).toBe("1:01:40");
	world.emit({ type: "got", by: "collect", rewards: [{ kind: 1, count: 1 }] });
	expect(dialog()!.textContent).toContain("storage");	// a building
});

test("an alarm shows the place, and goes away", () => {
	const { world, text, button, look, find } = open({});
	world.emit({ type: "alarm", x: 12, y: 13 });
	expect(text(".ui-alarm")).toContain("The Trolls are attacking you!");
	button(".ui-alarm", "HELP!")!.click();
	expect(look).toHaveBeenCalledWith(12, 13);
	expect(find(".ui-alarm")).toBeNull();
	world.emit({ type: "alarm", x: 1, y: 1 });
	vi.advanceTimersByTime(3000);
	world.emit({ type: "alarm", x: 1, y: 1 });
	vi.advanceTimersByTime(4000);
	expect(find(".ui-alarm")).not.toBeNull();
	vi.advanceTimersByTime(1000);
	expect(find(".ui-alarm")).toBeNull();
});

test("the life of what is selected", () => {
	const { world, find } = open({}), unit = world.put(5, knight) as { life: number } & ReturnType<typeof world.put>;
	world.select(5);
	const life = () => find(".ui-life-value")!.textContent;
	expect(life()).toBe("90/90");
	(unit as { life: number }).life = 44.5;
	world.emit({ type: "life", thing: unit, amount: -45.5, critical: false });
	expect(life()).toBe("90/90");	// not for every hit
	vi.advanceTimersByTime(100);
	expect(life()).toBe("45/90");
	expect(parseFloat(find(".ui-lost")!.style.width)).toBeCloseTo(50.6, 0);
});

test("photos", () => {
	expect([0, 13, 29, 30].map(id => questPhoto({ id }))).toEqual(["quest_princess.jpg", "quest_undead.jpg", "quest_magos.jpg", null]);
	expect([1, 5, 14].map(id => questPhoto({ id }, true))).toEqual(["jaulaanimal_SCREEN.jpg", "prisontroll.png", "quest_chinos_fuegos.jpg"]);
	expect(STATUS.quest).toBeNull();
});
