// Everything that comes from the server.
import type { Command, CommandResult, Refusal, Start } from "../game/types.ts";
import { checkAtlas, checkCatalog, checkCollections, checkCreated, checkIslands, checkNeighbors, checkRivals, checkOpened, checkPlayers, checkResult, checkStart, type KnownKinds } from "./check.ts";
import type { Api, CreateApi, NetErrorReason, NetErrorShape } from "./types.ts";

const START_WAITS = [500, 1000, 2000, 4000, 5000, 5000, 5000];	// ms before the attempts 2 - 8
const ASSET_WAITS = [500, 1000];
const MAX_REQUESTS = 8;	// for assets at the same time
const TIMEOUT = 15_000;	// ms for one attempt, not for assets: they can be large
const PART_BYTES = 112;	// 4 corners of 28 bytes, see pack_rig() in convert.py

export class NetError extends Error implements NetErrorShape {
	readonly reason: NetErrorReason;

	constructor(reason: NetErrorReason, message: string, options?: ErrorOptions) {
		super(message, options);
		this.name = "NetError";
		this.reason = reason;
	}
}

function failed(reason: NetErrorReason, url: string, cause: unknown): NetError {
	return new NetError(reason, `${url}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
}

function parse<T>(url: string, text: string, check: (data: unknown) => T): T {
	try {
		return check(JSON.parse(text));
	} catch (error) {
		throw failed("badData", url, error);
	}
}

/** One opened village. Commands belong to the one that was open when they were given. */
interface Session {
	readonly number: number;
	readonly player: string;
	readonly token: string;
	readonly town: number;
	readonly known: KnownKinds;
	/** Set when nothing can be sent any more, all other commands get this answer. */
	stopped: Refusal | null;
	/** Of the next command. The server does a number only once, also if the browser repeats the request. */
	next: number;
}

const refused = (reason: Refusal): Extract<CommandResult, { ok: false }> => ({ ok: false, time: null, reason });

/** Fails as "offline" after TIMEOUT, also if `work` ignores the signal. */
async function limited<T>(url: string, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			reject(new NetError("offline", `${url}: no answer after ${TIMEOUT / 1000} s`));
			controller.abort();
		}, TIMEOUT);
	});
	try {
		return await Promise.race([work(controller.signal), late]);
	} finally {
		clearTimeout(timer);
	}
}

const post = (data: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });

/** At most `size` at the same time, the others wait in order. */
function createQueue(size: number) {
	const waiting: (() => void)[] = [];
	let active = 0;
	return async <T>(work: () => Promise<T>): Promise<T> => {
		if (active < size) active++;
		else await new Promise<void>(start => waiting.push(start));
		try {
			return await work();
		} finally {
			const next = waiting.shift();
			if (next) next();	// takes over the place, so active stays the same
			else active--;
		}
	};
}

export const createApi: CreateApi = (options = {}) => {
	const { base = "", onRetry } = options;
	const root = base && !base.endsWith("/") ? base + "/" : base;
	// browsers refuse a fetch that is called as a method of another object
	const request: typeof fetch = options.fetch ?? ((input, init) => fetch(input, init));
	const wait = options.wait ?? (milliseconds => new Promise<void>(done => setTimeout(done, milliseconds)));
	const queue = createQueue(MAX_REQUESTS);
	const running = new Map<string, Promise<unknown>>();
	const catalogKinds: KnownKinds = new Set();	// the catalog brings the data of its kinds itself
	let opens = 0;
	let session: Session | null = null;
	let lastCommand: Promise<unknown> = Promise.resolve();

	/** One attempt. null: 404. "offline" is the only error that can be gone the next time. `read` must only read the body. */
	async function get<T>(url: string, read: (response: Response) => Promise<T>, init?: RequestInit): Promise<T | null> {
		let response: Response;
		try {
			response = await request(url, init);
			if (response.ok) return await read(response);
		} catch (error) {
			throw failed("offline", url, error);
		}
		if (response.status === 404) return null;
		throw new NetError(response.status >= 500 ? "offline" : "badData", `${url}: status ${response.status}`);
	}

	async function repeat<T>(waits: readonly number[], work: () => Promise<T>, before?: (attempt: number) => void): Promise<T> {
		for (let attempt = 1; ; attempt++) {
			try {
				return await work();
			} catch (error) {
				const pause = waits[attempt - 1];
				if (pause === undefined || !(error instanceof NetError) || error.reason !== "offline") throw error;
				await wait(pause);
				before?.(attempt);
			}
		}
	}

	/** The place in the queue is free while waiting for the next attempt. */
	const asset = <T>(url: string, read: (response: Response) => Promise<T>) => repeat(ASSET_WAITS, () => queue(() => get(url, read)));

	const assetUrl = (file: string) => `${root}atlas/${encodeURIComponent(file)}`;

	/** Uses a request that is already in progress. Finished ones are forgotten: the renderer decides what stays in memory. */
	function share<T>(url: string, load: (url: string) => Promise<T>): Promise<T> {
		const existing = running.get(url) as Promise<T> | undefined;
		if (existing) return existing;
		const promise = load(url).finally(() => running.delete(url));
		running.set(url, promise);
		return promise;
	}

	/** Text of an answer that is not a file. 404: noVillage */
	async function load(url: string, waits: readonly number[], init: RequestInit, before?: (attempt: number) => void): Promise<string> {
		const text = await repeat(waits, () => limited(url, signal => get(url, response => response.text(), { ...init, cache: "no-store", signal })), before);
		if (text === null) throw new NetError("noVillage", `${url}: there is no village`);
		return text;
	}

	/** Exactly one request, whatever happens: after a failure it is not known if the server did the command. */
	async function deliver<T extends { readonly ok: boolean }>(from: Session, command: Command | Start, check: (data: unknown, known: KnownKinds) => T): Promise<T | ReturnType<typeof refused>> {
		if (from.stopped) return refused(from.stopped);
		const url = `${root}api/command`;
		try {
			const result = await limited(url, async signal => {
				const response = await request(url, { ...post({ player: from.player, session: from.token, number: from.next, command }), signal });
				if (response.status === 400) {
					console.error(`${url}: the server does not understand the command`, command, await response.text().catch(() => ""));
					return refused("notAllowed");
				}
				if (!response.ok) throw new Error(`status ${response.status}`);
				from.next++;
				return check(JSON.parse(await response.text()), from.known);
			});
			if (!result.ok && "reason" in result && (result.reason === "takenOver" || result.reason === "readOnly")) from.stopped = result.reason;
			return result;
		} catch (error) {
			console.warn(`${url}: no usable answer, the village has to be opened again`, error);
			from.stopped = "offline";
			return refused("offline");
		}
	}

	/** Of the open village */
	const about = (what: string) => `${root}api/${what}?player=${encodeURIComponent(session?.player ?? "")}&town=${session?.town ?? 0}`;

	const api: Api = {
		players: () => share(`${root}api/players`, async url => parse(url, await load(url, START_WAITS, {}, onRetry), checkPlayers)),

		create: async village => {
			const url = `${root}api/create`;
			await lastCommand;	// the copy has everything that was done
			return parse(url, await load(url, [], post(village)), checkCreated);
		},

		async open(player = "", town = 0) {
			const number = ++opens;
			const url = `${root}api/open`;
			const opened = parse(url, await load(url, START_WAITS, post({ player, town }), onRetry), checkOpened);
			// An answer that was overtaken by the one of a later call must not replace it.
			if (!session || session.number < number) {
				if (session) session.stopped ??= "takenOver";
				const { village, known } = opened;
				session = { number, player: village.player?.id ?? "", token: opened.session, known, town: village.towns.current, stopped: village.readOnly ? "readOnly" : null, next: 1 };
			}
			return opened.village;
		},

		send(command) {
			const from = session;
			if (!from) return Promise.resolve(refused("readOnly"));
			const result = lastCommand.then(() => deliver(from, command, checkResult));
			lastCommand = result;
			return result;
		},

		depart(order) {
			const from = session;
			if (!from) return Promise.resolve(refused("readOnly"));
			const result = lastCommand.then(() => deliver(from, order, checkStart));
			lastCommand = result;
			return result;
		},

		idle: () => lastCommand,

		islands: () => share(about("islands"),
			async url => parse(url, await load(url, ASSET_WAITS, {}), checkIslands)),

		neighbors: () => share(about("neighbors"),
			async url => parse(url, await load(url, ASSET_WAITS, {}), checkNeighbors)),

		rivals: () => share(about("rivals"),
			async url => parse(url, await load(url, ASSET_WAITS, {}), checkRivals)),

		catalog: () => share(about("catalog"),
			async url => parse(url, await load(url, ASSET_WAITS, {}), data => checkCatalog(data, catalogKinds))),

		collections: () => share(about("collections"),
			async url => parse(url, await load(url, ASSET_WAITS, {}), checkCollections)),

		picture: name => `${root}api/pictures/${encodeURIComponent(name)}`,

		figure: image => assetUrl(`figure_${image}.webp`),

		thumbnail: image => `${root}api/thumbs/${encodeURIComponent(image)}.jpg`,

		atlas: name => share(assetUrl(name + ".json"), async url => {
			const text = await asset(url, response => response.text());
			return text === null ? null : parse(url, text, checkAtlas);
		}),

		// not shared: the renderer closes the bitmap after the upload, a second user would get an empty one
		async page(file) {
			const url = assetUrl(file);
			const blob = await asset(url, response => response.blob());
			if (!blob) throw new NetError("badData", `${url}: does not exist`);
			try {
				return await createImageBitmap(blob, { premultiplyAlpha: "premultiply" });
			} catch (error) {
				throw failed("badData", url, error);
			}
		},

		vertices: name => share(assetUrl(name + ".bin"), async url => {
			const packed = await asset(url, response => response.blob());
			if (!packed) throw new NetError("badData", `${url}: does not exist`);
			let data: ArrayBuffer;
			try {
				// Usually the browser has unpacked it already (Content-Encoding), which does not block the game.
				const start = new Uint8Array(await packed.slice(0, 2).arrayBuffer());
				const isGzip = start[0] === 0x1f && start[1] === 0x8b;
				data = !isGzip ? await packed.arrayBuffer() : await new Response(packed.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
			} catch (error) {
				throw failed("badData", url, error);
			}
			if (data.byteLength % PART_BYTES) throw new NetError("badData", `${url}: ${data.byteLength} bytes is not a multiple of ${PART_BYTES}`);
			return data;
		}),
	};
	return api;
};
