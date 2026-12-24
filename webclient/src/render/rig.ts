// Units made of parts. The corners of all parts in all frames are on the GPU, showing a frame is one draw call.
import { Buffer, BufferUsage, Geometry, GlProgram, Mesh, Shader } from "pixi.js";
import { STRIDE } from "./layout.ts";
import type { Container, TextureSource, WebGLRenderer } from "pixi.js";
import type { Clip } from "./clip.ts";
import type { AnimationLayout, PartRange } from "./layout.ts";

const VERTEX = `#version 300 es
	in vec2 aPosition; in vec2 aUV; in vec4 aMultiply; in vec4 aAdd; in vec4 aPart;
	uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
	out vec2 vUV; out vec4 vMultiply, vAdd; flat out ivec2 vPart;
	void main() {
		gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
		vUV = aUV; vMultiply = aMultiply; vAdd = aAdd; vPart = ivec2(aPart.xy * 255.0 + 0.5);
	}`;

const fragment = (pages: number) => `#version 300 es
	precision highp float;
	in vec2 vUV; in vec4 vMultiply, vAdd; flat in ivec2 vPart; out vec4 color;
	uniform sampler2D ${Array.from({ length: pages }, (_, i) => `uPage${i}`).join(", ")};
	void main() {
		vec4 c;
		${Array.from({ length: pages }, (_, i) => `${i ? "else " : ""}if (vPart.x == ${i}) c = texture(uPage${i}, vUV);`).join("\n")}
		if (c.a <= 0.0) discard;
		float a = clamp(c.a * vMultiply.a + vAdd.a, 0.0, 1.0);
		vec3 rgb = clamp(c.rgb / c.a * vMultiply.rgb + vAdd.rgb, 0.0, 1.0);
		// colors are premultiplied: without alpha they are added to what is behind
		// this can not read what is behind, so the blend modes are close but not exact. Check.java has the same formulas
		float light = dot(rgb, vec3(0.299, 0.587, 0.114));
		if (vPart.y == 1) color = vec4(rgb * a, 0.0);	// add
		else if (vPart.y == 2) color = vec4(0.0, 0.0, 0.0, a * (1.0 - light));	// multiply
		else if (vPart.y == 3) color = vec4(rgb * a, a * light);	// screen
		else if (vPart.y >= 4 && light < 0.5) color = vec4(0.0, 0.0, 0.0, a * (1.0 - 2.0 * light) * (vPart.y == 4 ? 0.67 : 1.0));
		else if (vPart.y == 4) color = vec4(clamp(2.0 * rgb - 1.0, 0.0, 1.0) * 0.33 * a, 0.0);	// overlay
		else if (vPart.y == 5) color = vec4(clamp(2.0 * rgb - 1.0, 0.0, 1.0) * a, a * (2.0 * light - 1.0));	// hard light
		else color = vec4(rgb * a, a);
	}`;

const programs = new Map<number, GlProgram>();	// by number of pages, never destroyed
function program(pages: number): GlProgram {
	let result = programs.get(pages);
	if (!result) programs.set(pages, result = GlProgram.from({ vertex: VERTEX, fragment: fragment(pages), name: `rig-${pages}` }));
	return result;
}

/** What all rigs of a renderer have in common. */
export class RigTools {
	readonly #renderer: WebGLRenderer;
	readonly #indices = new Map<number, Buffer>();	// by number of parts

	constructor(renderer: WebGLRenderer) { this.#renderer = renderer; }

	geometry(corners: Buffer, first: number, count: number): Geometry {
		let indexBuffer = this.#indices.get(count);
		if (!indexBuffer) {
			const data = new Uint16Array(count * 6);
			for (let i = 0; i < count; i++) data.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
			this.#indices.set(count, indexBuffer = new Buffer({ data, usage: BufferUsage.INDEX | BufferUsage.COPY_DST }));
		}
		const attribute = (format: "float32x2" | "unorm8x4", offset: number) => ({ buffer: corners, format, stride: STRIDE, offset: first * 4 * STRIDE + offset });
		return new Geometry({
			attributes: {
				aPosition: attribute("float32x2", 0), aUV: attribute("float32x2", 8),
				aMultiply: attribute("unorm8x4", 16), aAdd: attribute("unorm8x4", 20), aPart: attribute("unorm8x4", 24),
			},
			indexBuffer,
		});
	}

	/**
	 * PixiJS 8.3.4 only deletes the vertex array object if this event says that the context was lost (it means the
	 * opposite). A vertex array object that is left keeps the memory of the deleted vertex buffer.
	 */
	destroyGeometry(geometry: Geometry) {
		(geometry.emit as (event: string, ...values: unknown[]) => boolean)("destroy", geometry, true);
		geometry.destroy();	// the buffers are shared
	}

	/** PixiJS still remembers the last one, that may be deleted now. */
	unbind() { this.#renderer.geometry.reset(); }

	/** `lost`: the context is a new one, there is nothing to delete and PixiJS would fail to find it. */
	destroy(lost: boolean) {
		for (const buffer of this.#indices.values()) destroyBuffer(buffer, lost);
		this.#indices.clear();
	}
}

export function destroyBuffer(buffer: Buffer, lost: boolean) {
	if (lost) buffer.removeAllListeners();
	buffer.destroy();
}

export class RigClip implements Clip {
	readonly states: readonly (readonly PartRange[])[];
	readonly fps: number;
	readonly #tools: RigTools;
	readonly #corners: Buffer;
	readonly #shader: Shader | null;
	readonly #geometries = new Map<PartRange, Geometry>();	// made when first shown

	constructor(tools: RigTools, layout: AnimationLayout, fps: number, sources: readonly TextureSource[], corners: Buffer) {
		this.states = layout.states as readonly (readonly PartRange[])[];
		this.fps = fps;
		this.#tools = tools;
		this.#corners = corners;
		this.#shader = sources.length ? new Shader({
			glProgram: program(sources.length),
			resources: Object.fromEntries(sources.map((source, i) => [`uPage${i}`, source])),
		}) : null;
	}

	show(node: Container | null, parent: Container, state: number, number: number): Container | null {
		const range = this.states[state]![number];
		if (!range?.[1] || !this.#shader) {
			if (node) node.visible = false;
			return node;
		}
		let geometry = this.#geometries.get(range);
		if (!geometry) this.#geometries.set(range, geometry = this.#tools.geometry(this.#corners, range[0], range[1]));
		if (!node) return parent.addChild(new Mesh<Geometry, Shader>({ geometry, shader: this.#shader }));
		const mesh = node as Mesh<Geometry, Shader>;
		mesh.visible = true;
		mesh.geometry = geometry;
		mesh.shader = this.#shader;
		return mesh;
	}

	offset(): readonly [number, number] { return [0, 0]; }

	destroy() {
		for (const geometry of this.#geometries.values()) this.#tools.destroyGeometry(geometry);
		this.#geometries.clear();
		this.#tools.unbind();
		this.#shader?.destroy();	// not the program, others use it
	}
}
