// The village: what is there, what the player does with it, and what the server says about it.
import { Bosses } from "./bosses.ts";
import { Raid } from "./raid.ts";
import { Survival } from "./survival.ts";
import { exchange, findThings } from "./changes.ts";
import { CommandQueue } from "./commands.ts";
import { equal } from "./equal.ts";
import { damage, Fights } from "./fight.ts";
import { Errands, freePlaces } from "./errands.ts";
import { Grid, SIZE, tileAt, tileX, tileY } from "./grid.ts";
import { Pathfinder } from "./path.ts";
import { Placing } from "./placement.ts";
import { select } from "./selection.ts";
import { cast, levelOf, ranksOf } from "./spells.ts";
import { Training } from "./training.ts";
import { Building, largestUnits, Unit } from "./units.ts";
import type { Job, Order } from "./commands.ts";
import type { Footprint } from "./grid.ts";
import type { Path, Point } from "./path.ts";
import type { Entity } from "./units.ts";
import type {
	Drop, Left,
	Action, AnimationId, Change, CommandResult, CreateWorld, GameEvent, ItemData, Kind, Refusal, Spellbook, Status, Tool, VillageData, Watch,
} from "./types.ts";

type Success = Extract<CommandResult, { ok: true }>;
type Failure = Extract<CommandResult, { ok: false }>;

const REHEARSALS = 20;
/** After these nothing can be done until the village is opened again. */
/** Not during a scene. */
const ORDERS: readonly Action["type"][] = ["walk", "attack", "repair", "enter", "callWorker", "capture", "skill", "prepareSpell", "cast"];
const FINAL: readonly Refusal[] = ["takenOver", "readOnly", "offline"];
/** These can be clicked quickly several times. */
const REPEATED: readonly Order["type"][] = ["train", "hire", "trade", "cancelTraining"];
const MOST_REPEATED = 10;
const BOSS_VELOCITY = 2;	// QuestSurvival.spawnEnemies
/** The player sees what came out of these. */
const SURPRISES = ["buyPack", "buyOffer", "nest", "forge", "house", "claimDaily", "collect", "buyCollected", "claimCollection", "finishPieces", "answerHelper"] as const;
const MOST_DROPS = 6;	// Token.<init>: if so many lie there, the next ones are picked up at once
const PIECE = 20, PIECES = 5, SEA = 5;	// tiles of a piece of the ground, pieces in a line, number of the sea
const COLLECT_DID = 1, COLLECT_DEAD = 1;	// seconds

