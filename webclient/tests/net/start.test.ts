// players, open, catalog and thumbnail
import { afterEach, expect, test, vi } from "vitest";
import { broken, change, failure, json, KIND, offline, OPENED, setup, status, VILLAGE } from "./helpers.ts";

const PLAYERS = { players: [{ id: "p1", name: "Ana", level: 7 }, { id: "p2", name: "", level: 1 }] };
const CATALOG = { entries: [
	{ kind: { id: 1, ...KIND }, price: { resource: "wood", amount: 50 }, level: 3, category: "houses", left: null },
	{ kind: { id: 2, ...KIND, sell: null, collect: null }, price: { resource: "cash", amount: 1 }, level: 1, category: "other", left: 0 },
] };
const ATTEMPTS = ["fetch", ...[500, 1000, 2000, 4000, 5000, 5000, 5000].flatMap((time, i) => [`wait ${time}`, `retry ${i + 1}`, "fetch"])];

const LOADERS = [
	{ name: "players", good: PLAYERS, result: PLAYERS.players, url: "api/players" },
	{ name: "open", good: OPENED, result: VILLAGE, url: "api/open" },
	{ name: "catalog", good: CATALOG, result: CATALOG.entries, url: "api/catalog?player=" },
] as const;

afterEach(() => { vi.useRealTimers(); });

test.each(LOADERS)("$name returns the checked data", async ({ name, good, result, url }) => {
	const { api, urls, log } = setup(() => json(good));
	expect(await api[name]()).toEqual(result);
	expect(urls).toEqual([url]);
	expect(log).toEqual(["fetch"]);
});

test("open sends the player as JSON, nothing means the newest", async () => {
	const { api, calls } = setup(() => json(OPENED));
	await api.open("p1");
	await api.open();
	expect(calls.map(({ body }) => body)).toEqual([{ player: "p1" }, { player: "" }]);
	expect(calls[0]!.init).toMatchObject({ method: "POST", headers: { "Content-Type": "application/json" } });
});

test("the catalog is for the player that is open", async () => {
	const { api, urls } = setup(url => url === "api/open" ? json(change(OPENED, "village.player.id", "a&b")) : json(CATALOG));
	await api.open();
	await api.catalog();
	expect(urls[1]).toBe("api/catalog?player=a%26b");
});

test("thumbnails are encoded", () => {
	expect(setup(offline).api.thumbnail("a b/ñ?")).toBe("api/thumbs/a%20b%2F%C3%B1%3F.jpg");
});

test("base is used everywhere, with or without a slash at the end", async () => {
	for (const base of ["http://host/app", "http://host/app/"]) {
		const { api, urls } = setup(url => url.endsWith("open") ? json(OPENED) : url.endsWith("players") ? json(PLAYERS) : url.includes("catalog") ? json(CATALOG) : status(404), { base });
		await api.players();
		await api.open();
		await api.catalog();
		await api.atlas("a");
		vi.spyOn(console, "warn").mockImplementationOnce(() => {});
		await api.send({ type: "collect", item: { kind: 1, x: 1, y: 1 } });
		expect([...urls, api.thumbnail("a")]).toEqual(
			["api/players", "api/open", "api/catalog?player=p1", "atlas/a.json", "api/command", "api/thumbs/a.jpg"].map(path => `http://host/app/${path}`));
	}
});

test.each(["players", "open"] as const)("%s tries 8 times to reach the server", async name => {
	const { api, log } = setup((_, count) => count % 2 ? offline() : status(503));
	expect((await failure(api[name]())).reason).toBe("offline");
	expect(log).toEqual(ATTEMPTS);
});

test("the catalog is tried 3 times, without onRetry", async () => {
	const { api, log } = setup((_, count) => [offline(), status(500), broken()][count - 1]!);
	expect((await failure(api.catalog())).reason).toBe("offline");
	expect(log).toEqual(["fetch", "wait 500", "fetch", "wait 1000", "fetch"]);
});

test.each(LOADERS)("$name continues when the server is back", async ({ name, good, result }) => {
	const { api, urls } = setup((_, count) => [offline(), broken()][count - 1] ?? json(good));
	expect(await api[name]()).toEqual(result);
	expect(urls).toHaveLength(3);
});

test.each(LOADERS)("$name gives up an attempt after 15 s, also while the body is loading", async ({ name, good, result }) => {
	vi.useFakeTimers();
	const { api, calls } = setup((_, count) =>
		count === 1 ? new Promise(() => {}) : count === 2 ? new Response(new ReadableStream()) : json(good));
	const loading = api[name]();
	await vi.advanceTimersByTimeAsync(14_999);
	expect(calls).toHaveLength(1);
	expect(calls[0]!.init!.signal!.aborted).toBe(false);
	await vi.advanceTimersByTimeAsync(1);
	expect(calls[0]!.init!.signal!.aborted).toBe(true);
	expect(calls).toHaveLength(2);
	await vi.advanceTimersByTimeAsync(15_000);
	expect(await loading).toEqual(result);
	expect(calls).toHaveLength(3);
	expect(vi.getTimerCount()).toBe(0);
});

