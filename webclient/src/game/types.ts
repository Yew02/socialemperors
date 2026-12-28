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
/** Something the player gets. A kind goes to the storage. */
export type Reward =
	| { readonly resource: Resource | "xp" | "mana" | "potions"; readonly amount: number }
	| { readonly kind: number; readonly count: number };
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
	/** 0: does not fight */
	readonly attack: number;
	readonly defense: number;
	/** Tiles. 1: only next to it */
	readonly range: number;
	/** Seconds between two attacks */
	readonly interval: number;
	/** How it fights, the rules are in webclient/FIGHTS.md. seeker: a unit that looks for enemies by itself; civilian: villagers
	 *  and animals, they run away and only attack when they are told to; tower: a building that attacks; healer: heals own units instead; null: does not fight */
	readonly fights: "seeker" | "civilian" | "tower" | "healer" | null;
	/** Siege engine: weak against units, and they are strong against it. */
	readonly siege: boolean;
	/** Freezes what it hits for so many seconds, 0: does not */
	readonly freezes: number;
	/** What flies to the target, a name in render/projectiles. null: strikes directly */
	readonly projectile: string | null;
	/** People it counts as. Only small units can be stunned. */
	readonly population: number;
	/** Can not be thrown, stunned or eaten. */
	readonly boss: boolean;
	/** Spells that destroy everything do nothing to it: bosses, town halls, treasures. */
	readonly spared?: boolean;
	/** On some islands: how far it sees, and times the size of its picture */
	readonly sight?: number;
	readonly size?: number;
	/** Dragon hunters look for those. */
	readonly dragon?: boolean;
	/** Kinds of the units it can call in a fight. */
	readonly summons: readonly number[];
	/** What the player gets for selling it, null: can not be sold */
	readonly sell: Price | null;
	/** What it produces, null: nothing */
	readonly collect: (Price & { readonly seconds: number }) | null;
	/** Units that can go inside: villagers who work, any unit in a building that stores units, or only these kinds (sheep in their ranch). */
	readonly accepts: "workers" | "units" | readonly number[] | null;
	/** Kind of the unit that is trained here. Its costs are in Status.training. */
	readonly trains: number | null;
	/** The next step of a building. price: the difference that has to be paid. */
	readonly upgrade: { readonly kind: number; readonly name: string; readonly price: Price; readonly level: number } | null;
	/** Can work in buildings and harvest trees, stones and gold. */
	readonly worker: boolean;
	/** A wild one (not own) belongs to the player as soon as one of his units reaches it. */
	readonly animal: boolean;
	/** Caught animals of `accepts` go there by themselves. */
	readonly home: boolean;
	/** Trees and so on: a worker who is sent there brings `collect`, then it disappears. */
	readonly harvest: boolean;
	/** Opens a window of the user interface. */
	readonly window: "market" | "unitStorage" | "dragons" | "monsters" | "mixer" | "spellbook" | "forge" | "islands" | keyof Houses | null;
}

/** What goes on in a building of the player (or in a tree). Changes with the answers of the server. */
export interface Activity {
	/** Kinds of the units inside, and how many fit. */
	readonly inside: readonly number[];
	readonly capacity: number;
	/** The player has to choose how long it works. Every choice with what it brings with the present workers. */
	readonly hours: readonly { readonly choice: number; readonly seconds: number; readonly amount: number }[] | null;
	/** Set while it works: what will be collected at `ready`, and when it began. */
	readonly amount: number | null;
	readonly started: Time | null;
	/** Two units are inside a soul mixer: price of a better result, mixing itself is free */
	readonly mix: Price | null;
	/** What comes out of a soul mixer. The player only sees its shadow until it is there. */
	readonly result: number | null;
	/** Is not finished before enough helpers were hired. */
	readonly helpers: { readonly names: readonly string[]; readonly hired: number; readonly price: Price } | null;
	/** The first one is being trained. speedUp: price to finish it now. limit: longest queue. kind null: a surprise (soul mixer) */
	readonly training: { readonly kind: number | null; readonly count: number; readonly limit: number; readonly started: Time; readonly ready: Time; readonly speedUp: Price } | null;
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
	/** Can be attacked, and attacks the player. Neither own nor enemy: neutral. */
	readonly enemy: boolean;
	/** 0 to kind.life. Only this client knows it: everything has its full life after a reload. */
	readonly life: number;
	/** px above the ground, of a unit that was thrown into the air */
	readonly lift: number;
	readonly ailments: readonly Ailment[];
	/** null: it has none, or does not belong to the player */
	readonly skills: Skills | null;
	/** Called by another unit in a fight: the server does not know it, and it is gone after a reload. */
	readonly summoned: boolean;
	/** One of the copies that some units make of themselves. */
	readonly copy: boolean;
	/** Enemies do not see it for a while. */
	readonly hidden: boolean;
	/** How much larger than others of its kind it is now */
	/** Which picture of a building, 0: as always */
	readonly look?: number;
	readonly size: number;
	/** It has teleported and can not do it again yet. */
	readonly recharging: boolean;
}

/** frozen, electrified, stunned and held: it can do nothing. angry: it does more damage */
export type Ailment = "frozen" | "electrified" | "stunned" | "burning" | "poisoned" | "angry" | "held";

/** Special attacks that the player starts in the panel. They are never used without an order. */
export interface Skills {
	/** image: for the route of small pictures, like Kind.image */
	readonly all: readonly { readonly name: string; readonly image: string }[];
	/** Seconds until the next one is possible, of `cooldown`. All of them wait together, the LIMIT does not. */
	readonly left: number;
	readonly cooldown: number;
	/** Grows with the damage it does. The attack is possible when `value` is `full`. null: it has none */
	readonly limit: { readonly value: number; readonly full: number } | null;
}

