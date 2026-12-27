import { Container, Rectangle, Sprite } from "pixi.js";
import type { Filter, Texture } from "pixi.js";
import { frameAt } from "./layout.ts";
import { sortKey, tileX, tileY } from "./map.ts";
import type { Thing } from "../game/types.ts";
import type { Clip } from "./clip.ts";
import type { Animation, Atlas } from "./library.ts";
import type { LifeBar } from "./damage.ts";
import type { Candidate } from "./picking.ts";
import type { Corners, Page } from "./pixiGpu.ts";

export type PixiAtlas = Atlas<Page, Corners, Clip>;
export type PixiAnimation = Animation<Page, Corners, Clip>;

/** What is drawn: a thing, or a building that is being placed. */
export type Subject = Pick<Thing, "kind" | "x" | "y" | "orientation" | "direction" | "mirrored" | "animation"> & { readonly lift?: number; readonly size?: number };

/** A small picture that is shown instead of an animation. Everything is relative to the thing. */
export interface StillOrMoving {
	readonly fps: number;
	/** Frames of the animation. There can be less pictures, every one stands for several frames. */
	readonly count: number;
	readonly pictures: readonly ({ readonly texture: Texture; readonly left: number; readonly top: number; readonly scale: number } | null)[];
	/** The middle of the upper edge. */
	readonly top: readonly [number, number];
	hits(x: number, y: number): boolean;
}

/** The picture of a thing. Reads the thing, keeps nothing about the game. */
export class ThingView<T extends Subject = Thing> implements Candidate {
	readonly root = new Container();
	/** Position in pixels. */
	x = 0;
	y = 0;
	shown: PixiAnimation | null = null;
	/** Shown instead of an animation while that is loading, or while the map is seen from far away. */
	miniature: StillOrMoving | null = null;
	/** What was here before, for example a building before its upgrade. It is shown until this can be seen. */
	previous: ThingView | null = null;
	/** What damage.ts shows on it at the moment. */
	bar: LifeBar | null = null;
	fire: Sprite | null = null;
	/** Lies on the ground: everybody else stands in front. */
	fallen = false;
	/** Some bosses are larger than others of their kind. */
	size = 1;
	glows = false;
	readonly #body = new Container();
	readonly #offset = Math.random() * 10;	// seconds, so that not all move at the same time
	#tileX = NaN;
	#tileY = NaN;
	#lift = 0;
	#node: Container | null = null;
	#small: Sprite | null = null;
	#state = -1;
	#frame = -1;
	#once = -1;	// animation that is not repeated
	#begun = NaN;	// seconds, NaN: when it is shown for the first time
	#again = false;
	#ended = false;
	#height = NaN;	// of a unit, the same in all animations

