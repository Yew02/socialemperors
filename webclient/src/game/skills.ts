// The four special attacks and the LIMIT that the player starts in the panel: IsoSpecialUnit, LimitDelegate and the classes of the
// units in the Flash client. Written by hand; src/game/recipes.ts has the other units. The rules are in webclient/FIGHTS.md.
import { bookOf } from "./recipes.ts";
import type { Battle } from "./battle.ts";
import type { Entity, Unit } from "./units.ts";
import type { AnimationId, Skills } from "./types.ts";

const NO_TARGET = "No valid target in range", NOT_READY = "Not ready yet!";
const FULL = 2000;	// LimitDelegate.LIMIT_MAX
const COUNT_AGAIN = 1;	// seconds between two hits that fill the LIMIT
const SPECIAL = 6;	// ANIMATION_ATTACKING_SPECIAL1
const MOST_MINIONS = 3;	// IsoSpecialUnit.maxMinionsToSpawn

type Does = (by: Unit, battle: Battle) => void;
export interface Skill {
	readonly name: string;
	readonly image: string;
	/** What the unit says if `can` is false */
	readonly refusal?: string;
	readonly can?: (by: Unit, battle: Battle) => boolean;
	readonly does: Does;
}
/** Has to call `done`: meanwhile the damage does not count for the next one. */
type Limit = (by: Unit, battle: Battle, done: () => void) => void;
export interface Book {
	readonly cooldown: number;
	readonly skills: readonly Skill[];
	readonly limit?: Limit;
	/** How much damage fills the LIMIT, default FULL */
	readonly full?: number;
	/** Whether the LIMIT can be used now, and what the unit says if not */
	readonly canLimit?: { readonly can: (by: Unit, battle: Battle) => boolean; readonly refusal: string };
}

const hasTarget = (by: Unit, battle: Battle) => battle.target(by) !== null;
const minions = (most: number) => `${most} Minions Max`;

/** One hit in an area. shared: all of them together get the damage of one. */
function strikeAround(battle: Battle, by: Unit, x: number, y: number, { radius, most, attack, push, shared = false }:
	{ radius: number; most: number; attack: number; push: number; shared?: boolean }) {
	const hurt = battle.enemies(by, x, y, radius, most);
	for (const one of hurt) {
		battle.hit(by, one, shared ? attack / hurt.length : attack);
		battle.conditions.throwAway(one, by, push);
	}
}

function call(battle: Battle, by: Unit, kind: number, count: number) {
	for (let i = 0; i < count; i++) {
		const minion = battle.summon(by, kind, by.x, by.y);
		if (minion) battle.conditions.throwAway(minion, by, 3);
	}
}

/** IsoSpecialUnit.spawnMinionFromEgg: `least` to twice as many tiles ahead */
export function throwEgg(battle: Battle, by: Unit, kind: number, least = 4) {
	const [dx, dy] = by.ahead, far = () => least + battle.random() * least;
	const place = (from: number, step: number) => Math.min(99, Math.max(0, Math.floor(Math.round(from) + step * far())));
	const x = place(by.x, dx), y = place(by.y, dy);
	battle.later(battle.throwTo(by, x, y, "egg"), () => { battle.summon(by, kind, x, y); });
}

const caller = (name: string, image: string, kind: number, count: number, most: number): Skill => ({
	name, image, refusal: minions(most),
	can: (by, battle) => battle.summoned(by, kind) < most,
	does: (by, battle) => call(battle, by, kind, count),
});

// ---- the units ----