/** What can be seen of a special attack for a moment, the renderer has a picture for each. */
export type Sight = "fire" | "flames" | "diamonds" | "explosion" | "wave" | "hole" | "stone" | "fireArrow" | "boulder" | "tail" | "crack"
	| "slime" | "spellFire" | "spellStone" | "spellFrozen" | "spellHeal" | "spellSummon" | "spellPoison" | "spellShield" | "spellEnlarge" | "spellPower" | "spellHole" | `magic${number}`;

// ---- server ----

export interface ItemRef { readonly kind: number; readonly x: Tile; readonly y: Tile }
export interface ItemData extends ItemRef { readonly orientation: Orientation; readonly ready: Time | null; readonly own: boolean; readonly enemy: boolean; readonly activity: Activity | null; readonly look?: number }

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
	readonly unitStorage: { readonly units: readonly Stored[]; readonly capacity: number; readonly enlarge: Price | null } | null;
	readonly land: readonly Rect[];
	/** Land that can be bought now, all pieces for the same price (gold or cash). null: nothing left */
	readonly landOffer: { readonly pieces: readonly (Rect & { readonly id: number })[]; readonly prices: readonly Price[] } | null;
	/** null: there is no market. buy: gold for `amount` of it, sell: gold for `amount` of it. until: prices start again */
	readonly market: { readonly amount: number; readonly offers: readonly { readonly resource: Resource; readonly buy: number; readonly sell: number }[]; readonly left: number | null; readonly until: Time | null } | null;
	/** Goals the player works on, the most important ones first. */
	readonly goals: readonly Goal[];
	/** Reward for playing every day. today: index in days of the next one. ready: it can be claimed now. null: all were claimed */
	readonly daily: { readonly days: readonly (readonly Reward[])[]; readonly today: number; readonly ready: boolean } | null;
	/** null: on an island */
	readonly forge: Forge | null;
	/** null: on an island */
	readonly survival: Arenas | null;
	/** Only of buildings that the player has */
	readonly houses: Houses;
	/** null: none this week, or on an island */
	readonly darts: Darts | null;
	/** Name of the pictures of the ground of the village, see `Island.terrain` */
	readonly terrain: string;
	/** null: there is no such building */
	readonly dragons: Nest | null;
	readonly monsters: Nest | null;
	readonly quest: Quest | null;
	/** The villages of the player. offer: the second one can be bought, from this level on, for one of the prices. null: nothing more to buy */
	readonly towns: { readonly current: number; readonly list: readonly { readonly race: "humans" | "trolls"; readonly level: number; readonly name: string }[];
		readonly offer: { readonly level: number; readonly prices: readonly Price[] } | null };
	/** learned: how often every known spell was used */
	readonly magic: { readonly mana: number; readonly learned: Readonly<Record<string, number>> };
	/** The player is on an island and not in the village, null: in the village */
	readonly island: Island | null;
	/** This is the village of a neighbor, null: of the player */
	readonly visit: Visit | null;
	/** Before an attack: nothing can be done there but `raid` or another `spy` */
	readonly spy: Spy | null;
	/** Who helped in this village and waits for an answer */
	readonly helpers: readonly Helper[];
	/** A village to try things out: nothing costs anything, there are no goals and no xp. */
	readonly sandbox: boolean;
	/** The waiting times of the original for islands, null: the player has turned them off. next: when `left` of `most` islands is not 0 any more */
	readonly waits: { readonly islands: { readonly left: number; readonly most: number; readonly next: Time | null }; readonly forge: Time | null } | null;
}

/** home: the village of the player to go back to. left: how many buildings can still be helped, buildings: which ones */
export interface Visit { readonly id: string; readonly name: string; readonly home: number; readonly left: number; readonly buildings: readonly ItemRef[] }

/** Somebody else on this server. count: of buildings */
export interface Helper { readonly id: string; readonly name: string; readonly picture: string; readonly count: number }

/** Another village. picture: an address. assist: can be helped now */
export interface Neighbor { readonly id: string; readonly name: string; readonly level: number; readonly xp: number; readonly picture: string; readonly assist: boolean }
/** Those with the most xp at the end, only the king comes after them. */
export interface Neighbors { readonly neighbors: readonly Neighbor[] }

/** Friends who came to a building, they are villagers. price: for the next one, 0: nothing */
interface Friends { readonly hired: number; readonly needed: number; readonly price: Price }

