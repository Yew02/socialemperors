// The spells of the spellbook: core/magic of the Flash client, see webclient/FIGHTS.md. They can be cast anywhere.
import { Unit } from "./units.ts";
import type { Battle } from "./battle.ts";
import type { Power } from "./powers.ts";
import type { Entity } from "./units.ts";
import type { Kind, Sight, SpellRank } from "./types.ts";

const TICK = 1 / 30;
const FPS = 24;	// of the animations
const MOST = 1000, MOST_CHANGED = 20;	// units
const AREAS = [5, 7, 9];

interface Cast {
	readonly battle: Battle;
	/** Nobody on the map */
	readonly by: Unit;
	readonly x: number;
	readonly y: number;
	/** Tiles in a line */
	readonly area: number;
	/** 0 to 2 */
	readonly level: number;
	readonly does: SpellRank;
}
interface Effect { readonly ranks: readonly SpellRank[]; readonly cast: (now: Cast) => void }

const ranks = (more: (level: number) => Omit<SpellRank, "area"> = () => ({})) => AREAS.map((area, level) => ({ area, ...more(level) }));

const covers = ({ x, y, kind: { unit, width, height } }: Entity, atX: number, atY: number) => unit
	? Math.round(x) === atX && Math.round(y) === atY
	: atX <= x && atX > x - width && atY <= y && atY > y - height;
/** The enemies on a tile. Large buildings are only known by their front corner. */
const on = ({ battle, by }: Cast, x: number, y: number) => battle.enemies(by, x, y, 15, MOST).filter(one => covers(one, x, y));

function eachTile({ x, y, area }: Cast, does: (x: number, y: number) => void) {
	const half = Math.floor(area / 2);
	for (let dy = -half; dy <= half; dy++) for (let dx = -half; dx <= half; dx++) does(x + dx, y + dy);
}

function show({ battle, x, y }: Cast, sight: Sight, size: number, frame: number, happens: () => void, seconds?: number) {
	battle.show(sight, x, y, size, seconds);
	battle.later(frame / FPS, happens);
}

/** SpellFireRain */
function fire(now: Cast) {
	const { battle, by, x, y, area, does } = now, half = Math.floor(area / 2), somewhere = () => Math.floor(battle.random() * area) - half;
	for (let i = 0; i < 30; i++) battle.later(i * 3 * TICK, () => {
		const targets = i % 3 ? [] : battle.enemies(by, x, y, area / 2, MOST), target = targets[Math.floor(battle.random() * targets.length)];
		const place = target ? { x: Math.round(target.x), y: Math.round(target.y) } : { x: x + somewhere(), y: y + somewhere() };
		show({ ...now, ...place }, "spellFire", 1, 10, () => { 
			for (const one of on(now, place.x, place.y)) {
				battle.hit(by, one, does.damage!);
				battle.conditions.add(one, "burning", by, does.damage! / 10, does.burns! / (does.damage! / 10), 1);
			}
		});
	});
}

/** SpellStoneRain: made for buildings, units only fall down. */
function stones(now: Cast) {
	const { battle, by, does } = now;
	const hit = new Set<Entity>();	// one with many tiles is not hit by every stone
	eachTile(now, (x, y) => battle.later(battle.random() * 100 * TICK, () => show({ ...now, x, y }, "spellStone", 1, 18, () => {
		for (const one of on(now, x, y)) {
			if (one.kind.spared || hit.has(one)) continue;
			hit.add(one);
			battle.hit(by, one, one.kind.unit ? does.damage! / 10 : does.damage!);
			if (one.kind.unit) battle.conditions.stun(one, by, Infinity);
		}
	})));
}

/** SpellIceBall */
function ice(now: Cast) {
	const { battle, by, does } = now;
	eachTile(now, (x, y) => battle.later(battle.random() * 60 * TICK, () => show({ ...now, x, y }, "spellFrozen", 1, 1, () => {
		for (const one of on(now, x, y)) if (one.kind.unit && !one.kind.spared) battle.conditions.add(one, "frozen", by, 0, 1, does.freezes!);
	})));
}

/** SpellHealingRain */
function rain(now: Cast) {
	const { battle, by, x, y, area, does: { heals = 0, healsMore = 0 } } = now;
	for (const friend of battle.friends(by, x, y, area / 2, MOST)) battle.later(battle.random() * 30 * TICK, () => {
		show({ ...now, x: friend.x, y: friend.y }, "spellHeal", 1, 30, () => {
			battle.heal(friend, heals);
			for (let second = 1; second <= healsMore / 20; second++) battle.later(second, () => battle.heal(friend, 20));
		});
	});
}

/** SpellSummonGolem, SpellSummonYeti, SpellSummonDragon */
const LIFE = [4000, 5000, 7000];
const summon = (kinds: readonly number[], lasts: readonly number[] = []): Effect => ({
	ranks: LIFE.map((life, level) => ({ area: null, life, ...(lasts[level] && { seconds: lasts[level] }) })),
	cast(now) {
		const { battle, by, x, y, does: { life, seconds } } = now;
		show(now, "spellSummon", 1, 57, () => {
			const kind = kinds[Math.floor(battle.random() * kinds.length)]!, unit = battle.summon(by, kind, x, y, life);
			if (unit && seconds) battle.later(seconds, () => battle.dismiss(unit));
		});
	},
});

