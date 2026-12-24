// What belongs together in an atlas: which pages an animation needs, and how large they are.
import { ACTION, IDLE, SPECIAL } from "./budget.ts";
import { TILE } from "./map.ts";
import type { Rank } from "./budget.ts";
import type { AtlasData, FrameData, FramesData } from "./types.ts";

export const STRIDE = 28;	// bytes of a corner, see pack_rig() in convert.py
export const DIRECTIONS = 5;
export const CORE = 3;	// idle, walk and attack
const PAGE = 1024 * 1024 * 4;	// bytes of a normal page

export type PartRange = readonly [number, number];

/** Pages that are loaded and released together. Every page is in only one group. */
export interface GroupLayout {
	/** Rank while nothing uses it. */
	readonly level: Rank;
	readonly pages: readonly number[];
	/** Bytes of each page, a guess until it was loaded once. */
	readonly sizes: number[];
	/** Bytes of the corners of a rig. They are part of its first group. */
	readonly vertices: number;
}

export interface AnimationLayout {
	readonly number: number;
	/** Direction or orientation -> frames */
	readonly states: readonly (readonly FrameData[])[] | readonly (readonly PartRange[])[];
	readonly groups: readonly number[];
	/** Pages of these groups. The shader of a rig has them in this order. */
	readonly pages: readonly number[];
}

export interface AtlasLayout {
	readonly groups: readonly GroupLayout[];
	readonly animations: readonly AnimationLayout[];
}

const levelOf = (animation: number): Rank => animation === 0 ? IDLE : animation < CORE ? ACTION : SPECIAL;

export function createLayout(data: AtlasData): AtlasLayout {
	const count = Math.ceil(data.states.length / DIRECTIONS);	// 1 for buildings, they have 1 or 2 states
	const numbers = Array.from({ length: count }, (_, i) => i);
	const groups: GroupLayout[] = [], needs: number[][] = [];
	if (data.kind === "rig") {
		let parts = 0;
		for (const frames of data.states) for (const [first, length] of frames) parts = Math.max(parts, first + length);
		data.groups.forEach(([first, end], i) => {
			const pages = Array.from({ length: end - first }, (_, n) => first + n);
			groups.push({ level: i ? SPECIAL : IDLE, pages, sizes: pages.map(() => PAGE), vertices: i ? 0 : parts * 4 * STRIDE });
		});
		for (const n of numbers) needs.push(n >= CORE && n - CORE + 1 < groups.length ? [0, n - CORE + 1] : [0]);
	} else {
		const owners = new Map<number, number>();	// page -> group
		for (const n of numbers) {
			const sizes = pageSizes(data.states.slice(n * DIRECTIONS, (n + 1) * DIRECTIONS));
			const own = [...sizes.keys()].filter(page => !owners.has(page));
			for (const page of own) owners.set(page, n);
			groups.push({ level: levelOf(n), pages: own, sizes: own.map(page => sizes.get(page)!), vertices: 0 });
			needs.push([...new Set([...sizes.keys()].map(page => owners.get(page)!))]);
		}
	}
	const animations = numbers.map((number): AnimationLayout => ({
		number,
		states: data.states.slice(number * DIRECTIONS, (number + 1) * DIRECTIONS) as AnimationLayout["states"],
		groups: needs[number]!,
		pages: needs[number]!.flatMap(group => groups[group]!.pages),
	}));
	return { groups, animations };
}

/** Pages end 2 pixels after the last picture. */
function pageSizes(states: FramesData["states"]): Map<number, number> {
	const ends = new Map<number, [number, number]>();
	for (const frames of states) for (const frame of frames) {
		if (!frame) continue;
		const [page, x, y, width, height] = frame, end = ends.get(page);
		if (!end) ends.set(page, [x + width, y + height]);
		else {
			end[0] = Math.max(end[0], x + width);
			end[1] = Math.max(end[1], y + height);
		}
	}
	return new Map([...ends].map(([page, [right, bottom]]) => [page, (right + 2) * (bottom + 2) * 4]));
}

/** Which frame is shown after some seconds. */
export const frameAt = (seconds: number, fps: number, count: number) => count > 0 ? Math.floor(seconds * fps) % count : 0;

/**
 * Buildings end at the front corner of their tile. They are placed by the size of their picture,
 * always that of the first frame so that they do not shake.
 */
export function buildingOffset(frames: readonly FrameData[], scale: number): readonly [number, number] {
	const frame = frames.find(Boolean);
	if (!frame) return [0, 0];
	const [, , , width, height, x, y] = frame;
	return [-(x + width) / scale / 2, TILE / 2 - (y + height) / scale];
}

/** The middle of the upper edge, without the offset of buildings. */
export function pictureTop(frames: readonly FrameData[], scale: number): readonly [number, number] {
	const frame = frames.find(Boolean);
	if (!frame) return [0, 0];
	const [, , , width, , x, y] = frame;
	return [(x + width / 2) / scale, y / scale];
}