	constructor(readonly thing: T, readonly atlas: PixiAtlas) {
		this.root.visible = false;
		this.root.addChild(this.#body);
	}

	get unit() { return this.thing.kind.unit; }
	get depth() { return this.root.zIndex; }

	/** Returns whether it has moved. */
	move(): boolean {
		const { x, y, lift = 0 } = this.thing;
		if (x === this.#tileX && y === this.#tileY && lift === this.#lift) return false;
		this.#tileX = x;
		this.#tileY = y;
		this.#lift = lift;
		this.x = tileX(x, y);
		this.y = tileY(x, y) - lift;
		return true;
	}

	hide() { this.root.visible = false; }

	/** Where the picture of a building begins, relative to it. */
	get corner(): { readonly x: number; readonly y: number } { return this.#body.position; }
	/** Whether a building shows its other side. */
	get turned() { return this.#state === 1; }

	/** Direction or orientation, `count`: how many the atlas has */
	stateOf(count: number) {
		const { kind, direction, orientation } = this.thing;
		return (kind.unit ? direction : orientation) % count;
	}

	/** Dying has only one direction. The converter let it play on from one direction to the next, only the first one begins
	 * with its first frame and ends on the ground. */
	#stateIn({ layout: { number } }: PixiAnimation, count: number) { return this.unit && number === DYING ? 0 : this.stateOf(count); }

	#place() {
		const { thing, root } = this;
		root.position.set(this.x, this.y);
		root.zIndex = sortKey(thing.kind, this.#tileX, this.#tileY) - (this.fallen ? FALLEN : 0);
		const size = this.size * (thing.size ?? 1);
		root.scale.set(thing.mirrored ? -size : size, size);
	}

	/** From its first frame to the last one, which stays. If it is still playing it goes on, and begins again at its end. */
	playOnce(number: number) {
		this.#again = this.#once === number && !this.#ended;
		if (this.#again) return;
		this.#once = number;
		this.#begun = NaN;
		this.#ended = false;
	}

	/** Animations are repeated again, except for this one. */
	keepOnce(number: number) { if (this.#once !== number) this.#once = -1; }

	#frameOf(number: number, seconds: number, fps: number, count: number) {
		if (number !== this.#once) return frameAt(seconds + this.#offset, fps, count);
		if (Number.isNaN(this.#begun)) this.#begun = seconds;
		const length = count / fps;
		if (seconds - this.#begun >= length) {
			if (this.#again) this.#begun = Math.max(this.#begun + length, seconds - length);
			else this.#ended = true;
			this.#again = false;
		}
		return Math.max(0, Math.min(Math.floor((seconds - this.#begun) * fps), count - 1));
	}

	/** The setters of PixiJS do nothing if the value is the same. */
	show(animation: PixiAnimation | null, seconds: number) {
		const { root } = this, clip = animation?.clip;
		root.visible = !!clip;
		if (!clip) return;
		this.#place();
		if (this.miniature) this.clearMiniature();

		const state = this.#stateIn(animation, clip.states.length);
		const frame = this.#frameOf(animation.layout.number, seconds, clip.fps, clip.states[state]!.length);
		if (animation === this.shown && state === this.#state && frame === this.#frame) return;
		if (animation !== this.shown || state !== this.#state) {
			const offset = clip.offset(state);
			this.#body.position.set(offset[0], offset[1]);
		}
		this.shown = animation;
		this.#state = state;
		this.#frame = frame;
		this.#node = clip.show(this.#node, this.#body, state, frame);
		if (this.glows) this.#measure();
	}

	/** What the filter needs: PixiJS does not know how large a rig is. */
	#measure() {
		const area = this.#state < 0 ? null : this.shown?.clip?.bounds(this.#state, this.#frame);
		this.root.filterArea = area ? new Rectangle(area[0] - MARGIN, area[1] - MARGIN, area[2] - area[0] + MARGIN * 2, area[3] - area[1] + MARGIN * 2) : undefined!;
	}

	/** null: none */
	glow(filter: Filter | null) {
		this.glows = !!filter;
		this.root.filters = filter ? [filter] : [];
		if (filter) this.#measure();
	}

	showMiniature(miniature: StillOrMoving, seconds: number) {
		if (this.shown) this.clear();
		this.miniature = miniature;
		this.#place();
		const { fps, count, pictures } = miniature;
		// the same moment as in the normal pictures, so that nothing jumps when zooming
		const picture = pictures[Math.floor(frameAt(seconds + this.#offset, fps, count) * pictures.length / count)];
		this.root.visible = true;
		const small = this.#small ??= this.root.addChild(new Sprite());
		small.visible = !!picture;
		if (!picture) return;
		small.texture = picture.texture;
		small.position.set(picture.left, picture.top);
		small.scale.set(picture.scale);
	}

	/** Whether the picture has something at a point of the world. */
	hit(x: number, y: number): boolean {
		const clip = this.shown?.clip, { root } = this;
		if (!root.visible) return false;
		if (this.miniature) return this.miniature.hits((x - this.x) / root.scale.x, (y - this.y) / root.scale.y);
		if (!clip) return false;
		const { position } = this.#body;
		return clip.hits(this.#state, this.#frame, (x - this.x) / root.scale.x - position.x, (y - this.y) / root.scale.y - position.y);
	}

	/** Above the picture, null while nothing is shown. The array is used again. */
	top(): readonly [number, number] | null {
		const clip = this.shown?.clip;
		if (!this.root.visible) return null;
		if (this.unit) {
			if (clip && Number.isNaN(this.#height)) this.#height = -clip.top(this.#state)[1];
			const height = Number.isNaN(this.#height) ? -(this.miniature?.top[1] ?? 0) : this.#height;
			TOP[0] = this.x;
			TOP[1] = this.y - height * this.size;
			return TOP;
		}
		if (this.miniature) {
			TOP[0] = this.x + this.miniature.top[0];
			TOP[1] = this.y + this.miniature.top[1];
			return TOP;
		}
		if (!clip) return null;
		const top = clip.top(this.#state), { position } = this.#body;
		TOP[0] = this.x + position.x + top[0];
		TOP[1] = this.y + position.y + top[1];
		return TOP;
	}

	/** px above the ground, a guess while nothing is shown. */
	height(): number {
		const top = this.top();
		return top ? Math.max(this.y - top[1], 0) : UNKNOWN_HEIGHT;
	}

	/** Shows nothing any more, so that what was shown can be released. */
	clear() {
		this.shown = null;
		this.#node?.destroy();
		this.#node = null;
		if (this.glows) this.#measure();
	}

	clearMiniature() {
		this.miniature = null;
		this.#small?.destroy();
		this.#small = null;
	}

	destroy() {
		this.previous?.destroy();
		this.previous = null;
		this.root.destroy({ children: true });
	}
}

export const DYING = 3;	// ANIMATION_DYING
const TOP: [number, number] = [0, 0];
const UNKNOWN_HEIGHT = 60;	// px
const MARGIN = 20;	// px, only every few frames of a rig are measured
const FALLEN = 0.4;	// of a tile
