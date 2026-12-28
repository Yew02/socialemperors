// What main.ts knows about the user interface. It is plain HTML on top of the canvas.
import type { Drop, Action, Catalog, Collections, Islands, Neighbors, Refusal, Rivals, Start, StartVisit, World } from "../game/types.ts";

/** Numbers to show, the same as RenderStats. */
export interface PanelStats {
	readonly fps: number;
	readonly slowest: number;
	readonly cpu: number;
	readonly things: number;
	readonly visible: number;
	readonly atlases: number;
	readonly textureBytes: number;
	readonly budgetBytes: number;
	readonly gpu: string;
}

export interface Settings {
	readonly footprints: boolean;
	/** MB, null: automatic */
	readonly textureBudget: number | null;
}

export interface UiOptions {
	/** The only way to change the game. */
	readonly dispatch: (action: Action) => void;
	/** Called once at the start with the stored settings, and after every change. */
	readonly onSettings: (settings: Settings) => void;
	/** For the shop, called every time it is opened. Can reject. */
	readonly loadCatalog: () => Promise<Catalog>;
	/** For the book of units. Can reject. */
	readonly loadCollections: () => Promise<Collections>;
	/** For the map of the world. Can reject. */
	readonly loadIslands: () => Promise<Islands>;
	/** Goes to an island, another world is attached then. The answer: why not, or null */
	readonly onDepart: (order: Exclude<Start, StartVisit>) => Promise<Refusal | null>;
	/** Whom the player can attack. Can reject. */
	readonly loadRivals: () => Promise<Rivals>;
	/** For the bar at the bottom. Can reject. */
	readonly loadNeighbors: () => Promise<Neighbors>;
	/** To the village of a neighbor, answered like onDepart */
	readonly onVisit: (neighbor: string) => Promise<Refusal | null>;
	/** Back to the village */
	readonly onReturn: () => void;
	/** To another village of the player, by its place in the list */
	readonly onTravel: (town: number) => void;
	readonly thumbnail: (image: string) => string;
	/** The whole unit, only for those that buildings train. */
	readonly figure: (image: string) => string;
	/** Pictures of goals, packs and people. */
	readonly picture: (name: string) => string;
	/** Moves the camera to a tile. */
	readonly look?: (x: number, y: number) => void;
	/** Does not open it. Never rejects. */
	readonly createVillage: (village: CreateVillage) => Promise<{ readonly player: string } | { readonly reason: string }>;
	/** To the village with this id */
	readonly onOpen: (player: string) => void;
	/** Open the village again, after takenOver or offline. */
	readonly onReload: () => void;
	readonly storage?: Pick<Storage, "getItem" | "setItem">;	// default: localStorage
}

export interface PlayerChoice { readonly id: string; readonly name: string; readonly level: number; readonly sandbox: boolean }

/** The same as NewVillage in net/types.ts */
export interface CreateVillage { readonly name: string; readonly from: string | null; readonly sandbox: boolean; readonly level: number | null }

export interface Ui {
	/** Lets the player choose a village, resolves with its id. */
	choosePlayer(players: readonly PlayerChoice[]): Promise<string>;
	/** Shows resources, selection, placement and refusals of this world from now on. */
	attach(world: World): void;
	showStats(stats: PanelStats): void;
	/** Middle of where something from the ground goes, on the screen. */
	placeOf(token: Drop["token"]): { readonly x: number; readonly y: number };
	/** Text at the bottom of the screen, null removes it. */
	showMessage(message: Message | null): void;
	destroy(): void;
}

export type Message =
	| { readonly type: "loading" }
	| { readonly type: "loaded"; readonly seconds: number; readonly missing: readonly string[] }
	| { readonly type: "retrying"; readonly attempt: number }
	| { readonly type: "error"; readonly reason: "offline" | "noVillage" | "badData" | "graphics" | "unknown"; readonly detail?: string };

/** src/ui/ui.ts exports: createUi */
export type CreateUi = (parent: HTMLElement, options: UiOptions) => Ui;
