// Turns the mouse and the keyboard into actions of the game.
import type { Action, Kind, Thing, World } from "./game/types.ts";
import type { PointerHandler, Renderer } from "./render/types.ts";

type Game = Pick<World, "things" | "selection" | "placement" | "time" | "dispatch">;

const DOUBLE_CLICK = 400;	// ms

export function createPointerHandler(world: Game, now = () => performance.now()): PointerHandler {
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
	return {
		click({ x, y, thing: id }, { shift, ctrl }) {
			if (world.placement) {
				world.dispatch({ type: "place", x, y });
				world.dispatch({ type: "confirm" });
				return;
			}
			const thing = id === null ? buildingOn(x, y) : world.things.get(id);
			const twice = !!thing && last.id === thing.id && now() - last.at < DOUBLE_CLICK;
			last = { id: shift || ctrl ? -1 : thing?.id ?? -1, at: now() };
			if (!thing) {
				if (unitsSelected()) walk(x, y);
				else world.dispatch({ type: "select", ids: [] });
			} else if (twice && thing.own && thing.kind.unit && !shift && !ctrl) {
				world.dispatch({ type: "select", ids: [...world.things.values()].filter(other => other.own && other.kind.id === thing.kind.id).map(other => other.id) });
				world.dispatch({ type: "did", watch: "doubleClick" });
			} else if (thing.ready !== null && thing.ready <= world.time() && !shift && !ctrl) {
				world.dispatch({ type: "collect", id: thing.id });
			} else if (!shift && !ctrl && thing.kind.animal && !thing.own && selected(() => true)) {
				world.dispatch({ type: "capture", id: thing.id });
			} else if (!shift && !ctrl && canEnter(thing)) {
				world.dispatch({ type: "enter", id: thing.id });
			} else {
				world.dispatch({ type: "select", ids: [thing.id], add: shift || ctrl });
			}
		},
		box(ids, { ctrl }) {
			if (world.placement) return;
			world.dispatch({ type: "select", ids, add: ctrl });
			if (ids.length) world.dispatch({ type: "did", watch: "box" });
		},
		hover({ x, y }) {
			if (world.placement && (world.placement.x !== x || world.placement.y !== y)) world.dispatch({ type: "place", x, y });
		},
		alternate({ x, y }) {
			if (world.placement) world.dispatch({ type: "cancel" });
			else if (unitsSelected()) walk(x, y);
		},
	};
}

export function keyAction(key: string, world: Game): Action | null {
	if (key === "Escape") return world.placement ? { type: "cancel" } : { type: "select", ids: [] };
	if (key.toLowerCase() === "r" && world.placement) return { type: "rotate" };
	return null;
}

export function connectInput(world: World, renderer: Renderer) {
	renderer.setPointerHandler(createPointerHandler(world));
	window.addEventListener("keydown", event => {
		if (event.ctrlKey || event.metaKey || event.altKey || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
		const action = keyAction(event.key, world);
		if (action) world.dispatch(action);
	});
}