/** IsoColossusHeaven */
const colossus: Book = {
	cooldown: 24,
	skills: [{
		name: "Mega Slash", image: "2094_1",	// in the original too it only heals
		does: (by, battle) => battle.perform(by, { animation: SPECIAL, length: 56, at: [15], happens: () => battle.heal(by, 500) }),
	}, {
		name: "Ultra Fireball", image: "2094_2", refusal: NO_TARGET, can: hasTarget,
		does: (by, battle) => battle.perform(by, { animation: SPECIAL + 1, length: 64, at: [31], happens() {
			const [dx, dy] = by.ahead;
			for (let i = 0; i <= 12; i++) {	// IsoUnit.doDirectionalAttack: who is near several of these tiles is hit several times
				for (const one of battle.enemies(by, by.x + dx * i, by.y + dy * i, 6, 10)) {
					if (!one.kind.unit) continue;
					battle.hit(by, one, by.kind.attack);
					battle.conditions.throwAway(one, by, 7, unit => battle.conditions.add(unit, "frozen", by, 0, 5, 1));
				}
			}
		} }),
	}, {
		name: "Hyper Whirlwind", image: "2094_3",
		does: (by, battle) => battle.perform(by, { animation: SPECIAL + 3, length: 62, at: [10, 15, 20, 25, 30, 34, 40], seconds: 12, moves: true, happens() {
			for (const one of battle.enemies(by, by.x, by.y, 5, 10)) {
				if (!one.kind.unit) continue;
				battle.hit(by, one, by.kind.attack / 2);
				battle.conditions.throwAway(one, by, 6);
			}
		} }),
	}, {
		name: "God Minions", image: "2094_4", refusal: minions(6),
		can: (by, battle) => battle.summoned(by, 2092) + 3 <= 6,
		does: (by, battle) => battle.perform(by, { animation: SPECIAL + 2, length: 82, at: [33], happens: () => call(battle, by, 2092, 3) }),
	}],
	limit: (by, battle, end) => battle.perform(by, { animation: SPECIAL + 4, length: 116, at: [72], end, happens() {
		for (const one of battle.enemies(by, by.x, by.y, 8, 15)) {
			if (!one.kind.unit) continue;
			battle.hit(by, one, by.kind.attack * 1.5);
			battle.conditions.throwAway(one, by, 12);
		}
	} }),
};

/** IsoSnakeDragonElec */
const electricDragon: Book = {
	cooldown: 24,
	skills: [{
		name: "Blue Rays", image: "btn_bluerays_2016", refusal: "No targets in range", can: hasTarget,
		does: (by, battle) => battle.perform(by, { animation: SPECIAL + 2, length: 14, fps: 24, at: [11], seconds: 6, happens() {
			const target = battle.target(by);
			if (target) battle.shoot(by, target, "crystalBall", by.kind.attack / 4);
		} }),
	}, {
		name: "Deadly Rain", image: "btn_smash_2016", refusal: "No targets in range", can: (by, battle) => battle.aim(by) !== null,
		does: (by, battle) => battle.perform(by, { animation: SPECIAL + 3, length: 35, fps: 24, at: [20], happens() {
			const target = battle.aim(by);
			if (!target) return;
			battle.conditions.throwAway(target, by, 3);
			if (target.kind.unit && target.life <= 350) battle.kill(by, target);
			else battle.hit(by, target, 350);
		} }),
	}, {
		name: "Whirlwind", image: "btn_whirlwind_2016",
		does: (by, battle) => battle.perform(by, { animation: SPECIAL + 4, length: 61, fps: 24, at: [17, 27], seconds: 8, moves: true, happens() {
			for (const one of battle.enemies(by, by.x, by.y, 3, 10)) {
				if (!one.kind.unit) continue;
				battle.hit(by, one, by.kind.attack / 2);
				battle.conditions.add(one, "electrified", by, 0, 5, 1);
				battle.conditions.throwAway(one, by, 2);	// only who can not be electrified
			}
		} }),
	}, {
		name: "Spawn Draggies", image: "btn_draggy_2016", refusal: "3 draggies max",
		can: (by, battle) => battle.summoned(by, null) < MOST_MINIONS,
		does: (by, battle) => throwEgg(battle, by, 2017),
	}],
};

