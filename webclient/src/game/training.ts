// Lets units come out of their building when their training is over. The server does not do it by itself.
import type { Entity } from "./units.ts";
import type { Refusal, Time } from "./types.ts";

const FIRST_PAUSE = 30, LONGEST_PAUSE = 300;	// seconds between tries after a refusal

interface Watched { next: number; pause: number; told: boolean }

export class Training {
	readonly #watched = new Map<Entity, Watched>();

	/** Has to be called for every new and changed thing. */
	watch(thing: Entity) {
		if (!thing.activity?.training) this.#watched.delete(thing);
		else if (!this.#watched.has(thing)) this.#watched.set(thing, { next: 0, pause: 0, told: false });
	}

	forget(thing: Entity) { this.#watched.delete(thing); }

	/** `time`: of the server, `now`: of the local clock, which does not jump. */
	update(time: Time, now: number, finish: (thing: Entity) => void) {
		for (const [thing, { next }] of this.#watched) {
			if (thing.activity!.training!.ready <= time && next <= now) finish(thing);
		}
	}

	finished(thing: Entity) {
		const watched = this.#watched.get(thing);
		if (watched) Object.assign(watched, { next: 0, pause: 0, told: false });
	}

	/** Returns whether the player should hear of it. */
	refused(thing: Entity, reason: Refusal, now: number): boolean {
		const watched = this.#watched.get(thing);
		if (!watched) return true;
		if (reason === "notReady") {	// the clocks differ a little
			watched.next = now + 2;
			return false;
		}
		watched.pause = Math.min(LONGEST_PAUSE, watched.pause * 2 || FIRST_PAUSE);
		watched.next = now + watched.pause;
		const tell = !watched.told;
		watched.told = true;
		return tell;
	}

	/** Something is different, perhaps it is possible now. */
	retry() {
		for (const watched of this.#watched.values()) watched.next = 0;
	}
}
