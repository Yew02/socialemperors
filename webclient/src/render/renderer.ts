// Draws the World with PixiJS. Only reads it.
import { Application, Container, Graphics } from "pixi.js";
import { Camera, inside } from "./camera.ts";
import { FrameStats } from "./frameStats.ts";
import { LifeBars, Numbers, showAilments, showFire } from "./damage.ts";
import { Effects } from "./effects.ts";
import { Guards, isFortress } from "./guards.ts";
import { Fallen } from "./fallen.ts";
import { cardName, defaultBudget } from "./graphicsCard.ts";
import { AROUND, createIslandGround, SEA, villageGround } from "./island.ts";
import { drawFootprints, drawForeignLand } from "./ground.ts";
import { Destination } from "./destination.ts";
import { SpellArea } from "./spellArea.ts";
import { Library } from "./library.ts";
import { tileAt, tileX, tileY } from "./map.ts";
import { lookOf } from "./looks.ts";
import { Marks } from "./marks.ts";
import { LARGE_ABOVE, Miniatures, SMALL_BELOW } from "./miniatures.ts";
import { pickFront } from "./picking.ts";
import { PixiGpu } from "./pixiGpu.ts";
import { LEFT_BEHIND, PlacementView } from "./placementView.ts";
import { connectPointer, PointerTracker } from "./pointer.ts";
import { createGlow, createRedGlow } from "./glow.ts";
import { Previews } from "./previews.ts";
import { Projectiles } from "./projectiles.ts";
import { ScenePlayer } from "./scene.ts";
import { Drops } from "./drops.ts";
import { Sights, Words } from "./sights.ts";
import { progressOf, signOf, Signs } from "./signs.ts";
import { DYING, ThingView } from "./thingView.ts";
import type { WebGLRenderer } from "pixi.js";
import type { Drop, GameEvent, Thing } from "../game/types.ts";
import type { StillOrMoving, Subject } from "./thingView.ts";
import type { CreateRenderer, Modifiers, Pick, PointerHandler, RenderStats } from "./types.ts";

const START = 50;	// tile in the middle of the screen
const SPY_ZOOM = 0.45;	// StateSpy
const TOLERANCE = 8;	// px on the screen by which a unit can be missed
const UNIT_HEIGHT = 25;	// px above the ground where the middle of a unit is, for the selection box
const LOOK_AGAIN = 0.15;	// seconds
const SMALL_BUDGET = 450e6;	// bytes for normal pictures while the small ones are used
const RELEASED = 20e6;	// bytes per frame at most
const SECOND = 1000;
const ATTACK = 2, SPECIAL = 6;	// animations
const HIDDEN = 0.25;	// goInvisible
const COPY = 0.5, BLUE = 0x9090ff;	// addDoppleganger
const LARGE_BOSS = 1.2;	// CQuestNeptunoCleopatra
const BELOW_STATUS = 110;	// px on the screen, words of large units are not higher
const SHOT = 0.75, HIT = 0.5;	// of the height of the picture: DIST_ALTURA_TIRO and verticalOffset of ProjectileDefinition
const LONGEST_FRAME = 100;	// ms, animations do not jump after the tab was in the background

