import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Library } from "../../src/render/library.ts";
import { frames, PAGE_BYTES, rig } from "./fixtures.ts";
import type { Animation, Gpu, Resource } from "../../src/render/library.ts";
import type { AssetSource, AtlasData } from "../../src/render/types.ts";

type Shown = Animation<Resource, Resource, Resource> | null;
interface Unit { image: string; animation: number; place: "screen" | "near" | "far"; shown: Shown }

/** Everything that exists on the fake graphics card. */
class FakeGpu implements Gpu<Resource, Resource, Resource> {
	readonly alive = new Set<string>();
	pagesPerUpload = 0;
	#number = 0;

	#make(name: string): Resource {
		const key = `${name}#${this.#number++}`;
		this.alive.add(key);
		return { destroy: () => { if (!this.alive.delete(key)) throw new Error(`${key} was destroyed twice`); } };
	}
	page(bitmap: ImageBitmap) {
		this.pagesPerUpload++;
		bitmap.close();
		return this.#make("page");
	}
	vertices() { return this.#make("vertices"); }
	clip(_: AtlasData, layout: { number: number }) { return this.#make(`clip${layout.number}`); }
	count(name: string) { return [...this.alive].filter(key => key.startsWith(name)).length; }
}

function setup(atlases: Record<string, AtlasData>, limit = 1e9) {
	const requests: string[] = [], held: (() => void)[] = [], broken = new Set<string>();
	const state = { hold: false, open: 0 };	// open: pictures in memory that are not closed
	const answer = async <T>(name: string, value: () => T): Promise<T> => {
		requests.push(name);
		if (state.hold) await new Promise<void>(done => held.push(done));
		if (broken.has(name)) throw new Error("broken");
		return value();
	};
	const assets: AssetSource = {
		atlas: name => answer(name, () => atlases[name] ?? null),
		page: file => answer(file, () => {
			state.open++;
			return { width: 100, height: 100, close: () => { state.open--; } } as ImageBitmap;
		}),
		vertices: name => answer(name + ".bin", () => new ArrayBuffer(1e6)),
	};
	const gpu = new FakeGpu(), units: Unit[] = [];
	const library = new Library(assets, gpu, limit, animation => {
		for (const unit of units) if (unit.shown === animation) unit.shown = null;
	});
	const draw = () => {
		gpu.pagesPerUpload = 0;
		library.upload();
		expect(gpu.pagesPerUpload).toBeLessThanOrEqual(1);
		library.begin();
		for (const unit of units) {
			const atlas = library.atlas(unit.image);
			if (unit.place === "screen") {
				const before = unit.shown;
				unit.shown = library.choose(atlas, unit.animation, unit.shown);
				if (before) expect(unit.shown, "a visible picture disappeared").not.toBeNull();
				library.prepare(atlas);
			} else if (unit.place === "near") library.near(atlas, unit.animation);
			else library.far(atlas, unit.animation);
		}
		library.end();
		for (const unit of units) if (unit.shown) expect(unit.shown.clip).not.toBeNull();
	};
	const run = async (count = 60) => {
		for (let i = 0; i < count; i++) {
			draw();
			await new Promise(done => setImmediate(done));
		}
	};
	const add = (image: string, place: Unit["place"] = "screen", animation = 0) => {
		const unit: Unit = { image, place, animation, shown: null };
		units.push(unit);
		return unit;
	};
	const release = () => { state.hold = false; for (const done of held.splice(0)) done(); };
	return { library, gpu, requests, broken, state, units, draw, run, add, release };
}

const files = (requests: string[]) => requests.filter(name => name.endsWith(".webp"));
const three = (name: string) => frames(name, [[0], [1], [2], [3]]);

beforeEach(() => { vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe("loading", () => {
	test("idle first, then walk and attack, but no special animations", async () => {
		const { add, run, requests, library } = setup({ a: three("a") });
		const unit = add("a");
		await run();
		expect(files(requests)).toEqual(["a_0.webp", "a_1.webp", "a_2.webp"]);
		expect(unit.shown!.layout.number).toBe(0);
		expect(library.uploaded).toBe(3 * PAGE_BYTES);
	});

	test("the screen first, then near, nothing for what is far away", async () => {
		const { add, run, requests } = setup({ far: three("far"), near: three("near"), a: three("a") });
		add("far", "far");
		add("near", "near");
		add("a");
		await run();
		expect(requests.slice(0, 2)).toEqual(["a", "near"]);
		expect(files(requests)).toEqual(["a_0.webp", "near_0.webp", "a_1.webp", "a_2.webp"]);
	});

	test("the previous animation keeps playing until the next is loaded", async () => {
		const { add, run, state, release } = setup({ a: three("a") });
		const unit = add("a");
		await run();
		state.hold = true;
		unit.animation = 3;
		await run(5);
		expect(unit.shown!.layout.number).toBe(0);
		release();
		await run(5);
		expect(unit.shown!.layout.number).toBe(3);
	});

	test("an animation that does not exist is the first one", async () => {
		const { add, run } = setup({ a: three("a") });
		const unit = add("a", "screen", 9);
		await run();
		expect(unit.shown!.layout.number).toBe(0);
	});

	test("a rig loads its vertices, and special animations need two groups", async () => {
		const { add, run, requests, gpu } = setup({ r: rig("r", [[0, 2], [2, 3]], 4) });
		const unit = add("r");
		await run();
		expect(requests).toEqual(["r", "r_0.webp", "r_1.webp", "r.bin"]);
		unit.animation = 3;
		await run();
		expect(requests.slice(4)).toEqual(["r_2.webp"]);
		expect(unit.shown!.layout.number).toBe(3);
		expect([gpu.count("page"), gpu.count("vertices")]).toEqual([3, 1]);
	});

	test("many things of the same kind load it once", async () => {
		const { add, run, requests } = setup({ a: three("a") });
		for (let i = 0; i < 50; i++) add("a");
		await run();
		expect(requests).toHaveLength(4);
	});
});

describe("ready", () => {
	test("waits for what is on the screen", async () => {
		const { add, run, library, state, release } = setup({ a: three("a"), far: three("far") });
		add("a");
		add("far", "far");
		let ready = false;
		void library.ready().then(() => { ready = true; });
		state.hold = true;
		await run(5);
		expect(ready).toBe(false);
		release();
		await run(10);
		expect(ready).toBe(true);
	});

	test("resolves for an empty map, and when destroyed", async () => {
		const empty = setup({});
		const first = empty.library.ready();
		empty.draw();
		await first;
		const { add, draw, library, state } = setup({ a: three("a") });
		add("a");
		state.hold = true;
		const second = library.ready();
		draw();
		library.destroy();
		await second;
		await library.ready();
	});
});

describe("errors", () => {
	test("a missing or broken atlas does not stop others and is not tried again", async () => {
		const { add, run, library, broken, requests } = setup({ a: three("a"), b: three("b"), odd: {} as AtlasData });
		broken.add("b");
		for (const name of ["none", "b", "odd", "a"]) add(name);
		const ready = library.ready();
		await run();
		await ready;
		expect([...library.missing].sort()).toEqual(["b", "none", "odd"]);
		expect(requests.filter(name => name === "b" || name === "none")).toHaveLength(2);
	});

	test("a broken page: its animation is replaced, the rest is released", async () => {
		const { add, run, library, broken, requests, state, gpu } = setup({ a: frames("a", [[0], [1, 2]]) });
		broken.add("a_2.webp");
		const unit = add("a", "screen", 1);
		await run();
		expect(unit.shown!.layout.number).toBe(0);
		expect([...library.missing]).toEqual(["a"]);
		expect(files(requests).filter(name => name === "a_2.webp")).toHaveLength(1);
		expect([state.open, gpu.count("page"), library.uploaded]).toEqual([0, 1, PAGE_BYTES]);
	});

	test("ready resolves if idle is broken", async () => {
		const { add, run, library, broken } = setup({ r: rig("r", [[0, 1]], 3), a: three("a") });
		broken.add("r.bin");
		add("r");
		const other = add("a");
		const ready = library.ready();
		await run();
		await ready;
		expect([...library.missing]).toEqual(["r"]);
		expect(other.shown).not.toBeNull();
	});
});

describe("releasing", () => {
	test("order: special, then walk and attack, then idle of what left the screen", async () => {
		const { add, run, library } = setup({ a: three("a") });
		const unit = add("a", "screen", 3);
		await run();
		expect(library.uploaded).toBe(4 * PAGE_BYTES);
		unit.animation = 0;
		unit.place = "far";
		const atlas = library.atlas("a"), left = () => atlas.groups.map(group => group.state === "loaded");
		await run(3);
		expect(left()).toEqual([true, true, true, true]);	// below the limit everything stays
		library.budget.limit = 3 * PAGE_BYTES;
		await run(3);
		expect(left()).toEqual([true, true, true, false]);
		library.budget.limit = PAGE_BYTES;
		await run(3);
		expect(left()).toEqual([true, false, false, false]);
		library.budget.limit = 0;
		await run(3);
		expect(left()).toEqual([false, false, false, false]);
		expect(library.uploaded).toBe(0);
		expect(unit.shown).toBeNull();
	});

	test("what is on the screen stays, whatever the limit is", async () => {
		const { add, run, library, requests, units } = setup({ a: three("a"), b: three("b"), r: rig("r", [[0, 1], [1, 2]], 4) }, 1);
		add("a");
		add("b", "screen", 1);
		add("r", "screen", 3);
		await run();
		const before = requests.length;
		await run();
		expect(units.map(unit => unit.shown!.layout.number)).toEqual([0, 1, 3]);
		expect(requests).toHaveLength(before);
		expect(library.uploaded).toBeGreaterThan(library.budget.limit);
		expect(files(requests).sort()).toEqual(["a_0.webp", "b_1.webp", "r_0.webp", "r_1.webp"]);	// no preloads
	});

	test("the previous animation stays while the next one is loading", async () => {
		const { add, run, state, release, library } = setup({ a: three("a") }, 0);
		const unit = add("a");
		await run();
		state.hold = true;
		unit.animation = 1;
		await run(5);
		expect(unit.shown!.layout.number).toBe(0);
		release();
		await run(5);
		expect(unit.shown!.layout.number).toBe(1);
		expect(library.uploaded).toBe(PAGE_BYTES);
	});

	test("the shared pages of a rig stay while one unit uses them", async () => {
		const { add, run, library } = setup({ r: rig("r", [[0, 1], [1, 2]], 4) });
		const first = add("r", "screen", 3), second = add("r", "screen", 1);
		await run();
		first.place = "far";
		first.animation = 0;
		library.budget.limit = 0;
		await run();
		expect(library.atlas("r").groups.map(group => group.state)).toEqual(["loaded", "empty"]);
		expect(second.shown!.clip).not.toBeNull();
	});

	test("loads again when it comes back", async () => {
		const { add, run, library, requests } = setup({ a: three("a") }, 0);
		const unit = add("a");
		await run();
		unit.place = "far";
		await run(3);
		expect(library.uploaded).toBe(0);
		unit.place = "screen";
		await run();
		expect(unit.shown!.clip).not.toBeNull();
		expect(files(requests)).toEqual(["a_0.webp", "a_0.webp"]);
	});

	test("nothing is loaded and released in turns when the budget is too small", async () => {
		const names = Array.from({ length: 30 }, (_, i) => `u${i}`);
		const { add, run, library, requests } = setup(Object.fromEntries(names.map(name => [name, three(name)])), 25 * PAGE_BYTES);
		names.forEach((name, i) => add(name, i < 10 ? "screen" : i < 20 ? "near" : "far"));
		await run(200);
		const before = requests.length;
		await run(200);
		expect(requests).toHaveLength(before);
		expect(new Set(requests).size).toBe(before);	// nothing twice
		expect(library.uploaded).toBe(25 * PAGE_BYTES);
	});

	test("scrolling over 200 kinds stays near the budget and shows everything", async () => {
		const names = Array.from({ length: 200 }, (_, i) => `u${i}`), limit = 60 * PAGE_BYTES;
		const { add, run, library, units, state, gpu } = setup(Object.fromEntries(names.map(name => [name, three(name)])), limit);
		for (const name of names) add(name, "far");
		for (let left = 0; left <= 180; left += 10) {
			units.forEach((unit, i) => { unit.place = i >= left && i < left + 20 ? "screen" : i >= left - 10 && i < left + 30 ? "near" : "far"; });
			await run(80);
			for (const unit of units) if (unit.place === "screen") expect(unit.shown).not.toBeNull();
			expect(library.uploaded).toBeLessThanOrEqual(limit);
			expect(library.uploaded).toBe(gpu.count("page") * PAGE_BYTES);
		}
		expect(state.open).toBe(0);
	});
});

describe("while loading", () => {
	test("destroy closes everything that arrives later", async () => {
		const { add, run, library, state, release, gpu } = setup({ a: three("a"), b: three("b"), r: rig("r", [[0, 3]], 3) });
		add("a");
		add("r");
		await run(2);	// some pages have arrived, some are requested
		state.hold = true;
		add("b");
		await run(3);
		library.destroy();
		release();
		await new Promise(done => setTimeout(done, 5));
		expect(state.open).toBe(0);
		expect(gpu.alive.size).toBe(0);
		expect(library.uploaded).toBe(0);
	});

	test("a release makes older answers invalid", async () => {
		const { add, run, library, state, release, gpu, requests } = setup({ a: frames("a", [[0, 1]]) });
		const unit = add("a");
		await run(1);
		state.hold = true;
		await run(2);
		library.releaseAll();
		state.hold = false;
		await run(1);	// asks again while the first answers are missing
		release();
		await run();
		expect(files(requests)).toHaveLength(4);
		expect(unit.shown!.clip).not.toBeNull();
		expect([state.open, gpu.count("page"), library.uploaded]).toEqual([0, 2, 2 * PAGE_BYTES]);
	});

	test("what is no longer wanted gives way before it has arrived", async () => {
		const { add, run, state, library, release } = setup({ a: three("a"), b: three("b") }, PAGE_BYTES);
		const a = add("a");
		await run(1);
		state.hold = true;
		await run(2);
		a.place = "far";
		state.hold = false;
		const b = add("b");
		await run(10);
		release();
		await run(10);
		expect(b.shown).not.toBeNull();
		expect(library.uploaded).toBe(PAGE_BYTES);
		expect(state.open).toBe(0);
	});
});
