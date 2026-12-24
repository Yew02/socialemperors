// Turns the mouse and the keyboard into actions of the game.
import type { Action, Thing, World } from "./game/types.ts";
import type { PointerHandler, Renderer } from "./render/types.ts";

type Game = Pick<World, "things" | "selection" | "placement" | "time" | "dispatch">;

export function createPointerHandler(world: Game): PointerHandler {
	const unitsSelected = () => [...world.selection].some(id => world.things.get(id)?.kind.unit);
	/** The selected units have something to do there. */
	const canEnter = ({ kind, own }: Thing) => {
		if (!kind.harvest && !(own && kind.accepts)) return false;
		const anyUnit = !kind.harvest && kind.accepts === "units";
		return [...world.selection].some(id => {
			const unit = world.things.get(id);
			return unit?.own && unit.kind.unit && (anyUnit || unit.kind.worker);
		});
	};
	const walk = (x: number, y: number) => world.dispatch({ type: "walk", x, y });
	return {
		click({ x, y, thing: id }, { shift, ctrl }) {
			if (world.placement) {
				world.dispatch({ type: "place", x, y });
				world.dispatch({ type: "confirm" });
				return;
			}
			const thing = id === null ? undefined : world.things.get(id);
			if (!thing) {
				if (unitsSelected()) walk(x, y);
				else world.dispatch({ type: "select", ids: [] });
			} else if (thing.ready !== null && thing.ready <= world.time() && !shift && !ctrl) {
				world.dispatch({ type: "collect", id: thing.id });
			} else if (!shift && !ctrl && canEnter(thing)) {
				world.dispatch({ type: "enter", id: thing.id });
			} else {
				world.dispatch({ type: "select", ids: [thing.id], add: shift || ctrl });
			}
		},
		box(ids, { ctrl }) {
			if (!world.placement) world.dispatch({ type: "select", ids, add: ctrl });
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
