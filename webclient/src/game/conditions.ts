// What special attacks do to units besides taking life: they fly through the air, burn, are frozen and so on. IsoUnit.pushInAir, stun,
// poison, incinerate and IsoFightingElement.freeze, electrocute of the Flash client.
import { SIZE } from "./grid.ts";
import { Unit } from "./units.ts";
import type { Entity, Random } from "./units.ts";
import type { Ailment, GameEvent, Kind } from "./types.ts";

export const LYING = 3;	// animation
const FLY = 1, STUNNED = 2.5, STUN_FLY = 1;	// seconds
const HEIGHT = 150, STUN_HEIGHT = 100;	// px
const POISON = 3;	// seconds
const HELPLESS: readonly Ailment[] = ["frozen", "electrified", "stunned", "held"];

interface Condition {
	readonly ailment: Ailment;
	readonly by: Entity;
	/** Every time, 0: none */
	readonly attack: number;
	readonly every: number;
	next: number;
	/** How often still */
	left: number;
	/** So many others next to it can get it too. */
	readonly spreads: number;
}

interface Flight {
	readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number;
	readonly begun: number;
	readonly seconds: number;
	readonly height: number;
	readonly then: ((unit: Unit) => void) | undefined;
}

interface Surroundings {
	readonly random: Random;
	readonly emit: (event: GameEvent) => void;
	readonly hit: (by: Entity, to: Entity, attack: number) => void;
	/** Friends of this unit around it */
	readonly friends: (unit: Unit, radius: number, most: number) => readonly Entity[];
	readonly freePlace: (kind: Kind, x: number, y: number) => { readonly x: number; readonly y: number } | null;
	/** It is busy with an attack that nothing can stop. */
	readonly isActing: (unit: Unit) => boolean;
	/** Stops walking and fighting. */
	readonly stop: (unit: Unit) => void;
	/** It stands on the ground again. */
	readonly landed: (unit: Unit) => void;
}

export class Conditions {
	readonly #world: Surroundings;
	readonly #all = new Map<Unit, Condition[]>();
	readonly #flying = new Map<Unit, Flight>();
	#clock = 0;

	constructor(world: Surroundings) { this.#world = world; }

	has(unit: Entity, ailment: Ailment) { return unit.ailments.includes(ailment); }
	isHelpless(thing: Entity) { return thing instanceof Unit && (this.#flying.has(thing) || thing.ailments.some(one => HELPLESS.includes(one))); }

	forget(unit: Entity) {
		if (!(unit instanceof Unit)) return;
		this.#all.delete(unit);
		this.#flying.delete(unit);
	}

	/** Everything except poison and stun. `attack`: every time */
	add(unit: Entity, ailment: Ailment, by: Entity, attack: number, times: number, every: number, spreads = 0) {
		if (!(unit instanceof Unit) || unit.removed || unit.life <= 0 || this.has(unit, ailment)) return;
		const list = this.#all.get(unit) ?? [];
		this.#all.set(unit, list);
		list.push({ ailment, by, attack, every, next: this.#clock + every, left: times, spreads });
		this.#name(unit, list);
		if (HELPLESS.includes(ailment)) this.#world.stop(unit);
	}

	/** `spreads`: to so many friends next to it, whenever it hurts */
	poison(unit: Entity, by: Entity, attack: number, times: number, spreads = 0) { this.add(unit, "poisoned", by, attack, times, POISON, spreads); }

	/** Only units with less than this population: they fly up and lie on the ground for a while. */
	stun(unit: Entity, by: Entity, below: number) {
		if (!this.#canBeMoved(unit) || unit.kind.population >= below) return;
		this.add(unit, "stunned", by, 0, 1, STUNNED);
		this.#fly(unit, unit.x, unit.y, STUN_FLY, STUN_HEIGHT);
		unit.pose = LYING;
		this.#world.emit({ type: "act", thing: unit });
	}

	/** Away from somebody. Returns whether it flies. */
	throwAway(unit: Entity, by: Pick<Entity, "x" | "y">, tiles: number, then?: (unit: Unit) => void): boolean {
		if (!this.#canBeMoved(unit)) return false;
		const { random, freePlace, stop } = this.#world;
		let dx = Math.round(unit.x) - Math.round(by.x), dy = Math.round(unit.y) - Math.round(by.y);
		if (!dx && !dy) {
			dx = random() + 0.01;	// the same as in the original: never up
			dy = random();
		}
		const length = Math.hypot(dx, dy), place = freePlace(unit.kind, inside(unit.x + dx / length * tiles), inside(unit.y + dy / length * tiles));
		if (!place) return false;
		stop(unit);
		this.#fly(unit, place.x, place.y, FLY, HEIGHT, then);
		return true;
	}

	/** Slowly to a place, whatever it is. */
	pull(unit: Unit, x: number, y: number, seconds: number, then: (unit: Unit) => void) {
		this.#world.stop(unit);
		this.#fly(unit, x, y, seconds, 0, then);
	}

	canBePulled(unit: Entity): unit is Unit { return this.#canBeMoved(unit); }

	#canBeMoved(unit: Entity): unit is Unit {
		return unit instanceof Unit && !unit.removed && unit.life > 0 && !unit.kind.boss && !this.isHelpless(unit) && !this.#world.isActing(unit);
	}

	#fly(unit: Unit, x1: number, y1: number, seconds: number, height: number, then?: (unit: Unit) => void) {
		this.#flying.set(unit, { x0: unit.x, y0: unit.y, x1, y1, begun: this.#clock, seconds, height, then });
	}

	#name(unit: Unit, list: readonly Condition[]) {
		unit.ailments = list.map(({ ailment }) => ailment);
		if (!list.length) this.#all.delete(unit);
	}

	update(clock: number) {
		this.#clock = clock;
		for (const [unit, flight] of [...this.#flying]) {
			const { x0, y0, x1, y1, begun, seconds, height, then } = flight, part = Math.min((clock - begun) / seconds, 1);
			unit.place(x0 + (x1 - x0) * part, y0 + (y1 - y0) * part);
			unit.lift = height * (1 - (2 * part - 1) ** 2);
			if (part < 1) continue;
			this.#flying.delete(unit);
			unit.lift = 0;
			if (!this.has(unit, "stunned")) this.#world.landed(unit);
			then?.(unit);
		}
		for (const [unit, list] of [...this.#all]) {
			for (const one of [...list]) if (!unit.removed && clock >= one.next) this.#hurt(unit, one, list);
		}
	}

	#hurt(unit: Unit, one: Condition, list: Condition[]) {
		const { ailment, by, attack, every, spreads } = one;
		one.next += every;
		one.left--;
		if (one.left <= 0) {
			list.splice(list.indexOf(one), 1);
			this.#name(unit, list);
			if (ailment === "stunned") {
				unit.pose = null;
				this.#world.landed(unit);
			}
		} else if (spreads) {
			for (const friend of this.#world.friends(unit, 1, spreads)) this.poison(friend, by, attack, one.left, spreads);
		}
		if (attack > 0) this.#world.hit(by, unit, attack);
	}
}

const inside = (position: number) => Math.min(SIZE - 1, Math.max(0, Math.round(position)));
