// Finds out which things the server means. It names them by kind and position, and identical ones are interchangeable.
import type { Job } from "./commands.ts";
import type { Entity, Unit } from "./units.ts";
import type { Change, ItemRef } from "./types.ts";

const key = ({ kind, x, y }: ItemRef) => `${kind},${x},${y}`;

/** The thing of every change, from the state before all of them. undefined: added, or not known here. */
export function findThings(changes: readonly Change[], things: Iterable<Entity>, job: Job): (Entity | undefined)[] {
	const refs = changes.map(change => change.type === "added" ? null : key(change.type === "changed" ? change.from : change.item));
	const candidates = new Map<string, Entity[]>();
	for (const name of refs) if (name !== null) candidates.set(name, []);
	if (candidates.size) for (const thing of things) if (thing.server) candidates.get(key(thing.server))?.push(thing);

	const found: (Entity | undefined)[] = changes.map(() => undefined);
	// First those that did exactly what the job wanted, then others of the job, then any.
	for (const least of [2, 1, 0]) {
		changes.forEach((change, i) => {
			if (found[i] || refs[i] === null) return;
			const group = candidates.get(refs[i]!)!;
			const index = group.findIndex(thing => match(thing, change, job) >= least);
			if (index >= 0) found[i] = group.splice(index, 1)[0];
		});
	}
	return found;
}

function match(thing: Entity, change: Change, job: Job): number {
	if (job.type === "build") return 0;
	if (job.type === "fight") return job.killed.includes(thing) || job.lost.includes(thing) ? 1 : 0;
	if (job.type === "enter") return job.target === thing || job.units.includes(thing as Unit) ? 1 : 0;
	const target = job.type === "walk" ? job.targets.get(thing as Unit) : job.thing === thing ? job : undefined;
	if (!target) return 0;
	return "x" in target && target.x === change.item.x && target.y === change.item.y ? 2 : 1;
}

/**
 * If identical units changed places, the server may say that nothing or something simpler happened.
 * Then exchange what the server knows, so that every unit is where it was sent.
 */
export function exchange(targets: ReadonlyMap<Unit, { readonly x: number; readonly y: number }>) {
	const isAt = (unit: Unit, { x, y }: { x: number; y: number }) => unit.server!.x === x && unit.server!.y === y;
	const wrong = [...targets].filter(([unit, target]) => !unit.removed && !isAt(unit, target));
	for (const [unit, target] of wrong) {
		if (isAt(unit, target)) continue;	// got it from an earlier one
		const other = wrong.find(([other, wanted]) => other !== unit && other.kind === unit.kind && isAt(other, target) && !isAt(other, wanted))?.[0];
		if (!other) continue;
		[unit.server, other.server] = [other.server, unit.server];
		[unit.orientation, other.orientation] = [other.orientation, unit.orientation];
		[unit.ready, other.ready] = [other.ready, unit.ready];
		[unit.own, other.own] = [other.own, unit.own];
	}
}
