import type { Thing } from "./types.ts";

/** Several own units, or one thing of anybody. If there are both, the units win. */
export function select(old: ReadonlySet<number>, ids: readonly number[], add: boolean, things: ReadonlyMap<number, Thing>): number[] {
	const chosen = new Set(add ? old : []);
	for (const id of new Set(ids)) {
		if (!things.has(id)) continue;
		if (!chosen.delete(id)) chosen.add(id);
	}
	const units = [...chosen].filter(id => things.get(id)!.kind.unit);
	if (!units.length) return [...chosen].slice(-1);
	if (units.length === 1) return units;	// also one of somebody else, to look at it
	const own = units.filter(id => things.get(id)!.own);
	return own.length ? own : units.slice(0, 1);
}
