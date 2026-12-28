// The enemies of a survival arena, QuestSurvival of the Flash client: four waves and a boss, again and again, at the end kamikazes for ever.
import type { Random } from "./units.ts";
import type { Entity, Unit } from "./units.ts";
import type { Island, Survival as View } from "./types.ts";

const BOSS_WAVES = 2, BOSS_COUNT = 5, BOSS_PAUSE = 20;	// from everywhere while the boss lives
const AFTER_BOSS = 5;	// seconds
const MOST_AT_END = 80, FEW_AT_END = 30;
const ANNOUNCED = 4.8, ATTACKED = 5;	// seconds that the words are seen

type Rules = NonNullable<Island["survival"]>;

interface Surroundings {
	readonly random: Random;
	/** Next to this tile. null: there is no room */
	readonly spawn: (kind: number, x: number, y: number, boss: boolean) => Unit | null;
	readonly changed: () => void;
}

export class Survival implements View {
	readonly relic: Entity;
	readonly #rules: Rules;
	readonly #world: Surroundings;
	readonly #alive = new Set<Unit>();
	#clock = 0;
	#dead = 0;
	/** Seconds until the next wave, null: something has to die first. */
	#next: number | null = 0;
	#wave = 0;	// index in the rules
	#times = 0;	// how often this one came
	#spawned = 0;	// waves of all, with the bosses
	#door = -1;
	#boss: Unit | null = null;
	#bossWaves = 0;
	#note: { readonly boss: boolean; readonly number: number; readonly until: number } | null = null;
	#hurtUntil = 0;

	constructor(rules: Rules, relic: Entity, world: Surroundings) {
		this.#rules = rules;
		this.relic = relic;
		this.#world = world;
	}

	get seconds() { return Math.floor(this.#clock); }
	get killed() { return this.#dead; }
	get attacked() { return this.#clock < this.#hurtUntil; }
	get coming() { return this.#note && this.#clock < this.#note.until ? this.#note : null; }

	/** The relic lost life. */
	hurt() {
		this.#hurtUntil = this.#clock + ATTACKED;
		this.#world.changed();
	}

	died(thing: Entity) {
		if (!thing.enemy || !thing.kind.unit) return;
		this.#dead++;
		this.#alive.delete(thing as Unit);
		if (thing === this.#boss) {
			this.#boss = null;
			this.#next = AFTER_BOSS;
		} else if (!this.#boss && (!this.#alive.size || this.#isEnd && this.#alive.size < FEW_AT_END)) this.#next = 0;
		this.#world.changed();
	}

	/** The same unit is another one now. */
	replaced(old: Unit, next: Unit) {
		if (this.#alive.delete(old)) this.#alive.add(next);
		if (old === this.#boss) this.#boss = next;
	}

	update(seconds: number) {
		const before = this.seconds;
		this.#clock += seconds;
		if (this.#next !== null && (this.#next -= seconds) <= 0) {
			this.#next = null;
			this.#spawn();
		}
		if (this.seconds !== before) this.#world.changed();
	}

	get #isEnd() { return this.#rules.waves[this.#wave]?.times === null; }

	#spawn() {
		const { waves, doors } = this.#rules;
		if (this.#boss) {
			if (this.#bossWaves === BOSS_WAVES) return;
			this.#bossWaves++;
			this.#everywhere(this.#choose(waves[this.#wave - 1]!.kinds, BOSS_COUNT));
			this.#next = BOSS_PAUSE;
			return;
		}
		if (this.#isEnd && this.#alive.size >= MOST_AT_END) return;
		const last = waves[this.#wave]!;
		if (last.times !== null && this.#times >= last.times) {
			this.#wave++;
			this.#times = 0;
		}
		const wave = waves[this.#wave]!, bosses = Math.floor((this.#wave + 1) / 2);
		this.#times++;
		this.#spawned++;
		this.#next = wave.seconds;
		this.#note = { boss: wave.boss, number: wave.boss ? bosses : this.#spawned - bosses, until: this.#clock + ANNOUNCED };
		if (this.#isEnd) return this.#everywhere(this.#choose(wave.kinds, wave.count));
		const door = this.#chooseDoor(), units = this.#choose(wave.kinds, wave.count).map(kind => this.#add(kind, doors[door]!, wave.boss));
		if (!wave.boss) return;
		this.#boss = units[0] ?? null;
		this.#bossWaves = 0;
	}

	#choose(kinds: readonly number[], count: number) { return Array.from({ length: count }, () => kinds[Math.floor(this.#world.random() * kinds.length)]!); }

	/** Never the same one twice */
	#chooseDoor() {
		const count = this.#rules.doors.length;
		this.#door = this.#door < 0 ? Math.floor(this.#world.random() * count) : (this.#door + 1 + Math.floor(this.#world.random() * (count - 1))) % count;
		return this.#door;
	}

	#everywhere(kinds: readonly number[]) { for (const door of this.#rules.doors) for (const kind of kinds) this.#add(kind, door, false); }

	#add(kind: number, { x, y }: Rules["doors"][number], boss: boolean) {
		const unit = this.#world.spawn(kind, x, y, boss);
		if (unit) this.#alive.add(unit);
		return unit;
	}
}
