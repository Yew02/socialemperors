// Where tiles are in the picture. Pixels are those of the world at zoom 1.
import type { Kind, Tile } from "../game/types.ts";

/** Half the width of a tile, the same as in the Flash client. */
export const TILE = 54;

export const tileX = (x: Tile, y: Tile) => TILE * (x - y);
export const tileY = (x: Tile, y: Tile) => TILE / 2 * (x + y);

/** What is drawn later has a larger key. (x, y) is the front tile, the middle of the footprint decides. */
export const sortKey = (kind: Kind, x: Tile, y: Tile) => x + y - (kind.width + kind.height) / 2;

/** The outline of an area in pixels, for Graphics.poly(). Tile coordinates are the middle of a tile. */
export function corners(x0: Tile, y0: Tile, x1: Tile, y1: Tile): number[] {
	return [
		tileX(x0, y0), tileY(x0, y0) - TILE / 2, tileX(x1, y0), tileY(x1, y0) - TILE / 2,
		tileX(x1, y1), tileY(x1, y1) - TILE / 2, tileX(x0, y1), tileY(x0, y1) - TILE / 2,
	];
}

export const footprint = (kind: Kind, x: Tile, y: Tile) => corners(x - kind.width + 1, y - kind.height + 1, x + 1, y + 1);
