// What some units do by themselves while they attack, also those of the enemy: IsoUnit.updateAttack, animationSpecialUnits and the
// delegates of the Flash client. The rules are in webclient/FIGHTS.md, with the list of the units that are not here yet.
import { autoOf } from "./autos.ts";
import { throwEgg } from "./skills.ts";
import type { Battle } from "./battle.ts";
import type { Entity, Unit } from "./units.ts";
import type { Sight } from "./types.ts";

const TICKS = 30, SPECIAL = 6;	// ANIMATION_ATTACKING_SPECIAL1

/** What a unit remembers. */
export class SpecialState {
	/** Ticks since the last change between normal and special attacks, only while it attacks */
	ticks = 0;
	/** Which one is next, or now if `active` */
	index = 0;
	active = false;
	/** It has begun something that is not over yet, or has done what it does only once in this phase. */
	busy = false;
	/** Attacks, or units it has called */
	count = 0;
	tile = "";
	/** src/game/autos.ts: attacks at every distance, and which of those that need time are ready */
	readonly counts = new Map<number, number>();
	readonly ready = new Map<number, boolean>();
}

export interface Special {
	/** Ticks of normal attacks before every special one, and how long that lasts. The animations are the special ones in this order. */
	readonly times?: { readonly every: readonly number[]; readonly lasts: readonly number[] };
	/** `state.busy` ends with the special attack. */
	readonly oncePerPhase?: boolean;
	/** Instead of a normal attack. number: of the special one, null: it is time for a normal one. Returns false for the normal one. */
	readonly attacks: (by: Unit, target: Entity, battle: Battle, state: SpecialState, number: number | null) => boolean;
	/** Another one than `state.index` */
	readonly choose?: (by: Unit, battle: Battle, index: number) => number;
	/** Once, when it is there. */
	readonly begins?: (by: Unit, battle: Battle) => void;
	readonly died?: (by: Unit, battle: Battle) => void;
	/** An egg instead of its body, from which it comes back */
	readonly leaves?: { readonly kind: number; readonly seconds: number };
	/** It walks to another tile. */
	readonly enters?: (by: Unit, battle: Battle) => void;
}

/** Attacks that last for a while begin only once. */
const once = (state: SpecialState, begin: () => void) => {
	if (state.busy) return;
	state.busy = true;
	begin();
};
const timed = (every: number, lasts: number, does: (by: Unit, target: Entity, battle: Battle) => void): Special => ({
	times: { every: [every], lasts: [lasts] },
	attacks(by, target, battle, _, number) {
		if (number === null) return false;
		does(by, target, battle);
		return true;
	},
});
const onTile = (battle: Battle, by: Unit, x: number, y: number) => battle.enemies(by, x, y, 0.75, 1)[0];

/** attackSpecialWhirlwind: at most four of those next to it, one on every tile */
function whirl(by: Unit, _: Entity, battle: Battle) {
	let hits = 0;
	for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
		const one = dx || dy ? onTile(battle, by, by.x + dx, by.y + dy) : undefined;
		if (!one || hits >= 4) continue;
		hits++;
		battle.hit(by, one, by.kind.attack);
	}
}

/** attackSpecialElephant */
const stamp = (delay: number) => (by: Unit, _: Entity, battle: Battle) => {
	const { x, y } = by;
	battle.later(delay / TICKS, () => {
		battle.show("wave", x, y, 2);
		for (const one of battle.enemies(by, x, y, 2, 20)) {
			if (!one.kind.unit) continue;
			battle.conditions.stun(one, by, 4);
			battle.hit(by, one, by.kind.attack / 2);
		}
	});
};

