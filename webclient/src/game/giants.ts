// The bosses of the islands that decide themselves whom they attack and when: IAWithAgro, IARockdriller, IASandDriller and IADragon of the
// Flash client, and the eggs of the deadly dragon (EggDelegate). The islands are in api/bosses.py.
import { gap, SIZE, tileAt } from "./grid.ts";
import { throwEgg } from "./skills.ts";
import type { Battle } from "./battle.ts";
import type { Power } from "./powers.ts";
import type { Entity, Unit } from "./units.ts";
import type { AnimationId, Direction } from "./types.ts";

const ROCKDRILLER = 566, SANDDRILLER = 567, DRAGON = 657, EGG = 434, DEADLY_DRAGON = 1532, DRAGGY = 638;
const TICKS = 30;

export interface Arena extends Battle {
	/** How difficult the island is */
	readonly stars: number;
	/** Walks there, or next to it. */
	send(unit: Unit, x: number, y: number): void;
	/** Nobody attacks it now, they have to find it again. */
	hide(unit: Unit): void;
	/** Loses life, also if nothing can hurt it. It does not die of it. */
	wound(unit: Entity, amount: number): void;
	/** Shown instead of its own animation, null: no more */
	strikePose(unit: Unit, animation: AnimationId | null): void;
}

/** Something that has its own mind. */
export interface Giant {
	/** Whom it attacks. null: nobody, it does not look for somebody either. undefined: it is like all others */
	readonly target: Entity | null | undefined;
	update?(seconds: number): void;
	hurt?(by: Entity, amount: number): void;
	/** Its projectile has arrived. */
	landed?(at: Entity): void;
	/** It is dead, or not there any more. */
	gone?(): void;
}

const FOCUS = 1.5;	// AGGRO_FOCUS_MULTIPLIER
const WAKES = 3;	// tiles

/** IAWithAgro: attacks the one who has hurt it most. It does nothing before somebody comes near or attacks it. */
class Angry implements Giant {
	target: Entity | null = null;
	protected started = false;
	#threats: { readonly who: Entity; amount: number }[] = [];

	constructor(protected readonly unit: Unit, protected readonly arena: Arena) {}

	hurt(by: Entity, amount: number) {
		const known = this.#threats.find(({ who }) => who === by);
		if (!known) this.#threats.push({ who: by, amount });
		else known.amount += this.#threats[0] === known ? amount * FOCUS : amount;
		this.#threats.sort((a, b) => b.amount - a.amount);
	}

	update(_seconds: number) { this.choose(); }

	protected choose() {
		const { unit, arena } = this;
		this.#threats = this.#threats.filter(({ who }) => !who.removed && who.life > 0 && who.enemy !== unit.enemy);
		if (!this.#threats.length) {
			const [found] = arena.enemies(unit, unit.x, unit.y, this.started ? SIZE * 2 : WAKES, 1);
			if (found) this.#threats.push({ who: found, amount: 0 });
		}
		this.target = this.#threats[0]?.who ?? null;
		if (this.target && !this.started) {
			this.started = true;
			this.begins();
		}
	}

	protected begins() {}
	protected calm() {
		this.#threats = [];
		this.target = null;
	}
}

const PHASE = 15, RAGE = 300, SLIME = 40;	// seconds
const HOME = 49;	// both x and y
const BURROW = { from: 40, tiles: 20 };
const RAGING: Power = { sets: 100, every: 5 / TICKS };

