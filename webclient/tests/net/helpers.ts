// A fake server for the tests of net/.
import { expect } from "vitest";
import type { Activity, Kind, Status, VillageData } from "../../src/game/types.ts";
import { createApi, NetError } from "../../src/net/api.ts";
import type { ApiOptions } from "../../src/net/types.ts";

type Answer = Response | Error | Promise<Response>;
export interface Call { readonly url: string; readonly init: RequestInit | undefined; readonly body: any }

export const KIND: Omit<Kind, "id"> = {
	name: "House", image: "casa1", unit: false, width: 3, height: 3, orientations: 2, velocity: 0, life: 100, attack: 0,
	sell: { resource: "gold", amount: 5 }, collect: { resource: "gold", amount: 10, seconds: 60 },
	accepts: "workers", trains: 1, upgrade: { kind: 1, name: "Big house", price: { resource: "gold", amount: 9 }, level: 2 },
	worker: false, harvest: false, window: "market",
};
export const ACTIVITY: Activity = {
	inside: [1, 1], capacity: 3, hours: [{ choice: 0, seconds: 3600, amount: 20 }], amount: 20,
	helpers: { names: ["Ana"], hired: 0, price: { resource: "cash", amount: 1 } },
	training: { kind: 1, count: 2, started: 900, ready: 1100, speedUp: { resource: "cash", amount: 2 } },
};
export const STATUS: Omit<Status, "player" | "readOnly"> = {
	level: 7, xp: 120, levelStart: 100, nextLevel: 200,
	resources: { gold: 1, wood: 2, stone: 3, food: 4, cash: 5 },
	population: { used: 3, limit: 10 },
	training: { 1: { prices: [{ resource: "gold", amount: 5 }, { resource: "food", amount: 6 }], seconds: 60, population: 1 } },
	storage: [{ kind: 1, count: 2, sell: { resource: "gold", amount: 5 } }, { kind: 1, count: 1, sell: null }],
	unitStorage: { units: [{ kind: 1, count: 1, sell: null }], capacity: 20 },
	land: [{ x: 0, y: 0, width: 20, height: 20 }],
	landOffer: { pieces: [{ id: 2, x: 20, y: 0, width: 20, height: 20 }], prices: [{ resource: "gold", amount: 1000 }] },
	market: { amount: 100, offers: [{ resource: "wood", buy: 120, sell: 80 }], left: 5, until: 2000 },
};
export const VILLAGE: VillageData = {
	...STATUS,
	player: { id: "p1", name: "Ana" },
	readOnly: false,
	time: 1000,
	items: [{ kind: 1, x: 10, y: 20, orientation: 0, ready: 1060, own: true, activity: ACTIVITY }, { kind: 99, x: 5, y: 5, orientation: 1, ready: null, own: true, activity: null }],	// 99 is not in kinds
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
export const fieldName = (path: string) => path.replace(/\.(\d+)/g, (all, digits, offset: number) =>
	/(^|\.)(kinds|training)$/.test(path.slice(0, offset)) ? all : `[${digits}]`);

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
];

/** A copy of data in which the field at the path ("a.0.b") has another value. */
export function change(data: unknown, path: string, value: unknown): unknown {
	const copy = structuredClone(data) as any;
	const keys = path.split("."), last = keys.pop()!;
	keys.reduce((object, key) => object[key], copy)[last] = value;
	return copy;
}
