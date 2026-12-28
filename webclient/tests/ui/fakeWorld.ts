// A small World that only does what a test tells it to.
import { vi } from "vitest";
import { createUi } from "../../src/ui/ui.ts";
import type { Action, Activity, CatalogEntry, GameEvent, Kind, Placement, Status, Thing, World } from "../../src/game/types.ts";
import type { UiOptions } from "../../src/ui/types.ts";

export const EVIL = '<img src=x onerror="alert(1)">';

export const kind = (part: Partial<Kind> = {}): Kind => ({
	id: 1, name: "Mill I", image: "mill", unit: false, width: 2, height: 3, orientations: 2, velocity: 0, life: 1200, attack: 0,
	defense: 0, range: 1, interval: 1, fights: null, siege: false, freezes: 0, population: 1, boss: false, summons: [], projectile: null,
	sell: { resource: "wood", amount: 5 }, collect: { resource: "food", amount: 250, seconds: 21600 },
	accepts: null, trains: null, upgrade: null, worker: false, harvest: false, animal: false, home: false, window: null, ...part,
});
export const knight = kind({ id: 2, name: "Knight", image: "knight", unit: true, attack: 35, life: 90, collect: null, sell: null });
export const villager = kind({ id: 3, name: "Villager", image: "villager", unit: true, worker: true, collect: null });
export const activity = (part: Partial<Activity> = {}): Activity => ({
	inside: [], capacity: 0, hours: null, amount: null, started: null, helpers: null, training: null, mix: null, result: null, ...part,
});
export const entry = (part: Partial<CatalogEntry> = {}): CatalogEntry => ({
	kind: kind(), price: { resource: "gold", amount: 100 }, level: 1, shelf: "buildings", group: "houses", isNew: false, xp: 3, info: { text: "", facts: [], trains: null, note: "" }, left: null, ...part,
});
export const STATUS: Status = {
	player: { id: "7", name: "Arthur" }, readOnly: false, level: 12, xp: 1500, levelStart: 0, nextLevel: 6000,
	resources: { gold: 1234567, wood: 200, stone: 30, food: 4000, cash: 5 },
	population: { used: 8, limit: 20 }, training: {}, storage: [], unitStorage: null, land: [], landOffer: null, market: null,
	goals: [], daily: null, forge: null, houses: {}, darts: null, terrain: "grass", survival: null, dragons: null, monsters: null, quest: null, towns: { current: 0, list: [{ race: "humans", level: 1, name: "" }], offer: null }, magic: { mana: 0, learned: {} }, island: null, visit: null, spy: null, helpers: [], sandbox: false, waits: null,
};

/** The parts of a World that are only read can be written here. */
export type FakeWorld = { -readonly [K in keyof Omit<World, "things">]: World[K] } & {
	readonly kinds: Map<number, Kind>;
	readonly things: Map<number, Thing>;
	emit(event: GameEvent): void;
	readonly listeners: Set<(event: GameEvent) => void>;
	put(id: number, kind: Kind, ready?: number | null, own?: boolean): Thing;
	/** The answer of the server: the thing is another object then. */
	alter(id: number, part: Partial<Thing>): void;
	select(...ids: number[]): void;
	place(placement: Partial<Placement> | null): void;
	change(status: Partial<Status>): void;
};

export function fakeWorld(status: Partial<Status> = {}): FakeWorld {
	const things = new Map<number, Thing>(), listeners = new Set<(event: GameEvent) => void>();
	const kinds = new Map([kind(), knight, villager].map(one => [one.id, one]));
	return {
		kinds, kind: id => kinds.get(id) ?? null,
		size: 100, land: [], status: { ...STATUS, ...status }, things, drops: new Map(), selection: new Set(), placement: null, tool: "select", survival: null, raid: null, spellbook: { spells: [], ranks: [25, 50], manaPrices: [], manaAmount: 5 }, spell: null, scene: null, helpable: null, listeners,
		time: () => Date.now() / 1000,
		dispatch: () => { throw new Error("the ui must use options.dispatch"); },
		update() {},
		listen(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
		emit(event) { for (const listener of [...listeners]) listener(event); },
		put(id, kind, ready = null, own = true) {
			const thing: Thing = { id, kind, ready, own, enemy: false, life: kind.life, activity: null, x: 5, y: 5, orientation: 0, direction: 0, mirrored: false, animation: 0, lift: 0, ailments: [], skills: null, summoned: false, copy: false, hidden: false, size: 1, recharging: false };
			things.set(id, thing);
			return thing;
		},
		alter(id, part) {
			const thing = { ...things.get(id)!, ...part };
			things.set(id, thing);
			this.emit({ type: "changed", thing });
		},
		select(...ids) { this.selection = new Set(ids); this.emit({ type: "selection" }); },
		place(part) {
			this.placement = part && { kind: kind(), thing: null, stored: false, x: 1, y: 1, orientation: 0, allowed: true, waiting: false, ...part };
			this.emit({ type: "placement" });
		},
		change(part) { this.status = { ...this.status, ...part }; this.emit({ type: "status" }); },
	};
}

export function setup(options: Partial<UiOptions> = {}) {
	const parent = document.createElement("div");
	document.body.append(parent);
	const dispatch = vi.fn<(action: Action) => void>(), onReload = vi.fn<() => void>();
	const ui = createUi(parent, {
		dispatch, onReload, onSettings() {}, loadIslands: async () => ({ islands: [], forge: [], army: [], kinds: {} }), onDepart: async () => null, loadRivals: async () => ({ rivals: [], cost: 0, level: 8, shield: null, army: [], attacks: [], kinds: {} }), loadNeighbors: async () => ({ neighbors: [] }), onVisit: async () => null, onReturn() {}, onTravel() {}, onOpen() {}, createVillage: async () => ({ reason: "offline" }), figure: (image: string) => `figures/${image}.webp`, loadCatalog: async () => ({ entries: [], limitedDays: 1, packs: [], offers: [], kinds: {} }), loadCollections: async () => ({ collections: [], pieces: [], kinds: {} }), picture: name => `pictures/${name}`, thumbnail: image => `thumbs/${image}.jpg`,
		storage: { getItem: () => null, setItem() {} }, ...options,
	});
	const find = <T extends HTMLElement = HTMLElement>(selector: string) => parent.querySelector<T>(selector);
	const visible = (node: Element | null) => node !== null && !node.closest("[hidden]");
	const buttons = (selector: string) => [...parent.querySelectorAll<HTMLButtonElement>(`${selector} button`)].filter(visible);
	return {
		parent, ui, dispatch, onReload, find, visible, buttons,
		/** Opens the menu with the tools of the selected building. */
		openTools: () => find(".ui-selection [aria-label=Tools]")!.click(),
		button: (selector: string, text: string) => buttons(selector).find(one => one.textContent!.startsWith(text)),
		text: (selector: string) => { const node = find(selector); return visible(node) ? node!.textContent! : null; },
		dialog: () => find("[role=dialog], [role=alertdialog]"),
		actions: () => dispatch.mock.calls.map(([action]) => action),
	};
}

/** Returns if the event reached the window, where input.ts listens. */
export function press(target: EventTarget, key: string) {
	const heard = vi.fn();
	window.addEventListener("keydown", heard);
	target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
	window.removeEventListener("keydown", heard);
	return heard.mock.calls.length > 0;
}
