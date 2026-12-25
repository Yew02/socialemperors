// Finds ways around buildings. A group shares one search that starts at the target, so 100 units cost about as much as one.
import { ROW, SIZE, tileAt, TILES, tileX, tileY } from "./grid.ts";
import type { Footprint, Grid } from "./grid.ts";

export interface Point { readonly x: number; readonly y: number }
/** Numbers of tiles from the start to the end, each next to the one before. A single one: straight there. */
export type Path = readonly number[];

const STRAIGHT = 10, DIAGONAL = 14;
const ROUNDS = 6;	// searches until units share a place around a target
const INSIDE = 30;	// per tile inside of buildings, so that units take a short way out

const clamp = (value: number) => Math.min(SIZE - 1, Math.max(0, Math.round(value)));
/** The nearest tile of the map. */
const tileOf = ({ x, y }: Point) => tileAt(clamp(x), clamp(y));
const isSmall = ({ kind }: Footprint) => kind.width <= 1 && kind.height <= 1;
const distance = (tile: number, { x, y }: Point) => (tileX(tile) - x) ** 2 + (tileY(tile) - y) ** 2;

class Queue {
	readonly tiles = new Int32Array(TILES);
	readonly costs = new Int32Array(TILES);
	first = 0;
	end = 0;

	constructor(readonly step: number) {}
}

export class Pathfinder {
	// Results of the last search
	readonly #cost = new Int32Array(TILES);	// -1: not seen
	readonly #next = new Int32Array(TILES);	// one step closer to the root, the root has itself
	readonly #done = new Uint8Array(TILES);
	readonly #order = new Int32Array(TILES);	// done tiles, nearest first
	#count = 0;

	readonly #wanted = new Uint8Array(TILES);
	readonly #marks = new Uint8Array(TILES);
	/**
	 * Seen tiles, one queue for each length of a step. Each is in the right order by itself, because tiles are done
	 * in the order of their cost. So nothing has to be sorted, and a tile is not more than once in a queue.
	 */
	readonly #straight = new Queue(STRAIGHT);
	readonly #diagonal = new Queue(DIAGONAL);
	readonly #inside = new Queue(INSIDE);

	constructor(readonly grid: Grid) {}

	/**
	 * Ways to different free tiles near the target, or as near as each unit can get. null: it can not go anywhere.
	 * Large units walk through every gap, but at the end there must be room for all of their tiles.
	 */
	spread(units: readonly Footprint[], target: Point): (Path | null)[] {
		const paths: (Path | null)[] = units.map(() => null);
		const starts = units.map(tileOf), goal = { x: clamp(target.x), y: clamp(target.y) };
		let left = units.map((_, i) => i);
		let root = this.#nearestFree(goal, units);
		while (root !== null) {
			this.#search([root], true, left.map(i => starts[i]!), left.every(i => isSmall(units[i]!)) ? left.length : Infinity);
			const reached = left.filter(i => this.#done[starts[i]!]);
			const taken = new Set<number>();
			for (const group of bySize(reached, units)) {
				const ends = this.#places(units[group[0]!]!.kind, group.length, taken);
				if (ends.length) this.#share(group, ends, root, units, (i, end) => { paths[i] = this.#connect(starts[i]!, end); });
			}
			left = left.filter(i => !this.#done[starts[i]!]);
			root = null;
			while (left.length && root === null) {
				root = this.#closest(starts[left[0]!]!, goal);
				if (root === null) left.shift();
			}
		}
		return paths;
	}

	/**
	 * Gives every unit one of the ends. The outer ones first, for the units that lose the least compared to the middle:
	 * those that come from that side.
	 */
	#share(group: readonly number[], ends: readonly number[], root: number, units: readonly Point[], give: (unit: number, end: number) => void) {
		const waiting = [...group];
		const xs = Float64Array.from(group, i => units[i]!.x), ys = Float64Array.from(group, i => units[i]!.y);
		const middles = Float64Array.from(group, i => Math.sqrt(distance(root, units[i]!)));
		for (let n = group.length - 1; n >= 0; n--) {
			const end = ends[n % ends.length]!, x = tileX(end), y = tileY(end);
			let best = 0, least = Infinity;
			for (let k = 0; k <= n; k++) {
				const dx = xs[k]! - x, dy = ys[k]! - y;
				const loss = Math.sqrt(dx * dx + dy * dy) * 0.999 - middles[k]!;	// if equal: the one behind, the others move up
				if (loss < least) {
					least = loss;
					best = k;
				}
			}
			give(waiting[best]!, end);
			waiting[best] = waiting[n]!;
			xs[best] = xs[n]!;
			ys[best] = ys[n]!;
			middles[best] = middles[n]!;
		}
	}

	/** Where units of this size can stand, nearest first. */
	#places(size: Footprint["kind"], count: number, taken: Set<number>): number[] {
		const places: number[] = [];
		let shared: number | null = null;	// only used if there is nothing else
		for (let i = 0; i < this.#count && places.length < count; i++) {
			const tile = this.#order[i]!;
			if (!this.grid.hasRoom(size, tileX(tile), tileY(tile))) continue;
			if (taken.has(tile)) shared ??= tile;
			else places.push(tile);
		}
		for (const tile of places) taken.add(tile);
		return places.length || shared === null ? places : [shared];
	}

