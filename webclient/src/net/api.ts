// Everything that comes from the server.
import { checkAtlas, checkVillage } from "./check.ts";
import type { Api, CreateApi, NetErrorReason, NetErrorShape } from "./types.ts";

const VILLAGE_WAITS = [500, 1000, 2000, 4000, 5000, 5000, 5000];	// ms before the attempts 2 - 8
const ASSET_WAITS = [500, 1000];
const MAX_REQUESTS = 8;	// for assets at the same time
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

	const api: Api = {
		loadVillage: () => share(`${root}village.json`, async url => {
			const text = await repeat(VILLAGE_WAITS, () => get(url, response => response.text(), { cache: "no-store" }), onRetry);
			if (text === null) throw new NetError("noVillage", `${url}: there is no village`);
			return parse(url, text, checkVillage);
		}),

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
				data = await new Response(packed.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
			} catch (error) {
				throw failed("badData", url, error);
			}
			if (data.byteLength % PART_BYTES) throw new NetError("badData", `${url}: ${data.byteLength} bytes is not a multiple of ${PART_BYTES}`);
			return data;
		}),
	};
	return api;
};
