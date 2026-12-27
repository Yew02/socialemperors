// The special attacks that webclient/convert/skills.py has read from the code of the Flash client. Here their steps are done.
// src/game/skills.ts has the ones written by hand, they come first.
import original from "./original/skills.json" with { type: "json" };
import { throwEgg } from "./skills.ts";
import type { Battle } from "./battle.ts";
import type { Power } from "./powers.ts";
import type { Book, Skill } from "./skills.ts";
import type { AnimationId, Ailment, Sight } from "./types.ts";
import { Unit } from "./units.ts";
import type { Entity } from "./units.ts";

/** Times the attack or the range of the unit. shared: all that are hit together get it once. */
type Amount = number | { readonly attack?: number; readonly range?: number; readonly plain?: number; readonly plus?: number; readonly shared?: boolean };
interface Place { readonly of: "self" | "aim" | "one" | "land"; readonly dx?: number; readonly dy?: number; readonly ahead?: number }
type Test = "aim" | "unit" | "boss" | {
	readonly all?: readonly Test[]; readonly any?: readonly Test[]; readonly not?: Test;
	readonly near?: Amount; readonly within?: Amount; readonly minions?: number; readonly chance?: number;
	readonly life?: Amount; readonly size?: Amount; readonly population?: number;
	/** The place so many tiles in front of it is free. */
	readonly free?: Amount;
	readonly dragon?: boolean; readonly walks?: boolean;
	/** Somebody of `near: self` */
	readonly some?: Step;
	readonly aim?: { readonly life?: Amount; readonly size?: Amount };
};
/** Every step has one of these. The others say more about it. */
export interface Step {
	readonly act?: { readonly animation: number; readonly at: readonly number[]; readonly length: number; readonly fps?: number; readonly seconds?: number;
		readonly moves?: boolean; readonly does?: Steps; readonly each?: readonly Steps[]; readonly end?: Steps };
	readonly near?: "aim" | Place;
	readonly line?: number;
	readonly hit?: Amount; readonly fly?: Amount; readonly pull?: number; readonly stun?: number; readonly heal?: Amount; readonly kill?: boolean; readonly dismiss?: boolean; readonly leave?: boolean;
	readonly power?: Power; readonly lure?: boolean;
	/** Flies so many tiles, `back`: and back. `does`: around it on every tile */
	readonly dash?: Amount; readonly back?: boolean;
	/** Fights for the other side for so many seconds. */
	readonly turn?: number;
	/** Is another kind for `seconds`, "aim": the one of its target */
	readonly become?: number | "aim";
	readonly ail?: string;
	readonly if?: Test;
	readonly later?: number;
	readonly egg?: number; readonly call?: number;
	readonly shoot?: string; readonly beams?: string;
	readonly show?: number; readonly storm?: number; readonly drops?: number;
	readonly "one of"?: readonly { readonly weight: number; readonly does: Steps }[];

	readonly does?: Steps; readonly then?: Steps; readonly else?: Steps;
	readonly radius?: Amount; readonly most?: number; readonly units?: boolean; readonly friends?: boolean; readonly myself?: boolean; readonly bosses?: boolean;
	readonly tests?: readonly Test[]; readonly all?: number;
	readonly attack?: Amount; readonly times?: number; readonly every?: number; readonly spreads?: number;
	readonly self?: boolean; readonly count?: number; readonly upTo?: number; readonly lasts?: number; readonly at?: string; readonly anyway?: boolean;
	readonly on?: Place; readonly delay?: number | readonly number[]; readonly falls?: number; readonly seconds?: number; readonly ticks?: readonly number[]; readonly heals?: boolean;
}
export type Steps = readonly Step[];
interface Recipe {
	readonly skills: readonly { readonly name: string; readonly image: string; readonly refusal?: string; readonly cooldown: number; readonly can?: Test; readonly does?: Steps }[];
	readonly limit?: Steps;
	readonly full?: number;
	readonly limitIf?: { readonly can: Test; readonly refusal: string };
}

const { kinds, books } = original as unknown as { readonly kinds: Readonly<Record<string, number>>; readonly books: readonly Recipe[] };

const TICKS = 30, TILE = 0.75;	// radius of what hits one tile
const BEAMS = { hurt: 0.2, heal: 0.6, most: [20, 100] } as const;	// LimitDelegate, times the attack
const THROW = 3;	// tiles, for those it calls
const BESIDE = 5;	// tiles
const DASH = 0.1;	// seconds for a tile
const MISSING = "Not converted yet";

/** Who and what a step is about */
interface Now {
	readonly by: Unit;
	readonly battle: Battle;
	readonly one: Entity | null;
	/** How many are hit together */
	readonly count: number;
	readonly land?: { readonly x: number; readonly y: number };
}

