// Turns the mouse and the keyboard into actions of the game.
import type { Action, Kind, Thing, World } from "./game/types.ts";
import type { Pick as Spot, PointerHandler, Renderer } from "./render/types.ts";

type Game = Pick<World, "things" | "selection" | "placement" | "tool" | "scene" | "helpable" | "time" | "dispatch">;
/** What a click would do. ui/tools.css has the pictures. */
type Cursor = "" | "collect" | "remove" | "box" | "axe" | "pick" | "enter" | "catch" | "attack" | "repair" | "magic" | "assist";

const DOUBLE_CLICK = 400;	// ms

export function createPointerHandler(world: Game, now = () => performance.now(), showCursor: (cursor: Cursor) => void = () => {}): PointerHandler & { refresh(): void; changed(id: number): void } {
	let last = { id: -1, at: -Infinity };
	const unitsSelected = () => [...world.selection].some(id => world.things.get(id)?.kind.unit);
	const selected = (fits: (kind: Kind) => boolean) => [...world.selection].some(id => {
		const unit = world.things.get(id);
		return !!unit?.own && unit.kind.unit && fits(unit.kind);
	});
	/** The selected units have something to do there. */
	const canEnter = ({ kind: { harvest, accepts }, own }: Thing) => {
		if (harvest) return selected(kind => kind.worker);
		if (!own || !accepts) return false;
		return selected(kind => accepts === "units" || (accepts === "workers" ? kind.worker : accepts.includes(kind.id)));
	};
	/** Between the fences of a ranch there is nothing to see, but it is meant. */
	const buildingOn = (x: number, y: number) => {
		for (const thing of world.things.values()) {
			const { unit, width, height } = thing.kind;
			if (!unit && x <= thing.x && x > thing.x - width && y <= thing.y && y > thing.y - height) return thing;
		}
	};
	const walk = (x: number, y: number) => world.dispatch({ type: "walk", x, y });
	const thingAt = ({ x, y, thing: id }: Spot) => id === null ? buildingOn(x, y) : world.things.get(id);
	const isReady = ({ ready }: Thing) => ready !== null && ready <= world.time();
	/** What the selected units do with a thing, null: nothing */
	const useOf = (thing: Thing): "capture" | "attack" | "repair" | "enter" | null => {
		const { kind, own, enemy, activity, life } = thing;
		if (enemy) return selected(({ attack, fights }) => attack > 0 && fights !== null && fights !== "healer") ? "attack" : null;
		if (kind.animal && !own) return selected(() => true) ? "capture" : null;
		if (!kind.unit && !kind.harvest && (own || activity) && life < kind.life && selected(({ worker }) => worker)) return "repair";
		return canEnter(thing) ? "enter" : null;
	};
	const cursorFor = (at: Spot): Cursor => {
		if (world.placement || world.scene) return "";
		if (world.helpable) return world.helpable.has(thingAt(at)?.id ?? -1) ? "assist" : "";
		if (world.tool !== "select") return world.tool;
		const thing = thingAt(at), use = thing && !isReady(thing) && useOf(thing);
		if (!use) return "";
		if (use === "capture") return "catch";
		if (use !== "enter") return use;
		return !thing.kind.harvest ? "enter" : thing.kind.collect?.resource === "wood" ? "axe" : "pick";
	};
	/** Touching is enough, like in the original. */
	const pickUp = ({ drop }: Spot) => {
		if (drop === undefined || world.scene) return false;
		world.dispatch({ type: "pickUp", id: drop });
		return true;
	};
	let under: Spot | null = null;	// the mouse
	const refresh = () => { if (under) showCursor(cursorFor(under)); };
	return {
		refresh,
		/** A thing is hurt, repaired or gone. */
		changed(id) { if (under?.thing === id) refresh(); },
		click(at, { shift, ctrl }) {
			if (world.scene) return;	// everything stands still
			if (pickUp(at)) return;	// a finger does not hover
			if (world.helpable) {	// nothing else can be done in the village of a neighbor
				const id = thingAt(at)?.id;
				if (id !== undefined && world.helpable.has(id)) world.dispatch({ type: "assist", id });
				return;
			}
			const { x, y } = at;
			if (world.placement) {
				world.dispatch({ type: "place", x, y });
				world.dispatch({ type: "confirm" });
				return;
			}
			if (world.tool === "magic") return world.dispatch({ type: "cast", x, y });
			const thing = thingAt(at);
			if (world.tool === "collect" || world.tool === "remove") {
				if (!thing) return;
				if (world.tool === "remove") world.dispatch({ type: "askToSell", id: thing.id });
				else if (isReady(thing)) world.dispatch({ type: "collect", id: thing.id });
				return;
			}
			if (world.tool === "box") world.dispatch({ type: "tool", tool: "select" });
			const use = !shift && !ctrl && thing ? useOf(thing) : null;
			const twice = !!thing && last.id === thing.id && now() - last.at < DOUBLE_CLICK;
			last = { id: shift || ctrl ? -1 : thing?.id ?? -1, at: now() };
			if (!thing) {
				if (unitsSelected()) walk(x, y);
				else world.dispatch({ type: "select", ids: [] });
			} else if (twice && thing.own && thing.kind.unit && !shift && !ctrl) {
				world.dispatch({ type: "select", ids: [...world.things.values()].filter(other => other.own && other.kind.id === thing.kind.id).map(other => other.id) });
				world.dispatch({ type: "did", watch: "doubleClick" });
			} else if (isReady(thing) && !shift && !ctrl) {
				world.dispatch({ type: "collect", id: thing.id });
			} else if (use) {
				world.dispatch({ type: use, id: thing.id });
			} else {
				world.dispatch({ type: "select", ids: [thing.id], add: shift || ctrl });
			}
		},
		box(ids, { ctrl }) {
			if (world.placement || world.scene || world.helpable) return;
			if (world.tool !== "select") world.dispatch({ type: "tool", tool: "select" });
			const chosen = ids.filter(id => !world.things.get(id)?.enemy);
			world.dispatch({ type: "select", ids: chosen, add: ctrl });
			if (chosen.length) world.dispatch({ type: "did", watch: "box" });
		},
		hover(at) {
			const { x, y } = under = at;
			refresh();
			if (world.scene) return;
			pickUp(at);
			if (world.tool === "collect" && !world.placement) {	// like the hand of the original: touching is enough
				const thing = thingAt(at);
				if (thing && isReady(thing)) world.dispatch({ type: "collect", id: thing.id });
			}
			if (world.placement && (world.placement.x !== x || world.placement.y !== y)) world.dispatch({ type: "place", x, y });
		},
		alternate(at) {
			if (world.scene || world.helpable) return;
			const thing = thingAt(at), use = thing && useOf(thing);
			if (world.placement) world.dispatch({ type: "cancel" });
			else if (world.tool !== "select") world.dispatch({ type: "tool", tool: "select" });
			else if (use) world.dispatch({ type: use, id: thing.id });
			else if (unitsSelected()) walk(at.x, at.y);
		},
	};
}

