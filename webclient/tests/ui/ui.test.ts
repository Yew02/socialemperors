// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BUDGETS, STORAGE_KEY } from "../../src/ui/settings.ts";
import { createUi } from "../../src/ui/ui.ts";
import type { Action } from "../../src/game/types.ts";
import type { Message, PanelStats, Settings, Ui, UiOptions } from "../../src/ui/types.ts";

const STATS: PanelStats = {
	fps: 143.6, slowest: 8.04, cpu: 1.26, things: 210, visible: 87, atlases: 42,
	textureBytes: 129.4e6, budgetBytes: 1536e6, gpu: "NVIDIA GeForce RTX 3050",
};
const DEFAULTS: Settings = { footprints: false, textureBudget: null };

let parent: HTMLElement, ui: Ui, dispatch: ReturnType<typeof vi.fn<(action: Action) => void>>, onSettings: ReturnType<typeof vi.fn<(settings: Settings) => void>>;

function memory(text: string | null = null) {
	const saved = { text };
	return { saved, getItem: (key: string) => key === STORAGE_KEY ? saved.text : null, setItem: (_: string, value: string) => { saved.text = value; } };
}
const others = { createVillage: async () => ({ reason: "offline" }), onOpen() {}, loadIslands: async () => ({ islands: [], forge: [], army: [], kinds: {} }), onDepart: async () => null, loadRivals: async () => ({ rivals: [], cost: 0, level: 8, shield: null, army: [], attacks: [], kinds: {} }), loadNeighbors: async () => ({ neighbors: [] }), onVisit: async () => null, onReturn() {}, onTravel() {}, figure: (image: string) => `figures/${image}.webp`, loadCatalog: async () => ({ entries: [], limitedDays: 1, packs: [], offers: [], kinds: {} }), loadCollections: async () => ({ collections: [], pieces: [], kinds: {} }), picture: (name: string) => name, thumbnail: (image: string) => image, onReload: () => {} };
function create(storage: UiOptions["storage"] = memory()) {
	ui = createUi(parent, { ...others, dispatch, onSettings, storage });
}
const find = <T extends HTMLElement = HTMLElement>(selector: string) => parent.querySelector<T>(selector)!;
const value = (name: string) => find(`[data-value=${name}]`).textContent;
const status = () => find("[role=status]");
function choose(name: string, choice: string) {
	const select = find<HTMLSelectElement>(`select[name=${name}]`);
	select.value = choice;
	expect(select.value).toBe(choice);
	select.dispatchEvent(new Event("change", { bubbles: true }));
}

beforeEach(() => {
	vi.useFakeTimers();
	localStorage.clear();
	parent = document.createElement("div");
	document.body.append(parent);
	dispatch = vi.fn();
	onSettings = vi.fn();
});
afterEach(() => {
	ui.destroy();
	parent.remove();
	vi.useRealTimers();
});

test("statistics are unknown until the first ones arrive", () => {
	create();
	for (const name of ["fps", "slowest", "cpu", "things", "kinds", "memory"]) expect(value(name)).toBe("–");
	ui.showStats(STATS);
	expect(["fps", "slowest", "cpu", "things", "kinds", "memory"].map(value))
		.toEqual(["144", "8.0 ms", "1.3 ms", "210 (87)", "42", "129 / 1536 MB"]);
	expect(value("gpu")).toBe("Graphics card: NVIDIA GeForce RTX 3050");
	ui.showStats({ ...STATS, gpu: "", fps: NaN });
	expect(value("gpu")).toBe("Graphics card: unknown");
	expect(value("fps")).toBe("–");
});

test("actions", () => {
	create();
	expect([...find<HTMLSelectElement>("select[name=animation]").options].map(o => o.text)).toEqual(["Idle", "Walk", "Attack"]);
	choose("animation", "2");
	choose("animation", "0");
	const button = find(".ui-add");
	expect(button.textContent).toBe("Add 50 large units");
	button.click();
	expect(dispatch.mock.calls.map(([action]) => action)).toEqual([
		{ type: "animate", animation: 2 }, { type: "animate", animation: 0 }, { type: "addUnits", count: 50 },
	]);
});

