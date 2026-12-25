// Draws the World with PixiJS. Only reads it.
import { Application, Container, Graphics } from "pixi.js";
import { Camera, inside } from "./camera.ts";
import { FrameStats } from "./frameStats.ts";
import { cardName, defaultBudget } from "./graphicsCard.ts";
import { createGround, drawFootprints, drawForeignLand } from "./ground.ts";
import { Destination } from "./destination.ts";
import { Library } from "./library.ts";
import { tileAt } from "./map.ts";
import { lookOf } from "./looks.ts";
import { Marks } from "./marks.ts";
import { LARGE_ABOVE, Miniatures, SMALL_BELOW } from "./miniatures.ts";
import { pickFront } from "./picking.ts";
import { PixiGpu } from "./pixiGpu.ts";
import { LEFT_BEHIND, PlacementView } from "./placementView.ts";
import { connectPointer, PointerTracker } from "./pointer.ts";
import { Previews } from "./previews.ts";
import { progressOf, signOf, Signs } from "./signs.ts";
import { ThingView } from "./thingView.ts";
import type { WebGLRenderer } from "pixi.js";
import type { Thing } from "../game/types.ts";
import type { StillOrMoving } from "./thingView.ts";
import type { CreateRenderer, Modifiers, Pick, PointerHandler, RenderStats } from "./types.ts";

