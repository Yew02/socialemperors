// Creates and frees what is on the graphics card. The reasons for the details are in the source of PixiJS 8.3.4.
import { Buffer, BufferUsage, TextureSource } from "pixi.js";
import { FrameClip } from "./clip.ts";
import { createMask } from "./mask.ts";
import { RigShape } from "./picking.ts";
import { destroyBuffer, RigClip, RigTools } from "./rig.ts";
import type { Geometry, WebGLRenderer } from "pixi.js";
import type { Clip } from "./clip.ts";
import type { AnimationLayout } from "./layout.ts";
import type { Gpu, Resource } from "./library.ts";
import type { AlphaMask } from "./picking.ts";
import type { AtlasData } from "./types.ts";

export interface Page extends Resource { readonly source: TextureSource; mask: AlphaMask | null }
export interface Corners extends Resource { readonly buffer: Buffer; readonly geometry: Geometry; shape: RigShape | null }

const STORAGE = "storage";
const storage = {
	id: STORAGE,
	upload(source: TextureSource, texture: { width: number; height: number }, gl: WebGL2RenderingContext) {
		gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, source.pixelWidth, source.pixelHeight);
		texture.width = source.pixelWidth;
		texture.height = source.pixelHeight;
	},
};

export class PixiGpu implements Gpu<Page, Corners, Clip> {
	/** The context was lost and is a new one: what was made before no longer exists. */
	lost = false;
	readonly #renderer: WebGLRenderer;
	readonly #rigs: RigTools;

	constructor(renderer: WebGLRenderer) {
		this.#renderer = renderer;
		this.#rigs = new RigTools(renderer);
		(renderer.texture as unknown as { _uploads: Record<string, unknown> })._uploads[STORAGE] = storage;
	}

	/**
	 * PixiJS would send a page at once: 16 MB block the browser for 20 ms, the largest are 64 MB. So it only
	 * manages the texture. It calls STORAGE instead of its own upload when the source is used for the first time.
	 */
	page(width: number, height: number): Page {
		const source = new TextureSource({ width, height, alphaMode: "premultiplied-alpha" });
		source.uploadMethodId = STORAGE;
		source.autoGarbageCollect = false;	// it could not be uploaded a second time
		try {
			this.#renderer.texture.initSource(source);
		} catch (error) {
			source.destroy();
			throw error;
		}
		return { source, mask: null, destroy: () => source.destroy() };
	}

	sendRows({ source }: Page, bitmap: ImageBitmap, first: number, count: number) {
		const { gl, texture } = this.#renderer;
		texture.bind(source, 0);
		// bind() does not select the unit if the texture was already bound there
		(texture as unknown as { _activateLocation(unit: number): void })._activateLocation(0);
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);	// PixiJS sets it before every upload
		gl.pixelStorei(gl.UNPACK_SKIP_ROWS, first);
		gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, first, bitmap.width, count, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
		gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);	// PixiJS relies on 0
	}

	finishPage(page: Page, bitmap: ImageBitmap): number {
		page.mask = createMask(bitmap);
		return page.mask?.bytes ?? 0;
	}

	vertices(bytes: number): Corners {
		// PixiJS never gets the data: it only looks at it if the buffer changes, and it is several MB
		const buffer = new Buffer({ data: new Uint8Array(0), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
		const { gl, buffer: buffers } = this.#renderer, glBuffer = buffers.getGlBuffer(buffer);
		buffers.bind(buffer);
		gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW);
		glBuffer.byteLength = bytes;
		glBuffer.updateID = buffer._updateID;	// up to date
		const geometry = this.#rigs.geometry(buffer, bytes);
		return {
			buffer, geometry, shape: null,
			destroy: () => {
				this.#rigs.destroyGeometry(geometry);
				destroyBuffer(buffer, this.lost);
			},
		};
	}

	sendVertices({ buffer }: Corners, data: ArrayBuffer, first: number, bytes: number) {
		const { gl, buffer: buffers } = this.#renderer;
		buffers.bind(buffer);
		gl.bufferSubData(gl.ARRAY_BUFFER, first, new Uint8Array(data, first, bytes));
	}

	finishVertices(vertices: Corners, data: ArrayBuffer, atlas: AtlasData, more: () => boolean): number | null {
		if (atlas.kind !== "rig") return 0;
		const shape = vertices.shape ??= new RigShape();
		return shape.read(atlas.states, data, more) ? shape.bytes : null;
	}

	canShow(data: AtlasData): boolean { return data.kind === "frames" || this.#rigs.ready; }

	/** Call every frame. */
	update() { this.#rigs.update(); }

	clip(data: AtlasData, layout: AnimationLayout, pages: readonly Page[], vertices: Corners | null): Clip {
		if (data.kind === "frames") return new FrameClip(layout, data.fps, data.scale, pages);
		if (!vertices) throw new Error("A rig without vertices");
		return new RigClip(layout, data.fps, pages, vertices);
	}

	/** For a new context, after everything else was destroyed. */
	renew() {
		this.destroy();
		this.#rigs.compile();
	}

	/** Frees what atlases share. Call after everything else was destroyed. */
	destroy() { this.#rigs.destroy(this.lost); }
}