	/** Ways to a building, for each unit to the nearest place next to it. If there is none, as near as it can get. */
	approach(units: readonly Footprint[], building: Footprint): (Path | null)[] {
		const paths: (Path | null)[] = units.map(() => null), starts = units.map(tileOf);
		for (const group of bySize(units.map((_, i) => i), units)) {
			const places = this.#around(building, units[group[0]!]!.kind);
			if (!places.length) continue;
			this.#search(places, true, group.map(i => starts[i]!), 0);
			for (const i of group) if (this.#done[starts[i]!]) paths[i] = this.#follow(starts[i]!);
		}
		const left = units.map((_, i) => i).filter(i => !paths[i]);
		if (left.length) this.spread(left.map(i => units[i]!), building).forEach((path, n) => { paths[left[n]!] = path; });
		return paths;
	}

	/**
	 * Ways to places from which something is in range, nobody to one of the `taken` ones. The new places are taken as well.
	 * null: there is no way.
	 */
	surround(units: readonly Footprint[], target: Footprint, range: number, taken: Set<number>): (Path | null)[] {
		const paths: (Path | null)[] = units.map(() => null), starts = units.map(tileOf);
		for (const group of bySize(units.map((_, i) => i), units)) {
			let places = this.#inRange(target, units[group[0]!]!.kind, range), left = group;
			for (let round = 0; left.length && places.length && round < ROUNDS; round++) {
				const free = places.filter(place => !taken.has(place));
				if (free.length) places = free;	// if there is nothing else, they share
				this.#search(places, true, left.map(i => starts[i]!), 0);
				const reached = left.filter(i => this.#done[starts[i]!]).sort((a, b) => this.#cost[starts[a]!]! - this.#cost[starts[b]!]!);
				const used = new Set<number>(), last = round === ROUNDS - 1 || !free.length;
				for (const i of reached) {
					const path = this.#follow(starts[i]!), end = path.at(-1)!;
					if (used.has(end) && !last) continue;
					used.add(end);
					paths[i] = path;
				}
				for (const end of used) taken.add(end);
				left = reached.filter(i => !paths[i]);	// nobody else can get there
			}
		}
		return paths;
	}

	#inRange({ x, y, kind }: Footprint, size: Footprint["kind"], range: number): number[] {
		const left = x - kind.width + 1 - range, right = x + size.width - 1 + range, places: number[] = [];
		for (let row = y - kind.height + 1 - range; row <= y + size.height - 1 + range; row++) {
			for (let column = left; column <= right; column++) {
				const inside = column > left + range - 1 && column < right - range + 1 && row > y - kind.height && row < y + size.height;
				if (!inside && this.grid.hasRoom(size, column, row)) places.push(tileAt(column, row));
			}
		}
		return places;
	}

	/** Where something of this size touches the building. */
	#around({ x, y, kind }: Footprint, size: Footprint["kind"]): number[] {
		const left = x - kind.width, right = x + size.width, top = y - kind.height, bottom = y + size.height, places: number[] = [];
		for (let row = top; row <= bottom; row++) {
			const edge = row === top || row === bottom;
			for (let column = left; column <= right; column += edge ? 1 : right - left) {
				if (this.grid.hasRoom(size, column, row)) places.push(tileAt(column, row));
			}
		}
		return places;
	}

