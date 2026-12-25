// Loads atlases when they are needed and releases them when the budget is exceeded.
// Does not know PixiJS: Gpu makes the textures, so that this can be tested.
import { ACTION, Budget, NEAR, NEEDED, READY } from "./budget.ts";
import { CORE, createLayout, STRIDE } from "./layout.ts";
import type { Entry, Rank } from "./budget.ts";
import type { AnimationLayout, GroupLayout } from "./layout.ts";
import type { AssetSource, AtlasData } from "./types.ts";

const MAX_ATLASES = 8;	// JSON files loading at once
// Pages loading or waiting for their upload. More are faster, but decoding them takes processor time from the game.
const MAX_PAGES = 8;
const MAX_BACKGROUND_PAGES = 4;	// few, because what is needed has to wait for them
const MAX_PAGES_AT_START = 16;
/** Sent to the graphics card per frame at most. Larger pages need several frames. */
export const UPLOAD_BYTES = 4 * 1024 * 1024;
const UPLOAD_TIME = 3;	// ms, after that nothing more is begun in this frame
const START_FACTOR = 4;	// more of both until everything on the screen can be seen for the first time
const STRIP_BYTES = 1024 * 1024;	// sent at once

export interface Resource { destroy(): void }

/** Page, corners of a rig, and an animation that is ready to be shown. */
export interface Gpu<P extends Resource, V extends Resource, C extends Resource> {
	/** Only reserves the memory, the content is sent in pieces. */
	page(width: number, height: number): P;
	sendRows(page: P, bitmap: ImageBitmap, first: number, count: number): void;
	/** After the last row. Returns the bytes of what it keeps in addition, to find out what was clicked. */
	finishPage(page: P, bitmap: ImageBitmap): number;
	vertices(bytes: number): V;
	sendVertices(vertices: V, data: ArrayBuffer, first: number, bytes: number): void;
	/** The same for the vertices. null: `more` said that there is no time left, call it again in the next frame. */
	finishVertices(vertices: V, data: ArrayBuffer, atlas: AtlasData, more: () => boolean): number | null;
	/** False while something that all rigs need is still being prepared. */
	canShow(data: AtlasData): boolean;
	/** `pages` are those of layout.pages. */
	clip(data: AtlasData, layout: AnimationLayout, pages: readonly P[], vertices: V | null): C;
}

type State = "empty" | "loading" | "loaded" | "failed";

class Group<P, V> implements Entry {
	state: State = "empty";
	rank: Rank;
	used = 0;
	bytes: number;
	wanted = false;	// since the last begin()
	distance = 0;	// of the nearest thing that wants it to the middle of the screen
	run = 0;	// changes with every release, answers of older requests are ignored
	waiting = 0;	// pages and vertices that are not uploaded yet
	uploaded = 0;	// bytes
	extra = 0;	// bytes for finding out what was clicked
	readonly pages: (P | null)[];
	vertices: V | null = null;

	constructor(readonly atlas: string, readonly layout: GroupLayout) {
		this.rank = layout.level;
		this.pages = layout.pages.map(() => null);
		this.bytes = this.size();
	}

	size() { return this.layout.sizes.reduce((a, b) => a + b, this.layout.vertices + this.extra); }
}

export class Animation<P, V, C> {
	/** null: not loaded */
	clip: C | null = null;

	constructor(readonly atlas: Atlas<P, V, C>, readonly layout: AnimationLayout, readonly groups: readonly Group<P, V>[]) {}

	get failed() { return this.groups.some(group => group.state === "failed"); }
}

export class Atlas<P, V, C> {
	state: State = "empty";
	rank: Rank = 0;
	distance = 0;
	data: AtlasData | null = null;
	groups: readonly Group<P, V>[] = [];
	animations: readonly Animation<P, V, C>[] = [];
	/** Things on the map that use it. */
	users = 0;
	prepared = -1;

	constructor(readonly name: string, readonly unit?: boolean) {}

	get pending() { return this.state === "empty" || this.state === "loading"; }

