// The spells of the spellbook.
import { describe, expect, it } from "vitest";
import { ranksOf } from "../../src/game/spells.ts";
import type { SpellbookData, VillageData } from "../../src/game/types.ts";
import type { Unit } from "../../src/game/units.ts";
import { all, at, connected, KINDS, kind, run, seeded } from "./helpers.ts";

const FOE = 50, HUT = 51, FRIEND = 53, HALL = 54, BOSS = 55, GOLEM = 630;
const still = { fights: "civilian", life: 100000, velocity: 0 } as const;
const IDS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const spellbook: SpellbookData = {
	spells: IDS.map(id => ({ id, name: `Spell ${id}`, text: "", image: "", mana: 5, level: 1, prices: [], summons: [] })), ranks: [25, 50], manaPrices: [], manaAmount: 5,
};
const kinds: Record<string, VillageData["kinds"][string]> = {
	...KINDS, [FOE]: kind(true, 1, still), [BOSS]: kind(true, 1, { ...still, boss: true, spared: true }), [HUT]: kind(false, 3, { life: 100000 }), [HALL]: kind(false, 3, { life: 100000, spared: true }),
	[FRIEND]: kind(true, 1, { fights: "seeker", life: 1000, attack: 100, velocity: 10 }), [GOLEM]: kind(true, 1, { life: 9 }),
};
type Row = Parameters<typeof connected>[0][number];
const enemy = (id: number, x: number, y: number): Row => [id, x, y, 0, null, false, null, true];

function begin(items: Row[], uses = 0, mana = 100) {
	const magic = { mana, learned: Object.fromEntries(IDS.map(id => [id, uses])) };
	const { world, events, ...server } = connected(items, { kinds, spellbook, magic }, { random: seeded(7) });
	return { world, events, ...server, cast(spell: number, x = 20, y = 20) {
		world.dispatch({ type: "prepareSpell", spell });
		world.dispatch({ type: "cast", x, y });
	} };
}
const lost = (one: { readonly life: number; readonly kind: { readonly life: number } }) => one.kind.life - one.life;

describe("casting", () => {
	it("is a tool for one click", () => {
		const { world, events, cast } = begin([enemy(FOE, 20, 20)]);
		world.dispatch({ type: "prepareSpell", spell: 2 });
		expect([world.tool, world.spell]).toEqual(["magic", { id: 2, area: 5 }]);
		world.dispatch({ type: "tool", tool: "select" });
		expect(world.spell).toBeNull();
		cast(2);
		expect(world.tool).toBe("select");
		expect(events.filter(({ type }) => type === "cast")).toHaveLength(1);
		cast(2);	// the first one is not answered yet
		expect(events.filter(({ type }) => type === "cast")).toHaveLength(1);
	});
	it("needs mana, and the spell has to be known", () => {
		const { world, events } = begin([], 0, 4);
		world.dispatch({ type: "prepareSpell", spell: 2 });
		world.dispatch({ type: "prepareSpell", spell: 99 });
		expect(world.tool).toBe("select");
		expect(events.filter(event => event.type === "refused").map(({ reason }) => reason)).toEqual(["notAllowed", "notFound"]);
	});
	it("gets stronger", () => {
		for (const [uses, area] of [[24, 5], [25, 7], [50, 9]] as const) {
			const { world } = begin([], uses);
			world.dispatch({ type: "prepareSpell", spell: 7 });
			expect(world.spell!.area).toBe(area);
		}
		for (const id of IDS) expect(ranksOf(id)).toHaveLength(3);
	});
});

describe("spells", () => {
	it("fire and hail hurt enemies only", () => {
		for (const spell of [2, 3]) {
			const { world, cast } = begin([enemy(FOE, 20, 20), [FRIEND, 21, 20], enemy(FOE, 40, 40)]);
			world.update(0);
			cast(spell);
			run(world, 6);
			expect(lost(at(world, 0))).toBeGreaterThan(50);
			expect(lost(at(world, 2))).toBe(0);
			expect(lost(at(world, 1))).toBe(0);
		}
	});
	it("hail hits a building once and spares the town hall", () => {
		const { world, cast } = begin([enemy(HUT, 21, 21), enemy(HALL, 25, 21)], 50);
		cast(3);
		run(world, 6);
		expect(lost(at(world, 0))).toBeGreaterThan(1400);
		expect(lost(at(world, 0))).toBeLessThan(2400);
		expect(lost(at(world, 1))).toBe(0);
	});
	it("ice freezes, but not bosses", () => {
		const { world, cast } = begin([enemy(FOE, 20, 20), enemy(BOSS, 21, 20)]);
		cast(4);
		run(world, 3);
		expect([at(world, 0).ailments, at(world, 1).ailments]).toEqual([["frozen"], []]);
		run(world, 16);
		expect(at(world, 0).ailments).toEqual([]);
	});
	it("rain heals", () => {
		const { world, cast } = begin([[FRIEND, 20, 20]], 25);
		(at(world, 0) as Unit).life = 500;
		cast(5);
		run(world, 10);
		expect(at(world, 0).life).toBe(700);
	});
	it("a golem comes with a life of its own", () => {
		const { world, cast } = begin([[FRIEND, 40, 40]], 50);
		cast(6);
		run(world, 3);
		const golem = all(world).find(one => one.kind.id === GOLEM)!;
		expect([golem.own, golem.enemy, golem.life, golem.summoned]).toEqual([true, false, 7000, true]);
	});
	it("the abyss and the black hole kill everything but bosses and the town hall", () => {
		for (const spell of [7, 16]) {
			const { world, cast } = begin([enemy(FOE, 20, 21), enemy(HUT, 21, 20), enemy(BOSS, 19, 20), enemy(HALL, 20, 18), [FRIEND, 40, 40]]);
			cast(spell);
			run(world, 4);
			expect(all(world).map(one => one.kind.id)).toEqual([BOSS, HALL, FRIEND]);
		}
	});
	it("poison hurts for a while", () => {
		const { world, cast } = begin([enemy(FOE, 22, 20)]);
		cast(8);
		run(world, 5);
		expect(at(world, 0).ailments).toEqual(["poisoned"]);
		run(world, 15);
		expect(lost(at(world, 0))).toBeGreaterThan(50);
	});
	it("the shield takes a part of the damage", () => {
		const hurt = (shield: boolean) => {
			const { world, cast } = begin([[FRIEND, 20, 20], enemy(60, 21, 20)]);
			if (shield) cast(9);
			run(world, 8);
			return lost(at(world, 0));
		};
		kinds[60] = kind(true, 1, { fights: "seeker", attack: 100, life: 100000, velocity: 0 });
		kinds[FRIEND] = { ...kinds[FRIEND]!, attack: 0, life: 100000 };
		const part = hurt(true) / hurt(false);
		expect(part).toBeGreaterThan(0.6);
		expect(part).toBeLessThan(0.8);
	});
	it("makes own units large, fast or far reaching for a while", () => {
		const { world, cast } = begin([[FRIEND, 20, 20]]), unit = at(world, 0) as Unit;
		cast(11);
		run(world, 1);
		expect(unit.size).toBe(2);
		run(world, 31);
		expect(unit.size).toBe(1);
		for (const [spell, field] of [[14, "speed"], [15, "reach"]] as const) {
			const next = begin([[FRIEND, 20, 20]]), one = at(next.world, 0) as Unit;
			next.cast(spell);
			run(next.world, 1);
			expect(one[field]).toBe(2);
			run(next.world, 16);
			expect(one[field]).toBe(1);
		}
	});
});