export const createWorld: CreateWorld = (village, { random = Math.random, now = () => Date.now() / 1000, send } = {}) => {
	const grid = new Grid(village.land), finder = new Pathfinder(grid);
	const kinds = new Map<number, Kind>();
	const things = new Map<number, Entity>();
	const units: Unit[] = [];
	const selection = new Set<number>();
	const placing = new Placing(grid, obstacles, () => events.push({ type: "placement" }));
	const queue = send && !village.readOnly ? new CommandQueue(send, answered) : null;
	const errands = new Errands(), training = new Training();
	const { time: opened, items, kinds: known, spellbook: book, ...first } = village;
	const spellbook: Spellbook = { ...book, spells: book.spells.map(spell => ({ ...spell, does: ranksOf(spell.id) })) };
	const did = new Map<Watch, number>();	// how often, not sent yet
	let didFor = 0;	// seconds since the first of them
	const dead = new Set<Entity>();	// the server does not know it yet
	const killed: Entity[] = [], lost: Entity[] = [];	// not sent yet
	let deadFor = 0;	// seconds since the first of them
	const drops = new Map<number, Drop>();
	let nextDrop = 1;
	const resting = new Set<Unit>();	// after a fight, the server has them somewhere else
	let status: Status = first;
	const isIsland = first.island !== null;	// the server only knows where everybody was at the beginning
	const isOver = () => !!status.island?.result;
	let clock = opened - now();	// server clock - local clock
	let nextId = 1;
	let animation: AnimationId = 0;	// of units that are added
	let confirmed: Job | null = null;	// what the placement waits for
	let built = false;	// a building was added or moved by the last answer
	let tool: Tool = "select";
	let spell: Spellbook["spells"][number] | null = null;	// for the tool "magic"
	let closed: Refusal | null = null;	// the server does not take commands any more

	// ---- events ----

	const listeners = new Set<{ readonly call: (event: GameEvent) => void }>();
	const events: GameEvent[] = [];	// sent when everything has its new state
	let sending = false;

	function sendEvents() {
		if (sending) return;	// a listener did something: the loop below goes on with it
		sending = true;
		try {
			for (let event = events.shift(); event; event = events.shift()) {
				// A copy, because listeners can come and go during the calls.
				for (const listener of [...listeners]) if (listeners.has(listener)) listener.call(event);
			}
		} finally {
			sending = false;
		}
	}

	const refuse = (reason: Refusal) => { events.push({ type: "refused", reason }); };

	// ---- things ----

	function learn(data: VillageData["kinds"]) {
		for (const [id, kind] of Object.entries(data)) if (!kinds.has(Number(id))) kinds.set(Number(id), { ...kind, id: Number(id) });
	}

	/** `known`: by the server */
	function add(item: ItemData, known = true, kind = kinds.get(item.kind)): Entity | null {
		if (!kind) return null;
		let thing: Entity;
		if (kind.unit) {
			thing = new Unit(nextId++, kind, item, known);
			thing.animate(animation);
			units.push(thing);
		} else {
			thing = new Building(nextId++, kind, item);
			grid.add(thing);
			built = true;
		}
		if (!kind.unit && !thing.own && status.quest?.damaged.includes(kind.id)) {	// CQuestChinosDragon.loadQuestElements
			const blow = { attack: Math.floor(kind.life / 2) + 1, defense: 0, siege: false, unit: false };
			thing.life = Math.max(1, kind.life - damage(blow, kind, random).amount);
		}
		things.set(thing.id, thing);
		training.watch(thing);
		fights.add(thing);
		events.push({ type: "added", thing });
		return thing;
	}

	function remove(thing: Entity, next: Entity | null = null) {
		thing.removed = true;
		things.delete(thing.id);
		training.forget(thing);
		fights.remove(thing);
		if (thing instanceof Unit) {
			units.splice(units.indexOf(thing), 1);
			errands.release(thing);
		} else {
			if (!thing.open) grid.remove(thing);
		}
		errands.replace(thing, next);
		queue?.replaceTarget(thing, next);
		events.push({ type: "removed", thing });
		if (selection.delete(thing.id)) events.push({ type: "selection" });
		if (placing.current?.thing === thing) endPlacement();
	}

	/** For the other layers the kind of a thing never changes. */
	function replace(thing: Entity, item: ItemData) {
		const selected = selection.delete(thing.id), next = add(item);
		const added = next && events.pop()!;
		remove(thing, next);
		if (added) events.push(added);
		if (!selected) return;
		if (next) selection.add(next.id);
		events.push({ type: "selection" });
	}

	/** The same unit has another shape, the server does not know that. */
	function swap(unit: Unit, item: ItemData, kind: Kind): Entity | null {
		const selected = selection.delete(unit.id), next = add(item, false, kind) as Unit | null;
		const added = next && events.pop()!;
		if (next) {
			next.server = unit.server;
			next.summoned = unit.summoned;
			next.turned = unit.turned;
			next.direction = unit.direction;
			next.mirrored = unit.mirrored;
			unit.turned = null;
		}
		remove(unit, next);
		if (added) events.push(added);
		if (selected) {
			if (next) selection.add(next.id);
			events.push({ type: "selection" });
		}
		return next;
	}

	function setSelection(ids: readonly number[]) {
		if (ids.length === selection.size && ids.every(id => selection.has(id))) return;
		selection.clear();
		for (const id of ids) selection.add(id);
		events.push({ type: "selection" });
	}

	// ---- walking ----

	const walk = (group: readonly Unit[], target: Point) => {
		const paths = avoidSites(() => finder.spread(group, target));
		follow(group, paths.map((path, i) => {
			const unit = group[i]!, { x, y } = target;
			if (!fights.flies(unit)) return path;
			if (path) return path.slice(-1);	// straight to there
			return grid.hasRoom(unit.kind, x, y) ? [tileAt(x, y)] : null;
		}));
	};

	/** Units do not stop where the player has already ordered a building. */
	function avoidSites<T>(find: () => T): T {
		const sites = queue ? [...queue.sites(null)].filter(({ kind }) => !kind.unit) : [];
		for (const site of sites) grid.add(site);
		const found = find();
		for (const site of sites) grid.remove(site);
		return found;
	}

	function follow(group: readonly Unit[], paths: readonly (Path | null)[]) {
		const targets = new Map<Unit, Point>();
		paths.forEach((path, i) => {
			if (!path) return;
			const unit = group[i]!, end = path.at(-1)!;
			unit.walk(path, grid);
			if (isIsland || !unit.server || !unit.own || unit.turned || !queue || closed) return;
			queue.forgetOrders(unit);
			targets.set(unit, { x: tileX(end), y: tileY(end) });
		});
		if (targets.size) queue!.add({ type: "walk", targets });
	}

	/** Units that are not on the way to where the server has them go there, unless they have a newer order. */
	function goBack(group: Iterable<Unit>) {
		if (isIsland) return;
		const lost = [...new Set(group)].filter(unit => !unit.removed && !unit.wandering && !fights.isFighting(unit) && !queue!.hasOrder(unit)
			&& (unit.endX !== unit.server!.x || unit.endY !== unit.server!.y));
		finder.routes(lost, lost.map(unit => unit.server!)).forEach((path, i) => {
			const unit = lost[i]!;
			if (path && unit.kind.velocity > 0) unit.walk(path, grid);
			else unit.place(unit.server!.x, unit.server!.y);
		});
	}

	/** Buildings that are not there yet, and units: they are in the way where the server has them, not where they are shown. */
	function* obstacles(kind: Kind) {
		if (queue) yield* queue.sites(confirmed);
		if (kind.unit) return;	// units do not block each other
		for (const unit of units) {
			if (!unit.server) continue;
			const { x, y } = queue ? queue.placeOf(unit) : unit.server;
			yield { kind: unit.kind, x, y };
		}
		for (const { kind, server } of dead) if (kind.unit) yield { kind, x: server!.x, y: server!.y };	// the server does not know it yet
	}

	/** After a building was put in the way of units, or where they shall stand. */
	function avoidBuildings() {
		const hasRoom = ({ kind, endX, endY }: Unit) => grid.hasRoom(kind, endX, endY);
		const stuck = units.filter(unit => unit.obstructed(grid) || !unit.wandering && queue!.hasOrder(unit) && !hasRoom(unit));
		queue!.dropBlocked(({ kind }, { x, y }) => !grid.hasRoom(kind, x, y));	// those who fight or flee now settle again later
		if (!stuck.length) return;
		const targets = stuck.map(({ endX, endY }) => ({ x: endX, y: endY }));
		const lost: number[] = [];
		finder.routes(stuck, targets).forEach((path, i) => {
			if (path && hasRoom(stuck[i]!)) stuck[i]!.walk(path, grid);
			else lost.push(i);
		});
		if (lost.length) walk(lost.map(i => stuck[i]!), targets[lost[0]!]!);
	}

	// ---- fights ----

	const bosses = new Bosses({
		things,
		quest: () => status.quest ?? status.island,
		changed() { events.push({ type: "scene" }); },
		remove(thing) {
			if (thing.kind.unit) return died(thing);
			dead.add(thing);	// a door: the server opens it when it hears of the dead
			remove(thing);
		},
	});

	function died(thing: Entity) {
		if (thing instanceof Unit) fights.turnBack(thing);
		if (thing.server) {
			dead.add(thing);
			(thing.enemy ? killed : lost).push(thing);
		}
		remove(thing);
		events.push({ type: "died", thing });
		survival?.died(thing);
		bosses.look();
	}

	const fights = new Fights({
		things, finder, random,
		emit: event => {
			events.push(event);
			if (event.type === "life" && event.amount < 0 && event.thing === survival?.relic) survival.hurt();
			if (event.type === "life" && raid?.has(event.thing)) events.push({ type: "raid" });
		},
		isOurs: thing => isOurs(thing),
		hasWork: unit => errands.has(unit) || !!queue?.has(job => job.type === "enter" && job.units.includes(unit)),
		died, bosses,
		ruined(building) {	// IsoBuilding.popAll
			if (building === survival?.relic) return endSurvival();
			if (queue && !closed && building.activity?.inside.length && building.kind.window !== "unitStorage") order("leave", building, { kind: null });
		},
		settled: unit => { resting.add(unit); },
		summon(by, id, x, y, life) {
			const known = kinds.get(id), kind = known && life ? { ...known, life } : known;
			const unit = add({ kind: id, x, y, orientation: 0, ready: null, own: by.own, enemy: by.enemy, activity: null }, false, kind) as Unit | null;
			if (unit) unit.summoned = true;
			return unit;
		},
		kind: id => kinds.get(id) ?? null,
		exchange(unit, to) {
			const kind = typeof to === "number" ? kinds.get(to) : to;
			if (!kind) return null;
			const { x, y, orientation, ready, own, enemy, activity } = unit;
			const next = swap(unit, { kind: kind.id, x, y, orientation, ready, own, enemy, activity }, kind) as Unit | null;
			if (next) survival?.replaced(unit, next);
			return next;
		},
		convert(unit, by) {
			const { kind, x, y, life } = unit, before = unit.server;
			fights.turnBack(unit);
			if (before) {	// for the server it is dead, like for the original
				dead.add(unit);
				(unit.enemy ? killed : lost).push(unit);
			}
			remove(unit);
			const next = add({ kind: kind.id, x, y, orientation: 0, ready: null, own: by.own, enemy: by.enemy, activity: null }, false, kind) as Unit | null;
			if (next) {
				next.summoned = true;
				next.life = life;
			}
			bosses.look();
		},
		changed(unit) {
			if (!unit.own && selection.delete(unit.id)) events.push({ type: "selection" });
			events.push({ type: "changed", thing: unit });
		},
		dismiss: unit => { remove(unit); },
		did: noteDid,
		stars: () => status.island?.difficulty ?? 1,
	});

	const arena = first.island?.survival ?? null;
	let survival: Survival | null = null, survived = false;	// begins when the things are there

	function begin({ relic: { kind, x, y } }: NonNullable<typeof arena>) {
		const relic = [...things.values()].find(thing => thing.kind.id === kind && thing.x === x && thing.y === y);
		if (!relic) return;
		survival = new Survival(arena!, relic, {
			random,
			spawn(id, x, y, boss) {
				const known = kinds.get(id), place = known && fights.place(known, x, y);
				if (!place) return null;
				const unit = add({ kind: id, ...place, orientation: 0, ready: null, own: false, enemy: true, activity: null }, false, boss ? { ...known, boss, velocity: BOSS_VELOCITY } : known) as Unit;
				unit.summoned = true;
				fights.besiege(unit, relic, boss);
				return unit;
			},
			changed() { events.push({ type: "survival" }); },
		});
	}

	/** The relic is destroyed, or the player has enough. */
	function endSurvival() {
		if (!survival || survived) return;
		survived = true;
		order("survived", null, { seconds: survival.seconds }, {}, () => !isOver());
	}

	const rulesOfRaid = first.island?.raid ?? null;
	let raid: Raid | null = null, raided = false;

	/** The time is over, nobody is left or the player gives up. If everything was destroyed, the server knows it from the dead. */
	function endRaid() {
		if (!raid || raided) return;
		raided = true;
		if (killed.length || lost.length) queue!.add({ type: "fight", killed: killed.splice(0), lost: lost.splice(0) });
		order("endRaid", null, { hurt: raid.hurt }, {}, () => !isOver());
	}
	const isDefeated = () => !units.some(unit => unit.own && !unit.removed);

	/** Tells the server about the dead, all of a second together. */
	function sendDead(seconds: number) {
		if (!killed.length && !lost.length) return;
		deadFor += seconds;
		if (deadFor < COLLECT_DEAD || queue!.has(job => job.type === "fight")) return;
		deadFor = 0;
		queue!.add({ type: "fight", killed: killed.splice(0), lost: lost.splice(0) });
	}

	/** Where they died, the server only knows where they were before the fight. */
	function drop(left: readonly Left[], fallen: readonly Entity[]) {
		const bodies = [...fallen];
		for (const { item, gold, xp, piece } of left) {
			const index = bodies.findIndex(({ server }) => server && server.kind === item.kind && server.x === item.x && server.y === item.y);
			const { x, y } = index < 0 ? item : bodies.splice(index, 1)[0]!;
			const put = (token: Drop["token"], amount: number) => {
				if (!amount) return;
				const drop: Drop = { id: nextDrop++, token, amount, piece: token === "piece" ? piece : null, x, y };
				const isFull = drops.size >= MOST_DROPS;
				drops.set(drop.id, drop);
				events.push({ type: "dropped", drop });
				if (isFull) pickUp(drop.id);
			};
			put("gold", gold);
			put("xp", xp);
			put("piece", piece ? 1 : 0);
		}
	}

	function pickUp(id: number) {
		const drop = drops.get(id);
		if (drop && drops.delete(id)) events.push({ type: "pickedUp", drop });
	}

	const forgetDead = (job: Extract<Job, { type: "fight" }>) => { for (const thing of [...job.killed, ...job.lost]) dead.delete(thing); };

	/** Units stay where they stand after a fight, on a whole tile. */
	function settle() {
		if (!resting.size) return;
		const group: Unit[] = [], targets: Point[] = [], large: Unit[] = [];
		for (const unit of resting) {
			if (unit.removed || !unit.server || !unit.own || unit.turned || unit.wandering || unit.walking || unit.kind.velocity <= 0) continue;
			const x = Math.round(unit.x), y = Math.round(unit.y), known = isIsland ? unit : queue!.placeOf(unit);
			if (known.x === x && known.y === y && unit.x === x && unit.y === y) continue;
			if (!grid.hasRoom(unit.kind, x, y)) {	// large units walk through gaps where they can not stay
				large.push(unit);
				continue;
			}
			group.push(unit);
			targets.push({ x, y });
		}
		resting.clear();
		if (group.length) follow(group, finder.routes(group, targets));
		for (const unit of large) follow([unit], finder.spread([unit], unit));
	}

	/** The selected units that can do it get this order. */
	function sendToFight(target: Entity, can: (unit: Unit) => boolean, begin: (group: readonly Unit[]) => void) {
		const group = units.filter(unit => selection.has(unit.id) && unit.own && can(unit));
		if (!group.length) return;
		for (const unit of group) release(unit);
		begin(group);
		placing.refresh();
	}

	function attack(target: Entity) {
		const reason = refusal();
		if (reason || !target.enemy || target.life <= 0) return refuse(reason ?? "notAllowed");
		sendToFight(target, ({ kind }) => kind.attack > 0 && kind.fights !== "healer" && kind.fights !== null, group => fights.attack(group, target));
	}

	function repair(target: Entity) {
		const reason = refusal();
		if (reason || !(target instanceof Building) || !isOurs(target) || target.life >= target.kind.life) return refuse(reason ?? "notAllowed");
		sendToFight(target, ({ kind }) => kind.worker, group => fights.repair(group, target));
	}

	// ---- work ----

	/** The unit has something else to do. */
	function release(unit: Unit) {
		errands.release(unit);
		queue?.stopEntering(unit);
	}

	const isWork = ({ kind }: Entity) => kind.harvest || kind.accepts === "workers";
	const canEnter = (thing: Entity | undefined): thing is Building =>
		thing instanceof Building && (thing.kind.harvest || isOurs(thing) && thing.kind.accepts !== null && (thing.life > 0 || !thing.kind.life));
	const isWild = (thing: Entity) => thing.kind.animal && !thing.own;
	const canBeSent = (unit: Unit, target: Entity) => {
		const { accepts } = target.kind;
		return unit.own && !unit.turned && unit.server !== null && unit.kind.velocity > 0 && (!isWork(target) || unit.kind.worker)
			&& (!Array.isArray(accepts) || accepts.includes(unit.kind.id));
	};
	/** Next to where the server has the target. */
	const approach = (group: readonly Unit[], { kind, server }: Entity) => avoidSites(() => finder.approach(group, { kind, x: server!.x, y: server!.y }));

	/** Places that nobody is on the way to, except these units. */
	function placesFor(target: Entity, group: readonly Unit[]) {
		const others = errands.count(target) + (queue?.entering(target).length ?? 0);
		const own = group.filter(unit => errands.isGoing(unit, target) || queue?.entering(target).includes(unit)).length;
		return freePlaces(target) - others + own;
	}

	/** Go inside, or catch it. */
	function enter(target: Entity) {
		if (closed) return refuse(closed);
		const group = units.filter(unit => selection.has(unit.id) && canBeSent(unit, target));
		if (!group.length) return;
		const places = placesFor(target, group);
		if (places <= 0) return isWild(target) ? undefined : refuse("full");	// one is catching it already
		sendInside(target, nearest(group, approach(group, target)).slice(0, places));
		events.push({ type: "sent", x: target.x, y: target.y });
	}

	/** A caught animal goes into the nearest building for its kind, or to where the server has it: next to the town hall. */
	function bringHome(animal: Entity) {
		if (!(animal instanceof Unit) || animal.removed || !animal.own) return;
		const distance = ({ x, y }: Entity) => Math.hypot(x - animal.x, y - animal.y);
		const homes = [...things.values()].filter(thing => thing.kind.home && canEnter(thing) && canBeSent(animal, thing) && placesFor(thing, []) > 0);
		for (const home of homes.sort((a, b) => distance(a) - distance(b))) {
			const [path] = approach([animal], home);
			if (path) return sendInside(home, [[animal, path]]);
		}
		goBack([animal]);
	}

	/** PopupSoulMixer.onUnitSelected: nobody has to walk there. */
	function put({ id, kind, instead }: Extract<Action, { type: "put" }>) {
		const target = things.get(id), reason = refusal();
		if (reason) return refuse(reason);
		if (!target || !canEnter(target) || !Array.isArray(target.kind.accepts)) return refuse("notAllowed");
		const unit = units.find(one => one.kind.id === kind && canBeSent(one, target) && !queue!.has(job => job.type === "enter" && job.units.includes(one)));
		if (!unit) return refuse("notFound");
		if (instead !== null) order("leave", target, { kind: instead });
		else if (placesFor(target, []) <= 0) return refuse("full");
		release(unit);
		fights.release(unit, false);
		unit.halt();
		queue!.add({ type: "enter", target, units: [unit] });
		placing.refresh();
	}

	function callWorker(target: Entity) {
		const reason = refusal();
		if (reason) return refuse(reason);
		if (placesFor(target, []) <= 0) return refuse("full");
		const idle = units.filter(unit => unit.kind.worker && canBeSent(unit, target) && !errands.has(unit)
			&& !queue!.has(job => job.type === "enter" && job.units.includes(unit)));
		if (!idle.length) return refuse("notFound");
		sendInside(target, nearest(idle, approach(idle, target)).slice(0, 1));
	}

	function arrived(target: Entity, group: Unit[]) {
		const [unit] = group;
		if (unit && isWild(target) && !areNeighbours(unit, { ...target.server!, kind: target.kind })) {	// it is somewhere else now
			const [path] = approach([unit], target), end = path?.at(-1);
			if (end !== undefined && (tileX(end) !== unit.x || tileY(end) !== unit.y)) return sendInside(target, [[unit, path!]]);
			return refuse("occupied");	// nobody can get to it
		}
		queue!.add({ type: "enter", target, units: group });
	}

	function sendInside(target: Entity, group: readonly (readonly [Unit, Path | null])[]) {
		const chosen = group.map(([unit]) => unit);
		for (const unit of chosen) {
			release(unit);
			fights.release(unit, true);
		}
		follow(chosen, group.map(([, path]) => path));
		if (queue) errands.add(target, chosen);
		placing.refresh();
	}

	// ---- server ----

	/** Buildings that are busy are not `own`, but have an activity. */
	const isOurs = (thing: Entity) => thing.own || thing.activity !== null && !thing.kind.harvest;

	/** `key`: what makes it the same order again */
	function order(type: Order["type"], thing: Entity | null, more: object = {}, key: unknown = more, possible = () => true) {
		const name = `${type} ${thing?.id} ${JSON.stringify(key)}`, count = queue?.count(name) ?? 0;
		const queued = thing?.activity?.training;
		// If the building has no place left, one is sent nevertheless: the player should hear why nothing happens.
		const most = type === "train" && queued ? Math.max(1, queued.limit - queued.count) : REPEATED.includes(type) ? MOST_REPEATED : 1;
		if (count < most) request({ type, thing, more, key: name, possible });
	}

	/** An order for a thing on the map, if it can get this one. */
	function orderThing(action: Exclude<Extract<Action, { id: number }>, { type: "forge" | "house" | "assist" }> & { type: Order["type"] }) {
		const thing = things.get(action.id);
		if (!thing?.server) return;
		const { kind } = thing, isReady = () => thing.ready !== null && thing.ready <= time();
		const allowed = {
			collect: thing.own || kind.harvest || !kind.collect && isReady(),	// treasures belong to nobody
			sell: thing.own && kind.sell,
			store: thing.own,
			train: isOurs(thing) && kind.trains !== null,
			upgrade: isOurs(thing) && kind.upgrade,
			leave: isOurs(thing), hours: isOurs(thing), hire: isOurs(thing), cancelTraining: isOurs(thing), speedUp: isOurs(thing), mix: isOurs(thing), powerUp: isOurs(thing),
		}[action.type];
		if (!allowed) return refuse(refusal() ?? "notAllowed");
		switch (action.type) {
			case "collect":
				if ((kind.collect || !thing.own) && isReady()) order("collect", thing, {}, {}, isReady);
				break;
			case "leave":
				order("leave", thing, { kind: action.kind });
				break;
			case "hours":
				order("hours", thing, { choice: action.choice }, null);
				break;
			case "hire":
				order("hire", thing, {}, {}, () => !!thing.activity?.helpers);
				break;
			case "mix": case "powerUp":
				order(action.type, thing, {}, {}, () => !!thing.activity?.mix);
				break;
			case "cancelTraining": case "speedUp":
				order(action.type, thing, {}, {}, () => !!thing.activity?.training);
				break;
			default:
				order(action.type, thing);
		}
	}

	function finishTraining(thing: Entity) {
		order("finishTraining", thing, {}, {}, () => !!thing.activity?.training && thing.activity.training.ready <= time());
	}

	const isWatched = (watch: Watch) => status.goals.some(goal => goal.watch === watch && goal.done < goal.needed);

	function noteDid(watch: Watch) {
		if (queue && !closed && isWatched(watch)) did.set(watch, (did.get(watch) ?? 0) + 1);
	}

	/** Tells the server what only the client can see, not every single time. */
	function sendDid(seconds: number) {
		if (!did.size) return;
		didFor += seconds;
		if (didFor < COLLECT_DID || queue!.has(job => job.type === "did")) return;
		didFor = 0;
		for (const [watch, count] of did) order("did", null, { watch, count }, watch, () => isWatched(watch));
		did.clear();
	}

	const refusal = (): Refusal | null => queue ? closed : "readOnly";

	/** Something the server has to do first. */
	function request(job: Job): boolean {
		const reason = refusal();
		if (reason) refuse(reason);
		else queue!.add(job);
		return !reason;
	}

	function answered(job: Job, result: CommandResult | null) {
		if (!result) {
			if (confirmed === job) endPlacement();
			return;	// the queue goes on by itself
		}
		if (result.time !== null) clock = result.time - now();
		if (result.ok) succeeded(job, result);
		else failed(job, result);
		queue!.next();
		sendEvents();
	}

	function failed(job: Job, { reason, resource }: Failure) {
		const isFinal = FINAL.includes(reason);
		const tell = isFinal || job.type !== "did" && (job.type !== "finishTraining" || training.refused(job.thing!, reason, now()));
		if (tell) events.push(resource ? { type: "refused", reason, resource } : { type: "refused", reason });
		if ("key" in job) queue!.withdrawAll(job.key);	// they would be refused as well
		const jobs = [job];
		if (isFinal) {
			closed = reason;
			jobs.push(...queue!.clear());
			errands.clear();
			endPlacement();
		} else if (confirmed === job) {
			confirmed = null;
			placing.wait(false);
		}
		for (const job of jobs) if (job.type === "fight") forgetDead(job);
		const moved = jobs.flatMap(job => job.type === "walk" ? [...job.targets.keys()] : []);
		for (const unit of moved) if (!queue!.hasOrder(unit)) release(unit);
		goBack(moved);
		placing.refresh();
	}

	function succeeded(job: Job, result: Success) {
		const before = status;
		status = { ...status, ...result.status };
		learn(result.kinds);
		if (result.drops.length) drop(result.drops, job.type === "fight" ? job.killed : []);	// before the status: the numbers wait until it is picked up
		if (!equal(before, status)) {
			events.push({ type: "status" });
			training.retry();
			bosses.look();
			if (!equal(before.land, status.land)) grid.setLand(status.land);
		}
		if (result.goals.length) events.push({ type: "goals", goals: result.goals });
		const by = SURPRISES.find(type => type === job.type);
		if (by && result.got.length) events.push({ type: "got", by, rewards: result.got });
		if (result.levels.length) events.push({ type: "levelUp", levels: result.levels });
		if (job.type === "build" && !kinds.has(job.kind.id)) kinds.set(job.kind.id, job.kind);

		built = false;
		apply(result.changes, job);
		if (job.type === "fight") forgetDead(job);
		if (job.type === "finishTraining") training.finished(job.thing!);
		if (job.type === "enter" && job.target.kind.animal) bringHome(job.target);
		if (job.type === "walk") {
			exchange(job.targets);
			goBack(job.targets.keys());
		}
		if (confirmed === job) {
			confirmed = null;
			const { kind, thing } = placing.current!;
			// Walls and decorations: the player usually wants more of them.
			if (!thing && (kind.width === 1 && kind.height === 1 || status.sandbox && kind.unit)) placing.wait(false);
			else placing.end();
		}
		if (placing.current?.stored && !placing.current.waiting && !isStored(placing.current.kind)) placing.end();
		if (built) avoidBuildings();
		placing.refresh();
		if (job.type === "collect" && job.thing!.kind.collect) {
			const { resource } = job.thing!.kind.collect;	// its amount is only for one worker and one hour
			const amount = status.resources[resource] - before.resources[resource];
			events.push({ type: "collected", thing: job.thing!, gained: { resource, amount } });
		}
	}

	function apply(changes: readonly Change[], job: Job) {
		const found = findThings(changes, [...things.values(), ...dead], job);
		changes.forEach((change, i) => {
			const thing = found[i];
			if (thing && dead.has(thing)) {
				if (change.type === "removed") dead.delete(thing);
				else thing.server = change.item;
			} else if (change.type === "removed") {
				if (thing) remove(thing);
			} else if (!thing) {
				if (change.type === "added" && change.after) {
					fights.later(change.after, () => {
						add(change.item);
						avoidBuildings();
					});
				} else add(change.item);
			} else if ((thing.server?.kind ?? thing.kind.id) !== change.item.kind) {
				replace(thing, change.item);
			} else {
				update(thing, change.item, job);
			}
		});
	}

	function update(thing: Entity, item: ItemData, job: Job) {
		const { x, y, orientation, ready, own, activity } = item, isBuilding = thing instanceof Building;
		const moved = isBuilding && (thing.x !== x || thing.y !== y), wasOpen = isBuilding && thing.open;
		if (isBuilding) thing.look = item.look ?? 0;
		if (moved || thing.ready !== ready || thing.own !== own || thing.enemy !== item.enemy || thing.orientation !== orientation || !equal(thing.activity, activity)) {
			events.push({ type: "changed", thing });
		}
		thing.server = item;
		thing.ready = ready;
		if (!thing.turned) {
			thing.own = own;
			thing.enemy = item.enemy;
		}
		thing.activity = activity;
		thing.orientation = orientation;
		training.watch(thing);
		if (isBuilding && thing.open && !wasOpen) grid.remove(thing);
		if (!isBuilding) {
			if (!own) {
				queue!.dropOrders(thing);
				release(thing);
			}
			if (job.type === "enter" && job.target === thing) return;	// just caught: it walks home, see bringHome
			const ordered = job.type === "walk" && job.targets.has(thing) || queue!.hasOrder(thing);
			if (!ordered && !thing.wandering && !thing.enemy && !fights.isFighting(thing) && (thing.endX !== x || thing.endY !== y)) thing.place(x, y);
			return;
		}
		if (!moved) return;
		grid.remove(thing);
		thing.x = x;
		thing.y = y;
		grid.add(thing);
		built = true;
	}

	// ---- placement ----

	const isStored = ({ id }: Kind) => status.storage.some(({ kind, count }) => kind === id && count > 0);

	/** A command that was sent already is still done. */
	function endPlacement() {
		if (confirmed) queue!.withdraw(confirmed);
		confirmed = null;
		placing.end();
	}

	function confirm() {
		const placement = placing.current;
		if (!placement?.allowed || placement.waiting) return;
		const { kind, stored, x, y, orientation } = placement, thing = placement.thing as Building | null;
		if (thing && thing.x === x && thing.y === y && thing.orientation === orientation) return endPlacement();
		const same = (job: Job) => (thing ? job.type === "move" && job.thing === thing : job.type === "build" && job.kind.id === kind.id)
			&& "x" in job && job.x === x && job.y === y && job.orientation === orientation;
		if (queue?.has(same)) return;	// from a placement that was cancelled in the meantime
		const job: Job = thing ? { type: "move", thing, x, y, orientation } : { type: "build", kind, stored, x, y, orientation };
		if (!request(job)) return endPlacement();
		confirmed = job;
		placing.wait(true);
	}

	// ---- the village of a neighbor ----

	let helpable: ReadonlySet<number> | null = null;
	const helping = new Set<number>();	// sent, not answered yet

	function findHelpable() {
		const wanted = new Set(status.visit?.buildings.map(({ kind, x, y }) => `${kind} ${x} ${y}`));
		helpable = status.visit && new Set([...things.values()].filter(({ kind, x, y }) => wanted.has(`${kind.id} ${x} ${y}`)).map(({ id }) => id));
	}

	/** There is no queue on a visit, because nothing else can be done. */
	function assist(id: number) {
		const thing = things.get(id);
		if (!send || !status.visit || !thing?.server || !helpable?.has(id) || helping.has(id)) return;
		if (closed) return refuse(closed);
		if (status.visit.left <= helping.size) return refuse("limit");
		helping.add(id);
		const { kind, x, y } = thing.server;
		void send({ type: "assist", item: { kind, x, y } }).then(result => {
			helping.delete(id);
			if (result.time !== null) clock = result.time - now();
			if (!result.ok) {
				if (FINAL.includes(result.reason)) closed = result.reason;
				refuse(result.reason);
			} else {
				status = { ...status, ...result.status };
				learn(result.kinds);
				findHelpable();
				events.push({ type: "status" });
				for (const reward of result.got) if ("resource" in reward && reward.resource === "gold") events.push({ type: "collected", thing, gained: { resource: "gold", amount: reward.amount } });
				if (result.goals.length) events.push({ type: "goals", goals: result.goals });
				if (result.levels.length) events.push({ type: "levelUp", levels: result.levels });
			}
			sendEvents();
		});
	}

	// ---- actions ----

	function setTool(next: Tool) {
		if (next !== "magic") spell = null;
		if (tool === next) return;
		tool = next;
		events.push({ type: "tool" });
	}

	const spellLevel = (id: number) => levelOf(status.magic.learned[id] ?? 0, spellbook.ranks);
	const canCast = ({ id, mana }: { readonly id: number; readonly mana: number }): Refusal | null =>
		refusal() ?? (status.magic.learned[id] === undefined ? "notFound" : status.magic.mana < mana ? "notAllowed" : null);

	function prepareSpell(id: number) {
		const found = spellbook.spells.find(one => one.id === id), reason = found ? canCast(found) : "notFound";
		if (reason) return refuse(reason);
		endPlacement();
		spell = found!;
		tool = "magic";
		events.push({ type: "tool" });	// also if it was another spell
	}

	/** MagicManager.castSpell: it happens at once, the server only counts it. */
	function castSpell(x: number, y: number) {
		if (tool !== "magic" || !spell) return;
		const chosen = spell, reason = canCast(chosen);
		if (reason) refuse(reason);
		else if (queue!.has(({ type }) => type === "castSpell")) return;	// its mana is not paid yet
		else {
			order("castSpell", null, { id: chosen.id });
			cast(chosen.id, spellLevel(chosen.id), x, y, fights);
			events.push({ type: "cast", spell: chosen, x, y });
		}
		setTool("select");
	}

	function act(action: Action) {
		if ((bosses.scene || isOver()) && ORDERS.includes(action.type)) return;
		switch (action.type) {
			case "select":
				setSelection(select(selection, action.ids, action.add ?? false, things));
				break;
			case "put":
				put(action);
				break;
			case "walk": {
				let group = [...selection].map(id => things.get(id)).filter(thing => thing instanceof Unit && thing.own && thing.kind.velocity > 0) as Unit[];
				if (closed && group.some(unit => unit.server)) {
					refuse(closed);
					group = group.filter(unit => !unit.server);
				}
				for (const unit of group) {
					release(unit);
					fights.release(unit, true);
				}
				if (group.length) {
					for (const unit of group) if (fights.canTeleport(unit)) queue?.forgetOrders(unit);
					const walkers = fights.teleport(group, action);
					if (walkers.length) walk(walkers, action);
					events.push({ type: "sent", x: action.x, y: action.y });
				}
				placing.refresh();
				break;
			}
			case "collect": case "sell": case "store": case "leave": case "hours": case "hire":
			case "train": case "cancelTraining": case "speedUp": case "upgrade": case "mix": case "powerUp":
				orderThing(action);
				break;
			case "startBuilding":
				if (action.stored && !isStored(action.kind)) return refuse(refusal() ?? "notFound");
				endPlacement();
				setTool("select");
				setSelection([]);
				placing.build(action.kind, action.stored ?? false);
				break;
			case "enter": case "callWorker": {
				const target = things.get(action.id);
				if (!target) return;
				if (!canEnter(target) || action.type === "callWorker" && !isWork(target)) return refuse(refusal() ?? "notAllowed");
				if (action.type === "enter") enter(target);
				else callWorker(target);
				break;
			}
			case "capture": {
				const target = things.get(action.id);
				if (!target?.server) return;
				if (isWild(target)) enter(target);
				else refuse(refusal() ?? "notAllowed");
				break;
			}
			case "attack": case "repair": {
				const target = things.get(action.id);
				if (target) (action.type === "attack" ? attack : repair)(target);
				break;
			}
			case "skill": {
				const unit = things.get(action.id), reason = refusal();
				if (reason) refuse(reason);
				else if (unit instanceof Unit && unit.own) fights.use(unit, action.skill);
				break;
			}
			case "leaveIsland":
				if (survival) endSurvival();
				else if (raid) endRaid();
				else if (isIsland) order("leaveIsland", null, {}, {}, () => !isOver());
				break;
			case "enlargeStorage": case "claimDaily":
				order(action.type, null);
				break;
			case "buyTown":
				order("buyTown", null, { resource: action.resource });
				break;
			case "buyMana":
				order("buyMana", null, { resource: action.resource });
				break;
			case "learnSpell":
				order("learnSpell", null, { id: action.spell, resource: action.resource }, action.spell);
				break;
			case "prepareSpell":
				prepareSpell(action.spell);
				break;
			case "cast":
				castSpell(Math.round(action.x), Math.round(action.y));
				break;
			case "skipGoal":
				order("skipGoal", null, { id: action.goal });
				break;
			case "buyPack":
				order("buyPack", null, { id: action.pack, count: action.count });
				break;
			case "buyOffer":
				order("buyOffer", null, { id: action.offer, picks: action.picks });
				break;
			case "buyCollected":
				order("buyCollected", null, { collection: action.collection, kind: action.kind });
				break;
			case "assist":
				assist(action.id);
				break;
			case "answerHelper":
				order("answerHelper", null, { id: action.id, accept: action.accept });
				break;
			case "claimCollection":
				order("claimCollection", null, { id: action.collection });
				break;
			case "finishPieces":
				order("finishPieces", null, { id: action.collection, buy: action.buy });
				break;
			case "buyLife":
				order("buyLife", null);
				break;
			case "forge":
				order("forge", null, { do: action.do, id: action.id });
				break;
			case "house":
				order("house", null, { do: action.do, id: action.id });
				break;
			case "buyCash":
				order("buyCash", null, { amount: action.amount });
				break;
			case "rename":
				order("rename", null, { name: action.name });
				break;
			case "setWaits":
				order("setWaits", null, { on: action.on });
				break;
			case "setLevel":
				order("setLevel", null, { level: action.level });
				break;
			case "nest":
				order("nest", null, { nest: action.nest, do: action.do, ...(action.resource && { resource: action.resource }) });
				break;
			case "pickUp":
				pickUp(action.id);
				break;
			case "did":
				noteDid(action.watch);
				break;
			case "buyLand":
				order("buyLand", null, { id: action.land, resource: action.resource }, action.land);
				break;
			case "sellStored": case "takeUnit":
				order(action.type, null, { kind: action.kind });
				break;
			case "trade":
				order("trade", null, { resource: action.resource, buy: action.buy });
				break;
			case "startMoving": {
				const thing = things.get(action.id);
				if (!(thing instanceof Building)) return;
				if (!thing.own) return refuse(refusal() ?? "notAllowed");
				endPlacement();
				setTool("select");
				setSelection([]);
				placing.move(thing);
				break;
			}
			case "place":
				placing.place(Math.round(action.x), Math.round(action.y));
				break;
			case "turn": {
				const thing = things.get(action.id);
				if (!(thing instanceof Building) || !thing.server || !thing.own || thing.kind.orientations <= 1) break;
				if (queue?.has(job => job.type === "move" && job.thing === thing)) break;
				request({ type: "move", thing, x: thing.x, y: thing.y, orientation: (thing.orientation + 1) % thing.kind.orientations });
				break;
			}
			case "rotate":
				placing.rotate();
				break;
			case "confirm":
				confirm();
				break;
			case "cancel":
				endPlacement();
				break;
			case "tool":
				if (action.tool === "magic") return;	// needs a spell
				if (action.tool !== "select" && action.tool !== "box" && refusal()) return refuse(refusal()!);
				endPlacement();
				if (action.tool === "collect" || action.tool === "remove") setSelection([]);
				setTool(action.tool);
				break;
			case "askToSell": {
				const thing = things.get(action.id);
				if (!thing) return;
				if (thing.own && thing.kind.sell && !refusal()) events.push({ type: "askToSell", thing });
				else refuse(refusal() ?? "notAllowed");
				break;
			}
			case "animate":
				animation = action.animation;
				for (const unit of units) unit.animate(animation);
				break;
			case "addUnits": {
				const largest = largestUnits(kinds.values());
				if (!largest.length) return;
				for (let i = 0; i < action.count; i++) {
					const kind = largest[i % largest.length]!.id;
					add({ kind, x: 38 + random() * 24, y: 38 + random() * 24, orientation: 0, ready: null, own: true, enemy: false, activity: null }, false);
				}
				break;
			}
		}
	}

	const time = () => now() + clock;

	learn(known);
	first.island?.ground.forEach((piece, i) => {
		if (piece === SEA) grid.add({ kind: { width: PIECE, height: PIECE }, x: (i % PIECES + 1) * PIECE - 1, y: (Math.floor(i / PIECES) + 1) * PIECE - 1 });
	});
	for (const item of items) add(item);
	findHelpable();
	rehearse(finder);
	if (arena) begin(arena);
	if (rulesOfRaid) raid = new Raid(rulesOfRaid, things.values(), () => { events.push({ type: "raid" }); });
	events.length = 0;	// nobody can listen yet

	return {
		size: SIZE,
		get land() { return status.land; },
		kind: id => kinds.get(id) ?? null,
		get status() { return status; },
		drops,
		things,
		selection,
		get placement() { return placing.current; },
		get tool() { return tool; },
		spellbook,
		get spell() { return spell && { id: spell.id, area: spell.does[spellLevel(spell.id)]?.area ?? 1 }; },
		get helpable() { return helpable; },
		get scene() { return bosses.scene; },
		get survival() { return survival; },
		get raid() { return raid; },
		time,

		dispatch(action) {
			act(action);
			queue?.next();
			sendEvents();
		},

		update(seconds) {
			bosses.update(seconds);
			const isPaused = !!bosses.scene || isOver() || raided;
			if (!isPaused && !survived) survival?.update(seconds);
			if (!isPaused) for (const unit of units) if (!fights.isStuck(unit)) unit.update(seconds, random, grid);
			if (!queue || closed) return sendEvents();
			training.update(time(), now(), finishTraining);
			if (!isPaused) {
				errands.update(seconds, arrived);
				fights.update(seconds);
				settle();
				if (raid) {
					raid.update(seconds);
					if (raid.isOver || isDefeated()) endRaid();
				}
				sendDead(seconds);
			}
			sendDid(seconds);
			queue.next();
			sendEvents();
		},

		listen(listener) {
			const entry = { call: listener };	// the same function can listen twice
			listeners.add(entry);
			return () => { listeners.delete(entry); };
		},
	};
};

