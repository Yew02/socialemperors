// A fake server for the tests of net/.
import { expect } from "vitest";
import type { Activity, Goal, Kind, Nest, Status, VillageData } from "../../src/game/types.ts";
import { createApi, NetError } from "../../src/net/api.ts";
import type { ApiOptions } from "../../src/net/types.ts";

type Answer = Response | Error | Promise<Response>;
export interface Call { readonly url: string; readonly init: RequestInit | undefined; readonly body: any }

export const KIND: Omit<Kind, "id"> = {
	name: "House", image: "casa1", unit: false, width: 3, height: 3, orientations: 2, velocity: 0, life: 100, attack: 0, defense: 1, range: 0, interval: 1, fights: "tower", siege: false, freezes: 0, population: 1, boss: false, summons: [], projectile: "arrow",
	sell: { resource: "gold", amount: 5 }, collect: { resource: "gold", amount: 10, seconds: 60 },
	accepts: "workers", trains: 1, upgrade: { kind: 1, name: "Big house", price: { resource: "gold", amount: 9 }, level: 2 },
	worker: false, animal: false, home: false, harvest: false, window: "market",
};
export const ACTIVITY: Activity = {
	inside: [1, 1], capacity: 3, hours: [{ choice: 0, seconds: 3600, amount: 20 }], amount: 20, started: 950, mix: { resource: "cash", amount: 3 }, result: 1,
	helpers: { names: ["Ana"], hired: 0, price: { resource: "cash", amount: 1 } },
	training: { kind: 1, count: 2, limit: 5, started: 900, ready: 1100, speedUp: { resource: "cash", amount: 2 } },
};
export const GOAL: Goal = {
	id: 1, title: "Farmer", text: "Build a farm", image: "farm.png", person: "king.png", reward: { resource: "gold", amount: 50 },
	done: 0, needed: 1, skip: { resource: "cash", amount: 1 }, watch: "zoom", possible: true,
};
export const NEST: Nest = { kind: 1, activate: [{ resource: "gold", amount: 9 }], step: 0, steps: 5, ready: 1200, skip: { resource: "cash", amount: 1 } };
export const STATUS: Omit<Status, "player" | "readOnly"> = {
	level: 7, xp: 120, levelStart: 100, nextLevel: 200,
	resources: { gold: 1, wood: 2, stone: 3, food: 4, cash: 5 },
	population: { used: 3, limit: 10 },
	training: { 1: { prices: [{ resource: "gold", amount: 5 }, { resource: "food", amount: 6 }], seconds: 60, population: 1 } },
	storage: [{ kind: 1, count: 2, sell: { resource: "gold", amount: 5 } }, { kind: 1, count: 1, sell: null }],
	unitStorage: { units: [{ kind: 1, count: 1, sell: null }], capacity: 20, enlarge: { resource: "cash", amount: 4 } },
	land: [{ x: 0, y: 0, width: 20, height: 20 }],
	landOffer: { pieces: [{ id: 2, x: 20, y: 0, width: 20, height: 20 }], prices: [{ resource: "gold", amount: 1000 }] },
	market: { amount: 100, offers: [{ resource: "wood", buy: 120, sell: 80 }], left: 5, until: 2000 },
	goals: [GOAL],
	daily: { days: [[{ resource: "xp", amount: 5 }], [{ resource: "cash", amount: 1 }, { kind: 1, count: 2 }]], today: 1, ready: true },
	survival: { level: 20, text: "Protect it", lives: 4, back: [2000], price: { resource: "cash", amount: 3 }, arenas: [{ id: "35", name: "Egypt", picture: "a.jpg", open: true, best: 61, prizes: [{ minutes: 5, kind: 1 }] }] },
	houses: {
		graveyard: { potions: 3, more: { amount: 10, price: { resource: "cash", amount: 5 } }, units: [{ kind: 1, count: 4, potions: 1 }] },
		altar: [{ kind: 1, text: "A hero", level: 5, price: { resource: "cash", amount: 20 } }],
		fallen: [{ kind: 1, count: 1, price: { resource: "gold", amount: 5000 } }],
		time: [{ seconds: 3600, price: { resource: "cash", amount: 1 }, owned: 2 }],
		themes: { current: 0, list: [{ id: 0, name: "Grass", terrain: "grass", price: null }, { id: 1, name: "Desert", terrain: "desert", price: { resource: "cash", amount: 9 } }] },
		recruits: { hired: 1, needed: 3, price: { resource: "cash", amount: 0 }, prizes: [{ id: 1, text: "Thor", picture: "recruit-1.png", kinds: [1], needed: 3, level: 4, open: true }] },
		wonder: { hired: 1, needed: 5, price: { resource: "cash", amount: 0 }, steps: 2, most: 5, each: 10 },
		knights: { hired: 1, needed: 5, price: { resource: "cash", amount: 2 }, kind: 1 },
		allies: { hired: 1, needed: 5, price: { resource: "cash", amount: 2 }, resource: null, amount: 0, each: 100, ready: null },
		table: { hired: 1, needed: 12, price: { resource: "cash", amount: 0 }, ready: 1700, rewards: [{ needed: 3, reward: { resource: "gold", amount: 1000 } }, { needed: 12, reward: null }], heroes: [1] },
		riders: { list: [{ kind: 1, level: 10, attack: 20, life: 300, dragons: [1] }], training: { kind: 1, step: 1, steps: 5, ready: null, skip: { resource: "cash", amount: 1 } } },
		taming: { rider: 1, dragon: null, result: null },
		sacrifice: [{ kind: 1, count: 2, reward: { resource: "gold", amount: 5 } }],
		temple: { kind: 1, steps: [{ offer: { resource: "mana", amount: 50 }, done: false, here: false }, { offer: { kind: 1 }, done: true, here: true }], ready: null, skip: { resource: "cash", amount: 1 } },
	},
	darts: { prizes: [1, 1, 1, 1, 1, 1], extra: 1, hasExtra: false, count: 25, shot: [{ balloon: 3, prize: 1 }], price: null, until: 1800 },
	terrain: "grass",
	forge: { progress: 3, total: 20, items: [{ id: 1, name: "Copper", text: "From islands", count: 3, needed: 15, price: { resource: "cash", amount: 8 }, ready: 1100, skip: { resource: "cash", amount: 1 } }],
		prizes: [{ kind: 1, needed: 10, taken: false }], all: { resource: "cash", amount: 90 } },
	quest: { id: 7, title: "Burning mill", text: "Help!", step: 1, steps: 4, place: { x: 10, y: 10 }, next: null,
		bosses: [{ kind: 1, behavior: "flees" }, { kind: 1, behavior: null }], waves: [{ kinds: [1], door: { kind: 1, x: 3, y: 4 } }], says: "Ha!", damaged: [1] },
	towns: { current: 0, list: [{ race: "humans", level: 7, name: "" }], offer: { level: 20, prices: [{ resource: "gold", amount: 100000 }, { resource: "cash", amount: 22 }] } },
	visit: { id: "2", name: "Bob", home: 0, left: 5, buildings: [{ kind: 1, x: 3, y: 4 }] },
	spy: { id: "9", name: "Kim", level: 9, resources: { gold: 1, food: 2, wood: 3, stone: 4 }, cost: 25, home: 0, shield: false, army: 5 },
	helpers: [{ id: "3", name: "Eve", picture: "/x.jpg", count: 2 }],
	sandbox: false, waits: null,
	island: { id: "100000006", name: "Trolls", text: "Kill them", difficulty: 1, terrain: "desert", ground: [5, 1], start: { x: 9, y: 9 }, goal: "enemies", enemies: 3, gold: 0, xp: 0, bosses: [], waves: [], survival: null,raid: null, 
		result: { won: true, honor: 10, lost: [{ kind: 1, count: 2 }], recovered: 1, prizes: [] } },
	magic: { mana: 5, learned: { 2: 1 } },
	dragons: NEST,
	monsters: structuredClone(NEST),	// change() keeps shared objects shared
};
export const VILLAGE: VillageData = {
	...STATUS,
	player: { id: "p1", name: "Ana" },
	readOnly: false,
	spellbook: { spells: [{ id: 2, name: "Fire", text: "", image: "magic_fire", mana: 5, level: 35, prices: [{ resource: "gold", amount: 9 }], summons: [1] }], ranks: [25, 50], manaPrices: [{ resource: "cash", amount: 1 }], manaAmount: 5 },
	time: 1000,
	items: [{ kind: 1, x: 10, y: 20, orientation: 0, ready: 1060, own: true, enemy: false, activity: ACTIVITY }, { kind: 99, x: 5, y: 5, orientation: 1, ready: null, own: true, enemy: false, activity: null }],	// 99 is not in kinds
	kinds: { 1: KIND },
};
export const OPENED = { session: "s1", village: VILLAGE };

