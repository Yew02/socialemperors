// A fake server for the tests of net/.
import { expect } from "vitest";
import type { VillageData } from "../../src/game/types.ts";
import { createApi, NetError } from "../../src/net/api.ts";
import type { ApiOptions } from "../../src/net/types.ts";

type Answer = Response | Error | Promise<Response>;
export interface Call { readonly url: string; readonly init: RequestInit | undefined; readonly body: any }

export const KIND = {
	name: "House", image: "casa1", unit: false, width: 3, height: 3, orientations: 2, velocity: 0, life: 100, attack: 0,
	sell: { resource: "gold", amount: 5 }, collect: { resource: "gold", amount: 10, seconds: 60 },
} as const;
export const PROGRESS = { level: 7, xp: 120, levelStart: 100, nextLevel: 200, resources: { gold: 1, wood: 2, stone: 3, food: 4, cash: 5 } };
export const VILLAGE: VillageData = {
	...PROGRESS,
	player: { id: "p1", name: "Ana" },
	readOnly: false,
	time: 1000,
	land: [{ x: 0, y: 0, width: 20, height: 20 }],
	items: [{ kind: 1, x: 10, y: 20, orientation: 0, ready: 1060, own: true }, { kind: 99, x: 5, y: 5, orientation: 1, ready: null, own: true }],	// 99 is not in kinds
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

/** A copy of data in which the field at the path ("a.0.b") has another value. */
export function change(data: unknown, path: string, value: unknown): unknown {
	const copy = structuredClone(data) as any;
	const keys = path.split("."), last = keys.pop()!;
	keys.reduce((object, key) => object[key], copy)[last] = value;
	return copy;
}
