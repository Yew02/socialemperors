// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { fakeWorld, setup } from "./fakeWorld.ts";
import type { Status } from "../../src/game/types.ts";

const resources = { gold: 200000, wood: 0, stone: 0, food: 0, cash: 5 };
const both: Status["towns"] = { current: 0, list: [{ race: "humans", level: 21, name: "" }, { race: "trolls", level: 22, name: "" }], offer: null };
const one: Status["towns"] = { current: 0, list: [{ race: "humans", level: 21, name: "" }], offer: { level: 20, prices: [{ resource: "gold", amount: 100000 }, { resource: "cash", amount: 22 }] } };
afterEach(() => { document.body.replaceChildren(); });

function open(status: Partial<Status>) {
	const onTravel = vi.fn<(town: number) => void>(), page = setup({ onTravel }), world = fakeWorld({ resources, ...status });
	page.ui.attach(world);
	page.ui.showMessage({ type: "loaded", seconds: 1, missing: [] });
	[...page.parent.querySelectorAll("button")].find(node => node.textContent === "Towns")!.click();
	return { ...page, world, onTravel };
}

test("travels to the other town", () => {
	const { buttons, onTravel, dialog } = open({ towns: both });
	const [here, there] = buttons(".ui-town");
	here!.click();
	expect(onTravel).not.toHaveBeenCalled();
	expect(dialog()!.textContent).toContain("Level 22");
	there!.click();
	expect(onTravel).toHaveBeenCalledExactlyOnceWith(1);
	expect(dialog()).toBeNull();
});

test("buys the second town and goes there", async () => {
	const { buttons, actions, world, onTravel, dialog } = open({ level: 20, towns: one });
	const [, gold, cash] = buttons(".ui-town");
	cash!.click();	// not enough
	expect(cash!.dataset.tip).toContain("cash");
	gold!.click();
	expect(actions().filter(({ type }) => type === "buyTown")).toEqual([{ type: "buyTown", resource: "gold" }]);
	expect(onTravel).not.toHaveBeenCalled();
	world.change({ towns: both });
	await vi.waitFor(() => expect(onTravel).toHaveBeenCalledExactlyOnceWith(1));
	expect(dialog()).toBeNull();
});

test("the second town needs a level", () => {
	const { buttons, actions } = open({ level: 19, towns: one });
	for (const pay of buttons(".ui-town").slice(1)) {
		expect(pay.dataset.tip).toContain("20");
		pay.click();
	}
	expect(actions().filter(({ type }) => type === "buyTown")).toEqual([]);
});