function much(now: Now, amount: Amount): number {
	if (typeof amount === "number") return amount;
	const { attack, range, plain, plus = 0, shared } = amount, { kind } = now.by;
	return ((attack !== undefined ? attack * kind.attack : range !== undefined ? range * kind.range : plain ?? 0) + plus) / (shared ? now.count : 1);
}

const between = (battle: Battle, value: number | readonly number[]) => typeof value === "number" ? value : value[0]! + battle.random() * (value[1]! - value[0]!);
const isClose = (a: Entity, b: Entity, far: number) => Math.hypot(a.x - b.x, a.y - b.y) <= far;

export function holds(test: Test, now: Now): boolean {
	const { by, battle, one } = now, aim = battle.aim(by), about = one ?? aim;
	if (test === "aim") return aim !== null;
	if (test === "unit") return !about || about.kind.unit;
	if (test === "boss") return about?.kind.boss ?? false;
	const checks: boolean[] = [];
	if (test.all) checks.push(test.all.every(each => holds(each, now)));
	if (test.any) checks.push(test.any.some(each => holds(each, now)));
	if (test.not) checks.push(!holds(test.not, now));
	if (test.near !== undefined) checks.push(aim !== null && isClose(by, aim, much(now, test.near)));
	if (test.within !== undefined) checks.push(about !== null && isClose(by, about, much(now, test.within)));
	if (test.minions !== undefined) checks.push(battle.summoned(by, null) < test.minions);
	if (test.chance !== undefined) checks.push(battle.random() < test.chance);
	if (test.life !== undefined) checks.push(about !== null && about.life <= much(now, test.life));
	if (test.size !== undefined) checks.push(about !== null && about.kind.life <= much(now, test.size));
	if (test.population !== undefined) checks.push(about !== null && about.kind.population <= test.population);
	if (test.free !== undefined) {
		const { x, y } = placeOf(now, { of: "self", ahead: much(now, test.free) });
		checks.push(battle.hasRoom(by, Math.round(x), Math.round(y)));
	}
	if (test.dragon) checks.push(about?.kind.dragon ?? false);
	if (test.walks) checks.push(by.walking);
	if (test.some) checks.push(group(now, test.some, by).length > 0);
	if (test.aim) checks.push(aim !== null && holds(test.aim, { ...now, one: aim }));
	return checks.length > 0 && checks.every(Boolean);
}

function placeOf(now: Now, { of, dx = 0, dy = 0, ahead = 0 }: Place) {
	const { by, battle, one, land } = now, from = of === "land" ? land : of === "one" ? one : of === "aim" ? battle.aim(by) : by, [x, y] = by.ahead;
	return { x: (from ?? by).x + dx + x * ahead, y: (from ?? by).y + dy + y * ahead };
}

const canAct = ({ by }: Now) => !by.removed && by.life > 0;

function group(now: Now, step: Step, middle: { readonly x: number; readonly y: number }) {
	const { by, battle } = now, { radius = 0, most = 100, units, friends, myself, bosses, tests = [] } = step;
	const found = battle[friends ? "friends" : "enemies"](by, middle.x, middle.y, Math.max(much(now, radius), TILE), most);
	return [...found, ...myself ? [by] : []].filter(one => (!units || one.kind.unit) && (bosses !== false || !one.kind.boss) && tests.every(test => holds(test, { ...now, one })));
}

function toAll(now: Now, all: readonly Entity[], does: Steps) {
	for (const one of all) run(does, { ...now, one, count: all.length });
}

/** Something from above hits who is on this tile then. */
function fall(now: Now, sight: number, { x, y }: { readonly x: number; readonly y: number }, falls: number, does: Steps) {
	const { by, battle } = now;
	battle.show(`magic${sight}` as Sight, x, y, 1);
	battle.later(falls, () => {
		const one = battle.enemies(by, x, y, TILE, 1)[0];
		if (one) run(does, { ...now, one, count: 1, land: { x, y } });
	});
}

function anywhere(now: Now, middle: { readonly x: number; readonly y: number }, radius: number) {
	const near = (from: number) => Math.round(from + (now.battle.random() * 2 - 1) * radius);
	return { x: near(middle.x), y: near(middle.y) };
}

function beams(now: Now, projectile: string, { count = 0, every = 0, seconds = 0, heals }: Step) {
	const { by, battle } = now, { range, attack } = by.kind;
	for (let i = 0; i < count; i++) battle.later(i * every, () => {
		if (!canAct(now)) return;
		const found = heals ? battle.friends(by, by.x, by.y, range, BEAMS.most[1]).filter(({ life, kind }) => life < kind.life)
			: battle.enemies(by, by.x, by.y, range, BEAMS.most[0]).filter(({ kind }) => kind.unit);
		const to = found[Math.floor(battle.random() * found.length)], { x, y } = to ?? anywhere(now, by, range);
		battle.throwTo(by, x, y, projectile, seconds);
		if (to && heals) battle.heal(to, attack * BEAMS.heal);
		else if (to) battle.hit(by, to, attack * BEAMS.hurt);
	});
}

