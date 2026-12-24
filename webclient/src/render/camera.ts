import { tileX, tileY } from "./map.ts";
import type { Tile } from "../game/types.ts";

export const MIN_ZOOM = 0.15, MAX_ZOOM = 2;
const START_ZOOM = 0.7;	// default of the game

// Pictures are larger than the point they belong to: wide to both sides, and high above it.
const SIDE = 700, ABOVE = 100, BELOW = 700;
const PREPARE = 500;	// at least this much more is loaded, so that scrolling does not show gaps

/** A part of the world in pixels. */
export interface Area { left: number; top: number; right: number; bottom: number }

export const inside = (area: Area, x: number, y: number) => x > area.left && x < area.right && y > area.top && y < area.bottom;

/** Position (screen pixels) and scale of the world. */
export class Camera {
	x = 0;
	y = 0;
	zoom = START_ZOOM;
	/** Things here can be on the screen. */
	readonly visible: Area = { left: 0, top: 0, right: 0, bottom: 0 };
	/** Things here should be loaded. */
	readonly near: Area = { left: 0, top: 0, right: 0, bottom: 0 };

	look(x: Tile, y: Tile, width: number, height: number, zoom = this.zoom) {
		this.zoom = clampZoom(zoom);
		this.x = width / 2 - tileX(x, y) * this.zoom;
		this.y = height / 2 - tileY(x, y) * this.zoom;
	}

	/** The point of the world at (x, y) of the screen stays there. */
	zoomAt(x: number, y: number, factor: number) {
		const next = clampZoom(this.zoom * factor);
		this.x = x - (x - this.x) * next / this.zoom;
		this.y = y - (y - this.y) * next / this.zoom;
		this.zoom = next;
	}

	/** Call when the camera or the size of the screen could have changed. */
	updateAreas(width: number, height: number) {
		const { visible, near, zoom } = this;
		visible.left = -this.x / zoom - SIDE;
		visible.right = (width - this.x) / zoom + SIDE;
		visible.top = -this.y / zoom - ABOVE;
		visible.bottom = (height - this.y) / zoom + BELOW;
		const more = Math.max(PREPARE, Math.max(width, height) / zoom / 2);
		near.left = visible.left - more;
		near.right = visible.right + more;
		near.top = visible.top - more;
		near.bottom = visible.bottom + more;
	}
}

const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

/** Moves the camera with the mouse. Returns the function that stops it. */
export function controlCamera(canvas: HTMLCanvasElement, camera: Camera): () => void {
	const stop = new AbortController(), { signal } = stop;
	let pointer: number | null = null, x = 0, y = 0;
	canvas.addEventListener("pointerdown", e => {
		if (pointer !== null) return;
		pointer = e.pointerId;
		x = e.clientX - camera.x;
		y = e.clientY - camera.y;
		canvas.setPointerCapture(e.pointerId);
	}, { signal });
	canvas.addEventListener("pointermove", e => {
		if (e.pointerId !== pointer) return;
		camera.x = e.clientX - x;
		camera.y = e.clientY - y;
	}, { signal });
	const end = (e: PointerEvent) => { if (e.pointerId === pointer) pointer = null; };
	canvas.addEventListener("pointerup", end, { signal });
	canvas.addEventListener("pointercancel", end, { signal });
	canvas.addEventListener("wheel", e => {
		e.preventDefault();
		const before = camera.x, beforeY = camera.y;
		camera.zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY / 800));
		// a drag at the same time goes on from the new position
		x -= camera.x - before;
		y -= camera.y - beforeY;
	}, { signal, passive: false });
	return () => stop.abort();
}
