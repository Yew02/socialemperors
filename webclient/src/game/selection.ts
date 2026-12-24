import type { Thing } from "./types.ts";

/** Several units or one building. If there are both, the units win. */
export function select(old: ReadonlySet<number>, ids: readonly number[], add: boolean, things: ReadonlyMap<number, Thing>): number[] {
	const chosen = new Set(add ? old : []);
	for (const id of new Set(ids)) {
		if (!things.has(id)) continue;
		if (!chosen.delete(id)) chosen.add(id);
	}
	const units = [...chosen].filter(id => things.get(id)!.kind.unit);
	return units.length ? units : [...chosen].slice(-1);
}
