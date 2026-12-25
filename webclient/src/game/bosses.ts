// What bosses of the quests on the map do instead of dying, and the doors that open when a wave of enemies is dead.
// The camera shows it while everything stands still, see Scene.moveTo and CQuest* of the Flash client.
import type { Entity } from "./units.ts";
import type { Quest, Scene, Thing } from "./types.ts";

export const LOW_LIFE = 0.1;
const CAMERA = 1, BARS = 1;	// seconds

type Behavior = Quest["bosses"][number]["behavior"];

interface Surroundings {
	readonly things: ReadonlyMap<number, Entity>;
	readonly quest: () => Quest | null;
	/** Another scene, or none any more. */
	readonly changed: () => void;
	/** Its picture is gone. */
	readonly remove: (thing: Entity) => void;
}

export class Bosses {
	readonly #world: Surroundings;
	readonly #scenes: { readonly scene: Scene; readonly thing: Entity }[] = [];
	readonly #shown = new Set<Thing>();	// they have a scene
	#time = 0;
	#mustLook = true;

	constructor(world: Surroundings) { this.#world = world; }

	get scene(): Scene | null { return this.#scenes[0]?.scene ?? null; }

	behavior(thing: Entity): Behavior {
		if (!thing.enemy || !thing.kind.unit) return null;
		return this.#world.quest()?.bosses.find(({ kind }) => kind === thing.kind.id)?.behavior ?? null;
	}

	/** Nothing can hurt it: before the door is open, or because it goes away now. */
	isSafe(thing: Entity) { return this.#shown.has(thing) || this.behavior(thing) === "guarded" && this.#doors().length > 0; }

	/** It has less than LOW_LIFE. */
	leave(thing: Entity) {
		const flees = this.behavior(thing) === "flees";
		this.#show(thing, flees ? this.#world.quest()!.says : null, flees ? 2 : 0, flees ? 1.5 : 1, 3.5);
	}

	/** Somebody died or the server said something new. */
	look() { this.#mustLook = true; }

	update(seconds: number) {
		if (this.#mustLook) {
			this.#mustLook = false;
			for (const { door, isOpen } of this.#doors()) if (isOpen) this.#show(door, null, 0, 1.5, this.#isGuarding() ? 3.5 : 2);
		}
		const first = this.#scenes[0];
		if (!first) return;
		const { scene: { arrive, delay, fade, end }, thing } = first;
		this.#time += seconds;
		if (this.#time >= arrive + delay + fade && !thing.removed) this.#world.remove(thing);
		if (this.#time < end) return;
		this.#shown.delete(thing);
		this.#scenes.shift();
		this.#time = 0;
		this.#world.changed();
	}

	#isGuarding() { return this.#world.quest()!.bosses.some(({ behavior }) => behavior === "guarded"); }

	/** Those that are still there */
	#doors() {
		const waves = this.#world.quest()?.waves ?? [];
		if (!waves.length) return [];
		const things = [...this.#world.things.values()];
		return waves.flatMap(({ kinds, door: { kind, x, y } }) => {
			const door = things.find(thing => thing.kind.id === kind && thing.x === x && thing.y === y);
			return door ? [{ door, isOpen: !things.some(thing => thing.enemy && kinds.includes(thing.kind.id)) }] : [];
		});
	}

	#show(thing: Entity, says: string | null, delay: number, fade: number, stay: number) {
		if (this.#shown.has(thing)) return;
		this.#shown.add(thing);
		const leave = CAMERA + stay;
		this.#scenes.push({ thing, scene: { x: thing.x, y: thing.y, thing, says, arrive: CAMERA, delay, fade, leave, end: leave + CAMERA + BARS } });
		if (this.#scenes.length === 1) this.#world.changed();
	}
}