/** Where it has spat: tile -> until when. The small worms die there. */
class Slimes {
	readonly #until = new Map<number, number>();
	#clock = 0;
	pass(seconds: number) { this.#clock += seconds; }
	has(x: number, y: number) { return (this.#until.get(tileAt(Math.round(x), Math.round(y))) ?? 0) > this.#clock; }
	add(x: number, y: number) { this.#until.set(tileAt(Math.round(x), Math.round(y)), this.#clock + SLIME); }
}

class Rockdriller extends Angry {
	readonly #worms: Unit[] = [];
	#isUnderground = false;
	#goesHome = false;
	#nextPhase = 0;
	#rage = 0;	// seconds until then

	constructor(unit: Unit, arena: Arena, readonly slimes: Slimes) { super(unit, arena); }

	protected override begins() {
		this.#nextPhase = PHASE;
		this.#rage = RAGE;
	}

	override update(seconds: number) {
		const { unit, arena } = this;
		this.slimes.pass(seconds);
		if (this.#goesHome) {
			if (unit.walking) return;
			this.#goesHome = false;
		}
		if (this.started) this.#count(seconds);
		if (!this.#isUnderground) {
			this.choose();
			if (this.target && gap(unit, this.target) > unit.kind.range) this.#reset();
		} else if (!unit.walking) {
			const place = () => BURROW.from + Math.floor(arena.random() * BURROW.tiles);
			arena.send(unit, place(), place());
		}
	}

	#count(seconds: number) {
		const { unit, arena } = this;
		if (this.#rage <= 0) return;
		this.#rage -= seconds;
		this.#nextPhase -= seconds;
		if (this.#rage <= 0) {
			this.#surface();
			arena.empower(unit, RAGING, Infinity);
		} else if (this.#nextPhase <= 0) {
			this.#nextPhase += PHASE;
			if (this.#isUnderground) this.#surface();
			else this.#dive();
		}
	}

	#surface() {
		this.#isUnderground = false;
		this.unit.halt();
	}

	#dive() {
		const { unit, arena } = this, worm = arena.summon(unit, SANDDRILLER, unit.x, unit.y);
		this.#isUnderground = true;
		this.calm();
		arena.hide(unit);
		if (worm) this.#worms.push(worm);
	}

	/** Everybody is too far away: it goes back and is as healthy as before. */
	#reset() {
		const { unit, arena } = this;
		this.calm();
		this.started = false;
		arena.heal(unit, unit.kind.life);
		arena.empower(unit, RAGING, 0);
		this.gone();
		this.#goesHome = true;
		arena.send(unit, HOME, HOME);
	}

	landed(at: Entity) {
		if (this.slimes.has(at.x, at.y)) return;
		this.slimes.add(at.x, at.y);
		this.arena.show("slime", Math.round(at.x), Math.round(at.y), 1, SLIME);
	}

	gone() { for (const worm of this.#worms.splice(0)) if (worm.life > 0) this.arena.dismiss(worm); }
}

class Sanddriller extends Angry {
	constructor(unit: Unit, arena: Arena, readonly slimes: Slimes) { super(unit, arena); }

	override update() {
		this.choose();
		const { unit } = this;
		if (this.slimes.has(unit.x, unit.y)) this.arena.kill(unit, unit);
	}
}

const FIGHTS = 20, EGG_TIME = 0.5, FIRE_TIME = 15 / TICKS;	// seconds
const NORTH = 20, SOUTH = 59, LANES = [42, 47, 52, 57], WIDE = 2;	// tiles
const FLYING: AnimationId = 8;	// ANIMATION_ATTACKING_SPECIAL3
const EGGS_PER_STAR = 2;
/** The corners it throws its eggs to, one after the other: direction and whether it is mirrored */
const AROUND: readonly (readonly [Direction, boolean])[] = [[2, false], [4, false], [2, true], [0, false]];

/** IADragon: it fights, then burns lanes of the island, then throws eggs around itself. */
class Dragon extends Angry {
	#phase: "fights" | "flies to a lane" | "burns" | "leaves" | "throws" = "fights";
	#timer = 0;
	#left = 0;	// lanes or eggs
	#tile = "";
	readonly #stars: number;

	constructor(unit: Unit, arena: Arena) {
		super(unit, arena);
		this.#stars = arena.stars;
	}

	protected override begins() { this.#timer = FIGHTS; }

	override update(seconds: number) {
		const { unit, arena } = this;
		switch (this.#phase) {
			case "fights":
				this.choose();
				if (!this.started || (this.#timer -= seconds) > 0) return;
				this.calm();
				this.#left = this.#stars;
				return this.#findLane();
			case "flies to a lane":
				if (unit.walking) return;
				this.#phase = "burns";
				arena.strikePose(unit, FLYING);
				arena.send(unit, Math.round(unit.x), unit.y < SIZE / 2 ? SOUTH : NORTH);
				return this.#burn();
			case "burns":
				this.#burn();
				if (unit.walking) return;
				arena.strikePose(unit, null);
				if (--this.#left > 0) return this.#findLane();
				this.#phase = "leaves";
				return arena.send(unit, 40 + Math.floor(arena.random() * 19), 20 + Math.floor(arena.random() * 39));
			case "leaves":
				if (unit.walking) return;
				this.#phase = "throws";
				this.#timer = EGG_TIME;
				this.#left = this.#stars * EGGS_PER_STAR;
				return this.#turn();
			case "throws":
				if ((this.#timer -= seconds) > 0) return;
				this.#timer += EGG_TIME;
				throwEgg(arena, unit, DRAGGY, 2);
				if (--this.#left > 0) return this.#turn();
				this.#phase = "fights";
				this.#timer = FIGHTS;
		}
	}

	#findLane() {
		const { unit, arena } = this, isAt = (x: number, y: number) => Math.round(unit.x) === x && Math.round(unit.y) === y;
		const places = LANES.flatMap(x => [[x, NORTH], [x, SOUTH]] as const).filter(([x, y]) => !isAt(x, y));
		const [x, y] = places[Math.floor(arena.random() * places.length)]!;
		this.#phase = "flies to a lane";
		arena.send(unit, x, y);
	}

	/** Who is there half a second later dies. */
	#burn() {
		const { unit, arena } = this, x = Math.round(unit.x), y = Math.round(unit.y), tile = `${x} ${y}`;
		if (tile === this.#tile) return;
		this.#tile = tile;
		for (let column = x - WIDE; column <= x + WIDE; column++) arena.show("fire", column, y, 0.5);
		arena.later(FIRE_TIME, () => {
			for (const one of arena.enemies(unit, x, y, WIDE + 1, SIZE)) {
				if (Math.abs(one.x - x) <= WIDE + 0.5 && Math.abs(one.y - y) <= 0.5) arena.kill(unit, one);
			}
		});
	}

	#turn() {
		const { unit } = this;
		[unit.direction, unit.mirrored] = AROUND[(this.#stars * EGGS_PER_STAR - this.#left) % AROUND.length]!;
	}
}

const DEFENDS = 20;	// seconds before it comes for somebody else
const LOSES = 30000 / 8 - 100;	// life with every egg

/** The deadly dragon comes when an egg is attacked, and is hurt when it breaks. It dies with the last one, see Bosses. */
class Egg implements Giant {
	readonly target = undefined;
	static readonly #busy = new WeakMap<Entity, { until: number }>();
	#clock = 0;

	constructor(readonly egg: Entity, readonly arena: Arena) {}

	#dragon() { return this.arena.friends(this.egg, this.egg.x, this.egg.y, SIZE * 2, SIZE).find(({ kind }) => kind.id === DEADLY_DRAGON); }

	update(seconds: number) { this.#clock += seconds; }

	hurt(by: Entity) {
		const dragon = this.#dragon();
		if (!dragon || (Egg.#busy.get(dragon)?.until ?? 0) > this.#clock || !(by.kind.unit)) return;
		Egg.#busy.set(dragon, { until: this.#clock + DEFENDS });
		this.arena.lure(dragon, by as Unit);
	}

	gone() {
		const dragon = this.#dragon();
		if (dragon && this.egg.life <= 0) this.arena.wound(dragon, LOSES);
	}
}

/** All of a battle, because they know each other. */
export class Giants {
	readonly #slimes = new Slimes();
	of(thing: Entity, arena: Arena): Giant | null {
		if (!thing.enemy) return null;
		if (!thing.kind.unit) return thing.kind.id === EGG ? new Egg(thing, arena) : null;
		switch (thing.kind.id) {
			case ROCKDRILLER: return new Rockdriller(thing as Unit, arena, this.#slimes);
			case SANDDRILLER: return new Sanddriller(thing as Unit, arena, this.#slimes);
			case DRAGON: return new Dragon(thing as Unit, arena);
			default: return null;
		}
	}
}
