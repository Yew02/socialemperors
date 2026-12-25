// The arrow that shows where units are going, CursorMC of the Flash client.
import { CanvasSource, Container, Sprite, Texture } from "pixi.js";
import { tileX, tileY } from "./map.ts";
import file from "./original/destination.webp";

const SCALE = 0.5;	// the file has twice the size
const LOOP = 17 / 30;	// seconds: 17 frames, in which it grows and shrinks twice
const LOOPS = 2;
const GROWTH = 0.3;
const HEIGHT = 9;	// px on the screen between the middle of the arrow and the ground

/** null: it is over */
export const sizeAt = (seconds: number): number | null =>
	seconds >= LOOP * LOOPS ? null : 1 + GROWTH * (1 - Math.abs(1 - seconds / LOOP * 4 % 2));

export class Destination {
	readonly root = new Container();
	#sprite: Sprite | null = null;
	#age = Infinity;
	#destroyed = false;

	constructor() { this.root.visible = false; }

	async load() {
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
	}

	/** (x, y): tile */
	show(x: number, y: number) {
		this.root.position.set(tileX(x, y), tileY(x, y));
		this.#age = 0;
	}

	update(elapsed: number, zoom: number) {
		const size = sizeAt(this.#age);
		this.#age += elapsed;
		this.root.visible = size !== null;
		if (size === null) return;
		this.root.scale.set(1 / zoom);	// as large on the screen as the mouse
		this.#sprite?.scale.set(SCALE * size);
		this.#sprite?.position.set(0, -HEIGHT);
	}

	destroy() {
		this.#destroyed = true;
		this.#sprite?.destroy({ texture: true, textureSource: true });
	}
}
