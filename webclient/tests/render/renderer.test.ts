// The real PixiJS with a fake WebGL: finds objects that are not freed or used too long, not wrong pictures.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FakeWebGl2, installBrowser } from "./fakeWebGl.ts";
import { frame, frames, makeActivity, makeKind, PAGE_BYTES, rig } from "./fixtures.ts";
import type { GameEvent, Thing, World } from "../../src/game/types.ts";
import { tileX, tileY } from "../../src/render/map.ts";
import type { AssetSource, AtlasData, Pick, Renderer } from "../../src/render/types.ts";

type Writable<T> = { -readonly [K in keyof T]: T[K] };

const SHAPE = 20 * 40;	// bytes: the dragon has 20 states, its (invisible) parts are not kept
const ATLASES: Record<string, AtlasData> = {
	house: frames("house", [[0]], false),
	archer: frames("archer", [[0], [1], [2], [3]]),
	house2: frames("house2", [[0]], false),
	sheep: frames("sheep", [[0]]),
	palace: rig("palace", [[0, 1]], 1),
	tower: frames("tower", [[0]], false),
	farm: { ...frames("farm", [[0]], false), variants: [[[frame(1)]], [[frame(2)]]] },
	dragon: rig("dragon", [[0, 2], [2, 3]], 4),
};
/** 400 parts, all of them 50 px large. */
const CORNERS = new Float32Array(400 * 4 * 7).map((_, i) => [[0, 0], [50, 0], [50, 50], [0, 50]][Math.floor(i / 7) % 4]![i % 7] ?? 0);
const BUILDINGS = ["palace", "tower", "house", "house2", "farm"];
const kind = (image: string, unit: boolean) => makeKind({ name: image, image, unit, animal: image === "sheep", accepts: image === "farm" ? [500, 501] : null, width: 2, height: 2, orientations: unit ? 1 : 2, collect: unit ? null : { resource: "gold", amount: 5, seconds: 60 } });

let browser: ReturnType<typeof installBrowser>;
beforeEach(() => {
	browser = installBrowser((name, value) => vi.stubGlobal(name, value));
	vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function setup() {
	const things = new Map<number, Thing>(), listeners = new Set<(event: GameEvent) => void>();
	const world: Writable<World> = {
		size: 100, things, drops: new Map(), dispatch() {}, update() {}, time: () => 1000, selection: new Set(), placement: null, survival: null, raid: null, tool: "select", spellbook: { spells: [], ranks: [], manaPrices: [], manaAmount: 5 }, spell: null, scene: null, helpable: null,
		land: [{ x: 20, y: 20, width: 60, height: 60 }],
		status: { player: null, readOnly: false, level: 1, xp: 0, levelStart: 0, nextLevel: null, resources: { gold: 0, wood: 0, stone: 0, food: 0, cash: 0 },
			population: { used: 0, limit: 0 }, training: {}, storage: [], unitStorage: null, land: [], landOffer: null, market: null, goals: [], daily: null, forge: null, houses: {}, darts: null, terrain: "grass", survival: null, dragons: null, monsters: null, quest: null, towns: { current: 0, list: [{ race: "humans", level: 1, name: "" }], offer: null }, magic: { mana: 0, learned: {} }, island: null, visit: null, spy: null, helpers: [], sandbox: false, waits: null },
		kind: () => null,
		listen(listener) { listeners.add(listener); return () => listeners.delete(listener); },
	};
	let open = 0;
	const slow = new Map<string, Promise<void>>();
	const assets: AssetSource = {
		atlas: async name => { if (slow.has(name)) await slow.get(name); return ATLASES[name] ?? null; },
		page: async file => {
			if (slow.has(file)) await slow.get(file);
			open++;
			const bitmap = { width: 100, height: 100, closed: false, close() { if (!bitmap.closed) open--; bitmap.closed = true; bitmap.width = bitmap.height = 0; } };
			return bitmap as unknown as ImageBitmap;
		},
		vertices: async () => CORNERS.buffer,
	};
	let last = 0;
	const add = (image: string, x = 50, y = 50) => {
		const thing: Writable<Thing> = { id: ++last, kind: kind(image, !BUILDINGS.includes(image)), enemy: false, life: 1, x, y, orientation: 0, direction: 3, mirrored: false, animation: 0, ready: null, own: true, activity: null, lift: 0, ailments: [], skills: null, summoned: false, copy: false, hidden: false, size: 1, recharging: false };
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
			const before = gl.bytes;
			renderer.draw(now += 50);
			expect(gl.bytes - before).toBeLessThanOrEqual(4 * 1024 * 1024);
			await new Promise(done => setImmediate(done));
		}
		expect(gl.errors).toEqual([]);
	};
	const count = () => ({ textures: gl.alive.Texture.size, buffers: gl.alive.Buffer.size, arrays: gl.alive.VertexArray.size });
	const send = (event: GameEvent) => { for (const listener of listeners) listener(event); };
	return { renderer, world, send, slow, gl, run, add, remove, count, listeners, open: () => open };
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
	expect(stats.textureBytes).toBe((1 + 4 + 3) * PAGE_BYTES + 400 * 4 * 28 + SHAPE);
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
	expect(renderer.stats().textureBytes).toBe((1 + 1 + 3) * PAGE_BYTES + 400 * 4 * 28 + SHAPE);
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

/** A mouse event over a point of the map, look(50, 50, 1) puts the tile (50, 50) at (400, 300) of 800 x 600. */
function mouse(renderer: Renderer, type: string, x: number, y: number, more: object = {}) {
	const at = { clientX: 100 + 400 + x - tileX(50, 50), clientY: 50 + 300 + y - tileY(50, 50) };
	renderer.canvas.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, pointerType: "mouse", button: 0, shiftKey: false, ctrlKey: false, metaKey: false, ...at, ...more }));
}

