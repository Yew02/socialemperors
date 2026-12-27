// Units that become another kind, change sides, come back from an egg or fly over buildings.
import { describe, expect, it } from "vitest";
import type { VillageData } from "../../src/game/types.ts";
import type { Unit } from "../../src/game/units.ts";
import { all, at, connected, HOUSE, KINDS, kind, run, seeded } from "./helpers.ts";
import type { Item } from "./helpers.ts";

const FOE = 50, STRONG = 54;
const fighter = (attack: number, life: number, range = 1, more = {}) => kind(true, 1, { fights: "seeker", attack, life, range, interval: 1, velocity: 0, ...more });

function begin(id: number, { attack = 0, life = 1000, foe = {}, more = {}, others = [] as Item[], kinds: extra = {} as VillageData["kinds"] } = {}) {
	const kinds: VillageData["kinds"] = { ...KINDS, [FOE]: fighter(50, 1000, 1, foe), [id]: fighter(attack, life, 6, more), ...extra };
	const connection = connected([[id, 20, 20], [FOE, 21, 20, 0, null, false, null, true], ...others], { kinds }, { random: seeded(7) });
	const { world } = connection, [unit, enemy] = [at(world, 0) as Unit, at(world, 1) as Unit];
	const use = (skill: number, who: Unit = unit) => world.dispatch({ type: "skill", id: who.id, skill });
	return { ...connection, unit, enemy, use, find: (kind: number) => all(world).filter(one => one.kind.id === kind) as Unit[] };
}

describe("another kind", () => {
	const kinds = { 777: fighter(10, 5000, 6) };
	it("2037 is a crystal dragon for 20 s, stays selected and keeps its life and cooldown", () => {
		const { world, unit, use, find } = begin(2037, { foe: { attack: 0 }, kinds });
		world.dispatch({ type: "select", ids: [unit.id] });
		unit.life = 500;
		const { server } = unit;
		use(0);
		run(world, 2);
		const [dragon] = find(777);
		expect(dragon).toMatchObject({ own: true, server });
		expect(Math.abs(dragon!.life - 500)).toBeLessThan(30);
		expect(dragon!.kind.life).toBe(1000);
		expect([...world.selection]).toEqual([dragon!.id]);
		run(world, 20);
		const [again] = find(2037);
		expect(again).toMatchObject({ server });
		expect(again!.skills!.left).toBeGreaterThan(1);
		expect([...world.selection]).toEqual([again!.id]);
		expect(all(world)).toHaveLength(2);
		use(1, again);	// not ready
		expect(find(2037)).toHaveLength(1);
	});
	it("tells the server that the first one is dead if it dies meanwhile", () => {
		const { world, use, find, commands } = begin(2037, { kinds });
		use(0);
		run(world, 2);
		find(777)[0]!.life = 1;
		run(world, 5);
		expect(find(2037)).toHaveLength(0);
		expect(JSON.stringify(commands)).toContain('"kind":2037');
	});
	it("896 has the strength of its target", () => {
		const { world, unit, use, find } = begin(896, { attack: 1, foe: { attack: 0, life: 4000 } });
		run(world, 2);
		unit.life = 500;
		use(0);
		run(world, 0.5);
		const copy = find(FOE).find(({ own }) => own)!;
		expect(copy.life / copy.kind.life).toBeCloseTo(0.5, 1);
		run(world, 30);
		expect(find(896)).toHaveLength(1);
	});
});

