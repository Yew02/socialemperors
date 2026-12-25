// Places rectangles on a page, in rows of similar height.
const ROUND = 8;	// px, rows have heights that can be used again

interface Row { readonly y: number; readonly height: number; end: number }

export class Shelves {
	#rows: Row[] = [];
	#bottom = 0;

	constructor(readonly width: number, readonly height: number) {}

	/** null: it does not fit */
	add(width: number, height: number): { readonly x: number; readonly y: number } | null {
		const rounded = Math.ceil(height / ROUND) * ROUND;
		let best: Row | undefined;
		for (const row of this.#rows) {
			if (row.height < height || row.height > rounded * 1.5 || row.end + width > this.width) continue;
			if (!best || row.height < best.height) best = row;
		}
		if (!best) {
			const space = this.height - this.#bottom;
			if (width > this.width || height > space) return null;
			this.#rows.push(best = { y: this.#bottom, height: Math.min(rounded, space), end: 0 });
			this.#bottom += best.height;
		}
		const x = best.end;
		best.end += width;
		return { x, y: best.y };
	}

	clear() {
		this.#rows = [];
		this.#bottom = 0;
	}
}
