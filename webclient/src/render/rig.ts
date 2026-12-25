// Units made of parts. The corners of all parts in all frames are on the GPU, showing a frame is one draw call.
import { Geometry, GlProgram, Shader, Texture } from "pixi.js";
import { DIRECTIONS, STRIDE } from "./layout.ts";
import { createIndices, RigMesh } from "./rigPipe.ts";
import type { Buffer, Container, WebGLRenderer } from "pixi.js";
import type { Clip } from "./clip.ts";
import type { AnimationLayout, PartRange } from "./layout.ts";
import type { AlphaMask, RigShape } from "./picking.ts";
import type { Corners, Page } from "./pixiGpu.ts";

const VERTEX = `#version 300 es
	in vec2 aPosition; in vec2 aUV; in vec4 aMultiply; in vec4 aAdd; in vec4 aPart;
	uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
	out vec2 vUV; out vec4 vMultiply, vAdd; flat out ivec2 vPart;
	void main() {
		gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
		vUV = aUV; vMultiply = aMultiply; vAdd = aAdd; vPart = ivec2(aPart.xy * 255.0 + 0.5);
	}`;

// The pages have no mipmaps, so textureLod() is the same as texture(). But it works inside of real branches:
// with texture() the compiler has to read all pages for every pixel, and needs much longer.
const fragment = (pages: number) => `#version 300 es
	precision highp float;
	in vec2 vUV; in vec4 vMultiply, vAdd; flat in ivec2 vPart; out vec4 color;
	uniform float uAlpha;
	uniform sampler2D ${Array.from({ length: pages }, (_, i) => `uPage${i}`).join(", ")};
	void main() {
		vec4 c;
		${Array.from({ length: pages }, (_, i) => `${i ? "else " : ""}if (vPart.x == ${i}) c = textureLod(uPage${i}, vUV, 0.0);`).join("\n")}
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
		color *= uAlpha;
	}`;

/** There are only programs for these numbers of pages, because every one takes time to compile. */
const PAGES = [4, 8, 16];
const programs = new Map<number, GlProgram>();	// never destroyed
function program(pages: number): GlProgram {
	let result = programs.get(pages);
	if (!result) programs.set(pages, result = GlProgram.from({ vertex: VERTEX, fragment: fragment(pages), name: `rig-${pages}` }));
	return result;
}
const roundUp = (pages: number) => PAGES.find(size => size >= pages) ?? pages;

/** Compiles without blocking, so that the browser has the result when PixiJS asks for the same program. */
class EarlyProgram {
	readonly #gl: WebGL2RenderingContext;
	readonly #complete: number;
	readonly #program: WebGLProgram;

	constructor(gl: WebGL2RenderingContext, source: GlProgram, complete: number) {
		this.#gl = gl;
		this.#complete = complete;
		this.#program = gl.createProgram();
		for (const [type, text] of [[gl.VERTEX_SHADER, source.vertex], [gl.FRAGMENT_SHADER, source.fragment]] as const) {
			const shader = gl.createShader(type)!;
			gl.shaderSource(shader, text!);
			gl.compileShader(shader);
			gl.attachShader(this.#program, shader);
			gl.deleteShader(shader);	// when the program is deleted
		}
		gl.linkProgram(this.#program);
	}

	get done() { return !!this.#gl.getProgramParameter(this.#program, this.#complete); }

	destroy() { this.#gl.deleteProgram(this.#program); }
}

/** What all rigs of a renderer have in common. */
export class RigTools {
	readonly #renderer: WebGLRenderer;
	readonly #indices = new Map<number, Buffer>();	// by number of parts, a power of 2

	#compiling: { readonly pages: number; readonly early: EarlyProgram | null }[] = [];

	constructor(renderer: WebGLRenderer) {
		this.#renderer = renderer;
		this.compile();
	}

	/** Call again for a new context. */
	compile() {
		const { gl } = this.#renderer, extension = gl.getExtension("KHR_parallel_shader_compile") as { COMPLETION_STATUS_KHR: number } | null;
		this.#compiling = PAGES.map(pages => ({ pages, early: extension && new EarlyProgram(gl, program(pages), extension.COMPLETION_STATUS_KHR) }));
	}

	get ready() { return !this.#compiling.length; }

	/** Call every frame. Gives PixiJS at most one program that is compiled. */
	update() {
		const next = this.#compiling[0];
		if (!next || next.early && !next.early.done) return;
		(this.#renderer.shader as unknown as { _getProgramData(program: GlProgram): unknown })._getProgramData(program(next.pages));
		next.early?.destroy();
		this.#compiling.shift();
	}

	/** One for all frames of an atlas. */
	geometry(corners: Buffer, bytes: number): Geometry {
		const parts = 2 ** Math.ceil(Math.log2(Math.max(1, bytes / STRIDE / 4)));
		let indexBuffer = this.#indices.get(parts);
		if (!indexBuffer) this.#indices.set(parts, indexBuffer = createIndices(parts));
		const attribute = (format: "float32x2" | "unorm8x4", offset: number) => ({ buffer: corners, format, stride: STRIDE, offset });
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
		geometry.destroy();	// not the indices, others use them
		this.#renderer.geometry.reset();	// it still remembers the last vertex array object
	}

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
	readonly #first: number;	// state
	readonly #geometry: Geometry;
	readonly #shape: RigShape;
	readonly #masks: readonly (AlphaMask | null)[];
	readonly #shader: Shader | null;

	constructor(layout: AnimationLayout, fps: number, pages: readonly Page[], vertices: Corners) {
		this.states = layout.states as readonly (readonly PartRange[])[];
		this.fps = fps;
		this.#first = layout.number * DIRECTIONS;
		this.#geometry = vertices.geometry;
		this.#shape = vertices.shape!;
		this.#masks = pages.map(page => page.mask);
		const count = roundUp(pages.length);
		this.#shader = pages.length ? new Shader({
			glProgram: program(count),
			// the others are never read. All rigs have the same there, so PixiJS does not bind it again
			resources: Object.fromEntries(Array.from({ length: count }, (_, i) => [`uPage${i}`, pages[i]?.source ?? Texture.EMPTY.source])),
		}) : null;
	}

	show(node: Container | null, parent: Container, state: number, number: number): Container | null {
		const range = this.states[state]![number];
		if (!range?.[1] || !this.#shader) {
			if (node) node.visible = false;
			return node;
		}
		const mesh = node as RigMesh | null ?? parent.addChild(new RigMesh({ geometry: this.#geometry, shader: this.#shader }));
		mesh.visible = true;
		mesh.geometry = this.#geometry;
		mesh.shader = this.#shader;
		mesh.first = range[0] * 6;
		mesh.count = range[1] * 6;
		return mesh;
	}

	offset(): readonly [number, number] { return [0, 0]; }	// buildings: convert.py has moved the parts already

	top(state: number): readonly [number, number] {
		const area = this.bounds(state, 0);
		return area ? [(area[0] + area[2]) / 2, area[1]] : [0, 0];
	}

	hits(state: number, number: number, x: number, y: number) { return this.#shape.hits(this.#first + state, number, this.#masks, x, y); }

	bounds(state: number, number: number) { return this.#shape.area(this.#first + state, number); }

	destroy() { this.#shader?.destroy(); }	// not the program, others use it
}
