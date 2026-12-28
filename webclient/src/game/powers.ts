// What makes a unit stronger, larger or invisible for a while: StatsModifier, buff, giantMummy and so on of the Flash client.
import type { Entity, Unit } from "./units.ts";

export interface Power {
	/** Times its attack */
	readonly attack?: number;
	/** Added to its attack */
	readonly plus?: number;
	/** Its attack, whatever it was */
	readonly sets?: number;
	/** Times the damage that it takes, 0: none */
	readonly takes?: number;
	/** Seconds less between its attacks */
	readonly faster?: number;
	/** Seconds between its attacks, whatever they were */
	readonly every?: number;
	/** Times its size */
	readonly size?: number;
	/** Times its speed and its range */
	readonly speed?: number;
	readonly range?: number;
	/** Nobody attacks it, and the player sees that it is hard to see. */
	readonly hidden?: boolean;
	/** Buildings are not in its way. */
	readonly flies?: boolean;
}
const FASTEST = 1 / 3;	// seconds between attacks

export class Powers {
	readonly #all = new Map<Unit, { readonly power: Power; readonly until: number }[]>();
	#clock = 0;

	/** The same one again only lasts longer. */
	give(unit: Unit, power: Power, seconds: number) {
		const others = (this.#all.get(unit) ?? []).filter(one => one.power !== power);
		this.#all.set(unit, [...others, { power, until: this.#clock + seconds }]);
		this.#show(unit);
	}

	forget(unit: Unit) { this.#all.delete(unit); }

	attack(by: Entity, attack: number) { return this.#of(by).reduce((sum, { attack: times = 1, plus = 0, sets }) => sets ?? sum * times + plus, attack); }
	takes(unit: Entity) { return this.#of(unit).reduce((times, { takes = 1 }) => times * takes, 1); }
	interval(unit: Entity) {
		const every = this.#of(unit).find(power => power.every)?.every;
		if (every) return every;
		const { interval } = unit.kind, less = this.#of(unit).reduce((most, { faster = 0 }) => Math.max(most, faster), 0);
		return less ? Math.max(Math.min(FASTEST, interval), interval - less) : interval;
	}
	flies(unit: Entity) { return this.#of(unit).some(({ flies }) => flies); }
	hides(unit: Entity) { return this.#of(unit).some(({ hidden }) => hidden); }

	update(clock: number) {
		this.#clock = clock;
		for (const [unit, list] of this.#all) {
			const left = list.filter(({ until }) => until > clock);
			if (left.length === list.length) continue;
			if (left.length) this.#all.set(unit, left);
			else this.#all.delete(unit);
			this.#show(unit);
		}
	}

	#of(unit: Entity): readonly Power[] { return this.#all.size ? this.#all.get(unit as Unit)?.map(({ power }) => power) ?? [] : []; }

	#show(unit: Unit) {
		const powers = this.#of(unit);
		unit.size = Math.max(unit.kind.size ?? 1, ...powers.map(({ size = 1 }) => size));
		unit.speed = powers.reduce((times, { speed = 1 }) => times * speed, 1);
		unit.reach = powers.reduce((times, { range = 1 }) => times * range, 1);
		unit.hidden = powers.some(({ hidden }) => hidden);
	}
}
