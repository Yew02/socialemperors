import { Graphics } from "pixi.js";
import { corners, footprint, outside } from "./map.ts";
import type { Rect, Thing, Tile } from "../game/types.ts";

const FIELD = 5;	// tiles
const SHADE = 0x10261a;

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

/** Where the player can not build. What can be bought is brighter, with a border. */
export function drawForeignLand(graphics: Graphics, size: Tile, land: readonly Rect[], offered: readonly Rect[]) {
	graphics.clear();
	const polygon = ({ x, y, width, height }: Rect) => corners(x, y, x + width, y + height);
	const dark = outside(size, [...land, ...offered]);
	for (const rect of dark) graphics.poly(polygon(rect));
	if (dark.length) graphics.fill({ color: SHADE, alpha: 0.45 });
	if (!offered.length) return;
	for (const rect of offered) graphics.poly(polygon(rect));
	graphics.fill({ color: SHADE, alpha: 0.22 });
	for (const rect of offered) graphics.poly(polygon(rect));
	graphics.stroke({ width: 3, color: 0xfff2a8, alpha: 0.7, alignment: 1 });
}
