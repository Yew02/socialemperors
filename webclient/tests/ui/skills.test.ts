// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { fakeWorld, kind, setup } from "./fakeWorld.ts";
import type { Skills } from "../../src/game/types.ts";

const dragon = kind({ id: 9, name: "Dragon", image: "dragon", unit: true, attack: 95, collect: null, sell: { resource: "gold", amount: 5 } });
const skills = (left: number, value: number | null): Skills => ({
	all: ["Slash", "Fire", "Wind", "Call"].map((name, i) => ({ name, image: `s${i}` })), left, cooldown: 24, limit: value === null ? null : { value, full: 2000 },
});

function open(have: Skills | null, summoned = false) {
	const ui = setup(), world = fakeWorld();
	world.put(1, dragon);
	world.alter(1, { skills: have, summoned });
	ui.ui.attach(world);
	world.select(1);
	return { ...ui, world };
}

it("shows the four skills and starts them", () => {
	const { buttons, find, actions } = open(skills(0, 500)), list = buttons(".ui-skill-list");
	expect(list.map(one => one.getAttribute("aria-label"))).toEqual(["Slash", "Fire", "Wind", "Call"]);
	expect(find(".ui-skill img")!.getAttribute("src")).toBe("thumbs/s0.jpg");
	list[2]!.click();
	find(".ui-limit")!.click();	// not full
	expect(actions()).toEqual([{ type: "skill", id: 1, skill: 2 }]);
	expect(find(".ui-limit")!.getAttribute("aria-label")).toBe("LIMIT 25%");
});

it("the time to wait and the LIMIT change while it is open", () => {
	vi.useFakeTimers();
	try {
		const { find, world, actions } = open(skills(12, 1999));
		expect(find(".ui-skill-wait")!.style.height).toBe("50%");
		(world.things as Map<number, object>).set(1, { ...world.things.get(1)!, skills: skills(6, 2000) });	// time goes on without an event
		vi.advanceTimersByTime(300);
		expect(find(".ui-skill-wait")!.style.height).toBe("25%");
		find(".ui-limit")!.click();
		expect(actions()).toEqual([{ type: "skill", id: 1, skill: "limit" }]);
	} finally { vi.useRealTimers(); }
});

it("no bar without a LIMIT, nothing for others, and who was called can not be sold", () => {
	expect(open(skills(0, null)).find(".ui-limit")).toBeNull();
	const { find, parent } = open(null, true);
	expect(find(".ui-skills")).toBeNull();
	expect(parent.querySelector(".ui-selection .ui-tools button")).toBeNull();
});
