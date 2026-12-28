// The things on the map and how units move.
import { SIZE, tileX, tileY } from "./grid.ts";
import type { Grid } from "./grid.ts";
import type { Path } from "./path.ts";
import type { Activity, Ailment, AnimationId, Direction, ItemData, ItemRef, Kind, Orientation, Skills, Thing, Tile, Time } from "./types.ts";

export const WALK: AnimationId = 1, ATTACK: AnimationId = 2;
const SPEED = 0.35;	// tiles per second for a velocity of 1
const ROAM = 6;	// how far away the next target can be while wandering
const LARGEST = 4;	// kinds used by addUnits

const AHEAD: readonly (readonly [number, number])[] = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1]];	// by Direction

export type Random = () => number;
export type Entity = Building | Unit;

export class Building implements Thing {
	readonly mirrored = false;
	readonly animation: AnimationId = 0;
	readonly lift = 0;
	readonly ailments: readonly Ailment[] = [];
	readonly skills = null;
	readonly summoned = false;
	readonly copy = false;
	readonly hidden = false;
	readonly size = 1;
	readonly recharging = false;
	readonly turned = null;
	look: number;
	removed = false;
	/** How the server knows it. */
	server: ItemRef;
	x: Tile;
	y: Tile;
	orientation: Orientation;
	ready: Time | null;
	own: boolean;
	enemy: boolean;
	life: number;
	activity: Activity | null;

	constructor(readonly id: number, readonly kind: Kind, item: ItemData) {
		this.server = item;
		this.x = item.x;
		this.y = item.y;
		this.orientation = item.orientation;
		this.ready = item.ready;
		this.own = item.own;
		this.enemy = item.enemy;
		this.life = kind.life;
		this.activity = item.activity;
		this.look = item.look ?? 0;
	}

	/** A gate that was opened on an island: units can walk through it. */
	get open() { return this.orientation >= 2 && this.kind.orientations === 2; }

	get direction() { return this.orientation as Direction; }
}

export class Unit implements Thing {
	direction: Direction = 3;
	mirrored = false;
	/** Shown instead of everything else, for special attacks and for those who lie on the ground. */
	pose: AnimationId | null = null;
	lift = 0;
	/** src/game/powers.ts: how much larger it is, and whether it is invisible for enemies */
	size: number;
	hidden = false;
	/** Times those of its kind */
	speed = 1;
	reach = 1;
	ailments: readonly Ailment[] = [];
	skills: Skills | null = null;
	summoned = false;
	copy = false;
	recharging = false;
	readonly look = 0;
	/** It fights for the other side for a while: whose it was */
	turned: { readonly own: boolean; readonly enemy: boolean } | null = null;
	removed = false;
	/** How the server knows it, not where it is shown. null: only for tests, the server does not know it. */
	server: ItemRef | null;
	x: number;
	y: number;
	orientation: Orientation;
	ready: Time | null;
	own: boolean;
	enemy: boolean;
	life: number;
	activity: Activity | null;
	wandering = false;

	#animation: AnimationId = 0;
	#path: Path | null = null;
	#at = 0;	// index in the path of the point it walks to
	// The point it walks to, on a path or while wandering
	#targetX = 0;
	#targetY = 0;
	#roaming = false;	// has a target for wandering

	constructor(readonly id: number, readonly kind: Kind, item: ItemData, known: boolean) {
		this.server = known ? item : null;
		this.x = item.x;
		this.y = item.y;
		this.orientation = item.orientation;
		this.ready = item.ready;
		this.own = item.own;
		this.enemy = item.enemy;
		this.life = kind.life;
		this.size = kind.size ?? 1;
		this.activity = item.activity;
	}

