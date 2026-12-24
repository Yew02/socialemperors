// Decides which textures are released. Knows nothing about PixiJS or atlases.

/** How much something is wanted. What has a lower rank is released first. */
export type Rank = 0 | 1 | 2 | 3 | 4 | 5;
// nothing on or near the screen uses these
export const SPECIAL = 0;	// special animation that is not playing
export const ACTION = 1;	// walk and attack, or a special animation that is playing
export const IDLE = 2;
// these are loaded if the budget allows it
export const READY = 3;	// a thing on the screen could need it soon
export const NEAR = 4;	// used by a thing near the screen
/** On the screen: always loaded, never released. */
export const NEEDED = 5;

export interface Entry {
	rank: Rank;
	/** Time of the last use, any unit. */
	used: number;
	/** Only Budget changes it after add(). */
	bytes: number;
}

const NOTHING: readonly never[] = [];

/**
 * The limit is where cleaning up begins, not a maximum: what is on the screen may exceed it.
 * Things do not get loaded and released in turns: loading something may only push out what has
 * a lower rank, and release() only takes as much as is necessary.
 */
export class Budget<E extends Entry> {
	limit: number;
	/** Bytes of everything, including what is still loading. */
	used = 0;
	readonly #entries = new Set<E>();
	readonly #ranks = [0, 0, 0, 0, 0, 0];	// bytes of each

	constructor(limit: number) { this.limit = limit; }

	add(entry: E) {
		if (this.#entries.has(entry)) return;
		this.#entries.add(entry);
		this.used += entry.bytes;
		this.#ranks[entry.rank]! += entry.bytes;
	}

	remove(entry: E) {
		if (!this.#entries.delete(entry)) return;
		this.used -= entry.bytes;
		this.#ranks[entry.rank]! -= entry.bytes;
	}

	resize(entry: E, bytes: number) {
		if (this.#entries.has(entry)) {
			this.used += bytes - entry.bytes;
			this.#ranks[entry.rank]! += bytes - entry.bytes;
		}
		entry.bytes = bytes;
	}

	/** Call after ranks have changed, before allows() and excess(). */
	count() {
		this.#ranks.fill(0);
		for (const entry of this.#entries) this.#ranks[entry.rank]! += entry.bytes;
	}

	/** Whether something new may be loaded, perhaps in exchange for things with a lower rank. */
	allows(bytes: number, rank: Rank): boolean {
		if (rank === NEEDED) return true;
		let after = this.used + bytes;
		for (let lower = 0; lower < rank; lower++) after -= this.#ranks[lower]!;
		return after <= this.limit;
	}

	/** What has to be released now, in this order. The caller releases it and calls remove(). */
	excess(): readonly E[] {
		let over = this.used - this.limit;
		if (over <= 0 || this.used <= this.#ranks[NEEDED]!) return NOTHING;
		const entries = [...this.#entries].filter(entry => entry.rank !== NEEDED && entry.bytes > 0)
			.sort((a, b) => a.rank - b.rank || a.used - b.used);
		const result: E[] = [];
		for (const entry of entries) {
			if (over <= 0) break;
			result.push(entry);
			over -= entry.bytes;
		}
		return result;
	}
}
