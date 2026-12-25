// Small pictures of units and buildings for a map that is seen from far away. There, everything is on the screen at
// once: the normal pictures would need gigabytes. They are drawn once from the normal ones, which can go after that.
import { Container, Rectangle, RenderTexture, Sprite, Texture } from "pixi.js";
import { Shelves } from "./shelves.ts";
import type { WebGLRenderer } from "pixi.js";
import type { PixiAnimation, StillOrMoving } from "./thingView.ts";

/** From this zoom on the normal pictures are used. Between the two: what was used before. */
export const SMALL_BELOW = 0.3, LARGE_ABOVE = 0.33;

const PAGE = 2048;	// px, 16 MB
const MAX_PAGES = 12;
const STILL_FROM = 8;	// pages: with more than that, new ones do not move
const FRAMES = 6;	// of an animation at most
const EVERY = 4;	// the areas of rigs are exact for these frames
const SHARPER = 2;	// drawn larger first: every pixel is the average of 4
const LARGEST = PAGE / SHARPER / 2;	// px of a picture
const PAD = 2;	// px between pictures
const MARGIN = 6;	// px of the world, areas are not exact for all frames
const TIME = 3;	// ms per frame for drawing them
const GRID = 16;	// squares per side that are tested for clicks

interface MiniaturePage { readonly texture: RenderTexture; readonly shelves: Shelves; readonly users: Set<Miniature>; used: number }

/** Relative to the thing, with the offset of buildings. */
interface Picture { readonly texture: Texture; readonly page: MiniaturePage; readonly left: number; readonly top: number; readonly scale: number }

export class Miniature implements StillOrMoving {
	/** null: nothing to see */
	readonly pictures: (Picture | null)[] = [];
	solid: Uint8Array | null = null;
	area: readonly [number, number, number, number] = [0, 0, 0, 0];

	constructor(readonly animation: PixiAnimation, readonly state: number, readonly fps: number, readonly count: number,
		/** The middle of the upper edge, relative to the thing. */
		readonly top: readonly [number, number]) {}

	hits(x: number, y: number): boolean {
		const [left, top, right, bottom] = this.area;
		if (!this.solid || !(x >= left && x < right && y >= top && y < bottom)) return false;
		return this.solid[Math.floor((y - top) / (bottom - top) * GRID) * GRID + Math.floor((x - left) / (right - left) * GRID)] === 1;
	}
}

/** The frames that are drawn: every one stands for those until the next. */
export function chooseFrames(count: number, most: number): number[] {
	const chosen = Math.min(count, most);
	return Array.from({ length: chosen }, (_, i) => {
		const frame = Math.floor(i * count / chosen);
		return count / chosen > EVERY ? frame - frame % EVERY : frame;
	});
}

interface Cell { readonly page: MiniaturePage; readonly x: number; readonly y: number; readonly fromX: number; readonly fromY: number; readonly width: number; readonly height: number }

export class Miniatures {
	readonly #renderer: WebGLRenderer;
	readonly #scale: number;	// px per px of the world
	readonly #onRelease: (miniature: Miniature) => void;
	readonly #all = new Map<PixiAnimation, (Miniature | undefined)[]>();
	readonly #atlases = new Map<string, Miniature[]>();
	readonly #wanted = new Map<PixiAnimation, Set<number>>();
	readonly #pages: MiniaturePage[] = [];
	#sheet: RenderTexture | null = null;	// for drawing them larger first
	readonly #sheetShelves = new Shelves(PAGE / SHARPER, PAGE / SHARPER);
	#drawing = new Container();
	#cells: Cell[] = [];
	#time = 0;

	/** `onRelease` is called before one is destroyed: nothing may show it any more. */
	constructor(renderer: WebGLRenderer, resolution: number, onRelease: (miniature: Miniature) => void) {
		this.#renderer = renderer;
		this.#scale = LARGE_ABOVE * Math.min(Math.max(resolution, 1), 1.5);
		this.#onRelease = onRelease;
	}