	/** Animations it does not have are replaced by the first. */
	find(number: number): Animation<P, V, C> | null {
		const animation = this.animations[number];
		if (animation && !animation.failed) return animation;
		const idle = this.animations[0];
		return idle && !idle.failed ? idle : null;
	}
}

/** A page or the vertices on their way to the graphics card. */
interface Upload<P, V> {
	readonly group: Group<P, V>;
	readonly source: { readonly index: number; readonly bitmap: ImageBitmap } | { readonly data: ArrayBuffer };
	readonly bytes: number;
	sent: number;
	reserved: boolean;
}

/**
 * Every frame: upload(), begin(), then choose(), prepare(), near() and far() for the things, then end().
 */
export class Library<P extends Resource, V extends Resource, C extends Resource> {
	readonly budget: Budget<Group<P, V>>;
	readonly missing = new Set<string>();
	/** Bytes on the graphics card, and of the small masks in memory. */
	uploaded = 0;
	readonly #assets: AssetSource;
	readonly #gpu: Gpu<P, V, C>;
	readonly #clock: () => number;
	readonly #onRelease: (animation: Animation<P, V, C>) => void;
	readonly #atlases = new Map<string, Atlas<P, V, C>>();
	readonly #uploads: Upload<P, V>[] = [];
	readonly #wantedGroups: Group<P, V>[] = [];
	readonly #wantedAtlases: Atlas<P, V, C>[] = [];
	#farAtlas: Atlas<P, V, C> | null = null;	// one that is not loaded yet
	#loadingPages = 0;
	#loadingAtlases = 0;
	#time = 0;
	#invisible = 0;	// things on the screen that can not be seen yet
	#missing = 0;	// the same, and those that are only covered
	/** No pages are loaded, because something more important is loading. */
	paused = false;
	#ready: (() => void)[] = [];
	#started = false;	// all pictures of what is on the screen were loaded once
	#destroyed = false;

	/** `onRelease` is called before a clip is destroyed: nothing may show it any more. */
	constructor(assets: AssetSource, gpu: Gpu<P, V, C>, limit: number, onRelease: (animation: Animation<P, V, C>) => void, clock = () => performance.now()) {
		this.#clock = clock;
		this.#assets = assets;
		this.#gpu = gpu;
		this.#onRelease = onRelease;
		this.budget = new Budget(limit);
	}

	/** `unit`: false for buildings, by default the number of states decides. */
	atlas(name: string, unit?: boolean): Atlas<P, V, C> {
		let atlas = this.#atlases.get(name);
		if (!atlas) this.#atlases.set(name, atlas = new Atlas(name, unit));
		return atlas;
	}

	/** Resolves after a frame in which everything on the screen could be seen, or can not be loaded. */
	ready(): Promise<void> {
		return this.#destroyed ? Promise.resolve() : new Promise(done => this.#ready.push(done));
	}

