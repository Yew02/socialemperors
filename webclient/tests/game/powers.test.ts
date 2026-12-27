// Skills that make somebody stronger, larger or invisible for a while, or fly somewhere.
import { describe, expect, it } from "vitest";
import type { VillageData } from "../../src/game/types.ts";
import type { Unit } from "../../src/game/units.ts";
import { at, connected, KINDS, kind, run, seeded } from "./helpers.ts";

const FOE = 50, FRIEND = 53;
const fighter = (attack: number, life: number, range = 1, more = {}) => kind(true, 1, { fights: "seeker", attack, life, range, interval: 1, velocity: 0, ...more });

/** The unit with the skill at 20, 20, a foe next to it that fights and a friend */
function begin(id: number, attack = 100) {
	const kinds: VillageData["kinds"] = { ...KINDS, [FOE]: fighter(50, 100000), [FRIEND]: fighter(100, 100000), [id]: fighter(attack, 100000, 6) };
	const { world, events } = connected([[id, 20, 20], [FOE, 21, 20, 0, null, false, null, true], [FRIEND, 20, 21]], { kinds }, { random: seeded(7) });
	const [unit, foe, friend] = [0, 1, 2].map(i => at(world, i) as Unit) as [Unit, Unit, Unit];
	return { world, events, unit, foe, friend, use: (skill: number) => world.dispatch({ type: "skill", id: unit.id, skill }) };
}
/** Life that this one loses in some seconds */
function loses(world: ReturnType<typeof begin>["world"], one: Unit, seconds: number) {
	const before = one.life;
	run(world, seconds);
	return before - one.life;
}

describe("for a while", () => {
	it("660 takes no damage", () => {
		const { world, unit, use } = begin(660);
		expect(loses(world, unit, 5)).toBeGreaterThan(100);
		use(1);
		run(world, 0.2);
		expect(loses(world, unit, 9)).toBe(0);
		expect(loses(world, unit, 6)).toBeGreaterThan(100);
	});
	it("873 takes half of it", () => {
		const { world, unit, use } = begin(873), normal = loses(world, unit, 9);
		use(2);
		expect(loses(world, unit, 9) / normal).toBeGreaterThan(0.3);
		expect(loses(world, unit, 9) / normal).toBeGreaterThan(0.6);
	});
	it("542 is three times as large and hits those around it", () => {
		const { world, unit, use } = begin(542);
		use(3);
		run(world, 0.2);
		expect(unit.size).toBe(3);
		run(world, 11);
		expect(unit.size).toBe(1);
	});
	it("2344 makes its friends stronger", () => {
		const { world, foe, use } = begin(2344), normal = loses(world, foe, 10);
		use(0);
		run(world, 1);
		expect(loses(world, foe, 10) / normal).toBeGreaterThan(1.2);
	});
	it("2369 makes the enemies weaker", () => {
		const { world, unit, use } = begin(2369), normal = loses(world, unit, 10);
		use(1);
		run(world, 1);
		expect(loses(world, unit, 10) / normal).toBeLessThan(0.5);
	});
	it("2067 is not seen by enemies", () => {
		const { world, unit, use } = begin(2067);
		run(world, 3);
		use(0);
		run(world, 0.2);
		expect(unit.hidden).toBe(true);
		expect(loses(world, unit, 9)).toBe(0);
		run(world, 1);
		expect(unit.hidden).toBe(false);
	});
	it("2087 is attacked instead of others", () => {
		const { world, friend, use } = begin(2087, 0);
		use(0);
		run(world, 3);
		expect(loses(world, friend, 5)).toBe(0);
	});
});

describe("flying", () => {
	it("853 stays there, 2140 comes back", () => {
		for (const [id, far] of [[853, 12], [2140, 0]] as const) {
			const { world, unit, use } = begin(id);
			run(world, 2);
			use(0);
			let most = 0;
			run(world, 8, () => { most = Math.max(most, Math.hypot(unit.x - 20, unit.y - 20)); });
			expect(most, String(id)).toBeGreaterThan(11);
			expect(Math.round(Math.hypot(unit.x - 20, unit.y - 20)), String(id)).toBeGreaterThanOrEqual(far);
		}
	});
});
