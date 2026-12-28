// players, open, catalog and thumbnail
import { afterEach, expect, test, vi } from "vitest";
import type { Activity, Nest } from "../../src/game/types.ts";
import { checkVillage } from "../../src/net/check.ts";
import { ACTIVITY, broken, change, failure, fieldName, GOAL, json, KIND, NEST, offline, OPENED, setup, status, VILLAGE, WRONG_STATUS } from "./helpers.ts";

const PLAYERS = { players: [{ id: "p1", name: "Ana", level: 7, sandbox: false }, { id: "p2", name: "", level: 1, sandbox: true }] };
const CATALOG = { limitedDays: 2, entries: [
	{ kind: { id: 1, ...KIND }, price: { resource: "wood", amount: 50 }, level: 3, shelf: "buildings", group: "houses", isNew: false, xp: 3,
		info: { text: "a", facts: [{ fact: "life", value: 5 }], trains: { kind: 3, facts: [{ fact: "attack", value: 4 }] }, note: "" }, left: null },
	{ kind: { id: 2, ...KIND, sell: null, collect: null, accepts: null, trains: null, upgrade: null, window: null }, price: { resource: "cash", amount: 1 }, level: 1, shelf: "buildings", group: "houses", isNew: false, xp: 3,
		info: { text: "a", facts: [{ fact: "life", value: 5 }], trains: { kind: 3, facts: [{ fact: "attack", value: 4 }] }, note: "" }, left: 0 },
], packs: [
	{ id: 1, name: "Box", text: "Surprise", image: "box.jpg", price: { resource: "cash", amount: 9 }, level: 5, left: 3, discounts: [{ count: 5, percent: 10 }], units: [{ kind: 3, chance: 0.5 }] },
	{ id: 2, name: "", text: "", image: null, price: { resource: "gold", amount: 9 }, level: 1, left: null, discounts: [], units: [] },
], offers: [
	{ id: 1, price: { resource: "cash", amount: 20 }, rewards: [{ kind: 3, count: 2 }, { resource: "mana", amount: 5 }], choices: [[3, 4], [4]], surprise: [{ kind: 4, chance: 50 }] },
	{ id: 2, price: { resource: "cash", amount: 20 }, rewards: [], choices: [], surprise: [] },
], kinds: { 3: KIND, 4: { ...KIND, accepts: [3, 4], window: "mixer" } } };
const ATTEMPTS = ["fetch", ...[500, 1000, 2000, 4000, 5000, 5000, 5000].flatMap((time, i) => [`wait ${time}`, `retry ${i + 1}`, "fetch"])];

const LOADERS = [
	{ name: "players", good: PLAYERS, result: PLAYERS.players, url: "api/players" },
	{ name: "open", good: OPENED, result: VILLAGE, url: "api/open" },
	{ name: "catalog", good: CATALOG, result: CATALOG, url: "api/catalog?player=&town=0" },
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
	expect(calls.map(({ body }) => body)).toEqual([{ player: "p1", town: 0 }, { player: "", town: 0 }]);
	expect(calls[0]!.init).toMatchObject({ method: "POST", headers: { "Content-Type": "application/json" } });
});

test("the catalog is for the player that is open", async () => {
	const { api, urls } = setup(url => url === "api/open" ? json(change(OPENED, "village.player.id", "a&b")) : json(CATALOG));
	await api.open();
	await api.catalog();
	expect(urls[1]).toBe("api/catalog?player=a%26b&town=0");
});

