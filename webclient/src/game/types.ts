// What the other layers know about the game. Only types: no code, no PixiJS, no DOM, no network.
// The meaning of the data from the server is in webclient/API.md.

/** Tiles per side of the map. Tile coordinates are the middle of a tile. */
export type Tile = number;

/** Which side of a building is seen: 0 to Kind.orientations - 1. The footprint stays the same. */
export type Orientation = number;

/** The first 3 exist for every unit, larger numbers are special (die, special attacks). */
export type AnimationId = number;

/** 0 up, 1 up side, 2 side, 3 down side, 4 down. The other 3 are mirrored. */
export type Direction = 0 | 1 | 2 | 3 | 4;

/** Seconds since 1970, clock of the server. */
export type Time = number;

export type Resource = "gold" | "wood" | "stone" | "food" | "cash";
export interface Price { readonly resource: Resource; readonly amount: number }
export interface Rect { readonly x: Tile; readonly y: Tile; readonly width: Tile; readonly height: Tile }

/** A type of building or unit. */
export interface Kind {
	readonly id: number;
	readonly name: string;
	/** Name of the atlas. Several kinds can have the same. */
	readonly image: string;
	readonly unit: boolean;
	readonly width: Tile;
	readonly height: Tile;
	readonly orientations: number;
	/** Tiles per second = velocity * 0.35 */
	readonly velocity: number;
	readonly life: number;
	readonly attack: number;
	/** What the player gets for selling it, null: can not be sold */
	readonly sell: Price | null;
	/** What it produces, null: nothing */
	readonly collect: (Price & { readonly seconds: number }) | null;
	/** Units of these kinds can go inside: villagers who work, or any unit in a building that stores units. */
	readonly accepts: "workers" | "units" | null;
	/** Kind of the unit that is trained here. Its costs are in Status.training. */
	readonly trains: number | null;
	/** The next step of a building. price: the difference that has to be paid. */
	readonly upgrade: { readonly kind: number; readonly name: string; readonly price: Price; readonly level: number } | null;
	/** Can work in buildings and harvest trees, stones and gold. */
	readonly worker: boolean;
	/** Trees and so on: a worker who is sent there brings `collect`, then it disappears. */
	readonly harvest: boolean;
	/** Opens a window of the user interface. */
	readonly window: "market" | "unitStorage" | null;
}

/** What goes on in a building of the player (or in a tree). Changes with the answers of the server. */
export interface Activity {
	/** Kinds of the units inside, and how many fit. */
	readonly inside: readonly number[];
	readonly capacity: number;
	/** The player has to choose how long it works. Every choice with what it brings with the present workers. */
	readonly hours: readonly { readonly choice: number; readonly seconds: number; readonly amount: number }[] | null;
	/** Set while it works: what will be collected at `ready`. */
	readonly amount: number | null;
	/** Is not finished before enough helpers were hired. */
	readonly helpers: { readonly names: readonly string[]; readonly hired: number; readonly price: Price } | null;
	/** The first one is being trained. speedUp: price to finish it now. */
	readonly training: { readonly kind: number; readonly count: number; readonly started: Time; readonly ready: Time; readonly speedUp: Price } | null;
}

/** A building or unit on the map. Only the game changes it, everybody else reads. */
export interface Thing {
	readonly id: number;	// unique in this World, never used again
	readonly kind: Kind;
	/** Front (largest) corner of the footprint: it covers x - width + 1 to x. Units have fractions while walking. */
	readonly x: Tile;
	readonly y: Tile;
	readonly orientation: Orientation;
	readonly direction: Direction;
	readonly mirrored: boolean;
	readonly animation: AnimationId;
	/** When it can be collected, null: never. Compare with World.time(). */
	readonly ready: Time | null;
	readonly activity: Activity | null;
	/** The player can give orders to it. false: belongs to an enemy or nobody, or is busy. */
	readonly own: boolean;
}

// ---- server ----

export interface ItemRef { readonly kind: number; readonly x: Tile; readonly y: Tile }
export interface ItemData extends ItemRef { readonly orientation: Orientation; readonly ready: Time | null; readonly own: boolean; readonly activity: Activity | null }

