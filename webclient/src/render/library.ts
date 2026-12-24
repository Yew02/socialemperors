// Loads atlases when they are needed and releases them when the budget is exceeded.
// Does not know PixiJS: Gpu makes the textures, so that this can be tested.
import { ACTION, Budget, NEAR, NEEDED, READY } from "./budget.ts";
import { CORE, createLayout } from "./layout.ts";
import type { Entry, Rank } from "./budget.ts";
import type { AnimationLayout, GroupLayout } from "./layout.ts";
import type { AssetSource, AtlasData } from "./types.ts";

const MAX_ATLASES = 8;	// JSON files loading at once
// Pages loading or waiting for their upload. More would not be faster, only one is uploaded per frame, but need memory.
const MAX_PAGES = 16;
const MAX_BACKGROUND_PAGES = 6;	// few, because what is needed has to wait for them

export interface Resource { destroy(): void }

/** Page, corners of a rig, and an animation that is ready to be shown. */
export interface Gpu<P extends Resource, V extends Resource, C extends Resource> {
	/** Uploads and closes the picture. */
	page(bitmap: ImageBitmap): P;
	vertices(data: ArrayBuffer): V;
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
	run = 0;	// changes with every release, answers of older requests are ignored
	waiting = 0;	// pages and vertices that are not uploaded yet
	uploaded = 0;	// bytes
	readonly pages: (P | null)[];
	vertices: V | null = null;

	constructor(readonly atlas: string, readonly layout: GroupLayout) {
		this.rank = layout.level;
		this.pages = layout.pages.map(() => null);
		this.bytes = this.size();
	}

	size() { return this.layout.sizes.reduce((a, b) => a + b, this.layout.vertices); }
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
	data: AtlasData | null = null;
	groups: readonly Group<P, V>[] = [];
	animations: readonly Animation<P, V, C>[] = [];
	/** Things on the map that use it. */
	users = 0;
	prepared = -1;

	constructor(readonly name: string) {}

	get pending() { return this.state === "empty" || this.state === "loading"; }

	/** Animations it does not have are replaced by the first. */
	find(number: number): Animation<P, V, C> | null {
		const animation = this.animations[number];
		if (animation && !animation.failed) return animation;
		const idle = this.animations[0];
		return idle && !idle.failed ? idle : null;
	}
}

interface Upload<P, V> { readonly group: Group<P, V>; readonly index: number; readonly bitmap: ImageBitmap }
interface VertexUpload<P, V> { readonly group: Group<P, V>; readonly data: ArrayBuffer }

/**
 * Every frame: upload(), begin(), then choose(), prepare(), near() and far() for the things, then end().
 */
export class Library<P extends Resource, V extends Resource, C extends Resource> {
	readonly budget: Budget<Group<P, V>>;
	readonly missing = new Set<string>();
	/** Bytes on the graphics card. */
	uploaded = 0;
	readonly #assets: AssetSource;
	readonly #gpu: Gpu<P, V, C>;
	readonly #onRelease: (animation: Animation<P, V, C>) => void;
	readonly #atlases = new Map<string, Atlas<P, V, C>>();
	readonly #uploads: Upload<P, V>[] = [];
	readonly #vertexUploads: VertexUpload<P, V>[] = [];
	readonly #wantedGroups: Group<P, V>[] = [];
	readonly #wantedAtlases: Atlas<P, V, C>[] = [];
	#loadingPages = 0;
	#loadingAtlases = 0;
	#time = 0;
	#invisible = 0;	// things on the screen that can not be seen yet
	#ready: (() => void)[] = [];
	#destroyed = false;

	/** `onRelease` is called before a clip is destroyed: nothing may show it any more. */
	constructor(assets: AssetSource, gpu: Gpu<P, V, C>, limit: number, onRelease: (animation: Animation<P, V, C>) => void) {
		this.#assets = assets;
		this.#gpu = gpu;
		this.#onRelease = onRelease;
		this.budget = new Budget(limit);
	}

	atlas(name: string): Atlas<P, V, C> {
		let atlas = this.#atlases.get(name);
		if (!atlas) this.#atlases.set(name, atlas = new Atlas(name));
		return atlas;
	}

	/** Resolves after a frame in which everything on the screen could be seen, or can not be loaded. */
	ready(): Promise<void> {
		return this.#destroyed ? Promise.resolve() : new Promise(done => this.#ready.push(done));
	}

