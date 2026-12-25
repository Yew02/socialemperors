// What belongs together in an atlas: which pages an animation needs, and how large they are.
import { ACTION, IDLE, SPECIAL } from "./budget.ts";
import { TILE } from "./map.ts";
import { lookVariants } from "./looks.ts";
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
	/** Units: animation, buildings: look (0: nobody works, the others see looks.ts) */
	readonly number: number;
	/** Direction or orientation -> frames */
	readonly states: readonly (readonly FrameData[])[] | readonly (readonly PartRange[])[];
	readonly groups: readonly number[];
	/** Buildings are placed by the picture of the first look, so that they do not move when somebody works. Empty for units and rigs. */
	readonly base: readonly (readonly FrameData[])[];
	/** Pages of these groups. The shader of a rig has them in this order. */
	readonly pages: readonly number[];
}

export interface AtlasLayout {
	readonly groups: readonly GroupLayout[];
	readonly animations: readonly AnimationLayout[];
}

const levelOf = (animation: number): Rank => animation === 0 ? IDLE : animation < CORE ? ACTION : SPECIAL;

export function createLayout(data: AtlasData, unit = data.states.length >= DIRECTIONS): AtlasLayout {
	const own = !unit ? data.kind === "frames" && data.variants ? buildingLooks(data) : [data.states]
		: Array.from({ length: Math.ceil(data.states.length / DIRECTIONS) }, (_, i) => data.states.slice(i * DIRECTIONS, (i + 1) * DIRECTIONS));
	const states = own as AnimationLayout["states"][];	// of each animation; buildings without looks have 1
	const numbers = states.map((_, i) => i);
	const groups: GroupLayout[] = [], needs: number[][] = [];
	if (data.kind === "rig") {
		let parts = 0;
		for (const frames of data.states) for (const [first, length] of frames) parts = Math.max(parts, first + length);
		data.groups.forEach(([first, end], i) => {
			const pages = Array.from({ length: end - first }, (_, n) => first + n);
			groups.push({ level: i ? SPECIAL : IDLE, pages, sizes: pages.map(() => PAGE), vertices: i ? 0 : parts * 4 * STRIDE });
		});
		if (!unit) needs.push(groups.map((_, i) => i));
		else for (const n of numbers) needs.push(n >= CORE && n - CORE + 1 < groups.length ? [0, n - CORE + 1] : [0]);
	} else {
		const owners = new Map<number, number>();	// page -> group
		for (const n of numbers) {
			const sizes = pageSizes(states[n] as FramesData["states"]);
			const pages = [...sizes.keys()].filter(page => !owners.has(page));
			for (const page of pages) owners.set(page, n);
			groups.push({ level: levelOf(n), pages, sizes: pages.map(page => sizes.get(page)!), vertices: 0 });
			needs.push([...new Set([...sizes.keys()].map(page => owners.get(page)!))]);
		}
	}
	const animations = numbers.map((number): AnimationLayout => ({
		number,
		states: states[number]!,
		base: data.kind === "frames" && !unit ? data.states : [],
		groups: needs[number]!,
		pages: needs[number]!.flatMap(group => groups[group]!.pages),
	}));
	return { groups, animations };
}

/** The pictures without anybody, then one entry for every look. */
function buildingLooks({ states, variants }: FramesData): FramesData["states"][] {
	const looks = lookVariants(variants!.length);
	return [states, ...looks.map(list => states.map((frames, orientation) => {
		const pictures = list.map(i => variants![i]![orientation]);
		return pictures.every(picture => picture) ? pictures.flat() as FrameData[] : frames;
	}))];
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
export function buildingOffset(frames: readonly FrameData[] | undefined, scale: number): readonly [number, number] {
	const frame = frames?.find(Boolean);
	if (!frame) return [0, 0];
	const [, , , width, height, x, y] = frame;
	return [-(x + width) / scale / 2, TILE / 2 - (y + height) / scale];
}

/** The middle of the upper edge, without the offset of buildings. */
export function pictureTop(frames: readonly FrameData[] | undefined, scale: number): readonly [number, number] {
	const frame = frames?.find(Boolean);
	if (!frame) return [0, 0];
	const [, , , width, , x, y] = frame;
	return [(x + width / 2) / scale, y / scale];
}
