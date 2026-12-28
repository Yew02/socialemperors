import type { Activity, Kind } from "../../src/game/types.ts";
import type { FrameData, FramesData, RigData } from "../../src/render/types.ts";

/** One frame of 98 x 98 on every page: 40000 bytes with the 2 pixels around it. */
export const PAGE_BYTES = 100 * 100 * 4;
export const frame = (page: number): FrameData => [page, 0, 0, 98, 98, -10, -20];

/** `animations`: pages of each. A unit has 5 directions, a building 1 state. */
export function frames(name: string, animations: number[][], unit = true): FramesData {
	const count = Math.max(...animations.flat()) + 1;
	return {
		kind: "frames", version: 3, fps: 24, scale: 1,
		pages: Array.from({ length: count }, (_, i) => `${name}_${i}.webp`),
		states: animations.flatMap(pages => Array.from({ length: unit ? 5 : 1 }, () => pages.map(frame))),
	};
}

/** 10 parts in every frame, 2 frames in every state. */
export function rig(name: string, groups: [number, number][], animations: number): RigData {
	return {
		kind: "rig", version: 3, fps: 24, groups,
		pages: Array.from({ length: groups.at(-1)![1] }, (_, i) => `${name}_${i}.webp`),
		states: Array.from({ length: animations * 5 }, (_, i) => [[i * 20, 10], [i * 20 + 10, 10]] as const),
	};
}

export const makeKind = (values: Partial<Kind> = {}): Kind => ({
	id: 1, name: "", image: "", unit: false, width: 1, height: 1, orientations: 1, velocity: 0, life: 1, attack: 0, defense: 0, range: 1, interval: 1, fights: null, siege: false, freezes: 0, population: 1, boss: false, summons: [], projectile: null, sell: null, collect: null,
	accepts: null, trains: null, upgrade: null, worker: false, animal: false, home: false, harvest: false, window: null, ...values,
});
export const makeActivity = (values: Partial<Activity> = {}): Activity => ({ inside: [], capacity: 0, hours: null, amount: null, started: null, mix: null, result: null, helpers: null, training: null, ...values });