test("thumbnails and pictures are encoded", () => {
	expect(setup(offline).api.picture("a b/ñ?.png")).toBe("api/pictures/a%20b%2F%C3%B1%3F.png");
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
		expect([...urls, api.thumbnail("a"), api.picture("a.png")]).toEqual(
			["api/players", "api/open", "api/catalog?player=p1&town=0", "atlas/a.json", "api/command", "api/thumbs/a.jpg", "api/pictures/a.png"].map(path => `http://host/app/${path}`));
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

const WRONG: [typeof LOADERS[number]["name"], unknown, string, unknown][] = [
	["players", PLAYERS, "players", {}],
	["players", PLAYERS, "players.1", null],
	["players", PLAYERS, "players.0.id", 1],
	["players", PLAYERS, "players.0.name", null],
	["players", PLAYERS, "players.1.level", "1"],
	["open", OPENED, "session", undefined],
	["open", OPENED, "session", ""],
	["open", OPENED, "village", []],
	...([
		["houses", null], ["houses.shop", {}], ["houses.graveyard", null], ["houses.graveyard.units.0.potions", "1"], ["houses.altar.0.price", null], ["houses.time.0.owned", null],
		["houses.themes.list.0.price", undefined], ["houses.recruits.prizes.0.open", 1], ["houses.allies.resource", "mana"], ["houses.table.rewards.0.reward", undefined],
		["houses.riders.training", undefined], ["houses.taming.result", undefined], ["houses.temple.steps.0.offer", null], ["darts", undefined], ["darts.shot.0.prize", null], ["terrain", null], ["towns.list.0.name", undefined],
		["player", null], ["player.id", 5], ["player.name", undefined], ["readOnly", undefined], ["time", null],
		...WRONG_STATUS,
		["items", {}], ["items.1", [1, 1, 1, 0]],
		["items.0.kind", "1"], ["items.0.x", null], ["items.0.y", undefined], ["items.0.orientation", undefined], ["items.0.ready", undefined], ["items.0.own", null], ["items.0.activity", undefined],
		["items.0.activity.inside", null], ["items.0.activity.inside.1", "1"], ["items.0.activity.capacity", null], ["items.0.activity.amount", undefined],
		["items.0.activity.hours", undefined], ["items.0.activity.hours.0", 1], ["items.0.activity.hours.0.choice", null],
		["items.0.activity.hours.0.seconds", "1"], ["items.0.activity.hours.0.amount", undefined], ["items.0.activity.helpers", undefined],
		["items.0.activity.helpers.names", null], ["items.0.activity.helpers.names.0", 5], ["items.0.activity.helpers.hired", null],
		["items.0.activity.helpers.price", null], ["items.0.activity.training", undefined], ["items.0.activity.training.kind", "1"], ["items.0.activity.training.kind", undefined],
		["items.0.activity.training.limit", null], ["items.0.activity.started", undefined], ["items.0.activity.mix", undefined], ["items.0.activity.mix.amount", null],
		["items.0.activity.training.count", null], ["items.0.activity.training.started", null], ["items.0.activity.training.ready", null],
		["items.0.activity.training.speedUp", null], ["items.0.activity.training.speedUp.amount", null],
		["items.1.ready", "5"], ["kinds", []], ["kinds.1", null], ["kinds.1.name", 5], ["kinds.1.image", undefined], ["kinds.1.unit", 1],
		["kinds.1.width", "3"], ["kinds.1.height", null], ["kinds.1.orientations", undefined], ["kinds.1.velocity", undefined],
		["kinds.1.life", undefined], ["kinds.1.attack", "0"], ["kinds.1.sell", undefined], ["kinds.1.sell.resource", "xp"],
		["kinds.1.sell.amount", null], ["kinds.1.collect", undefined], ["kinds.1.collect.resource", "toString"],
		["kinds.1.collect.amount", "1"], ["kinds.1.collect.seconds", undefined],
		["kinds.1.accepts", undefined], ["kinds.1.accepts", "all"], ["kinds.1.accepts", ["3"]], ["kinds.1.animal", undefined], ["kinds.1.trains", undefined], ["kinds.1.upgrade", undefined],
		["kinds.1.upgrade.kind", null], ["kinds.1.upgrade.name", null], ["kinds.1.upgrade.price", null], ["kinds.1.upgrade.level", "2"],
		["kinds.1.worker", null], ["kinds.1.harvest", undefined], ["kinds.1.window", undefined], ["kinds.1.window", "shop"],
	] as (readonly [string, unknown])[]).map(([path, value]) => ["open", OPENED, `village.${path}`, value] as ["open", unknown, string, unknown]),
	["catalog", CATALOG, "entries", undefined],
	["catalog", CATALOG, "entries.1", 5],
	["catalog", CATALOG, "entries.0.kind", null],
	["catalog", CATALOG, "entries.0.kind.id", "1"],
	["catalog", CATALOG, "entries.0.kind.image", null],
	["catalog", CATALOG, "entries.0.price", null],
	["catalog", CATALOG, "entries.0.price.resource", "xp"],
	["catalog", CATALOG, "entries.0.price.amount", undefined],
	["catalog", CATALOG, "entries.0.level", null],
	["catalog", CATALOG, "limitedDays", undefined],
	["catalog", CATALOG, "entries.0.shelf", "walls"],
	["catalog", CATALOG, "entries.0.group", "units"],
	["catalog", CATALOG, "entries.0.isNew", 1],
	["catalog", CATALOG, "entries.0.info", null],
	["catalog", CATALOG, "entries.0.info.note", null],
	["catalog", CATALOG, "entries.0.info.facts.0.fact", "luck"],
	["catalog", CATALOG, "entries.0.info.trains.facts.0.value", "4"],
	["catalog", CATALOG, "entries.0.left", undefined],
	...([
		["packs", undefined], ["packs.0", null], ["packs.0.id", "1"], ["packs.0.name", null], ["packs.0.text", undefined], ["packs.0.image", undefined],
		["packs.0.price", null], ["packs.0.level", null], ["packs.0.left", undefined], ["packs.0.discounts", null], ["packs.0.discounts.0", 5],
		["packs.0.discounts.0.count", null], ["packs.0.discounts.0.percent", "10"], ["packs.0.units", undefined], ["packs.0.units.0.kind", null],
		["packs.0.units.0.chance", undefined], ["offers", {}], ["offers.0", null], ["offers.0.id", null], ["offers.0.price.resource", "mana"],
		["offers.0.rewards", null], ["offers.0.rewards.0.count", null], ["offers.0.rewards.1.resource", "luck"], ["offers.0.choices", undefined],
		["offers.0.choices.1", 4], ["offers.0.choices.0.1", "4"], ["offers.0.surprise", null], ["offers.0.surprise.0.chance", null],
		["kinds", undefined], ["kinds.3.image", null],
	] as [string, unknown][]).map(([path, value]) => ["catalog", CATALOG, path, value] as ["catalog", unknown, string, unknown]),
];
test.each(WRONG.map(([name, good, path, value]) => [name, path, value, good] as const))("%s: a wrong %s is named (%j)", async (name, path, value, good) => {
	const { api, log } = setup(() => json(change(good, path, value)));
	const error = await failure(api[name]());
	expect(error.reason).toBe("badData");
	const field = path === "village" ? "the village" : fieldName(path.replace(/^village\./, ""));
	expect(error.message).toContain(`: ${Array.isArray(value) && path.endsWith("accepts") ? `${field}[0]` : field} is not `);
	expect(log).toEqual(["fetch"]);
});

test.each(LOADERS)("$name: an answer that is not an object is bad data", async ({ name }) => {
	for (const data of [null, [], 5]) {
		expect((await failure(setup(() => json(data)).api[name]())).message).toContain(": the answer is not an object");
	}
});

test("unknown extra fields, the highest level and empty lists are fine", async () => {
	const village = { ...VILLAGE, nextLevel: null, items: [], land: [], kinds: {}, training: {}, storage: [], unitStorage: null, landOffer: null, market: null, goals: [], daily: null, forge: null, survival: null, dragons: null, monsters: null, weather: "rain" };
	expect(await setup(() => json({ ...OPENED, village, extra: 1 })).api.open()).toEqual(village);
});

test("a read-only village needs no player and no session", async () => {
	const village = { ...VILLAGE, readOnly: true, player: null };
	expect(await setup(() => json({ village })).api.open()).toEqual(village);
});

test("everything that can be null in an activity, the market, a goal and a nest", async () => {
	const activity: Activity = { inside: [], capacity: 0, hours: null, amount: null, started: null, mix: null, result: null, helpers: null, training: null };
	const surprise: Activity = { ...ACTIVITY, training: { ...ACTIVITY.training!, kind: null } };
	const nest: Nest = { ...NEST, kind: null, activate: null, ready: null, skip: null };
	const village = {
		...VILLAGE, items: [{ ...VILLAGE.items[0], activity }, { ...VILLAGE.items[0], activity: surprise }], market: { ...VILLAGE.market, left: null, until: null },
		goals: [{ ...GOAL, image: null, person: null, reward: null, skip: null, watch: null }], dragons: nest, monsters: nest, unitStorage: { ...VILLAGE.unitStorage, enlarge: null },
	};
	expect(await setup(() => json({ ...OPENED, village })).api.open()).toEqual(village);
});

test("unknown kinds are allowed and reported in one warning, those of items are not reported", async () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const stored = (kind: number) => ({ kind, count: 1, sell: null });
	const village = {
		...VILLAGE,
		items: [{ ...VILLAGE.items[1], activity: { ...ACTIVITY, inside: [1, 51, 51], training: { ...ACTIVITY.training, kind: 52 } } }],
		training: { ...VILLAGE.training, 53: VILLAGE.training[1] },
		storage: [stored(54), stored(51)],
		unitStorage: { units: [stored(55)], capacity: 1, enlarge: null },
		daily: { days: [[{ kind: 56, count: 1 }, { resource: "xp", amount: 1 }]], today: 0, ready: false },
		dragons: { ...NEST, kind: 57 }, monsters: { ...NEST, kind: 58 },
	};
	expect(await setup(() => json({ ...OPENED, village })).api.open()).toEqual(village);
	expect(warn).toHaveBeenCalledTimes(1);
	expect(warn.mock.calls[0]![0].match(/\d+/g).sort()).toEqual(["51", "52", "53", "54", "55", "56", "57", "58"]);
	warn.mockClear();
	await setup(() => json(OPENED)).api.open();	// has an item of the unknown kind 99
	expect(warn).not.toHaveBeenCalled();
	warn.mockRestore();
});

test("unknown kinds of the catalog are reported once, not whenever the shop is opened", async () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const { api } = setup(() => json({ ...CATALOG, kinds: {} }));
	for (let i = 0; i < 2; i++) expect(await api.catalog()).toEqual({ ...CATALOG, kinds: {} });
	expect(warn).toHaveBeenCalledTimes(1);
	expect(warn.mock.calls[0]![0]).toContain(": 3, 4");
	warn.mockRestore();
});

test("a large village is checked in less than 20 ms", () => {
	const kinds = Object.fromEntries(Array.from({ length: 300 }, (_, id) => [id, KIND]));
	const text = JSON.stringify({
		...VILLAGE,
		kinds,
		items: Array.from({ length: 1000 }, (_, i) => ({ ...VILLAGE.items[0], kind: i % 300 })),
		goals: Array(30).fill(GOAL),
		storage: Array.from({ length: 300 }, (_, kind) => ({ kind, count: 1, sell: KIND.sell })),
	});
	const times = Array.from({ length: 5 }, () => {
		const data: unknown = JSON.parse(text), begun = performance.now();
		checkVillage(data);
		return performance.now() - begun;
	});
	expect(Math.min(...times)).toBeLessThan(20);	// the best one: other programs can disturb the rest
});