export interface Status {
	readonly player: { readonly id: string; readonly name: string } | null;
	/** Nothing can be changed: the server has no commands. */
	readonly readOnly: boolean;
	readonly level: number;
	readonly xp: number;
	/** xp at which this level began, xp counts on from there */
	readonly levelStart: number;
	/** xp for the next level, null: highest level */
	readonly nextLevel: number | null;
	readonly resources: Readonly<Record<Resource, number>>;
	readonly population: { readonly used: number; readonly limit: number };
	/** By kind of unit: everything the buildings of the player can train. prices: all of them have to be paid. */
	readonly training: Readonly<Record<string, { readonly prices: readonly Price[]; readonly seconds: number; readonly population: number }>>;
	/** Buildings and units in the storage of the player, they can be placed. */
	readonly storage: readonly Stored[];
	/** Units in the building for units, null: there is no such building. */
	readonly unitStorage: { readonly units: readonly Stored[]; readonly capacity: number } | null;
	readonly land: readonly Rect[];
	/** Land that can be bought now, all pieces for the same price (gold or cash). null: nothing left */
	readonly landOffer: { readonly pieces: readonly (Rect & { readonly id: number })[]; readonly prices: readonly Price[] } | null;
	/** null: there is no market. buy: gold for `amount` of it, sell: gold for `amount` of it. until: prices start again */
	readonly market: { readonly amount: number; readonly offers: readonly { readonly resource: Resource; readonly buy: number; readonly sell: number }[]; readonly left: number | null; readonly until: Time | null } | null;
}

export interface Stored { readonly kind: number; readonly count: number; readonly sell: Price | null }

/** The player reached a level, the reward is in the resources already. */
export interface LevelUp { readonly level: number; readonly name: string; readonly reward: Price | null; readonly unlocked: readonly number[] }

export interface VillageData extends Status {
	readonly time: Time;
	readonly items: readonly ItemData[];
	/** Of everything that is named by a number anywhere in the village. */
	readonly kinds: Readonly<Record<string, Omit<Kind, "id">>>;
}

export interface CatalogEntry {
	readonly kind: Kind;
	readonly price: Price;
	readonly level: number;	// that the player needs
	readonly category: "houses" | "resources" | "village" | "army" | "defense" | "decorations" | "other";
	/** How many more can be built, null: no limit */
	readonly left: number | null;
}

export type Command =
	| { readonly type: "move"; readonly moves: readonly { readonly item: ItemRef; readonly x: Tile; readonly y: Tile; readonly orientation: Orientation }[] }
	| { readonly type: "collect"; readonly item: ItemRef }
	| { readonly type: "build"; readonly kind: number; readonly x: Tile; readonly y: Tile; readonly orientation: Orientation }
	| { readonly type: "sell"; readonly item: ItemRef }
	/** The units go into the building, or start to harvest. As many as fit. */
	| { readonly type: "enter"; readonly units: readonly ItemRef[]; readonly target: ItemRef }
	/** One unit comes out, null: all of them */
	| { readonly type: "leave"; readonly item: ItemRef; readonly kind: number | null }
	| { readonly type: "hours"; readonly item: ItemRef; readonly choice: number }
	/** Pays one helper. The last one finishes the building. */
	| { readonly type: "hire"; readonly item: ItemRef }
	| { readonly type: "train"; readonly item: ItemRef }
	/** The last one of the queue, gives the money back. */
	| { readonly type: "cancelTraining"; readonly item: ItemRef }
	| { readonly type: "speedUp"; readonly item: ItemRef }
	/** The unit that is ready comes out. The client sends it by itself. */
	| { readonly type: "finishTraining"; readonly item: ItemRef }
	| { readonly type: "upgrade"; readonly item: ItemRef }
	| { readonly type: "buyLand"; readonly id: number; readonly resource: Resource }
	| { readonly type: "store"; readonly item: ItemRef }
	| { readonly type: "placeStored"; readonly kind: number; readonly x: Tile; readonly y: Tile; readonly orientation: Orientation }
	| { readonly type: "sellStored"; readonly kind: number }
	/** Out of the building for units. */
	| { readonly type: "takeUnit"; readonly kind: number }
	| { readonly type: "trade"; readonly resource: Resource; readonly buy: boolean };

export type Refusal =
	| "notFound" | "population" | "full" | "occupied" | "outside" | "notEnough" | "notReady" | "level" | "limit" | "notAllowed"
	| "takenOver" | "readOnly"	// nothing can be done until the village is opened again
	| "offline";	// made by the client: no answer, it is not known if the command was done

export type Change =
	| { readonly type: "added"; readonly item: ItemData }
	| { readonly type: "removed"; readonly item: ItemRef }
	| { readonly type: "changed"; readonly from: ItemRef; readonly item: ItemData };

