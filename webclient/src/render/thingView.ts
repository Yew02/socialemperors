import { Container } from "pixi.js";
import { frameAt } from "./layout.ts";
import { sortKey, tileX, tileY } from "./map.ts";
import type { Thing } from "../game/types.ts";
import type { Clip } from "./clip.ts";
import type { Animation, Atlas } from "./library.ts";
import type { Corners, Page } from "./pixiGpu.ts";

export type PixiAtlas = Atlas<Page, Corners, Clip>;
export type PixiAnimation = Animation<Page, Corners, Clip>;

/** The picture of a thing. Reads the thing, keeps nothing about the game. */
export class ThingView {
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

	constructor(readonly thing: Thing, readonly atlas: PixiAtlas) {
		this.root.visible = false;
		this.root.addChild(this.#body);
	}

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

	/** Shows nothing any more, so that what was shown can be released. */
	clear() {
		this.shown = null;
		this.#node?.destroy();
		this.#node = null;
	}

	destroy() { this.root.destroy({ children: true }); }
}
