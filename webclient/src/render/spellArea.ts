// The magic circle under the mouse while the player chooses a place for a spell, AOEMC of the Flash client.
import { CanvasSource, Container, Sprite, Texture } from "pixi.js";
import { tileX, tileY } from "./map.ts";
import file from "./original/spell-area.webp";
import type { Tile } from "../game/types.ts";

const SCALE = 0.5;	// the file has twice the size
const TILES = 5;	// that the picture is made for, with one more around it

export class SpellArea {
	readonly root = new Container();
	#loading = false;
	#destroyed = false;
	#sprite: Sprite | null = null;

	constructor() { this.root.visible = false; }

	async #load() {
		this.#loading = true;
		const image = new Image();
		image.src = file;
		await image.decode();
		if (this.#destroyed) return;
		const canvas = document.createElement("canvas");
		canvas.width = image.width;
		canvas.height = image.height;
		canvas.getContext("2d")!.drawImage(image, 0, 0);
		this.#sprite = this.root.addChild(new Sprite(new Texture({ source: new CanvasSource({ resource: canvas }) })));
		this.#sprite.anchor.set(0.5);
		this.#sprite.scale.set(SCALE);
	}

	/** area: tiles in a line, null: no spell */
	update(area: number | null, at: { readonly x: Tile; readonly y: Tile } | null) {
		this.root.visible = area !== null && at !== null;
		if (area === null) return;
		if (!this.#loading) this.#load().catch((error: unknown) => console.warn("The area of a spell can not be shown", error));
		if (!at) return;
		this.root.position.set(tileX(at.x, at.y), tileY(at.x, at.y));
		this.root.scale.set((area + 1) / TILES);
	}

	destroy() {
		this.#destroyed = true;
		this.#sprite?.destroy({ texture: true, textureSource: true });
	}
}