	/** Ways to a tile for each unit. null: there is none. */
	routes(units: readonly Point[], targets: readonly Point[]): (Path | null)[] {
		const paths: (Path | null)[] = units.map(() => null);
		let left: number[] = [];
		units.forEach((unit, i) => {
			const target = targets[i]!;
			if (this.grid.sees(unit.x, unit.y, target.x, target.y)) paths[i] = [tileOf(target)];
			else if (!this.grid.blocked(target.x, target.y)) left.push(i);
		});
		while (left.length) {
			// The others get a way along this search, which can be a detour but does not need a search for each.
			this.#search([tileOf(targets[left[0]!]!)], true, left.flatMap(i => [tileOf(units[i]!), tileOf(targets[i]!)]), 0);
			const found = (i: number) => this.#done[tileOf(units[i]!)] && this.#done[tileOf(targets[i]!)];
			for (const i of left) if (found(i)) paths[i] = this.#connect(tileOf(units[i]!), tileOf(targets[i]!));
			left = left.filter((i, n) => n > 0 && !found(i));
		}
		return paths;
	}

	/** The one on the side of the units if there are several. */
	#nearestFree(goal: Point, units: readonly Point[]): number | null {
		if (!this.grid.blocked(goal.x, goal.y)) return tileOf(goal);
		const middle = { x: 0, y: 0 };
		for (const { x, y } of units) {
			middle.x += x / units.length;
			middle.y += y / units.length;
		}
		let best: number | null = null;
		for (let tile = 0; tile < TILES; tile++) {
			if (this.grid.buildings[tile]) continue;
			const closer = best === null ? -1 : distance(tile, goal) - distance(best, goal);
			if (closer < 0 || closer === 0 && distance(tile, middle) < distance(best!, middle)) best = tile;
		}
		return best;
	}

	/** The free tile closest to the goal that can be reached from here. */
	#closest(start: number, goal: Point): number | null {
		this.#search([start], false, [], Infinity);
		let best: number | null = null;
		for (const tile of this.#order.subarray(0, this.#count)) {
			if (this.grid.buildings[tile]) continue;
			if (best === null || distance(tile, goal) < distance(best, goal)) best = tile;
		}
		return best;
	}

	/** From start to the root. */
	#follow(start: number): Path {
		const path = [start];
		for (let tile = start; tile !== this.#next[tile];) path.push(tile = this.#next[tile]!);
		return path;
	}

	/** From start to end along the last search. Not always the shortest way, but units take every shortcut they see. */
	#connect(start: number, end: number): Path {
		const next = this.#next, marks = this.#marks, last: number[] = [];	// from the end to the root, usually short
		for (let tile = end; ; tile = next[tile]!) {
			last.push(tile);
			marks[tile] = 1;
			if (tile === next[tile]) break;
		}
		const path = [start];
		let meeting = start;
		while (!marks[meeting]) path.push(meeting = next[meeting]!);
		for (const tile of last) marks[tile] = 0;
		for (let i = last.indexOf(meeting) - 1; i >= 0; i--) path.push(last[i]!);
		return path;
	}

	/**
	 * Dijkstra from the roots until all wanted tiles and this many free ones were found, or everything that is connected.
	 * Units can leave a building but not enter one, so the direction matters: `towards` finds ways to the nearest root.
	 */
	#search(roots: readonly number[], towards: boolean, wanted: readonly number[], free: number) {
		const { buildings } = this.grid, done = this.#done, order = this.#order;
		const straight = this.#straight, diagonal = this.#diagonal, inside = this.#inside, queues = [diagonal, inside];
		let missing = 0, count = 0;
		for (const tile of wanted) {
			if (!this.#wanted[tile]) missing++;
			this.#wanted[tile] = 1;
		}
		this.#cost.fill(-1);
		done.fill(0);
		straight.first = straight.end = diagonal.first = diagonal.end = inside.first = inside.end = 0;
		for (const root of roots) this.#see(straight, root, root, 0);
		while (missing > 0 || free > 0) {
			let queue = straight, cost = straight.first < straight.end ? straight.costs[straight.first]! : Infinity;
			for (const other of queues) {
				if (other.first === other.end || other.costs[other.first]! >= cost) continue;
				queue = other;
				cost = other.costs[other.first]!;
			}
			if (cost === Infinity) break;
			const tile = queue.tiles[queue.first++]!;
			if (done[tile]) continue;	// there was a shorter way
			done[tile] = 1;
			order[count++] = tile;
			if (this.#wanted[tile]) missing--;

			if (buildings[tile]) {
				for (const step of SIDES) {
					const next = tile + step;
					if (!isBorder(next) && (!towards || buildings[next])) this.#see(inside, next, tile, cost);
				}
				continue;
			}
			free--;
			const left = !buildings[tile - 1], right = !buildings[tile + 1], up = !buildings[tile - ROW], down = !buildings[tile + ROW];
			if (left) this.#see(straight, tile - 1, tile, cost);
			if (right) this.#see(straight, tile + 1, tile, cost);
			if (up) this.#see(straight, tile - ROW, tile, cost);
			if (down) this.#see(straight, tile + ROW, tile, cost);
			if (left && up && !buildings[tile - ROW - 1]) this.#see(diagonal, tile - ROW - 1, tile, cost);
			if (right && up && !buildings[tile - ROW + 1]) this.#see(diagonal, tile - ROW + 1, tile, cost);
			if (left && down && !buildings[tile + ROW - 1]) this.#see(diagonal, tile + ROW - 1, tile, cost);
			if (right && down && !buildings[tile + ROW + 1]) this.#see(diagonal, tile + ROW + 1, tile, cost);
			if (towards && !(left && right && up && down)) {
				for (const step of SIDES) {
					const next = tile + step;
					if (buildings[next] && !isBorder(next)) this.#see(inside, next, tile, cost);
				}
			}
		}
		this.#count = count;
		for (const tile of wanted) this.#wanted[tile] = 0;
	}

	#see(queue: Queue, tile: number, from: number, cost: number) {
		const total = tile === from ? 0 : cost + queue.step, old = this.#cost[tile]!;
		if (old >= 0 && old <= total) return;
		this.#cost[tile] = total;
		this.#next[tile] = from;
		queue.tiles[queue.end] = tile;
		queue.costs[queue.end++] = total;
	}
}

/** Large ones first: they have fewer places to stand. */
function bySize(chosen: readonly number[], units: readonly Footprint[]): number[][] {
	const groups = new Map<string, number[]>();
	for (const i of chosen) {
		const { width, height } = units[i]!.kind, name = `${width} ${height}`, group = groups.get(name);
		if (group) group.push(i);
		else groups.set(name, [i]);
	}
	const area = (group: number[]) => units[group[0]!]!.kind.width * units[group[0]!]!.kind.height;
	return [...groups.values()].sort((a, b) => area(b) - area(a));
}

const SIDES = [-1, 1, -ROW, ROW];

function isBorder(tile: number) {
	const x = tileX(tile), y = tileY(tile);
	return x < 0 || y < 0 || x >= SIZE || y >= SIZE;
}
