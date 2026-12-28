// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { entry, fakeWorld, knight, press, setup } from "./fakeWorld.ts";
import type { Status } from "../../src/game/types.ts";
import type { CreateVillage } from "../../src/ui/types.ts";

let t: ReturnType<typeof setup>;
const createVillage = vi.fn<(village: CreateVillage) => Promise<{ player: string } | { reason: string }>>(), onOpen = vi.fn<(player: string) => void>();
afterEach(() => { t.ui.destroy(); t.parent.remove(); vi.resetAllMocks(); });

function begin(status: Partial<Status> = {}, more = {}) {
	t = setup({ createVillage, onOpen, ...more });
	const world = fakeWorld(status);
	t.ui.attach(world);
	return world;
}
function type(input: Element, value: string) {
	(input as HTMLInputElement).value = value;
	input.dispatchEvent(new Event("input", { bubbles: true }));
}
const field = (n: number) => t.parent.querySelectorAll("[role=dialog] input")[n]!;
const inMenu = (text: string) => [...t.parent.querySelectorAll<HTMLElement>(".ui-menu-world .ui-tool")].find(one => one.textContent === text)!;
const openWindow = () => inMenu("Sandbox").click();

test("a new sandbox, empty or as a copy", async () => {
	begin();
	openWindow();
	t.button("[role=dialog]", "Empty sandbox")!.click();
	await vi.waitFor(() => expect(t.text("[role=dialog] h2")).toBe("New sandbox"));
	const create = () => t.button("[role=dialog]", "Create")!;
	create().click();
	expect(createVillage).not.toHaveBeenCalled();
	type(field(0), "Play ground");
	type(field(1), "300");
	expect(create().getAttribute("aria-disabled")).toBe("true");
	type(field(1), "45");
	createVillage.mockResolvedValueOnce({ reason: "offline" });
	create().click();
	await vi.waitFor(() => expect(t.text(".ui-form [role=alert]")).toBe("It could not be created."));
	createVillage.mockResolvedValueOnce({ player: "9" });
	create().click();
	await vi.waitFor(() => expect(onOpen).toHaveBeenCalledExactlyOnceWith("9"));
	expect(createVillage).toHaveBeenLastCalledWith({ name: "Play ground", from: null, sandbox: true, level: 45 });
	expect(t.dialog()).toBeNull();

	openWindow();
	t.button("[role=dialog]", "Copy this village")!.click();
	await vi.waitFor(() => expect(t.text("[role=dialog] h2")).toBe("New sandbox"));
	type(field(0), "Copy");
	createVillage.mockResolvedValueOnce({ player: "10" });
	press(field(0), "Enter");
	await vi.waitFor(() => expect(createVillage).toHaveBeenLastCalledWith({ name: "Copy", from: "7", sandbox: true, level: null }));
});

test("in a sandbox: level, saving as a village, nothing has a limit", async () => {
	begin({ sandbox: true });
	expect(t.text("[data-resource=gold]")).toBe("∞");
	expect(inMenu("Quests").hidden).toBe(true);
	openWindow();
	type(field(0), "50");
	t.button("[role=dialog]", "Apply")!.click();
	expect(t.actions()).toContainEqual({ type: "setLevel", level: 50 });
	t.button("[role=dialog]", "Save as a village")!.click();
	await vi.waitFor(() => expect(t.text("[role=dialog] h2")).toBe("Save as a village"));
	type(field(0), "Kingdom");
	createVillage.mockResolvedValueOnce({ player: "11" });
	t.button("[role=dialog]", "Create")!.click();
	await vi.waitFor(() => expect(createVillage).toHaveBeenLastCalledWith({ name: "Kingdom", from: "7", sandbox: false, level: null }));
});

test("the shop sells units, they can be searched", async () => {
	const dragon = { ...knight, id: 900, name: "Red Dragon" };
	const entries = [entry(), ...[knight, dragon].map(kind => entry({ kind, shelf: "units", group: "cavalry", price: { resource: "gold", amount: 0 } }))];
	begin({ sandbox: true }, { loadCatalog: async () => ({ entries, limitedDays: 1, packs: [], offers: [], kinds: {} }) });
	t.find("[aria-label=Build]")!.click();
	await vi.waitFor(() => expect(t.find("#ui-tab-unit")).not.toBeNull());
	expect(t.visible(t.find(".ui-find"))).toBe(false);
	t.find("#ui-tab-unit")!.click();
	expect(t.buttons(".ui-cards")).toHaveLength(2);
	type(t.find(".ui-find")!, "drag");
	expect(t.buttons(".ui-cards")).toHaveLength(1);
	t.buttons(".ui-cards")[0]!.click();
	expect(t.actions()).toContainEqual({ type: "startBuilding", kind: dragon });
});

test("the list of villages comes back after cancel", async () => {
	t = setup({ createVillage });
	const chosen = t.ui.choosePlayer([{ id: "a", name: "Ana", level: 1, sandbox: false }]);
	t.button("[role=dialog]", "New sandbox")!.click();
	expect(field(0)).toBeTruthy();
	t.button("[role=dialog]", "Cancel")!.click();
	await vi.waitFor(() => expect(t.button("[role=dialog]", "Ana")).toBeTruthy());
	t.button("[role=dialog]", "New sandbox")!.click();
	type(field(0), "Playground");
	createVillage.mockResolvedValueOnce({ player: "9" });
	t.button("[role=dialog]", "Create")!.click();
	expect(await chosen).toBe("9");
});