describe("the other side", () => {
	it("569 converts four enemies", () => {
		const foes: Item[] = Array.from({ length: 5 }, (_, i) => [FOE, 20, 22 + i, 0, null, false, null, true]);
		const { world, find, commands } = begin(569, { attack: 10, life: 100000, foe: { attack: 0 }, others: foes });
		run(world, 12);
		expect(find(FOE).filter(({ own }) => own)).toHaveLength(4);
		expect(commands.some(command => JSON.stringify(command).includes(`"kind":${FOE}`))).toBe(true);
	});
	it("but no boss", () => {
		const { world, enemy } = begin(569, { attack: 10, foe: { attack: 0, boss: true } });
		run(world, 5);
		expect(enemy).toMatchObject({ enemy: true, removed: false });
	});
	it("2302 only for 10 s, and they attack the others", () => {
		const { world, enemy, use, commands } = begin(2302, { attack: 1, foe: { attack: 0 }, others: [[STRONG, 22, 20, 0, null, false, null, true]], kinds: { [STRONG]: fighter(0, 100000, 1, { boss: true }) } });
		run(world, 2);
		use(1);
		run(world, 4);
		expect(enemy).toMatchObject({ own: true, enemy: false });
		world.dispatch({ type: "select", ids: [enemy.id] });
		world.dispatch({ type: "walk", x: 40, y: 40 });
		run(world, 12);
		expect(enemy).toMatchObject({ own: false, enemy: true, removed: false });
		expect(world.selection.size).toBe(0);
		expect(commands.filter(command => JSON.stringify(command).includes("walk"))).toHaveLength(0);
	});
});

describe("eggs", () => {
	const kinds = { 1254: kind(true, 3, { life: 200, velocity: 0 }) };
	it("744 comes back once, with a quarter of its life", () => {
		const { world, unit, find, commands } = begin(744, { life: 400, foe: { attack: 60, range: 1 }, kinds });
		unit.life = 1;
		run(world, 2);
		expect(find(1254)).toHaveLength(1);
		find(1254)[0]!.life = 1e6;
		for (let i = 0; i < 60 && !find(744).length; i++) run(world, 0.1);
		const [phoenix] = find(744);
		expect(phoenix!.life).toBeLessThanOrEqual(100);
		expect(commands).toHaveLength(0);
		run(world, 10);
		expect(find(744)).toHaveLength(0);
		expect(find(1254)).toHaveLength(0);
		expect(JSON.stringify(commands)).toContain('"kind":744');
	});
});

it("2101 calls two copies of itself for 6 s", () => {
	const { world, use, find } = begin(2101, { foe: { attack: 0 } });
	use(3);
	run(world, 1);
	expect(find(2101).map(({ copy }) => copy)).toEqual([false, true, true]);
	run(world, 7);
	expect(find(2101)).toHaveLength(1);
});

it("2151 attacks everybody around it by itself", () => {
	const { world, enemy } = begin(2151, { attack: 10, foe: { attack: 0 } }), { x, y } = enemy;
	run(world, 8);
	expect([enemy.x, enemy.y]).not.toEqual([x, y]);
});

describe("LIMIT", () => {
	it("872 needs a dragon and 500 damage", () => {
		for (const dragon of [false, true]) {
			const { world, enemy, unit } = begin(872, { foe: { attack: 0, life: 5000, dragon } }), before = enemy.life;
			(unit.skills!.limit as { value: number }).value = 500;
			world.dispatch({ type: "skill", id: unit.id, skill: "limit" });
			run(world, 3);
			expect(before - enemy.life > 800).toBe(dragon);
			expect(unit.skills!.limit!.value < 500).toBe(dragon);
		}
	});
	it("2350 flies over buildings", () => {
		const walls: Item[] = Array.from({ length: 33 }, (_, i) => [HOUSE, 32, i * 3 + 2]);
		const { world, unit } = begin(2350, { foe: { attack: 0, life: 1e6 }, more: { velocity: 20 }, others: walls });
		(unit.skills!.limit as { value: number }).value = 2000;
		world.dispatch({ type: "skill", id: unit.id, skill: "limit" });
		world.dispatch({ type: "select", ids: [unit.id] });
		world.dispatch({ type: "walk", x: 40, y: 20 });
		run(world, 5);
		expect([unit.x, unit.y]).toEqual([40, 20]);
	});
});
