// Who attacks whom, and what comes out of it. The rules are in webclient/FIGHTS.md, they are those of the Flash client.
import { LOW_LIFE } from "./bosses.ts";
import { Conditions } from "./conditions.ts";
import { SIZE, tileAt } from "./grid.ts";
import { COMBOS, UnitSkills } from "./skills.ts";
import { passTime, specialOf, SpecialState } from "./specials.ts";
import { ATTACK, Building, Unit } from "./units.ts";
import type { Act } from "./battle.ts";
import type { Bosses } from "./bosses.ts";
import { gap } from "./grid.ts";
import { Giants } from "./giants.ts";
import type { Arena, Giant } from "./giants.ts";
import { Powers } from "./powers.ts";
import type { Power } from "./powers.ts";
import type { Path, Pathfinder, Point } from "./path.ts";
import type { Entity, Random } from "./units.ts";
import type { Special } from "./specials.ts";
import type { AnimationId, GameEvent, Kind, Sight, Watch } from "./types.ts";

const TICK = 1 / 30;	// seconds
const SIGHT = 10;	// tiles
const LOOK = 61 * TICK, FIRST_DELAY = 5 * TICK;
const HELP = 4;	// tiles
const FLEE = 5;	// tiles
const FOLLOW = 1;	// seconds between two ways to a target that moves
const GIVE_UP = 5;	// seconds before a target that nobody can get to is tried again
const REPAIR = 25;	// life for every LOOK
const MOST_SEARCHES = 6;	// targets per update that ways are searched to, the others come next
const ESCAPE = 1.5;	// tiles that a target can get away from a projectile
const ANGRY = 1.5;	// times the damage
const SPECIAL = 6;	// animation of the first special attack
const FAR = 12;	// tiles, for a free place
const ALARM = 30, ALARM_DAMAGE = 50;
const GUARD_ARROW = "arrow", GUARD_ATTACK = 1;	// FortressDelegate.DMG_ARROW, whoever it is
const TOO_MANY = 2;	// attackers for every soldier
const HATCHED = 1 / 4;	// PhoenixEggDelegate: of its life

export const VARIANCE = 8, CRITICAL_CHANCE = 0.1, CRITICAL = 1.5;

type Side = Pick<Entity["kind"], "attack" | "defense" | "siege" | "unit">;

/** IsoFightingElement.recibirAtaque and calculateDamage */
export function damage(from: Side, to: Side, random: Random): { readonly amount: number; readonly critical: boolean } {
	let { attack } = from;
	if (from.unit && to.unit) {
		if (from.siege) attack = Math.ceil(attack / 2);
		if (to.siege) attack = Math.ceil(attack * 1.25);
	}
	const critical = random() < CRITICAL_CHANCE, variance = random() * VARIANCE - VARIANCE / 2;
	const hit = critical ? (attack + Math.abs(variance) + 1) * CRITICAL : attack + variance;
	return { amount: Math.max(1, Math.round(hit - to.defense)), critical };
}

interface Fighter {
	target: Entity | null;
	/** The player chose the target, so it is not changed for another one. */
	ordered: boolean;
	/** Walks because of the player or runs away: does not look for enemies until it is there. */
	busy: boolean;
	/** On the way to the target. */
	chasing: boolean;
	repairing: boolean;
	nextLook: number;
	nextAttack: number;
	nextWay: number;
	readonly special: Special | null;
	readonly state: SpecialState;
	readonly giant: Giant | null;
	/** Nobody can get there, until then. */
	/** An enemy in a survival arena goes there, except when somebody attacks it. A boss never does anything else. */
	siege: { readonly target: Entity; readonly always: boolean } | null;
	avoided: Entity | null;
	avoidedUntil: number;
	/** Of a fortress: whom those inside shoot at, by their place */
	readonly guards: (Entity | null)[];
	readonly homeX: number;
	readonly homeY: number;
}

/** IsoSpecialUnit.enableTeleport: frames per second of the two animations, by kind. Dragons, with and without a rider */
const TELEPORTS: Readonly<Record<number, number>> = { 2013: 24, 2015: 24, 2016: 24, 2018: 24, 2037: 24, 2038: 24, 2069: 30, 2071: 30 };
const VANISH: AnimationId = 6, APPEAR: AnimationId = 7, TELEPORT_LENGTH = 8;
const TELEPORT_DELAY = 0.25, RECHARGE = 3;	// seconds
interface Teleport {
	/** While it has not vanished yet */
	to: Point | null;
	/** When the next one is possible */
	ready: number;
	/** The player was told that it is too early. */
	told: boolean;
}

interface Shot { readonly from: Entity; readonly to: Entity; readonly x: number; readonly y: number; readonly at: number; readonly attack: number }

/** A special attack that a unit is doing. */
interface Acting { readonly act: Act; readonly begun: number; loop: number; next: number }

export interface FightWorld {
	readonly things: ReadonlyMap<number, Entity>;
	readonly kind: (id: number) => Kind | null;
	readonly finder: Pathfinder;
	readonly random: Random;
	readonly emit: (event: GameEvent) => void;
	/** Belongs to the player, also if it is busy. */
	readonly isOurs: (thing: Entity) => boolean;
	/** Somebody has something else to do, like working. */
	readonly hasWork: (unit: Unit) => boolean;
	/** It has no life left. Not for buildings of the player: they stay. */
	readonly died: (thing: Entity) => void;
	/** A building of the player has lost all of its life. */
	readonly ruined: (building: Building) => void;
	/** An own unit stands still after a fight, perhaps not where the server has it. */
	readonly settled: (unit: Unit) => void;
	readonly bosses: Pick<Bosses, "behavior" | "isSafe" | "leave">;
	/** A new unit of the same side, that the server does not know. */
	readonly summon: (by: Unit, kind: number, x: number, y: number, life?: number) => Unit | null;
	/** The same unit as another kind */
	readonly exchange: (unit: Unit, kind: Kind | number) => Unit | null;
	/** It belongs to the side of the other one from now on. */
	readonly convert: (unit: Unit, by: Unit) => void;
	readonly changed: (unit: Unit) => void;
	/** Away without dying. */
	readonly dismiss: (unit: Unit) => void;
	readonly did: (watch: Watch) => void;
	/** Of the island */
	readonly stars: () => number;
}

