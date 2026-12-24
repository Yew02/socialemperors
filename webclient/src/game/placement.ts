// The building that the player is placing.
import type { Footprint, Grid } from "./grid.ts";
import type { Building } from "./units.ts";
import type { Kind, Placement, Tile } from "./types.ts";

export class Placing {
	current: Placement | null = null;

	/** `obstacles`: what is in the way in addition to the buildings of the grid */
	constructor(readonly grid: Grid, readonly obstacles: (kind: Kind) => Iterable<Footprint>, readonly changed: () => void) {}

	/** Something new, or something out of the storage. */
	build(kind: Kind, stored: boolean) {
		this.grid.setObstacles(this.obstacles(kind));
		this.#set({ kind, thing: null, stored, ...this.grid.middle(kind), orientation: 0 });
	}

	move(thing: Building) { this.#set({ kind: thing.kind, thing, stored: false, x: thing.x, y: thing.y, orientation: thing.orientation }); }

	place(x: Tile, y: Tile) {
		const { current } = this;
		if (!current || current.waiting || current.x === x && current.y === y) return;
		this.#set({ ...current, x, y });
	}

	rotate() {
		const { current } = this;
		if (!current || current.waiting || current.kind.orientations < 2) return;
		this.#set({ ...current, orientation: (current.orientation + 1) % current.kind.orientations });
	}

	wait(waiting: boolean) {
		if (this.current) this.#set({ ...this.current, waiting });
	}

	/** Buildings or units have changed. */
	refresh() {
		const { current } = this;
		if (current && this.#allowed(current) !== current.allowed) this.#set(current);
	}

	end() {
		if (!this.current) return;
		this.current = null;
		this.changed();
	}

	#set(placement: Omit<Placement, "allowed" | "waiting"> & { readonly waiting?: boolean }) {
		this.current = { ...placement, waiting: placement.waiting ?? false, allowed: this.#allowed(placement) };
		this.changed();
	}

	#allowed({ kind, x, y, thing }: Pick<Placement, "kind" | "x" | "y" | "thing">) {
		if (thing && thing.x === x && thing.y === y) return true;	// it can always be turned, also where nothing can be built
		this.grid.setObstacles(this.obstacles(kind));
		return this.grid.fits(kind, x, y, thing);
	}
}