	get animation() { return this.pose ?? this.#animation; }
	set animation(animation: AnimationId) { this.#animation = animation; }

	get walking() { return this.#path !== null; }
	/** Where it will stand in the end. */
	get endX() { return this.#path ? tileX(this.#path.at(-1)!) : this.x; }
	get endY() { return this.#path ? tileY(this.#path.at(-1)!) : this.y; }

	walk(path: Path, grid: Grid) {
		this.wandering = this.#roaming = false;
		this.#path = path;
		this.#at = -1;
		if (this.x === tileX(path[0]!) && this.y === tileY(path[0]!)) {
			if (path.length === 1) return this.#stop();
			this.#at = 0;
		}
		this.animation = WALK;
		this.#chooseNext(grid);
	}

	/** Puts it there at once. */
	place(x: number, y: number) {
		if (this.#path) this.#stop();
		this.#roaming = false;
		this.x = x;
		this.y = y;
	}

	/** Stops where it is, perhaps between two tiles. */
	halt() { if (this.#path) this.#stop(); }

	/** Turns to the middle of something. */
	face({ x, y, kind }: Pick<Thing, "x" | "y" | "kind">) {
		this.#look(x - (kind.width - 1) / 2 - this.x + (this.kind.width - 1) / 2, y - (kind.height - 1) / 2 - this.y + (this.kind.height - 1) / 2);
	}

	/** Tiles per step in the direction it looks to */
	get ahead(): readonly [number, number] {
		const [x, y] = AHEAD[this.direction]!;
		return this.mirrored ? [y, x] : [x, y];
	}

	/** Does not disturb a unit that walks for the player. */
	animate(animation: AnimationId) {
		if (this.#path) return;
		this.animation = animation;
		this.wandering = animation === WALK;
	}

	update(seconds: number, random: Random, grid: Grid) {
		if (this.#path) this.#follow(seconds * this.kind.velocity * this.speed * SPEED, this.#path, grid);
		else if (this.wandering) this.#wander(seconds * this.kind.velocity * SPEED, random);
	}

	/** Whether a building is in the way now. */
	obstructed(grid: Grid): boolean {
		const path = this.#path;
		if (!path) return false;
		for (let i = Math.max(this.#at, 0); i < path.length; i++) {
			const x = tileX(path[i]!), y = tileY(path[i]!), next = path[i + 1] ?? path[i]!;
			if (!grid.sees(x, y, tileX(next), tileY(next))) return true;	// also if it would cut a corner now
		}
		return !grid.blocked(Math.round(this.x), Math.round(this.y)) && !grid.sees(this.x, this.y, this.#targetX, this.#targetY);
	}

	#stop() {
		this.#path = null;
		this.animation = 0;
	}

	#follow(step: number, path: Path, grid: Grid) {
		for (;;) {
			const distance = Math.hypot(this.#targetX - this.x, this.#targetY - this.y);
			if (distance > step) return this.#step(step / distance);
			this.x = this.#targetX;
			this.y = this.#targetY;
			step -= distance;
			if (this.#at === path.length - 1) return this.#stop();
			this.#chooseNext(grid);
		}
	}

	/** The furthest point of the path that can be seen from here, or nearly: units do not walk in zigzag. */
	#chooseNext(grid: Grid) {
		const path = this.#path!, last = path.length - 1;
		const sees = (i: number) => grid.sees(this.x, this.y, tileX(path[i]!), tileY(path[i]!));
		let next = this.#at + 1;	// always possible
		if (sees(last)) next = last;
		else for (let hidden = last; hidden - next > 1;) {
			const middle = (next + hidden) >> 1;
			if (sees(middle)) next = middle;
			else hidden = middle;
		}
		this.#at = next;
		this.#aim(tileX(path[next]!), tileY(path[next]!));
	}

	#wander(step: number, random: Random) {
		if (!this.#roaming) {
			this.#aim(near(this.x, random), near(this.y, random));
			this.#roaming = true;
		}
		const distance = Math.hypot(this.#targetX - this.x, this.#targetY - this.y);
		if (distance > step) return this.#step(step / distance);
		this.x = this.#targetX;
		this.y = this.#targetY;
		this.#roaming = false;
	}

	#step(part: number) {
		this.x += (this.#targetX - this.x) * part;
		this.y += (this.#targetY - this.y) * part;
	}

	#aim(x: number, y: number) {
		this.#targetX = x;
		this.#targetY = y;
		this.#look(x - this.x, y - this.y);
	}

	#look(dx: number, dy: number) {
		if (dx === 0 && dy === 0) return;
		const screenX = dx - dy, screenY = (dx + dy) / 2;
		this.direction = Math.round(Math.atan2(Math.abs(screenX), -screenY) / Math.PI * 4) as Direction;
		this.mirrored = screenX < 0;
	}
}

function near(position: number, random: Random) {
	return Math.min(SIZE - 2, Math.max(1, position + (random() * 2 - 1) * ROAM));
}

export function largestUnits(kinds: Iterable<Kind>) {
	return [...kinds]
		.filter(kind => kind.unit)
		.sort((a, b) => b.width * b.height - a.width * a.height || a.id - b.id)
		.slice(0, LARGEST);
}
