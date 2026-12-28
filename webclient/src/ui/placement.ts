// The bar while a building is being placed. The mouse moves it, see input.ts.
import { element, setText, tool } from "./dom.ts";
import { icon } from "./icons.ts";
import { texts } from "./texts.ts";
import type { Thumbnail } from "./thumbnail.ts";
import type { Action, Kind, Placement, Price } from "../game/types.ts";

export function createPlacementBar(thumbnail: Thumbnail, priceOf: (kind: Kind) => Price | undefined, dispatch: (action: Action) => void, signal: AbortSignal) {
	const picture = element("div", "ui-portrait"), name = element("h2", "ui-title");
	const what = element("p", "ui-what"), price = element("p", "ui-price"), state = element("p", "ui-state");
	state.setAttribute("role", "status");
	const rotate = tool("rotate", signal, () => dispatch({ type: "rotate" }), texts.rotate, "R");
	const confirm = tool("tick", signal, () => dispatch({ type: "confirm" }), texts.place);
	const cancel = tool("remove", signal, () => dispatch({ type: "cancel" }), texts.cancel, "Esc");
	const panel = element("section", "ui-placement ui-info-box",
		name, picture,
		element("div", "ui-info", what, price, state),
		element("div", "ui-tools", rotate, confirm, cancel));
	panel.setAttribute("aria-label", texts.placement);
	panel.tabIndex = -1;	// gets the focus, so that R and Escape work after the shop
	panel.hidden = true;
	let shown: Kind | null = null;

	return {
		panel,
		show(placement: Placement | null) {
			panel.hidden = !placement;
			if (!placement) {
				shown = null;
				return;
			}
			const { kind, thing, stored, allowed, waiting } = placement;
			if (kind !== shown) {
				shown = kind;
				picture.replaceChildren(thumbnail(kind));
				setText(name, kind.name);
				const cost = priceOf(kind);
				price.replaceChildren(...cost ? [texts.cost, " ", icon(cost.resource, texts.resources[cost.resource]), " ", texts.number(cost.amount)] : []);
				rotate.hidden = kind.orientations <= 1;
			}
			price.hidden = thing !== null || stored || !price.hasChildNodes();
			setText(what, thing ? texts.placingMove : stored ? texts.fromStorage : kind.unit ? texts.placingUnit : texts.placingNew);
			setText(state, waiting ? texts.waiting : allowed ? texts.allowed : texts.notAllowed);
			state.classList.toggle("ui-bad", !allowed && !waiting);
			rotate.disabled = waiting;
			confirm.disabled = waiting || !allowed;
		},
	};
}