export class Fights implements Arena {
	readonly random: Random;
	readonly conditions: Conditions;
	readonly #powers = new Powers();
	readonly #giants = new Giants();
	readonly #world: FightWorld;
	readonly #skills = new Map<Unit, UnitSkills>();
	readonly #acting = new Map<Unit, Acting>();
	readonly #teleports = new Map<Unit, Teleport>();
	readonly #summoned = new Map<Unit, Unit[]>();	// by whom
	readonly #hatched = new WeakSet<Unit>();
	/** Its skills are the same ones when it comes back. */
	readonly #formerSkills = new WeakMap<Unit, { readonly kind: Kind; readonly skills: UnitSkills }>();
	#later: { readonly at: number; readonly happens: () => void }[] = [];
	readonly #fighters = new Map<Entity, Fighter>();
	#shots: Shot[] = [];
	#shields: { readonly x: number; readonly y: number; readonly half: number; readonly takes: number; readonly until: number }[] = [];
	#clock = 0;
	#nextCount = LOOK;
	#hurt = 0;	// damage since the last alarm
	#nextAlarm = 0;

	constructor(world: FightWorld) {
		this.#world = world;
		this.random = world.random;
		this.conditions = new Conditions({
			random: world.random, emit: world.emit,
			hit: (by, to, attack) => this.hit(by, to, attack),
			friends: (unit, radius, most) => this.friends(unit, unit.x, unit.y, radius, most),
			freePlace: (kind, x, y) => this.#freePlace(kind, x, y),
			isActing: unit => this.#acting.has(unit) && !this.#acting.get(unit)!.act.moves,
			stop: unit => {
				const fighter = this.#fighters.get(unit);
				unit.halt();
				if (fighter) fighter.chasing = fighter.busy = false;
				this.#calm(unit);
			},
			landed: unit => {
				const fighter = this.#fighters.get(unit);
				if (fighter) fighter.nextWay = 0;
				if (unit.own) world.settled(unit);
			},
		});
	}