/** What the windows of some buildings show, by the name in `Kind.window`. ready: when it can be done, null: now */
export interface Houses {
	/** Dead units come back for potions. more: what can be bought */
	readonly graveyard?: { readonly potions: number; readonly more: { readonly amount: number; readonly price: Price }; readonly units: readonly { readonly kind: number; readonly count: number; readonly potions: number }[] };
	readonly altar?: readonly { readonly kind: number; readonly text: string; readonly level: number; readonly price: Price }[];
	/** Dead heroes */
	readonly fallen?: readonly { readonly kind: number; readonly count: number; readonly price: Price }[];
	/** Everything goes on as if `seconds` were over. */
	readonly time?: readonly { readonly seconds: number; readonly price: Price; readonly owned: number }[];
	/** price null: the player has it */
	readonly themes?: { readonly current: number; readonly list: readonly { readonly id: number; readonly name: string; readonly terrain: string; readonly price: Price | null }[] };
	/** Prizes for new friends. open: the level is high enough, or all before it were taken */
	readonly recruits?: Friends & { readonly prizes: readonly { readonly id: number; readonly text: string; readonly picture: string; readonly kinds: readonly number[]; readonly needed: number; readonly level: number; readonly open: boolean }[] };
	/** `each` more people for every step */
	readonly wonder?: Friends & { readonly steps: number; readonly most: number; readonly each: number };
	/** Every friend is one of these. */
	readonly knights?: Friends & { readonly kind: number };
	/** resource null: has to be chosen. amount: with those who are there, each: what one more brings */
	readonly allies?: Friends & { readonly resource: Resource | null; readonly amount: number; readonly each: number; readonly ready: Time | null };
	/** reward null: one of `heroes` */
	readonly table?: Friends & { readonly ready: Time | null; readonly rewards: readonly { readonly needed: number; readonly reward: Extract<Reward, { amount: number }> | null }[]; readonly heroes: readonly number[] };
	/** attack, life: what a dragon gets with this rider */
	readonly riders?: { readonly list: readonly { readonly kind: number; readonly level: number; readonly attack: number; readonly life: number; readonly dragons: readonly number[] }[];
		readonly training: { readonly kind: number; readonly step: number; readonly steps: number; readonly ready: Time | null; readonly skip: Price } | null };
	/** Kinds of those inside, and what they become. null: missing, or they do not fit */
	readonly taming?: { readonly rider: number | null; readonly dragon: number | null; readonly result: number | null };
	/** here: a unit or the heart is there to be offered */
	readonly temple?: { readonly kind: number; readonly steps: readonly { readonly offer: Extract<Reward, { amount: number }> | { readonly kind: number }; readonly done: boolean; readonly here: boolean }[];
		readonly ready: Time | null; readonly skip: Price };
	/** Units that can be given away for a part of their price */
	readonly sacrifice?: readonly { readonly kind: number; readonly count: number; readonly reward: Price }[];
}

/** Balloons with one of `prizes` in each (shot: its index). extra: for who has all of them. price null: the next one is free */
export interface Darts {
	readonly prizes: readonly number[];
	readonly extra: number;
	readonly hasExtra: boolean;
	readonly count: number;
	readonly shot: readonly { readonly balloon: number; readonly prize: number }[];
	readonly price: Price | null;
	readonly until: Time | null;
}

/** An order for one of the Houses or the darts. id: a kind, or the number of something that is shown there */
export interface HouseOrder {
	readonly type: "house";
	readonly do: "revive" | "buyPotions" | "summon" | "reviveHero" | "buyTime" | "useTime" | "theme" | "hire" | "open" | "goods" | "recruit"
		| "chooseRider" | "trainRider" | "skipRider" | "takeRider" | "tame" | "offer" | "skipTemple" | "takeSupreme" | "sacrifice" | "dart";
	readonly id: number;
}

/** A battle on an island of the world. Nothing in the village changes before `result`. */
export interface Island {
	readonly id: string;
	readonly name: string;
	readonly text: string;
	/** Stars, 1 to 3 */
	readonly difficulty: number;
	/** Name of the pictures of the ground, and the number of the one for each of 5 x 5 pieces, line by line. 5: the sea, nobody can walk there */
	readonly terrain: string;
	readonly ground: readonly number[];
	/** Where the army goes on land */
	readonly start: { readonly x: Tile; readonly y: Tile };
	/** What `enemies` counts: all units, only the town halls, or what has to be collected before the boss comes. boss: nothing is counted */
	readonly goal: "enemies" | "halls" | "keys" | "gems" | "braziers" | "boss" | "relic" | "raid";
	/** How many are left. 0: the treasure can be collected, that wins. Without a treasure the battle is over then */
	readonly enemies: number;
	/** What the player will get */
	readonly gold: number;
	readonly xp: number;
	/** Like those of a quest of the village */
	readonly bosses: Quest["bosses"];
	readonly waves: Quest["waves"];
	/** A survival arena: enemies come until the relic is destroyed. null: another island */
	readonly survival: {
		readonly relic: ItemRef;
		/** Where they come from */
		readonly doors: readonly { readonly x: Tile; readonly y: Tile }[];
		/** One after the other. seconds: until the next one. count: how many, of one of the kinds each. times: null: for ever */
		readonly waves: readonly { readonly kinds: readonly number[]; readonly seconds: number; readonly count: number; readonly boss: boolean; readonly times: number | null }[];
	} | null;
	/** An attack on another village. seconds: then it is over. total: the most that can be stolen. loot: the part of each building */
	readonly raid: { readonly level: number; readonly seconds: number; readonly total: Loot; readonly loot: readonly (ItemRef & { readonly resources: Loot })[] } | null;
	/** The battle is over. lost: who does not come back, recovered: how many of the dead do, prizes: they are in the storage */
	readonly result: { readonly won: boolean; readonly honor: number; readonly prizes: readonly { readonly kind: number; readonly count: number }[]; readonly lost: readonly { readonly kind: number; readonly count: number }[]; readonly recovered: number;
		/** A material for the forge */
		readonly found?: { readonly place: number; readonly name: string; readonly owned: number; readonly count: number };
		/** After an attack. practice: from a sandbox, nobody wins or loses anything */
		readonly stolen?: { readonly resources: Loot; readonly percent: number; readonly practice: boolean };
		/** In an arena. best: longer than ever */
		readonly survived?: { readonly seconds: number; readonly best: boolean } } | null;
}

export type Loot = Readonly<Record<"gold" | "food" | "wood" | "stone", number>>;

/** The village of a rival, with what can be stolen there. home: the town of the player. cost: of the next search, in gold.
 *  shield: the player has one that an attack ends. army: how many soldiers will go */
export interface Spy {
	readonly id: string; readonly name: string; readonly level: number; readonly resources: Loot; readonly cost: number;
	readonly home: number; readonly shield: boolean; readonly army: number;
}

