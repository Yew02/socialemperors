// The values of a kind: life, attack and so on. InfoButtonOver, UnitTooltip and AbstractEpFightingElement of the Flash client.
import { element } from "./dom.ts";
import { icon } from "./icons.ts";
import { texts } from "./texts.ts";
import type { Icon } from "./icons.ts";
import type { Kind } from "../game/types.ts";

const INSIDE = 26;	// px, so far the bubble covers the card
const TICKS = 30;	// of the original per second: it shows the delay in these

export interface Fact { readonly picture: Icon; readonly label: string; readonly value: number }

/** What it does in a fight. Towers do not walk, others do not attack: that is left out. */
export function factsOf({ unit, attack, range, interval, velocity }: Kind): readonly Fact[] {
	const all: readonly Fact[] = [
		{ picture: "attack", label: texts.attackDamage, value: attack }, { picture: "timer", label: texts.attackDelay, value: attack ? Math.round(interval * TICKS) : 0 },
		{ picture: "range", label: texts.attackRange, value: attack ? range : 0 }, { picture: "speed", label: texts.unitSpeed, value: unit ? velocity : 0 },
	];
	return all.filter(({ value }) => value);
}

type Row = readonly [label: string, ...value: (Node | string)[]];

export function rowsOf(kind: Kind): readonly Row[] {
	const people: Row[] = kind.unit ? [[texts.population, texts.number(kind.population), " ", icon("people")]] : [];
	return [[texts.life, texts.number(kind.life)],
		...factsOf(kind).map(({ picture, label, value }): Row => [label, texts.number(value), " ", icon(picture)]), ...people];
}

/** The white bubble with the details of a card. There is one for all cards of a window, which has to contain it. */
export function createBubble() {
	const bubble = element("div", "ui-bubble");
	bubble.setAttribute("role", "tooltip");
	bubble.hidden = true;
	return {
		bubble,
		hide() { bubble.hidden = true; },
		show(name: string, rows: readonly Row[], card: HTMLElement, cards: HTMLElement) {
			bubble.replaceChildren(element("strong", "", name),
				element("dl", "", ...rows.flatMap(([label, ...value]) => [element("dt", "", label), element("dd", "", ...value)])));
			bubble.hidden = false;
			const { left, top } = (bubble.offsetParent ?? bubble).getBoundingClientRect(), at = card.getBoundingClientRect(), all = cards.getBoundingClientRect();
			// The middle of the card, but never out of the window.
			const middle = at.left + at.width / 2, half = bubble.offsetWidth / 2, x = Math.max(all.left + half, Math.min(middle, all.right + 12 - half));
			bubble.style.left = `${x - left}px`;
			bubble.style.setProperty("--arrow", `${middle - x}px`);
			const below = at.top + INSIDE - bubble.offsetHeight < 0;	// no room above
			bubble.classList.toggle("ui-below", below);
			bubble.style.top = `${(below ? at.bottom - INSIDE : at.top + INSIDE) - top}px`;
		},
	};
}

/** Shows the values of the card under the mouse, or of the one with the focus. `of` says which kind is on a card. */
export function withBubble(cards: HTMLElement, signal: AbortSignal) {
	const { bubble, show, hide } = createBubble(), kinds = new WeakMap<Element, Kind>();
	const point = (event: Event) => {
		for (let one = event.target instanceof HTMLElement ? event.target : null; one && one !== cards; one = one.parentElement) {
			const kind = kinds.get(one);
			if (kind) return show(kind.name, rowsOf(kind), one, cards);
		}
		hide();
	};
	for (const type of ["pointerover", "focusin"]) cards.addEventListener(type, point, { signal });
	for (const type of ["pointerleave", "focusout", "scroll"]) cards.addEventListener(type, hide, { signal });
	return {
		bubble, hide,
		of<T extends HTMLElement>(kind: Kind, card: T): T {
			kinds.set(card, kind);
			return card;
		},
	};
}
