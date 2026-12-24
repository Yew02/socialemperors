// The village: what is there, what the player does with it, and what the server says about it.
import { exchange, findThings } from "./changes.ts";
import { CommandQueue } from "./commands.ts";
import { Grid, SIZE, tileX, tileY } from "./grid.ts";
import { Pathfinder } from "./path.ts";
import { Placing } from "./placement.ts";
import { select } from "./selection.ts";
import { Building, largestUnits, Unit } from "./units.ts";
import type { Job } from "./commands.ts";
import type { Point } from "./path.ts";
import type { Entity } from "./units.ts";
import type {
	Action, AnimationId, Change, CommandResult, CreateWorld, GameEvent, ItemData, Kind, Refusal, Status, VillageData,
} from "./types.ts";

type Success = Extract<CommandResult, { ok: true }>;
type Failure = Extract<CommandResult, { ok: false }>;

const REHEARSALS = 20;
/** After these nothing can be done until the village is opened again. */
const FINAL: readonly Refusal[] = ["takenOver", "readOnly", "offline"];

export const createWorld: CreateWorld = (village, { random = Math.random, now = () => Date.now() / 1000, send } = {}) => {
	const grid = new Grid(village.land), finder = new Pathfinder(grid);
	const kinds = new Map<number, Kind>();
	const things = new Map<number, Entity>();
	const units: Unit[] = [];
	const selection = new Set<number>();
	const placing = new Placing(grid, obstacles, () => events.push({ type: "placement" }));
	const queue = send && !village.readOnly ? new CommandQueue(send, answered) : null;
	const { player, readOnly, level, xp, levelStart, nextLevel, resources } = village;
	let status: Status = { player, readOnly, level, xp, levelStart, nextLevel, resources };
	let clock = village.time - now();	// server clock - local clock
	let nextId = 1;
	let animation: AnimationId = 0;	// of units that are added
	let confirmed: Job | null = null;	// what the placement waits for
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
	function add(item: ItemData, known = true) {
		const kind = kinds.get(item.kind);
		if (!kind) return;
		let thing: Entity;
		if (kind.unit) {
			thing = new Unit(nextId++, kind, item, known);
			thing.animate(animation);
			units.push(thing);
		} else {
			thing = new Building(nextId++, kind, item);
			grid.add(thing);
		}
		things.set(thing.id, thing);
		events.push({ type: "added", thing });
	}

	function remove(thing: Entity) {
		thing.removed = true;
		things.delete(thing.id);
		if (thing instanceof Unit) units.splice(units.indexOf(thing), 1);
		else grid.remove(thing);
		events.push({ type: "removed", thing });
		if (selection.delete(thing.id)) events.push({ type: "selection" });
		if (placing.current?.thing === thing) endPlacement();
	}

	function setSelection(ids: readonly number[]) {
		if (ids.length === selection.size && ids.every(id => selection.has(id))) return;
		selection.clear();
		for (const id of ids) selection.add(id);
		events.push({ type: "selection" });
	}

	// ---- walking ----

	function walk(group: readonly Unit[], target: Point) {
		const targets = new Map<Unit, Point>();
		finder.spread(group, target).forEach((path, i) => {
			if (!path) return;
			const unit = group[i]!, end = path.at(-1)!;
			unit.walk(path, grid);
			if (!unit.server || !unit.own || !queue || closed) return;
			queue.forgetOrders(unit);
			targets.set(unit, { x: tileX(end), y: tileY(end) });
		});
		if (targets.size) queue!.add({ type: "walk", targets });
	}

	/** Units that are not on the way to where the server has them go there, unless they have a newer order. */
	function goBack(group: Iterable<Unit>) {
		const lost = [...new Set(group)].filter(unit => !unit.removed && !unit.wandering && !queue!.hasOrder(unit)
			&& (unit.endX !== unit.server!.x || unit.endY !== unit.server!.y));
		finder.routes(lost, lost.map(unit => unit.server!)).forEach((path, i) => {
			const unit = lost[i]!;
			if (path && unit.kind.velocity > 0) unit.walk(path, grid);
			else unit.place(unit.server!.x, unit.server!.y);
		});
	}

	/** Buildings that are not there yet, and units: they are in the way where the server has them, not where they are shown. */
	function* obstacles() {
		if (queue) yield* queue.sites(confirmed);
		for (const unit of units) {
			if (!unit.server) continue;
			const { x, y } = queue ? queue.placeOf(unit) : unit.server;
			yield { kind: unit.kind, x, y };
		}
	}

	/** After a building was put in the way of units, or where they shall stand. */
	function avoidBuildings() {
		const hasRoom = ({ kind, endX, endY }: Unit) => grid.hasRoom(kind, endX, endY);
		const stuck = units.filter(unit => unit.obstructed(grid) || !unit.wandering && queue!.hasOrder(unit) && !hasRoom(unit));
		if (!stuck.length) return;
		const targets = stuck.map(({ endX, endY }) => ({ x: endX, y: endY }));
		const lost: number[] = [];
		finder.routes(stuck, targets).forEach((path, i) => {
			if (path && hasRoom(stuck[i]!)) stuck[i]!.walk(path, grid);
			else lost.push(i);
		});
		if (lost.length) walk(lost.map(i => stuck[i]!), targets[lost[0]!]!);
	}

	// ---- server ----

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
		events.push(resource ? { type: "refused", reason, resource } : { type: "refused", reason });
		const jobs = [job];
		if (FINAL.includes(reason)) {
			closed = reason;
			jobs.push(...queue!.clear());
			endPlacement();
		} else if (confirmed === job) {
			confirmed = null;
			placing.wait(false);
		}
		goBack(jobs.flatMap(job => job.type === "walk" ? [...job.targets.keys()] : []));
		placing.refresh();
	}

	function succeeded(job: Job, result: Success) {
		const before = status;
		status = { ...status, ...result.status };
		if (!sameStatus(before, status)) events.push({ type: "status" });
		learn(result.kinds);
		if (job.type === "build" && !kinds.has(job.kind.id)) kinds.set(job.kind.id, job.kind);

		apply(result.changes, job);
		if (job.type === "walk") {
			exchange(job.targets);
			goBack(job.targets.keys());
		}
		if (confirmed === job) {
			confirmed = null;
			const { kind, thing } = placing.current!;
			// Walls and decorations: the player usually wants more of them.
			if (!thing && kind.width === 1 && kind.height === 1) placing.wait(false);
			else placing.end();
		}
		if (result.changes.some(change => change.type !== "removed" && !kinds.get(change.item.kind)?.unit)) avoidBuildings();
		placing.refresh();
		if (job.type === "collect") {
			const { resource } = job.thing.kind.collect!;	// its amount is only for one worker and one hour
			const amount = status.resources[resource] - before.resources[resource];
			events.push({ type: "collected", thing: job.thing, gained: { resource, amount } });
		}
	}

	function apply(changes: readonly Change[], job: Job) {
		const found = findThings(changes, things.values(), job);
		changes.forEach((change, i) => {
			const thing = found[i];
			if (change.type === "removed") {
				if (thing) remove(thing);
			} else if (!thing) {
				add(change.item);
			} else if (thing.kind.id !== change.item.kind) {
				remove(thing);	// the kind of a thing never changes for the other layers
				add(change.item);
			} else {
				update(thing, change.item, job);
			}
		});
	}

	function update(thing: Entity, item: ItemData, job: Job) {
		const { x, y, orientation, ready, own } = item;
		thing.server = item;
		thing.ready = ready;
		thing.own = own;
		if (thing instanceof Unit) {
			if (!own) queue!.dropOrders(thing);
			thing.orientation = orientation;
			const ordered = job.type === "walk" && job.targets.has(thing) || queue!.hasOrder(thing);
			if (!ordered && !thing.wandering && (thing.endX !== x || thing.endY !== y)) thing.place(x, y);
			return;
		}
		grid.remove(thing);
		thing.x = x;
		thing.y = y;
		thing.orientation = orientation;
		grid.add(thing);
	}

	// ---- placement ----

	/** A command that was sent already is still done. */
	function endPlacement() {
		if (confirmed) queue!.withdraw(confirmed);
		confirmed = null;
		placing.end();
	}

	function confirm() {
		const placement = placing.current;
		if (!placement?.allowed || placement.waiting) return;
		const { kind, x, y, orientation } = placement, thing = placement.thing as Building | null;
		if (thing && thing.x === x && thing.y === y && thing.orientation === orientation) return endPlacement();
		const same = (job: Job) => (thing ? job.type === "move" && job.thing === thing : job.type === "build" && job.kind.id === kind.id)
			&& "x" in job && job.x === x && job.y === y && job.orientation === orientation;
		if (queue?.has(same)) return;	// from a placement that was cancelled in the meantime
		const job: Job = thing ? { type: "move", thing, x, y, orientation } : { type: "build", kind, x, y, orientation };
		if (!request(job)) return endPlacement();
		confirmed = job;
		placing.wait(true);
	}

	// ---- actions ----

	function act(action: Action) {
		switch (action.type) {
			case "select":
				setSelection(select(selection, action.ids, action.add ?? false, things));
				break;
			case "walk": {
				let group = [...selection].map(id => things.get(id)).filter(thing => thing instanceof Unit && thing.own && thing.kind.velocity > 0) as Unit[];
				if (closed && group.some(unit => unit.server)) {
					refuse(closed);
					group = group.filter(unit => !unit.server);
				}
				if (group.length) walk(group, action);
				placing.refresh();
				break;
			}
			case "collect": {
				const thing = things.get(action.id);
				if (!thing?.server) return;
				if (!thing.own) return refuse(refusal() ?? "notAllowed");
				if (!thing.kind.collect || thing.ready === null || thing.ready > time()) return;
				if (!queue?.has(job => job.type === "collect" && job.thing === thing)) request({ type: "collect", thing });
				break;
			}
			case "sell": {
				const thing = things.get(action.id);
				if (!thing?.server || queue?.has(job => job.type === "sell" && job.thing === thing)) return;
				if (thing.own && thing.kind.sell || refusal()) request({ type: "sell", thing });
				else refuse("notAllowed");
				break;
			}
			case "startBuilding":
				endPlacement();
				setSelection([]);
				placing.build(action.kind);
				break;
			case "startMoving": {
				const thing = things.get(action.id);
				if (!(thing instanceof Building)) return;
				if (!thing.own) return refuse(refusal() ?? "notAllowed");
				endPlacement();
				setSelection([]);
				placing.move(thing);
				break;
			}
			case "place":
				placing.place(Math.round(action.x), Math.round(action.y));
				break;
			case "rotate":
				placing.rotate();
				break;
			case "confirm":
				confirm();
				break;
			case "cancel":
				endPlacement();
				break;
			case "animate":
				animation = action.animation;
				for (const unit of units) unit.animate(animation);
				break;
			case "addUnits": {
				const largest = largestUnits(kinds.values());
				if (!largest.length) return;
				for (let i = 0; i < action.count; i++) {
					const kind = largest[i % largest.length]!.id;
					add({ kind, x: 38 + random() * 24, y: 38 + random() * 24, orientation: 0, ready: null, own: true }, false);
				}
				break;
			}
		}
	}

	const time = () => now() + clock;

	learn(village.kinds);
	for (const item of village.items) add(item);
	rehearse(finder);
	events.length = 0;	// nobody can listen yet

	return {
		size: SIZE,
		land: village.land,
		get status() { return status; },
		things,
		selection,
		get placement() { return placing.current; },
		time,

		dispatch(action) {
			act(action);
			queue?.next();
			sendEvents();
		},

		update(seconds) {
			for (const unit of units) unit.update(seconds, random, grid);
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
	const kind: Kind = { id: 0, name: "", image: "", unit: true, width: 1, height: 1, orientations: 1, velocity: 1, life: 1, attack: 0, sell: null, collect: null };
	const group = Array.from({ length: 50 }, (_, i) => new Unit(0, kind, { kind: 0, x: i * 2, y: i * 37 % SIZE, orientation: 0, ready: null, own: true }, false));
	for (let i = 0; i < REHEARSALS; i++) {
		finder.spread(group, { x: i * 7 % SIZE, y: i * 41 % SIZE }).forEach((path, n) => { if (path) group[n]!.walk(path, finder.grid); });
	}
}

function sameStatus(a: Status, b: Status) {
	return a.level === b.level && a.xp === b.xp && a.levelStart === b.levelStart && a.nextLevel === b.nextLevel
		&& Object.entries(a.resources).every(([name, amount]) => b.resources[name as keyof Status["resources"]] === amount);
}
