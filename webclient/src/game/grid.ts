// Which tiles are land and which are covered by buildings.
import type { Kind, Rect, Thing, Tile } from "./types.ts";

export const SIZE: Tile = 100;
// Tiles are also numbers. There is a border around the map, so that nobody has to check for its edge at every step.
export const ROW = SIZE + 2;
export const TILES = ROW * ROW;
export const tileAt = (x: Tile, y: Tile) => (y + 1) * ROW + x + 1;
export const tileX = (tile: number): Tile => tile % ROW - 1;
export const tileY = (tile: number): Tile => (tile / ROW | 0) - 1;

export type Footprint = Pick<Thing, "x" | "y"> & { readonly kind: Pick<Kind, "width" | "height"> };

/** Tiles between two footprints: 0 if they overlap, 1 if they touch. */
export function gap(a: Footprint, b: Footprint): number {
	const ax = Math.round(a.x), ay = Math.round(a.y), bx = Math.round(b.x), by = Math.round(b.y);
	return Math.max(0, ax - a.kind.width + 1 - bx, bx - b.kind.width + 1 - ax, ay - a.kind.height + 1 - by, by - b.kind.height + 1 - ay);
}

export const onMap = (x: Tile, y: Tile) => x >= 0 && y >= 0 && x < SIZE && y < SIZE;

export class Grid {
	/** Buildings on each tile, 0: units can walk here. Old saves have some that overlap, so a yes or no is not enough. */
	readonly buildings = new Uint16Array(TILES);
	readonly #land = new Uint8Array(TILES);
	readonly #obstacles = new Uint8Array(TILES);

	constructor(land: readonly Rect[]) {
		for (let i = 0; i < ROW; i++) for (const tile of [i, TILES - 1 - i, i * ROW, i * ROW + ROW - 1]) this.buildings[tile] = 1;
		this.setLand(land);
	}

	setLand(land: readonly Rect[]) {
		this.#land.fill(0);
		for (const { x, y, width, height } of land) this.#fill(this.#land, x, y, x + width - 1, y + height - 1, () => 1);
	}

	add(building: Footprint) { this.#cover(building, 1); }
	remove(building: Footprint) { this.#cover(building, -1); }

	/** Units can not walk here. Everything outside of the map is blocked. */
	blocked(x: Tile, y: Tile) { return !onMap(x, y) || this.buildings[tileAt(x, y)]! > 0; }

	/** Tells what is in the way of new buildings in addition to those that are here. */
	setObstacles(obstacles: Iterable<Footprint>) {
		this.#obstacles.fill(0);
		for (const { kind, x, y } of obstacles) this.#fill(this.#obstacles, x - kind.width + 1, y - kind.height + 1, x, y, () => 1);
	}

	/** Whether a unit can stand here with all of its tiles. */
	hasRoom({ width, height }: Footprint["kind"], x: Tile, y: Tile): boolean {
		for (let row = y - height + 1; row <= y; row++) {
			for (let column = x - width + 1; column <= x; column++) if (this.blocked(column, row)) return false;
		}
		return true;
	}

	/** Whether it can be placed here. Units do not need land. `own`: a building that would leave its place for that. */
	fits(kind: Kind, x: Tile, y: Tile, own: Footprint | null): boolean {
		for (let row = y - kind.height + 1; row <= y; row++) {
			for (let column = x - kind.width + 1; column <= x; column++) {
				if (!onMap(column, row)) return false;
				const tile = tileAt(column, row);
				if (!this.#land[tile] && !kind.unit) return false;
				const left = own !== null && covers(own, column, row);
				if (this.buildings[tile]! > (left ? 1 : 0) || this.#obstacles[tile] && !left) return false;
			}
		}
		return true;
	}

	/** Position for something of this kind close to the middle of the land, a free one if there is any. */
	middle(kind: Kind): { readonly x: Tile; readonly y: Tile } {
		let count = 0, sumX = 0, sumY = 0;
		for (let tile = 0; tile < TILES; tile++) {
			if (!this.#land[tile]) continue;
			count++;
			sumX += tileX(tile);
			sumY += tileY(tile);
		}
		const middleX = (count ? sumX / count : SIZE / 2) + (kind.width - 1) / 2;
		const middleY = (count ? sumY / count : SIZE / 2) + (kind.height - 1) / 2;
		let best = Infinity, x = Math.round(middleX), y = Math.round(middleY);
		for (let tile = 0; tile < TILES; tile++) {
			const column = tileX(tile), row = tileY(tile);
			const distance = (column - middleX) ** 2 + (row - middleY) ** 2;
			if (distance >= best || !this.fits(kind, column, row, null)) continue;
			best = distance;
			x = column;
			y = row;
		}
		return { x, y };
	}

	/** Whether the straight line only touches free tiles. Through a corner: all 4 tiles around it must be free. */
	sees(fromX: number, fromY: number, toX: number, toY: number): boolean {
		const startX = Math.round(fromX), startY = Math.round(fromY), { buildings } = this;
		if (this.blocked(startX, startY)) return false;
		const dx = toX - fromX, dy = toY - fromY, stepX = Math.sign(dx), stepY = Math.sign(dy) * ROW;
		// Part of the line up to the next border of a tile, and between two of them.
		let nextX = dx ? (startX + Math.sign(dx) / 2 - fromX) / dx : Infinity;
		let nextY = dy ? (startY + Math.sign(dy) / 2 - fromY) / dy : Infinity;
		const perX = Math.abs(1 / dx), perY = Math.abs(1 / dy);
		let tile = tileAt(startX, startY);
		let left = Math.abs(Math.round(toX) - startX) + Math.abs(Math.round(toY) - startY);
		while (left > 0) {
			if (Math.abs(nextX - nextY) < 1e-9) {
				if (buildings[tile + stepX] || buildings[tile + stepY]) return false;
				tile += stepX + stepY;
				nextX += perX;
				nextY += perY;
				left -= 2;
			} else if (nextX < nextY) {
				tile += stepX;
				nextX += perX;
				left--;
			} else {
				tile += stepY;
				nextY += perY;
				left--;
			}
			if (buildings[tile]) return false;
		}
		return true;
	}

	#cover({ kind, x, y }: Footprint, change: number) {
		this.#fill(this.buildings, x - kind.width + 1, y - kind.height + 1, x, y, value => value + change);
	}

	#fill(tiles: Uint8Array | Uint16Array, left: Tile, top: Tile, right: Tile, bottom: Tile, value: (old: number) => number) {
		for (let y = Math.max(top, 0); y <= Math.min(bottom, SIZE - 1); y++) {
			for (let x = Math.max(left, 0); x <= Math.min(right, SIZE - 1); x++) tiles[tileAt(x, y)] = value(tiles[tileAt(x, y)]!);
		}
	}
}

const covers = ({ kind, x, y }: Footprint, column: Tile, row: Tile) =>
	column <= x && column > x - kind.width && row <= y && row > y - kind.height;