/** attackSpecialKing and attackSpecialStream: fire on some tiles in front of it, one after the other */
const flames = (tiles: number) => (by: Unit, _: Entity, battle: Battle) => {
	const [dx, dy] = by.ahead, x = Math.round(by.x), y = Math.round(by.y);
	for (let i = 1; i <= tiles; i++) battle.later((i - 1) / 3, () => {
		battle.show("fire", x + dx * i, y + dy * i, 0.5);
		battle.later(0.5, () => {
			const one = onTile(battle, by, x + dx * i, y + dy * i);
			if (one) battle.hit(by, one, by.kind.attack);
		});
	});
};

const strikeAll = (hurt: readonly Entity[], battle: Battle, by: Unit, attack: number, push: () => number) => {
	for (const one of hurt) {
		battle.hit(by, one, attack);
		battle.conditions.throwAway(one, by, push());
	}
};
/** Everybody on 5 x 5 tiles */
const square = (battle: Battle, by: Unit) =>
	battle.enemies(by, by.x, by.y, 3, 100).filter(({ x, y }) => Math.abs(x - by.x) <= 2.5 && Math.abs(y - by.y) <= 2.5);

const canBeEaten = (one: Entity, battle: Battle) => one.kind.life <= 350 && battle.conditions.canBePulled(one);

const redDragon: Special = {
	times: { every: [90, 90], lasts: [20, 60] },
	choose: (by, battle, index) => index === 0 && !battle.enemies(by, by.x, by.y, by.kind.range, 4).some(({ kind }) => kind.unit) ? 1 : index,
	attacks(by, _, battle, state, number) {
		if (number === null) return false;
		if (number === 0) strikeAll(battle.enemies(by, by.x, by.y, by.kind.range, 4), battle, by, by.kind.attack / 2, () => 2);
		else if (state.count < 3) {	// in its whole life: the original counts the dead ones too
			state.count++;
			throwEgg(battle, by, 638);
		}
		return true;
	},
};

const MOST_CONVERTED = 4;	// Config.MONK_CONVERSION_LIMIT

/** ClericMonkDelegate */
const monk: Special = {
	attacks(by, target, battle, state) {
		if (state.count >= MOST_CONVERTED || !battle.turn(target, by, null)) return false;
		state.count++;
		battle.show("magic5", target.x, target.y, 1);
		return true;
	},
};

const redWizard = timed(140, 100, (by, target, battle) => {
	const { x, y } = target;
	battle.show("flames", x, y, 1);
	battle.later(0.7, () => {
		const one = onTile(battle, by, x, y);
		if (!one) return;
		battle.hit(by, one, by.kind.attack * 1.5);
		battle.conditions.add(one, "burning", by, 10, 2, 1);
	});
});

const wingedKnight: Special = {
	times: { every: [105], lasts: [35] },
	attacks(by, _, battle, state, number) {
		if (number === null) return false;
		if (!state.busy) strikeAll(square(battle, by).filter(({ x, y }) => Math.round(x) !== Math.round(by.x) || Math.round(y) !== Math.round(by.y)),
			battle, by, by.kind.attack, () => 2 + battle.random() * 4);
		state.busy = !state.busy;
		return true;
	},
};

const SECONDS_WHIRLPOOL = 20;
const waterWizard: Special = {
	times: { every: [105], lasts: [35] },
	attacks(by, _, battle, state, number) {
		if (number === null) return false;
		once(state, () => {
			const whirlpool = battle.summon(by, 728, by.x, by.y);
			battle.later(SECONDS_WHIRLPOOL, () => {
				state.busy = false;
				if (whirlpool) battle.dismiss(whirlpool);
			});
			if (!whirlpool) state.busy = false;
		});
		return true;
	},
};

const small = (battle: Battle, by: Unit) => battle.enemies(by, by.x, by.y, 3, 8).filter(({ kind }) => kind.unit && kind.population < 6);
const whirlpool: Special = {
	attacks(by, _, battle) {
		for (const one of small(battle, by)) {
			battle.conditions.throwAway(one, by, 2);
			battle.hit(by, one, by.kind.attack);
		}
		return true;
	},
	enters(by, battle) {
		for (const one of small(battle, by)) {
			battle.conditions.stun(one, by, 6);
			battle.hit(by, one, Math.floor(by.kind.attack / 3));
		}
	},
};