function dash(now: Now, tiles: number, { back, does = [] }: Step) {
	const { by, battle } = now, { x: x0, y: y0 } = by, { x, y } = placeOf(now, { of: "self", ahead: tiles }), seconds = tiles * DASH;
	if (!battle.hasRoom(by, Math.round(x), Math.round(y))) return;
	for (let i = 1; i <= tiles * (back ? 2 : 1); i++) battle.later(i * DASH, () => { if (canAct(now)) run(does, now); });
	battle.conditions.pull(by, Math.round(x), Math.round(y), seconds, () => { if (back) battle.conditions.pull(by, x0, y0, seconds, () => {}); });
}

function ail(now: Now, unit: Entity, step: Step) {
	const { by, battle } = now, { ail: ailment, attack = 0, times = 1, every = 1, spreads, then } = step;
	battle.conditions.add(unit, ailment as Ailment, by, much(now, attack), times, every, spreads);
	if (then) battle.later(times * every, () => { if (!unit.removed && unit.life > 0) run(then, { ...now, one: unit }); });
}

export function run(steps: Steps, now: Now): void { for (const step of steps) one(step, now); }

function one(step: Step, now: Now): void {
	const { by, battle } = now, { does = [], then } = step, whom = now.one ?? battle.aim(by);
	if (step.act) {
		const { animation, does: always = [], each, end, moves, ...rest } = step.act;
		let next = 0;
		battle.perform(by, { ...rest, animation: animation as AnimationId, ...moves ? { moves } : {}, happens: () => run(each ? each[next++ % each.length]! : always, now),
			...end ? { end: () => run(end, now) } : {} });
	} else if (step.near === "aim") {
		const aim = battle.aim(by);
		if (aim) toAll(now, [aim], does);
	} else if (step.near) toAll(now, group(now, step, placeOf(now, step.near)), does);
	else if (step.line !== undefined) {
		const [dx, dy] = by.ahead, { all = Infinity } = step;
		let hurt = 0;
		// who is near several of these tiles is hit several times
		for (let i = 0; i <= step.line; i++) {
			const found = group(now, step, { x: by.x + dx * i, y: by.y + dy * i }).slice(0, all - hurt);
			hurt += found.length;
			toAll(now, found, does);
		}
	} else if (step.if) run((holds(step.if, now) ? then : step.else) ?? [], now);
	else if (step["one of"]) {
		let left = battle.random() * step["one of"].reduce((sum, { weight }) => sum + weight, 0);
		run(step["one of"].find(({ weight }) => (left -= weight) < 0)?.does ?? [], now);
	} else if (step.later !== undefined) battle.later(step.later, () => { if (canAct(now)) run(does, now); });
	else if (step.shoot !== undefined) {
		const to = step.at === "one" ? now.one : battle.aim(by);
		if (to) battle.later(battle.throwTo(by, to.x, to.y, step.shoot), () => { if (!to.removed && to.life > 0) run(does, { ...now, one: to, count: 1, land: { x: to.x, y: to.y } }); });
		else if (step.anyway) battle.throwTo(by, by.x + by.ahead[0] * by.kind.range, by.y + by.ahead[1] * by.kind.range, step.shoot);
	} else if (step.beams !== undefined) beams(now, step.beams, step);
	else if (step.storm !== undefined) {
		const { every = 1, seconds = 0, falls = 0, radius = 0, storm } = step, middle = battle.aim(by) ?? by, { x, y } = middle;
		// every second one falls on the target, the others anywhere
		for (let i = 0; i < Math.round(seconds / every); i++) battle.later((i + 1) * every, () => {
			if (canAct(now)) fall(now, storm, (i % 2 ? null : battle.aim(by)) ?? anywhere(now, { x, y }, much(now, radius)), falls, does);
		});
	} else if (step.drops !== undefined) {
		const { count = 0, radius = 0, ticks = [0, 0], falls = 0, drops } = step, { x, y } = battle.aim(by) ?? by, far = Math.round(much(now, radius));
		const places = count ? Array.from({ length: count }, () => anywhere(now, { x, y }, far))
			: Array.from({ length: (2 * far + 1) ** 2 }, (_, i) => ({ x: x - far + i % (2 * far + 1), y: y - far + Math.floor(i / (2 * far + 1)) }));
		for (const place of places) battle.later(between(battle, ticks) / TICKS, () => fall(now, drops, place, falls, does));
	} else if (step.show !== undefined) {
		const { on = { of: "self" }, delay = 0, falls = 0, show } = step, place = placeOf(now, on);
		const appears = () => does.length ? fall(now, show, place, falls, does) : battle.show(`magic${show}` as Sight, place.x, place.y, 1);
		if (delay) battle.later(between(battle, delay), appears);
		else appears();
	} else if (step.every !== undefined && step.ail === undefined) {
		for (let i = 1; i <= (step.times ?? 1); i++) battle.later(i * step.every, () => { if (canAct(now)) run(does, now); });
	} else if (step.egg !== undefined) throwEgg(battle, by, step.egg);
	else if (step.call !== undefined) {
		const count = step.upTo === undefined ? step.count ?? 1 : step.upTo - battle.summoned(by, null);
		for (let i = 0; i < count; i++) {
			const minion = battle.summon(by, step.call, by.x, by.y + (step.at === "beside" ? BESIDE * (i % 2 ? -1 : 1) : 0));
			if (!minion) continue;
			if (step.at !== "beside") battle.conditions.throwAway(minion, by, THROW);
			if (step.at === "beside") {	// the copies of IsoMedievalEtherMessiah
				minion.copy = true;
				minion.direction = by.direction;
				minion.mirrored = by.mirrored;
				run(does, { ...now, by: minion, one: null });
			}
			if (step.lasts !== undefined) battle.later(step.lasts, () => battle.dismiss(minion));
		}
	} else if (step.dash !== undefined) dash(now, much(now, step.dash), step);
	else if (step.power) battle.empower(step.self ? by : whom ?? by, step.power, step.seconds ?? 0);
	else if (step.become !== undefined) {
		const kind = step.become === "aim" ? whom instanceof Unit ? whom.kind : null : step.become;
		if (kind !== null) battle.become(by, kind, step.seconds ?? 0, step.become !== "aim");
	} else if (step.leave) battle.kill(by, by);
	else if (step.heal !== undefined) battle.heal(step.self ? by : whom ?? by, much(now, step.heal));
	else if (whom) onOne(step, now, whom);
}

