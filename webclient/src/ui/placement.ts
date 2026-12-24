// The bar while a building is being placed. The mouse moves it, see input.ts.
import { button, element, setText } from "./dom.ts";
import { icon } from "./icons.ts";
import { zhTW as texts } from "./texts.ts";
import type { Thumbnail } from "./thumbnail.ts";
import type { Action, Kind, Placement, Price } from "../game/types.ts";

const key = (name: string) => element("kbd", "", name);

export function createPlacementBar(thumbnail: Thumbnail, priceOf: (kind: Kind) => Price | undefined, dispatch: (action: Action) => void, signal: AbortSignal) {
	const picture = element("span"), name = element("h2", "ui-title");
	const what = element("span", "ui-what"), price = element("span", "ui-price"), state = element("p", "ui-state");
	state.setAttribute("role", "status");
	const rotate = button("", signal, () => dispatch({ type: "rotate" }), texts.rotate, " ", key("R"));
	const confirm = button("ui-main", signal, () => dispatch({ type: "confirm" }), texts.place);
	const cancel = button("", signal, () => dispatch({ type: "cancel" }), texts.cancel, " ", key("Esc"));
	const panel = element("section", "ui-placement ui-card-box",
		picture,
		element("div", "ui-info", name, element("p", "ui-facts", what, price), state),
		element("div", "ui-buttons", rotate, confirm, cancel));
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
			const { kind, thing, allowed, waiting } = placement;
			if (kind !== shown) {
				shown = kind;
				picture.replaceChildren(thumbnail(kind));
				setText(name, kind.name);
				const cost = priceOf(kind);
				price.replaceChildren(...cost ? [icon(cost.resource, texts.resources[cost.resource]), texts.number(cost.amount)] : []);
				rotate.hidden = kind.orientations <= 1;
			}
			price.hidden = thing !== null || !price.hasChildNodes();
			setText(what, thing ? texts.placingMove : texts.placingNew);
			setText(state, waiting ? texts.waiting : allowed ? texts.allowed : texts.notAllowed);
			state.classList.toggle("ui-bad", !allowed && !waiting);
			rotate.disabled = waiting;
			confirm.disabled = waiting || !allowed;
		},
	};
}
