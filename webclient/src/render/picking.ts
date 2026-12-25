// Finds out if a picture has something at a point. Knows nothing about PixiJS.
import { STRIDE } from "./layout.ts";
import type { FrameData, RigData } from "./types.ts";

const SOLID = 100;	// of 255: shadows, glow and soft edges can not be clicked
const EVERY = 4;	// only these frames of a rig are kept, the ones between look almost the same
const PART = 11;	// numbers per part: 3 corners, 2 texture positions, page
const CORNERS = STRIDE * 4;	// bytes of a part
const CORNER = STRIDE / 4;	// numbers of a corner

/** How solid a page is: one byte for a square of pixels. */
export class AlphaMask {
	constructor(readonly width: number, readonly height: number, readonly step: number, readonly alpha: Uint8Array) {}

	get bytes() { return this.alpha.length; }

	/** Pixels of the page. */
	solid(x: number, y: number): boolean {
		const column = Math.floor(x / this.step), row = Math.floor(y / this.step);
		return column >= 0 && row >= 0 && column < this.width && row < this.height && this.alpha[row * this.width + column]! >= SOLID;
	}
}

/** null as mask: unknown, everything is solid. (x, y) is relative to the thing. */
export function hitsFrame(frame: FrameData | undefined, scale: number, mask: AlphaMask | null, x: number, y: number): boolean {
	if (!frame) return false;
	const [, left, top, width, height, offsetX, offsetY] = frame;
	const column = x * scale - offsetX, row = y * scale - offsetY;
	return column >= 0 && row >= 0 && column < width && row < height && (!mask || mask.solid(left + column, top + row));
}

interface StateShape {
	readonly parts: Float32Array;
	/** The first part of each kept frame, and the end. */
	readonly range: Uint32Array;
	/** left, top, right, bottom of each kept frame */
	readonly bounds: Float32Array;
	/** The same with light and shadow. */
	readonly areas: Float32Array;
}

/** Where the parts of a rig are, without what is only needed for drawing. */
export class RigShape {
	bytes = 0;
	readonly #states: StateShape[] = [];