	get bytes() { return (this.#pages.length + (this.#sheet ? 1 : 0)) * PAGE * PAGE * 4; }

	/** For drawing it in this frame. */
	get(animation: PixiAnimation, state: number): Miniature | null { return this.#use(this.#all.get(animation)?.[state]); }

	has(animation: PixiAnimation, state: number) { return !!this.#all.get(animation)?.[state]; }

	/** Another one of the same atlas, while the right one is loading. */
	other(atlas: string, state: number): Miniature | null {
		const list = this.#atlases.get(atlas);
		return this.#use(list?.find(miniature => miniature.state === state) ?? list?.[0]);
	}

	#use(miniature: Miniature | undefined): Miniature | null {
		if (!miniature) return null;
		for (const picture of miniature.pictures) if (picture) picture.page.used = this.#time;
		return miniature;
	}

	/** The clip of the animation must be loaded. Call again in every frame until get() has it. */
	want(animation: PixiAnimation, state: number) {
		const states = this.#wanted.get(animation);
		if (states) states.add(state);
		else this.#wanted.set(animation, new Set([state]));
	}

	/** Once per frame, before anything else is drawn: draws some of those that were wanted since the last call. */
	draw() {
		this.#time++;
		if (!this.#wanted.size) return;
		const end = performance.now() + TIME;
		search: for (const [animation, states] of this.#wanted) for (const state of states) {
			if (!animation.clip || this.has(animation, state)) continue;
			if (!this.#create(animation, state) || performance.now() > end) break search;
		}
		this.#wanted.clear();
		this.#flush();
	}

	/** Returns false if there is no space. */
	#create(animation: PixiAnimation, state: number): boolean {
		const clip = animation.clip!, frames = clip.states[state]!.length, [offsetX, offsetY] = clip.offset(state), top = clip.top(state);
		const miniature = new Miniature(animation, state, clip.fps, frames, [offsetX + top[0], offsetY + top[1]]);
		for (const frame of chooseFrames(frames, this.#pages.length > STILL_FROM ? 1 : FRAMES)) {
			const bounds = clip.bounds(state, frame);
			if (!bounds) {
				miniature.pictures.push(null);
				continue;
			}
			const left = bounds[0] - MARGIN, top = bounds[1] - MARGIN, right = bounds[2] + MARGIN, bottom = bounds[3] + MARGIN;
			const scale = Math.min(this.#scale, (LARGEST - PAD * 2) / Math.max(right - left, bottom - top));
			const width = Math.ceil((right - left) * scale) + PAD, height = Math.ceil((bottom - top) * scale) + PAD;
			const spot = this.#place(width, height);
			if (!spot) {
				this.#remove(miniature);
				return false;
			}
			let from = this.#sheetShelves.add(width, height);
			if (!from) {
				this.#flush();
				from = this.#sheetShelves.add(width, height)!;
			}
			const holder = this.#drawing.addChild(new Container());
			holder.position.set((from.x - left * scale) * SHARPER, (from.y - top * scale) * SHARPER);
			holder.scale.set(scale * SHARPER);
			clip.show(null, holder, state, frame);
			this.#cells.push({ ...spot, fromX: from.x, fromY: from.y, width, height });
			miniature.pictures.push({
				page: spot.page, left: left + offsetX, top: top + offsetY, scale: 1 / scale,
				texture: new Texture({ source: spot.page.texture.source, frame: new Rectangle(spot.x, spot.y, width - PAD / 2, height - PAD / 2) }),
			});
			spot.page.users.add(miniature);
			if (miniature.solid) continue;
			miniature.area = [left + offsetX, top + offsetY, right + offsetX, bottom + offsetY];
			miniature.solid = Uint8Array.from({ length: GRID * GRID }, (_, i) => Number(clip.hits(state, frame,
				left + (i % GRID + 0.5) / GRID * (right - left), top + (Math.floor(i / GRID) + 0.5) / GRID * (bottom - top))));
		}
		let states = this.#all.get(animation);
		if (!states) this.#all.set(animation, states = []);
		states[state] = miniature;
		const list = this.#atlases.get(animation.atlas.name);
		if (list) list.push(miniature);
		else this.#atlases.set(animation.atlas.name, [miniature]);
		return true;
	}

	#place(width: number, height: number): { readonly page: MiniaturePage; readonly x: number; readonly y: number } | null {
		for (const page of this.#pages) {
			const spot = page.shelves.add(width, height);
			if (spot) return { page, ...spot };
		}
		if (this.#pages.length >= MAX_PAGES) {
			const oldest = this.#pages.reduce((a, b) => b.used < a.used ? b : a);
			if (oldest.used >= this.#time - 1) return null;	// everything is on the screen
			this.#flush();
			this.#release(oldest);
		}
		const texture = RenderTexture.create({ width: PAGE, height: PAGE, resolution: 1, antialias: false });
		const page = { texture, shelves: new Shelves(PAGE, PAGE), users: new Set<Miniature>(), used: this.#time };
		this.#pages.push(page);
		this.#renderer.render({ container: new Container(), target: texture, clear: true, clearColor: [0, 0, 0, 0] });
		return { page, ...page.shelves.add(width, height)! };
	}

	/** Draws what was collected: large on the sheet, then small on the pages. */
	#flush() {
		if (this.#cells.length) {
			this.#sheet ??= RenderTexture.create({ width: PAGE, height: PAGE, resolution: 1, antialias: false });
			this.#renderer.render({ container: this.#drawing, target: this.#sheet, clear: true, clearColor: [0, 0, 0, 0] });
			for (const target of new Set(this.#cells.map(cell => cell.page))) {
				const copies = new Container();
				for (const { page, x, y, fromX, fromY, width, height } of this.#cells) {
					if (page !== target) continue;
					const frame = new Rectangle(fromX * SHARPER, fromY * SHARPER, width * SHARPER, height * SHARPER);
					const copy = copies.addChild(new Sprite(new Texture({ source: this.#sheet.source, frame })));
					copy.position.set(x, y);
					copy.scale.set(1 / SHARPER);
				}
				this.#renderer.render({ container: copies, target: target.texture, clear: false });
				copies.destroy({ children: true, texture: true });
			}
			this.#cells = [];
		}
		this.#drawing.destroy({ children: true });
		this.#drawing = new Container();
		this.#sheetShelves.clear();
	}

	#release(page: MiniaturePage) {
		for (const miniature of [...page.users]) this.#remove(miniature);
		page.texture.destroy(true);
		this.#pages.splice(this.#pages.indexOf(page), 1);
	}

	#remove(miniature: Miniature) {
		const { animation, state } = miniature, states = this.#all.get(animation);
		if (states?.[state] === miniature) {
			this.#onRelease(miniature);
			delete states[state];
			const list = this.#atlases.get(animation.atlas.name)!;
			list.splice(list.indexOf(miniature), 1);
		}
		for (const picture of miniature.pictures) {
			picture?.page.users.delete(miniature);
			picture?.texture.destroy();
		}
	}

	/** Also for a new WebGL context: they are drawn again when they are wanted. */
	clear() {
		this.#cells = [];
		this.#flush();
		for (const page of [...this.#pages]) this.#release(page);
		this.#sheet?.destroy(true);
		this.#sheet = null;
		this.#wanted.clear();
	}

	destroy() {
		this.clear();
		this.#drawing.destroy();
	}
}