const START = 50;	// tile in the middle of the screen
const TOLERANCE = 8;	// px on the screen by which a unit can be missed
const UNIT_HEIGHT = 25;	// px above the ground where the middle of a unit is, for the selection box
const SMALL_BUDGET = 450e6;	// bytes for normal pictures while the small ones are used
const RELEASED = 20e6;	// bytes per frame at most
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
	const marks = new Marks(renderer), placement = new PlacementView(), signs = new Signs(), destination = new Destination();
	footprints.visible = false;
	layer.sortableChildren = true;
	root.addChild(createGround(world.size), foreign, footprints, placement.ground, marks.root, layer, placement.root, signs.root, destination.root);
	stage.addChild(root, boxGraphics);
	destination.load().catch((error: unknown) => console.warn("The arrow where units go can not be shown", error));
	signs.load().catch((error: unknown) => console.warn("The signs above buildings can not be shown", error));

	const views = new Map<number, ThingView>();
	const gpu = new PixiGpu(renderer);
	const library = new Library(assets, gpu, defaultBudget(card), animation => {
		for (const view of views.values()) for (let one: ThingView | null = view; one; one = one.previous) if (one.shown === animation) one.clear();
		if (placement.view?.shown === animation) placement.view.clear();
	});
	const forget = (gone: ReadonlySet<StillOrMoving>) => {
		for (const view of views.values()) for (let one: ThingView | null = view; one; one = one.previous) if (one.miniature && gone.has(one.miniature)) one.clearMiniature();
		if (placement.view?.miniature && gone.has(placement.view.miniature)) placement.view.clearMiniature();
	};
	const miniatures = new Miniatures(renderer, app.renderer.resolution, miniature => forget(new Set([miniature])));
	const previews = new Previews(assets, gpu, forget);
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
		boxing: () => world.tool === "box",
	});
	const stopControl = connectPointer(canvas, tracker);

	/** At most once per frame, and only if the mouse is over something else than before. */
	let hoveredThing: number | null = null;
	const hovered = { x: NaN, y: NaN, cameraX: NaN, cameraY: NaN, zoom: NaN };
	const hover = () => {
		const at = tracker.hover;
		if (!at || !handler || tracker.box) return;
		const { x: cameraX, y: cameraY, zoom } = camera;
		if (hovered.x === at.x && hovered.y === at.y && hovered.cameraX === cameraX && hovered.cameraY === cameraY && hovered.zoom === zoom) return;
		Object.assign(hovered, { x: at.x, y: at.y, cameraX, cameraY, zoom });
		const under = pick(at.x, at.y);
		hoveredThing = under.thing;
		handler.hover(under);
	};
	/** A wild animal under the mouse that the selected units can catch. */
	const wildAnimal = (): number | null => {
		const at = tracker.hover, view = at && hoveredThing !== null ? views.get(hoveredThing) : undefined;
		if (!at || !view?.thing.kind.animal || view.thing.own) return null;
		if (!view.hit(camera.worldX(at.x), camera.worldY(at.y))) hovered.x = NaN;	// it walks away: look again what is there
		for (const id of world.selection) {
			const thing = world.things.get(id);
			if (thing?.own && thing.kind.unit) return view.thing.id;
		}
		return null;
	};
	let shownBox = tracker.box;
	const drawBox = () => {
		const { box } = tracker;
		if (box === shownBox) return;
		shownBox = box;
		boxGraphics.clear();
		if (box) boxGraphics.rect(box.left, box.top, box.right - box.left, box.bottom - box.top).fill({ color: 0x4fa37c, alpha: 0.35 }).stroke({ width: 2, color: 0xffffff });
	};

	let budget: number | null = null, small = false;
	const budgetNow = () => Math.min(budget ?? defaultBudget(card), small ? SMALL_BUDGET : Infinity);
	/** Every frame, because releasing a gigabyte at once blocks the graphics card for a quarter of a second. */
	const applyBudget = () => { library.budget.limit = Math.max(budgetNow(), library.budget.used - RELEASED); };
	let land: typeof world.land | null = null, offer: typeof world.status.landOffer = null, drawnLand = "";
	const drawLand = () => {
		const { landOffer } = world.status;
		if (land === world.land && offer === landOffer) return;
		land = world.land;
		offer = landOffer;
		const pieces = offer?.pieces ?? [], key = JSON.stringify([land, pieces]);
		if (key === drawnLand) return;	// every answer of the server has new objects
		drawnLand = key;
		drawForeignLand(foreign, world.size, land, pieces);
	};

	const removed = new Map<string, ThingView>();	// buildings, since the last frame
	let footprintsChanged = true, destroyed = false, atlases = 0;
	const add = (thing: Thing) => {
		const view = new ThingView(thing, library.atlas(thing.kind.image, thing.kind.unit));
		if (view.atlas.users++ === 0) atlases++;
		views.set(thing.id, view);
		if (!thing.kind.unit) {
			const place = `${thing.x} ${thing.y}`;
			view.previous = removed.get(place) ?? null;	// an upgrade
			removed.delete(place);
		}
		layer.addChild(view.root);
		if (!thing.kind.unit) footprintsChanged = true;
	};
	const remove = (thing: Thing) => {
		const view = views.get(thing.id);
		if (!view) return;
		if (--view.atlas.users === 0) atlases--;
		views.delete(thing.id);
		signs.remove(thing.id);
		if (thing.kind.unit) view.destroy();
		else {
			removed.get(`${thing.x} ${thing.y}`)?.destroy();
			removed.set(`${thing.x} ${thing.y}`, view);
		}
		if (!thing.kind.unit) footprintsChanged = true;
	};
	for (const thing of world.things.values()) add(thing);
	const stopListening = world.listen(event => {
		if (event.type === "added") add(event.thing);
		else if (event.type === "removed") remove(event.thing);
		else if (event.type === "sent") destination.show(event.x, event.y);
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
		miniatures.clear();
		previews.clear();
		gpu.renew();
		gpu.lost = false;
	};
	canvas.addEventListener("webglcontextrestored", restored);

	const frames = new FrameStats();
	let last: number | null = null, second = 0, seconds = 0, visible = 0;
	const measure = (): RenderStats => ({
		fps: frames.fps, slowest: frames.slowest, cpu: frames.cpu, things: views.size, visible, atlases,
		textureBytes: library.uploaded + miniatures.bytes + previews.bytes, budgetBytes: budgetNow(), gpu: gpuName,
	});
	let stats = measure();

	/** Shows the animation, or something close to it while that is loading. */
	const show = (view: ThingView, number: number, distance: number) => {
		const { atlas, thing } = view, wanted = atlas.find(number), state = wanted ? view.stateOf(wanted.layout.states.length) : 0;
		if (small && wanted) {
			const miniature = miniatures.get(wanted, state);
			if (miniature) return view.showMiniature(miniature, seconds);
		}
		// nothing of it is loaded yet: a small picture that comes much sooner
		const waits = !wanted ? atlas.state !== "failed" : !wanted.clip && !view.shown;
		const stills = waits && !atlas.animations.some(animation => animation.clip) ? previews.get(atlas.name, distance) : null;
		const animation = library.choose(atlas, number, view.shown, distance, !!stills);
		if (!animation || animation !== wanted) {
			const miniature = wanted && miniatures.get(wanted, state) || !animation && miniatures.other(atlas.name, state);
			if (miniature) return view.showMiniature(miniature, seconds);
			if (!animation && stills?.length) return view.showMiniature(stills[view.stateOf(stills.length)]!, seconds);
		} else if (small) miniatures.want(animation, state);
		view.show(animation, seconds);
		if (thing.kind.unit && !small) library.prepare(atlas, distance);
	};

	const drawThings = () => {
		camera.updateAreas(app.screen.width, app.screen.height);
		root.position.set(camera.x, camera.y);
		root.scale.set(camera.zoom);
		if (small ? camera.zoom > LARGE_ABOVE : camera.zoom < SMALL_BELOW) small = !small;
		applyBudget();
		for (const view of removed.values()) view.destroy();
		removed.clear();
		visible = 0;
		const time = world.time(), moved = world.placement?.thing?.id;
		library.begin();
		for (const view of views.values()) {
			const { thing, atlas } = view, { data } = atlas, distance = camera.distance(view.x, view.y);
			if (view.move() && !thing.kind.unit) footprintsChanged = true;
			const number = thing.kind.unit ? thing.animation : lookOf(thing, data?.kind === "frames" ? data.variants?.length ?? 0 : 0, time);
			if (inside(camera.visible, view.x, view.y)) {
				visible++;
				show(view, number, distance);
				const { previous } = view;
				if (previous) {
					if (view.root.visible || atlas.state === "failed") {
						view.previous = null;
						previous.destroy();
					} else if (previous.shown) library.choose(previous.atlas, previous.shown.layout.number, previous.shown, distance);
				}
				if (thing.kind.unit) continue;
				view.root.alpha = thing.id === moved ? LEFT_BEHIND : 1;
				if (thing.id === moved) signs.hide(thing.id);
				else signs.show(thing.id, view, signOf(thing, time), progressOf(thing, time), seconds, camera.zoom);
				continue;
			}
			view.hide();
			view.previous?.destroy();
			view.previous = null;
			if (!thing.kind.unit) signs.hide(thing.id);
			const next = small ? atlas.find(number) : null;
			if (next && miniatures.has(next, view.stateOf(next.layout.states.length))) continue;
			if (inside(camera.near, view.x, view.y)) {
				library.near(atlas, number, distance);
				if (!atlas.data) previews.prepare(atlas.name, distance);
			} else library.far(atlas, number);
		}
		placement.update(world.placement, library, previews, seconds);
		library.paused = previews.pending();
		library.end();
		marks.update(world.selection, views, wildAnimal());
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
			previews.update();
			miniatures.draw();
			drawThings();
			signs.update(Math.min(Math.max(elapsed, 0), LONGEST_FRAME) / 1000);
			destination.update(Math.min(Math.max(elapsed, 0), LONGEST_FRAME) / 1000, camera.zoom);
			drawBox();
			drawLand();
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
		setBudget(bytes) { budget = bytes; },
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
			destination.destroy();
			miniatures.destroy();
			previews.destroy();
			library.destroy();
			gpu.destroy();
			app.destroy({ removeView: true }, { children: true });
		},
	};
};

const modifiersOf = ({ shift, ctrl }: Modifiers): Modifiers => ({ shift, ctrl });