/** IsoManticora */
const manticora: Book = {
	cooldown: 25,
	skills: [{
		name: "Tail Attack", image: "botonManticoraTailAttack",
		does: (by, battle) => battle.perform(by, { animation: SPECIAL, length: 48, at: [20], happens() {
			const target = battle.aim(by) ?? battle.enemies(by, by.x, by.y, 2, 1)[0];
			if (!target?.kind.unit) return;
			battle.hit(by, target, by.kind.attack / 2);
			battle.conditions.poison(target, by, by.kind.attack / 3, 6, 4);
		} }),
	}, {
		name: "Lethal Shout", image: "botonManticoraLethalShout",
		does: (by, battle) => battle.perform(by, { animation: SPECIAL + 3, length: 95, at: [27], happens() {
			for (const one of battle.enemies(by, by.x, by.y, by.kind.range, 10)) {
				battle.hit(by, one, by.kind.attack / 2);
				battle.conditions.stun(one, by, 8);
			}
		} }),
	}, {
		name: "Earthquake", image: "botonMAnticoraEarthquake",
		does: (by, battle) => battle.perform(by, { animation: SPECIAL + 2, length: 57, at: [42], happens() {
			strikeAround(battle, by, by.x, by.y, { radius: by.kind.range, most: 10, attack: by.kind.attack / 2, push: 2 });
		} }),
	}, {
		name: "Energy Balls", image: "botonManticoraEnergyBalls",
		does: (by, battle) => battle.perform(by, { animation: SPECIAL + 1, length: 50, at: [27], seconds: 10, happens() {
			const target = battle.target(by);
			if (target) battle.shoot(by, target, "lightBall", by.kind.attack);
		} }),
	}],
};

/** IsoDarkHorrorAncientDragonUnit: it only calls others. */
const darkDragon: Book = {
	cooldown: 24,
	skills: ([["DEVOURER", 10], ["SPIDER", 3], ["BLOW-BUG", 2], ["ABOMINATION", 1]] as const)
		.map(([name, count], i) => caller(name, `2370_darkHorrorAncientDragonUnit_button_${i + 1}`, 2371 + i, count, count)),
};

/** IsoDiamondsSavageDragonUnit */
const diamondDragon: Book = {
	cooldown: 24,
	skills: [{
		name: "DIAMOND BLOCK", image: "2256_diamondsSavageDragonUnit_button_1", refusal: NO_TARGET, can: hasTarget,
		does: (by, battle) => battle.perform(by, { animation: SPECIAL, length: 49, at: [5], happens() {
			const hurt = battle.enemies(by, by.x, by.y, by.kind.range, 10);
			for (const one of hurt) {
				battle.show("diamonds", one.x, one.y, 1);
				battle.later(1.3, () => {
					battle.hit(by, one, by.kind.attack / hurt.length);
					battle.conditions.throwAway(one, by, 5);
				});
			}
		} }),
	}, {
		name: "CRYSTAL RAIN", image: "2256_diamondsSavageDragonUnit_button_2",
		does: (by, battle) => battle.perform(by, { animation: SPECIAL + 1, length: 49, at: [10, 20, 30, 40], happens: () => rain(by, battle) }),
	}, {
		name: "BOOMERANG METAMORPHOSIS", image: "2256_diamondsSavageDragonUnit_button_3",
		does: (by, battle) => battle.perform(by, { animation: SPECIAL + 2, length: 58, at: [17, 20, 25, 30, 35, 40, 45, 50],
			happens: () => strikeAround(battle, by, by.x, by.y, { radius: 10, most: 20, attack: by.kind.attack * 1.6, push: 3, shared: true }) }),
	}, {
		...caller("DIAMONDS SAVAGE DRAGGY", "2256_diamondsSavageDragonUnit_button_4", 2257, 1, MOST_MINIONS),
	}],
};

