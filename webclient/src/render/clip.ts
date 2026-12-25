import { Container, Rectangle, Sprite, Texture } from "pixi.js";
import { buildingOffset, pictureTop } from "./layout.ts";
import { hitsFrame } from "./picking.ts";
import type { AnimationLayout } from "./layout.ts";
import type { Page } from "./pixiGpu.ts";
import type { FrameData } from "./types.ts";

/** An animation that is on the graphics card. */
export interface Clip {
	/** Direction or orientation -> frames, only their number matters. */
	readonly states: readonly (readonly unknown[])[];
	readonly fps: number;
	/** Shows a frame. `node` is the result of the last call for the same thing and atlas, null at first or after a clip was released. */
	show(node: Container | null, parent: Container, state: number, frame: number): Container | null;
	/** Where the picture of a building is, 0 for units. */
	offset(state: number): readonly [number, number];
	/** The middle of the upper edge of the picture, relative to the thing. */
	top(state: number): readonly [number, number];
	/** Whether something is there. The point is relative to the thing, without offset(). */
	hits(state: number, frame: number, x: number, y: number): boolean;
	/** What a frame covers, relative to the thing without offset(): left, top, right, bottom. null: nothing to see */
	bounds(state: number, frame: number): Bounds | null;
	destroy(): void;
}

export type Bounds = readonly [number, number, number, number];

/** Every frame is a picture. */
export class FrameClip implements Clip {
	readonly states: readonly (readonly FrameData[])[];
	readonly fps: number;
	readonly #base: readonly (readonly FrameData[])[];
	readonly #scale: number;
	readonly #pages = new Map<number, Page>();
	readonly #textures = new Map<FrameData, Texture>();	// made when first shown
	readonly #offsets: (readonly [number, number])[] = [];
	readonly #tops: (readonly [number, number])[] = [];

	constructor(layout: AnimationLayout, fps: number, scale: number, pages: readonly Page[]) {
		this.states = layout.states as readonly (readonly FrameData[])[];
		this.#base = layout.base;
		this.fps = fps;
		this.#scale = scale;
		layout.pages.forEach((page, i) => this.#pages.set(page, pages[i]!));
	}

	show(node: Container | null, parent: Container, state: number, number: number): Container | null {
		const frame = this.states[state]![number];
		if (!frame) {
			if (node) node.visible = false;
			return node;
		}
		const sprite = node as Sprite | null ?? parent.addChild(new Sprite());
		let texture = this.#textures.get(frame);
		if (!texture) {
			const [page, x, y, width, height] = frame;
			texture = new Texture({ source: this.#pages.get(page)!.source, frame: new Rectangle(x, y, width, height) });
			this.#textures.set(frame, texture);
		}
		sprite.visible = true;
		sprite.texture = texture;
		sprite.scale.set(1 / this.#scale);
		sprite.position.set(frame[5] / this.#scale, frame[6] / this.#scale);
		return sprite;
	}

	offset(state: number) { return this.#offsets[state] ??= buildingOffset(this.#base[state], this.#scale); }

	top(state: number) { return this.#tops[state] ??= pictureTop(this.#base[state] ?? this.states[state], this.#scale); }

	hits(state: number, number: number, x: number, y: number): boolean {
		const frame = this.states[state]?.[number];
		return !!frame && hitsFrame(frame, this.#scale, this.#pages.get(frame[0])!.mask, x, y);
	}

	bounds(state: number, number: number): Bounds | null {
		const frame = this.states[state]?.[number], scale = this.#scale;
		if (!frame) return null;
		const [, , , width, height, x, y] = frame;
		return [x / scale, y / scale, (x + width) / scale, (y + height) / scale];
	}

	destroy() {
		for (const texture of this.#textures.values()) texture.destroy();
		this.#textures.clear();
	}
}
