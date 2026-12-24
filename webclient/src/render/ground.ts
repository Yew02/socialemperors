import { Graphics } from "pixi.js";
import { corners, footprint } from "./map.ts";
import type { Thing, Tile } from "../game/types.ts";

const FIELD = 5;	// tiles

export function createGround(size: Tile): Graphics {
	const ground = new Graphics();
	ground.poly(corners(0, 0, size, size)).fill(0x7fae45);
	for (let x = 0; x < size; x += FIELD) for (let y = 0; y < size; y += FIELD) {
		if ((x + y) % (FIELD * 2) === 0) ground.poly(corners(x, y, Math.min(x + FIELD, size), Math.min(y + FIELD, size))).fill(0x86b54b);
	}
	return ground;
}

export function drawFootprints(graphics: Graphics, things: Iterable<Thing>) {
	graphics.clear();
	for (const { kind, x, y } of things) {
		if (!kind.unit) graphics.poly(footprint(kind, x, y)).stroke({ width: 2, color: 0xffffff });
	}
}