/** IsoUnit.attackSpecialStormTimed: every second drop falls on the target, the others anywhere */
function rain(by: Unit, battle: Battle) {
	const radius = by.kind.range * 1.5, middle = battle.target(by) ?? by, x = Math.round(middle.x), y = Math.round(middle.y);
	const near = (from: number) => Math.round(from + (battle.random() * 2 - 1) * radius);
	for (let i = 0; i < 20; i++) battle.later((i + 1) * 0.1, () => {
		const target = i % 2 ? null : battle.aim(by), place = target ?? { x: near(x), y: near(y) };
		battle.show("diamonds", place.x, place.y, 0.5);
		battle.later(0.2, () => strikeAround(battle, by, place.x, place.y, { radius: 0.75, most: 1, attack: by.kind.attack, push: 3 }));
	});
}

/** IsoWolfAncientDragonUnit */
const wolfDragon: Book = {
	cooldown: 24,
	skills: [{
		name: "BERSERK SEAL", image: "2344_wolfAncientDragonUnit_button_1",
		does: (by, battle) => battle.perform(by, { animation: SPECIAL, length: 30, at: [20], happens() {
			for (const one of battle.friends(by, by.x, by.y, by.kind.range, 100)) battle.conditions.add(one, "angry", by, 0, 1, 12);
		} }),
	}, {
		name: "X SCRATCH", image: "2344_wolfAncientDragonUnit_button_2", refusal: NO_TARGET, can: hasTarget,
		does: (by, battle) => battle.perform(by, { animation: SPECIAL + 1, length: 95, at: [39, 43, 46, 48, 51], happens() {
			const [dx, dy] = by.ahead;	// about where its claws are
			strikeAround(battle, by, by.x + dx * 2, by.y + dy * 2, { radius: by.kind.range * 1.2, most: 15, attack: by.kind.attack, push: 4, shared: true });
		} }),
	}, {
		name: "LUNATIC EXPLOSION", image: "2344_wolfAncientDragonUnit_button_3", refusal: NO_TARGET, can: hasTarget,
		does: (by, battle) => battle.perform(by, { animation: SPECIAL + 2, length: 108, at: [89], happens() {
			strikeAround(battle, by, by.x, by.y, { radius: by.kind.range, most: 15, attack: by.kind.attack * 4, push: 4, shared: true });
		} }),
	}, {
		...caller("WOLF ANCIENT DRAGGY", "2344_wolfAncientDragonUnit_button_4", 2345, 1, MOST_MINIONS),
	}],
};

// ---- the LIMIT of the dragons with a rider ----

const BEAMS = 50, BEAM = 0.1;	// how many, seconds between two

/** initLightingBeamsAttack, initHealingBeamsAttack: they go on after the animation. Without somebody in range they go anywhere. */
const beams = (projectile: string, animation: AnimationId, length: number, fps: number, at: number,
	find: (by: Unit, battle: Battle) => readonly Entity[], does: (by: Unit, to: Entity, battle: Battle) => void): Limit =>
	(by, battle, end) => battle.perform(by, { animation, length, fps, at: [at], happens() {
		for (let i = 0; i < BEAMS; i++) battle.later(i * BEAM, () => {
			if (i === BEAMS - 1) end();
			if (by.removed || by.life <= 0) return;
			const found = find(by, battle), to = found[Math.floor(battle.random() * found.length)], { range } = by.kind;
			const near = (from: number) => Math.round(from + (battle.random() * 2 - 1) * range);
			battle.throwTo(by, to?.x ?? near(by.x), to?.y ?? near(by.y), projectile, 0.25);
			if (to) does(by, to, battle);
		});
	} });

const lightning = beams("electricityRedBeam", SPECIAL + 4, 61, 24, 16,
	(by, battle) => battle.enemies(by, by.x, by.y, by.kind.range, 20).filter(({ kind }) => kind.unit), (by, to, battle) => battle.hit(by, to, by.kind.attack * 0.2));
