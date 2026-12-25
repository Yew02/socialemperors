// What still has to be told to the server, one command at a time.
import { freePlaces } from "./errands.ts";
import type { Building, Entity, Unit } from "./units.ts";
import type { Command, CommandResult, Kind, Orientation, Tile, WorldOptions } from "./types.ts";

/** Everything that is only passed on. */
export interface Order {
	readonly type: Exclude<Command["type"], "move" | "fight" | "build" | "placeStored" | "enter" | "capture">;
	/** null: it is not about something on the map */
	readonly thing: Entity | null;
	/** Fields of the command in addition to type and item. */
	readonly more: object;
	/** Orders with the same key want the same. */
	readonly key: string;
	/** Asked just before it is sent. */
	readonly possible: () => boolean;
}

export type Job = Order
	| { readonly type: "walk"; readonly targets: Map<Unit, { readonly x: Tile; readonly y: Tile }> }
	| { readonly type: "move"; readonly thing: Building; readonly x: Tile; readonly y: Tile; readonly orientation: Orientation }
	| { readonly type: "build"; readonly kind: Kind; readonly stored: boolean; readonly x: Tile; readonly y: Tile; readonly orientation: Orientation }
	/** Or to catch it, if it is an animal. */
	| { readonly type: "enter"; target: Entity; units: readonly Unit[] }
	/** They are not on the map any more, but the server does not know it yet. */
	| { readonly type: "fight"; readonly killed: readonly Entity[]; readonly lost: readonly Entity[] };

type Send = NonNullable<WorldOptions["send"]>;

export class CommandQueue {
	readonly #waiting: Job[] = [];
	#sent: Job | null = null;

	/** `answered`: result null means that there was nothing to send any more. */
	constructor(readonly send: Send, readonly answered: (job: Job, result: CommandResult | null) => void) {}

	add(job: Job) { this.#waiting.push(job); }

	/** Whether there is such a job, sent or not. */
	has(test: (job: Job) => boolean) { return this.#sent !== null && test(this.#sent) || this.#waiting.some(test); }

	/** How many orders like this are not answered yet. */
	count(key: string) { return this.#all().filter(job => "key" in job && job.key === key).length; }

	/** Forgets orders like this that were not sent yet. */
	withdrawAll(key: string) {
		for (const job of [...this.#waiting]) if ("key" in job && job.key === key) this.withdraw(job);
	}

	/** Units that are about to go inside. */
	entering(target: Entity): readonly Unit[] {
		return this.#all().flatMap(job => job.type === "enter" && job.target === target ? job.units : []);
	}

	/** The target is gone, or was replaced by another one. */
	replaceTarget(old: Entity, target: Entity | null) {
		for (const job of this.#waiting) {
			if (job.type !== "enter" || job.target !== old) continue;
			if (target) job.target = target;
			else job.units = [];
		}
	}

	/** The unit does not go inside, if this was not sent yet. */
	stopEntering(unit: Unit) {
		for (const job of this.#waiting) if (job.type === "enter") job.units = job.units.filter(other => other !== unit);
	}

	/** Whether the unit has an order that was not sent yet. */
	hasOrder(unit: Unit) { return this.#waiting.some(job => job.type === "walk" && job.targets.has(unit)); }

	/** Where the server has the unit, or will have it after all orders. */
	placeOf(unit: Unit): { readonly x: Tile; readonly y: Tile } {
		for (let i = this.#waiting.length - 1; i >= 0; i--) {
			const job = this.#waiting[i]!, target = job.type === "walk" && job.targets.get(unit);
			if (target) return target;
		}
		return this.#sent?.type === "walk" && this.#sent.targets.get(unit) || unit.server!;
	}

	/** Where buildings will be after all jobs, but not after this one. */
	*sites(except: Job | null) {
		for (const job of this.#all()) {
			if (job === except) continue;
			if (job.type === "build") yield job;
			else if (job.type === "move") yield { kind: job.thing.kind, x: job.x, y: job.y };
		}
	}

	/**
	 * Forgets orders that were not sent yet, because there is a newer one. Not those before another job:
	 * the unit may have made room for a building.
	 */
	forgetOrders(unit: Unit) {
		for (let i = this.#waiting.length - 1; i >= 0; i--) {
			const job = this.#waiting[i]!;
			if (job.type !== "walk") return;
			job.targets.delete(unit);
		}
	}

	/** Forgets orders to places where a building stands by now. */
	dropBlocked(isBlocked: (unit: Unit, target: { readonly x: number; readonly y: number }) => boolean) {
		for (const job of this.#waiting) {
			if (job.type === "walk") for (const [unit, target] of job.targets) if (isBlocked(unit, target)) job.targets.delete(unit);
		}
	}

	/** Forgets all orders that were not sent yet, because the unit does not take any now. */
	dropOrders(unit: Unit) {
		for (const job of this.#waiting) if (job.type === "walk") job.targets.delete(unit);
	}

	/** Forgets a job if it was not sent yet. */
	withdraw(job: Job) {
		const index = this.#waiting.indexOf(job);
		if (index >= 0) this.#waiting.splice(index, 1);
	}

	/** Forgets everything that was not sent yet. */
	clear(): Job[] { return this.#waiting.splice(0); }

	#all(): readonly Job[] { return this.#sent ? [this.#sent, ...this.#waiting] : this.#waiting; }

	/**
	 * Sends the next command if none is on its way. The command is made only now,
	 * because the answer to the one before can change how the server knows a thing.
	 */
	next() {
		while (!this.#sent && this.#waiting.length) {
			const job = this.#waiting.shift()!, command = commandFor(job);
			if (!command) {
				this.answered(job, null);
				continue;
			}
			this.#sent = job;
			const finish = (result: CommandResult) => {
				this.#sent = null;
				this.answered(job, result);
			};
			this.send(command).catch((): CommandResult => ({ ok: false, time: null, reason: "offline" })).then(finish);
		}
	}
}

function commandFor(job: Job): Command | null {
	switch (job.type) {
		case "walk": {
			for (const [unit, { x, y }] of job.targets) {
				if (unit.removed || !unit.server || unit.server.x === x && unit.server.y === y) job.targets.delete(unit);
			}
			if (!job.targets.size) return null;
			return { type: "move", moves: [...job.targets].map(([unit, { x, y }]) => ({ item: ref(unit), x, y, orientation: unit.orientation })) };
		}
		case "move":
			if (job.thing.removed) return null;
			return { type: "move", moves: [{ item: ref(job.thing), x: job.x, y: job.y, orientation: job.orientation }] };
		case "build":
			return { type: job.stored ? "placeStored" : "build", kind: job.kind.id, x: job.x, y: job.y, orientation: job.orientation };
		case "fight":	// the answer to an earlier command can have changed how the server knows them
			return { type: "fight", killed: job.killed.map(ref), lost: job.lost.map(ref) };
		case "enter":
			job.units = job.units.filter(unit => !unit.removed && unit.own).slice(0, freePlaces(job.target));
			if (job.target.removed || !job.units.length) return null;
			if (job.target.kind.animal) return { type: "capture", unit: ref(job.units[0]!), target: ref(job.target) };
			return { type: "enter", units: job.units.map(ref), target: ref(job.target) };
		default:
			if (job.thing?.removed || !job.possible()) return null;
			return { type: job.type, ...(job.thing && { item: ref(job.thing) }), ...job.more } as Command;
	}
}

function ref({ server }: Entity) {
	const { kind, x, y } = server!;	// without the other fields of ItemData
	return { kind, x, y };
}
