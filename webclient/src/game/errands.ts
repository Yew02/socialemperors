// Units that walk to a building or tree to go inside, or to a wild animal to catch it.
import type { Entity, Unit } from "./units.ts";

const PATIENCE = 1;	// seconds that the first ones wait for the others

interface Errand { target: Entity; readonly units: Set<Unit>; waited: number }

/** How many more units it can take. */
export function freePlaces({ activity, kind, own }: Entity): number {
	if (kind.animal) return own ? 0 : 1;
	if (activity) return Math.max(0, activity.capacity - activity.inside.length);
	return kind.harvest ? 1 : 0;	// nobody was there yet
}

export class Errands {
	#errands: Errand[] = [];

	add(target: Entity, units: Iterable<Unit>) { this.#errands.push({ target, units: new Set(units), waited: 0 }); }

	has(unit: Unit) { return this.#errands.some(({ units }) => units.has(unit)); }

	isGoing(unit: Unit, target: Entity) { return this.#errands.some(errand => errand.target === target && errand.units.has(unit)); }

	/** How many are on their way to it. */
	count(target: Entity) { return this.#errands.reduce((sum, errand) => sum + (errand.target === target ? errand.units.size : 0), 0); }

	release(unit: Unit) {
		for (const { units } of this.#errands) units.delete(unit);
	}

	/** The target is gone, or was replaced by another one. */
	replace(old: Entity, target: Entity | null) {
		for (const errand of this.#errands) {
			if (errand.target !== old) continue;
			if (target) errand.target = target;
			else errand.units.clear();
		}
	}

	clear() { this.#errands = []; }

	/** `arrive` gets those who are there, together if they arrive at about the same time. */
	update(seconds: number, arrive: (target: Entity, units: Unit[]) => void) {
		if (!this.#errands.length) return;
		for (const errand of this.#errands) {
			const { units } = errand;
			let there = 0;
			for (const unit of units) if (!unit.walking) there++;
			if (!there) continue;
			errand.waited += seconds;
			if (there < units.size && errand.waited < PATIENCE) continue;
			const arrived = [...units].filter(unit => !unit.walking);
			for (const unit of arrived) units.delete(unit);
			errand.waited = 0;
			arrive(errand.target, arrived);
		}
		this.#errands = this.#errands.filter(({ units }) => units.size > 0);
	}
}
