import type { AnimationId, CreateWorld, Direction, GameEvent, Kind, Orientation, Thing } from "./types.ts";

const SIZE = 100;
const WALK: AnimationId = 1;
const SPEED = 0.35;	// tiles per second for a velocity of 1
const ROAM = 6;	// how far away the next target can be
const LARGEST = 4;	// kinds used by addUnits

type Random = () => number;

class Building implements Thing {
	readonly direction: Direction;
	readonly mirrored = false;
	readonly animation: AnimationId = 0;

	constructor(readonly id: number, readonly kind: Kind, readonly x: number, readonly y: number, readonly orientation: Orientation) {
		this.direction = orientation as Direction;
	}
}

class Unit implements Thing {
	direction: Direction = 3;
	mirrored = false;
	private walking = false;	// has a target
	private targetX = 0;
	private targetY = 0;

	constructor(readonly id: number, readonly kind: Kind, public x: number, public y: number, readonly orientation: Orientation, public animation: AnimationId) {}

	walk(seconds: number, random: Random) {
		if (!this.walking) this.chooseTarget(random);
		const dx = this.targetX - this.x, dy = this.targetY - this.y, distance = Math.hypot(dx, dy);
		const step = seconds * this.kind.velocity * SPEED;
		if (distance <= step) {
			this.x = this.targetX;
			this.y = this.targetY;
			this.walking = false;
			return;
		}
		this.x += dx / distance * step;
		this.y += dy / distance * step;
	}

	private chooseTarget(random: Random) {
		this.targetX = near(this.x, random);
		this.targetY = near(this.y, random);
		this.walking = true;
		const dx = this.targetX - this.x, dy = this.targetY - this.y;
		if (dx === 0 && dy === 0) return;
		// The path is straight, so it is enough to do this once.
		const screenX = dx - dy, screenY = (dx + dy) / 2;
		this.direction = Math.round(Math.atan2(Math.abs(screenX), -screenY) / Math.PI * 4) as Direction;
		this.mirrored = screenX < 0;
	}
}

function near(position: number, random: Random) {
	return Math.min(SIZE - 2, Math.max(1, position + (random() * 2 - 1) * ROAM));
}

function largestUnits(kinds: Iterable<Kind>) {
	return [...kinds]
		.filter(kind => kind.unit)
		.sort((a, b) => b.width * b.height - a.width * a.height || a.id - b.id)
		.slice(0, LARGEST);
}

export const createWorld: CreateWorld = (village, { random = Math.random } = {}) => {
	const kinds = new Map<number, Kind>();
	for (const [id, kind] of Object.entries(village.kinds)) kinds.set(Number(id), { ...kind, id: Number(id) });
	const largest = largestUnits(kinds.values());

	const things = new Map<number, Thing>();
	const units: Unit[] = [];
	const listeners = new Set<{ readonly call: (event: GameEvent) => void }>();
	let nextId = 1;
	let animation: AnimationId = 0;	// of all units

	function emit(event: GameEvent) {
		// A copy, because listeners can come and go during the calls.
		for (const listener of [...listeners]) if (listeners.has(listener)) listener.call(event);
	}

	function add(kind: Kind, x: number, y: number, orientation: Orientation) {
		const id = nextId++;
		let thing: Thing;
		if (kind.unit) {
			const unit = new Unit(id, kind, x, y, orientation, animation);
			units.push(unit);
			thing = unit;
		} else {
			thing = new Building(id, kind, x, y, orientation);
		}
		things.set(id, thing);
		emit({ type: "added", thing });
	}

	for (const [id, x, y, orientation] of village.items) {
		const kind = kinds.get(id);
		if (kind) add(kind, x, y, orientation);
	}

	return {
		size: SIZE,
		level: village.level,
		things,

		dispatch(action) {
			switch (action.type) {
				case "animate":
					animation = action.animation;
					for (const unit of units) unit.animation = animation;
					break;
				case "addUnits":
					if (!largest.length) return;
					for (let i = 0; i < action.count; i++) {
						add(largest[i % largest.length]!, 38 + random() * 24, 38 + random() * 24, 0);
					}
					break;
			}
		},

		update(seconds) {
			if (animation !== WALK) return;
			for (const unit of units) unit.walk(seconds, random);
		},

		listen(listener) {
			const entry = { call: listener };	// the same function can listen twice
			listeners.add(entry);
			return () => { listeners.delete(entry); };
		},
	};
};
