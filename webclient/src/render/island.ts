// The ground of an island: 5 x 5 pieces, and the sea around it. The pictures are made by convert/ground.py.
import { Container, Graphics, ImageSource, Sprite, Texture } from "pixi.js";
import { corners, TILE, tileX, tileY } from "./map.ts";
import type { Island, Tile } from "../game/types.ts";

const PIECES = 5;
const EMPTY = 5;	// the sea
const WIDTH = 2160, HEIGHT = 1080;	// px of a piece
export const SEA = 0x2f96e6;	// the same as at the coast in the pictures
const PLAIN: Readonly<Record<string, number>> = { desert: 0xf0cb5c, ice: 0xf4fcff, mineral: 0x8c3912, jungle: 0x3e8f08 };	// until they are there

const files = import.meta.glob<string>("./original/ground/*.webp", { eager: true, import: "default", query: "?url" });
export const groundUrl = (terrain: string, piece: number) => files[`./original/ground/${terrain}-${piece}.webp`] ?? null;

async function load(url: string): Promise<Texture> {
	const answer = await fetch(url);
	if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
	const bitmap = await createImageBitmap(await answer.blob());
	return new Texture({ source: new ImageSource({ resource: bitmap, autoGenerateMipmaps: true }) });
}

/** Of a village: the same piece everywhere, Maps.addLandGraphic */
export const villageGround = (terrain: string): Pick<Island, "terrain" | "ground"> => ({ terrain, ground: Array<number>(PIECES * PIECES).fill(1) });

/** Config.BG_SKIN_COLORS: what is around a village */
export const AROUND: Readonly<Record<string, number>> = { grass: 0x669c2c, desert: 0xeabc4c, ice: 0xdfecf2, mineral: 0x863814, jungle: 0x398a00, clouds: 0xffffff };

export function createIslandGround(size: Tile, { terrain, ground }: Pick<Island, "terrain" | "ground">) {
	const root = new Container(), plain = new Graphics(), side = size / PIECES, textures = new Map<number, Promise<Texture>>();
	let destroyed = false;
	root.addChild(plain);
	const ready = ground.map(async (piece, i) => {
		if (piece === EMPTY) return;
		const x = i % PIECES * side, y = Math.floor(i / PIECES) * side, url = groundUrl(terrain, piece);
		plain.poly(corners(x, y, x + side, y + side)).fill(PLAIN[terrain] ?? 0x7fae45);
		if (!url) return console.error(`There is no picture of the ground ${terrain}-${piece}`);
		if (!textures.has(piece)) textures.set(piece, load(url));
		const texture = await textures.get(piece)!;
		if (destroyed) return;
		const sprite = new Sprite(texture);
		sprite.setSize(WIDTH + 2, HEIGHT + 1);	// no line between two of them
		sprite.position.set(tileX(x, y) - WIDTH / 2 - 1, tileY(x, y) - TILE / 2);
		root.addChild(sprite);
	});
	return {
		root,
		/** Also if a picture is missing. */
		ready: Promise.allSettled(ready).then(results => { for (const result of results) if (result.status === "rejected") console.error(result.reason); }),
		destroy() {
			destroyed = true;
			for (const texture of textures.values()) texture.then(one => one.destroy(true), () => {});
		},
	};
}