	begin() {
		this.#time++;
		this.#invisible = this.#missing = 0;
		for (const group of this.#wantedGroups) {
			group.rank = group.layout.level;
			group.wanted = false;
		}
		for (const atlas of this.#wantedAtlases) atlas.rank = 0;
		this.#wantedGroups.length = this.#wantedAtlases.length = 0;
		this.#farAtlas = null;
	}

	/**
	 * What a thing on the screen shows: the animation it wants, or another one while that is loading.
	 * What has the smallest distance is loaded first. `covered`: something else can be seen there until then.
	 */
	choose(atlas: Atlas<P, V, C>, number: number, shown: Animation<P, V, C> | null, distance = 0, covered = false): Animation<P, V, C> | null {
		const wanted = this.#want(atlas, number, NEEDED, distance);
		if (wanted && (wanted.clip || this.#createClip(wanted))) return wanted;
		let other = shown?.clip ? shown : null;
		if (!other) for (const animation of atlas.animations) {
			if (!animation.clip) continue;
			other = animation;
			break;
		}
		if (other) this.#mark(other, NEEDED, distance);
		else if (atlas.pending || wanted && !wanted.failed) {
			this.#missing++;
			if (!covered) this.#invisible++;
		}
		return other;
	}

	/** Loads the animations that a thing on the screen can need at any time. */
	prepare(atlas: Atlas<P, V, C>, distance = 0) {
		if (atlas.prepared === this.#time) return;
		atlas.prepared = this.#time;
		for (let i = 0; i < CORE && i < atlas.animations.length; i++) this.#mark(atlas.animations[i]!, READY, distance);
	}

	/** For a thing near the screen. */
	near(atlas: Atlas<P, V, C>, number: number, distance = 0) { this.#want(atlas, number, NEAR, distance); }

	/** For all other things: no pictures are loaded, but a special animation that is playing is kept longer. */
	far(atlas: Atlas<P, V, C>, number: number) {
		if (atlas.state === "empty") this.#farAtlas ??= atlas;
		else if (number >= CORE && atlas.data) this.#want(atlas, number, ACTION, Infinity);
	}

	#want(atlas: Atlas<P, V, C>, number: number, rank: Rank, distance: number): Animation<P, V, C> | null {
		if (atlas.state === "empty") {
			if (atlas.rank === 0) this.#wantedAtlases.push(atlas);
			if (rank > atlas.rank) {
				atlas.rank = rank;
				atlas.distance = distance;
			} else if (rank === atlas.rank && distance < atlas.distance) atlas.distance = distance;
			return null;
		}
		const animation = atlas.find(number);
		if (animation) this.#mark(animation, rank, distance);
		return animation;
	}

	#mark(animation: Animation<P, V, C>, rank: Rank, distance: number) {
		for (const group of animation.groups) {
			group.used = this.#time;
			if (rank > group.rank || !group.wanted) group.distance = distance;
			else if (rank === group.rank && distance < group.distance) group.distance = distance;
			if (rank > group.rank) group.rank = rank;
			if (group.wanted) continue;
			group.wanted = true;
			this.#wantedGroups.push(group);
		}
	}

	#createClip(animation: Animation<P, V, C>): C | null {
		for (const group of animation.groups) if (group.state !== "loaded") return null;
		const pages = animation.groups.flatMap(group => group.pages as P[]);
		const { data } = animation.atlas;
		if (!this.#gpu.canShow(data!)) return null;
		try {
			return animation.clip = this.#gpu.clip(data!, animation.layout, pages, animation.groups[0]?.vertices ?? null);
		} catch (error) {
			this.#fail(animation.groups.at(-1), animation.atlas.name, error);
			return null;
		}
	}

	/** Releases what is too much and loads what is wanted. */
	end() {
		this.budget.count();
		for (const group of this.budget.excess()) this.#release(group);
		this.#loadAtlases(NEEDED);
		this.#loadAtlases(NEAR);
		if (!this.paused && this.#loadGroups(NEEDED, this.#started ? MAX_PAGES : MAX_PAGES_AT_START) && this.#loadGroups(NEAR, MAX_BACKGROUND_PAGES)) this.#loadGroups(READY, MAX_BACKGROUND_PAGES);
		// the JSON files are small: with nothing else to do, load them before they are needed
		if (this.#farAtlas && !this.#loadingAtlases && !this.#loadingPages && this.#started) void this.#loadAtlas(this.#farAtlas);
		if (!this.#missing) this.#started = true;
		if (this.#invisible > 0) return;
		if (this.#ready.length) {
			for (const done of this.#ready) done();
			this.#ready = [];
		}
	}

	#loadAtlases(rank: Rank) {
		while (this.#loadingAtlases < MAX_ATLASES) {
			const atlas = nearest(this.#wantedAtlases, rank);
			if (!atlas) return;
			void this.#loadAtlas(atlas);
		}
	}

	async #loadAtlas(atlas: Atlas<P, V, C>) {
		atlas.state = "loading";
		this.#loadingAtlases++;
		try {
			const data = await this.#assets.atlas(atlas.name);
			if (this.#destroyed) return;
			if (data) {
				const layout = createLayout(data, atlas.unit);
				atlas.groups = layout.groups.map(group => new Group(atlas.name, group));
				atlas.animations = layout.animations.map(animation => new Animation(atlas, animation, animation.groups.map(i => atlas.groups[i]!)));
				atlas.data = data;
				atlas.state = "loaded";
			} else {
				atlas.state = "failed";
				this.missing.add(atlas.name);
			}
		} catch (error) {
			atlas.state = "failed";
			if (this.#destroyed) return;
			this.missing.add(atlas.name);
			console.warn(`Atlas ${atlas.name} can not be used`, error);
		} finally {
			this.#loadingAtlases--;
		}
	}

	/** Returns false if there are more than can be loaded at the same time. */
	#loadGroups(rank: Rank, maximum: number): boolean {
		for (;;) {
			const group = nearest(this.#wantedGroups, rank, this.#fits);
			if (!group) return true;
			if (this.#loadingPages >= maximum) return false;
			this.#load(group);
		}
	}

	readonly #fits = (group: Group<P, V>) => this.budget.allows(group.bytes, group.rank);

	#load(group: Group<P, V>) {
		const { pages, vertices } = group.layout, { run } = group;
		group.waiting = pages.length + (vertices ? 1 : 0);
		if (!group.waiting) {
			group.state = "loaded";
			return;
		}
		group.state = "loading";
		this.budget.add(group);
		this.#loadingPages += group.waiting;
		const files = this.#atlases.get(group.atlas)!.data!.pages;
		pages.forEach((page, index) => void this.#loadPage(group, run, index, files[page]!));
		if (vertices) void this.#loadVertices(group, run);
	}

	async #loadPage(group: Group<P, V>, run: number, index: number, file: string) {
		try {
			const bitmap = await this.#assets.page(file);
			if (group.run !== run) {	// released in the meantime
				bitmap.close();
				this.#loadingPages--;
				return;
			}
			group.layout.sizes[index] = bitmap.width * bitmap.height * 4;
			this.budget.resize(group, group.size());
			this.#uploads.push({ group, source: { index, bitmap }, bytes: group.layout.sizes[index]!, sent: 0, reserved: false });
		} catch (error) {
			this.#loadingPages--;
			if (group.run === run) this.#fail(group, group.atlas, error);
		}
	}

	async #loadVertices(group: Group<P, V>, run: number) {
		try {
			const data = await this.#assets.vertices(group.atlas);
			if (group.run !== run) {
				this.#loadingPages--;
				return;
			}
			if (data.byteLength < group.layout.vertices) throw new Error("The file with the vertices is too short");
			this.#uploads.push({ group, source: { data }, bytes: group.layout.vertices, sent: 0, reserved: false });
		} catch (error) {
			this.#loadingPages--;
			if (group.run === run) this.#fail(group, group.atlas, error);
		}
	}

	/** Sends a limited number of bytes to the graphics card, what is on the screen first. */
	upload() {
		const factor = this.#started ? 1 : START_FACTOR, limit = UPLOAD_BYTES * factor;
		let left = limit, reserved = 0;
		const end = this.#clock() + UPLOAD_TIME * factor;
		while (left > 0 && (left === limit || this.#clock() < end)) {
			const upload = this.#nextUpload();
			if (!upload) return;
			// reserving is not free either: several small ones in a frame, but only one that is large
			if (!upload.reserved && reserved > 0 && reserved + upload.bytes > limit) return;
			try {
				if (!upload.reserved) {
					this.#reserve(upload);
					reserved += upload.bytes;
				}
				if (upload.sent < upload.bytes) {
					const sent = this.#send(upload, Math.min(left, STRIP_BYTES));
					if (!sent) return;	// no space for a whole row
					left -= sent;
				}
				if (upload.sent === upload.bytes && !this.#finish(upload, () => this.#clock() < end)) return;
			} catch (error) {
				this.#fail(upload.group, upload.group.atlas, error);
				continue;
			}
			if (upload.sent < upload.bytes) continue;
			this.#removeUpload(upload);
			if (--upload.group.waiting === 0) upload.group.state = "loaded";
		}
	}

	/** Highest rank first, then what has already begun, then the nearest. */
	#nextUpload(): Upload<P, V> | undefined {
		let best: Upload<P, V> | undefined;
		for (const upload of this.#uploads) {
			const more = best ? upload.group.rank - best.group.rank || Number(upload.reserved) - Number(best.reserved)
				|| best.group.distance - upload.group.distance : 1;
			if (more > 0) best = upload;
		}
		return best;
	}

	#reserve(upload: Upload<P, V>) {
		const { group, source, bytes } = upload;
		if ("bitmap" in source) group.pages[source.index] = this.#gpu.page(source.bitmap.width, source.bitmap.height);
		else group.vertices = this.#gpu.vertices(bytes);
		upload.reserved = true;
		group.uploaded += bytes;
		this.uploaded += bytes;
	}

	/** Returns the number of bytes, 0 if nothing fits. */
	#send(upload: Upload<P, V>, limit: number): number {
		const { group, source, sent } = upload;
		let bytes = Math.min(limit, upload.bytes - sent);
		if ("bitmap" in source) {
			const { bitmap, index } = source, row = bitmap.width * 4, rows = Math.floor(bytes / row);
			if (!rows) return 0;
			this.#gpu.sendRows(group.pages[index]!, bitmap, sent / row, rows);
			bytes = rows * row;
		} else {
			if (bytes < upload.bytes - sent) bytes -= bytes % STRIDE;
			if (!bytes) return 0;
			this.#gpu.sendVertices(group.vertices!, source.data, sent, bytes);
		}
		upload.sent += bytes;
		return bytes;
	}

	/** Returns false if it has to be called again in the next frame. */
	#finish({ group, source }: Upload<P, V>, more: () => boolean): boolean {
		const bytes = "bitmap" in source ? this.#gpu.finishPage(group.pages[source.index]!, source.bitmap)
			: this.#gpu.finishVertices(group.vertices!, source.data, this.#atlases.get(group.atlas)!.data!, more);
		if (bytes === null) return false;
		group.extra += bytes;
		group.uploaded += bytes;
		this.uploaded += bytes;
		this.budget.resize(group, group.size());
		return true;
	}

	#removeUpload(upload: Upload<P, V>) {
		this.#uploads.splice(this.#uploads.indexOf(upload), 1);
		if ("bitmap" in upload.source) upload.source.bitmap.close();
		this.#loadingPages--;
	}

	/** It is not tried again: the file would most likely still be broken. */
	#fail(group: Group<P, V> | undefined, name: string, error: unknown) {
		console.warn(`Pictures of ${name} can not be used`, error);
		this.missing.add(name);
		if (!group) return;
		this.#release(group);
		group.state = "failed";
	}

	/** Also stops loading it. */
	#release(group: Group<P, V>) {
		if (group.state === "empty" || group.state === "failed") return;
		group.run++;
		group.state = "empty";
		group.waiting = 0;
		this.budget.remove(group);
		for (const upload of this.#uploads.filter(upload => upload.group === group)) this.#removeUpload(upload);
		for (const animation of this.#atlases.get(group.atlas)!.animations) {
			if (!animation.clip || !animation.groups.includes(group)) continue;
			this.#onRelease(animation);
			animation.clip.destroy();	// before the pages it uses
			animation.clip = null;
		}
		for (let i = 0; i < group.pages.length; i++) {
			group.pages[i]?.destroy();
			group.pages[i] = null;
		}
		group.vertices?.destroy();
		group.vertices = null;
		this.uploaded -= group.uploaded;
		group.uploaded = 0;
		group.extra = 0;
	}

	/** Releases everything. What is needed is loaded again in the next frame. */
	releaseAll() {
		for (const atlas of this.#atlases.values()) for (const group of atlas.groups) this.#release(group);
	}

	destroy() {
		this.#destroyed = true;
		this.releaseAll();
		for (const done of this.#ready) done();
		this.#ready = [];
	}
}

interface Wanted { readonly state: State; readonly rank: Rank; readonly distance: number }

/** The next one of this rank to load. */
function nearest<T extends Wanted>(list: readonly T[], rank: Rank, allowed?: (item: T) => boolean): T | undefined {
	let best: T | undefined;
	for (const item of list) {
		if (item.state !== "empty" || item.rank !== rank || best && item.distance >= best.distance) continue;
		if (!allowed || allowed(item)) best = item;
	}
	return best;
}
