import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, expect, test, vi } from "vitest";
import { createApi, NetError } from "../../src/net/api.ts";
import type { ApiOptions } from "../../src/net/types.ts";

type Answer = Response | Error | Promise<Response>;

const VILLAGE = {
	level: 7,
	items: [[1, 10, 20, 0], [99, 5, 5, 1]],	// 99 has no kind
	kinds: { 1: { name: "House", image: "casa1", unit: false, width: 3, height: 3, velocity: 0 } },
};
const FRAMES = { kind: "frames", version: 3, fps: 24, scale: 1, pages: ["a_0.webp"], states: [[[0, 0, 0, 5, 6, -1, -2], null]] };
const RIG = { kind: "rig", version: 3, fps: 30, pages: ["r_0.webp", "r_1.webp"], groups: [[0, 1], [1, 2]], states: Array(20).fill([[0, 1]]) };

const json = (data: unknown) => new Response(JSON.stringify(data));
const status = (code: number) => new Response("", { status: code });
const offline = () => new TypeError("fetch failed");
/** The headers arrive, the body does not. */
const broken = () => new Response(new ReadableStream({ start: controller => controller.error(offline()) }));

function setup(answer: (url: string, count: number) => Answer, options: ApiOptions = {}) {
	const urls: string[] = [], log: string[] = [];
	const api = createApi({
		fetch: async input => {
			urls.push(String(input));
			log.push("fetch");
			const result = await answer(String(input), urls.length);
			if (result instanceof Error) throw result;
			return result;
		},
		wait: async milliseconds => { log.push(`wait ${milliseconds}`); },
		onRetry: attempt => log.push(`retry ${attempt}`),
		...options,
	});
	return { api, urls, log };
}

async function failure(promise: Promise<unknown>): Promise<NetError> {
	const error = await promise.then(() => null, (reason: unknown) => reason);
	expect(error).toBeInstanceOf(NetError);
	return error as NetError;
}

const settle = () => new Promise(done => setTimeout(done, 5));

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

// ---- loadVillage ----

test("loads the village, also with an item without a kind", async () => {
	const { api, urls, log } = setup(() => json(VILLAGE));
	expect(await api.loadVillage()).toEqual(VILLAGE);
	expect(urls).toEqual(["village.json"]);
	expect(log).toEqual(["fetch"]);
});

test("base is used for all requests, with or without a slash at the end", async () => {
	for (const base of ["http://host/app", "http://host/app/"]) {
		const { api, urls } = setup(url => url.includes("village") ? json(VILLAGE) : json(FRAMES), { base });
		await api.loadVillage();
		await api.atlas("a");
		expect(urls).toEqual(["http://host/app/village.json", "http://host/app/atlas/a.json"]);
	}
});

test("tries 8 times to reach the server", async () => {
	const { api, log } = setup((_, count) => count % 2 ? offline() : status(503));
	expect((await failure(api.loadVillage())).reason).toBe("offline");
	expect(log).toEqual(["fetch",
		...[500, 1000, 2000, 4000, 5000, 5000, 5000].flatMap((time, i) => [`wait ${time}`, `retry ${i + 1}`, "fetch"])]);
});

test("continues when the server is back", async () => {
	const { api, log } = setup((_, count) => [offline(), broken()][count - 1] ?? json(VILLAGE));
	expect(await api.loadVillage()).toEqual(VILLAGE);
	expect(log).toEqual(["fetch", "wait 500", "retry 1", "fetch", "wait 1000", "retry 2", "fetch"]);
});

test.each([[404, "noVillage"], [403, "badData"]])("status %i is %s at once", async (code, reason) => {
	const { api, log } = setup(() => status(code));
	expect((await failure(api.loadVillage())).reason).toBe(reason);
	expect(log).toEqual(["fetch"]);
});

const kind = (change: object) => ({ ...VILLAGE, kinds: { 1: { ...VILLAGE.kinds[1], ...change } } });
test.each<[string, unknown]>([
	["the village", null],
	["the village", []],
	["level", { ...VILLAGE, level: "7" }],
	["items", { ...VILLAGE, items: {} }],
	["items[1]", { ...VILLAGE, items: [[1, 1, 1, 0], [1, 1, 1]] }],
	["items[0]", { ...VILLAGE, items: [[1, 1, 1, 0, 0]] }],
	["items[0]", { ...VILLAGE, items: [[1, null, 1, 0]] }],
	["kinds", { ...VILLAGE, kinds: [] }],
	["kinds.1", { ...VILLAGE, kinds: { 1: null } }],
	["kinds.1.name", kind({ name: 5 })],
	["kinds.1.image", kind({ image: undefined })],
	["kinds.1.unit", kind({ unit: 1 })],
	["kinds.1.width", kind({ width: "3" })],
	["kinds.1.height", kind({ height: null })],
	["kinds.1.velocity", kind({ velocity: undefined })],
])("wrong village data names %s", async (field, data) => {
	const { api, log } = setup(() => json(data));
	const error = await failure(api.loadVillage());
	expect(error.reason).toBe("badData");
	expect(error.message).toContain(`: ${field} is not `);
	expect(log).toEqual(["fetch"]);
});