	add(thing: Entity) {
		const { fights } = thing.kind;
		if (fights === null && !thing.kind.unit && !thing.enemy) return;
		const chance = (most: number) => fights === null ? 0 : this.#world.random() * most;	// so that a group does not act at the same moment
		if (thing instanceof Unit && thing.own && !thing.skills) {
			const skills = UnitSkills.of(thing);
			if (skills) this.#skills.set(thing, skills);
			thing.skills = skills;
		}
		this.#fighters.set(thing, {
			target: null, ordered: false, busy: false, chasing: false, repairing: false,
			nextLook: this.#clock + chance(LOOK), nextAttack: this.#clock + chance(FIRST_DELAY),
			nextWay: 0, special: thing.kind.unit ? specialOf(thing.kind.id) : null, state: new SpecialState(), giant: this.#giants.of(thing, this), siege: null, avoided: null, avoidedUntil: 0, guards: [], homeX: thing.x, homeY: thing.y,
		});
		if (thing instanceof Unit) this.#fighters.get(thing)!.special?.begins?.(thing, this);
	}

	remove(thing: Entity) {
		const giant = this.#fighters.get(thing)?.giant;
		this.#fighters.delete(thing);
		giant?.gone?.();
		this.conditions.forget(thing);
		if (!(thing instanceof Unit)) return;
		this.#powers.forget(thing);
		this.#skills.delete(thing);
		this.#acting.delete(thing);
		this.#teleports.delete(thing);
	}

	/** It can not walk: something is done to it, or it is busy with a special attack. */
	isStuck(unit: Unit) { return this.conditions.isHelpless(unit) || this.#acting.has(unit) && !this.#acting.get(unit)!.act.moves; }

	/** The player clicked a skill. */
	use(unit: Unit, number: number | "limit") {
		const says = this.#skills.get(unit)?.use(number, this, this.#acting.has(unit) || this.conditions.isHelpless(unit));
		if (says) this.#world.emit({ type: "says", thing: unit, ...says });
	}

	canTeleport({ kind, own }: Unit) { return own && kind.id in TELEPORTS; }

	/**
	 * IsoSpecialUnit.setMove: some dragons do not walk when the player sends them somewhere. Returns those who have to walk,
	 * because they can not teleport, or not yet.
	 */
	teleport(units: readonly Unit[], target: Point): readonly Unit[] {
		const taken = new Set<number>();
		return units.filter(unit => {
			const place = this.canTeleport(unit) ? this.#freePlace(unit.kind, target.x, target.y, taken) : null;
			if (!place || !this.#teleportTo(unit, place)) return true;
			taken.add(tileAt(place.x, place.y));
			return false;
		});
	}

	#teleportTo(unit: Unit, place: Point): boolean {
		let state = this.#teleports.get(unit);
		if (!state) this.#teleports.set(unit, state = { to: null, ready: 0, told: false });
		if (state.to) {	// it was sent somewhere else at the last moment
			state.to = place;
			return true;
		}
		if (this.#clock < state.ready) {
			if (!state.told) this.#world.emit({ type: "says", thing: unit, text: "Teleport not ready yet", refused: true });
			state.told = true;
			return false;
		}
		if (this.#acting.has(unit) || this.conditions.isHelpless(unit)) return false;
		const now = state, fps = TELEPORTS[unit.kind.id]!, vanished = TELEPORT_LENGTH + TELEPORT_DELAY * fps;
		now.to = place;
		now.ready = Infinity;
		now.told = false;
		this.perform(unit, { animation: VANISH, length: vanished, fps, at: [vanished], happens: () => {
			unit.place(now.to!.x, now.to!.y);
			now.to = null;
			if (!this.isFighting(unit)) this.#world.settled(unit);
			this.perform(unit, { animation: APPEAR, length: TELEPORT_LENGTH, fps, at: [], happens() {}, end: () => {
				now.ready = this.#clock + RECHARGE;
				unit.recharging = true;
				const fighter = this.#fighters.get(unit);
				if (fighter) fighter.nextLook = this.#clock;
			} });
		} });
		return true;
	}

	#recharge() {
		for (const [unit, { ready }] of this.#teleports) if (unit.recharging && this.#clock >= ready) unit.recharging = false;
	}

	/** Whether it attacks, repairs or is on the way to do that. */
	isFighting(thing: Entity) { return !!this.#fighters.get(thing)?.target; }

	/** The unit has something else to do. `walking`: it goes somewhere for the player */
	release(unit: Unit, walking: boolean) {
		const fighter = this.#fighters.get(unit);
		if (!fighter) return;
		this.#forget(unit, fighter);
		fighter.busy = walking;
	}

	attack(units: Iterable<Unit>, target: Entity) { this.#order(units, target, false); }
	besiege(unit: Unit, target: Entity, always: boolean) { this.#fighters.get(unit)!.siege = { target, always }; }
	repair(units: Iterable<Unit>, target: Entity) { this.#order(units, target, true); }

	#order(units: Iterable<Unit>, target: Entity, repairing: boolean) {
		for (const unit of units) {
			const fighter = this.#fighters.get(unit);
			if (!fighter) continue;
			Object.assign(fighter, { target, ordered: true, busy: false, chasing: false, repairing, nextWay: 0, avoided: null });
			if (repairing) fighter.nextLook = this.#clock + LOOK;
			else if (this.canTeleport(unit) && gap(unit, target) > rangeOf(unit)) this.#teleportTo(unit, this.#beside(unit, target));
		}
	}

	/** The nearest free tile next to it */
	#beside({ x, y, kind }: Unit, target: Entity): Point {
		const { grid } = this.#world.finder, { width, height } = target.kind, right = Math.round(target.x), bottom = Math.round(target.y);
		let best: Point | null = null, nearest = Infinity;
		for (let atY = bottom - height; atY <= bottom + kind.height; atY++) for (let atX = right - width; atX <= right + kind.width; atX++) {
			const place = { x: atX, y: atY }, distance = (atX - x) ** 2 + (atY - y) ** 2;
			if (distance >= nearest || atX < 0 || atY < 0 || atX >= SIZE || atY >= SIZE || gap({ kind, ...place }, target) !== 1 || !grid.hasRoom(kind, atX, atY)) continue;
			best = place;
			nearest = distance;
		}
		return best ?? this.#freePlace(kind, right, bottom) ?? { x: Math.round(x), y: Math.round(y) };
	}

	// ---- who ----

	/** The player and the enemies. Everything else is neutral. */
	#areEnemies(a: Entity, b: Entity) {
		const { isOurs } = this.#world;
		return a.enemy && isOurs(b) && !b.enemy || b.enemy && isOurs(a) && !a.enemy;
	}

	#canBeAttacked(by: Entity, target: Entity) { return !target.removed && target.life > 0 && this.#areEnemies(by, target) && !this.#powers.hides(target); }

	#isValid(thing: Entity, { repairing }: Fighter, target: Entity) {
		if (repairing) return !target.removed && target.life < target.kind.life && this.#world.isOurs(target);
		if (thing.kind.fights === "healer") return this.#canBeHealed(thing, target);
		return this.#canBeAttacked(thing, target);
	}

	#canBeHealed(by: Entity, target: Entity) {
		return target instanceof Unit && target !== by && !target.removed && !target.kind.siege && target.life > 0 && target.life < target.kind.life
			&& target.enemy === by.enemy && (by.enemy || target.own);
	}

	#find(thing: Entity, fighter: Fighter, range: number): Entity | null {
		const heals = thing.kind.fights === "healer", reach = range * range;
		let best: Entity | null = null, highest = -Infinity;
		for (const other of heals || !thing.enemy ? this.#fighters.keys() : this.#world.things.values()) {
			if (other === fighter.avoided && this.#clock < fighter.avoidedUntil) continue;
			const distance = (other.x - thing.x) ** 2 + (other.y - thing.y) ** 2;
			if (distance > reach + (other.kind.attack ? 0 : -SIGHT)) continue;
			if (heals) {
				if (!this.#canBeHealed(thing, other) || -other.life <= highest) continue;
				highest = -other.life;
				best = other;
				continue;
			}
			const value = worth(other);
			if (value === null || value - distance <= highest || !this.#canBeAttacked(thing, other)) continue;
			highest = value - distance;
			best = other;
		}
		return best;
	}

	// ---- time ----

	update(seconds: number) {
		this.#clock += seconds;
		this.#land();
		this.#doLater();
		this.conditions.update(this.#clock);
		this.#powers.update(this.#clock);
		this.#recharge();
		for (const [unit, skills] of this.#skills) skills.update(this.#hasCombo(unit) ? seconds * 2 : seconds);
		for (const [unit, acting] of [...this.#acting]) this.#continue(unit, acting);
		const chasers = new Map<Entity, Unit[]>();
		for (const [thing, fighter] of [...this.#fighters]) {
			if (thing.removed) continue;
			fighter.giant?.update?.(seconds);
			if (thing.removed || this.conditions.isHelpless(thing)) continue;
			if (thing instanceof Unit) {
				if (fighter.special?.enters) this.#enter(thing, fighter);
				if (!this.#acting.has(thing)) this.#updateUnit(thing, fighter, chasers, seconds);
			}
			else this.#updateTower(thing, fighter);
		}
		this.#chase(chasers);
		if (this.#clock >= this.#nextCount) {
			this.#nextCount = this.#clock + LOOK;
			this.#sendBack();
		}
	}

	#hasCombo(unit: Unit) {
		const others = COMBOS[unit.kind.id];
		return !!others?.every(kind => [...this.#fighters.keys()].some(thing => thing.own && thing.kind.id === kind));
	}

	#updateTower(tower: Building, fighter: Fighter) {
		if (tower.life <= 0 || this.#clock < fighter.nextAttack || !tower.enemy && !this.#world.isOurs(tower)) return;
		const { range, interval } = tower.kind, { target } = fighter;
		const frozen = target && tower.kind.freezes > 0 && this.conditions.has(target, "frozen");
		if (!target || frozen || !this.#isValid(tower, fighter, target) || gap(tower, target) > range / 2) fighter.target = this.#find(tower, fighter, range);
		fighter.nextAttack = this.#clock + (fighter.target ? interval : LOOK / 4);
		if (!fighter.target) return;
		this.#strike(tower, fighter.target);
		if (Array.isArray(tower.kind.accepts)) this.#guard(tower, fighter);
	}

	/** FortressDelegate.onAttack: with every shot of the fortress each unit inside shoots an arrow too, at somebody else if there are enough. */
	#guard(tower: Building, { guards }: Fighter) {
		const { x, y, kind: { width, range } } = tower, half = Math.round(width / 2), count = tower.activity?.inside.length ?? 0;
		const others = this.enemies(tower, x - half, y - half, range + half, count);
		let next = 0;
		for (let place = 0; place < count && next < others.length; place++) {
			const target = guards[place];
			if (!target || target.removed || gap(tower, target) > range / 2) guards[place] = others[next++]!;
		}
		for (let place = 0; place < count; place++) {
			const target = guards[place];
			if (!target || !this.#canBeAttacked(tower, target)) continue;
			const seconds = flight(GUARD_ARROW, tower, target);
			this.#world.emit({ type: "guard", from: tower, place, to: target, projectile: GUARD_ARROW, seconds });
			this.#shots.push({ from: tower, to: target, x: target.x, y: target.y, at: this.#clock + seconds, attack: GUARD_ATTACK });
		}
	}

	#updateUnit(unit: Unit, fighter: Fighter, chasers: Map<Entity, Unit[]>, seconds: number) {
		if (unit.wandering) return;	// performance tests
		if (fighter.busy) {
			if (unit.walking) return;
			fighter.busy = false;
		}
		const { kind } = unit, wanted = fighter.giant?.target;
		if (wanted !== undefined && wanted !== fighter.target) {
			this.#forget(unit, fighter);
			fighter.target = wanted;
			fighter.ordered = true;
			fighter.nextWay = 0;
		}
		if (wanted === null) return;
		if (fighter.target && !this.#isValid(unit, fighter, fighter.target)) {
			this.#forget(unit, fighter);
			fighter.nextLook = this.#clock;	// the next one at once
		}
		if (!fighter.target) {
			if (this.#clock < fighter.nextLook) return;
			fighter.nextLook = this.#clock + LOOK;
			if (this.#world.hasWork(unit) || !unit.enemy && !unit.own) return;
			if (kind.fights !== "seeker" && kind.fights !== "healer") return this.#rest(unit);
			const { siege } = fighter, canBesiege = siege && unit.enemy && this.#isValid(unit, fighter, siege.target) && !(fighter.avoided === siege.target && this.#clock < fighter.avoidedUntil);
			fighter.target = canBesiege ? siege.target : this.#find(unit, fighter, kind.fights === "healer" ? Math.max(kind.range, SIGHT) : Math.max(kind.sight ?? SIGHT, unit.reach > 1 ? rangeOf(unit) : 0));
			if (!fighter.target) return this.#rest(unit);
			fighter.nextWay = 0;
		}
		const target = fighter.target, range = fighter.repairing ? 1 : rangeOf(unit);
		if (gap(unit, target) <= range) {
			if (unit.walking) {
				if (range <= 1 && !isMoving(target)) return;	// it goes on to its own place
				unit.halt();
			}
			fighter.chasing = false;
			unit.face(target);
			const { special, state } = fighter, number = special && !fighter.repairing ? passTime(special, state, seconds, unit, this) : null;
			unit.animation = number === null ? ATTACK : SPECIAL + number;
			if (fighter.repairing) this.#repairOn(target, fighter);
			else if (this.#clock >= fighter.nextAttack) {
				fighter.nextAttack = this.#clock + this.#powers.interval(unit);
				if (!special?.attacks(unit, target, this, state, number)) this.#strike(unit, target);
			}
			return;
		}
		this.#calm(unit);
		if (this.#clock < fighter.nextWay || unit.walking && fighter.chasing && !isMoving(target)) return;
		if (kind.velocity <= 0) return this.#avoid(unit, fighter);
		const group = chasers.get(target);
		if (group) group.push(unit);
		else if (chasers.size < MOST_SEARCHES) chasers.set(target, [unit]);
	}

	/** One search for all who go to the same target, everybody to a different place. */
	#chase(chasers: ReadonlyMap<Entity, Unit[]>) {
		if (!chasers.size) return;
		const taken = new Set<number>();
		for (const [unit, { target, chasing }] of this.#fighters) {
			if (target && unit instanceof Unit && (chasing || !unit.walking)) taken.add(tileAt(Math.round(unit.endX), Math.round(unit.endY)));
		}
		for (const [target, all] of chasers) {
			const group = all.filter(unit => !unit.removed);	// it can have died since it was added
			if (target.removed || !group.length) continue;
			for (const unit of group) taken.delete(tileAt(Math.round(unit.endX), Math.round(unit.endY)));
			const place = { kind: target.kind, x: Math.round(target.x), y: Math.round(target.y) };
			for (const [range, units] of byRange(group, this.#fighters)) {
				this.#world.finder.surround(units, place, range, taken).forEach((path, i) => this.#goAfter(units[i]!, path));
			}
		}
	}

	#goAfter(unit: Unit, path: Path | null) {
		const fighter = this.#fighters.get(unit)!;
		fighter.nextWay = this.#clock + FOLLOW * (1 + this.#world.random() / 2);
		if (!path) return this.#avoid(unit, fighter);
		fighter.chasing = true;
		unit.walk(path, this.#world.finder.grid);
	}

	/** It can not get there. */
	#avoid(unit: Unit, fighter: Fighter) {
		const { target } = fighter;
		this.#forget(unit, fighter);
		fighter.avoided = target;
		fighter.avoidedUntil = this.#clock + GIVE_UP;
		fighter.nextLook = this.#clock + LOOK;
		this.#rest(unit);
	}

	#forget(unit: Unit, fighter: Fighter) {
		if (fighter.chasing && unit.walking) unit.halt();
		this.#calm(unit);
		fighter.target = null;
		fighter.ordered = fighter.chasing = fighter.repairing = false;
	}

	#calm(unit: Unit) {
		if (!unit.walking && unit.animation >= ATTACK) unit.animation = 0;
	}

	#rest(unit: Unit) {
		if (!unit.walking && unit.own && !this.#world.hasWork(unit)) this.#world.settled(unit);
	}

	/** IsoEngine.amOverattacked: a small army is not overrun by everybody at once. Not in a survival arena, see IASurvival.BackToAggroPoint. */
	#sendBack() {
		let soldiers = 0;
		const attackers: Unit[] = [];
		for (const [thing, { target, siege }] of this.#fighters) {
			if (!(thing instanceof Unit)) continue;
			if (thing.enemy) {
				if (target && !siege) attackers.push(thing);
			} else if (thing.own && thing.kind.fights === "seeker") {
				soldiers++;
			}
		}
		if (attackers.length <= Math.max(1, soldiers) * TOO_MANY) return;
		for (const unit of attackers) this.release(unit, true);
		const homes = attackers.map(unit => this.#fighters.get(unit)!).map(({ homeX, homeY }) => ({ x: homeX, y: homeY }));
		this.#world.finder.routes(attackers, homes).forEach((path, i) => { if (path) attackers[i]!.walk(path, this.#world.finder.grid); });
	}

	// ---- what happens ----

	#strike(from: Entity, to: Entity) {
		const { projectile, range } = from.kind;
		if (!projectile || range <= 1) {
			this.#world.emit({ type: "attack", from, to, projectile: null, seconds: 0 });
			return this.hit(from, to, from.kind.attack);
		}
		this.shoot(from, to, projectile, from.kind.attack);
	}

	shoot(from: Entity, to: Entity, projectile: string, attack: number) {
		const seconds = flight(projectile, from, to);
		this.#world.emit({ type: "attack", from, to, projectile, seconds });
		this.#shots.push({ from, to, x: to.x, y: to.y, at: this.#clock + seconds, attack });
	}

	/** Projectiles that arrive. */
	#land() {
		if (!this.#shots.some(({ at }) => at <= this.#clock)) return;
		const arrived = this.#shots.filter(({ at }) => at <= this.#clock).sort((a, b) => a.at - b.at);
		this.#shots = this.#shots.filter(({ at }) => at > this.#clock);
		for (const { from, to, x, y, attack } of arrived) {
			if (Math.hypot(to.x - x, to.y - y) > ESCAPE) continue;
			this.hit(from, to, attack);
			if (!from.removed) this.#fighters.get(from)?.giant?.landed?.(to);
		}
	}

	hit(from: Entity, to: Entity, attack: number) {
		const { did } = this.#world;
		if (to.removed || to.life <= 0) return;
		if (from.kind.fights === "healer") {
			this.heal(to, from.kind.attack);
			if (from.own && !from.kind.unit) did("heal");
			return;
		}
		const strength = this.#powers.attack(from, this.conditions.has(from, "angry") ? attack * ANGRY : attack) * this.#shielded(to);
		const { amount, critical } = damage(strength === from.kind.attack ? from.kind : { ...from.kind, attack: strength }, to.kind, this.random), takes = this.#powers.takes(to);
		if (!takes) return;
		if (from instanceof Unit) this.#skills.get(from)?.did(amount, this.#clock);
		this.#hurtBy(from, to, takes === 1 ? amount : Math.max(1, Math.round(amount * takes)), critical);
	}

	fill(unit: Entity) { if (unit instanceof Unit) this.#skills.get(unit)?.fill(); }

	shield(x: number, y: number, area: number, takes: number, seconds: number) { this.#shields.push({ x, y, half: area / 2, takes, until: this.#clock + seconds }); }

	/** Before the defense counts. The best one, not all of them */
	#shielded({ x, y, enemy }: Entity) {
		if (enemy || !this.#shields.length) return 1;
		this.#shields = this.#shields.filter(({ until }) => until > this.#clock);
		return Math.min(1, ...this.#shields.filter(one => Math.abs(one.x - x) <= one.half && Math.abs(one.y - y) <= one.half).map(({ takes }) => takes));
	}

	kill(by: Entity, to: Entity) { if (!to.removed && to.life > 0) this.#hurtBy(by, to, to.life, false); }

	#hurtBy(from: Entity, to: Entity, amount: number, critical: boolean) {
		const { emit, did, died, isOurs } = this.#world;
		const { bosses } = this.#world, behavior = bosses.behavior(to), low = to.kind.life * LOW_LIFE, before = to.life;
		if (!bosses.isSafe(to)) to.life = Math.max(behavior === "flees" ? 1 : 0, before - amount);
		if ((behavior === "flees" || behavior === "surrenders") && before >= low && to.life < low && to.life > 0) bosses.leave(to);
		emit({ type: "life", thing: to, amount: -amount, critical });
		if (from !== to) this.#fighters.get(to)?.giant?.hurt?.(from, amount);
		if (from.kind.freezes > 0 && to.life > 0) this.conditions.add(to, "frozen", from, 0, 1, from.kind.freezes);
		if (!to.enemy) this.#warn(to, amount);
		if (to.life > 0 || !to.kind.unit && !to.enemy) {
			if (to.life > 0) this.#answer(to, from);
			else if (to instanceof Building && before > 0 && isOurs(to)) this.#world.ruined(to);
			return;
		}
		if (to.kind.fights === "tower" && from.own && from.kind.projectile === "largeArrow" && from.kind.siege) did("scorpion");
		if (!to.enemy && !isOurs(to)) return;
		if (to instanceof Unit) {
			const { special } = this.#fighters.get(to) ?? {};
			if (special?.leaves && !this.#hatched.has(to) && this.#layEgg(to, special.leaves)) return;
			special?.died?.(to, this);
		}
		died(to);
	}

	/** IsoFightingElement.recibirVida: the number is what it gets, also if that is more than it has lost. */
	heal(unit: Entity, amount: number) {
		if (unit.removed || unit.life <= 0) return;
		unit.life = Math.min(unit.life + amount, unit.kind.life);
		this.#world.emit({ type: "life", thing: unit, amount, critical: false });
	}

	// ---- special attacks ----

	enemies(of: Entity, x: number, y: number, radius: number, most: number) {
		return this.#around(x, y, radius, most, other => this.#canBeAttacked(of, other));
	}

	friends(of: Entity, x: number, y: number, radius: number, most: number) {
		return this.#around(x, y, radius, most, other => other !== of && other.life > 0 && other.kind.unit && other.enemy === of.enemy && (of.enemy || other.own));
	}

	/** IsoEngine.getNearestUnits */
	#around(x: number, y: number, radius: number, most: number, fits: (other: Entity) => boolean) {
		const found: { readonly other: Entity; readonly distance: number }[] = [];
		for (const other of this.#world.things.values()) {
			const distance = (other.x - x) ** 2 + (other.y - y) ** 2;
			if (distance <= radius * radius && fits(other)) found.push({ other, distance });
		}
		return found.sort((a, b) => a.distance - b.distance).slice(0, most).map(({ other }) => other);
	}

	aim(of: Unit) {
		const target = this.#fighters.get(of)?.target;
		return target && this.#canBeAttacked(of, target) ? target : null;
	}

	target(of: Unit) {
		const target = this.aim(of);
		return target instanceof Unit && gap(of, target) <= rangeOf(of) ? target : null;
	}

	throwTo(by: Entity, x: number, y: number, projectile: string, seconds = flight(projectile, by, { x, y })) {
		this.#world.emit({ type: "throw", from: by, x, y, projectile, seconds });
		return seconds;
	}

	perform(unit: Unit, act: Act) {
		if (!act.moves) this.conditions.isHelpless(unit) || unit.halt();
		this.#acting.set(unit, { act, begun: this.#clock, loop: 0, next: 0 });
		this.#pose(unit, act);
	}

	#pose(unit: Unit, { animation }: Act) {
		unit.pose = animation;
		this.#world.emit({ type: "act", thing: unit });
	}

	#continue(unit: Unit, acting: Acting) {
		const { act, begun } = acting, { length, fps = 1 / TICK, at, seconds = 0 } = act;
		while (this.#acting.get(unit) === acting) {
			const frame = (this.#clock - begun) * fps - acting.loop * length;
			if (acting.next < at.length) {
				if (frame < at[acting.next]!) return;
				acting.next++;
				act.happens();
			} else if (frame < length) {
				return;
			} else if ((acting.loop + 1) * length / fps < seconds) {
				acting.loop++;
				acting.next = 0;
				this.#pose(unit, act);
			} else {
				this.#acting.delete(unit);
				if (!this.conditions.has(unit, "stunned")) unit.pose = null;
				act.end?.();
			}
		}
	}

	later(seconds: number, happens: () => void) { this.#later.push({ at: this.#clock + seconds, happens }); }

	#doLater() {
		const now = this.#later.filter(({ at }) => at <= this.#clock);
		if (!now.length) return;
		this.#later = this.#later.filter(({ at }) => at > this.#clock);
		for (const { happens } of now.sort((a, b) => a.at - b.at)) happens();
	}

	summon(by: Unit, kind: number, x: number, y: number, life?: number) {
		const known = this.#world.summon, place = this.#freePlace(by.kind, x, y), unit = place && known(by, kind, place.x, place.y, life);
		if (unit) this.#summoned.set(by, [...this.#living(by), unit]);
		return unit;
	}

	#living(by: Unit) { return (this.#summoned.get(by) ?? []).filter(({ removed }) => !removed); }

	summoned(by: Unit, kind: number | null) { return this.#living(by).filter(unit => kind === null || unit.kind.id === kind).length; }

	dismiss(unit: Unit) { if (!unit.removed) this.#world.dismiss(unit); }

	empower(unit: Entity, power: Power, seconds: number) { if (unit instanceof Unit && !unit.removed && unit.life > 0) this.#powers.give(unit, power, seconds); }

	flies(unit: Unit) { return this.#powers.flies(unit); }

	turn(unit: Entity, by: Unit, seconds: number | null) {
		if (!(unit instanceof Unit) || unit.kind.boss || unit.removed || unit.life <= 0 || this.#fighters.get(unit)?.siege) return false;
		if (seconds === null) {
			this.#world.convert(unit, by);
			return true;
		}
		if (unit.turned) return false;
		const { own, enemy } = unit;
		unit.turned = { own, enemy };
		this.#changeSide(unit, by.own, by.enemy);
		this.later(seconds, () => this.turnBack(unit));
		return true;
	}

	turnBack(unit: Unit) {
		const { turned } = unit;
		if (!turned) return;
		unit.turned = null;
		if (!unit.removed) this.#changeSide(unit, turned.own, turned.enemy);
	}

	#changeSide(unit: Unit, own: boolean, enemy: boolean) {
		const fighter = this.#fighters.get(unit);
		unit.own = own;
		unit.enemy = enemy;
		if (fighter) {
			this.#forget(unit, fighter);
			fighter.busy = false;
			fighter.nextLook = this.#clock;
		}
		this.#world.changed(unit);
	}

	/** IsoUnit.transformTo and ChamaleonDelegate */
	become(unit: Unit, to: Kind | number, seconds: number, keepsLife: boolean) {
		const { kind } = unit, next = this.#exchange(unit, to, keepsLife);
		if (next) this.later(seconds, () => {
			if (!next.removed && next.life > 0) this.#exchange(next, kind, keepsLife);
		});
		return next;
	}

	#exchange(unit: Unit, to: Kind | number, keepsLife: boolean) {
		const part = unit.life / unit.kind.life, skills = this.#skills.get(unit), former = this.#formerSkills.get(unit), { target = null, siege = null } = this.#fighters.get(unit) ?? {};
		const wanted = typeof to === "number" ? this.#world.kind(to) : to;
		const next = wanted && this.#world.exchange(unit, keepsLife ? { ...wanted, life: unit.kind.life } : wanted);
		if (!next) return null;
		next.life = Math.max(1, Math.round(next.kind.life * part));
		if (former && former.kind.id === next.kind.id) {
			former.skills.moveTo(next);
			this.#skills.set(next, former.skills);
			next.skills = former.skills;
		} else if (skills) this.#formerSkills.set(next, { kind: unit.kind, skills });
		this.#summoned.set(next, this.#living(unit));
		this.#fighters.get(next)!.siege = siege;
		if (target) this.#turnTo(this.#fighters.get(next)!, target);
		return next;
	}

	/** PhoenixDelegate.spawnEgg: if nobody destroys the egg, it comes back, but only once. */
	#layEgg(unit: Unit, { kind, seconds }: { readonly kind: number; readonly seconds: number }) {
		const { kind: before } = unit, egg = this.#exchange(unit, kind, false);
		if (!egg) return false;
		egg.life = egg.kind.life;
		this.later(seconds, () => {
			if (egg.removed || egg.life <= 0) return;
			const again = this.#exchange(egg, before, false);
			if (!again) return;
			again.life = Math.round(before.life * HATCHED);
			this.#hatched.add(again);
		});
		return true;
	}

	lure(unit: Entity, to: Unit) {
		const fighter = this.#fighters.get(unit);
		if (!fighter || !unit.kind.attack || !this.#canBeAttacked(unit, to)) return;
		this.#turnTo(fighter, to);
		fighter.ordered = true;	// not to another one
	}

	get stars() { return this.#world.stars(); }

	send(unit: Unit, x: number, y: number) {
		const place = this.#freePlace(unit.kind, x, y), [path] = place ? this.#world.finder.spread([unit], place) : [];
		if (path) unit.walk(path, this.#world.finder.grid);
	}

	hide(unit: Unit) {
		for (const [other, fighter] of this.#fighters) if (fighter.target === unit && other instanceof Unit) this.#forget(other, fighter);
	}

	wound(unit: Entity, amount: number) {
		unit.life = Math.max(1, unit.life - amount);
		this.#world.emit({ type: "life", thing: unit, amount: -amount, critical: true });
	}

	strikePose(unit: Unit, animation: AnimationId | null) {
		unit.pose = animation;
		this.#world.emit({ type: "act", thing: unit });
	}

	hasRoom(unit: Unit, x: number, y: number) { return x >= 0 && y >= 0 && x < SIZE && y < SIZE && this.#world.finder.grid.hasRoom(unit.kind, x, y); }

	show(sight: Sight, x: number, y: number, size: number, seconds?: number) { this.#world.emit({ type: "sight", sight, x, y, size, ...(seconds && { seconds }) }); }

	/** The nearest tile without a building. */
	place(kind: Kind, x: number, y: number) { return this.#freePlace(kind, x, y); }

	#freePlace(kind: Kind, x: number, y: number, taken?: ReadonlySet<number>) {
		const { grid } = this.#world.finder, middleX = Math.round(x), middleY = Math.round(y);
		for (let far = 0; far <= FAR; far++) {
			for (let dy = -far; dy <= far; dy++) for (let dx = -far; dx <= far; dx += Math.abs(dy) === far ? 1 : Math.max(far * 2, 1)) {
				const place = { x: middleX + dx, y: middleY + dy };
				if (place.x >= 0 && place.y >= 0 && place.x < SIZE && place.y < SIZE && !taken?.has(tileAt(place.x, place.y)) && grid.hasRoom(kind, place.x, place.y)) return place;
			}
		}
		return null;
	}

	/** For those who do something on every tile. */
	#enter(unit: Unit, { special, state }: Fighter) {
		const tile = `${Math.round(unit.x)} ${Math.round(unit.y)}`;
		if (tile === state.tile) return;
		state.tile = tile;
		special!.enters!(unit, this);
	}

	#warn({ x, y }: Entity, amount: number) {
		this.#hurt += amount;
		if (this.#hurt < ALARM_DAMAGE || this.#clock < this.#nextAlarm) return;
		this.#hurt = 0;
		this.#nextAlarm = this.#clock + ALARM;
		this.#world.emit({ type: "alarm", x: Math.round(x), y: Math.round(y) });
	}

	/** The one who was hit fights back or runs away, and others help. */
	#answer(hurt: Entity, by: Entity) {
		const fighter = this.#fighters.get(hurt);
		if (hurt instanceof Unit && fighter && !fighter.busy && !(fighter.siege?.always && hurt.enemy)) {
			const { target } = fighter;
			if (hurt.kind.fights === "civilian") {
				if (!target) this.#flee(hurt, fighter);
			} else if (hurt.kind.fights === "seeker" && !by.removed && !fighter.ordered
				&& (!target || !target.kind.attack || gap(hurt, by) * 2 < gap(hurt, target))) this.#turnTo(fighter, by);
		}
		for (const [ally, other] of this.#fighters) {
			if (ally === hurt || other.target || other.busy || ally.enemy !== hurt.enemy || !(ally instanceof Unit) || ally.kind.fights !== "seeker") continue;
			if (gap(ally, hurt) <= HELP && !this.#world.hasWork(ally) && !by.removed && this.#canBeAttacked(ally, by)) this.#turnTo(other, by);
		}
	}

	#turnTo(fighter: Fighter, target: Entity) {
		Object.assign(fighter, { target, ordered: false, chasing: false, repairing: false, nextWay: 0 });
	}

	#flee(unit: Unit, fighter: Fighter) {
		if (unit.walking || unit.kind.velocity <= 0 || this.#world.hasWork(unit)) return;
		const { finder } = this.#world, dx = 50 - unit.x, dy = 50 - unit.y, length = Math.hypot(dx, dy) || 1;
		const [path] = finder.spread([unit], { x: Math.round(unit.x + dx / length * FLEE), y: Math.round(unit.y + dy / length * FLEE) });
		if (!path) return;
		fighter.busy = true;
		unit.walk(path, finder.grid);
	}

	#repairOn(building: Entity, fighter: Fighter) {
		if (this.#clock < fighter.nextLook) return;
		fighter.nextLook = this.#clock + LOOK;
		const amount = Math.min(REPAIR, building.kind.life - building.life);
		building.life += amount;
		this.#world.emit({ type: "life", thing: building, amount, critical: false });
		if (building.life >= building.kind.life) this.#world.did("repair");
	}
}

/** What attracts attackers, IsoEngine.getElementScore. null: nobody attacks it without an order */
function worth({ kind }: Entity): number | null {
	if (kind.unit) return 150;
	if (kind.fights !== "tower") return kind.collect ? 75 : null;
	return kind.collect ? 75 : 50;
}

const rangeOf = ({ kind, reach }: Unit) => kind.range * reach;
const isMoving = (thing: Entity) => thing instanceof Unit && thing.walking;

function byRange(units: readonly Unit[], fighters: ReadonlyMap<Entity, Fighter>) {
	const groups = new Map<number, Unit[]>();
	for (const unit of units) {
		const range = fighters.get(unit)!.repairing ? 1 : Math.max(1, rangeOf(unit)), group = groups.get(range);
		if (group) group.push(unit);
		else groups.set(range, [unit]);
	}
	return groups;
}

const SPEEDS: Readonly<Record<string, number>> = {	// pixels per tick, ProjectileDefinition
	axes: 20, destral: 20, rock: 18, boulder: 30, cannonBall: 40, crystalBall: 40, napalm: 40, energyBall: 40, necroTornado: 15, necroFireball: 40,
};
const TILE_WIDTH = 108, TILE_HEIGHT = 54;	// pixels, Config.EI_TILE_*

function flight(projectile: string, from: Entity, to: { readonly x: number; readonly y: number }) {
	const dx = to.x - from.x, dy = to.y - from.y;
	const pixels = Math.hypot((dx - dy) * TILE_WIDTH / 2, (dx + dy) * TILE_HEIGHT / 2);
	return Math.max(TICK, pixels / (SPEEDS[projectile] ?? 30) * TICK);
}

