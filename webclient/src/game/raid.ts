// The attack on another village: how much time is left and what is stolen, PVPManager of the Flash client. The server decides at the end.
import type { Entity } from "./units.ts";
import type { Island, Loot, Raid as View, Thing } from "./types.ts";

type Rules = NonNullable<Island["raid"]>;

const RESOURCES = ["gold", "food", "wood", "stone"] as const;

export class Raid implements View {
	readonly #rules: Rules;
	readonly #changed: () => void;
	/** The buildings with something to steal */
	readonly #parts: { readonly building: Entity; readonly loot: Loot }[];
	#clock: number;

	constructor(rules: Rules, things: Iterable<Entity>, changed: () => void) {
		const loot = new Map(rules.loot.map(({ kind, x, y, resources }) => [`${kind} ${x} ${y}`, resources]));
		this.#rules = rules;
		this.#changed = changed;
		this.#clock = rules.seconds;
		this.#parts = [...things].flatMap(building => {
			const found = building.enemy && loot.get(`${building.kind.id} ${building.x} ${building.y}`);
			return found ? [{ building, loot: found }] : [];
		});
	}

	get level() { return this.#rules.level; }
	get seconds() { return Math.max(0, Math.ceil(this.#clock)); }
	get isOver() { return this.#clock <= 0; }

	get stolen(): Loot {
		const result = { gold: 0, food: 0, wood: 0, stone: 0 };
		for (const { building, loot } of this.#parts) for (const name of RESOURCES) result[name] += loot[name] * damageOf(building);
		for (const name of RESOURCES) result[name] = Math.min(Math.round(result[name]), this.#rules.total[name]);
		return result;
	}
	get left(): Loot {
		const { total } = this.#rules, { stolen } = this;
		return { gold: total.gold - stolen.gold, food: total.food - stolen.food, wood: total.wood - stolen.wood, stone: total.stone - stolen.stone };
	}
	/** Of the life of all these buildings */
	get percent() {
		const all = this.#parts.reduce((sum, { building }) => sum + building.kind.life, 0);
		return all ? Math.floor(100 * this.#parts.reduce((sum, { building }) => sum + building.kind.life * damageOf(building), 0) / all) : 0;
	}
	/** What is still standing, for the server */
	get hurt() {
		return this.#parts.filter(({ building }) => building.life > 0 && building.life < building.kind.life)
			.map(({ building: { kind, x, y, life } }) => ({ kind: kind.id, x, y, percent: Math.floor(100 * (1 - life / kind.life)) }));
	}

	has(thing: Thing) { return this.#parts.some(({ building }) => building === thing); }

	update(seconds: number) {
		const before = this.seconds;
		this.#clock -= seconds;
		if (this.seconds !== before) this.#changed();
	}
}

const damageOf = ({ life, kind }: Entity) => 1 - Math.max(0, life) / kind.life;
