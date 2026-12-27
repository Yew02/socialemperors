// What the other layers know about drawing.
import type { Drop, World } from "../game/types.ts";

/** Where atlases come from. net/ implements it, tests can use a fake. */
export interface AssetSource {
	/** The JSON of an atlas, null if it does not exist or has a different version. */
	atlas(name: string): Promise<AtlasData | null>;
	/** A page of an atlas, premultiplied. `file` is an entry of `pages`. */
	page(file: string): Promise<ImageBitmap>;
	/** The unpacked corners of a rig. */
	vertices(name: string): Promise<ArrayBuffer>;
}

/** Made by webclient/convert/convert.py, see pack_frames() and pack_rig() there. */
export type AtlasData = FramesData | RigData;

/** page, x, y, width, height, offset x, offset y. null: nothing to see */
export type FrameData = readonly [number, number, number, number, number, number, number] | null;

export interface FramesData {
	readonly kind: "frames";
	readonly version: number;
	readonly fps: number;
	readonly scale: number;
	readonly pages: readonly string[];
	/** units: animation * 5 + direction, buildings: orientation */
	readonly states: readonly (readonly FrameData[])[];
	/** other looks of a building: variant - 1, orientation */
	readonly variants?: readonly (readonly (readonly FrameData[] | null)[])[];
}

export interface RigData {
	readonly kind: "rig";
	readonly version: number;
	readonly fps: number;
	readonly pages: readonly string[];
	/** First page and the one after the last. [0] is for the animations 0 - 2, [n] for animation n + 2 in addition to [0]. */
	readonly groups: readonly (readonly [number, number])[];
	/** animation * 5 + direction -> frames: first part, number of parts */
	readonly states: readonly (readonly (readonly [number, number])[])[];
}

export interface RenderStats {
	readonly fps: number;
	readonly slowest: number;	// ms, 95th percentile of the time between frames in the last second
	readonly cpu: number;	// ms per frame
	readonly things: number;
	readonly visible: number;
	readonly atlases: number;	// different ones in use
	readonly textureBytes: number;
	readonly budgetBytes: number;
	readonly gpu: string;	// name of the graphics card, "" if unknown
}

/** What is under the mouse or finger. */
export interface Pick {
	/** Whole tile, can be outside of the map. */
	readonly x: number;
	readonly y: number;
	/** Id of the thing whose picture is there (the front one), null: only ground */
	readonly thing: number | null;
	/** Id of what a dead enemy left there, in front of everything */
	readonly drop?: number;
}

export interface Modifiers { readonly shift: boolean; readonly ctrl: boolean }

/** The renderer moves the camera itself (drag, wheel). Everything else is told to this, see src/input.ts. */
export interface PointerHandler {
	/** Main button without dragging. */
	click(at: Pick, modifiers: Modifiers): void;
	/** Shift and dragging: units inside of the box, at the end. */
	box(units: readonly number[], modifiers: Modifiers): void;
	/** At most once per frame, and also when the camera moves. */
	hover(at: Pick): void;
	/** Other button without dragging. */
	alternate(at: Pick, modifiers: Modifiers): void;
}

export interface Renderer {
	readonly canvas: HTMLCanvasElement;
	/** Draws a frame. main.ts calls it from requestAnimationFrame, after World.update. */
	draw(now: number): void;
	/** Numbers of the last full second. */
	stats(): RenderStats;
	/** Atlases that could not be loaded. */
	readonly missing: ReadonlySet<string>;
	/** Resolves when everything on the screen can be seen. */
	ready(): Promise<void>;
	showFootprints(visible: boolean): void;
	/** null: choose by the graphics card */
	setBudget(bytes: number | null): void;
	setPointerHandler(handler: PointerHandler | null): void;
	/** Where on the screen something flies to when it is picked up. */
	setPurse(place: (token: Drop["token"]) => { readonly x: number; readonly y: number }): void;
	/** Moves the camera to a tile. */
	look(x: number, y: number, zoom?: number): void;
	destroy(): void;
}

/** src/render/renderer.ts exports: createRenderer */
export type CreateRenderer = (world: World, assets: AssetSource, parent: HTMLElement) => Promise<Renderer>;