const antimatterWizard: Special = {
	times: { every: [350], lasts: [180] },
	attacks(by, target, battle, state, number) {
		if (state.busy) return true;
		if (number === null) return false;
		once(state, () => {
			const x = Math.round(target.x), y = Math.round(target.y);
			battle.show("hole", x, y, 2);
			battle.later(4, () => { state.busy = false; });
			const eaten = battle.enemies(by, x, y, 6, 100).filter(one => canBeEaten(one, battle)).slice(0, 8);
			for (const one of eaten) battle.conditions.pull(one as Unit, x, y, 2 + battle.random() * 2, unit => battle.kill(by, unit));
		});
		return true;
	},
};

const fireLizard: Special = {
	oncePerPhase: true,
	times: { every: [105, 105, 105], lasts: [45, 70, 39] },
	attacks(by, target, battle, state, number) {
		if (number === null) return false;
		once(state, () => {
			if (number === 0) battle.conditions.add(target, "burning", by, by.kind.attack, 5, 0.8);
			else if (number === 1) {
				const eaten = battle.enemies(by, by.x, by.y, 4, 100).find(one => canBeEaten(one, battle)) as Unit | undefined;
				if (eaten) battle.conditions.pull(eaten, by.x, by.y, 2, unit => battle.kill(by, unit));
			} else {
				const [dx, dy] = by.ahead, begin = Math.atan2(dy, dx);
				for (let i = 1; i <= 16; i++) battle.later(i / TICKS, () => {	// the tail goes around once
					const angle = begin + i * Math.PI / 8;
					for (let far = 0; far < 3; far++) {
						const one = onTile(battle, by, by.x + Math.cos(angle) * far, by.y + Math.sin(angle) * far);
						if (!one) continue;
						battle.hit(by, one, by.kind.attack);
						battle.conditions.throwAway(one, by, Math.floor(battle.random() * 3 + 2));
					}
				});
			}
		});
		return true;
	},
};

const dragonRider: Special = {
	attacks(by, _, battle, state) {
		if (state.count++ < 4) return false;
		state.count = 0;
		battle.perform(by, { animation: SPECIAL, length: 34, at: [1], happens: () =>
			strikeAll(battle.enemies(by, by.x, by.y, 2, 20), battle, by, by.kind.attack / 2, () => 3) });
		return true;
	},
};

const greenPhoenix: Special = {
	attacks(by, _, battle, state) {
		if (++state.count % 11) return false;
		battle.perform(by, { animation: SPECIAL, length: 60, at: [1, 12, 24, 36, 48, 60], happens: () =>
			strikeAll(square(battle, by), battle, by, by.kind.attack / 1.4, () => 3) });
		return true;
	},
	died(by, battle) {
		battle.later(35 / TICKS, () => {
			battle.show("explosion", by.x, by.y, 2);
			strikeAll(square(battle, by), battle, by, by.kind.attack * 2, () => 6);
		});
	},
};

/** Something that hits who stands exactly there. ticks: until it is on the ground */
function falls(battle: Battle, by: Unit, sight: Sight, x: number, y: number, ticks: number, attack: number) {
	battle.show(sight, x, y, 1);
	battle.later(ticks / TICKS, () => {
		const one = onTile(battle, by, x, y);
		if (one) battle.hit(by, one, attack);
	});
}

/** attackSpecialArrowStorm: on ten different tiles around the target, who stands exactly there is hit */
const storm = (sight: Sight, ticks: number) => (by: Unit, target: Entity, battle: Battle) => {
	const near = (from: number) => Math.round(from) - 2 + Math.round(battle.random() * 4), tiles = new Map<string, readonly [number, number]>();
	for (let tries = 0; tiles.size < 10 && tries < 1000; tries++) {
		const x = near(target.x), y = near(target.y);
		tiles.set(`${x} ${y}`, [x, y]);
	}
	for (const [x, y] of tiles.values()) battle.later((20 + Math.round(battle.random() * 10)) / TICKS, () => falls(battle, by, sight, x, y, ticks, by.kind.attack));
};

