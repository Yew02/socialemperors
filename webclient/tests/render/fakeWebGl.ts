// Just enough of a browser for the real PixiJS to run in Node. Nothing is drawn, but every object
// on the "graphics card" is counted, and wrong calls (deleted objects, closed pictures) are errors.

type Kind = "Texture" | "Buffer" | "VertexArray";
interface GlObject { kind: string; deleted: boolean }

const TYPES: Record<string, string> = { mat3: "FLOAT_MAT3", vec4: "FLOAT_VEC4", vec2: "FLOAT_VEC2", float: "FLOAT", sampler2D: "SAMPLER_2D" };

const constants = new Map<string, number>([["UNMASKED_RENDERER_WEBGL", 0x9246]]);
function constant(name: string): number {
	if (!constants.has(name)) constants.set(name, 0x10000 + constants.size);
	return constants.get(name)!;
}

export class FakeWebGl2 {
	readonly alive: Record<Kind, Set<GlObject>> = { Texture: new Set(), Buffer: new Set(), VertexArray: new Set() };
	uploads = 0;	// pictures
	draws = 0;
	lost = false;
	readonly errors: string[] = [];
	canvas!: HTMLCanvasElement;

	static create(): FakeWebGl2 {
		return new Proxy(new FakeWebGl2(), {
			get(object, name) {
				const value: unknown = Reflect.get(object, name, object);
				if (name in object || typeof name === "symbol") return typeof value === "function" ? value.bind(object) : value;
				return /^[A-Z0-9_]+$/.test(name) ? constant(name) : () => null;	// a call without an effect here
			},
			set(object, name, value) { return Reflect.set(object, name, value, object); },
		});
	}

	#create(kind: Kind) { const object = { kind, deleted: false }; this.alive[kind].add(object); return object; }
	#delete(kind: Kind, object: GlObject | null) { if (object) { object.deleted = true; this.alive[kind].delete(object); } }
	#use(object: GlObject | null) { if (object?.deleted) this.errors.push(`${object.kind} was used after it was deleted`); }

	createTexture() { return this.#create("Texture"); }
	createBuffer() { return this.#create("Buffer"); }
	createVertexArray() { return this.#create("VertexArray"); }
	deleteTexture(object: GlObject) { this.#delete("Texture", object); }
	deleteBuffer(object: GlObject) { this.#delete("Buffer", object); }
	deleteVertexArray(object: GlObject) { this.#delete("VertexArray", object); }
	bindTexture(_: number, object: GlObject) { this.#use(object); }
	bindBuffer(_: number, object: GlObject) { this.#use(object); }
	bindVertexArray(object: GlObject) { this.#use(object); }
	drawElements() { this.draws++; }
	texImage2D(...values: unknown[]) {
		const picture = values.at(-1) as { closed?: boolean } | null;
		if (picture?.closed === undefined) return;
		if (picture.closed) this.errors.push("a closed picture was uploaded");
		this.uploads++;
	}

	isContextLost() { return this.lost; }
	getContextAttributes() { return { stencil: true }; }
	getExtension(name: string) { return name === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null; }
	getParameter(name: number) { return name === 0x9246 ? "ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 (0x25E2) Direct3D11 vs_5_0 ps_5_0, D3D11)" : 16; }
	getShaderPrecisionFormat() { return { precision: 23 }; }
	getShaderParameter() { return true; }
	checkFramebufferStatus() { return constant("FRAMEBUFFER_COMPLETE"); }

	createShader() { return { source: "" }; }
	shaderSource(shader: { source: string }, source: string) { shader.source = source; }
	createProgram() { return { source: "" }; }
	attachShader(program: { source: string }, shader: { source: string }) { program.source += shader.source; }
	getProgramParameter(program: { source: string }, name: number) {
		if (name === constant("ACTIVE_ATTRIBUTES")) return this.#variables(program, "in").length;
		if (name === constant("ACTIVE_UNIFORMS")) return this.#variables(program, "uniform").length;
		if (name === constant("ACTIVE_UNIFORM_BLOCKS")) return 0;
		return true;
	}
	getActiveAttrib(program: { source: string }, i: number) { return this.#variables(program, "in")[i]; }
	getActiveUniform(program: { source: string }, i: number) { return this.#variables(program, "uniform")[i]; }
	getAttribLocation(program: { source: string }, name: string) { return this.#variables(program, "in").findIndex(variable => variable.name === name); }
	getUniformLocation(_: unknown, name: string) { return { name }; }

	#variables({ source }: { source: string }, word: "in" | "uniform") {
		const code = word === "in" ? source.slice(0, source.indexOf("main(")) : source;
		const result = new Map<string, { name: string; size: number; type: number }>();
		for (const [, type, list] of code.matchAll(new RegExp(`(?<!flat )\\b${word}\\s+(mat3|vec4|vec2|float|sampler2D)\\s+([^;]+);`, "g"))) {
			for (const item of list!.split(",")) {
				const [, name, size] = /(\w+)(?:\[(\d+)\])?/.exec(item)!;
				result.set(name!, { name: name! + (size ? "[0]" : ""), size: Number(size ?? 1), type: constant(TYPES[type!]!) });
			}
		}
		return [...result.values()];
	}
}

/** The canvas elements are event targets, that is all PixiJS and the camera need. */
export function installBrowser(define: (name: string, value: unknown) => void) {
	const contexts: FakeWebGl2[] = [];
	class Canvas extends EventTarget {
		width = 300;
		height = 150;
		style = {};
		parentNode: { removeChild(canvas: Canvas): void } | null = null;
		gl: FakeWebGl2 | null = null;
		getContext(type: string) {
			if (!type.startsWith("webgl")) return null;
			if (!this.gl) {
				contexts.push(this.gl = FakeWebGl2.create());
				this.gl.canvas = this as unknown as HTMLCanvasElement;
			}
			return this.gl;
		}
		setPointerCapture() {}
	}
	const global = new EventTarget();
	const document = Object.assign(new EventTarget(), {
		createElement: () => new Canvas(), baseURI: "http://localhost/", body: { contains: () => true }, documentElement: {},
	});
	define("WebGL2RenderingContext", FakeWebGl2);
	define("WebGLRenderingContext", class {});
	define("HTMLCanvasElement", Canvas);
	define("document", document);
	define("window", globalThis);
	define("devicePixelRatio", 1);
	define("innerWidth", 800);
	define("innerHeight", 600);
	define("requestAnimationFrame", () => 0);
	define("cancelAnimationFrame", () => {});
	define("addEventListener", global.addEventListener.bind(global));
	define("removeEventListener", global.removeEventListener.bind(global));
	const children: unknown[] = [];
	const parent = {
		prepend(canvas: Canvas) { children.push(canvas); canvas.parentNode = parent; },
		removeChild(canvas: Canvas) { children.splice(children.indexOf(canvas), 1); canvas.parentNode = null; },
	};
	return { contexts, children, parent: parent as unknown as HTMLElement };
}