export const json = (data: unknown) => new Response(JSON.stringify(data));
export const status = (code: number) => new Response("", { status: code });
export const offline = () => new TypeError("fetch failed");
/** The headers arrive, the body does not. */
export const broken = () => new Response(new ReadableStream({ start: controller => controller.error(offline()) }));

export function setup(answer: (url: string, count: number, body: any) => Answer, options: ApiOptions = {}) {
	const urls: string[] = [], log: string[] = [], calls: Call[] = [];
	const api = createApi({
		fetch: async (input, init) => {
			const url = String(input), body = init?.body ? JSON.parse(String(init.body)) : undefined;
			urls.push(url);
			log.push("fetch");
			calls.push({ url, init, body });
			const result = await answer(url, urls.length, body);
			if (result instanceof Error) throw result;
			return result;
		},
		wait: async milliseconds => { log.push(`wait ${milliseconds}`); },
		onRetry: attempt => log.push(`retry ${attempt}`),
		...options,
	});
	return { api, urls, log, calls };
}

export async function failure(promise: Promise<unknown>): Promise<NetError> {
	const error = await promise.then(() => null, (reason: unknown) => reason);
	expect(error).toBeInstanceOf(NetError);
	return error as NetError;
}

export const settle = () => new Promise(done => setTimeout(done, 5));