test("settings are reported once at the start and after every change, and stored", () => {
	const storage = memory();
	create(storage);
	expect(onSettings.mock.calls).toEqual([[DEFAULTS]]);
	find("input[name=footprints]").click();
	expect(onSettings).toHaveBeenLastCalledWith({ footprints: true, textureBudget: null });
	for (const mb of BUDGETS) {
		choose("textureBudget", String(mb));
		expect(onSettings).toHaveBeenLastCalledWith({ footprints: true, textureBudget: mb });
	}
	expect(onSettings).toHaveBeenCalledTimes(2 + BUDGETS.length);

	ui.destroy();
	onSettings.mockClear();
	create(storage);
	expect(onSettings.mock.calls).toEqual([[{ footprints: true, textureBudget: 3072 }]]);
	expect(find<HTMLInputElement>("input[name=footprints]").checked).toBe(true);
	expect(find<HTMLSelectElement>("select[name=textureBudget]").value).toBe("3072");
	choose("textureBudget", "");
	expect(JSON.parse(storage.saved.text!)).toEqual({ footprints: true, textureBudget: null });
});

test("localStorage is the default", () => {
	ui = createUi(parent, { ...others, dispatch, onSettings });
	find("input[name=footprints]").click();
	expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({ footprints: true, textureBudget: null });
});

test.each([
	"", "{", "null", "7", "[]", '"text"',
	'{"footprints":"yes","textureBudget":"512"}', '{"footprints":1,"textureBudget":-5}', '{"textureBudget":700}',
])("stored settings that are broken or invalid: %s", text => {
	create(memory(text));
	expect(onSettings.mock.calls).toEqual([[DEFAULTS]]);
	expect(find<HTMLSelectElement>("select[name=textureBudget]").value).toBe("");
});

test("one invalid setting does not lose the other", () => {
	create(memory('{"footprints":true,"textureBudget":700}'));
	expect(onSettings).toHaveBeenCalledWith({ footprints: true, textureBudget: null });
});

test("a storage that throws", () => {
	const fail = () => { throw new Error("not allowed"); };
	create({ getItem: fail, setItem: fail });
	expect(onSettings).toHaveBeenLastCalledWith(DEFAULTS);
	choose("textureBudget", "512");
	expect(onSettings).toHaveBeenLastCalledWith({ footprints: false, textureBudget: 512 });
});

test("a browser that does not even allow access to localStorage", () => {
	const spy = vi.spyOn(globalThis, "localStorage", "get").mockImplementation(() => { throw new Error("SecurityError"); });
	try {
		ui = createUi(parent, { ...others, dispatch, onSettings });
		find("input[name=footprints]").click();
		expect(onSettings).toHaveBeenLastCalledWith({ footprints: true, textureBudget: null });
	} finally {
		spy.mockRestore();
	}
});

test("the panel is behind a small button at first", () => {
	create();
	const toggle = find(".ui-toggle"), body = document.getElementById(toggle.getAttribute("aria-controls")!)!;
	expect([toggle.tagName, toggle.getAttribute("aria-label")]).toEqual(["BUTTON", "Settings and performance"]);
	expect([toggle.getAttribute("aria-expanded"), body.hidden]).toEqual(["false", true]);
	toggle.click();
	expect([toggle.getAttribute("aria-expanded"), body.hidden]).toEqual(["true", false]);
	toggle.click();
	expect([toggle.getAttribute("aria-expanded"), body.hidden]).toEqual(["false", true]);
});

test("the game below does not notice clicks and scrolling on the panel", () => {
	create();
	const below = vi.fn();
	for (const type of ["pointerdown", "click", "wheel", "pointerup"]) {
		parent.addEventListener(type, below);
		find(".ui-add").dispatchEvent(new Event(type, { bubbles: true }));
	}
	expect(below.mock.calls.map(([event]) => event.type)).toEqual(["pointerup"]);	// the end of a drag
	expect(dispatch).toHaveBeenCalledTimes(1);
});