function record(renderer: Renderer) {
	const calls: unknown[][] = [];
	renderer.setPointerHandler({
		click: (at, modifiers) => calls.push(["click", at, modifiers]), alternate: at => calls.push(["alternate", at]),
		box: units => calls.push(["box", units]), hover: at => calls.push(["hover", at]),
	});
	return calls;
}

test("clicks, the box and hover are reported", async () => {
	const { renderer, run, add, remove } = await setup(), calls = record(renderer);
	renderer.look(50, 50, 1);
	const archer = add("archer", 56, 50), dragon = add("dragon", 50, 57);
	await run();
	const click = (x: number, y: number, more = {}) => { mouse(renderer, "pointerdown", x, y, more); mouse(renderer, "pointerup", x, y, more); };
	const x = tileX(56, 50), y = tileY(56, 50);
	click(x + 40, y + 40, { ctrlKey: true });	// the picture is from (-10, -20) to (88, 78)
	expect(calls.pop()).toEqual(["click", { x: 57, y: 50, thing: archer.id }, { shift: false, ctrl: true }]);
	click(x + 40, y + 200, { button: 2 });
	expect(calls.pop()).toEqual(["alternate", { x: 60, y: 53, thing: null }]);
	archer.mirrored = true;
	await run(1);
	click(x + 40, y + 40);
	expect((calls.pop()![1] as Pick).thing).toBeNull();
	click(x - 40, y + 40);
	expect((calls.pop()![1] as Pick).thing).toBe(archer.id);

	mouse(renderer, "pointerdown", tileX(50, 60), tileY(56, 50) - 100, { shiftKey: true });
	mouse(renderer, "pointermove", x + 50, y + 100);
	calls.length = 0;
	await run(1);
	expect(calls).toEqual([]);	// no hover while a box is drawn
	mouse(renderer, "pointerup", x + 50, y + 100);
	expect(calls.pop()).toEqual(["box", [archer.id, dragon.id]]);	// not the house

	mouse(renderer, "pointermove", 0, tileY(50, 50));
	mouse(renderer, "pointermove", 0, tileY(50, 50));
	expect(calls).toEqual([]);
	await run(5);
	expect(calls.splice(0)).toHaveLength(1);
	renderer.look(40, 50, 1);	// the camera moves under the mouse
	await run(5);
	expect(calls.splice(0)).toMatchObject([["hover", { x: 40, y: 50 }]]);
	mouse(renderer, "pointerleave", 0, 0);
	renderer.look(50, 50, 1);
	await run(5);
	remove(archer);
	renderer.setPointerHandler(null);
	click(0, 0);
	expect(calls).toEqual([]);
	renderer.destroy();
});

