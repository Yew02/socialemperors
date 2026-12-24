import { stats } from "./textures.js";

// Units made of parts. The corners of all parts in all frames are on the GPU, showing a frame is one draw call.
const STRIDE = 28;	// see pack_rig() in convert.py

const VERTEX = `#version 300 es
	in vec2 aPosition; in vec2 aUV; in vec4 aMultiply; in vec4 aAdd; in vec4 aPart;
	uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
	out vec2 vUV; out vec4 vMultiply, vAdd; flat out ivec2 vPart;
	void main() {
		gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
		vUV = aUV; vMultiply = aMultiply; vAdd = aAdd; vPart = ivec2(aPart.xy * 255.0 + 0.5);
	}`;

const fragment = pages => `#version 300 es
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

const programs = new Map();
function program(pages) {
	if (!programs.has(pages)) programs.set(pages, PIXI.GlProgram.from({ vertex: VERTEX, fragment: fragment(pages), name: `rig-${pages}` }));
	return programs.get(pages);
}

/** The corners of all animations of a unit. */
export function rigBuffer(vertices) {
	stats.bytes += vertices.byteLength;
	return new PIXI.Buffer({ data: new Uint8Array(vertices), usage: PIXI.BufferUsage.VERTEX | PIXI.BufferUsage.COPY_DST });
}

export function rigShader(sources) {
	return new PIXI.Shader({
		glProgram: program(sources.length),
		resources: Object.fromEntries(sources.map((source, i) => [`uPage${i}`, source])),
	});
}

/** Turns the ranges of an atlas into frames: [[first part, number of parts]] -> geometries, made when first shown. */
export function rigFrames(ranges, buffer, shader) {
	return ranges.map(frames => frames.map(([first, count]) => ({ first, count, buffer, shader, geometry: null })));
}

function geometry(frame) {
	const at = frame.first * 4 * STRIDE;
	const attribute = (format, offset) => ({ buffer: frame.buffer, format, stride: STRIDE, offset: at + offset });
	const indices = new Uint16Array(frame.count * 6);
	for (let i = 0; i < frame.count; i++) indices.set([0, 1, 2, 0, 2, 3].map(corner => i * 4 + corner), i * 6);
	return new PIXI.Geometry({
		attributes: {
			aPosition: attribute("float32x2", 0), aUV: attribute("float32x2", 8),
			aMultiply: attribute("unorm8x4", 16), aAdd: attribute("unorm8x4", 20), aPart: attribute("unorm8x4", 24),
		},
		indexBuffer: indices,
	});
}

export class RigView {
	constructor(parent) { this.parent = parent; this.mesh = null; }

	show(frame) {
		const visible = frame.count > 0;
		if (visible) {
			frame.geometry ??= geometry(frame);
			if (!this.mesh) {
				this.mesh = new PIXI.Mesh({ geometry: frame.geometry, shader: frame.shader });
				this.parent.addChild(this.mesh);
			} else this.mesh.geometry = frame.geometry;
		}
		if (this.mesh) this.mesh.visible = visible;
	}
}
