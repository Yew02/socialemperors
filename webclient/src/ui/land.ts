// The pieces of land around the village that can be bought. The original has "for sale" signs on the map instead.
import { block, button, element, setText } from "./dom.ts";
import sign from "./original/sign.webp";
import { texts } from "./texts.ts";
import { payButton, tooExpensive } from "./windows.ts";
import type { Windows } from "./windows.ts";
import type { Rect } from "../game/types.ts";

type Piece = Rect & { readonly id: number };

const PIECES = 5;	// in each direction, a village can not have more land

function nameOf({ id, x, y }: Piece, size: number) {
	const name = texts.landNames[Math.floor(y / size * PIECES)]?.[Math.floor(x / size * PIECES)];
	return name ?? texts.landNumber(texts.number(id));
}

export function openLand(windows: Windows) {
	let chosen: number | null = null;
	windows.open({
		title: texts.expand,
		className: "ui-plated ui-land",
		content(signal) {
			// The same view as in the village: a square, turned and pressed flat.
			const map = element("div", "ui-map"), hint = element("p", "ui-hint-line"), pay = element("div", "ui-foot");
			hint.setAttribute("aria-live", "polite");
			const noGold = element("p", "ui-no-gold", texts.landForCash);
			let shown = "", costs = "";

			function area<T extends HTMLElement>(node: T, { x, y, width, height }: Rect, size: number) {
				const percent = (value: number) => `${value / size * 100}%`;
				node.style.left = percent(x);
				node.style.top = percent(y);
				node.style.width = percent(width);
				node.style.height = percent(height);
				return node;
			}
			function draw() {
				const world = windows.world();
				if (!world) return false;
				const { status, size } = world, pieces = status.landOffer?.pieces ?? [], prices = status.landOffer?.prices ?? [];
				if (chosen !== null && !pieces.some(({ id }) => id === chosen)) chosen = null;
				const key = JSON.stringify([status.land, pieces]);
				if (key !== shown) {
					const focused = map.contains(document.activeElement);
					shown = key;
					map.replaceChildren(
						...status.land.map(rect => area(element("div", "ui-owned"), rect, size)),
						...pieces.map(piece => {
							const picture = element("img");
							picture.src = sign;
							picture.alt = "";
							const one = button("ui-piece", signal, () => { chosen = piece.id; draw(); }, picture);
							one.dataset.land = String(piece.id);
							one.setAttribute("aria-label", nameOf(piece, size));
							return area(one, piece, size);
						}));
					if (focused) (map.querySelector<HTMLElement>("button") ?? map.closest<HTMLElement>(".ui-dialog"))?.focus();
				}
				for (const one of map.querySelectorAll<HTMLElement>(".ui-piece")) one.setAttribute("aria-pressed", String(one.dataset.land === String(chosen)));

				const piece = pieces.find(({ id }) => id === chosen);
				setText(hint, piece ? texts.expandWith(nameOf(piece, size)) : pieces.length ? texts.expandHint : texts.noLand);
				noGold.hidden = !pieces.length || prices.some(({ resource }) => resource === "gold");
				const cost = JSON.stringify(prices);
				if (cost !== costs) {
					costs = cost;
					pay.replaceChildren(...prices.map(price => payButton(signal, texts.buy, price, () => {
						if (chosen !== null) windows.dispatch({ type: "buyLand", land: chosen, resource: price.resource });
					})));
				}
				[...pay.children].forEach((one, i) => block(one as HTMLElement, piece ? tooExpensive(world, [prices[i]!]) : texts.expandHint));
			}
			return { nodes: [hint, element("div", "ui-map-box", map), pay, noGold], update: draw };
		},
	});
}
