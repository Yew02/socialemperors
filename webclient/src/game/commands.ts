// What still has to be told to the server, one command at a time.
import type { Building, Entity, Unit } from "./units.ts";
import type { Command, CommandResult, Kind, Orientation, Tile, WorldOptions } from "./types.ts";

export type Job =
	| { readonly type: "walk"; readonly targets: Map<Unit, { readonly x: Tile; readonly y: Tile }> }
	| { readonly type: "move"; readonly thing: Building; readonly x: Tile; readonly y: Tile; readonly orientation: Orientation }
	| { readonly type: "build"; readonly kind: Kind; readonly x: Tile; readonly y: Tile; readonly orientation: Orientation }
	| { readonly type: "collect" | "sell"; readonly thing: Entity };

type Send = NonNullable<WorldOptions["send"]>;

export class CommandQueue {
	readonly #waiting: Job[] = [];
	#sent: Job | null = null;

	/** `answered`: result null means that there was nothing to send any more. */
	constructor(readonly send: Send, readonly answered: (job: Job, result: CommandResult | null) => void) {}

	add(job: Job) { this.#waiting.push(job); }

	/** Whether there is such a job, sent or not. */
	has(test: (job: Job) => boolean) { return this.#sent !== null && test(this.#sent) || this.#waiting.some(test); }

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
		for (const job of this.#sent ? [this.#sent, ...this.#waiting] : this.#waiting) {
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
			return { type: "build", kind: job.kind.id, x: job.x, y: job.y, orientation: job.orientation };
		default:
			return job.thing.removed ? null : { type: job.type, item: ref(job.thing) };
	}
}

function ref({ server }: Entity) {
	const { kind, x, y } = server!;	// without the other fields of ItemData
	return { kind, x, y };
}
