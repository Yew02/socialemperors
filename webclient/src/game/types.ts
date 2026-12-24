// What the other layers know about the game. Only types: no code, no PixiJS, no DOM, no network.

/** Tiles per side of the map. Tile coordinates are the middle of a tile. */
export type Tile = number;

export type Orientation = number;	// of buildings: 0 or 1

/** The first 3 exist for every unit, larger numbers are special (die, special attacks). */
export type AnimationId = number;

/** 0 up, 1 up side, 2 side, 3 down side, 4 down. The other 3 are mirrored. */
export type Direction = 0 | 1 | 2 | 3 | 4;

/** A type of building or unit. */
export interface Kind {
	readonly id: number;
	readonly name: string;
	/** Name of the atlas. Several kinds can have the same. */
	readonly image: string;
	readonly unit: boolean;
	readonly width: Tile;
	readonly height: Tile;
	/** Tiles per second = velocity * 0.35 */
	readonly velocity: number;
}

/** A building or unit on the map. Only the game changes it, everybody else reads. */
export interface Thing {
	readonly id: number;	// unique in this World, never used again
	readonly kind: Kind;
	/** Front (largest) corner of the footprint. Units have fractions while walking. */
	readonly x: Tile;
	readonly y: Tile;
	readonly orientation: Orientation;
	readonly direction: Direction;
	readonly mirrored: boolean;
	readonly animation: AnimationId;
}

/** What the server sends. */
export interface VillageData {
	readonly level: number;
	/** kind, x, y, orientation */
	readonly items: readonly (readonly [number, number, number, number])[];
	readonly kinds: Readonly<Record<string, Omit<Kind, "id">>>;
}

/** Everything a player (or a test) can do. The user interface has no other way to change the game. */
export type Action =
	| { readonly type: "animate"; readonly animation: AnimationId }	// all units
	| { readonly type: "addUnits"; readonly count: number };	// for performance tests: the largest units of the village, near the middle

export type GameEvent =
	| { readonly type: "added"; readonly thing: Thing }
	| { readonly type: "removed"; readonly thing: Thing };

export interface World {
	readonly size: Tile;
	readonly level: number;
	/** In the order they were added. */
	readonly things: ReadonlyMap<number, Thing>;
	dispatch(action: Action): void;
	/** Moves the time on. Positions, directions and animations change, events are sent during the call. */
	update(seconds: number): void;
	/** Returns the function that stops it. */
	listen(listener: (event: GameEvent) => void): () => void;
}

/** src/game/world.ts exports: createWorld */
export type CreateWorld = (village: VillageData, options?: { readonly random?: () => number }) => World;
