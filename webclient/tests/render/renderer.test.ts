// The real PixiJS with a fake WebGL: finds objects that are not freed or used too long, not wrong pictures.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FakeWebGl2, installBrowser } from "./fakeWebGl.ts";
import { frames, PAGE_BYTES, rig } from "./fixtures.ts";
import type { GameEvent, Kind, Thing, World } from "../../src/game/types.ts";
import type { AssetSource, AtlasData, Renderer } from "../../src/render/types.ts";

type Writable<T> = { -readonly [K in keyof T]: T[K] };

const ATLASES: Record<string, AtlasData> = {
	house: frames("house", [[0]], false),
	archer: frames("archer", [[0], [1], [2], [3]]),
	dragon: rig("dragon", [[0, 2], [2, 3]], 4),
};
const kind = (image: string, unit: boolean): Kind => ({ id: 1, name: image, image, unit, width: 2, height: 2, velocity: 10 });

let browser: ReturnType<typeof installBrowser>;
beforeEach(() => {
	browser = installBrowser((name, value) => vi.stubGlobal(name, value));
	vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function setup() {
	const things = new Map<number, Thing>(), listeners = new Set<(event: GameEvent) => void>();
	const world: World = {
		size: 100, level: 1, things, dispatch() {}, update() {},
		listen(listener) { listeners.add(listener); return () => listeners.delete(listener); },
	};
	let open = 0;
	const assets: AssetSource = {
		atlas: async name => ATLASES[name] ?? null,
		page: async () => {
			open++;
			const bitmap = { width: 100, height: 100, closed: false, close() { if (!bitmap.closed) open--; bitmap.closed = true; bitmap.width = bitmap.height = 0; } };
			return bitmap as unknown as ImageBitmap;
		},
		vertices: async () => new ArrayBuffer(400 * 4 * 28),
	};
	const add = (image: string, x = 50, y = 50) => {
		const thing: Writable<Thing> = { id: things.size + 1, kind: kind(image, image !== "house"), x, y, orientation: 0, direction: 3, mirrored: false, animation: 0 };
		things.set(thing.id, thing);
		for (const listener of listeners) listener({ type: "added", thing });
		return thing;
	};
	const remove = (thing: Thing) => {
		things.delete(thing.id);
		for (const listener of listeners) listener({ type: "removed", thing });
	};
	const { createRenderer } = await import("../../src/render/renderer.ts");
	add("house");
	const renderer: Renderer = await createRenderer(world, assets, browser.parent);
	const gl = (renderer.canvas as unknown as { gl: FakeWebGl2 }).gl;
	let now = 0;
	const run = async (count = 40) => {
		for (let i = 0; i < count; i++) {
			const before = gl.uploads;
			renderer.draw(now += 50);
			expect(gl.uploads - before).toBeLessThanOrEqual(1);
			await new Promise(done => setImmediate(done));
		}
		expect(gl.errors).toEqual([]);
	};
	const count = () => ({ textures: gl.alive.Texture.size, buffers: gl.alive.Buffer.size, arrays: gl.alive.VertexArray.size });
	return { renderer, gl, run, add, remove, count, listeners, open: () => open };
}

test("loads, draws, frees everything that left the screen, and loads it again", async () => {
	const { renderer, gl, run, add, count, open } = await setup();
	await run();
	const before = count(), draws = gl.draws;
	await run(1);
	const perFrame = gl.draws - draws;

	const archer = add("archer"), dragon = add("dragon");
	const ready = renderer.ready();
	await run();
	await ready;
	expect(gl.draws).toBeGreaterThan(draws + 1);
	archer.animation = dragon.animation = 3;
	await run();
	const stats = renderer.stats();
	expect(stats).toMatchObject({ things: 3, visible: 3, atlases: 3, budgetBytes: 1536e6, gpu: "NVIDIA GeForce RTX 3050" });
	expect(stats.textureBytes).toBe((1 + 4 + 3) * PAGE_BYTES + 400 * 4 * 28);
	expect(open()).toBe(0);
	const all = count();
	expect(all.textures).toBe(before.textures + 7);
	expect(all.arrays).toBeGreaterThan(before.arrays);

	archer.x = dragon.x = 500;
	renderer.setBudget(0);
	await run();
	expect(renderer.stats().textureBytes).toBe(PAGE_BYTES);
	expect(count().textures).toBe(before.textures);
	expect(count().arrays).toBe(before.arrays);
	expect(count().buffers).toBe(before.buffers + 1);	// indices for 10 parts, shared by all rigs
	const last = gl.draws;
	await run(1);
	expect(gl.draws - last).toBe(perFrame);

	archer.x = dragon.x = 50;
	await run();
	expect(renderer.stats().textureBytes).toBe((1 + 1 + 3) * PAGE_BYTES + 400 * 4 * 28);
	renderer.setBudget(null);
	await run();
	expect(renderer.stats().budgetBytes).toBe(1536e6);
	expect(count()).toMatchObject({ textures: all.textures, buffers: all.buffers });
	renderer.destroy();
});

test("removed things, footprints and a moving mirrored unit", async () => {
	const { renderer, run, add, remove } = await setup();
	const dragon = add("dragon");
	renderer.showFootprints(true);
	await run();
	dragon.mirrored = true;
	for (let i = 0; i < 10; i++) { dragon.x += 0.1; await run(1); }
	remove(dragon);
	await run();
	expect(renderer.stats()).toMatchObject({ things: 1, visible: 1, atlases: 1 });
	renderer.look(10, 10, 2);
	await run();
	expect(renderer.stats().visible).toBe(0);
	renderer.destroy();
});

test("a new WebGL context loads everything again", async () => {
	const { renderer, gl, run, add } = await setup();
	add("dragon");
	add("archer");
	await run();
	const { textureBytes } = renderer.stats(), uploads = gl.uploads;
	gl.lost = true;
	renderer.canvas.dispatchEvent(new Event("webglcontextlost"));
	await run(3);
	expect(gl.uploads).toBe(uploads);
	gl.lost = false;
	renderer.canvas.dispatchEvent(new Event("webglcontextrestored"));
	await run();
	expect(gl.uploads).toBe(uploads * 2);
	expect(renderer.stats().textureBytes).toBe(textureBytes);
	renderer.destroy();
});

test("destroy while loading", async () => {
	const { renderer, gl, run, add, listeners, open } = await setup();
	add("dragon");
	add("archer");
	await run(3);
	const ready = renderer.ready();
	renderer.destroy();
	renderer.destroy();
	await ready;
	await new Promise(done => setTimeout(done, 5));
	expect(open()).toBe(0);
	expect(listeners.size).toBe(0);
	expect(browser.children).toEqual([]);
	renderer.draw(1e6);	// main.ts goes on calling it
	expect(gl.errors).toEqual([]);
});