	/** Reads the next states until `more` says no. Returns whether it is complete: all of a large rig would take too long for one frame. */
	read(states: RigData["states"], corners: ArrayBuffer, more: () => boolean): boolean {
		const numbers = new Float32Array(corners, 0, Math.floor(corners.byteLength / 4)), bytes = new Uint8Array(corners);
		while (this.#states.length < states.length) {
			const shape = readState(states[this.#states.length]!, numbers, bytes);
			this.#states.push(shape);
			this.bytes += shape.parts.byteLength + shape.range.byteLength + shape.bounds.byteLength + shape.areas.byteLength;
			if (!more()) break;
		}
		return this.#states.length === states.length;
	}

	/** left, top, right, bottom of everything that is drawn, roughly for the frames that are not kept. */
	area(state: number, frame: number): readonly [number, number, number, number] | null {
		const areas = this.#states[state]?.areas, at = Math.floor(frame / EVERY) * 4;
		if (!areas || !(areas[at + 2]! > areas[at]!)) return null;
		return [areas[at]!, areas[at + 1]!, areas[at + 2]!, areas[at + 3]!];
	}

	/** `masks`: of the pages in the order of the shader */
	hits(state: number, frame: number, masks: readonly (AlphaMask | null)[], x: number, y: number): boolean {
		const shape = this.#states[state], kept = Math.floor(frame / EVERY), at = kept * 4;
		if (!shape || kept + 1 >= shape.range.length) return false;
		const { parts, range, bounds } = shape;
		if (!(x >= bounds[at]! && y >= bounds[at + 1]! && x <= bounds[at + 2]! && y <= bounds[at + 3]!)) return false;
		for (let i = range[kept]! * PART, end = range[kept + 1]! * PART; i < end; i += PART) {
			// the part is a parallelogram: how far is the point along both sides?
			const ax = parts[i + 2]!, ay = parts[i + 3]!, bx = parts[i + 4]!, by = parts[i + 5]!, area = ax * by - ay * bx;
			if (!area) continue;
			const px = x - parts[i]!, py = y - parts[i + 1]!, s = (px * by - py * bx) / area, t = (ax * py - ay * px) / area;
			if (s < 0 || t < 0 || s > 1 || t > 1) continue;
			const mask = masks[parts[i + 10]!];
			if (!mask) return true;
			const u = parts[i + 6]! + s * (parts[i + 8]! - parts[i + 6]!), v = parts[i + 7]! + t * (parts[i + 9]! - parts[i + 7]!);
			if (mask.solid(u * mask.width * mask.step, v * mask.height * mask.step)) return true;
		}
		return false;
	}
}

function readState(frames: RigData["states"][number], numbers: Float32Array, bytes: Uint8Array): StateShape {
	const kept = Math.ceil(frames.length / EVERY), range = new Uint32Array(kept + 1), bounds = new Float32Array(kept * 4), areas = new Float32Array(kept * 4);
	let most = 0, n = 0;
	for (let i = 0; i < kept; i++) most += frames[i * EVERY]![1];
	const parts = new Float32Array(most * PART);
	for (let i = 0; i < kept; i++) {
		const [first, count] = frames[i * EVERY]!;
		let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
		range[i] = n / PART;
		const area = [Infinity, Infinity, -Infinity, -Infinity] as [number, number, number, number];
		for (let part = first; part < first + count; part++) {
			const at = part * CORNERS, a = at / 4, b = a + CORNER, c = b + CORNER, d = c + CORNER;
			for (const corner of [a, b, c, d]) {
				const x = numbers[corner]!, y = numbers[corner + 1]!;
				area[0] = Math.min(area[0], x);
				area[1] = Math.min(area[1], y);
				area[2] = Math.max(area[2], x);
				area[3] = Math.max(area[3], y);
			}
			const alpha = bytes[at + 19]! + bytes[at + 23]!, mode = bytes[at + 25]!;
			if (alpha < SOLID || mode !== 0) continue;	// other blend modes are light and shadow
			const x0 = numbers[a]!, y0 = numbers[a + 1]!, x1 = numbers[b]!, y1 = numbers[b + 1]!, x3 = numbers[d]!, y3 = numbers[d + 1]!;
			const x2 = x1 + x3 - x0, y2 = y1 + y3 - y0;
			parts[n++] = x0;
			parts[n++] = y0;
			parts[n++] = x1 - x0;
			parts[n++] = y1 - y0;
			parts[n++] = x3 - x0;
			parts[n++] = y3 - y0;
			parts[n++] = numbers[a + 2]!;
			parts[n++] = numbers[a + 3]!;
			parts[n++] = numbers[c + 2]!;
			parts[n++] = numbers[c + 3]!;
			parts[n++] = bytes[at + 24]!;
			left = Math.min(left, x0, x1, x2, x3);
			right = Math.max(right, x0, x1, x2, x3);
			top = Math.min(top, y0, y1, y2, y3);
			bottom = Math.max(bottom, y0, y1, y2, y3);
		}
		bounds.set([left, top, right, bottom], i * 4);
		areas.set(area, i * 4);
	}
	range[kept] = n / PART;
	return { parts: n === parts.length ? parts : parts.slice(0, n), range, bounds, areas };
}

export interface Candidate {
	readonly unit: boolean;
	/** What is in front has a larger one. */
	readonly depth: number;
	hit(x: number, y: number): boolean;
}

const RINGS = [0.5, 1], ANGLES = 8;

function hitsNearly(candidate: Candidate, x: number, y: number, tolerance: number): boolean {
	for (const ring of RINGS) for (let i = 0; i < ANGLES; i++) {
		const angle = i / ANGLES * Math.PI * 2;
		if (candidate.hit(x + Math.cos(angle) * ring * tolerance, y + Math.sin(angle) * ring * tolerance)) return true;
	}
	return false;
}

/** The front one at the point. A unit in front of it that is only missed by a little is taken instead. */
export function pickFront<T extends Candidate>(candidates: Iterable<T>, x: number, y: number, tolerance: number): T | null {
	let front: T | null = null, near: T | null = null;
	const units: T[] = [];
	for (const candidate of candidates) {
		if (candidate.unit) units.push(candidate);
		// with the same depth the later one is drawn over the earlier one
		if ((!front || candidate.depth >= front.depth) && candidate.hit(x, y)) front = candidate;
	}
	if (front?.unit) return front;
	for (const unit of units) {
		if (front && unit.depth < front.depth || near && unit.depth < near.depth) continue;
		if (hitsNearly(unit, x, y, tolerance)) near = unit;
	}
	return near ?? front;
}