test("infinite numbers and text that is not JSON are bad data", async () => {
	for (const text of [`{"level":1e999,"items":[],"kinds":{}}`, "<html>"]) {
		expect((await failure(setup(() => new Response(text)).api.loadVillage())).reason).toBe("badData");
	}
});

// ---- atlas ----

test("loads both kinds of atlas and encodes the name", async () => {
	const { api, urls } = setup((_, count) => json(count === 1 ? FRAMES : RIG));
	expect(await api.atlas("a b/ñ?#")).toEqual(FRAMES);
	expect(await api.atlas("r")).toEqual(RIG);
	expect(urls).toEqual(["atlas/a%20b%2F%C3%B1%3F%23.json", "atlas/r.json"]);
});

test("a missing atlas or one of another version is null, without a second attempt", async () => {
	for (const answer of [() => status(404), () => json({ version: 2 }), () => json({})]) {
		const { api, log } = setup(answer);
		expect(await api.atlas("a")).toBeNull();
		expect(log).toEqual(["fetch"]);
	}
});

test("variants can have empty places", async () => {
	const data = { ...FRAMES, variants: [[FRAMES.states[0], null]] };
	expect(await setup(() => json(data)).api.atlas("a")).toEqual(data);
});

test.each<[string, unknown]>([
	["the atlas", []],
	["kind", { ...FRAMES, kind: "other" }],
	["fps", { ...FRAMES, fps: 0 }],
	["fps", { ...RIG, fps: "30" }],
	["scale", { ...FRAMES, scale: undefined }],
	["pages", { ...FRAMES, pages: [1] }],
	["states", { ...FRAMES, states: undefined }],
	["states", { ...FRAMES, states: [] }],
	["states[0]", { ...FRAMES, states: [null] }],
	["states[0][1]", { ...FRAMES, states: [[null, [0, 0, 0, 5, 6, 0]]] }],
	["states[0][0]", { ...FRAMES, states: [[[1, 0, 0, 5, 6, 0, 0]]] }],	// there is no page 1
	["variants[0]", { ...FRAMES, variants: [5] }],
	["variants[0][0][0]", { ...FRAMES, variants: [[[7]]] }],
	["states[0][0]", { ...RIG, states: [[null]] }],
	["states[0][0]", { ...RIG, states: [[[0, -1]]] }],
	["groups", { ...RIG, groups: undefined }],
	["groups", { ...RIG, groups: [[0, 1]] }],	// the 4th animation needs a second group
	["groups[1]", { ...RIG, groups: [[0, 1], [1, 3]] }],
])("wrong atlas data names %s", async (field, data) => {
	const { api, log } = setup(() => json(data));
	const error = await failure(api.atlas("a"));
	expect(error.reason).toBe("badData");
	expect(error.message).toContain(`: ${field} is not `);
	expect(log).toEqual(["fetch"]);
});

// ---- page and vertices ----

test("pages are decoded premultiplied and never shared", async () => {
	const decode = vi.fn(async (_blob: Blob, _options: ImageBitmapOptions) => ({ close() {} }));
	vi.stubGlobal("createImageBitmap", decode);
	const { api, urls } = setup(() => new Response("picture"));
	const [a, b] = await Promise.all([api.page("a b_0.webp"), api.page("a b_0.webp")]);
	expect(a).not.toBe(b);
	expect(urls).toEqual(["atlas/a%20b_0.webp", "atlas/a%20b_0.webp"]);
	expect(await decode.mock.calls[0]![0].text()).toBe("picture");
	expect(decode.mock.calls[0]![1]).toEqual({ premultiplyAlpha: "premultiply" });
});

test("a picture that can not be decoded is bad data", async () => {
	vi.stubGlobal("createImageBitmap", async () => { throw new Error("no picture"); });
	const { api, log } = setup(() => new Response("x"));
	const error = await failure(api.page("a_0.webp"));
	expect(error.reason).toBe("badData");
	expect(error.message).toContain("no picture");
	expect(log).toEqual(["fetch"]);
});

test("unpacks vertices", async () => {
	const data = Uint8Array.from({ length: 224 }, (_, i) => i);
	const { api, urls } = setup(() => new Response(gzipSync(data)));
	const result = await api.vertices("r&1");
	expect(result).toBeInstanceOf(ArrayBuffer);
	expect(new Uint8Array(result)).toEqual(data);
	expect(urls).toEqual(["atlas/r%261.bin"]);
});

test("wrong vertices are bad data", async () => {
	const good = gzipSync(new Uint8Array(224));
	for (const data of [gzipSync(new Uint8Array(113)), good.subarray(0, good.length - 9), Buffer.from("not gzip")]) {
		const { api, log } = setup(() => new Response(new Uint8Array(data)));
		expect((await failure(api.vertices("r"))).reason).toBe("badData");
		expect(log).toEqual(["fetch"]);
	}
});

// ---- attempts, sharing and the queue ----