test("marks, signs, the placement and amounts are drawn and freed", async () => {
	const { renderer, world, send, gl, run, add, remove, count } = await setup(), calls = record(renderer);
	renderer.look(50, 50, 1);
	const house = world.things.get(1)! as Writable<Thing>;
	await run();
	/** Rectangles in a frame. */
	const drawn = async () => { const before = gl.indices; await run(1); return (gl.indices - before) / 6; };
	const nothing = await drawn(), before = count();

	house.ready = 1001;
	expect(await drawn()).toBe(nothing);
	house.ready = 1000;	// without an event
	expect(await drawn()).toBe(nothing + 1);
	mouse(renderer, "pointerdown", tileX(50, 50), tileY(50, 50) - 60);	// above the picture
	mouse(renderer, "pointerup", tileX(50, 50), tileY(50, 50) - 60);
	expect(calls.at(-1)![1]).toMatchObject({ thing: house.id });
	mouse(renderer, "pointerleave", 0, 0);

	const archer = add("archer", 56, 50);
	await run();
	const without = await drawn();
	world.selection = new Set([house.id, archer.id, 99]);
	await run(1);	// makes the pictures of the marks
	expect(await drawn()).toBe(without + 4);	// a mark and the life of each
	remove(archer);
	send({ type: "collected", thing: house, gained: { resource: "gold", amount: 1500 } });
	house.ready = 5000;
	await run(3);
	world.selection = new Set();
	world.placement = { kind: house.kind, thing: house, stored: false, x: 52, y: 52, orientation: 1, allowed: true, waiting: false };
	await run(3);
	world.placement = { ...world.placement, x: 53, allowed: false, waiting: true };
	const tiles = gl.indices;
	await run(3);
	expect(gl.indices - tiles).toBeGreaterThan(3 * 6 * nothing);
	world.placement = null;
	await run(30);	// the amount is gone as well
	expect(await drawn()).toBe(nothing);
	remove(house);
	await run(2);
	expect(count().arrays).toBeLessThanOrEqual(before.arrays + 3);
	renderer.destroy();
	renderer.destroy();
	expect(gl.errors).toEqual([]);
});

/** Rectangles in a frame, a rig has 10 parts. */
const drawnBy = (gl: FakeWebGl2, run: (count: number) => Promise<void>) => async () => {
	const before = gl.indices;
	await run(1);
	return (gl.indices - before) / 6;
};

test("a building looks different while somebody works in it", async () => {
	const { renderer, run, add, gl } = await setup(), farm = add("farm", 52, 52);
	await run();
	const bytes = renderer.stats().textureBytes, drawn = drawnBy(gl, run), before = await drawn();
	farm.activity = makeActivity({ inside: [500, 501], capacity: 2 });
	for (let i = 0; i < 30; i++) expect(await drawn()).toBe(before);	// the old look stays until the new one is loaded
	expect(renderer.stats().textureBytes).toBe(bytes + PAGE_BYTES);	// only the second look
	renderer.destroy();
});

test("a building stays until its upgrade can be seen", async () => {
	const { renderer, run, add, remove, gl, world, slow, count } = await setup();
	await run();
	const house = world.things.get(1)!, drawn = drawnBy(gl, run), before = await drawn();
	let release = () => {};
	slow.set("house2", new Promise(done => { release = done; }));
	remove(house);
	add("house2");
	for (let i = 0; i < 10; i++) expect(await drawn()).toBe(before);
	renderer.setBudget(0);	// what is still shown is not released
	for (let i = 0; i < 10; i++) expect(await drawn()).toBe(before);
	const { textures } = count();
	release();
	for (let i = 0; i < 10; i++) expect(await drawn()).toBe(before);
	await run();
	expect(count().textures).toBe(textures);	// the old picture is gone
	remove([...world.things.values()][0]!);
	expect(await drawn()).toBe(before - 1);	// sold: at once
	renderer.destroy();
	expect(gl.errors).toEqual([]);
});

