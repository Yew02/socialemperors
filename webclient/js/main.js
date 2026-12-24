// Web client prototype: draws the village of the newest save. Nothing is sent back to the server.
import { Atlas } from "./atlas.js";
import { stats, uploadNext, useRenderer } from "./textures.js";

const MAP = 100;	// tiles per side
const TILE = 54;	// half the width of a tile, the same as in the Flash client
const WALK = 1;
const BIG = new Set(["2016_snake_dragon", "2094_heaven_colossus", "2370_darkHorrorAncientDragon", "856_green_phoenix"]);	// for the stress test

const $ = id => document.getElementById(id);
const tileToPixel = (x, y) => ({ x: TILE * (x - y), y: TILE / 2 * (x + y) });

class Thing {
	constructor(kind, atlas, x, y, orientation) {
		Object.assign(this, { kind, atlas, x, y, orientation });
		this.view = new PIXI.Container();
		this.body = new PIXI.Container();
		this.view.addChild(this.body);
		this.picture = atlas.createView(this.body);
		this.direction = kind.unit ? 3 : orientation;	// down right, like the game
		this.time = Math.random() * 10;
		this.frames = null;
		this.shown = null;
		this.target = null;
		this.place();
	}

	async play(animation) {
		this.wanted = animation;
		const frames = await this.atlas.animation(animation);
		if (this.wanted !== animation) return;	// changed again while loading
		this.animation = animation;
		this.frames = frames;
	}

	place() {
		const { x, y } = tileToPixel(this.x, this.y);
		this.view.position.set(x, y);
		// (x, y) is the front tile, sort by the middle of the footprint
		this.view.zIndex = this.x + this.y - (this.kind.width + this.kind.height) / 2;
	}

	walk(seconds) {
		if (!this.target) {
			const near = v => Math.min(MAP - 2, Math.max(1, v + Math.random() * 12 - 6));
			this.target = { x: near(this.x), y: near(this.y) };
		}
		const dx = this.target.x - this.x, dy = this.target.y - this.y, distance = Math.hypot(dx, dy);
		const step = seconds * this.kind.velocity * 0.35;
		if (distance <= step) { this.target = null; return; }
		this.x += dx / distance * step;
		this.y += dy / distance * step;
		// 0 = up, 2 = side, 4 = down; walking to the left is the mirrored picture
		const screenX = dx - dy, screenY = (dx + dy) / 2;
		this.direction = Math.round(Math.atan2(Math.abs(screenX), -screenY) / Math.PI * 4);
		this.view.scale.x = screenX < 0 ? -1 : 1;
		this.place();
	}

	update(seconds) {
		if (!this.frames) return;
		if (this.kind.unit && this.animation === WALK) this.walk(seconds);
		this.time += seconds;
		const state = this.frames[this.direction % this.frames.length];
		const frame = state[Math.floor(this.time * this.atlas.data.fps) % state.length];
		if (frame === this.shown) return;
		this.shown = frame;
		this.picture.show(frame);
		// units are drawn around the middle of their tile, buildings end at its front corner
		if (!this.kind.unit) {
			const { right, bottom } = this.size();
			this.body.position.set(-right / 2, TILE / 2 - bottom);
		}
	}

	/** Buildings are placed by the size of their picture, use one frame so that they do not shake. */
	size() {
		return this.fixed ??= this.frames[this.direction % this.frames.length].find(Boolean);
	}
}

function ground() {
	const g = new PIXI.Graphics();
	const corners = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].flatMap(([x, y]) => {
		const p = tileToPixel(x, y);
		return [p.x, p.y - TILE / 2];	// tile coordinates are the middle of a tile
	});
	g.poly(corners(0, 0, MAP, MAP)).fill(0x7fae45);
	for (let x = 0; x < MAP; x += 5) for (let y = 0; y < MAP; y += 5) {
		if ((x + y) % 10 === 0) g.poly(corners(x, y, x + 5, y + 5)).fill(0x86b54b);
	}
	return { g, corners };
}

