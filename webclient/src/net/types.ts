// What main.ts knows about the network.
import type { VillageData } from "../game/types.ts";
import type { AssetSource } from "../render/types.ts";

export type NetErrorReason = "offline" | "noVillage" | "badData";

/** src/net/api.ts exports a class NetError extends Error with this shape. */
export interface NetErrorShape extends Error {
	readonly reason: NetErrorReason;
}

export interface Api extends AssetSource {
	/** Newest village of serve.py. Tries again if the server can not be reached, throws a NetError. */
	loadVillage(): Promise<VillageData>;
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