/** "a.0.b" -> "a[0].b". Keys of kinds and training are not places in a list. */
export const fieldName = (path: string) => path.replace(/\.(\d+)(?=\.|$)/g, (all, digits, offset: number) =>
	/(^|\.)(kinds|training)$/.test(path.slice(0, offset)) ? all : `[${digits}]`);

/** Paths in a Goal with values that are wrong there. */
export const WRONG_GOAL: readonly (readonly [string, unknown])[] = [
	["id", "1"], ["title", null], ["text", 5], ["image", undefined], ["person", 1], ["reward", undefined], ["reward.resource", "xp"], ["done", null],
	["needed", undefined], ["skip", undefined], ["skip.amount", "1"], ["watch", undefined], ["watch", "sleep"], ["possible", null],
];
const WRONG_NEST: readonly (readonly [string, unknown])[] = [
	["kind", undefined], ["activate", undefined], ["activate.0", null], ["activate.0.amount", null], ["step", null], ["steps", undefined], ["ready", undefined],
	["skip", undefined], ["skip.resource", "xp"],
];

/** Paths in a Status with values that are wrong there. */
export const WRONG_STATUS: readonly (readonly [string, unknown])[] = [
	["level", "7"], ["xp", null], ["levelStart", null], ["nextLevel", undefined],
	["resources", []], ["resources.gold", "1"], ["resources.wood", null], ["resources.stone", undefined], ["resources.food", undefined], ["resources.cash", undefined],
	["population", undefined], ["population.used", null], ["population.limit", "5"],
	["training", null], ["training", []], ["training.1", null], ["training.1.prices", {}], ["training.1.prices.1", null], ["training.1.prices.0.resource", "xp"],
	["training.1.seconds", null], ["training.1.population", undefined],
	["storage", null], ["storage.0", 1], ["storage.0.kind", "1"], ["storage.1.count", null], ["storage.0.sell", undefined], ["storage.0.sell.amount", null],
	["unitStorage", undefined], ["unitStorage.units", null], ["unitStorage.units.0.count", undefined], ["unitStorage.capacity", null],
	["land", undefined], ["land.0", [0, 0, 1, 1]], ["land.0.x", null], ["land.0.y", "0"], ["land.0.width", undefined], ["land.0.height", undefined],
	["landOffer", undefined], ["landOffer.pieces", null], ["landOffer.pieces.0", null], ["landOffer.pieces.0.id", undefined], ["landOffer.pieces.0.width", null],
	["landOffer.prices", undefined], ["landOffer.prices.0.resource", null],
	["market", undefined], ["market.amount", null], ["market.offers", undefined], ["market.offers.0", null], ["market.offers.0.resource", "xp"],
	["market.offers.0.buy", null], ["market.offers.0.sell", "1"], ["market.left", undefined], ["market.until", undefined],
	["unitStorage.enlarge", undefined], ["unitStorage.enlarge.amount", null],
	["goals", undefined], ["goals.0", null], ...WRONG_GOAL.map(([path, value]) => [`goals.0.${path}`, value] as const),
	["visit", undefined], ["visit.left", null], ["visit.buildings.0.x", null], ["spy", undefined], ["spy.resources.food", null], ["spy.shield", null], ["helpers", undefined], ["helpers.0.name", 5], ["island", undefined], ["island.id", 6], ["island.terrain", null], ["island.ground", undefined], ["island.ground.1", null], ["island.start", null], ["island.start.x", null],
	["island.enemies", null], ["island.result", undefined], ["island.result.won", 1], ["island.result.honor", null], ["island.result.lost", null], ["island.result.lost.0.count", null],
	["magic", undefined], ["magic.mana", "5"], ["magic.learned", null],
	["daily", undefined], ["daily.days", null], ["daily.days.0", {}], ["daily.days.1.0", 5], ["daily.days.0.0.resource", "luck"], ["daily.days.0.0.amount", null],
	["daily.days.1.1.kind", "1"], ["daily.days.1.1.count", undefined], ["daily.today", null], ["daily.ready", undefined],
	...["dragons", "monsters"].flatMap(nest => [[nest, undefined] as const, ...WRONG_NEST.map(([path, value]) => [`${nest}.${path}`, value] as const)]),
];

/** A copy of data in which the field at the path ("a.0.b") has another value. */
export function change(data: unknown, path: string, value: unknown): unknown {
	const copy = structuredClone(data) as any;
	const keys = path.split("."), last = keys.pop()!;
	keys.reduce((object, key) => object[key], copy)[last] = value;
	return copy;
}