	begin() {
		this.#time++;
		this.#invisible = 0;
		for (const group of this.#wantedGroups) {
			group.rank = group.layout.level;
			group.wanted = false;
		}
		for (const atlas of this.#wantedAtlases) atlas.rank = 0;
		this.#wantedGroups.length = this.#wantedAtlases.length = 0;
	}

	/** What a thing on the screen shows: the animation it wants, or another one while that is loading. */
	choose(atlas: Atlas<P, V, C>, number: number, shown: Animation<P, V, C> | null): Animation<P, V, C> | null {
		const wanted = this.#want(atlas, number, NEEDED);
		if (wanted && (wanted.clip || this.#createClip(wanted))) return wanted;
		let other = shown?.clip ? shown : null;
		if (!other) for (const animation of atlas.animations) {
			if (!animation.clip) continue;
			other = animation;
			break;
		}
		if (other) this.#mark(other, NEEDED);
		else if (atlas.pending || wanted && !wanted.failed) this.#invisible++;
		return other;
	}

	/** Loads the animations that a thing on the screen can need at any time. */
	prepare(atlas: Atlas<P, V, C>) {
		if (atlas.prepared === this.#time) return;
		atlas.prepared = this.#time;
		for (let i = 0; i < CORE && i < atlas.animations.length; i++) this.#mark(atlas.animations[i]!, READY);
	}

	/** For a thing near the screen. */
	near(atlas: Atlas<P, V, C>, number: number) { this.#want(atlas, number, NEAR); }

	/** For all other things: nothing is loaded, but a special animation that is playing is kept longer. */
	far(atlas: Atlas<P, V, C>, number: number) {
		if (number >= CORE && atlas.data) this.#want(atlas, number, ACTION);
	}

	#want(atlas: Atlas<P, V, C>, number: number, rank: Rank): Animation<P, V, C> | null {
		if (atlas.state === "empty") {
			if (atlas.rank === 0) this.#wantedAtlases.push(atlas);
			if (rank > atlas.rank) atlas.rank = rank;
			return null;
		}
		const animation = atlas.find(number);
		if (animation) this.#mark(animation, rank);
		return animation;
	}

	#mark(animation: Animation<P, V, C>, rank: Rank) {
		for (const group of animation.groups) {
			group.used = this.#time;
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
		if (this.#loadGroups(NEEDED, MAX_PAGES) && this.#loadGroups(NEAR, MAX_BACKGROUND_PAGES)) this.#loadGroups(READY, MAX_BACKGROUND_PAGES);
		if (this.#invisible === 0 && this.#ready.length) {
			for (const done of this.#ready) done();
			this.#ready = [];
		}
	}

	#loadAtlases(rank: Rank) {
		for (const atlas of this.#wantedAtlases) {
			if (this.#loadingAtlases >= MAX_ATLASES) return;
			if (atlas.rank === rank && atlas.state === "empty") void this.#loadAtlas(atlas);
		}
	}

	async #loadAtlas(atlas: Atlas<P, V, C>) {
		atlas.state = "loading";
		this.#loadingAtlases++;
		try {
			const data = await this.#assets.atlas(atlas.name);
			if (this.#destroyed) return;
			if (data) {
				const layout = createLayout(data);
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
		for (const group of this.#wantedGroups) {
			if (group.rank !== rank || group.state !== "empty") continue;
			if (this.#loadingPages >= maximum) return false;
			if (this.budget.allows(group.bytes, rank)) this.#load(group);
		}
		return true;
	}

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
			this.#uploads.push({ group, index, bitmap });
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
			this.#vertexUploads.push({ group, data });
		} catch (error) {
			this.#loadingPages--;
			if (group.run === run) this.#fail(group, group.atlas, error);
		}
	}

	/** Sends at most one page to the graphics card, what is on the screen first. */
	upload() {
		const corners = takeFirst(this.#vertexUploads);
		if (corners) this.#finish(corners.group, corners.group.layout.vertices, () => { corners.group.vertices = this.#gpu.vertices(corners.data); });
		const page = takeFirst(this.#uploads);
		if (page) this.#finish(page.group, page.group.layout.sizes[page.index]!, () => { page.group.pages[page.index] = this.#gpu.page(page.bitmap); });
	}

	#finish(group: Group<P, V>, bytes: number, create: () => void) {
		this.#loadingPages--;
		try {
			create();
		} catch (error) {
			this.#fail(group, group.atlas, error);
			return;
		}
		group.uploaded += bytes;
		this.uploaded += bytes;
		if (--group.waiting === 0) group.state = "loaded";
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
		for (let i = this.#uploads.length; i--;) if (this.#uploads[i]!.group === group) {
			this.#uploads.splice(i, 1)[0]!.bitmap.close();
			this.#loadingPages--;
		}
		for (let i = this.#vertexUploads.length; i--;) if (this.#vertexUploads[i]!.group === group) {
			this.#vertexUploads.splice(i, 1);
			this.#loadingPages--;
		}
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

/** Removes and returns the one with the highest rank. */
function takeFirst<T extends { readonly group: Entry }>(list: T[]): T | undefined {
	if (!list.length) return undefined;
	let best = 0;
	for (let i = 1; i < list.length; i++) if (list[i]!.group.rank > list[best]!.group.rank) best = i;
	return list.splice(best, 1)[0];
}
