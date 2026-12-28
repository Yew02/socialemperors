// Graveyard, altar and graveyard of the heroes, time machine and weather machine: PopupGraveyard, PopupHeroes, PopupResurrectHeroes,
// PopupSelectTime and PopupWeather of the original.
import { button, element } from "./dom.ts";
import { rowsOf } from "./facts.ts";
import { openDragons } from "./dragons.ts";
import { openFriends } from "./friends.ts";
import { openHouse } from "./house.ts";
import type { Tools } from "./house.ts";
import { largeIcon } from "./icons.ts";
import { texts } from "./texts.ts";
import { price } from "./windows.ts";
import type { Windows } from "./windows.ts";
import type { Houses, Kind, Price } from "../game/types.ts";

const HEROES = 4;	// on a page
const THEMES: Readonly<Record<string, string>> = { grass: "CESPED.jpg", desert: "DESIERTO.jpg", ice: "NIEVE.jpg", mineral: "MINERAL.jpg", jungle: "SELVA.jpg", clouds: "nubes.jpg" };
const clocks = import.meta.glob<string>("./original/time-?.webp", { eager: true, import: "default" });
const text = texts.house;

/** Arrows for the pages of a list */
export function pages(tools: Tools, count: number, page: number, onTurn: (page: number) => void): readonly HTMLElement[] {
	if (count < 2) return [];
	return ([[-1, "ui-arrow", texts.previous], [1, "ui-arrow ui-next", texts.next]] as const).map(([step, className, label]) => {
		const arrow = button(className, tools.signal, () => { onTurn(page + step); tools.redraw(); });
		arrow.setAttribute("aria-label", label);
		arrow.disabled = page + step < 0 || page + step >= count;
		return arrow;
	});
}

function openGraveyard(windows: Windows) {
	openHouse(windows, {
		title: text.graveyard, className: "ui-graves", find: world => world.status.houses.graveyard,
		draw({ potions, more, units }, tools) {
			return [
				units.length ? element("ul", "ui-grid", ...units.map(({ kind, count, potions: needed }) => element("li", "ui-grave",
					element("strong", "", tools.name(kind)), tools.unit(kind), element("b", "ui-house-count", `x${texts.number(count)}`), element("small", "", text.resurrect),
					tools.order(texts.number(needed), "revive", kind, { reason: potions < needed ? texts.missingResource(texts.rewards.potions) : null, className: "ui-blue ui-potion" }))))
					: element("p", "ui-empty-line", text.noDead),
				element("div", "ui-foot", `${text.potions}:`, element("b", "ui-potions", texts.number(potions)), largeIcon("potions", ""),
					tools.order(`${text.buy} ${texts.number(more.amount)}`, "buyPotions", 0, { price: more.price, className: "ui-brown" })),
			];
		},
	});
}

type Hero = { readonly kind: number; readonly price: Price };

function openHeroes<T extends Hero>(windows: Windows, title: string, footer: string, find: (houses: Houses) => readonly T[] | undefined, below: (hero: T, tools: Tools) => readonly Node[]) {
	let page = 0;
	openHouse(windows, {
		title, className: "ui-heroes", find: world => find(world.status.houses),
		draw(heroes, tools) {
			const count = Math.ceil(heroes.length / HEROES);
			return [
				element("ul", "ui-hero-list", ...heroes.slice(page * HEROES, (page + 1) * HEROES).map(hero => {
					const kind = tools.world.kind(hero.kind);
					return element("li", "", kind ? portrait(windows, kind) : "", element("strong", "", tools.name(hero.kind)), ...below(hero, tools));
				})),
				...pages(tools, count, page, next => { page = next; }),
				element("p", "ui-house-end", footer),
			];
		},
	});
}

/** With its values under the mouse */
function portrait(windows: Windows, kind: Kind) {
	const values = element("dl", "ui-hero-values", ...rowsOf(kind).flatMap(([label, ...value]) => [element("dt", "", label), element("dd", "", ...value)]));
	const box = element("div", "ui-hero", windows.picture(`${kind.image}_altar.png`, "ui-hero-picture", () => windows.thumbnail(kind)), values);
	box.tabIndex = 0;
	return box;
}

function openAltar(windows: Windows) {
	openHeroes(windows, text.altar, text.altarText, houses => houses.altar, ({ kind, text: about, level, price }, tools) => [
		element("p", "ui-hero-text", about),
		tools.world.status.level < level ? element("span", "ui-reason", texts.needsLevel(texts.number(level))) : tools.order(text.getHero, "summon", kind, { price }),
	]);
}

function openFallen(windows: Windows) {
	openHeroes(windows, text.fallen, text.fallenText, houses => houses.fallen, ({ kind, count, price }, tools) => [
		element("b", "ui-house-count", `x${texts.number(count)}`), tools.order(text.resurrect, "reviveHero", kind, { price, reason: count ? null : text.noDead })]);
}

function openTime(windows: Windows) {
	openHouse(windows, {
		title: text.time, className: "ui-times", find: world => world.status.houses.time,
		draw: (packets, tools) => [element("p", "", text.timeText), element("ul", "ui-grid", ...packets.map(({ seconds, price, owned }, i) => {
			const picture = element("img");
			picture.src = clocks[`./original/time-${i + 1}.webp`] ?? "";
			picture.alt = "";
			return element("li", "ui-house-card ui-packet", element("strong", "ui-plaque", texts.forwards(texts.duration(seconds))), picture,
				element("span", "", text.cost), tools.order(text.buy, "buyTime", i, { price }),
				element("span", "", `${text.youHave} `, element("b", "", texts.number(owned))), tools.order(text.use, "useTime", i, { reason: owned ? null : texts.refusals.notFound }));
		}))],
	});
}

function openThemes(windows: Windows) {
	openHouse(windows, {
		title: text.themes, className: "ui-themes", find: world => world.status.houses.themes,
		draw: ({ current, list }, tools) => [element("ul", "ui-grid", ...list.map(({ id, name, terrain, price }) => element("li", "ui-house-card ui-theme",
			element("strong", "ui-plaque", name), windows.picture(THEMES[terrain] ?? null, "ui-theme-picture"),
			id === current ? element("span", "ui-chosen", text.chosen) : tools.order(price ? text.unlock : text.apply, "theme", id, { price }))))],
	});
}

/** The original has no window, a unit walks into the altar there and is gone. */
function openSacrifice(windows: Windows) {
	openHouse(windows, {
		title: text.sacrificeAltar, className: "ui-graves", find: world => world.status.houses.sacrifice,
		draw: (victims, tools) => [element("p", "", text.sacrificeText), victims.length ? element("ul", "ui-grid", ...victims.map(({ kind, count, reward }) => element("li", "ui-grave",
			element("strong", "", tools.name(kind)), tools.unit(kind), element("b", "ui-house-count", `x${texts.number(count)}`), element("small", "", text.sacrificeGives, " ", price(reward)),
			tools.order(text.sacrifice, "sacrifice", kind, { ask: [text.sacrifice, texts.sureToSacrifice(tools.name(kind))] })))) : element("p", "ui-empty-line", text.noVictims)],
	});
}

/** The window of a building by the name in Kind.window */
export function openWindow(windows: Windows, name: keyof Houses) {
	switch (name) {
		case "graveyard": return openGraveyard(windows);
		case "altar": return openAltar(windows);
		case "fallen": return openFallen(windows);
		case "time": return openTime(windows);
		case "themes": return openThemes(windows);
		case "sacrifice": return openSacrifice(windows);
		case "riders": case "taming": case "temple": return openDragons(windows, name);
		default: return openFriends(windows, name);
	}
}