test("small pictures while the map is seen from far away", async () => {
	const { renderer, run, add, remove, gl, count } = await setup();
	const units = Array.from({ length: 8 }, (_, i) => add(i % 2 ? "dragon" : "archer", 46 + i, 50)), drawn = drawnBy(gl, run);
	renderer.look(50, 50, 0.7);
	await run();
	const large = await drawn(), { textures } = count(), calls = record(renderer);
	const pickedAt = (x: number, y: number) => {
		renderer.canvas.dispatchEvent(Object.assign(new Event("pointerdown"), { pointerId: 1, pointerType: "mouse", button: 0, clientX: x + 100, clientY: y + 50 }));
		renderer.canvas.dispatchEvent(Object.assign(new Event("pointerup"), { pointerId: 1, pointerType: "mouse", button: 0, clientX: x + 100, clientY: y + 50 }));
		return (calls.at(-1)![1] as Pick).thing;
	};
	renderer.look(50, 50, 0.31);	// not yet
	expect(await drawn()).toBe(large);
	renderer.look(50, 50, 0.2);
	await run();
	expect(await drawn()).toBe(large - 4 * 9);	// one rectangle for every dragon
	const lonely = add("archer", 30, 50);	// its picture is from (-10, -20) to (88, 78), for clicks as well
	await run();
	const x = 400 + tileX(30, 50) * 0.2 - tileX(50, 50) * 0.2, y = 300 + tileY(30, 50) * 0.2 - tileY(50, 50) * 0.2;
	expect([pickedAt(x + 40 * 0.2, y + 30 * 0.2), pickedAt(x + 14, y + 12), pickedAt(x - 15, y - 15), pickedAt(x - 8, y + 24)]).toEqual([lonely.id, lonely.id, null, null]);
	remove(lonely);
	renderer.setBudget(0);
	await run();
	const small = renderer.stats().textureBytes;
	expect(small).toBe((2048 * 2048 + 1024 * 1024 * 4) * 4);	// a page and the sheet, no normal pictures
	expect(count().textures).toBeLessThan(textures);

	units[0]!.animation = 1;	// has to load its pictures again, something is shown all the time
	for (let i = 0; i < 40; i++) expect(await drawn()).toBeGreaterThanOrEqual(large - 4 * 9);
	expect(renderer.stats().textureBytes).toBe(small);

	renderer.look(50, 50, 0.31);
	await run(5);
	expect(renderer.stats().textureBytes).toBe(small);
	renderer.look(50, 50, 0.7);
	for (let i = 0; i < 40; i++) expect(await drawn()).toBeGreaterThanOrEqual(large - 4 * 9);
	expect(await drawn()).toBe(large);
	renderer.look(50, 50, 0.2);
	await run();
	gl.lost = true;
	renderer.canvas.dispatchEvent(new Event("webglcontextlost"));
	await run(3);
	gl.lost = false;
	renderer.canvas.dispatchEvent(new Event("webglcontextrestored"));
	await run();
	expect(await drawn()).toBe(large - 4 * 9);
	for (const unit of units) remove(unit);
	await run(3);
	renderer.destroy();
	expect(gl.errors).toEqual([]);
});

test("broken pictures, near and far", async () => {
	const { renderer, run, add, gl, slow } = await setup();
	slow.set("archer", Promise.reject(new Error("broken")));
	add("archer");
	add("dragon", 90, 50);
	add("nothing", 90, 10);
	for (const zoom of [0.7, 0.32, 0.29, 0.15, 0.7]) {
		renderer.look(50, 50, zoom);
		await run(10);
	}
	expect([...renderer.missing].sort()).toEqual(["archer", "nothing"]);
	renderer.destroy();
	expect(gl.errors).toEqual([]);
});

