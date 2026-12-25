// Draws a part of a large geometry. The pipe of PixiJS for meshes can only draw a whole one, so that every
// frame of an animation would need its own geometry and vertex array object: thousands while scrolling.
import { BindGroup, Buffer, BufferUsage, ExtensionType, extensions, Matrix, Mesh, State, UniformGroup } from "pixi.js";
import type { Geometry, InstructionSet, RenderPipe, Shader, WebGLRenderer } from "pixi.js";

const PIPE = "rig";

export class RigMesh extends Mesh<Geometry, Shader> {
	override readonly renderPipeId = PIPE;
	/** Indices, PixiJS does not have to know when they change. */
	first = 0;
	count = 0;
}

class RigPipe implements RenderPipe<RigMesh> {
	static readonly extension = { type: [ExtensionType.WebGLPipes], name: PIPE } as const;
	readonly #renderer: WebGLRenderer;
	readonly #state = State.for2d();
	readonly #uniforms = new UniformGroup({ uTransformMatrix: { value: new Matrix(), type: "mat3x3<f32>" }, uAlpha: { value: 1, type: "f32" } });
	readonly #group = new BindGroup({ 0: this.#uniforms });

	constructor(renderer: WebGLRenderer) { this.#renderer = renderer; }

	addRenderable(mesh: RigMesh, instructions: InstructionSet) {
		this.#renderer.renderPipes.batch.break(instructions);
		instructions.add(mesh);
	}
	updateRenderable() {}
	validateRenderable() { return false; }
	destroyRenderable() {}

	execute(mesh: RigMesh) {
		if (!mesh.isRenderable) return;
		this.#uniforms.uniforms.uTransformMatrix = mesh.groupTransform;
		this.#uniforms.uniforms.uAlpha = mesh.groupAlpha;
		this.#uniforms.update();
		const { geometry, shader } = mesh;
		if (!shader) return;
		shader.groups[100] = this.#renderer.globalUniforms.bindGroup;
		shader.groups[101] = this.#group;
		this.#renderer.encoder.draw({ geometry, shader, state: this.#state, size: mesh.count, start: mesh.first });
	}

	destroy() {}
}

extensions.add(RigPipe);	// has to happen before a renderer is created, so when this file is loaded

/** Two triangles for every part: its corners 0 1 2 and 0 2 3. */
export function createIndices(parts: number): Buffer {
	const data = new Uint32Array(parts * 6);
	for (let i = 0, corner = 0; i < data.length; corner += 4) {
		data[i++] = corner;
		data[i++] = corner + 1;
		data[i++] = corner + 2;
		data[i++] = corner;
		data[i++] = corner + 2;
		data[i++] = corner + 3;
	}
	return new Buffer({ data, usage: BufferUsage.INDEX | BufferUsage.COPY_DST });
}
