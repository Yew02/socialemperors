// Draws the World with PixiJS. Only reads it.
import { Application, Container, Graphics } from "pixi.js";
import { Camera, controlCamera, inside } from "./camera.ts";
import { FrameStats } from "./frameStats.ts";
import { cardName, defaultBudget } from "./graphicsCard.ts";
import { createGround, drawFootprints } from "./ground.ts";
import { Library } from "./library.ts";
import { PixiGpu } from "./pixiGpu.ts";
import { ThingView } from "./thingView.ts";
import type { WebGLRenderer } from "pixi.js";
import type { Thing } from "../game/types.ts";
import type { CreateRenderer, RenderStats } from "./types.ts";

const START = 50;	// tile in the middle of the screen
const SECOND = 1000;
const LONGEST_FRAME = 100;	// ms, animations do not jump after the tab was in the background

export const createRenderer: CreateRenderer = async (world, assets, parent) => {
	const app = new Application<WebGLRenderer>();
	await app.init({
		resizeTo: window, background: 0x2f5d73, antialias: false, autoDensity: true, resolution: window.devicePixelRatio,
		preference: "webgl", powerPreference: "high-performance", autoStart: false,
	});
	app.ticker.stop();
	const { canvas, renderer, stage } = app, { gl } = renderer;
	if (!(gl instanceof WebGL2RenderingContext)) {
		app.destroy({ removeView: true });
		throw new Error("WebGL 2 is not available");
	}
	stage.eventMode = "none";	// PixiJS does not have to search for what is under the mouse
	parent.prepend(canvas);

	const info = gl.getExtension("WEBGL_debug_renderer_info");
	const card = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? "") : "";
	const gpuName = cardName(card);

	const root = new Container(), footprints = new Graphics(), layer = new Container();
	footprints.visible = false;
	layer.sortableChildren = true;
	root.addChild(createGround(world.size), footprints, layer);
	stage.addChild(root);

	const views = new Map<number, ThingView>();
	const gpu = new PixiGpu(renderer);
	const library = new Library(assets, gpu, defaultBudget(card), animation => {
		for (const view of views.values()) if (view.shown === animation) view.clear();
	});
	const camera = new Camera();
	camera.look(START, START, app.screen.width, app.screen.height);
	const stopControl = controlCamera(canvas, camera);

	let footprintsChanged = true, destroyed = false, atlases = 0;
	const add = (thing: Thing) => {
		const view = new ThingView(thing, library.atlas(thing.kind.image));
		if (view.atlas.users++ === 0) atlases++;
		views.set(thing.id, view);
		layer.addChild(view.root);
		if (!thing.kind.unit) footprintsChanged = true;
	};
	const remove = (thing: Thing) => {
		const view = views.get(thing.id);
		if (!view) return;
		if (--view.atlas.users === 0) atlases--;
		views.delete(thing.id);
		view.destroy();
		if (!thing.kind.unit) footprintsChanged = true;
	};
	for (const thing of world.things.values()) add(thing);
	const stopListening = world.listen(event => event.type === "added" ? add(event.thing) : remove(event.thing));

	// PixiJS listens too, and first. It does not know that the pictures are closed, so everything is loaded again.
	const restored = () => {
		gpu.lost = true;
		library.releaseAll();
		gpu.destroy();
		gpu.lost = false;
	};
	canvas.addEventListener("webglcontextrestored", restored);

	const frames = new FrameStats();
	let last: number | null = null, second = 0, seconds = 0, visible = 0;
	const measure = (): RenderStats => ({
		fps: frames.fps, slowest: frames.slowest, cpu: frames.cpu, things: views.size, visible, atlases,
		textureBytes: library.uploaded, budgetBytes: library.budget.limit, gpu: gpuName,
	});
	let stats = measure();

	const drawThings = () => {
		camera.updateAreas(app.screen.width, app.screen.height);
		root.position.set(camera.x, camera.y);
		root.scale.set(camera.zoom);
		visible = 0;
		library.begin();
		for (const view of views.values()) {
			const { thing, atlas } = view;
			if (view.move() && !thing.kind.unit) footprintsChanged = true;
			if (inside(camera.visible, view.x, view.y)) {
				visible++;
				view.show(library.choose(atlas, thing.animation, view.shown), seconds);
				library.prepare(atlas);
				continue;
			}
			view.hide();
			if (inside(camera.near, view.x, view.y)) library.near(atlas, thing.animation);
			else library.far(atlas, thing.animation);
		}
		library.end();
	};

	return {
		canvas,
		missing: library.missing,

		draw(now) {
			if (destroyed || gl.isContextLost()) return;
			const begun = performance.now(), elapsed = last === null ? 0 : now - last;
			seconds += Math.min(Math.max(elapsed, 0), LONGEST_FRAME) / 1000;
			library.upload();
			drawThings();
			if (footprintsChanged && footprints.visible) {
				drawFootprints(footprints, world.things.values());
				footprintsChanged = false;
			}
			app.render();

			if (last === null) second = now;
			else frames.add(elapsed, performance.now() - begun);
			last = now;
			if (now - second < SECOND) return;
			second = now;
			frames.finish();
			stats = measure();
		},

		stats: () => stats,
		ready: () => library.ready(),
		showFootprints(value) { footprints.visible = value; },
		setBudget(bytes) { library.budget.limit = bytes ?? defaultBudget(card); },
		look(x, y, zoom) { camera.look(x, y, app.screen.width, app.screen.height, zoom); },

		destroy() {
			if (destroyed) return;
			destroyed = true;
			stopListening();
			stopControl();
			canvas.removeEventListener("webglcontextrestored", restored);
			library.destroy();
			gpu.destroy();
			app.destroy({ removeView: true }, { children: true });
		},
	};
};
