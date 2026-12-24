import { Container } from "pixi.js";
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

/** The picture of a thing. Reads the thing, keeps nothing about the game. */
export class ThingView<T extends Subject = Thing> implements Candidate {
	readonly root = new Container();
	/** Position in pixels. */
	x = 0;
	y = 0;
	shown: PixiAnimation | null = null;
	readonly #body = new Container();
	readonly #offset = Math.random() * 10;	// seconds, so that not all move at the same time
	#tileX = NaN;
	#tileY = NaN;
	#node: Container | null = null;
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

	/** The setters of PixiJS do nothing if the value is the same. */
	show(animation: PixiAnimation | null, seconds: number) {
		const { thing, root } = this, clip = animation?.clip;
		root.visible = !!clip;
		if (!clip) return;
		root.position.set(this.x, this.y);
		root.zIndex = sortKey(thing.kind, this.#tileX, this.#tileY);
		root.scale.x = thing.mirrored ? -1 : 1;

		const state = (thing.kind.unit ? thing.direction : thing.orientation) % clip.states.length;
		const frame = frameAt(seconds + this.#offset, clip.fps, clip.states[state]!.length);
		if (animation === this.shown && state === this.#state && frame === this.#frame) return;
		if (!thing.kind.unit && (animation !== this.shown || state !== this.#state)) {
			const offset = clip.offset(state);
			this.#body.position.set(offset[0], offset[1]);
		}
		this.shown = animation;
		this.#state = state;
		this.#frame = frame;
		this.#node = clip.show(this.#node, this.#body, state, frame);
	}

	/** Whether the picture has something at a point of the world. */
	hit(x: number, y: number): boolean {
		const clip = this.shown?.clip, { root } = this;
		if (!clip || !root.visible) return false;
		const { position } = this.#body;
		return clip.hits(this.#state, this.#frame, (x - this.x) * root.scale.x - position.x, y - this.y - position.y);
	}

	/** Above the picture of a building, null while nothing is shown. The array is used again. */
	top(): readonly [number, number] | null {
		const clip = this.shown?.clip;
		if (!clip || !this.root.visible) return null;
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

	destroy() { this.root.destroy({ children: true }); }
}

const TOP: [number, number] = [0, 0];
