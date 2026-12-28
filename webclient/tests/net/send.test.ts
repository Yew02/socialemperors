import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Command, CommandResult } from "../../src/game/types.ts";
import type { ApiOptions } from "../../src/net/types.ts";
import { ACTIVITY, broken, change, failure, fieldName, GOAL, json, KIND, offline, OPENED, settle, setup, STATUS, status, VILLAGE, WRONG_GOAL, WRONG_STATUS } from "./helpers.ts";

const collect = (x: number): Command => ({ type: "collect", item: { kind: 1, x, y: 1 } });
const DONE: CommandResult = {
	ok: true, time: 1001, status: STATUS, kinds: { 5: KIND },
	levels: [{ level: 8, name: "Baron", reward: { resource: "cash", amount: 1 }, unlocked: [1, 5] }, { level: 9, name: "Count", reward: null, unlocked: [] }],
	goals: [GOAL], got: [{ resource: "potions", amount: 1 }, { kind: 1, count: 2 }],
	drops: [{ item: { kind: 5, x: 1, y: 1 }, gold: 5, xp: 2, piece: { collection: 6, place: 1, name: "Horn", of: "Hunt", owned: 1, count: 5 } }, { item: { kind: 5, x: 1, y: 1 }, gold: 5, xp: 0, piece: null }],
	changes: [
		{ type: "added", item: { kind: 5, x: 1, y: 1, orientation: 0, ready: null, own: true, enemy: false, activity: null } },
		{ type: "removed", item: { kind: 1, x: 2, y: 2 } },
		{ type: "changed", from: { kind: 1, x: 3, y: 3 }, item: { kind: 1, x: 4, y: 4, orientation: 1, ready: 1100, own: true, enemy: false, activity: ACTIVITY } },
	],
};
const OFFLINE = { ok: false, time: null, reason: "offline" };
const TAKEN = { ok: false, time: 1002, reason: "takenOver" };

const error = vi.spyOn(console, "error"), warn = vi.spyOn(console, "warn");
beforeEach(() => {
	error.mockReset().mockImplementation(() => {});
	warn.mockReset().mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); });

type Answer = Response | Error | Promise<Response>;

/** Opens get the tokens s1, s2, ... `answer` is only for commands. */
async function opened(answer: (count: number) => Answer, options?: ApiOptions) {
	let opens = 0, commands = 0;
	const server = setup(url => url === "api/open" ? json({ ...OPENED, session: `s${++opens}` }) : answer(++commands), options);
	await server.api.open();
	return { ...server, sent: () => server.calls.filter(({ url }) => url === "api/command") };
}

/** Commands stay unanswered until answer() is called. */
async function manual() {
	const open: ((response: Response) => void)[] = [];
	return { ...await opened(() => new Promise(done => open.push(done))), answer: (index: number, response: Response) => open[index]!(response) };
}

test("sends player, session and command as JSON", async () => {
	const { api, sent } = await opened(() => json(DONE));
	const { send } = api;	// main.ts passes it on like this
	expect(await send(collect(1))).toEqual(DONE);
	expect(sent()).toHaveLength(1);
	expect(sent()[0]!.body).toEqual({ player: "p1", session: "s1", number: 1, command: collect(1) });
	expect(sent()[0]!.init).toMatchObject({ method: "POST", headers: { "Content-Type": "application/json" } });
});

test("one after the other in the order of the calls", async () => {
	const { api, sent, answer } = await manual();
	const done: number[] = [];
	const results = [1, 2, 3].map(x => api.send(collect(x)).then(result => { done.push(x); return result; }));
	for (let i = 0; i < 3; i++) {
		await settle();
		expect(sent().map(({ body }) => body.command.item.x)).toEqual([1, 2, 3].slice(0, i + 1));
		expect(done).toEqual([1, 2, 3].slice(0, i));
		answer(i, json({ ...DONE, time: i }));
	}
	expect((await Promise.all(results)).map(({ time }) => time)).toEqual([0, 1, 2]);
});

test("a normal refusal is passed on and does not stop the next command", async () => {
	const refusal = { ok: false, time: 1001, reason: "notEnough", resource: "wood" };
	const { api, sent } = await opened(count => json(count === 1 ? refusal : DONE));
	expect(await Promise.all([api.send(collect(1)), api.send(collect(2))])).toEqual([refusal, DONE]);
	expect(sent()).toHaveLength(2);
});

test.each(["population", "full"])("%s is a known reason", async reason => {
	const { api } = await opened(() => json({ ok: false, time: 1, reason }));
	expect(await api.send(collect(1))).toEqual({ ok: false, time: 1, reason });
	expect(warn).not.toHaveBeenCalled();
});