const healing = beams("healingBeamGreen", SPECIAL + 3, 26, 30, 10,
	(by, battle) => battle.friends(by, by.x, by.y, by.kind.range, 100).filter(({ life, kind }) => life < kind.life), (by, to, battle) => battle.heal(to, by.kind.attack * 0.6));

/** initSmashAttack */
const smash = (length: number, fps: number, at: number): Limit => (by, battle, end) => battle.perform(by, { animation: SPECIAL + 3, length, fps, at: [at], end, happens() {
	for (const one of battle.enemies(by, by.x, by.y, 8, 20)) {
		if (!one.kind.unit) continue;
		battle.hit(by, one, by.kind.attack * 2);
		battle.conditions.throwAway(one, by, 8);
	}
} });

/** IsoSpecialUnit.initCombo, reduceCooldown: with one of each of these on the map it waits half as long. */
export const COMBOS: Readonly<Record<number, readonly number[]>> = { 2094: [2350, 2093] };

/** By kind. The dragons with a rider have the same skills and a LIMIT. */
const BOOKS: Readonly<Record<number, Book>> = {
	786: manticora, 2016: electricDragon, 2018: { ...electricDragon, limit: lightning }, 2094: colossus,
	2256: diamondDragon, 2258: { ...diamondDragon, limit: healing }, 2344: wolfDragon, 2346: { ...wolfDragon, limit: smash(78, 30, 28) },
	2370: darkDragon, 2375: { ...darkDragon, limit: smash(64, 24, 30) },
};

export class UnitSkills implements Skills {
	readonly all: readonly Skill[];
	readonly cooldown: number;
	readonly limit: { value: number; readonly full: number } | null;
	left = 0;
	#unit: Unit;
	readonly #canLimit: Book["canLimit"];
	readonly #limit: Book["limit"];
	#inLimit = false;
	#counted = -Infinity;

	private constructor(unit: Unit, { skills, cooldown, limit, canLimit, full = FULL }: Book) {
		this.#unit = unit;
		this.#limit = limit;
		this.#canLimit = canLimit;
		this.all = skills;
		this.cooldown = cooldown;
		this.limit = limit ? { value: 0, full } : null;
	}

	static of(unit: Unit): UnitSkills | null {
		const book = BOOKS[unit.kind.id] ?? bookOf(unit.kind.id);
		return book ? new UnitSkills(unit, book) : null;
	}

	/** The unit was another one for a while. */
	moveTo(unit: Unit) { this.#unit = unit; }

	update(seconds: number) { this.left = Math.max(0, this.left - seconds); }

	/** LimitDelegate.onDealedDamage. clock: seconds */
	did(damage: number, clock: number) {
		if (!this.limit || this.#inLimit || clock - this.#counted <= COUNT_AGAIN) return;
		this.#counted = clock;
		this.limit.value = Math.min(this.limit.value + damage, this.limit.full);
	}

	fill() { if (this.limit) this.limit.value = this.limit.full; }

	/** PortraitSpecialAttack.clickItem. Returns the words above the unit. */
	use(number: number | "limit", battle: Battle, isBusy: boolean): { readonly text: string; readonly refused: boolean } | null {
		if (number === "limit") {
			if (!this.limit || !this.#limit || this.limit.value < this.limit.full || isBusy) return null;
			if (this.#canLimit && !this.#canLimit.can(this.#unit, battle)) return { text: this.#canLimit.refusal, refused: true };
			this.limit.value = 0;
			this.#inLimit = true;
			this.#limit(this.#unit, battle, () => { this.#inLimit = false; });
			return null;
		}
		const skill = this.all[number];
		if (!skill) return null;
		if (skill.can && !skill.can(this.#unit, battle)) return { text: skill.refusal ?? NO_TARGET, refused: true };
		if (this.left > 0 || isBusy) return { text: NOT_READY, refused: true };
		this.left = this.cooldown;
		skill.does(this.#unit, battle);
		return { text: skill.name, refused: false };
	}
}

