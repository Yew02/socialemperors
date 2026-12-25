// A part of the panel of the selected thing. It is built once, `update` changes only what is different.
import type { Update, Windows } from "./windows.ts";
import type { Action, Thing, World } from "../game/types.ts";

export interface PartContext {
	readonly game: World;
	readonly id: number;
	/** The thing as it is now: the game can replace the object. */
	readonly thing: () => Thing;
	readonly windows: Windows;
	readonly dispatch: (action: Action) => void;
	readonly signal: AbortSignal;
	/** false: the server takes no orders at all */
	readonly orders: boolean;
}
export interface Part { readonly nodes: readonly Node[]; readonly update: Update }

/** The buildings that train are not `own` meanwhile, but only the player's buildings have an activity. */
export const isMine = ({ own, activity }: Thing) => own || activity !== null;

/** Seconds until a countdown shows another text. */
export const nextSecond = (rest: number) => Math.max(0.05, rest % 1 || 1);
