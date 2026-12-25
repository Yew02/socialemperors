// Mouse and fingers: what is a click, what moves the camera, what is a selection box.
import type { Camera } from "./camera.ts";
import type { Modifiers } from "./types.ts";

const MOUSE_SLIP = 5, TOUCH_SLIP = 10;	// px, less is a click
const WHEEL = 800;	// larger: slower zoom

/** Everything in pixels of the canvas. */
export interface Gestures {
	click(x: number, y: number, modifiers: Modifiers): void;
	alternate(x: number, y: number, modifiers: Modifiers): void;
	box(left: number, top: number, right: number, bottom: number, modifiers: Modifiers): void;
	/** Dragging draws a selection box without shift. */
	boxing?(): boolean;
	/** The map can not be moved, and nothing be clicked. */
	locked?(): boolean;
}

export interface PointerInput extends Modifiers {
	readonly id: number;
	readonly x: number;
	readonly y: number;
	readonly button: number;
	readonly touch: boolean;
}

export interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

interface Finger { x: number; y: number }

/** Without DOM, so that it can be tested. */
export class PointerTracker {
	/** Where the mouse is, null: not over the canvas, or a finger. */
	hover: { readonly x: number; readonly y: number } | null = null;
	/** The selection box that is being drawn. */
	box: Box | null = null;
	readonly #camera: Camera;
	readonly #gestures: Gestures;
	readonly #fingers = new Map<number, Finger>();
	#mode: "none" | "pressed" | "camera" | "box" = "none";
	#start: PointerInput | null = null;
	/** Where the camera would be if the pointer was at (0, 0). */
	#anchorX = 0;
	#anchorY = 0;

	constructor(camera: Camera, gestures: Gestures) {
		this.#camera = camera;
		this.#gestures = gestures;
	}

	down(input: PointerInput) {
		if (input.touch) this.hover = null;
		if (this.#gestures.locked?.()) return;
		if (this.#fingers.has(input.id)) return;	// a second button of the same mouse
		if (this.#fingers.size && !input.touch) return;
		this.#fingers.set(input.id, { x: input.x, y: input.y });
		if (this.#fingers.size > 1) {	// no click any more, also after one finger is lifted
			this.box = null;
			this.#mode = "camera";
			this.#anchor();
			return;
		}
		this.#start = input;
		this.#mode = "pressed";
		this.#anchor();
	}

	move(input: PointerInput) {
		if (!input.touch) this.hover = { x: input.x, y: input.y };
		const finger = this.#fingers.get(input.id), start = this.#start;
		if (!finger || !start) return;
		const spread = this.#spread();
		finger.x = input.x;
		finger.y = input.y;
		if (this.#mode === "pressed") {
			if (Math.hypot(input.x - start.x, input.y - start.y) <= (start.touch ? TOUCH_SLIP : MOUSE_SLIP)) return;
			this.#mode = (start.shift || this.#gestures.boxing?.()) && start.button === 0 ? "box" : "camera";
		}
		if (this.#mode === "box") {
			this.box = {
				left: Math.min(start.x, input.x), top: Math.min(start.y, input.y),
				right: Math.max(start.x, input.x), bottom: Math.max(start.y, input.y),
			};
		} else if (this.#mode === "camera") {
			const { x, y } = this.#middle(), camera = this.#camera;
			camera.x = x - this.#anchorX;
			camera.y = y - this.#anchorY;
			if (spread) camera.zoomAt(x, y, this.#spread() / spread);
			this.#anchor();
		}
	}

	up(input: PointerInput) {
		if (!this.#fingers.has(input.id)) return;
		this.move(input);
		const mode = this.#mode, { box } = this, start = this.#start!;
		this.#fingers.delete(input.id);
		if (this.#fingers.size) {
			this.#anchor();	// the other finger goes on moving the camera
			return;
		}
		this.#reset();
		if (mode === "box" && box) this.#gestures.box(box.left, box.top, box.right, box.bottom, input);
		else if (mode === "pressed" && start.button === 0) this.#gestures.click(start.x, start.y, input);
		else if (mode === "pressed" && start.button === 2) this.#gestures.alternate(start.x, start.y, input);
	}

	/** The browser took the pointer away. Nothing is reported. */
	cancel(id: number) {
		if (!this.#fingers.delete(id)) return;
		if (this.#fingers.size) this.#anchor();
		else this.#reset();
	}

	/** The camera is being moved. */
	get panning() { return this.#mode === "camera"; }

	leave() { this.hover = null; }

	/** Forgets what the player is just doing. Nothing is reported. */
	stop() {
		this.#fingers.clear();
		this.#reset();
	}

	wheel(x: number, y: number, delta: number) {
		if (this.#gestures.locked?.()) return;
		this.#camera.zoomAt(x, y, Math.exp(-delta / WHEEL));
		this.#anchor();	// a drag at the same time goes on from here
	}

	#reset() {
		this.#mode = "none";
		this.#start = null;
		this.box = null;
	}

	#anchor() {
		if (!this.#fingers.size) return;
		const { x, y } = this.#middle();
		this.#anchorX = x - this.#camera.x;
		this.#anchorY = y - this.#camera.y;
	}

	#middle(): Finger {
		let x = 0, y = 0;
		for (const finger of this.#fingers.values()) {
			x += finger.x;
			y += finger.y;
		}
		return { x: x / this.#fingers.size, y: y / this.#fingers.size };
	}

	/** Distance between two fingers, 0 if there are not two. */
	#spread(): number {
		if (this.#fingers.size !== 2) return 0;
		const [a, b] = [...this.#fingers.values()] as [Finger, Finger];
		return Math.hypot(a.x - b.x, a.y - b.y);
	}
}

/** Returns the function that stops it. */
export function connectPointer(canvas: HTMLCanvasElement, tracker: PointerTracker): () => void {
	const stop = new AbortController(), { signal } = stop;
	const input = (e: PointerEvent): PointerInput => {
		const { left, top } = canvas.getBoundingClientRect();
		return { id: e.pointerId, x: e.clientX - left, y: e.clientY - top, button: e.button, touch: e.pointerType === "touch", shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
	};
	canvas.style.touchAction = "none";	// otherwise the browser scrolls and takes the finger away
	canvas.addEventListener("pointerdown", e => {
		tracker.down(input(e));
		canvas.setPointerCapture(e.pointerId);
	}, { signal });
	const showPanning = () => { canvas.toggleAttribute("data-panning", tracker.panning); };
	canvas.addEventListener("pointermove", e => { tracker.move(input(e)); showPanning(); }, { signal });
	canvas.addEventListener("pointerup", e => { tracker.up(input(e)); showPanning(); }, { signal });
	canvas.addEventListener("pointercancel", e => tracker.cancel(e.pointerId), { signal });
	// also comes after pointerup, when there is nothing left to cancel
	canvas.addEventListener("lostpointercapture", e => { tracker.cancel(e.pointerId); showPanning(); }, { signal });
	canvas.addEventListener("pointerleave", () => tracker.leave(), { signal });
	canvas.addEventListener("contextmenu", e => e.preventDefault(), { signal });
	canvas.addEventListener("wheel", e => {
		e.preventDefault();
		const { left, top } = canvas.getBoundingClientRect();
		tracker.wheel(e.clientX - left, e.clientY - top, e.deltaY);
	}, { signal, passive: false });
	return () => stop.abort();
}
