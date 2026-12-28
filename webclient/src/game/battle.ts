// What special attacks need from the fights. Only types, src/game/fight.ts does it.
import type { Conditions } from "./conditions.ts";
import type { Power } from "./powers.ts";
import type { Entity, Random, Unit } from "./units.ts";
import type { AnimationId, Kind, Sight } from "./types.ts";

/** An animation during which something happens. Frames count from 1, like in the Flash client. */
export interface Act {
	readonly animation: AnimationId;
	/** Frames of the animation */
	readonly length: number;
	/** Per second, default 30 */
	readonly fps?: number;
	/** The frames in which something happens */
	readonly at: readonly number[];
	readonly happens: () => void;
	/** It is repeated for so long. Default: it plays once */
	readonly seconds?: number;
	/** The unit can walk meanwhile, and be thrown away. */
	readonly moves?: boolean;
	readonly end?: () => void;
}

export interface Battle {
	readonly random: Random;
	readonly conditions: Pick<Conditions, "add" | "poison" | "stun" | "throwAway" | "pull" | "canBePulled">;
	/** Enemies of somebody, the nearest ones first. Distances are straight lines between the front corners. */
	enemies(of: Entity, x: number, y: number, radius: number, most: number): readonly Entity[];
	friends(of: Entity, x: number, y: number, radius: number, most: number): readonly Entity[];
	/** The one it attacks now, if it is a unit in its range. */
	target(of: Unit): Unit | null;
	/** The one it attacks now, wherever it is. */
	aim(of: Unit): Entity | null;
	/** With the usual variance and defense */
	hit(by: Entity, to: Entity, attack: number): void;
	kill(by: Entity, to: Entity): void;
	heal(unit: Entity, amount: number): void;
	/** Hits when it arrives. */
	shoot(by: Entity, to: Entity, projectile: string, attack: number): void;
	/** To a tile. Returns the seconds until it is there. */
	throwTo(by: Entity, x: number, y: number, projectile: string, seconds?: number): number;
	perform(by: Unit, act: Act): void;
	later(seconds: number, happens: () => void): void;
	/** A new unit next to a tile, null: there is no place. life: instead of that of its kind */
	summon(by: Unit, kind: number, x: number, y: number, life?: number): Unit | null;
	/** How many of this kind (null: all) that it has called are alive */
	summoned(by: Unit, kind: number | null): number;
	/** It fights for the side of the other one. seconds null: forever. Returns false for bosses and buildings. */
	turn(unit: Entity, by: Unit, seconds: number | null): boolean;
	/** It is another kind for a while, with as much of its life. keepsLife: and with the same most life. */
	become(unit: Unit, kind: Kind | number, seconds: number, keepsLife: boolean): Unit | null;
	/** Goes away without dying. */
	dismiss(unit: Unit): void;
	/** For a while */
	empower(unit: Entity, power: Power, seconds: number): void;
	/** Everybody attacks this one instead of the others. */
	lure(unit: Entity, to: Unit): void;
	/** Whether it can stand there */
	hasRoom(unit: Unit, x: number, y: number): boolean;
	/** The LIMIT of a unit can be used at once. */
	fill(unit: Entity): void;
	/** Whatever belongs to the player there takes only a part of the damage. area: tiles in a line */
	shield(x: number, y: number, area: number, takes: number, seconds: number): void;
	show(sight: Sight, x: number, y: number, size: number, seconds?: number): void;
}