export function keyAction(key: string, world: Game): Action | null {
	if (key === " " && !world.placement) return { type: "tool", tool: world.tool === "box" ? "select" : "box" };
	if (key === "Escape") return world.placement ? { type: "cancel" } : world.tool !== "select" ? { type: "tool", tool: "select" } : { type: "select", ids: [] };
	if (key.toLowerCase() === "r" && world.placement) return { type: "rotate" };
	return null;
}

/** Returns the function that ends it. */
export function connectInput(world: World, renderer: Renderer): () => void {
	const listeners = new AbortController();
	const handler = createPointerHandler(world, undefined, cursor => { renderer.canvas.dataset.cursor = cursor; });
	renderer.setPointerHandler(handler);
	const stop = world.listen(event => {
		if (event.type === "selection" || event.type === "tool" || event.type === "placement" || event.type === "scene" || event.type === "status" && world.helpable) handler.refresh();
		else if (event.type === "life" || event.type === "removed") handler.changed(event.thing.id);
	});
	window.addEventListener("keydown", event => {
		if (event.ctrlKey || event.metaKey || event.altKey || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
		const action = keyAction(event.key, world);
		if (action) world.dispatch(action);
	}, { signal: listeners.signal });
	return () => { listeners.abort(); stop(); renderer.setPointerHandler(null); };
}