/** Small pictures on two sheets: a tower, and an archer from one direction. */
const SMALL = {
	kind: "frames", version: 3, fps: 1, scale: 0.5, pages: ["small_0.webp", "small_1.webp"], names: ["tower", "archer"],
	states: [[[0, 0, 0, 40, 40, -20, -40]], [[1, 20, 0, 18, 40, -9, -40]]],
} as const;

test("small pictures until the normal ones are loaded", async () => {
	ATLASES.small = SMALL;
	try {
		const { renderer, run, add, gl, slow, open, count } = await setup(), calls = record(renderer), drawn = drawnBy(gl, run);
		renderer.look(50, 50, 1);
		await run();
		const before = await drawn(), { textures } = count();
		let release = () => {};
		const waiting = new Promise<void>(done => { release = done; });
		slow.set("archer", waiting);
		slow.set("tower_0.webp", waiting);
		const archer = add("archer", 56, 50), tower = add("tower", 50, 56);
		await run(5);
		const ready = renderer.ready();
		await run(20);
		await ready;	// they can be seen
		expect(await drawn()).toBe(before + 2);
		expect(renderer.stats().textureBytes).toBe(3 * PAGE_BYTES);
		const at = (x: number, y: number) => { mouse(renderer, "pointerdown", x, y); mouse(renderer, "pointerup", x, y); return (calls.at(-1)![1] as Pick).thing; };
		expect([at(tileX(56, 50), tileY(56, 50) - 40), at(tileX(50, 56) + 30, tileY(50, 56) - 70)]).toEqual([archer.id, tower.id]);
		expect(count().textures).toBe(textures + 2);
		archer.direction = 1;
		expect(await drawn()).toBe(before + 2);

		gl.lost = true;
		renderer.canvas.dispatchEvent(new Event("webglcontextlost"));
		await run(2);
		gl.lost = false;
		renderer.canvas.dispatchEvent(new Event("webglcontextrestored"));
		await run(10);
		expect(await drawn()).toBe(before + 2);
		const again = count().textures;	// with those of the lost context

		release();
		for (let i = 0; i < 20; i++) expect(await drawn()).toBe(before + 2);
		await run(20);
		expect(at(tileX(56, 50) + 40, tileY(56, 50) + 40)).toBe(archer.id);	// the normal picture, see frame()
		expect(count().textures).toBe(again + 4);	// the tower, three animations of the archer
		renderer.destroy();
		expect(open()).toBe(0);
		expect(gl.errors).toEqual([]);
	} finally {
		delete ATLASES.small;
	}
});

test("a building made of parts", async () => {
	const { renderer, run, add, gl } = await setup(), drawn = drawnBy(gl, run);
	await run();
	const before = await drawn(), palace = add("palace", 52, 52);
	palace.ready = 1;
	await run();
	expect(await drawn()).toBe(before + 10 + 1);
	palace.orientation = 1;
	expect(await drawn()).toBe(before + 10 + 1);
	renderer.destroy();
	expect(gl.errors).toEqual([]);
});

test("a wild animal gets a mark when the selected units can catch it", async () => {
	const { renderer, world, run, add, gl } = await setup(), calls = record(renderer), drawn = drawnBy(gl, run);
	renderer.look(50, 50, 1);
	const archer = add("archer", 44, 50), sheep = add("sheep", 56, 50);
	sheep.own = false;
	await run();
	const before = await drawn();
	mouse(renderer, "pointermove", tileX(56, 50) + 40, tileY(56, 50) + 40);
	expect(await drawn()).toBe(before);	// nobody is selected
	world.selection = new Set([archer.id]);
	await run(1);
	expect(await drawn()).toBe(before + 3);	// the life of the archer too
	sheep.x = 52;	// it walks away
	await run(2);
	expect((calls.at(-1)![1] as Pick).thing).toBeNull();
	expect(await drawn()).toBe(before + 2);
	sheep.x = 56;
	await run(1);
	mouse(renderer, "pointermove", tileX(56, 50) + 41, tileY(56, 50) + 40);
	await run(1);
	expect(await drawn()).toBe(before + 3);
	sheep.own = true;	// caught
	await run(1);
	expect(await drawn()).toBe(before + 2);
	renderer.destroy();
	expect(gl.errors).toEqual([]);
});