test.each(["atlas", "page", "vertices"] as const)("%s is tried 3 times, without onRetry", async method => {
	const { api, log } = setup((_, count) => [offline(), status(500), broken()][count - 1]!);
	expect((await failure(api[method]("a"))).reason).toBe("offline");
	expect(log).toEqual(["fetch", "wait 500", "fetch", "wait 1000", "fetch"]);
});

test("an atlas can arrive with the last attempt", async () => {
	expect(await setup((_, count) => count < 3 ? offline() : json(FRAMES)).api.atlas("a")).toEqual(FRAMES);
});

test.each(["page", "vertices"] as const)("a missing file for %s is bad data at once", async method => {
	const { api, log } = setup(() => status(404));
	expect((await failure(api[method]("a"))).reason).toBe("badData");
	expect(log).toEqual(["fetch"]);
});

test("shares requests in progress, but forgets them when they are done", async () => {
	const { api, urls } = setup(url => url.includes("village") ? json(VILLAGE) : url.endsWith(".bin") ? new Response(gzipSync(new Uint8Array(112))) : json(FRAMES));
	for (const load of [() => api.loadVillage(), () => api.atlas("a"), () => api.vertices("a")]) {
		urls.length = 0;
		const [a, b] = await Promise.all([load(), load()]);
		expect(a).toBe(b);
		expect(urls).toHaveLength(1);
		expect(await load()).not.toBe(a);
		expect(urls).toHaveLength(2);
	}
});

test("a failed request is forgotten too", async () => {
	const { api } = setup((_, count) => count === 1 ? new Response("{") : json(FRAMES));
	const results = await Promise.allSettled([api.atlas("a"), api.atlas("a")]);
	expect(results.map(result => result.status)).toEqual(["rejected", "rejected"]);
	expect(await api.atlas("a")).toEqual(FRAMES);
});

test("at most 8 assets at the same time, the others in order, failures free their place", async () => {
	const open: { url: string; answer: (response: Response) => void; fail: (error: Error) => void }[] = [];
	const { api, urls } = setup(url => url === "village.json" ? json(VILLAGE)
		: new Promise((answer, fail) => open.push({ url, answer, fail })), { wait: () => new Promise(() => {}) });
	const names = Array.from({ length: 12 }, (_, i) => `n${i}`);
	const results = names.map(name => api.atlas(name).catch((error: unknown) => error));
	await settle();
	expect(urls).toEqual(names.slice(0, 8).map(name => `atlas/${name}.json`));

	await api.loadVillage();	// does not wait for assets

	open[3]!.fail(offline());	// waits for its next attempt without a place
	open[0]!.answer(status(404));
	open[1]!.answer(new Response("{"));
	await settle();
	expect(open.map(({ url }) => url)).toEqual(names.slice(0, 11).map(name => `atlas/${name}.json`));
	expect(await results[0]).toBeNull();
	expect(await results[1]).toBeInstanceOf(NetError);

	open[2]!.answer(json(FRAMES));
	await settle();
	expect(open).toHaveLength(12);
});

test("all places are free again after many failures", async () => {
	let active = 0, most = 0;
	const { api } = setup(async () => {
		most = Math.max(most, ++active);
		await settle();
		active--;
		throw offline();
	});
	for (let round = 0; round < 2; round++) {
		await Promise.all(Array.from({ length: 20 }, (_, i) => failure(api.atlas(`${i}`))));
		expect(most).toBe(8);
		most = 0;
	}
});

// ---- without options ----

test("uses the global fetch with the right this, and real waits", async () => {
	vi.useFakeTimers();
	let calls = 0;
	vi.stubGlobal("fetch", async function (this: unknown) {
		if (this !== undefined && this !== globalThis) throw new Error("Illegal invocation");
		if (++calls === 1) throw offline();
		return json(VILLAGE);
	});
	const loading = createApi().loadVillage();
	await vi.advanceTimersByTimeAsync(499);
	expect(calls).toBe(1);
	await vi.advanceTimersByTimeAsync(1);
	expect(await loading).toEqual(VILLAGE);
	expect(calls).toBe(2);
});

test("a given fetch is not called as a method of the options", async () => {
	const { api } = setup(offline, {
		fetch: async function (this: unknown) {
			expect(this).toBeUndefined();
			return json(VILLAGE);
		},
	});
	expect(await api.loadVillage()).toEqual(VILLAGE);
});

// ---- real files ----

const folder = resolve(import.meta.dirname, "../../atlas");
const real = existsSync(folder) ? readdirSync(folder).filter(file => file.endsWith(".json") && file !== "report.json") : [];

test.skipIf(!real.length)("accepts the atlases of convert.py", async () => {
	const { api } = setup(url => new Response(new Uint8Array(readFileSync(join(folder, decodeURIComponent(url.slice("atlas/".length)))))));
	let rigs = 0;
	for (const file of real) {
		const name = file.slice(0, -".json".length);
		const data = await api.atlas(name);
		if (data?.kind !== "rig" || rigs++ >= 3) continue;	// a few are enough, they are large
		const parts = Math.max(...data.states.flat().map(([first, count]) => first + count));
		expect((await api.vertices(name)).byteLength, name).toBe(parts * 112);
	}
});