const swallowed = ({ battle, by, x, y, area }: Cast) => battle.enemies(by, x, y, Math.ceil(area / 2), MOST).filter(({ kind }) => !kind.spared);
const SHRINKS = 0.5;
/** taken: those who are on the way already */
function swallow(now: Cast, taken = new Set<Entity>()) {
	const { battle, by, x, y } = now;
	for (const one of swallowed(now)) {
		if (taken.has(one)) continue;
		taken.add(one);
		if (one instanceof Unit && battle.conditions.canBePulled(one)) battle.conditions.pull(one, x, y, SHRINKS, () => battle.kill(by, one));
		else battle.kill(by, one);
	}
}

/** SpellPoison */
function poison(now: Cast) {
	const { battle, by, x, y, area, does } = now;
	show(now, "spellPoison", 3, 17, () => {
		for (const one of battle.enemies(by, x, y, area, MOST)) if (one.kind.unit && !one.kind.boss) battle.conditions.poison(one, by, does.damage!, does.times!, does.infects!);
	});
}

/** SpellAlterState: some own units are different for a while. */
const change = (sight: Sight, seconds: readonly number[], power: Power, most = MOST_CHANGED): Effect => ({
	ranks: ranks(level => ({ seconds: seconds[level]! })),
	cast(now) {
		const { battle, by, x, y, area, does } = now;
		show(now, sight, area / 3, 10, () => { for (const one of battle.friends(by, x, y, area, most)) battle.empower(one, power, does.seconds!); });
	},
});

/** By the number of the spell */
const SPELLS: Readonly<Record<number, Effect>> = {
	2: { ranks: ranks(level => ({ damage: [150, 200, 250][level]!, burns: [30, 80, 150][level]! })), cast: fire },
	3: { ranks: ranks(level => ({ damage: [800, 1000, 1500][level]! })), cast: stones },
	4: { ranks: ranks(level => ({ freezes: [15, 20, 30][level]! })), cast: ice },
	5: { ranks: ranks(level => ({ heals: 100, ...(level && { healsMore: level * 100 }) })), cast: rain },
	6: summon([630]),
	7: { ranks: ranks(), cast: now => show(now, "crack", now.area / 2, 18, () => swallow(now)) },
	8: { ranks: ranks(level => ({ damage: [15, 20, 25][level]!, times: [5, 7, 10][level]!, infects: level })), cast: poison },
	9: {
		ranks: ranks(level => ({ seconds: [20, 30, 40][level]!, less: [30, 45, 60][level]! })),
		cast({ battle, x, y, area, does: { seconds = 0, less = 0 } }) {
			battle.show("spellShield", x, y, area / 3, seconds);
			battle.shield(x, y, area, 1 - less / 100, seconds);
		},
	},
	10: summon([631]),
	11: change("spellEnlarge", [30, 45, 60], { size: 2, attack: 1.5 }, MOST),
	12: summon([862, 853, 875, 891, 846], [30, 60]),
	13: {
		ranks: ranks(),
		cast(now) {
			const { battle, by, x, y, area } = now;
			show(now, "spellPower", area / 3, 10, () => {
				const able = battle.friends(by, x, y, Math.ceil(area / 2), MOST).filter(one => one instanceof Unit && one.skills?.limit);
				for (const one of able.slice(0, MOST_CHANGED)) battle.fill(one);
			});
		},
	},
	14: change("spellPower", [15, 30, 45], { speed: 2 }),
	15: change("spellPower", [15, 30, 45], { range: 2 }),
	16: {
		ranks: ranks(level => ({ seconds: [15, 20, 30][level]! })),
		cast(now) {
			const seconds = now.does.seconds!, taken = new Set<Entity>();
			now.battle.show("spellHole", now.x, now.y, now.area / 4, seconds);
			for (let second = 1; second < seconds; second++) now.battle.later(second, () => swallow(now, taken));
		},
	},
};

/** What the three stars of a spell are for */
export const ranksOf = (spell: number): readonly SpellRank[] => SPELLS[spell]?.ranks ?? [];

/** MagicManager.getSpellLevel. `steps`: how often it has to be used */
export const levelOf = (uses: number, steps: readonly number[]) => steps.filter(step => uses >= step).length;

const CASTER: Kind = {
	id: 0, name: "", image: "", unit: false, width: 1, height: 1, orientations: 1, velocity: 0, life: 1, attack: 0, defense: 0, range: 1, interval: 1, fights: null, siege: false,
	freezes: 0, population: 0, boss: false, projectile: null, summons: [], sell: null, collect: null, accepts: null, trains: null, upgrade: null, worker: false, animal: false,
	home: false, harvest: false, window: null,
};

export function cast(spell: number, level: number, x: number, y: number, battle: Battle) {
	const effect = SPELLS[spell], does = effect?.ranks[level];
	if (!effect || !does) return;
	const by = new Unit(0, CASTER, { kind: 0, x, y, orientation: 0, ready: null, own: true, enemy: false, activity: null }, false);
	by.removed = true;	// nobody can fight back
	effect.cast({ battle, by, x, y, area: does.area ?? 1, level, does });
}