test.each(LOADERS)("$name: 404 is noVillage and 403 badData, at once", async ({ name }) => {
	for (const [code, reason] of [[404, "noVillage"], [403, "badData"]] as const) {
		const { api, log } = setup(() => status(code));
		expect((await failure(api[name]())).reason).toBe(reason);
		expect(log).toEqual(["fetch"]);
	}
});

test.each(LOADERS)("$name: infinite numbers and text that is not JSON are bad data", async ({ name, good }) => {
	for (const text of [JSON.stringify(good).replace(/"level":\d+/, `"level":1e999`), "<html>", ""]) {
		const { api, log } = setup(() => new Response(text));
		expect((await failure(api[name]())).reason).toBe("badData");
		expect(log).toEqual(["fetch"]);
	}
});

test.each<[typeof LOADERS[number]["name"], unknown, string, unknown]>([
	["players", PLAYERS, "players", {}],
	["players", PLAYERS, "players.1", null],
	["players", PLAYERS, "players.0.id", 1],
	["players", PLAYERS, "players.0.name", null],
	["players", PLAYERS, "players.1.level", "1"],
	["open", OPENED, "session", undefined],
	["open", OPENED, "session", ""],
	["open", OPENED, "village", []],
	...([
		["player", null], ["player.id", 5], ["player.name", undefined], ["readOnly", undefined], ["time", null], ["level", "7"], ["xp", null],
		["nextLevel", undefined], ["levelStart", null], ["resources", []], ["resources.gold", "1"], ["resources.wood", null], ["resources.stone", undefined],
		["resources.food", undefined], ["resources.cash", undefined], ["land", undefined], ["land.0", [0, 0, 1, 1]], ["land.0.x", null],
		["land.0.y", "0"], ["land.0.width", undefined], ["land.0.height", undefined], ["items", {}], ["items.1", [1, 1, 1, 0]],
		["items.0.kind", "1"], ["items.0.x", null], ["items.0.y", undefined], ["items.0.orientation", undefined], ["items.0.ready", undefined], ["items.0.own", null],
		["items.1.ready", "5"], ["kinds", []], ["kinds.1", null], ["kinds.1.name", 5], ["kinds.1.image", undefined], ["kinds.1.unit", 1],
		["kinds.1.width", "3"], ["kinds.1.height", null], ["kinds.1.orientations", undefined], ["kinds.1.velocity", undefined],
		["kinds.1.life", undefined], ["kinds.1.attack", "0"], ["kinds.1.sell", undefined], ["kinds.1.sell.resource", "xp"],
		["kinds.1.sell.amount", null], ["kinds.1.collect", undefined], ["kinds.1.collect.resource", "toString"],
		["kinds.1.collect.amount", "1"], ["kinds.1.collect.seconds", undefined],
	] as const).map(([path, value]) => ["open", OPENED, `village.${path}`, value] as ["open", unknown, string, unknown]),
	["catalog", CATALOG, "entries", undefined],
	["catalog", CATALOG, "entries.1", 5],
	["catalog", CATALOG, "entries.0.kind", null],
	["catalog", CATALOG, "entries.0.kind.id", "1"],
	["catalog", CATALOG, "entries.0.kind.image", null],
	["catalog", CATALOG, "entries.0.price", null],
	["catalog", CATALOG, "entries.0.price.resource", "xp"],
	["catalog", CATALOG, "entries.0.price.amount", undefined],
	["catalog", CATALOG, "entries.0.level", null],
	["catalog", CATALOG, "entries.0.category", "units"],
	["catalog", CATALOG, "entries.0.left", undefined],
])("%s: wrong data is named (%#: %3$s)", async (name, good, path, value) => {
	const { api, log } = setup(() => json(change(good, path, value)));
	const error = await failure(api[name]());
	expect(error.reason).toBe("badData");
	const field = path === "village" ? "the village" : path.replace(/^village\./, "").replace(/(land|items|players|entries)\.(\d)/, "$1[$2]");
	expect(error.message).toContain(`: ${field} is not `);
	expect(log).toEqual(["fetch"]);
});

test.each(LOADERS)("$name: an answer that is not an object is bad data", async ({ name }) => {
	for (const data of [null, [], 5]) {
		expect((await failure(setup(() => json(data)).api[name]())).message).toContain(": the answer is not an object");
	}
});

test("unknown extra fields, the highest level and empty lists are fine", async () => {
	const village = { ...VILLAGE, nextLevel: null, items: [], land: [], kinds: {}, weather: "rain" };
	expect(await setup(() => json({ ...OPENED, village, extra: 1 })).api.open()).toEqual(village);
});

test("a read-only village needs no player and no session", async () => {
	const village = { ...VILLAGE, readOnly: true, player: null };
	expect(await setup(() => json({ village })).api.open()).toEqual(village);
});
