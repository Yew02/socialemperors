// Draws the World with PixiJS. Only reads it.
import { Application, Container, Graphics } from "pixi.js";
import { Camera, inside } from "./camera.ts";
import { FrameStats } from "./frameStats.ts";
import { cardName, defaultBudget } from "./graphicsCard.ts";
import { createGround, drawFootprints, drawForeignLand } from "./ground.ts";
import { Library } from "./library.ts";
import { tileAt } from "./map.ts";
import { Marks } from "./marks.ts";
import { pickFront } from "./picking.ts";
import { PixiGpu } from "./pixiGpu.ts";
import { LEFT_BEHIND, PlacementView } from "./placementView.ts";
import { connectPointer, PointerTracker } from "./pointer.ts";
import { Signs } from "./signs.ts";
import { ThingView } from "./thingView.ts";
import type { WebGLRenderer } from "pixi.js";
import type { Thing } from "../game/types.ts";
import type { CreateRenderer, Modifiers, Pick, PointerHandler, RenderStats } from "./types.ts";

const START = 50;	// tile in the middle of the screen
const TOLERANCE = 8;	// px on the screen by which a unit can be missed
const UNIT_HEIGHT = 25;	// px above the ground where the middle of a unit is, for the selection box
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

	const root = new Container(), foreign = new Graphics(), footprints = new Graphics(), layer = new Container(), boxGraphics = new Graphics();
	const marks = new Marks(renderer), placement = new PlacementView(), signs = new Signs();
	footprints.visible = false;
	layer.sortableChildren = true;
	root.addChild(createGround(world.size), foreign, footprints, placement.ground, marks.root, layer, placement.root, signs.root);
	stage.addChild(root, boxGraphics);
	signs.load().catch((error: unknown) => console.warn("The signs above buildings can not be shown", error));

	const views = new Map<number, ThingView>();
	const gpu = new PixiGpu(renderer);
	const library = new Library(assets, gpu, defaultBudget(card), animation => {
		for (const view of views.values()) if (view.shown === animation) view.clear();
		if (placement.view?.shown === animation) placement.view.clear();
	});
	const camera = new Camera();
	camera.look(START, START, app.screen.width, app.screen.height);

	let handler: PointerHandler | null = null;
	/** (x, y) on the screen. */
	const pick = (x: number, y: number): Pick => {
		const worldX = camera.worldX(x), worldY = camera.worldY(y);
		const thing = signs.at(worldX, worldY) ?? pickFront(views.values(), worldX, worldY, TOLERANCE / camera.zoom)?.thing.id ?? null;
		return { ...tileAt(worldX, worldY), thing };
	};
	const tracker = new PointerTracker(camera, {
		click(x, y, modifiers) { handler?.click(pick(x, y), modifiersOf(modifiers)); },
		alternate(x, y, modifiers) { handler?.alternate(pick(x, y), modifiersOf(modifiers)); },
		box(left, top, right, bottom, modifiers) {
			const area = { left: camera.worldX(left), top: camera.worldY(top), right: camera.worldX(right), bottom: camera.worldY(bottom) };
			const units = [...views.values()].filter(view => view.unit && inside(area, view.x, view.y - UNIT_HEIGHT));
			handler?.box(units.map(view => view.thing.id), modifiersOf(modifiers));
		},
	});
	const stopControl = connectPointer(canvas, tracker);

	/** At most once per frame, and only if the mouse is over something else than before. */
	const hovered = { x: NaN, y: NaN, cameraX: NaN, cameraY: NaN, zoom: NaN };
	const hover = () => {
		const at = tracker.hover;
		if (!at || !handler || tracker.box) return;
		const { x: cameraX, y: cameraY, zoom } = camera;
		if (hovered.x === at.x && hovered.y === at.y && hovered.cameraX === cameraX && hovered.cameraY === cameraY && hovered.zoom === zoom) return;
		Object.assign(hovered, { x: at.x, y: at.y, cameraX, cameraY, zoom });
		handler.hover(pick(at.x, at.y));
	};
	let shownBox = tracker.box;
	const drawBox = () => {
		const { box } = tracker;
		if (box === shownBox) return;
		shownBox = box;
		boxGraphics.clear();
		if (box) boxGraphics.rect(box.left, box.top, box.right - box.left, box.bottom - box.top).fill({ color: 0x4fa37c, alpha: 0.35 }).stroke({ width: 2, color: 0xffffff });
	};

	let footprintsChanged = true, land: typeof world.land | null = null, destroyed = false, atlases = 0;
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
		signs.remove(thing.id);
		view.destroy();
		if (!thing.kind.unit) footprintsChanged = true;
	};
	for (const thing of world.things.values()) add(thing);
	const stopListening = world.listen(event => {
		if (event.type === "added") add(event.thing);
		else if (event.type === "removed") remove(event.thing);
		else if (event.type === "collected") {
			const view = views.get(event.thing.id);
			if (view) signs.collected(view, event.gained, camera.zoom);
		}
	});

	// PixiJS listens too, and first. It does not know that the pictures are closed, so everything is loaded again.
	const restored = () => {
		gpu.lost = true;
		library.releaseAll();
		marks.clear();
		gpu.renew();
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
		const time = world.time(), moved = world.placement?.thing?.id;
		library.begin();
		for (const view of views.values()) {
			const { thing, atlas } = view, distance = camera.distance(view.x, view.y);
			if (view.move() && !thing.kind.unit) footprintsChanged = true;
			if (inside(camera.visible, view.x, view.y)) {
				visible++;
				view.show(library.choose(atlas, thing.animation, view.shown, distance), seconds);
				library.prepare(atlas, distance);
				if (thing.kind.unit) continue;
				view.root.alpha = thing.id === moved ? LEFT_BEHIND : 1;
				signs.show(thing.id, view, thing.ready !== null && thing.ready <= time && thing.id !== moved, seconds, camera.zoom);
				continue;
			}
			view.hide();
			if (!thing.kind.unit) signs.hide(thing.id);
			if (inside(camera.near, view.x, view.y)) library.near(atlas, thing.animation, distance);
			else library.far(atlas, thing.animation);
		}
		placement.update(world.placement, library, seconds);
		library.end();
		marks.update(world.selection, views);
	};

	return {
		canvas,
		missing: library.missing,

		draw(now) {
			if (destroyed || gl.isContextLost()) return;
			const begun = performance.now(), elapsed = last === null ? 0 : now - last;
			seconds += Math.min(Math.max(elapsed, 0), LONGEST_FRAME) / 1000;
			hover();
			gpu.update();
			library.upload();
			drawThings();
			signs.update(Math.min(Math.max(elapsed, 0), LONGEST_FRAME) / 1000);
			drawBox();
			if (land !== world.land) drawForeignLand(foreign, world.size, land = world.land);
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
		setPointerHandler(value) {
			handler = value;
			hovered.x = NaN;	// tell the new one where the mouse is
		},
		look(x, y, zoom) { camera.look(x, y, app.screen.width, app.screen.height, zoom); },

		destroy() {
			if (destroyed) return;
			destroyed = true;
			stopListening();
			stopControl();
			canvas.removeEventListener("webglcontextrestored", restored);
			placement.clear();
			marks.clear();
			signs.destroy();
			library.destroy();
			gpu.destroy();
			app.destroy({ removeView: true }, { children: true });
		},
	};
};

const modifiersOf = ({ shift, ctrl }: Modifiers): Modifiers => ({ shift, ctrl });
