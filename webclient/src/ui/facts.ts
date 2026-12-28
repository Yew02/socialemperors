// The values of a kind: life, attack and so on. InfoButtonOver, UnitTooltip and AbstractEpFightingElement of the Flash client.
import { element } from "./dom.ts";
import { icon } from "./icons.ts";
import { texts } from "./texts.ts";
import type { Icon } from "./icons.ts";
import type { Kind, ShopFact, ShopInfo } from "../game/types.ts";

const INSIDE = 4;	// px, so far the bubble covers the card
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
	return [[texts.life, texts.number(kind.life), " ", icon("heart")],
		...factsOf(kind).map(({ picture, label, value }): Row => [label, texts.number(value), " ", icon(picture)]), ...people];
}

/** All values as a table. */
export const tableOf = (name: string, rows: readonly Row[]): Node[] => [element("strong", "", name),
	element("dl", "", ...rows.flatMap(([label, ...value]) => [element("dt", "", label), element("dd", "", ...value)]))];

const ICONS: Readonly<Record<ShopFact["fact"], Icon | null>> = {
	life: "heart", attack: "attack", range: "range", interval: "timer", people: "people", speed: "speed", discount: "discount", healing: "healing",
	xp: null, time: null, capacity: null, gold: "gold", wood: "wood", stone: "stone", food: "food", cash: "cash",
};

const FIGHT: readonly ShopFact["fact"][] = ["life", "attack", "range", "interval", "speed"];

function factList(facts: readonly ShopFact[]) {
	const list = element("ul", facts.some(({ fact }) => FIGHT.includes(fact)) ? "ui-values ui-fight" : "ui-values");
	for (const { fact, value } of facts) {
		const picture = ICONS[fact], label = texts.facts[fact];
		const text = fact === "time" ? texts.duration(value) : fact === "discount" ? `${value}%` : texts.number(value);
		list.append(element("li", "", ...picture ? [icon(picture, label), " "] : [`${label} `], element("b", "", text)));
	}
	return list;
}

/** What the original says about a building in the shop, and the unit that it trains. */
export function introduce({ text, facts, trains, note }: ShopInfo, unit: Kind | null, thumbnail: (kind: Kind) => HTMLElement): Node[] {
	const nodes: Node[] = [];
	if (text) nodes.push(element("p", "", text));
	if (facts.length) nodes.push(factList(facts));
	if (trains && unit) nodes.push(element("p", "", texts.canTrain), element("small", "", unit.name), element("div", "ui-trains", thumbnail(unit), factList(trains.facts)));
	if (note) nodes.push(element("p", "ui-note", note));
	return nodes;
}

/** The white bubble with the details of a card. There is one for all cards of a window, which has to contain it. */
export function createBubble() {
	const bubble = element("div", "ui-bubble");
	bubble.setAttribute("role", "tooltip");
	bubble.hidden = true;
	return {
		bubble,
		hide() { bubble.hidden = true; },
		show(content: readonly Node[], card: HTMLElement, cards: HTMLElement) {
			bubble.replaceChildren(...content);
			bubble.hidden = false;
			const { left, top } = (bubble.offsetParent ?? bubble).getBoundingClientRect(), at = card.getBoundingClientRect(), all = cards.getBoundingClientRect();
			const zoom = bubble.getBoundingClientRect().width / bubble.offsetWidth || 1;	// of .ui on large screens, not part of style.left
			// The middle of the card, but never out of the window.
			const middle = at.left + at.width / 2, half = bubble.offsetWidth * zoom / 2, x = Math.max(all.left + half, Math.min(middle, all.right + 12 - half));
			bubble.style.left = `${(x - left) / zoom}px`;
			bubble.style.setProperty("--arrow", `${(middle - x) / zoom}px`);
			const below = at.top + (INSIDE - bubble.offsetHeight) * zoom < 0;	// no room above
			bubble.classList.toggle("ui-below", below);
			bubble.style.top = `${((below ? at.bottom : at.top) - top) / zoom + (below ? -INSIDE : INSIDE)}px`;
		},
	};
}

/** Shows the values of the card under the mouse, or of the one with the focus. `of` says which kind is on a card. */
export function withBubble(cards: HTMLElement, signal: AbortSignal) {
	const { bubble, show, hide } = createBubble(), kinds = new WeakMap<Element, Kind>();
	const point = (event: Event) => {
		for (let one = event.target instanceof HTMLElement ? event.target : null; one && one !== cards; one = one.parentElement) {
			const kind = kinds.get(one);
			if (kind) return show(tableOf(kind.name, rowsOf(kind)), one, cards);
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
