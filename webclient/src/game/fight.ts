// Who attacks whom, and what comes out of it. The rules are in webclient/FIGHTS.md, they are those of the Flash client.
import { LOW_LIFE } from "./bosses.ts";
import type { Bosses } from "./bosses.ts";
import { tileAt } from "./grid.ts";
import { ATTACK, Unit } from "./units.ts";
import type { Footprint } from "./grid.ts";
import type { Path, Pathfinder } from "./path.ts";
import type { Building, Entity, Random } from "./units.ts";
import type { GameEvent, Watch } from "./types.ts";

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
const ALARM = 30, ALARM_DAMAGE = 50;
const TOO_MANY = 2;	// attackers for every soldier

export const VARIANCE = 8, CRITICAL_CHANCE = 0.1, CRITICAL = 1.5;

/** Tiles between two footprints: 0 if they overlap, 1 if they touch. */
export function gap(a: Footprint, b: Footprint): number {
	const ax = Math.round(a.x), ay = Math.round(a.y), bx = Math.round(b.x), by = Math.round(b.y);
	return Math.max(0, ax - a.kind.width + 1 - bx, bx - b.kind.width + 1 - ax, ay - a.kind.height + 1 - by, by - b.kind.height + 1 - ay);
}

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
	frozenUntil: number;
	/** Nobody can get there, until then. */
	avoided: Entity | null;
	avoidedUntil: number;
	readonly homeX: number;
	readonly homeY: number;
}

interface Shot { readonly from: Entity; readonly to: Entity; readonly x: number; readonly y: number; readonly at: number }

export interface FightWorld {
	readonly things: ReadonlyMap<number, Entity>;
	readonly finder: Pathfinder;
	readonly random: Random;
	readonly emit: (event: GameEvent) => void;
	/** Belongs to the player, also if it is busy. */
	readonly isOurs: (thing: Entity) => boolean;
	/** Somebody has something else to do, like working. */
	readonly hasWork: (unit: Unit) => boolean;
	/** It has no life left. Not for buildings of the player: they stay. */
	readonly died: (thing: Entity) => void;
	/** An own unit stands still after a fight, perhaps not where the server has it. */
	readonly settled: (unit: Unit) => void;
	readonly bosses: Pick<Bosses, "behavior" | "isSafe" | "leave">;
	readonly did: (watch: Watch) => void;
}

export class Fights {
	readonly #world: FightWorld;
	readonly #fighters = new Map<Entity, Fighter>();
	#shots: Shot[] = [];
	#clock = 0;
	#nextCount = LOOK;
	#hurt = 0;	// damage since the last alarm
	#nextAlarm = 0;

