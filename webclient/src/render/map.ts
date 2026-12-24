// Where tiles are in the picture. Pixels are those of the world at zoom 1.
import type { Kind, Rect, Tile } from "../game/types.ts";

/** Half the width of a tile, the same as in the Flash client. */
export const TILE = 54;

export const tileX = (x: Tile, y: Tile) => TILE * (x - y);
export const tileY = (x: Tile, y: Tile) => TILE / 2 * (x + y);

/** The tile at a point, whole numbers. */
export const tileAt = (x: number, y: number) => ({ x: Math.round((y / (TILE / 2) + x / TILE) / 2) + 0, y: Math.round((y / (TILE / 2) - x / TILE) / 2) + 0 });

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

/** The part of the map that is not land, as few rectangles that do not overlap. */
export function outside(size: Tile, land: readonly Rect[]): Rect[] {
	const result: { x: Tile; y: Tile; width: Tile; height: Tile }[] = [];
	let above: typeof result = [];
	for (let y = 0; y < size; y++) {
		const row: typeof result = [];
		for (let x = 0; x < size; x++) {
			if (land.some(rect => x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height)) continue;
			const last = row.at(-1);
			if (last && last.x + last.width === x) last.width++;
			else row.push({ x, y, width: 1, height: 1 });
		}
		above = row.map(part => {
			const same = above.find(rect => rect.x === part.x && rect.width === part.width);
			if (same) same.height++;
			else result.push(part);
			return same ?? part;
		});
	}
	return result;
}