/** Whom the player can attack, the most similar level first */
export interface Rivals {
	/** type: another save, a sandbox, or a village that comes with the game. shield: until when nobody can attack it */
	readonly rivals: readonly { readonly id: string; readonly name: string; readonly level: number; readonly type: "save" | "sandbox" | "preset"; readonly shield: Time | null }[];
	/** Gold for a search */
	readonly cost: number;
	/** The player needs it */
	readonly level: number;
	/** Of the player, null: none */
	readonly shield: Time | null;
	/** Everybody goes. */
	readonly army: readonly { readonly kind: number; readonly count: number }[];
	/** On this village, the last one first. won: by the attacker */
	readonly attacks: readonly { readonly name: string; readonly level: number; readonly time: Time; readonly won: boolean; readonly lost: Loot }[];
	readonly kinds: Islands["kinds"];
}

/** The map of the world. x and y are pixels on its pages, a page is 723 wide. */
export interface Islands {
	/** The five of the Hell's Forge have a map of their own. */
	readonly forge: Islands["islands"];
	readonly islands: readonly {
		readonly id: string; readonly name: string; readonly x: number; readonly y: number;
		readonly stars: number; readonly locked: boolean;
		/** The player needs it, 0: any */
		readonly level: number;
		/** false: this client can not do it yet */
		readonly playable: boolean;
		readonly text: string;
		/** For 1, 2 and 3 stars */
		readonly gold: readonly number[];
		/** Only so many units can go, and so many gods or colossi have to. null: everybody can */
		readonly team: { readonly most: number; readonly gods: number } | null;
	}[];
	/** Who can go there */
	readonly army: readonly { readonly kind: number; readonly count: number;
		/** How many can be in a team, 0: any */
		readonly limit: number;
		/** A god or a colossus */
		readonly god: boolean }[];
	readonly kinds: VillageData["kinds"];
}

/** The survival arenas: a relic is protected as long as possible. */
export interface Arenas {
	/** The player needs it. */
	readonly level: number;
	/** The rules */
	readonly text: string;
	/** All of them, also those that are used. Every battle costs one. */
	readonly lives: number;
	/** When each of the used ones can be used again, the first one first */
	readonly back: readonly Time[];
	/** Of one more */
	readonly price: Price;
	readonly arenas: readonly { readonly id: string; readonly name: string; readonly picture: string; readonly open: boolean;
		/** Seconds, 0: never played */
		readonly best: number;
		/** For so many minutes the player gets one of these. The first one first */
		readonly prizes: readonly { readonly minutes: number; readonly kind: number }[] }[];
}

/** The Hell's Forge: six materials, and what can be made with them. */
export interface Forge {
	readonly progress: number;
	readonly total: number;
	readonly items: readonly { readonly id: number; readonly name: string; readonly text: string; readonly count: number; readonly needed: number;
		/** For one more, null: can not be bought */
		readonly price: Price | null;
		/** Until then there is no other one. null: now, or it is complete */
		readonly ready: number | null;
		/** To wait no longer */
		readonly skip: Price | null }[];
	readonly prizes: readonly { readonly kind: number; readonly needed: number; readonly taken: boolean }[];
	/** Everything at once, null: all prizes are taken */
	readonly all: Price | null;
}

/** A quest on the map of the village. Its activators and its treasure are items: they can be collected when they are `ready`. */
export interface Quest {
	readonly id: number;
	readonly title: string;
	readonly text: string;
	/** Activators and bosses that are done, of `steps`. The treasure is the last step. */
	readonly step: number;
	readonly steps: number;
	/** The middle of what has to be done next, for the camera. null: nothing is there */
	readonly place: { readonly x: Tile; readonly y: Tile } | null;
	/** It is over, the next one comes then (when the village is opened again). null: this one goes on */
	readonly next: Time | null;
	/** Bosses that are alive or still to come. flees, surrenders: it goes away when it has less than 10% of its life;
	 *  guarded: nothing can hurt it as long as there is a wave. null: like everybody else */
	readonly bosses: readonly { readonly kind: number; readonly behavior: "flees" | "surrenders" | "guarded" | null }[];
	/** Enemies of these kinds, and the door that opens when all of them are dead. In this order, only those that are left. */
	readonly waves: readonly { readonly kinds: readonly number[]; readonly door: ItemRef }[];
	/** What a boss says when it flees. */
	readonly says: string | null;
	/** Buildings of these kinds that are not own have only half of their life at the beginning. */
	readonly damaged: readonly number[];
}

/**
 * The camera shows something and everything on the map stands still: it moves there within `arrive` seconds, `thing` disappears slowly
 * (from `arrive` + `delay` on, for `fade` seconds), the camera stays until `leave`. The way back takes as long as the way there, then the
 * black bars go away, and the game goes on at `end`. The world removes the thing.
 */
export interface Scene {
	readonly x: number;
	readonly y: number;
	readonly thing: Thing;
	/** A speech bubble of the thing, as soon as the camera is there */
	readonly says: string | null;
	readonly arrive: number;
	readonly delay: number;
	readonly fade: number;
	readonly leave: number;
	readonly end: number;
}

export interface Goal {
	readonly id: number;
	readonly title: string;
	readonly text: string;
	/** For the route of pictures, like person (who gives the goal). */
	readonly image: string | null;
	readonly person: string | null;
	readonly reward: Price | null;
	readonly done: number;
	readonly needed: number;
	/** Price to finish it without doing it, null: not possible */
	readonly skip: Price | null;
	/** Only the client can see that it was done, see the command "did". null: the server sees it */
	readonly watch: Watch | null;
	/** false: needs something this client can not do yet, like fights. */
	readonly possible: boolean;
}
export type Watch = "zoom" | "doubleClick" | "box" | "repair" | "heal" | "scorpion" | "islands";