test("kinds of the village and of earlier results are known, others are reported once", async () => {
	const unlocks = (...unlocked: number[]) => ({ ...DONE, kinds: {}, levels: [{ level: 8, name: "", reward: null, unlocked }] });
	const answers = [DONE, unlocks(1, 5), unlocks(77, 78), { ...DONE, got: [{ kind: 77, count: 1 }] }, { ...DONE, got: [{ kind: 79, count: 1 }] }];
	const { api } = await opened(count => json(answers[count - 1]));
	for (const [i, warnings] of [0, 0, 1, 1, 2].entries()) {
		expect(await api.send(collect(i))).toEqual(answers[i]);
		expect(warn).toHaveBeenCalledTimes(warnings);
	}
	expect(warn.mock.calls[0]![0]).toContain("77, 78");
});

test("an unknown reason becomes notAllowed", async () => {
	for (const reason of ["tooHot", "offline"]) {	// the server can not know that it is offline
		const { api } = await opened(count => json(count === 1 ? { ok: false, time: 1, reason } : DONE));
		expect(await api.send(collect(1))).toEqual({ ok: false, time: 1, reason: "notAllowed" });
		expect(warn.mock.lastCall![0]).toContain(reason);
		expect(await api.send(collect(2))).toEqual(DONE);
	}
});

test("commands are numbered, starting again after open and not counting a 400", async () => {
	const { api, sent } = await opened(count => count === 2 ? new Response("", { status: 400 }) : json(count === 1 ? { ok: false, time: 5, reason: "notReady" } : DONE));
	for (let x = 1; x <= 3; x++) await api.send(collect(x));
	await api.open();
	await api.send(collect(4));
	expect(sent().map(({ body }) => body.number)).toEqual([1, 2, 2, 1]);
});

test("400 is reported and only refuses this command", async () => {
	const { api, sent } = await opened(count => count === 1 ? new Response("no kind", { status: 400 }) : count === 2 ? new Response(broken().body, { status: 400 }) : json(DONE));
	for (const x of [1, 2]) expect(await api.send(collect(x))).toEqual({ ok: false, time: null, reason: "notAllowed" });
	expect(error).toHaveBeenCalledTimes(2);
	expect(error.mock.calls[0]).toContain("no kind");
	expect(await api.send(collect(3))).toEqual(DONE);
	expect(sent()).toHaveLength(3);
});

test("before open and in a read-only village nothing is sent", async () => {
	const { api, urls } = setup(() => json({ village: { ...VILLAGE, readOnly: true } }));
	const refusal = { ok: false, time: null, reason: "readOnly" };
	expect(await api.send(collect(1))).toEqual(refusal);
	await api.open();
	expect(await api.send(collect(1))).toEqual(refusal);
	expect(urls).toEqual(["api/open"]);
});

// ---- never twice ----

test.each<[string, () => Answer]>([
	["no answer", offline],
	["a broken body", broken],
	["500", () => status(500)],
	["503", () => status(503)],
	["404", () => status(404)],
	["an empty answer", () => new Response("")],
	["not JSON", () => new Response("<html>")],
	["wrong data", () => json({ ok: true })],
])("%s: offline for this, waiting and later commands, with one request", async (_, answer) => {
	const { api, sent, log } = await opened(answer);
	expect(await Promise.all([1, 2, 3].map(x => api.send(collect(x))))).toEqual([OFFLINE, OFFLINE, OFFLINE]);
	expect(await api.send(collect(4))).toEqual(OFFLINE);
	await settle();
	expect(sent()).toHaveLength(1);
	expect(log).toEqual(["fetch", "fetch"]);	// open and the command, no waits
});

test("no answer for 15 s is offline, a late one changes nothing", async () => {
	vi.useFakeTimers();
	const { api, sent, answer } = await manual();
	const results = Promise.all([api.send(collect(1)), api.send(collect(2))]);
	await vi.advanceTimersByTimeAsync(14_999);
	expect(sent()[0]!.init!.signal!.aborted).toBe(false);
	await vi.advanceTimersByTimeAsync(1);
	expect(sent()[0]!.init!.signal!.aborted).toBe(true);
	expect(await results).toEqual([OFFLINE, OFFLINE]);
	answer(0, json(DONE));
	await vi.advanceTimersByTimeAsync(60_000);
	expect(await api.send(collect(3))).toEqual(OFFLINE);
	expect(sent()).toHaveLength(1);
});