const error = (reason: Extract<Message, { type: "error" }>["reason"]): Message => ({ type: "error", reason, detail: "HTTP <b>500</b>" });
test.each<[Message, RegExp]>([
	[{ type: "loading" }, /^Loading your Empire\.\.\.$/],
	[{ type: "loaded", seconds: 2.38, missing: [] }, /^Loaded in 2\.4 seconds$/],
	[{ type: "loaded", seconds: 2, missing: ["a", "b"] }, /^Loaded in 2\.0 seconds, missing pictures: a, b$/],
	[{ type: "loaded", seconds: 2, missing: ["a", "b", "c", "d", "e"] }, /a, b, c, d, e$/],
	[{ type: "loaded", seconds: 2, missing: ["a", "b", "c", "d", "e", "f", "g"] }, /a, b, c, d, e and 2 more$/],
	[{ type: "retrying", attempt: 3 }, /trying again \(attempt 3\)/],
	[error("offline"), /python webclient\/serve\.py.*HTTP <b>500<\/b>$/],
	[error("noVillage"), /no saved village.*Create one/],
	[error("badData"), /do not match.*Reload.*update/],
	[error("graphics"), /WebGL 2.*hardware acceleration/],
	[error("unknown"), /There is a problem/],
])("message %j", (message, text) => {
	create();
	ui.showMessage(message);
	expect(status().textContent).toMatch(text);
	const stays = message.type !== "loaded" || message.missing.length > 0;
	vi.advanceTimersByTime(60_000);
	expect(status().textContent !== "").toBe(stays);
	ui.showMessage(null);
	expect(status().textContent).toBe("");
});

test("the timer of an old message does not remove a new one", () => {
	create();
	ui.showMessage({ type: "loaded", seconds: 1, missing: [] });
	vi.advanceTimersByTime(1000);
	ui.showMessage(error("offline"));
	vi.advanceTimersByTime(60_000);
	expect(status().textContent).toContain("serve.py");
});

test("names from outside are never HTML", () => {
	create();
	const name = '<img src=x onerror="alert(1)">';
	ui.showStats({ ...STATS, gpu: name });
	expect(value("gpu")).toContain(name);
	ui.showMessage({ type: "loaded", seconds: 1, missing: [name] });
	expect(status().textContent).toContain(name);
	expect(parent.querySelector("img[src=x]")).toBeNull();
	ui.showMessage({ type: "error", reason: "badData", detail: name });
	expect(status().textContent).toContain(name);
	expect(parent.querySelector("img[src=x]")).toBeNull();
});

test("destroy removes elements, timers and listeners", () => {
	create();
	ui.showMessage({ type: "loaded", seconds: 1, missing: [] });
	const add = find(".ui-add"), footprints = find("input[name=footprints]");
	ui.destroy();
	expect(parent.childNodes).toHaveLength(0);
	expect(vi.getTimerCount()).toBe(0);
	add.click();
	footprints.click();
	expect(dispatch).not.toHaveBeenCalled();
	expect(onSettings).toHaveBeenCalledTimes(1);
	ui.showMessage({ type: "loaded", seconds: 1, missing: [] });	// a late answer
	ui.showStats(STATS);
	expect(vi.getTimerCount()).toBe(0);
	ui.destroy();
});

test("full screen, only where the browser can do it", async () => {
	create();
	expect(find(".ui-screen").hidden).toBe(true);
	ui.destroy();
	const request = vi.fn(async () => { throw new Error("refused"); });
	const page = document as unknown as Record<string, unknown>;
	Object.defineProperty(document, "fullscreenEnabled", { value: true, configurable: true });
	Object.defineProperty(document, "fullscreenElement", { value: null, configurable: true, writable: true });
	document.documentElement.requestFullscreen = request;
	try {
		create();
		const button = find(".ui-screen");
		expect(button.hidden).toBe(false);
		button.click();
		expect(request).toHaveBeenCalledTimes(1);
		page.fullscreenElement = document.documentElement;
		document.dispatchEvent(new Event("fullscreenchange"));
		expect(button.classList.contains("ui-on")).toBe(true);
		ui.destroy();
		page.fullscreenElement = null;
		document.dispatchEvent(new Event("fullscreenchange"));
		expect(button.classList.contains("ui-on")).toBe(true);	// does not listen any more
	} finally {
		delete page.fullscreenEnabled;
		delete page.fullscreenElement;
		delete (document.documentElement as Partial<HTMLElement>).requestFullscreen;
	}
});