test("a fight: life bars, numbers, something that flies, fire, and those who fall", async () => {
	const { renderer, world, run, add, gl, send, remove, count } = await setup(), drawn = drawnBy(gl, run);
	renderer.look(50, 50, 1);
	const archer = add("archer", 46, 50), enemy = add("archer", 54, 50), tower = add("tower", 52, 46);
	enemy.own = false;
	enemy.enemy = true;
	enemy.kind = { ...enemy.kind, life: 100 };
	enemy.life = 100;
	await run();
	const before = await drawn(), first = count();
	enemy.life = 40;
	expect(await drawn()).toBe(before + 2);	// the bar with a red part
	send({ type: "life", thing: enemy, amount: -60, critical: true });
	send({ type: "life", thing: enemy, amount: -60, critical: false });	// too soon for another number
	expect(await drawn()).toBe(before + 2 + 3);	// -60
	await run(25);
	expect(await drawn()).toBe(before + 2);

	send({ type: "attack", from: archer, to: enemy, projectile: "arrow", seconds: 0.5 });
	await run(3);	// the page is loaded
	expect(await drawn()).toBe(before + 3);
	send({ type: "attack", from: archer, to: enemy, projectile: null, seconds: 0 });
	send({ type: "attack", from: archer, to: enemy, projectile: "p.unheard", seconds: 0.2 });
	await run(10);
	expect(await drawn()).toBe(before + 2);

	tower.life = 0.5;
	expect(await drawn()).toBe(before + 2 + 3);	// bar and fire
	tower.life = 1;
	expect(await drawn()).toBe(before + 2);

	remove(enemy);
	send({ type: "died", thing: enemy });
	expect(world.things.has(enemy.id)).toBe(false);
	expect(await drawn()).toBe(before);	// it lies there, without a bar
	await run(60);	// 3 seconds
	expect(await drawn()).toBe(before);
	await run(50);
	expect(await drawn()).toBe(before - 1);

	send({ type: "died", thing: tower });	// before "removed"
	remove(tower);
	expect(await drawn()).toBe(before - 1);
	await run(25);
	expect(await drawn()).toBe(before - 2);
	remove(archer);	// goes into a building
	await run(1);
	expect(await drawn()).toBe(before - 3);
	expect(count().arrays).toBeLessThanOrEqual(first.arrays + 3);

	const last = add("archer", 50, 52);
	await run();
	send({ type: "died", thing: last });
	send({ type: "attack", from: archer, to: last, projectile: "rock", seconds: 1 });	// both are gone
	await run(1);
	renderer.destroy();
	expect(gl.errors).toEqual([]);
});

test("units inside a fortress stand on it, shoot from there, and are freed with it", async () => {
	const { renderer, world, run, add, gl, send, remove } = await setup(), drawn = drawnBy(gl, run);
	world.kind = () => kind("archer", true);
	renderer.look(50, 50, 1);
	await run();
	const before = await drawn(), enemy = add("archer", 53, 50);
	enemy.enemy = true;
	const fortress = add("tower");
	fortress.kind = { ...fortress.kind, fights: "tower", accepts: [1] };
	await run();
	const empty = await drawn();
	fortress.activity = makeActivity({ inside: [1, 1, 1], capacity: 6 });
	await run();
	expect(await drawn()).toBe(empty + 3);
	send({ type: "guard", from: fortress, place: 2, to: enemy, projectile: "arrow", seconds: 0.5 });
	await run(3);
	expect(await drawn()).toBe(empty + 4);
	await run(20);
	fortress.activity = makeActivity({ inside: [1], capacity: 6 });
	expect(await drawn()).toBe(empty + 1);
	renderer.setBudget(0);
	fortress.x = 500;
	await run();
	fortress.x = 50;
	renderer.setBudget(null);
	await run();
	expect(await drawn()).toBe(empty + 1);
	remove(fortress);
	remove(enemy);
	await run();
	expect(await drawn()).toBe(before);
	expect(renderer.stats().atlases).toBe(1);
	renderer.destroy();
	expect(gl.errors).toEqual([]);
});

