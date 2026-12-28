// What main.ts knows about the network.
import type { Catalog, Collections, Command, CommandResult, Islands, IslandStart, Neighbors, Rivals, Start, VillageData } from "../game/types.ts";
import type { AssetSource } from "../render/types.ts";

export type NetErrorReason = "offline" | "noVillage" | "badData";

/** src/net/api.ts exports a class NetError extends Error with this shape. */
export interface NetErrorShape extends Error {
	readonly reason: NetErrorReason;
}

export interface Player { readonly id: string; readonly name: string; readonly level: number; readonly sandbox: boolean }

/** from: a village to copy, null: an empty one. sandbox: false makes a normal village out of a sandbox. */
export interface NewVillage { readonly name: string; readonly from: string | null; readonly sandbox: boolean; readonly level: number | null }
export type Created = { readonly ok: true; readonly player: string } | { readonly ok: false; readonly reason: string };

export interface Api extends AssetSource {
	/** Tries again if the server can not be reached, throws a NetError. The same for open(). */
	players(): Promise<Player[]>;
	/** Only one attempt, throws a NetError. No other village changes. */
	create(village: NewVillage): Promise<Created>;
	/** Opens a village and takes control of it. undefined: the newest player, the first town */
	open(player?: string, town?: number): Promise<VillageData>;
	/** One after the other, in the order of the calls. Never rejects and never sends a command twice. */
	send(command: Command): Promise<CommandResult>;
	/** After the answer to everything that was sent before. Never rejects. */
	idle(): Promise<unknown>;
	/** After all commands that were sent before. Then the commands are for the island, until a village is opened. Never rejects. */
	depart(order: Start): Promise<IslandStart>;
	/** Throws a NetError. */
	islands(): Promise<Islands>;
	/** Throws a NetError. */
	neighbors(): Promise<Neighbors>;
	/** Whom the open village can attack */
	rivals(): Promise<Rivals>;
	/** Throws a NetError. */
	catalog(): Promise<Catalog>;
	/** Throws a NetError. */
	collections(): Promise<Collections>;
	/** For <img src>. */
	thumbnail(image: string): string;
	/** The whole unit, only for those that buildings train. */
	figure(image: string): string;
	/** The same for the pictures of goals, packs and people. */
	picture(name: string): string;
}

export interface ApiOptions {
	readonly base?: string;	// default ""
	readonly fetch?: typeof fetch;
	readonly wait?: (milliseconds: number) => Promise<void>;
	/** Called before every new attempt, starting with 1. */
	readonly onRetry?: (attempt: number) => void;
}

/** src/net/api.ts exports: createApi */
export type CreateApi = (options?: ApiOptions) => Api;
