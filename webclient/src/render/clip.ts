import { Container, Rectangle, Sprite, Texture } from "pixi.js";
import { buildingOffset } from "./layout.ts";
import type { TextureSource } from "pixi.js";
import type { AnimationLayout } from "./layout.ts";
import type { FrameData } from "./types.ts";

/** An animation that is on the graphics card. */
export interface Clip {
	/** Direction or orientation -> frames, only their number matters. */
	readonly states: readonly (readonly unknown[])[];
	readonly fps: number;
	/** Shows a frame. `node` is the result of the last call for the same thing and atlas, null at first or after a clip was released. */
	show(node: Container | null, parent: Container, state: number, frame: number): Container | null;
	/** Where the picture of a building is. */
	offset(state: number): readonly [number, number];
	destroy(): void;
}

/** Every frame is a picture. */
export class FrameClip implements Clip {
	readonly states: readonly (readonly FrameData[])[];
	readonly fps: number;
	readonly #scale: number;
	readonly #sources = new Map<number, TextureSource>();
	readonly #textures = new Map<FrameData, Texture>();	// made when first shown
	readonly #offsets: (readonly [number, number])[] = [];

	constructor(layout: AnimationLayout, fps: number, scale: number, sources: readonly TextureSource[]) {
		this.states = layout.states as readonly (readonly FrameData[])[];
		this.fps = fps;
		this.#scale = scale;
		layout.pages.forEach((page, i) => this.#sources.set(page, sources[i]!));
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
			texture = new Texture({ source: this.#sources.get(page)!, frame: new Rectangle(x, y, width, height) });
			this.#textures.set(frame, texture);
		}
		sprite.visible = true;
		sprite.texture = texture;
		sprite.scale.set(1 / this.#scale);
		sprite.position.set(frame[5] / this.#scale, frame[6] / this.#scale);
		return sprite;
	}

	offset(state: number) { return this.#offsets[state] ??= buildingOffset(this.states[state]!, this.#scale); }

	destroy() {
		for (const texture of this.#textures.values()) texture.destroy();
		this.#textures.clear();
	}
}