/** Eggs are looked after step by step until a dragon (or monster) hatches. */
export interface Nest {
	/** The one that will hatch, null: nothing left */
	readonly kind: number | null;
	/** null: has to be bought first, for one of these prices */
	readonly activate: readonly Price[] | null;
	readonly step: number;	// done of `steps`
	readonly steps: number;
	/** When the next step can be done, or the one that hatched can be taken (step = steps). null: now */
	readonly ready: Time | null;
	/** Price to do the next step now */
	readonly skip: Price | null;
}

export interface Stored { readonly kind: number; readonly count: number; readonly sell: Price | null }

/** The player reached a level, the reward is in the resources already. */
export interface LevelUp { readonly level: number; readonly name: string; readonly reward: Price | null; readonly unlocked: readonly number[] }

/** What a spell does. The numbers are those of its text, not all spells have all of them. */
export interface SpellRank {
	/** Tiles in a line, null: it has none */
	readonly area: number | null;
	readonly damage?: number;
	/** Of the fire that goes on burning, all together */
	readonly burns?: number;
	/** Again and again: so often */
	readonly times?: number;
	readonly seconds?: number;
	/** Percent less damage */
	readonly less?: number;
	readonly heals?: number;
	/** Also so much later */
	readonly healsMore?: number;
	readonly freezes?: number;
	/** How many others next to it get it too */
	readonly infects?: number;
	/** Of the unit that comes */
	readonly life?: number;
}
export interface Spell {
	readonly id: number;
	readonly name: string;
	readonly text: string;
	/** For the route of pictures: <image>.jpg and prev_<image>.jpg */
	readonly image: string;
	readonly mana: number;
	/** To pay with gold, others can be learned at every level. */
	readonly level: number;
	readonly prices: readonly Price[];
	readonly summons: readonly number[];
}
/** What never changes about magic. */
export interface SpellbookData {
	/** The easiest one first */
	readonly spells: readonly Spell[];
	/** How often a spell has to be used for its second and third star */
	readonly ranks: readonly number[];
	readonly manaPrices: readonly Price[];
	/** For one of these prices */
	readonly manaAmount: number;
}
export interface Spellbook extends SpellbookData { readonly spells: readonly (Spell & { /** Weakest first */ readonly does: readonly SpellRank[] })[] }

export interface VillageData extends Status {
	readonly spellbook: SpellbookData;
	readonly time: Time;
	readonly items: readonly ItemData[];
	/** Of everything that is named by a number anywhere in the village. */
	readonly kinds: Readonly<Record<string, Omit<Kind, "id">>>;
}

export type Group = "houses" | "resources" | "village" | "investigation" | "turrets" | "walls" | "castles" | "refuges" | "infantry" | "archers" | "cavalry" | "siege"
	| "elite" | "trees" | "flowers" | "flags" | "statues" | "others" | "wonders" | "limited";
/** time: seconds, discount: percent, interval: ticks of the original */
export interface ShopFact { readonly fact: "life" | "attack" | "range" | "interval" | "people" | "speed" | "xp" | "time" | "capacity" | "discount" | "healing" | Resource; readonly value: number }
/** What the bubble in the shop says. text and note can be empty. trains: the unit, shown with its picture */
export interface ShopInfo {
	readonly text: string;
	readonly facts: readonly ShopFact[];
	readonly trains: { readonly kind: number; readonly facts: readonly ShopFact[] } | null;
	readonly note: string;
}

export interface CatalogEntry {
	readonly kind: Kind;
	readonly price: Price;
	readonly level: number;	// that the player needs
	/** The tab and the part of it. "news" are those that are only sold for some days, they are in no other. */
	readonly shelf: "news" | "buildings" | "decorations" | "defense" | "army" | "units" | "wonders";	// units: only in a sandbox
	readonly group: Group;
	readonly isNew: boolean;
	readonly xp: number;
	readonly info: ShopInfo;
	/** How many more can be built, null: no limit */
	readonly left: number | null;
}

/** Units in a surprise package. They go to the storage. */
export interface Pack {
	readonly id: number;
	readonly name: string;
	readonly text: string;
	readonly image: string | null;
	readonly price: Price;
	readonly level: number;
	/** How many more can be bought, null: no limit */
	readonly left: number | null;
	/** From this count on so many percent less, smallest count first. */
	readonly discounts: readonly { readonly count: number; readonly percent: number }[];
	/** Special units that can be inside, with the chance in percent. The rest: any other unit. */
	readonly units: readonly { readonly kind: number; readonly chance: number }[];
}

/** Several things for one price. */
export interface Offer {
	readonly id: number;
	readonly price: Price;
	readonly rewards: readonly Reward[];
	/** The player picks one kind of every list. */
	readonly choices: readonly (readonly number[])[];
	/** One of these by chance (percent), [] if there is none. */
	readonly surprise: readonly { readonly kind: number; readonly chance: number }[];
}

export interface Catalog {
	readonly entries: readonly CatalogEntry[];
	/** Until there are others on the shelf "news" */
	readonly limitedDays: number;
	readonly packs: readonly Pack[];
	readonly offers: readonly Offer[];
	/** Of the numbers in packs, offers and info. */
	readonly kinds: VillageData["kinds"];
}

/** Units that belong together. Who had all of them once gets the reward. */
export interface Collection {
	readonly id: number;
	readonly name: string;
	readonly units: readonly { readonly kind: number; readonly price: Price; readonly owned: boolean }[];
	readonly reward: Price;
	/** The reward was given. */
	readonly done: boolean;
}