export const createRenderer: CreateRenderer = async (world, assets, parent) => {
	const { island } = world.status, landing = new Container();
	let { terrain } = world.status, ground = createIslandGround(world.size, island ?? villageGround(terrain));
	landing.addChild(ground.root);
	const around = () => island && !island.raid ? SEA : AROUND[terrain] ?? AROUND.grass!;
	const app = new Application<WebGLRenderer>();
	await app.init({
		resizeTo: window, background: around(), antialias: false, autoDensity: true, resolution: window.devicePixelRatio,
		preference: "webgl", powerPreference: "high-performance", autoStart: false,
	});
	app.ticker.stop();
	const { canvas, renderer, stage } = app, { gl } = renderer;
	if (!(gl instanceof WebGL2RenderingContext)) {
		app.destroy({ removeView: true });
		throw new Error("WebGL 2 is not available");
	}
	stage.eventMode = "none";
	renderer.events.setTargetElement(null!);	// PixiJS must not listen: with every move of the mouse it would take our cursor away
	parent.prepend(canvas);

	const info = gl.getExtension("WEBGL_debug_renderer_info");
	const card = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? "") : "";
	const gpuName = cardName(card);

	const root = new Container(), foreign = new Graphics(), footprints = new Graphics(), layer = new Container(), boxGraphics = new Graphics();
	const marks = new Marks(renderer), placement = new PlacementView(), signs = new Signs(), destination = new Destination(), spellArea = new SpellArea();
	const effects = new Effects(), projectiles = new Projectiles(effects), bars = new LifeBars(), numbers = new Numbers();
	const sights = new Sights(effects), words = new Words(), drops = new Drops(effects);
	footprints.visible = false;
	layer.sortableChildren = true;
	root.addChild(landing, foreign, footprints, placement.ground, spellArea.root, marks.root, sights.ground, layer, sights.root, projectiles.root, bars.root, placement.root, signs.root, drops.root, numbers.root, words.root, destination.root);
	stage.addChild(root, boxGraphics);
	destination.load().catch((error: unknown) => console.warn("The arrow where units go can not be shown", error));
	signs.load().catch((error: unknown) => console.warn("The signs above buildings can not be shown", error));

	const views = new Map<number, ThingView>();
	const fallen = new Fallen();
	const everyView = (use: (view: ThingView<Subject>) => void) => {
		for (const view of views.values()) for (let one: ThingView | null = view; one; one = one.previous) use(one);
		fallen.views.forEach(use);
		for (const view of guards.views()) use(view);
	};
	const gpu = new PixiGpu(renderer);
	const library = new Library(assets, gpu, defaultBudget(card), animation => {
		everyView(view => { if (view.shown === animation) view.clear(); });
		if (placement.view?.shown === animation) placement.view.clear();
	});
	const guards = new Guards(id => world.kind(id), kind => library.atlas(kind.image, true));
	const forget = (gone: ReadonlySet<StillOrMoving>) => {
		everyView(view => { if (view.miniature && gone.has(view.miniature)) view.clearMiniature(); });
		if (placement.view?.miniature && gone.has(placement.view.miniature)) placement.view.clearMiniature();
	};
	const miniatures = new Miniatures(renderer, app.renderer.resolution, miniature => forget(new Set([miniature])));
	const previews = new Previews(assets, gpu, forget);
	const camera = new Camera();
	camera.look(island?.start.x ?? START, island?.start.y ?? START, app.screen.width, app.screen.height, world.status.spy ? SPY_ZOOM : undefined);
	const scene = new ScenePlayer(camera);
	root.addChild(scene.root);
	stage.addChild(drops.flying, scene.bars);

	let handler: PointerHandler | null = null;
	/** (x, y) on the screen. */
	const pick = (x: number, y: number): Pick => {
		const worldX = camera.worldX(x), worldY = camera.worldY(y);
		const thing = signs.at(worldX, worldY) ?? pickFront(views.values(), worldX, worldY, TOLERANCE / camera.zoom)?.thing.id ?? null;
		const drop = drops.at(worldX, worldY, camera.zoom);
		return { ...tileAt(worldX, worldY), thing, ...drop !== null && { drop } };
	};
	const tracker = new PointerTracker(camera, {
		click(x, y, modifiers) { handler?.click(pick(x, y), modifiersOf(modifiers)); },
		alternate(x, y, modifiers) { handler?.alternate(pick(x, y), modifiersOf(modifiers)); },
		box(left, top, right, bottom, modifiers) {
			const area = { left: camera.worldX(left), top: camera.worldY(top), right: camera.worldX(right), bottom: camera.worldY(bottom) };
			const units = [...views.values()].filter(view => view.unit && inside(area, view.x, view.y - UNIT_HEIGHT));
			handler?.box(units.map(view => view.thing.id), modifiersOf(modifiers));
		},
		locked: () => world.scene !== null,
		boxing: () => world.tool === "box",
	});
	const stopControl = connectPointer(canvas, tracker);

	/** At most once per frame, if the mouse or the camera has moved. */
	let hoveredThing: number | null = null;
	const hovered = { x: NaN, y: NaN, cameraX: NaN, cameraY: NaN, zoom: NaN, until: 0 };
	const hover = () => {
		const at = tracker.hover;
		if (!at || !handler || tracker.box) return;
		const { x: cameraX, y: cameraY, zoom } = camera;
		if (hovered.x === at.x && hovered.y === at.y && hovered.cameraX === cameraX && hovered.cameraY === cameraY && hovered.zoom === zoom
			&& (!world.selection.size || seconds < hovered.until)) return;
		Object.assign(hovered, { x: at.x, y: at.y, cameraX, cameraY, zoom, until: seconds + LOOK_AGAIN });	// somebody can walk below the mouse
		const under = pick(at.x, at.y);
		hoveredThing = under.thing;
		handler.hover(under);
	};
	/** A wild animal or an enemy under the mouse, for the selected units. */
	const prey = (): number | null => {
		const at = tracker.hover, view = at && hoveredThing !== null ? views.get(hoveredThing) : undefined;
		if (!at || !view || world.scene || view.thing.own || !view.thing.enemy && !view.thing.kind.animal) return null;
		if (!view.hit(camera.worldX(at.x), camera.worldY(at.y))) hovered.x = NaN;	// it walks away: look again what is there
		for (const id of world.selection) {
			const thing = world.things.get(id);
			if (thing?.own && thing.kind.unit && (!view.thing.enemy || thing.kind.attack > 0 && thing.kind.fights !== "healer")) return view.thing.id;
		}
		return null;
	};
	const underMouse = () => { const at = tracker.hover; return at && tileAt(camera.worldX(at.x), camera.worldY(at.y)); };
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
	let drawn: typeof world.land | null = null, offer: typeof world.status.landOffer = null, drawnLand = "";
	const drawLand = () => {
		const { landOffer } = world.status;
		if (drawn === world.land && offer === landOffer) return;
		drawn = world.land;
		offer = landOffer;
		const pieces = offer?.pieces ?? [], key = JSON.stringify([drawn, pieces]);
		if (key === drawnLand) return;	// every answer of the server has new objects
		drawnLand = key;
		drawForeignLand(foreign, world.size, drawn, pieces);
	};

	const removed = new Map<string, ThingView>();	// buildings, since the last frame
	const gone = new Map<number, ThingView>();	// units, the same: "died" can come after "removed"
	let quest: typeof world.status.quest = null, glow: ReturnType<typeof createGlow> | null = null;
	let recharges: ReturnType<typeof createRedGlow> | null = null;
	const recharging = new WeakSet<ThingView>();
	const markBoss = (view: ThingView) => {
		const { kind, enemy } = view.thing, boss = enemy && quest?.next === null ? quest.bosses.find(one => one.kind === kind.id) : undefined;
		view.size = boss?.behavior === "surrenders" ? LARGE_BOSS : 1;
		if (boss || view.glows) view.glow(boss ? glow ??= createGlow() : null);
	};
	const markBosses = () => {
		if (quest === world.status.quest) return;
		quest = world.status.quest;
		for (const view of views.values()) markBoss(view);
	};
	let footprintsChanged = true, destroyed = false, atlases = 0;
	const add = (thing: Thing) => {
		const view = new ThingView(thing, library.atlas(thing.kind.image, thing.kind.unit));
		if (view.atlas.users++ === 0) atlases++;
		markBoss(view);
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
		guards.remove(view);
		views.delete(thing.id);
		signs.remove(thing.id);
		bars.hide(view);
		numbers.forget(thing.id);
		if (world.scene?.thing.id === thing.id) {	// it faded away already
			view.glow(null);
			view.destroy();
		}
		else if (thing.kind.unit) gone.set(thing.id, view);
		else {
			removed.get(`${thing.x} ${thing.y}`)?.destroy();
			removed.set(`${thing.x} ${thing.y}`, view);
		}
		if (!thing.kind.unit) footprintsChanged = true;
	};
	for (const thing of world.things.values()) add(thing);
	const seen = (view: ThingView) => inside(camera.visible, view.x, view.y);
	const died = (thing: Thing) => {
		const place = `${thing.x} ${thing.y}`, view = views.get(thing.id) ?? gone.get(thing.id) ?? removed.get(place);
		if (view?.thing.id !== thing.id) return;
		remove(thing);	// if "removed" comes later
		if (world.scene?.thing.id === thing.id) return;
		if (view.glows) view.glow(null);
		if (view.unit) {
			view.fire?.destroy();	// it does not burn any more
			view.fire = null;
			view.root.tint = 0xffffff;
		}
		gone.delete(thing.id);
		if (removed.get(place) === view) removed.delete(place);
		if (seen(view)) fallen.add(view);
		else view.destroy();
	};
	const attack = ({ from, to, projectile, seconds }: Extract<GameEvent, { type: "attack" }>) => {
		const attacker = views.get(from.id), target = views.get(to.id);
		if (!attacker || !target) return;
		if (attacker.unit) attacker.playOnce(ATTACK);
		if (projectile === null || !seen(attacker) && !seen(target)) return;
		projectiles.shoot(projectile, seconds, attacker.x, attacker.y - attacker.height() * SHOT, target.x, target.y - target.height() * HIT);
	};
	const guardShoots = ({ from, place, to, projectile, seconds }: Extract<GameEvent, { type: "guard" }>) => {
		const fortress = views.get(from.id), target = views.get(to.id);
		if (!fortress || !target || !seen(fortress) && !seen(target)) return;
		const [x, y] = guards.position(fortress, place);
		projectiles.shoot(projectile, seconds, x, y, target.x, target.y - target.height() * SHOT);
	};
	const throwTo = ({ from, x, y, projectile, seconds }: Extract<GameEvent, { type: "throw" }>) => {
		const thrower = views.get(from.id);
		if (thrower) projectiles.shoot(projectile, seconds, thrower.x, thrower.y - thrower.height() * SHOT, tileX(x, y), tileY(x, y));
	};
	let purse: (token: Drop["token"]) => { readonly x: number; readonly y: number } = () => ({ x: app.screen.width / 2, y: 0 });
	/** The player chose another theme for the village. */
	const showTerrain = () => {
		if (island || world.status.terrain === terrain) return;
		({ terrain } = world.status);
		ground.root.destroy({ children: true });
		ground.destroy();
		ground = createIslandGround(world.size, villageGround(terrain));
		landing.addChild(ground.root);
		renderer.background.color = around();
	};
	const stopListening = world.listen(event => {
		if (event.type === "added") add(event.thing);
		else if (event.type === "status") showTerrain();
		else if (event.type === "removed") remove(event.thing);
		else if (event.type === "sent") destination.show(event.x, event.y);
		else if (event.type === "attack") attack(event);
		else if (event.type === "throw") throwTo(event);
		else if (event.type === "guard") guardShoots(event);
		else if (event.type === "act") views.get(event.thing.id)?.playOnce(event.thing.animation);
		else if (event.type === "sight") sights.show(event.sight, event.x, event.y, event.size, event.seconds);
		else if (event.type === "cast") words.say(event.spell.name, false, tileX(event.x, event.y), tileY(event.x, event.y));
		else if (event.type === "dropped") {
			drops.show(event.drop);
			hovered.x = NaN;
		} else if (event.type === "pickedUp") {
			drops.pickUp(event.drop, ({ x, y }) => ({ x: x * camera.zoom + camera.x, y: y * camera.zoom + camera.y }), purse(event.drop.token));
		} else if (event.type === "says") {
			const view = views.get(event.thing.id);
			if (view) words.say(event.text, event.refused, view.x, Math.max(view.y - view.height(), camera.worldY(BELOW_STATUS)));
		} else if (event.type === "life") {
			const view = views.get(event.thing.id) ?? gone.get(event.thing.id);
			if (view && seen(view)) numbers.add(event.thing, event.amount, event.critical, view.x, view.y);
		} else if (event.type === "died") died(event.thing);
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
	const show = (view: ThingView<Subject>, number: number, distance: number) => {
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

	/** Its animations are needed at once after a click. */
	const prepareSkills = ({ atlas }: ThingView, distance: number) => {
		for (let number = SPECIAL; number < atlas.animations.length; number++) if (atlas.animations[number]) library.near(atlas, number, distance);
	};

	const drawThings = () => {
		camera.updateAreas(app.screen.width, app.screen.height);
		root.position.set(camera.x, camera.y);
		root.scale.set(camera.zoom);
		if (small ? camera.zoom > LARGE_ABOVE : camera.zoom < SMALL_BELOW) small = !small;
		applyBudget();
		for (const view of removed.values()) view.destroy();
		removed.clear();
		for (const view of gone.values()) view.destroy();
		gone.clear();
		visible = 0;
		const time = world.time(), moved = world.placement?.thing?.id, { selection } = world;
		library.begin();
		recharges?.pulse(seconds);
		for (const view of views.values()) {
			const { thing, atlas } = view, { data } = atlas, distance = camera.distance(view.x, view.y);
			if (view.move() && !thing.kind.unit) footprintsChanged = true;
			const number = thing.kind.unit ? thing.animation : lookOf(thing, data?.kind === "frames" ? data.variants?.length ?? 0 : 0, time);
			if (inside(camera.visible, view.x, view.y)) {
				visible++;
				if (thing.kind.unit) view.keepOnce(number);
				show(view, number, distance);
				const bar = bars.show(view, selection.size > 0 && selection.has(thing.id), camera.zoom);
				const { previous } = view;
				if (previous) {
					if (view.root.visible || atlas.state === "failed") {
						view.previous = null;
						previous.destroy();
					} else if (previous.shown) library.choose(previous.atlas, previous.shown.layout.number, previous.shown, distance);
				}
				if (thing.kind.unit) {
					view.root.alpha = thing.copy ? COPY : thing.hidden ? HIDDEN : 1;	// a scene can be over before it has faded away
					showAilments(view, effects, seconds);
					if (thing.copy) view.root.tint = BLUE;
					if (thing.recharging !== recharging.has(view) && (thing.recharging || recharging.delete(view))) {
						if (thing.recharging) recharging.add(view);
						view.glow(thing.recharging ? (recharges ??= createRedGlow()).filter : null);
					}
					if (thing.skills && selection.has(thing.id)) prepareSkills(view, distance);
					if (thing.enemy || thing.life < thing.kind.life) fallen.prepare(view, library, distance);
					continue;
				}
				if (isFortress(thing.kind)) guards.show(view, guard => show(guard, 0, distance));
				showFire(view, effects, seconds);
				view.root.alpha = thing.id === moved ? LEFT_BEHIND : 1;
				if (thing.id === moved) signs.hide(thing.id);
				else signs.show(thing.id, view, signOf(thing, time), progressOf(thing, time), seconds, camera.zoom, bar);
				continue;
			}
			view.hide();
			if (view.bar) bars.hide(view);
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
		fallen.update(seconds, view => inside(camera.visible, view.x, view.y), (view, number) => {
			view.move();
			const distance = camera.distance(view.x, view.y);
			if (number !== DYING) return show(view, number, distance);
			const falling = library.choose(view.atlas, number, view.shown, distance);	// no small pictures: those are repeated for ever
			if (falling) view.show(falling, seconds);
		});
		placement.update(world.placement, library, previews, seconds);
		library.paused = previews.pending();
		library.end();
		marks.update(world.selection, views, prey());
	};

	return {
		canvas,
		missing: library.missing,

		draw(now) {
			if (destroyed || gl.isContextLost()) return;
			const begun = performance.now(), elapsed = last === null ? 0 : now - last;
			seconds += Math.min(Math.max(elapsed, 0), LONGEST_FRAME) / 1000;
			markBosses();
			scene.update(world.scene, Math.min(Math.max(elapsed, 0), LONGEST_FRAME) / 1000, app.screen.width, app.screen.height, () => tracker.stop());
			hover();
			gpu.update();
			library.upload();
			previews.update();
			miniatures.draw();
			drawThings();
			if (world.scene) {
				const { id } = world.scene.thing, view = views.get(id);
				scene.show(view);
				if (view) bars.hide(view);
			}
			const step = Math.min(Math.max(elapsed, 0), LONGEST_FRAME) / 1000;
			signs.update(step);
			projectiles.update(step);
			numbers.update(step, camera.zoom);
			sights.update(step);
			drops.update(step, camera.zoom);
			words.update(step, camera.zoom);
			destination.update(step, camera.zoom);
			spellArea.update(world.spell?.area ?? null, underMouse());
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
		ready: async () => { await Promise.all([library.ready(), ground.ready]); },
		showFootprints(value) { footprints.visible = value; },
		setBudget(bytes) { budget = bytes; },
		setPointerHandler(value) {
			handler = value;
			hovered.x = NaN;	// tell the new one where the mouse is
		},
		setPurse(place) { purse = place; },
		look(x, y, zoom) { if (!world.scene) camera.look(x, y, app.screen.width, app.screen.height, zoom); },

		destroy() {
			if (destroyed) return;
			destroyed = true;
			stopListening();
			stopControl();
			canvas.removeEventListener("webglcontextrestored", restored);
			placement.clear();
			marks.clear();
			signs.destroy();
			fallen.destroy();
			guards.destroy();
			scene.destroy();
			for (const view of views.values()) if (view.glows) view.glow(null);
			glow?.destroy();
			recharges?.filter.destroy();
			projectiles.destroy();
			numbers.destroy();
			sights.destroy();
			drops.destroy();
			words.destroy();
			for (const view of views.values()) view.fire?.destroy();
			effects.destroy();
			destination.destroy();
			spellArea.destroy();
			miniatures.destroy();
			previews.destroy();
			library.destroy();
			gpu.destroy();
			ground.destroy();
			app.destroy({ removeView: true }, { children: true });
		},
	};
};

const modifiersOf = ({ shift, ctrl }: Modifiers): Modifiers => ({ shift, ctrl });
