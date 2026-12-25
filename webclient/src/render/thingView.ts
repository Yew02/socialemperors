import { Container, Sprite } from "pixi.js";
import type { Texture } from "pixi.js";
import { frameAt } from "./layout.ts";
import { sortKey, tileX, tileY } from "./map.ts";
import type { Thing } from "../game/types.ts";
import type { Clip } from "./clip.ts";
import type { Animation, Atlas } from "./library.ts";
import type { Candidate } from "./picking.ts";
import type { Corners, Page } from "./pixiGpu.ts";

export type PixiAtlas = Atlas<Page, Corners, Clip>;
export type PixiAnimation = Animation<Page, Corners, Clip>;

/** What is drawn: a thing, or a building that is being placed. */
export type Subject = Pick<Thing, "kind" | "x" | "y" | "orientation" | "direction" | "mirrored" | "animation">;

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
	readonly #body = new Container();
	readonly #offset = Math.random() * 10;	// seconds, so that not all move at the same time
	#tileX = NaN;
	#tileY = NaN;
	#node: Container | null = null;
	#small: Sprite | null = null;
	#state = -1;
	#frame = -1;

	constructor(readonly thing: T, readonly atlas: PixiAtlas) {
		this.root.visible = false;
		this.root.addChild(this.#body);
	}

	get unit() { return this.thing.kind.unit; }
	get depth() { return this.root.zIndex; }

	/** Returns whether it has moved. */
	move(): boolean {
		const { x, y } = this.thing;
		if (x === this.#tileX && y === this.#tileY) return false;
		this.#tileX = x;
		this.#tileY = y;
		this.x = tileX(x, y);
		this.y = tileY(x, y);
		return true;
	}

	hide() { this.root.visible = false; }

	/** Direction or orientation, `count`: how many the atlas has */
	stateOf(count: number) {
		const { kind, direction, orientation } = this.thing;
		return (kind.unit ? direction : orientation) % count;
	}

	#place() {
		const { thing, root } = this;
		root.position.set(this.x, this.y);
		root.zIndex = sortKey(thing.kind, this.#tileX, this.#tileY);
		root.scale.x = thing.mirrored ? -1 : 1;
	}

	/** The setters of PixiJS do nothing if the value is the same. */
	show(animation: PixiAnimation | null, seconds: number) {
		const { root } = this, clip = animation?.clip;
		root.visible = !!clip;
		if (!clip) return;
		this.#place();
		if (this.miniature) this.clearMiniature();

		const state = this.stateOf(clip.states.length);
		const frame = frameAt(seconds + this.#offset, clip.fps, clip.states[state]!.length);
		if (animation === this.shown && state === this.#state && frame === this.#frame) return;
		if (animation !== this.shown || state !== this.#state) {
			const offset = clip.offset(state);
			this.#body.position.set(offset[0], offset[1]);
		}
		this.shown = animation;
		this.#state = state;
		this.#frame = frame;
		this.#node = clip.show(this.#node, this.#body, state, frame);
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
		if (this.miniature) return this.miniature.hits((x - this.x) * root.scale.x, y - this.y);
		if (!clip) return false;
		const { position } = this.#body;
		return clip.hits(this.#state, this.#frame, (x - this.x) * root.scale.x - position.x, y - this.y - position.y);
	}

	/** Above the picture of a building, null while nothing is shown. The array is used again. */
	top(): readonly [number, number] | null {
		const clip = this.shown?.clip;
		if (!this.root.visible) return null;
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

	/** Shows nothing any more, so that what was shown can be released. */
	clear() {
		this.shown = null;
		this.#node?.destroy();
		this.#node = null;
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

const TOP: [number, number] = [0, 0];