const boulders = storm("boulder", 15);
const CRACKS = 2;	// MerlinEarthDelegate.CRACKS_LIMIT, in its whole life
/** MerlinEarthDelegate: a crack in the ground that swallows small units, later only boulders */
const earthWizard: Special = {
	times: { every: [140, 140], lasts: [100, 100] },
	oncePerPhase: true,
	attacks(by, target, battle, state, number) {
		if (number === null) return false;
		once(state, () => {
			if (number !== 0 || !target.kind.unit || state.count >= CRACKS) return boulders(by, target, battle);
			state.count++;
			const { x, y } = target;
			battle.show("crack", x, y, 2.5);
			battle.later(10 / TICKS, () => {	// SpellCrack.doAttack always looks on the side of the enemy, also if the enemy does it
				const near = by.enemy ? [by, ...battle.friends(by, x, y, 3, 25)].filter(one => Math.hypot(one.x - x, one.y - y) <= 3) : battle.enemies(by, x, y, 3, 25);
				for (const one of near) if (one.kind.unit && !one.kind.boss && one.kind.life < 500) battle.kill(by, one);
			});
		});
		return true;
	},
};

/** SnakeDelegate: eats up to five units, one after the other */
const MEALS = 5, MEAL = 0.9;	// seconds
const viper: Special = {
	times: { every: [360], lasts: [360] },
	attacks(by, _, battle, state, number) {
		if (number === null) return false;
		state.ticks = Infinity;	// it counts from the beginning of the meal, not from its end
		battle.perform(by, { animation: SPECIAL, length: 22, at: [], happens() {}, seconds: MEAL * (MEALS + 1) });
		for (let i = 1; i <= MEALS; i++) battle.later(MEAL * i, () => {
			if (by.removed || by.life <= 0) return;
			const [one] = battle.enemies(by, by.x, by.y, 10, 1);
			if (!one || !canBeEaten(one, battle)) return battle.show("tail", by.x - 5 + battle.random() * 10, by.y - 5 + battle.random() * 10, 1);
			battle.show("tail", one.x, one.y, 1);
			battle.conditions.pull(one as Unit, by.x, by.y, 1, unit => battle.kill(by, unit));
		});
		return true;
	},
};

/** GolemBigDelegate with multip 2: the ground shakes, stones fall in front of it, it calls nine small ones */
const GOLEM = 100, SMALL_GOLEM = 537;	// DAMAGE_SPECIAL_GOLEM * 2
const goldenGolem: Special = {
	times: { every: [300, 300, 300], lasts: [40, 40, 40] },
	attacks(by, _, battle, state, number) {
		if (number === null) return false;
		const x = Math.round(by.x), y = Math.round(by.y), [aheadX, aheadY] = by.ahead;
		if (number === 0) {	// not those in a straight line with it
			for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
				const one = dx && dy ? onTile(battle, by, x + dx, y + dy) : undefined;
				if (!one) continue;
				battle.hit(by, one, GOLEM);
				battle.conditions.throwAway(one, by, 4);
			}
		} else if (number === 1) {
			const [dx, dy] = aheadY < 0 ? [0, -1] : aheadX ? [aheadX, 0] : [0, 1], middleX = x + dx * 4, middleY = y + dy * 4;
			for (let atY = middleY - 6; atY < middleY + 6; atY++) for (let atX = middleX - 6; atX < middleX + 6; atX++) {
				const chance = battle.random();
				if (chance < 0.5) battle.later((60 + chance * 120) / TICKS, () => falls(battle, by, "stone", atX, atY, 30, GOLEM));
			}
		} else {
			for (let dy = -4; dy <= 4; dy += 4) for (let dx = -4; dx <= 4; dx += 4) battle.summon(by, SMALL_GOLEM, x + dx, y + dy);
		}
		return true;
	},
};