test("a thousand things and two hundred that fight are drawn quickly", async () => {
	const { renderer, run, add, send, gl } = await setup();
	renderer.look(50, 50, 0.5);
	const units = Array.from({ length: 200 }, (_, i) => add("archer", 40 + i % 20, 40 + Math.floor(i / 20)));
	for (let i = 0; i < 800; i++) add("house", 20 + i % 30, 20 + Math.floor(i / 30));
	await run(60);
	units.forEach((unit, i) => { unit.life = 0.5; unit.animation = 2; unit.enemy = i % 2 > 0; unit.own = i % 2 === 0; });
	const begin = performance.now();
	for (let frame = 0; frame < 60; frame++) {
		for (let i = frame % 10; i < 200; i += 10) {
			send({ type: "attack", from: units[i]!, to: units[199 - i]!, projectile: "arrow", seconds: 0.4 });
			send({ type: "life", thing: units[i]!, amount: -5, critical: false });
		}
		await run(1);
	}
	process.stderr.write(`${((performance.now() - begin) / 60).toFixed(2)} ms per frame\n`);
	renderer.destroy();
	expect(gl.errors).toEqual([]);
});

test("a scene: the camera goes there and back, and who fades away does not fall down", async () => {
	const { renderer, world, run, add, gl, send, remove } = await setup(), calls = record(renderer), drawn = drawnBy(gl, run);
	renderer.look(50, 50, 1);
	const boss = add("archer", 53, 50), other = add("archer", 47, 50);
	boss.own = other.own = false;
	boss.enemy = other.enemy = true;
	boss.kind = { ...boss.kind, id: 77 };
	await run();
	const before = await drawn(), errors = gl.errors;
	world.status = { ...world.status, quest: { id: 1, title: "", text: "", step: 0, steps: 1, place: null, next: null, bosses: [{ kind: 77, behavior: "surrenders" }], waves: [], says: null, damaged: [] } };
	expect(await drawn()).toBe(before + 1);	// the glow needs a picture of its own
	const under = () => {
		mouse(renderer, "pointerdown", tileX(50, 50), tileY(50, 50));
		mouse(renderer, "pointerup", tileX(50, 50), tileY(50, 50));
		return calls.findLast(([name]) => name !== "hover")?.[1] as Pick | undefined;
	};
	expect(under()).toMatchObject({ x: 50, y: 50 });
	const clicks = () => calls.filter(([name]) => name !== "hover").length, clicked = clicks();
	world.scene = { x: 53, y: 50, thing: boss, says: "I will be back!\nYou will see", arrive: 1, delay: 0.5, fade: 1, leave: 3, end: 5 };
	send({ type: "scene" });
	await run(30);	// 1.45 s
	expect(await drawn()).toBeGreaterThan(before + 1);	// bubble and bars
	under();
	mouse(renderer, "wheel", tileX(50, 50), tileY(50, 50), { deltaY: 500 });
	expect(clicks()).toBe(clicked);
	await run(23);	// it is gone
	remove(boss);
	send({ type: "died", thing: boss });
	await run(1);
	expect(renderer.stats().things).toBeGreaterThan(0);
	await run(48);
	world.scene = null;
	send({ type: "scene" });
	expect(await drawn()).toBe(before - 1);
	expect(under()).toMatchObject({ x: 50, y: 50 });	// the camera is where it was
	renderer.destroy();
	expect(errors).toEqual([]);
});

test("PixiJS does not take our cursor away when the mouse moves", async () => {
	const { renderer, run } = await setup();
	await run(1);
	for (const type of ["pointermove", "mousemove"]) document.dispatchEvent(Object.assign(new Event(type), { pointerType: "mouse", clientX: 5, clientY: 5 }));
	expect(renderer.canvas.style.cursor ?? "").toBe("");
	renderer.destroy();
});
