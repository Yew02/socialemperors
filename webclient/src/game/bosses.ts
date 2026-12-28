// What bosses of the quests on the map do instead of dying, and the doors that open when a wave of enemies is dead.
// The camera shows it while everything stands still, see Scene.moveTo and CQuest* of the Flash client.
import type { Entity } from "./units.ts";
import type { Quest, Scene, Thing } from "./types.ts";

export const LOW_LIFE = 0.1;
const CAMERA = 1, BARS = 1;	// seconds

type Behavior = Quest["bosses"][number]["behavior"];

interface Surroundings {
	readonly things: ReadonlyMap<number, Entity>;
	/** Of the village or of an island */
	readonly quest: () => (Pick<Quest, "bosses" | "waves"> & Partial<Pick<Quest, "says">>) | null;
	/** Another scene, or none any more. */
	readonly changed: () => void;
	/** Its picture is gone. */
	readonly remove: (thing: Entity) => void;
}

export class Bosses {
	readonly #world: Surroundings;
	/** also: what goes away with the thing */
	readonly #scenes: { readonly scene: Scene; readonly thing: Entity; readonly also: readonly Entity[] }[] = [];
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
		this.#show(thing, flees ? this.#world.quest()!.says ?? null : null, flees ? 2 : 0, flees ? 1.5 : 1, 3.5);
	}

	/** Somebody died or the server said something new. */
	look() { this.#mustLook = true; }

	update(seconds: number) {
		if (this.#mustLook) {
			this.#mustLook = false;
			const opened = this.#doors().filter(({ door, isOpen }) => isOpen && !this.#shown.has(door));
			for (const [i, { door, kinds }] of opened.entries()) {
				const same = opened.filter(other => other.kinds.join() === kinds.join()).map(other => other.door);
				if (opened.findIndex(other => other.door === same[0]) !== i) continue;
				// QuestBossDragon2: a boss dies with its wave
				if (door.kind.unit) this.#show(door, null, 0.5, 0, 3);
				else this.#show(door, null, 0, 1.5, this.#isGuarding() ? 3.5 : 2, same.slice(1));
			}
		}
		const first = this.#scenes[0];
		if (!first) return;
		const { scene: { arrive, delay, fade, end }, thing, also } = first;
		this.#time += seconds;
		if (this.#time >= arrive + delay + fade && !thing.removed) for (const one of [thing, ...also]) this.#world.remove(one);
		if (this.#time < end) return;
		for (const one of [thing, ...also]) this.#shown.delete(one);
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
			const door = things.find(thing => thing.kind.id === kind && thing.server?.x === x && thing.server.y === y);
			return door ? [{ door, kinds, isOpen: !things.some(thing => thing.enemy && kinds.includes(thing.kind.id)) }] : [];
		});
	}

	#show(thing: Entity, says: string | null, delay: number, fade: number, stay: number, also: readonly Entity[] = []) {
		if (this.#shown.has(thing)) return;
		for (const one of [thing, ...also]) this.#shown.add(one);
		const leave = CAMERA + stay;
		this.#scenes.push({ thing, also, scene: { x: thing.x, y: thing.y, thing, says, arrive: CAMERA, delay, fade, leave, end: leave + CAMERA + BARS } });
		if (this.#scenes.length === 1) this.#world.changed();
	}
}