export type CommandResult =
	| { readonly ok: true; readonly time: Time; readonly status: Omit<Status, "player" | "readOnly">; readonly changes: readonly Change[]; readonly levels: readonly LevelUp[]; readonly kinds: VillageData["kinds"] }	// kinds that are new
	| { readonly ok: false; readonly time: Time | null; readonly reason: Refusal; readonly resource?: Resource };	// notEnough: of what

// ---- game ----

/** Something that is being placed: a new building, or one that is moved. */
export interface Placement {
	readonly kind: Kind;
	/** null: new */
	readonly thing: Thing | null;
	/** Comes from the storage and costs nothing. */
	readonly stored: boolean;
	readonly x: Tile;
	readonly y: Tile;
	readonly orientation: Orientation;
	/** Land and buildings allow it. The price is checked by the server. */
	readonly allowed: boolean;
	/** The command was sent, no answer yet. */
	readonly waiting: boolean;
}

/** Everything a player (or a test) can do. The other layers have no other way to change the game. */
export type Action =
	| { readonly type: "select"; readonly ids: readonly number[]; readonly add?: boolean }	// add: toggles them, [] without add: nothing
	| { readonly type: "walk"; readonly x: Tile; readonly y: Tile }	// selected units, spread around the tile
	| { readonly type: "collect"; readonly id: number }
	| { readonly type: "sell"; readonly id: number }
	| { readonly type: "startBuilding"; readonly kind: Kind; readonly stored?: boolean }
	/** Selected units (workers if it is work) walk to the thing and go inside or harvest it. */
	| { readonly type: "enter"; readonly id: number }
	/** The nearest worker without work does it. Refused with "notFound" if there is none. */
	| { readonly type: "callWorker"; readonly id: number }
	/** The orders for one thing that need nothing else, see Command. */
	| { readonly type: "leave"; readonly id: number; readonly kind: number | null }
	| { readonly type: "hours"; readonly id: number; readonly choice: number }
	| { readonly type: "hire" | "train" | "cancelTraining" | "speedUp" | "upgrade" | "store"; readonly id: number }
	| { readonly type: "buyLand"; readonly land: number; readonly resource: Resource }
	| { readonly type: "sellStored" | "takeUnit"; readonly kind: number }
	| { readonly type: "trade"; readonly resource: Resource; readonly buy: boolean }
	| { readonly type: "startMoving"; readonly id: number }	// a building
	| { readonly type: "place"; readonly x: Tile; readonly y: Tile }	// moves the placement there
	| { readonly type: "rotate" }	// the placement
	| { readonly type: "confirm" }
	| { readonly type: "cancel" }
	// for performance tests, the server never hears of these
	| { readonly type: "animate"; readonly animation: AnimationId }	// all units, 1: they wander around
	| { readonly type: "addUnits"; readonly count: number };	// the largest units of the village, near the middle

export type GameEvent =
	| { readonly type: "added"; readonly thing: Thing }
	| { readonly type: "removed"; readonly thing: Thing }
	| { readonly type: "status" }
	/** activity, ready, own, orientation or position of a building */
	| { readonly type: "changed"; readonly thing: Thing }
	| { readonly type: "levelUp"; readonly levels: readonly LevelUp[] }
	| { readonly type: "selection" }
	| { readonly type: "placement" }
	| { readonly type: "collected"; readonly thing: Thing; readonly gained: Price }
	| { readonly type: "refused"; readonly reason: Refusal; readonly resource?: Resource };

export interface World {
	readonly size: Tile;
	/** The same as status.land. */
	readonly land: readonly Rect[];
	/** null: unknown */
	kind(id: number): Kind | null;
	readonly status: Status;
	/** In the order they were added. */
	readonly things: ReadonlyMap<number, Thing>;
	readonly selection: ReadonlySet<number>;
	readonly placement: Placement | null;
	/** Server clock, goes on between answers. */
	time(): Time;
	dispatch(action: Action): void;
	/** Moves the time on. Positions, directions and animations change, events are sent during the call. */
	update(seconds: number): void;
	/** Returns the function that stops it. */
	listen(listener: (event: GameEvent) => void): () => void;
}

export interface WorldOptions {
	readonly random?: () => number;
	/** Local clock in seconds, default Date.now() / 1000 */
	readonly now?: () => number;
	/** Never rejects. Without it every command is refused with "readOnly". */
	readonly send?: (command: Command) => Promise<CommandResult>;
}

/** src/game/world.ts exports: createWorld */
export type CreateWorld = (village: VillageData, options?: WorldOptions) => World;