let rehearsed = false;

/** Browsers run new code slowly at first. Without this the first order of the player takes several frames. */
function rehearse(finder: Pathfinder) {
	if (rehearsed) return;
	rehearsed = true;
	const kind = { id: 0, unit: true, width: 1, height: 1, velocity: 1 } as Kind;
	const group = Array.from({ length: 50 }, (_, i) => new Unit(0, kind, { kind: 0, x: i * 2, y: i * 37 % SIZE, orientation: 0, ready: null, own: true, enemy: false, activity: null }, false));
	for (let i = 0; i < REHEARSALS; i++) {
		finder.spread(group, { x: i * 7 % SIZE, y: i * 41 % SIZE }).forEach((path, n) => { if (path) group[n]!.walk(path, finder.grid); });
	}
}

function areNeighbours(a: Footprint, b: Footprint) {
	return a.x - a.kind.width <= b.x && b.x - b.kind.width <= a.x && a.y - a.kind.height <= b.y && b.y - b.kind.height <= a.y;
}

/** Those with the shortest way first. */
function nearest(group: readonly Unit[], paths: readonly (Path | null)[]) {
	const length = (path: Path | null) => path?.length ?? Infinity;
	return group.map((unit, i) => [unit, paths[i]!] as const).sort(([, a], [, b]) => length(a) - length(b) || 0);
}