async function start() {
	const app = new PIXI.Application();
	await app.init({ resizeTo: window, background: 0x2f5d73, antialias: false, autoDensity: true, resolution: window.devicePixelRatio, preference: "webgl", powerPreference: "high-performance" });
	document.body.prepend(app.canvas);
	useRenderer(app.renderer);
	const gl = app.renderer.gl, info = gl.getExtension("WEBGL_debug_renderer_info");
	const gpu = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "";
	$("gpu").textContent = "顯示卡：" + (gpu.match(/^ANGLE \([^,]+, (.+?)(?: \(0x\w+\))? Direct3D/)?.[1] ?? (gpu || "未知"));

	const response = await fetch("village.json");
	if (!response.ok) throw new Error("沒有找到存檔");
	const village = await response.json();

	const world = new PIXI.Container();
	const { g, corners } = ground();
	const footprints = new PIXI.Graphics();
	footprints.visible = false;
	const layer = new PIXI.Container();
	layer.sortableChildren = true;
	world.addChild(g, footprints, layer);
	app.stage.addChild(world);

	const things = [], missing = new Set();
	const add = async (id, x, y, orientation) => {
		const kind = village.kinds[id], atlas = await Atlas.get(kind.image);
		if (!atlas) { missing.add(kind.image); return; }
		const thing = new Thing(kind, atlas, x, y, orientation);
		things.push(thing);
		layer.addChild(thing.view);
		await thing.play(kind.unit ? Number($("animation").value) : 0);
	};

	// camera
	let zoom = 0.7;	// default of the game
	const look = (x, y) => {
		const p = tileToPixel(x, y);
		world.scale.set(zoom);
		world.position.set(app.screen.width / 2 - p.x * zoom, app.screen.height / 2 - p.y * zoom);
	};
	look(50, 50);
	let drag = null;
	app.canvas.addEventListener("pointerdown", e => { drag = { x: e.clientX - world.x, y: e.clientY - world.y }; app.canvas.setPointerCapture(e.pointerId); });
	app.canvas.addEventListener("pointermove", e => { if (drag) world.position.set(e.clientX - drag.x, e.clientY - drag.y); });
	for (const name of ["pointerup", "pointercancel"]) app.canvas.addEventListener(name, () => { drag = null; });
	app.canvas.addEventListener("wheel", e => {
		e.preventDefault();
		const next = Math.min(2, Math.max(0.15, zoom * Math.exp(-e.deltaY / 800)));
		world.position.set(e.clientX - (e.clientX - world.x) * next / zoom, e.clientY - (e.clientY - world.y) * next / zoom);
		world.scale.set(zoom = next);
	}, { passive: false });

	// only what is on the screen is drawn and animated
	const MARGIN = 700;
	let visible = 0;
	const cull = () => {
		const left = -world.x / zoom - MARGIN, top = -world.y / zoom - 100;
		const right = left + app.screen.width / zoom + MARGIN * 2, bottom = top + app.screen.height / zoom + MARGIN + 100;
		visible = 0;
		for (const { view } of things) {
			view.visible = view.x > left && view.x < right && view.y > top && view.y < bottom;
			if (view.visible) visible++;
		}
	};

	// panel
	$("animation").addEventListener("change", e => things.filter(t => t.kind.unit).forEach(t => t.play(Number(e.target.value))));
	$("footprints").addEventListener("change", e => { footprints.visible = e.target.checked; });
	const big = Object.keys(village.kinds).filter(id => village.kinds[id].unit && BIG.has(village.kinds[id].image));
	const stress = async count => {
		const ids = big.length ? big : Object.keys(village.kinds).filter(id => village.kinds[id].unit);
		await Promise.all(Array.from({ length: count }, (_, i) => add(ids[i % ids.length], 38 + Math.random() * 24, 38 + Math.random() * 24, 0)));
	};
	$("stress").addEventListener("click", () => stress(50));

	const times = [], cpu = [];
	app.ticker.stop();
	app.ticker.autoStart = false;
	let last = performance.now(), shown = last;
	const loop = now => {
		const elapsed = now - last;
		last = now;
		times.push(elapsed);
		const before = performance.now();
		uploadNext();
		cull();
		const seconds = Math.min(elapsed, 100) / 1000;
		for (const thing of things) if (thing.view.visible || thing.animation === WALK) thing.update(seconds);
		app.render();
		cpu.push(performance.now() - before);
		if (now - shown > 1000) {
			const average = list => list.reduce((a, b) => a + b, 0) / list.length;
			$("fps").textContent = (1000 / average(times)).toFixed(0);
			$("slow").textContent = times.sort((a, b) => a - b)[Math.floor(times.length * 0.95)].toFixed(1) + " ms";
			$("cpu").textContent = average(cpu).toFixed(1) + " ms";
			$("count").textContent = `${things.length}（${visible}）`;
			$("kinds").textContent = new Set(things.map(t => t.atlas)).size;
			$("memory").textContent = (stats.bytes / 1e6).toFixed(0) + " MB";
			times.length = cpu.length = 0;
			shown = now;
		}
		requestAnimationFrame(loop);
	};
	requestAnimationFrame(loop);

	const begun = performance.now();
	await Promise.all(village.items.map(item => add(...item)));
	for (const t of things) if (!t.kind.unit) {
		footprints.poly(corners(t.x - t.kind.width + 1, t.y - t.kind.height + 1, t.x + 1, t.y + 1)).stroke({ width: 2, color: 0xffffff });
	}
	$("message").textContent = `載入 ${((performance.now() - begun) / 1000).toFixed(1)} 秒` + (missing.size ? `，缺少素材：${[...missing].join(", ")}` : "");
	// the other animations, so that nothing has to wait for them later
	for (const atlas of new Set(things.filter(t => t.kind.unit).map(t => t.atlas))) {
		await atlas.animation(1);
		await atlas.animation(2);
	}
	window.prototype_ = { app, Atlas, things, look, stress, world };	// for tests
}

start().catch(error => {
	console.error(error);
	$("message").textContent = "無法載入：" + error.message;
});