test("a body that never ends is offline too", async () => {
	vi.useFakeTimers();
	const { api, sent } = await opened(() => new Response(new ReadableStream()));
	const result = api.send(collect(1));
	await vi.advanceTimersByTimeAsync(15_000);
	expect(await result).toEqual(OFFLINE);
	expect(sent()).toHaveLength(1);
});

test("the 15 s start when a command is sent, not while it waits", async () => {
	vi.useFakeTimers();
	const { api, answer } = await manual();
	const results = Promise.all([api.send(collect(1)), api.send(collect(2))]);
	await vi.advanceTimersByTimeAsync(10_000);
	answer(0, json(DONE));
	await vi.advanceTimersByTimeAsync(10_000);
	answer(1, json(DONE));
	expect(await results).toEqual([DONE, DONE]);
	expect(vi.getTimerCount()).toBe(0);
});

test.each(["takenOver", "readOnly"])("%s is repeated without a request", async reason => {
	const { api, sent } = await opened(() => json({ ok: false, time: 1002, reason }));
	expect(await Promise.all([api.send(collect(1)), api.send(collect(2))])).toEqual([{ ok: false, time: 1002, reason }, { ok: false, time: null, reason }]);
	expect(await api.send(collect(3))).toEqual({ ok: false, time: null, reason });
	expect(sent()).toHaveLength(1);
});

// ---- opening again ----

test.each<[string, () => Answer]>([["offline", offline], ["takenOver", () => json(TAKEN)]])("works again after %s and a new open", async (reason, first) => {
	const { api, sent } = await opened(count => count === 1 ? first() : json(DONE));
	expect(await api.send(collect(1))).toMatchObject({ ok: false, reason });
	await api.open("p1");
	expect(await api.send(collect(2))).toEqual(DONE);
	expect(sent().map(({ body }) => [body.session, body.command.item.x])).toEqual([["s1", 1], ["s2", 2]]);
});

test("waiting commands do not get the new token, and an old answer does not stop the new session", async () => {
	for (const last of [json(DONE), status(500), json(TAKEN)]) {
		const { api, sent, answer } = await manual();
		const old = [api.send(collect(1)), api.send(collect(2))];
		await settle();
		await api.open();
		const next = api.send(collect(3));
		answer(0, last);
		await old[0];
		expect(await old[1]).toMatchObject({ ok: false, time: null });
		await settle();
		answer(1, json(DONE));
		expect(await next).toEqual(DONE);
		expect(sent().map(({ body }) => [body.session, body.command.item.x])).toEqual([["s1", 1], ["s2", 3]]);
	}
});

test("a failed open changes nothing", async () => {
	let opens = 0;
	const { api, calls } = setup(url => url === "api/open" ? ++opens === 1 ? json(OPENED) : status(404) : json(DONE));
	await api.open();
	expect((await failure(api.open("p9"))).reason).toBe("noVillage");
	expect(await api.send(collect(1))).toEqual(DONE);
	expect(calls.at(-1)!.body.session).toBe("s1");
});

test("the last call of open counts, not the last answer", async () => {
	const waiting: ((response: Response) => void)[] = [];
	const { api, calls } = setup(url => url === "api/open" ? new Promise(done => waiting.push(done)) : json(DONE));
	const both = [api.open("p1"), api.open("p2")];
	await settle();
	waiting[1]!(json(change(change(OPENED, "session", "s2"), "village.player.id", "p2")));
	await both[1];
	waiting[0]!(json(OPENED));
	await both[0];
	await api.send(collect(1));
	expect(calls.at(-1)!.body).toMatchObject({ player: "p2", session: "s2" });
});

// ---- broken answers ----