/** Five pieces that are exchanged for a unit or decoration. */
export interface Trophy {
	readonly id: number;
	readonly name: string;
	/** Kind */
	readonly reward: number;
	readonly pieces: readonly { readonly name: string; readonly count: number }[];
	/** To complete it without the missing pieces, null: not possible */
	readonly price: Price | null;
	/** Why the reward can not be taken. notReady: pieces are missing, limit: the player has one, notAllowed: only once */
	readonly problem: "notReady" | "limit" | "notAllowed" | null;
	readonly done: boolean;
}

export interface Collections {
	readonly collections: readonly Collection[];
	/** Empty for trolls */
	readonly pieces: readonly Trophy[];
	readonly kinds: VillageData["kinds"];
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
	| { readonly type: "trade"; readonly resource: Resource; readonly buy: boolean }
	| { readonly type: "enlargeStorage" }
	/** A unit of the player stands next to a wild animal. */
	| { readonly type: "capture"; readonly unit: ItemRef; readonly target: ItemRef }
	| { readonly type: "claimDaily" }
	| { readonly type: "buyTown"; readonly resource: "gold" | "cash" }
	/** Who died since the last one. The client calculates the fights, the server only checks that they existed. */
	| { readonly type: "fight"; readonly killed: readonly ItemRef[]; readonly lost: readonly ItemRef[] }
	| { readonly type: "skipGoal"; readonly id: number }
	/** For goals with `watch`. */
	| { readonly type: "did"; readonly watch: Watch; readonly count: number }
	| { readonly type: "buyPack"; readonly id: number; readonly count: number }
	/** picks: one of every list in Offer.choices */
	| { readonly type: "buyOffer"; readonly id: number; readonly picks: readonly number[] }
	/** A unit that the player never had, it goes to the storage. */
	| { readonly type: "buyCollected"; readonly collection: number; readonly kind: number }
	| { readonly type: "claimCollection"; readonly id: number }
	| { readonly type: "finishPieces"; readonly id: number; readonly buy: boolean }
	| { readonly type: "mix" | "powerUp"; readonly item: ItemRef }
	/** activate: resource says how to pay. step: skip pays to do it before it is ready. take: what hatched goes to the storage. */
	/** id: of a material or a prize */
	| { readonly type: "forge"; readonly do: "buy" | "skip" | "take" | "prize" | "all"; readonly id: number }
	| HouseOrder
	/** One of the amounts in ui/cash.ts, for nothing */
	| { readonly type: "buyCash"; readonly amount: number }
	/** Of the village where the player is */
	| { readonly type: "rename"; readonly name: string }
	/** Only in a sandbox */
	| { readonly type: "setLevel"; readonly level: number }
	| { readonly type: "nest"; readonly nest: "dragons" | "monsters"; readonly do: "activate" | "step" | "skip" | "take"; readonly resource?: Resource }
	/** Only on an island: a retreat. */
	| { readonly type: "leaveIsland" }
	| { readonly type: "survived"; readonly seconds: number }
	/** An attack without a victory. percent: what buildings lost that are still there */
	| { readonly type: "endRaid"; readonly hurt: readonly (ItemRef & { readonly percent: number })[] }
	| { readonly type: "buyLife" }
	| { readonly type: "setWaits"; readonly on: boolean }
	/** Only during a visit */
	| { readonly type: "assist"; readonly item: ItemRef }
	/** One of Status.helpers */
	| { readonly type: "answerHelper"; readonly id: string; readonly accept: boolean }
	| { readonly type: "buyMana"; readonly resource: "gold" | "cash" }
	| { readonly type: "learnSpell"; readonly id: number; readonly resource: "gold" | "cash" }
	/** The mana is paid at once, the client calculates what the spell does. */
	| { readonly type: "castSpell"; readonly id: number };

/** The answer is another world, so it is not one of the commands of a world. */
export interface StartIsland { readonly type: "startIsland"; readonly island: string; readonly difficulty: number; readonly army: readonly { readonly kind: number; readonly count: number }[] }
/** To the village of a neighbor, answered like StartIsland. Commands other than "assist" are refused there. */
export interface StartVisit { readonly type: "visit"; readonly neighbor: string }
/** To look at a rival, answered like StartIsland. rival: "" for a search, which costs gold */
export interface StartSpy { readonly type: "spy"; readonly rival: string }
/** Attacks the village that the player looks at. */
export interface StartRaid { readonly type: "raid" }
export type Start = StartIsland | StartVisit | StartSpy | StartRaid;
export type IslandStart = { readonly ok: true; readonly time: Time; readonly village: VillageData } | Extract<CommandResult, { ok: false }>;

export type Refusal =
	| "notFound" | "population" | "full" | "occupied" | "outside" | "notEnough" | "notReady" | "level" | "limit" | "notAllowed"
	| "takenOver" | "readOnly"	// nothing can be done until the village is opened again
	| "offline";	// made by the client: no answer, it is not known if the command was done

export type Change =
	/** after: seconds until it is seen, on an island */
	| { readonly type: "added"; readonly item: ItemData; readonly after?: number }
	| { readonly type: "removed"; readonly item: ItemRef }
	| { readonly type: "changed"; readonly from: ItemRef; readonly item: ItemData };

export type CommandResult =
	| { readonly ok: true; readonly time: Time; readonly status: Omit<Status, "player" | "readOnly">; readonly changes: readonly Change[]; readonly levels: readonly LevelUp[]; readonly goals: readonly Goal[]; readonly got: readonly Reward[]; readonly drops: readonly Left[]; readonly kinds: VillageData["kinds"] }	// goals: finished now, got: rewards, packs... (not of goals and levels), drops: of dead enemies, in the resources already, kinds: only new ones
	| { readonly ok: false; readonly time: Time | null; readonly reason: Refusal; readonly resource?: Resource };	// notEnough: of what

/** A part of a collection. owned: how many different ones of it the player has now, of count */
export interface Piece { readonly collection: number; readonly place: number; readonly name: string; readonly of: string; readonly owned: number; readonly count: number }
/** What a dead enemy left behind. */
export interface Left { readonly item: ItemRef; readonly gold: number; readonly xp: number; readonly piece: Piece | null }

// ---- game ----

/** Lies on the ground until the player touches it. It is in the resources already. */
export interface Drop {
	readonly id: number;
	readonly token: "gold" | "xp" | "piece";
	readonly amount: number;
	readonly piece: Piece | null;
	readonly x: Tile;
	readonly y: Tile;
}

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

/** collect: whatever the mouse touches; remove: a click sells; box: the next drag draws a selection box; magic: a click casts World.spell */
export type Tool = "select" | "collect" | "remove" | "box" | "magic";

/** Everything a player (or a test) can do. The other layers have no other way to change the game. */
export type Action =
	| { readonly type: "select"; readonly ids: readonly number[]; readonly add?: boolean }	// add: toggles them, [] without add: nothing
	| { readonly type: "walk"; readonly x: Tile; readonly y: Tile }	// selected units, spread around the tile
	| { readonly type: "collect"; readonly id: number }
	| { readonly type: "sell"; readonly id: number }
	| { readonly type: "startBuilding"; readonly kind: Kind; readonly stored?: boolean }
	/** Selected units (workers if it is work) walk to the thing and go inside or harvest it. */
	| { readonly type: "enter"; readonly id: number }
	/** An own unit of this kind goes inside at once, wherever it is. instead: of this one, which comes out */
	| { readonly type: "put"; readonly id: number; readonly kind: number; readonly instead: number | null }
	/** The nearest worker without work does it. Refused with "notFound" if there is none. */
	| { readonly type: "callWorker"; readonly id: number }
	/** The orders for one thing that need nothing else, see Command. */
	| { readonly type: "leave"; readonly id: number; readonly kind: number | null }
	| { readonly type: "hours"; readonly id: number; readonly choice: number }
	| { readonly type: "hire" | "train" | "cancelTraining" | "speedUp" | "upgrade" | "store"; readonly id: number }
	| { readonly type: "buyLand"; readonly land: number; readonly resource: Resource }
	| { readonly type: "sellStored" | "takeUnit"; readonly kind: number }
	| { readonly type: "trade"; readonly resource: Resource; readonly buy: boolean }
	| { readonly type: "enlargeStorage" | "claimDaily" }
	| { readonly type: "buyTown"; readonly resource: "gold" | "cash" }
	| { readonly type: "buyMana"; readonly resource: "gold" | "cash" }
	| { readonly type: "learnSpell"; readonly spell: number; readonly resource: "gold" | "cash" }
	/** The tool "magic" for a spell that the player knows and can pay. */
	| { readonly type: "prepareSpell"; readonly spell: number }
	/** World.spell, around this tile */
	| { readonly type: "cast"; readonly x: Tile; readonly y: Tile }
	/** The battle is lost, but not all of the army. */
	| { readonly type: "leaveIsland" }
	| { readonly type: "buyLife" }
	| { readonly type: "setWaits"; readonly on: boolean }
	/** A building in the village of a neighbor */
	| { readonly type: "assist"; readonly id: number }
	| { readonly type: "answerHelper"; readonly id: string; readonly accept: boolean }
	/** The nearest selected unit walks to a wild animal and catches it. */
	| { readonly type: "capture"; readonly id: number }
	/** Selected units attack an enemy. Healers do nothing. */
	| { readonly type: "attack"; readonly id: number }
	/** Selected villagers repair an own building. */
	| { readonly type: "repair"; readonly id: number }
	/** The number in Skills.all */
	| { readonly type: "skill"; readonly id: number; readonly skill: number | "limit" }
	| { readonly type: "mix" | "powerUp"; readonly id: number }
	| { readonly type: "skipGoal"; readonly goal: number }
	/** Only sent to the server if there is a goal for it. */
	| { readonly type: "did"; readonly watch: Watch }
	/** What a dead enemy left behind */
	| { readonly type: "pickUp"; readonly id: number }
	| { readonly type: "buyPack"; readonly pack: number; readonly count: number }
	| { readonly type: "buyOffer"; readonly offer: number; readonly picks: readonly number[] }
	| { readonly type: "buyCollected"; readonly collection: number; readonly kind: number }
	| { readonly type: "claimCollection"; readonly collection: number }
	/** buy: pays instead of having all pieces */
	| { readonly type: "finishPieces"; readonly collection: number; readonly buy: boolean }
	/** id: of a material or a prize */
	| { readonly type: "forge"; readonly do: "buy" | "skip" | "take" | "prize" | "all"; readonly id: number }
	| HouseOrder
	/** One of the amounts in ui/cash.ts, for nothing */
	| { readonly type: "buyCash"; readonly amount: number }
	/** Of the village where the player is */
	| { readonly type: "rename"; readonly name: string }
	/** Only in a sandbox */
	| { readonly type: "setLevel"; readonly level: number }
	| { readonly type: "nest"; readonly nest: "dragons" | "monsters"; readonly do: "activate" | "step" | "skip" | "take"; readonly resource?: Resource }
	| { readonly type: "startMoving"; readonly id: number }	// a building
	| { readonly type: "place"; readonly x: Tile; readonly y: Tile }	// moves the placement there
	| { readonly type: "rotate" }	// the placement
	/** Shows another side of a building where it is. */
	| { readonly type: "turn"; readonly id: number }
	| { readonly type: "confirm" }
	| { readonly type: "cancel" }
	/** What the mouse does from now on. Starting a placement goes back to "select". */
	| { readonly type: "tool"; readonly tool: Tool }
	/** Only an event for the ui, which asks before it is sold. */
	| { readonly type: "askToSell"; readonly id: number }
	// for performance tests, the server never hears of these
	| { readonly type: "animate"; readonly animation: AnimationId }	// all units, 1: they wander around
	| { readonly type: "addUnits"; readonly count: number };	// the largest units of the village, near the middle

export type GameEvent =
	| { readonly type: "added"; readonly thing: Thing }
	| { readonly type: "removed"; readonly thing: Thing }
	| { readonly type: "status" }
	| { readonly type: "dropped"; readonly drop: Drop }
	| { readonly type: "pickedUp"; readonly drop: Drop }
	/** activity, ready, own, orientation or position of a building */
	| { readonly type: "changed"; readonly thing: Thing }
	| { readonly type: "levelUp"; readonly levels: readonly LevelUp[] }
	/** Finished, their rewards are in the resources already. */
	| { readonly type: "goals"; readonly goals: readonly Goal[] }
	/** From packs, offers, nests, the daily reward and the treasure of a quest ("collect"). by: the action */
	| { readonly type: "got"; readonly by: "buyPack" | "buyOffer" | "nest" | "forge" | "house" | "claimDaily" | "collect" | "buyCollected" | "claimCollection" | "finishPieces" | "answerHelper"; readonly rewards: readonly Reward[] }
	/** `from` attacks: its picture is in Thing.animation. With a projectile, `seconds` until it arrives where the target is now. */
	| { readonly type: "attack"; readonly from: Thing; readonly to: Thing; readonly projectile: string | null; readonly seconds: number }
	/** The unit at a place of Thing.activity.inside shoots from the building. */
	| { readonly type: "guard"; readonly from: Thing; readonly place: number; readonly to: Thing; readonly projectile: string; readonly seconds: number }
	/** The same without a target: it flies to a tile. */
	| { readonly type: "throw"; readonly from: Thing; readonly x: Tile; readonly y: Tile; readonly projectile: string; readonly seconds: number }
	/** Thing.animation is a special one now and begins with its first frame. */
	| { readonly type: "act"; readonly thing: Thing }
	/** size: tiles around the middle, or times the size of the picture. seconds: for those that are repeated */
	| { readonly type: "sight"; readonly sight: Sight; readonly x: Tile; readonly y: Tile; readonly size: number; readonly seconds?: number }
	| { readonly type: "cast"; readonly spell: Spell; readonly x: Tile; readonly y: Tile }
	/** Words above a unit: the name of a skill, or why it is not possible now. */
	| { readonly type: "says"; readonly thing: Thing; readonly text: string; readonly refused: boolean }
	/** amount < 0: damage, > 0: healed or repaired. The life of a guarded boss stays the same. */
	| { readonly type: "life"; readonly thing: Thing; readonly amount: number; readonly critical: boolean }
	/** It is not in `things` any more ("removed" comes too), but its picture can fall down. */
	| { readonly type: "died"; readonly thing: Thing }
	/** World.scene is another one now, or null. */
	| { readonly type: "scene" }
	/** World.survival has changed, at least every second. */
	| { readonly type: "survival" }
	/** World.raid has changed, at least every second. */
	| { readonly type: "raid" }
	/** Something of the player is attacked, at most every 30 seconds. */
	| { readonly type: "alarm"; readonly x: Tile; readonly y: Tile }
	| { readonly type: "selection" }
	| { readonly type: "tool" }
	| { readonly type: "askToSell"; readonly thing: Thing }
	/** The player sent units there. */
	| { readonly type: "sent"; readonly x: Tile; readonly y: Tile }
	| { readonly type: "placement" }
	| { readonly type: "collected"; readonly thing: Thing; readonly gained: Price }
	| { readonly type: "refused"; readonly reason: Refusal; readonly resource?: Resource };

/** What has happened in an attack so far */
export interface Raid {
	/** Of the village */
	readonly level: number;
	/** Until it is over */
	readonly seconds: number;
	readonly stolen: Loot;
	readonly left: Loot;
	/** Damage of the buildings that have something */
	readonly percent: number;
}

export interface Survival {
	/** How long the relic is protected already */
	readonly seconds: number;
	readonly killed: number;
	readonly relic: Thing;
	/** It was hurt a moment ago. */
	readonly attacked: boolean;
	/** What comes now, only for some seconds */
	readonly coming: { readonly boss: boolean; readonly number: number } | null;
}

export interface World {
	readonly size: Tile;
	/** The same as status.land. */
	readonly land: readonly Rect[];
	/** null: unknown */
	kind(id: number): Kind | null;
	readonly status: Status;
	/** In the order they were added. */
	readonly things: ReadonlyMap<number, Thing>;
	readonly drops: ReadonlyMap<number, Drop>;
	readonly selection: ReadonlySet<number>;
	readonly placement: Placement | null;
	readonly tool: Tool;
	readonly spellbook: Spellbook;
	/** The one that a click casts, with the tool "magic" */
	readonly spell: { readonly id: number; readonly area: number } | null;
	/** Buildings of a neighbor that can be helped, null: not on a visit */
	readonly helpable: ReadonlySet<number> | null;
	/** null: the game goes on. Orders to units are ignored during a scene. */
	readonly scene: Scene | null;
	/** In a survival arena */
	readonly survival: Survival | null;
	/** In an attack on another village */
	readonly raid: Raid | null;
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
