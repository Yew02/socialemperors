// Small still pictures that are shown until the normal ones are loaded. convert/small.py makes them: a few sheets for
// the whole game, and small.json that says where everything is.
import { Rectangle, Texture } from "pixi.js";
import { hitsFrame } from "./picking.ts";
import type { Page } from "./pixiGpu.ts";
import type { StillOrMoving } from "./thingView.ts";
import type { AssetSource, FrameData, FramesData } from "./types.ts";

const INDEX = "small";	// name of the atlas
const MOST = 64e6;	// bytes on the graphics card, more only if all of them are on the screen
const IDLE = 300;	// frames, what was not used for so long goes anyway
const LOADING = 6;	// at the same time
const TIME = 6;	// ms per frame for sending them to the graphics card
const STRIP = 256;	// rows that are sent at once

/** What AtlasData does not have: the image of every entry of `states`. */
type SmallData = FramesData & { readonly names?: readonly string[] };

interface Gpu {
	page(width: number, height: number): Page;
	sendRows(page: Page, bitmap: ImageBitmap, first: number, count: number): void;
	finishPage(page: Page, bitmap: ImageBitmap): number;
}

class Sheet {
	state: "empty" | "loading" | "loaded" | "failed" = "empty";
	page: Page | null = null;
	bytes = 0;
	used = -1;
	distance = 0;
	run = 0;	// changes with every release, answers of older requests are ignored
	readonly stills = new Map<string, readonly StillOrMoving[]>();	// made when first shown

	constructor(readonly file: string) {}
}

interface Entry { readonly frames: readonly FrameData[]; readonly sheets: readonly Sheet[] }
interface Arrived { readonly sheet: Sheet; readonly run: number; readonly bitmap: ImageBitmap; sent: number }

/** Every frame: update(), then get() and prepare() for the things, then pending(). */
export class Previews {
	/** On the graphics card. */
	bytes = 0;
	readonly #assets: AssetSource;
	readonly #gpu: Gpu;
	readonly #onRelease: (stills: ReadonlySet<StillOrMoving>) => void;
	readonly #entries = new Map<string, Entry>();
	#sheets: readonly Sheet[] = [];
	#scale = 1;
	#ready = false;	// small.json is loaded, or there is none
	readonly #arrived: Arrived[] = [];
	#loading = 0;
	#time = 0;
	#missing = false;
	#destroyed = false;

	/** `onRelease` is called before pictures are destroyed: nothing may show them any more. */
	constructor(assets: AssetSource, gpu: Gpu, onRelease: (stills: ReadonlySet<StillOrMoving>) => void) {
		this.#assets = assets;
		this.#gpu = gpu;
		this.#onRelease = onRelease;
		void this.#loadIndex();
	}