const WRONG: [unknown, string, unknown][] = [
	[DONE, "ok", 1],
	[DONE, "time", null],
	[DONE, "status", undefined],
	...WRONG_STATUS.map(([path, value]) => [DONE, `status.${path}`, value] as [unknown, string, unknown]),
	[DONE, "changes", {}],
	[DONE, "changes.0", null],
	[DONE, "changes.0.type", "moved"],
	[DONE, "changes.0.item", undefined],
	[DONE, "changes.0.item.ready", undefined],
	[DONE, "changes.1.item.x", null],
	[DONE, "changes.2.from", undefined],
	[DONE, "changes.2.from.y", "3"],
	[DONE, "changes.2.item.orientation", undefined],
	[DONE, "changes.0.item.activity", undefined],
	[DONE, "changes.2.item.activity.capacity", null],
	[DONE, "levels", undefined],
	[DONE, "levels.0", null],
	[DONE, "levels.0.level", "8"],
	[DONE, "levels.0.name", null],
	[DONE, "levels.0.reward", undefined],
	[DONE, "levels.0.reward.resource", "xp"],
	[DONE, "levels.0.unlocked", null],
	[DONE, "levels.0.unlocked.1", "5"],
	[DONE, "goals", undefined],
	[DONE, "goals.0", null],
	...WRONG_GOAL.map(([path, value]) => [DONE, `goals.0.${path}`, value] as [unknown, string, unknown]),
	[DONE, "got", undefined],
	[DONE, "got.0", null],
	[DONE, "got.0.resource", "luck"],
	[DONE, "got.0.amount", null],
	[DONE, "got.1.kind", null],
	[DONE, "got.1.count", "2"],
	[DONE, "kinds", []],
	[DONE, "kinds.5.life", undefined],
	[TAKEN, "time", undefined],
	[TAKEN, "reason", undefined],
	[TAKEN, "resource", "xp"],
];
test.each(WRONG.map(([good, path, value]) => [path, value, good] as const))("a wrong %s is offline and named (%j)", async (path, value, good) => {
	const { api, sent } = await opened(() => json(change(good, path, value)));
	expect(await api.send(collect(1))).toEqual(OFFLINE);
	expect(String(warn.mock.lastCall![1])).toContain(`${fieldName(path)} is not `);
	expect(sent()).toHaveLength(1);
});

test("a result can have unknown extra fields", async () => {
	expect(await (await opened(() => json({ ...DONE, extra: 1 }))).api.send(collect(1))).toMatchObject(DONE);
});

test("a departure waits for the commands before it, and the island has the same session", async () => {
	const { api, calls } = setup((url, count) => json(url.includes("islands") ? { islands: [], forge: [], army: [], kinds: {} } : count === 1 ? OPENED : count === 2 ? { ok: false, time: 5, reason: "notReady" } : { ok: true, time: 7, village: VILLAGE }));
	await api.open("p1");
	const first = api.send({ type: "claimDaily" }), start = api.depart({ type: "startIsland", island: "6", difficulty: 1, army: [{ kind: 1, count: 2 }] });
	expect((await first).ok).toBe(false);
	expect(await start).toEqual({ ok: true, time: 7, village: VILLAGE });
	expect(calls.length).toBe(3);
	expect(calls[2]!.body).toMatchObject({ session: "s1", command: { type: "startIsland", island: "6" } });
	expect(calls[2]!.body.number).toBe(calls[1]!.body.number + 1);
	expect(await api.islands()).toEqual({ islands: [], forge: [], army: [], kinds: {} });
	expect(calls[3]!.url).toContain("islands?player=p1");
});

test("a departure can be refused", async () => {
	const { api } = setup((_, count) => json(count === 1 ? OPENED : { ok: false, time: 5, reason: "notAllowed" }));
	expect(await api.depart({ type: "startIsland", island: "6", difficulty: 1, army: [] })).toMatchObject({ ok: false });
	await api.open("p1");
	expect(await api.depart({ type: "startIsland", island: "6", difficulty: 1, army: [] })).toEqual({ ok: false, time: 5, reason: "notAllowed" });
});

test("the rivals are checked", async () => {
	const lost = { gold: 1, food: 2, wood: 3, stone: 4 };
	const good = { rivals: [{ id: "5", name: "Kim", level: 3, type: "save", shield: null }], cost: 25, level: 8, shield: 7, army: [{ kind: 1, count: 2 }], attacks: [{ name: "Bob", level: 2, time: 5, won: true, lost }], kinds: {} };
	const bad = [{ ...good, rivals: [{ ...good.rivals[0], type: "friend" }] }, { ...good, attacks: [{ ...good.attacks[0], lost: { ...lost, wood: null } }] }, { ...good, cost: "1" }];
	const { api } = setup((_, count) => json(count === 1 ? OPENED : count === 2 ? good : bad[count - 3]));
	await api.open();
	expect(await api.rivals()).toEqual(good);
	for (const field of ["rivals[0].type", "attacks[0].lost.wood", "cost"]) await expect(api.rivals()).rejects.toThrow(field);
});

test("the neighbors are checked", async () => {
	const neighbor = { id: "a", name: "A", level: 1, xp: 2, picture: "/x.jpg", assist: true };
	const { api, urls } = setup((_, count) => json(count === 1 ? OPENED : { neighbors: [count === 2 ? neighbor : { ...neighbor, xp: "2" }] }));
	await api.open("p1");
	expect(await api.neighbors()).toEqual({ neighbors: [neighbor] });
	expect(urls[1]).toContain("api/neighbors?player=p1&town=0");
	await expect(api.neighbors()).rejects.toThrow("neighbors[0].xp");
});
