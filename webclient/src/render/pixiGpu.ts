// Creates and frees what is on the graphics card. The reasons for the details are in the source of PixiJS 8.3.4.
import { Buffer, BufferUsage, ImageSource } from "pixi.js";
import { FrameClip } from "./clip.ts";
import { destroyBuffer, RigClip, RigTools } from "./rig.ts";
import type { WebGLRenderer } from "pixi.js";
import type { Clip } from "./clip.ts";
import type { AnimationLayout } from "./layout.ts";
import type { Gpu, Resource } from "./library.ts";
import type { AtlasData } from "./types.ts";

export interface Page extends Resource { readonly source: ImageSource }
export interface Corners extends Resource { readonly buffer: Buffer }

export class PixiGpu implements Gpu<Page, Corners, Clip> {
	/** The context was lost and is a new one: what was made before no longer exists. */
	lost = false;
	readonly #renderer: WebGLRenderer;
	readonly #rigs: RigTools;

	constructor(renderer: WebGLRenderer) {
		this.#renderer = renderer;
		this.#rigs = new RigTools(renderer);
	}

	page(bitmap: ImageBitmap): Page {
		const source = new ImageSource({ resource: bitmap, alphaMode: "premultiplied-alpha" });
		source.autoGarbageCollect = false;	// the constructor ignores the option
		try {
			this.#renderer.texture.initSource(source);
		} catch (error) {
			source.destroy();
			throw error;
		} finally {
			bitmap.close();
		}
		// The size was copied and nothing is uploaded a second time, except after unload(), that nobody calls.
		(source as { resource: unknown }).resource = null;
		return { source, destroy: () => source.destroy() };
	}

	vertices(data: ArrayBuffer): Corners {
		const buffer = new Buffer({ data: new Uint8Array(data), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
		this.#renderer.buffer.updateBuffer(buffer);
		// Several MB that are only read again if the buffer changes. The setter would upload the empty array.
		(buffer as unknown as { _data: Uint8Array })._data = new Uint8Array(0);
		return { buffer, destroy: () => destroyBuffer(buffer, this.lost) };
	}

	clip(data: AtlasData, layout: AnimationLayout, pages: readonly Page[], vertices: Corners | null): Clip {
		const sources = pages.map(page => page.source);
		if (data.kind === "frames") return new FrameClip(layout, data.fps, data.scale, sources);
		if (!vertices) throw new Error("A rig without vertices");
		return new RigClip(this.#rigs, layout, data.fps, sources, vertices.buffer);
	}

	/** Frees what atlases share. Call after everything else was destroyed. */
	destroy() { this.#rigs.destroy(this.lost); }
}