	constructor(world: FightWorld) { this.#world = world; }

	add(thing: Entity) {
		const { fights } = thing.kind;
		if (fights === null && !thing.kind.unit && !thing.enemy) return;
		const chance = (most: number) => fights === null ? 0 : this.#world.random() * most;	// so that a group does not act at the same moment
		this.#fighters.set(thing, {
			target: null, ordered: false, busy: false, chasing: false, repairing: false,
			nextLook: this.#clock + chance(LOOK), nextAttack: this.#clock + chance(FIRST_DELAY),
			nextWay: 0, frozenUntil: 0, avoided: null, avoidedUntil: 0, homeX: thing.x, homeY: thing.y,
		});
	}

	remove(thing: Entity) { this.#fighters.delete(thing); }

	isFrozen(thing: Entity) { return (this.#fighters.get(thing)?.frozenUntil ?? 0) > this.#clock; }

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
	repair(units: Iterable<Unit>, target: Entity) { this.#order(units, target, true); }

	#order(units: Iterable<Unit>, target: Entity, repairing: boolean) {
		for (const unit of units) {
			const fighter = this.#fighters.get(unit);
			if (!fighter) continue;
			Object.assign(fighter, { target, ordered: true, busy: false, chasing: false, repairing, nextWay: 0, avoided: null });
			if (repairing) fighter.nextLook = this.#clock + LOOK;
		}
	}

	// ---- who ----

	/** The player and the enemies. Everything else is neutral. */
	#areEnemies(a: Entity, b: Entity) {
		const { isOurs } = this.#world;
		return a.enemy && isOurs(b) && !b.enemy || b.enemy && isOurs(a) && !a.enemy;
	}

	#canBeAttacked(by: Entity, target: Entity) { return !target.removed && target.life > 0 && this.#areEnemies(by, target); }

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
		const chasers = new Map<Entity, Unit[]>();
		for (const [thing, fighter] of [...this.#fighters]) {
			if (thing.removed || fighter.frozenUntil > this.#clock) continue;
			if (thing instanceof Unit) this.#updateUnit(thing, fighter, chasers);
			else this.#updateTower(thing, fighter);
		}
		this.#chase(chasers);
		if (this.#clock >= this.#nextCount) {
			this.#nextCount = this.#clock + LOOK;
			this.#sendBack();
		}
	}

	#updateTower(tower: Building, fighter: Fighter) {
		if (tower.life <= 0 || this.#clock < fighter.nextAttack || !tower.enemy && !this.#world.isOurs(tower)) return;
		const { range, interval } = tower.kind, { target } = fighter;
		const frozen = target && tower.kind.freezes > 0 && this.isFrozen(target);
		if (!target || frozen || !this.#isValid(tower, fighter, target) || gap(tower, target) > range / 2) fighter.target = this.#find(tower, fighter, range);
		fighter.nextAttack = this.#clock + (fighter.target ? interval : LOOK / 4);
		if (fighter.target) this.#strike(tower, fighter.target);
	}

	#updateUnit(unit: Unit, fighter: Fighter, chasers: Map<Entity, Unit[]>) {
		if (unit.wandering) return;	// performance tests
		if (fighter.busy) {
			if (unit.walking) return;
			fighter.busy = false;
		}
		const { kind } = unit;
		if (fighter.target && !this.#isValid(unit, fighter, fighter.target)) {
			this.#forget(unit, fighter);
			fighter.nextLook = this.#clock;	// the next one at once
		}
		if (!fighter.target) {
			if (this.#clock < fighter.nextLook) return;
			fighter.nextLook = this.#clock + LOOK;
			if (this.#world.hasWork(unit) || !unit.enemy && !unit.own) return;
			if (kind.fights !== "seeker" && kind.fights !== "healer") return this.#rest(unit);
			fighter.target = this.#find(unit, fighter, kind.fights === "healer" ? Math.max(kind.range, SIGHT) : SIGHT);
			if (!fighter.target) return this.#rest(unit);
			fighter.nextWay = 0;
		}
		const target = fighter.target, range = fighter.repairing ? 1 : kind.range;
		if (gap(unit, target) <= range) {
			if (unit.walking) {
				if (range <= 1 && !isMoving(target)) return;	// it goes on to its own place
				unit.halt();
			}
			fighter.chasing = false;
			unit.face(target);
			unit.animation = ATTACK;
			if (fighter.repairing) this.#repairOn(target, fighter);
			else if (this.#clock >= fighter.nextAttack) {
				fighter.nextAttack = this.#clock + kind.interval;
				this.#strike(unit, target);
			}
			return;
		}
		if (unit.animation === ATTACK) unit.animation = 0;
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
		if (unit.animation === ATTACK) unit.animation = 0;
		fighter.target = null;
		fighter.ordered = fighter.chasing = fighter.repairing = false;
	}

	#rest(unit: Unit) {
		if (!unit.walking && unit.own && !this.#world.hasWork(unit)) this.#world.settled(unit);
	}

	/** IsoEngine.amOverattacked: a small army is not overrun by everybody at once. */
	#sendBack() {
		let soldiers = 0;
		const attackers: Unit[] = [];
		for (const [thing, { target }] of this.#fighters) {
			if (!(thing instanceof Unit)) continue;
			if (thing.enemy) {
				if (target) attackers.push(thing);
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
			return this.#hit(from, to);
		}
		const seconds = flight(projectile, from, to);
		this.#world.emit({ type: "attack", from, to, projectile, seconds });
		this.#shots.push({ from, to, x: to.x, y: to.y, at: this.#clock + seconds });
	}

	/** Projectiles that arrive. */
	#land() {
		if (!this.#shots.some(({ at }) => at <= this.#clock)) return;
		const arrived = this.#shots.filter(({ at }) => at <= this.#clock).sort((a, b) => a.at - b.at);
		this.#shots = this.#shots.filter(({ at }) => at > this.#clock);
		for (const { from, to, x, y } of arrived) if (!to.removed && to.life > 0 && Math.hypot(to.x - x, to.y - y) <= ESCAPE) this.#hit(from, to);
	}

	#hit(from: Entity, to: Entity) {
		const { emit, did, died, isOurs } = this.#world;
		if (from.kind.fights === "healer") {
			const amount = Math.min(from.kind.attack, to.kind.life - to.life);
			if (amount <= 0) return;
			to.life += amount;
			emit({ type: "life", thing: to, amount, critical: false });
			if (from.own && !from.kind.unit) did("heal");
			return;
		}
		const { amount, critical } = damage(from.kind, to.kind, this.#world.random);
		const { bosses } = this.#world, behavior = bosses.behavior(to), low = to.kind.life * LOW_LIFE, before = to.life;
		if (!bosses.isSafe(to)) to.life = Math.max(behavior === "flees" ? 1 : 0, before - amount);
		if ((behavior === "flees" || behavior === "surrenders") && before >= low && to.life < low && to.life > 0) bosses.leave(to);
		emit({ type: "life", thing: to, amount: -amount, critical });
		if (from.kind.freezes > 0 && to instanceof Unit) this.#freeze(to, from.kind.freezes);
		if (!to.enemy) this.#warn(to, amount);
		if (to.life > 0 || !to.kind.unit && !to.enemy) {
			if (to.life > 0) this.#answer(to, from);
			return;
		}
		if (to.kind.fights === "tower" && from.own && from.kind.projectile === "largeArrow" && from.kind.siege) did("scorpion");
		if (to.enemy || isOurs(to)) died(to);
	}

	#freeze(unit: Unit, seconds: number) {
		const fighter = this.#fighters.get(unit);
		if (!fighter) return;
		fighter.frozenUntil = this.#clock + seconds;
		if (unit.animation === ATTACK) unit.animation = 0;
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
		if (hurt instanceof Unit && fighter && !fighter.busy) {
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

const isMoving = (thing: Entity) => thing instanceof Unit && thing.walking;

function byRange(units: readonly Unit[], fighters: ReadonlyMap<Entity, Fighter>) {
	const groups = new Map<number, Unit[]>();
	for (const unit of units) {
		const range = fighters.get(unit)!.repairing ? 1 : Math.max(1, unit.kind.range), group = groups.get(range);
		if (group) group.push(unit);
		else groups.set(range, [unit]);
	}
	return groups;
}

const SPEEDS: Readonly<Record<string, number>> = {	// pixels per tick, ProjectileDefinition
	axes: 20, destral: 20, rock: 18, boulder: 30, cannonBall: 40, crystalBall: 40, napalm: 40, energyBall: 40, necroTornado: 15, necroFireball: 40,
};
const TILE_WIDTH = 108, TILE_HEIGHT = 54;	// pixels, Config.EI_TILE_*

function flight(projectile: string, from: Entity, to: Entity) {
	const dx = to.x - from.x, dy = to.y - from.y;
	const pixels = Math.hypot((dx - dy) * TILE_WIDTH / 2, (dx + dy) * TILE_HEIGHT / 2);
	return Math.max(TICK, pixels / (SPEEDS[projectile] ?? 30) * TICK);
}