/** GolemDelegate: at most four of those diagonally next to it */
const smallGolem = timed(140, 35, (by, _, battle) => {
	for (let dy = -1; dy <= 1; dy += 2) for (let dx = -1; dx <= 1; dx += 2) {
		const one = onTile(battle, by, Math.round(by.x) + dx, Math.round(by.y) + dy);
		if (!one) continue;
		battle.hit(by, one, by.kind.attack);
		battle.conditions.throwAway(one, by, 2);
	}
});

/** attackSpecialHighElf: two copies of itself that do not make more of them */
const COPIES = 2, COPY = 21;	// seconds, with the one in which they fade away
const doubles = (lasts: number): Special => ({
	times: { every: [210], lasts: [lasts] },
	attacks(by, _, battle, state, number) {
		if (number === null || by.copy) return false;
		once(state, () => {
			for (let i = 0; i < COPIES; i++) {
				const copy = battle.summon(by, by.kind.id, by.x + i, by.y + 1 - i);
				if (!copy) continue;
				copy.copy = true;
				battle.later(COPY, () => battle.dismiss(copy));
			}
			battle.later(COPY, () => { state.busy = false; });
		});
		return false;
	},
});

/** The animation is special, the attack is not. */
const looks = (every: number, lasts: number): Special => ({ times: { every: [every], lasts: [lasts] }, attacks: () => false });
const both = (by: Unit, target: Entity, battle: Battle) => {
	stamp(25)(by, target, battle);
	whirl(by, target, battle);
};

const OF: Readonly<Record<number, Special>> = {
	533: timed(60, 60, whirl), 629: timed(120, 60, whirl), 632: timed(120, 30, whirl), 645: timed(105, 70, whirl), 674: timed(105, 70, whirl),
	648: timed(105, 70, both), 677: timed(105, 70, both), 644: timed(105, 70, stamp(25)), 673: timed(105, 70, stamp(25)),
	603: timed(105, 70, stamp(15)), 643: timed(105, 70, stamp(15)), 647: timed(105, 70, flames(4)), 676: timed(105, 70, flames(4)),
	618: timed(60, 60, flames(5)), 534: timed(60, 60, flames(4)), 608: looks(120, 30), 609: looks(120, 30), 610: looks(120, 30),
	649: redDragon, 671: redDragon, 652: redWizard, 691: redWizard, 662: wingedKnight, 722: fireLizard, 727: waterWizard, 728: whirlpool,
	569: monk, 646: timed(100, 60, storm("fireArrow", 20)), 675: timed(100, 60, storm("fireArrow", 20)), 683: earthWizard, 690: earthWizard,
	537: smallGolem, 641: goldenGolem, 665: goldenGolem, 653: viper, 668: viper, 612: doubles(30), 670: doubles(30), 557: doubles(70),
	771: antimatterWizard, 824: dragonRider, 856: greenPhoenix,
};

export const specialOf = (kind: number): Special | null => OF[kind] ?? autoOf(kind);

/** Time goes on while it attacks. Returns the number of the special attack now, null: normal ones. IsoUnit.animationSpecialUnits */
export function passTime(special: Special, state: SpecialState, seconds: number, by: Unit, battle: Battle): number | null {
	const { times } = special;
	if (!times) return null;
	state.ticks += seconds * TICKS;
	if (!state.active && state.ticks > times.every[state.index]!) {
		state.ticks = 0;
		state.index = special.choose?.(by, battle, state.index) ?? state.index;
		state.active = true;
	} else if (state.active && state.ticks > times.lasts[state.index]!) {
		state.ticks = 0;
		state.active = false;
		state.index = (state.index + 1) % times.every.length;
		if (special.oncePerPhase) state.busy = false;
	}
	return state.active ? state.index : null;
}
