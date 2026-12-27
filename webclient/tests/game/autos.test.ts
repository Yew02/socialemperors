// Every attack that units do by themselves, read from the Flash client, is used once.
import { describe, expect, it } from "vitest";
import { autoOf } from "../../src/game/autos.ts";
import type { VillageData } from "../../src/game/types.ts";
import type { Unit } from "../../src/game/units.ts";
import original from "../../src/game/original/autos.json" with { type: "json" };
import { at, connected, KINDS, kind, run, seeded } from "./helpers.ts";

const FOE = 50, SECONDS = 90, SIGHT = 9;
const fighter = (attack: number, life: number, range = 1, more = {}) => kind(true, 1, { fights: "seeker", attack, life, range, ...more });
interface Book { phases?: unknown; zones?: { far: number; attacks: (unknown[] | null)[]; timed?: unknown }[]; enters?: unknown; died?: unknown; always?: unknown }
const { kinds: byKind, books } = original as unknown as { kinds: Record<string, number>; books: Book[] };

function numbers(value: unknown, names: readonly string[]): number[] {
	if (typeof value !== "object" || value === null) return [];
	return Object.entries(value).flatMap(([name, one]) => names.includes(name) && typeof one === "number" ? [one] : numbers(one, names));
}

/** A foe at this distance that does not fight back, and what is seen that a normal attack does not have */
function fight(id: number, range: number, far: number, life = 3000) {
	const called = [...new Set(numbers((books[byKind[id]!]), ["call", "egg"]))].filter(one => one !== id);
	const kinds: VillageData["kinds"] = { ...KINDS, [FOE]: fighter(0, life, 1, { fights: null, velocity: 0 }), ...Object.fromEntries(called.map(one => [one, fighter(0, 100, 1, { fights: null })])),
		[id]: fighter(10, 9000, range, { interval: 1, velocity: 0, summons: called }) };
	const foes = [[far, 0], [far, 1], [0, far], [far, far]].map(([x, y]): [number, number, number, number, null, boolean, null, boolean] => [FOE, 20 + x!, 20 + y!, 0, null, false, null, true]);
	const { world, events } = connected([[id, 20, 20], ...foes, ...called.map((one): [number, number, number, number, null, boolean, null, boolean] => [one, 80, 80, 0, null, false, null, true])], { kinds }, { random: seeded(7) });
	const seen = new Set<string>(), size = world.things.size, unit = at(world, 0) as Unit;
	run(world, SECONDS, () => {
		if (unit.pose !== null) seen.add("act");
		if (unit.animation > 5) seen.add("phase");
		if (world.things.size > size) seen.add("minion");
		for (const { ailments, lift } of world.things.values()) if (ailments.length || lift > 0) seen.add("ill");
	});
	if (unit.removed) seen.add("gone");
	for (const { type } of events) if (type === "sight" || type === "throw") seen.add(type);
	return { seen, unit, events };
}

describe("what units do by themselves", () => {
	const kinds = new Map(Object.entries(byKind).map(([kind, book]) => [book, Number(kind)]));
	const attacking = books.flatMap((book, i) => book.phases || book.zones ? [[kinds.get(i)!, book] as const] : []);
	it.each(attacking)("%i", (id, { zones = [], phases }) => {
		const wanted = zones.filter(({ attacks, timed }) => timed || attacks.some(attack => attack?.some(step => !("hit" in (step as object)))));
		const range = Math.max(1, ...zones.map(({ far }) => far));
		for (const far of phases ? [1] : wanted.map(({ far }) => far)) {
			const [strong, weak] = [3000, 300].map(life => fight(id, range, Math.min(far, SIGHT), life).seen);	// some only eat weak ones
			expect([...strong!, ...weak!], `${far} tiles`).not.toEqual([]);
		}
	});
	it("has steps for everything", () => {
		for (const id of Object.keys(byKind)) expect(autoOf(Number(id))).not.toBeNull();
		expect(autoOf(1)).toBeNull();
	});
});