function onOne(step: Step, now: Now, whom: Entity) {
	const { by, battle } = now, { then } = step, after = then && ((unit: Unit) => run(then, { ...now, one: unit }));
	if (step.lure) battle.lure(whom, by);
	else if (step.turn !== undefined) battle.turn(whom, by, step.turn);
	else if (step.hit !== undefined) battle.hit(by, whom, much(now, step.hit));
	else if (step.fly !== undefined) battle.conditions.throwAway(whom, by, much(now, step.fly), after);
	else if (step.pull !== undefined) {
		if (battle.conditions.canBePulled(whom)) battle.conditions.pull(whom, by.x, by.y, step.pull, unit => after?.(unit));
	} else if (step.stun !== undefined) battle.conditions.stun(whom, by, step.stun);
	else if (step.ail !== undefined) ail(now, whom, step);
	else if (step.kill) battle.kill(by, whom);
	else if (step.dismiss && whom instanceof Unit) battle.dismiss(whom);
}

/** Seconds until the LIMIT is over and damage counts for the next one */
function lasts(steps: Steps): number {
	return Math.max(0, ...steps.map(({ act, beams: ray, count = 0, every = 0, later = 0, does = [] }) =>
		act ? Math.max(act.seconds ?? 0, act.length / (act.fps ?? TICKS)) + lasts([...act.does ?? [], ...act.end ?? []]) : later + (ray ? count * every : 0) + lasts(does)));
}

const begin = (by: Unit, battle: Battle): Now => ({ by, battle, one: null, count: 1 });

export function bookOf(kind: number): Book | null {
	const recipe = books[kinds[kind] ?? -1];
	if (!recipe) return null;
	const { limit, full, limitIf } = recipe;
	return {
		cooldown: recipe.skills[0]?.cooldown ?? 0,
		skills: recipe.skills.map(({ name, image, refusal, can, does }): Skill => does ? {
			name, image, ...refusal ? { refusal } : {}, ...can ? { can: (by, battle) => holds(can, begin(by, battle)) } : {},
			does: (by, battle) => run(does, begin(by, battle)),
		} : { name, image, refusal: MISSING, can: () => false, does() {} }),
		...full ? { full } : {},
		...limitIf ? { canLimit: { refusal: limitIf.refusal, can: (by: Unit, battle: Battle) => holds(limitIf.can, begin(by, battle)) } } : {},
		...limit ? { limit: (by, battle, done) => {
			run(limit, begin(by, battle));
			battle.later(lasts(limit), done);
		} } : {},
	};
}
export const converted: readonly number[] = Object.keys(kinds).map(Number);
