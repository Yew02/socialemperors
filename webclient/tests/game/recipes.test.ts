// Every special attack that was read from the Flash client is used once.
import { describe, expect, it } from "vitest";
import { at, connected, KINDS, kind, run, seeded } from "./helpers.ts";
import type { VillageData } from "../../src/game/types.ts";
import original from "../../src/game/original/skills.json" with { type: "json" };

const FOE = 50, FRIEND = 53, SECONDS = 30;
const fighter = (attack: number, life: number, range = 1, more = {}) => kind(true, 1, { fights: "seeker", attack, life, range, ...more });
const { kinds: byKind, books } = original as unknown as { kinds: Record<string, number>; books: { skills: { name: string; does?: unknown }[]; limit?: unknown }[] };

function summons(value: unknown): number[] {
	if (typeof value !== "object" || value === null) return [];
	return Object.entries(value).flatMap(([name, one]) => (name === "call" || name === "egg") && typeof one === "number" ? [one] : summons(one));
}

/** What can be seen of a special attack: somebody loses life, flies, is ill, is healed or is called. */
function use(id: number, skill: number, called: readonly number[]) {
	const kinds: VillageData["kinds"] = { ...KINDS, [FOE]: fighter(0, 300, 1, { fights: null, velocity: 0 }), [FRIEND]: fighter(0, 5000, 1, { fights: null, velocity: 0 }),
		...Object.fromEntries(called.map(one => [one, fighter(0, 100, 1, { fights: null })])), [id]: fighter(100, 9000, 6, { interval: 1000, summons: called }) };
	const { world, events } = connected([[id, 20, 20], [FOE, 22, 21, 0, null, false, null, true], [FOE, 21, 20, 0, null, false, null, true], [FRIEND, 19, 20], ...called.map((one): [number, number, number, number, null, boolean, null, boolean] => [one, 80, 80, 0, null, false, null, true])], { kinds }, { random: seeded(7) });
	const unit = at(world, 0);
	run(world, 3);
	const before = world.things.size, begun = events.length;
	world.dispatch({ type: "skill", id: unit.id, skill });
	let seen = false;
	run(world, SECONDS, () => { seen ||= world.things.size > before || [...world.things.values()].some(({ ailments, lift }) => ailments.length > 0 || lift > 0); });
	const said = events.slice(begun).flatMap(event => event.type === "says" ? [event] : []);
	return { refused: said.some(({ refused }) => refused), seen: seen || events.slice(begun).some(({ type }) => type === "life") };
}

describe("special attacks from the Flash client", () => {
	const kinds = new Map(Object.entries(byKind).map(([kind, book]) => [book, Number(kind)]));
	const nothing: string[] = [], refused: string[] = [];
	it.each(books.map((book, i) => [kinds.get(i)!, book] as const))("%i", (id, { skills }) => {
		skills.forEach(({ name, does }, i) => {
			if (!does) return;
			const result = use(id, i, [...new Set(summons(does))]);
			if (result.refused) refused.push(`${id} ${name}`);
			else if (!result.seen) nothing.push(`${id} ${name}`);
		});
	});
	it("do something", () => {
		// seen only in fights: tests/game/powers.test.ts and changes.test.ts, or only a picture (2101)
		const quiet = /"power"|"lure"|"become"|"turn"/;
		expect([refused, nothing.filter(name => !quiet.test(JSON.stringify(books[byKind[name.split(" ")[0]!]!])))]).toEqual([[], ["2101 Ultra Fireball"]]);
	});
});