	async #loadIndex() {
		try {
			const data = await this.#assets.atlas(INDEX) as SmallData | null;
			if (!data?.names) return;
			this.#scale = data.scale;
			const sheets = this.#sheets = data.pages.map(file => new Sheet(file));
			data.names.forEach((name, i) => {
				const frames = data.states[i] ?? [];
				this.#entries.set(name, { frames, sheets: [...new Set(frames.flatMap(frame => frame ? sheets[frame[0]]! : []))] });
			});
		} catch (error) {
			console.warn("There are no small pictures for the time until the normal ones are loaded", error);
		} finally {
			this.#ready = true;
		}
	}

	/** Of a building for every orientation, of a unit only one. null: not loaded. What is near the middle comes first. */
	get(name: string, distance: number): readonly StillOrMoving[] | null {
		const entry = this.#entries.get(name);
		if (!entry?.sheets.length) {
			if (!this.#ready) this.#missing = true;
			return null;
		}
		let loaded = true;
		for (const sheet of entry.sheets) {
			this.#want(sheet, distance);
			if (sheet.state === "empty" || sheet.state === "loading") this.#missing = true;
			loaded &&= sheet.state === "loaded";
		}
		if (!loaded) return null;
		const first = entry.sheets[0]!;
		let stills = first.stills.get(name);
		if (!stills) {
			stills = entry.frames.map(frame => this.#still(frame));
			for (const sheet of entry.sheets) sheet.stills.set(name, stills);
		}
		return stills;
	}

	/** For things near the screen. */
	prepare(name: string, distance: number) {
		// what is there already is kept in any case, or it would be released and loaded in turns
		for (const sheet of this.#entries.get(name)?.sheets ?? []) if (sheet.state !== "empty" || this.bytes < MOST) this.#want(sheet, distance);
	}

	#want(sheet: Sheet, distance: number) {
		if (sheet.used !== this.#time || distance < sheet.distance) sheet.distance = distance;
		sheet.used = this.#time;
	}

	/** Whether something on the screen still waits for its small picture. */
	pending(): boolean { return this.#missing; }

	update() {
		this.#upload();
		for (const sheet of this.#sheets) {
			const unused = this.#time - sheet.used;
			if (sheet.state === "loaded" && (unused > IDLE || unused > 0 && this.bytes > MOST)) this.#release(sheet);
		}
		while (this.#loading < LOADING) {
			let next: Sheet | undefined;
			for (const sheet of this.#sheets) {
				if (sheet.state === "empty" && sheet.used === this.#time && (!next || sheet.distance < next.distance)) next = sheet;
			}
			if (!next) break;
			void this.#load(next);
		}
		this.#missing = false;
		this.#time++;
	}

	async #load(sheet: Sheet) {
		const { run } = sheet;
		sheet.state = "loading";
		this.#loading++;
		try {
			const bitmap = await this.#assets.page(sheet.file);
			if (sheet.run === run && !this.#destroyed) this.#arrived.push({ sheet, run, bitmap, sent: 0 });
			else bitmap.close();
		} catch (error) {
			if (sheet.run === run) this.#fail(sheet, error);
		} finally {
			this.#loading--;
		}
	}

	#fail(sheet: Sheet, error: unknown) {
		this.#release(sheet);
		sheet.state = "failed";
		console.warn(`${sheet.file} can not be used`, error);
	}

	/** In strips, a whole sheet would take too long for a frame. */
	#upload() {
		const end = performance.now() + TIME;
		while (this.#arrived.length && performance.now() < end) {
			const next = this.#arrived[0]!, { sheet, run, bitmap } = next;
			if (sheet.run === run) try {
				if (!sheet.page) {
					sheet.page = this.#gpu.page(bitmap.width, bitmap.height);
					sheet.bytes = bitmap.width * bitmap.height * 4;
					this.bytes += sheet.bytes;
				}
				const rows = Math.min(STRIP, bitmap.height - next.sent);
				this.#gpu.sendRows(sheet.page, bitmap, next.sent, rows);
				next.sent += rows;
				if (next.sent < bitmap.height) continue;
				this.#gpu.finishPage(sheet.page, bitmap);
				sheet.state = "loaded";
			} catch (error) {
				this.#fail(sheet, error);
			}
			bitmap.close();
			this.#arrived.shift();
		}
	}

	#still(frame: FrameData): StillOrMoving {
		if (!frame) return { fps: 1, count: 1, top: [0, 0], pictures: [null], hits: () => false };
		const [number, x, y, width, height, left, top] = frame, scale = this.#scale, page = this.#sheets[number]!.page!;
		return {
			fps: 1, count: 1, top: [(left + width / 2) / scale, top / scale],
			pictures: [{ texture: new Texture({ source: page.source, frame: new Rectangle(x, y, width, height) }), left: left / scale, top: top / scale, scale: 1 / scale }],
			hits: (pointX, pointY) => hitsFrame(frame, scale, page.mask, pointX, pointY),
		};
	}

	#release(sheet: Sheet) {
		if (sheet.stills.size) {
			const gone = new Set([...sheet.stills.values()].flat());
			this.#onRelease(gone);
			for (const { pictures } of gone) for (const picture of pictures) picture?.texture.destroy();
			for (const name of [...sheet.stills.keys()]) for (const other of this.#entries.get(name)!.sheets) other.stills.delete(name);
		}
		sheet.page?.destroy();
		sheet.page = null;
		this.bytes -= sheet.bytes;
		sheet.bytes = 0;
		sheet.run++;
		if (sheet.state !== "failed") sheet.state = "empty";
	}

	/** Also for a new WebGL context: they are loaded again when they are wanted. */
	clear() {
		for (const { bitmap } of this.#arrived) bitmap.close();
		this.#arrived.length = 0;
		for (const sheet of this.#sheets) if (sheet.state !== "empty") this.#release(sheet);
	}

	destroy() {
		this.#destroyed = true;
		this.clear();
	}
}
