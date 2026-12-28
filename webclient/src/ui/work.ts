// What a building, a tree or a mine brings, and the villagers who work there.
import { block, button, element, order, setText } from "./dom.ts";
import { openWindow } from "./houses.ts";
import { openForge } from "./forge.ts";
import { openHelpers } from "./helpers.ts";
import { openHours } from "./hours.ts";
import { icon } from "./icons.ts";
import { openMarket } from "./market.ts";
import { openMixer } from "./mixer.ts";
import { openSpellbook } from "./magic.ts";
import { openNest } from "./nest.ts";
import { isMine, nextSecond } from "./part.ts";
import { texts } from "./texts.ts";
import { openUnitStorage } from "./unitStorage.ts";
import type { Part, PartContext } from "./part.ts";
import type { Kind, World } from "../game/types.ts";

/** What it brings, the time until then, and the button for the next step. */
export function productionPart({ game, id, thing, windows, dispatch, signal, orders }: PartContext): Part {
	const { kind } = thing(), { collect } = kind;
	const needs = kind.accepts === "workers" ? texts.needsWorkers : needsInside(game, kind);
	const amount = element("span", "ui-number"), earns = element("p", "ui-earns");
	if (collect) earns.append(texts.earns, " ", icon(collect.resource, texts.resources[collect.resource]), " ", amount);
	const bar = element("span", "ui-fill"), clock = element("div", "ui-time", bar), state = element("p", "ui-ready");
	const gather = order("ui-green", signal, () => dispatch({ type: "collect", id }), texts.collect);
	const choose = button("ui-green", signal, () => {
		if (choose.getAttribute("aria-disabled") !== "true") openHours(windows, id);
	}, texts.selectTime);
	const hire = button("ui-green", signal, () => openHelpers(windows, id), texts.hire);
	return {
		nodes: [earns, clock, state, ...orders ? [gather, choose, hire] : []],
		update() {
			const now = thing(), { ready, activity } = now, mine = isMine(now);
			const rest = ready === null ? null : Math.max(0, ready - game.time());
			const hours = activity?.hours ?? null, helpers = activity?.helpers ?? null;
			const breeds = Array.isArray(kind.accepts) && !collect && kind.window === null && needs === texts.breedHint;	// the young one comes out by itself
			const nobody = breeds || (kind.accepts === "workers" || Array.isArray(kind.accepts)) && !kind.harvest && activity?.inside.length === 0;

			const brings = activity?.amount ?? (nobody ? null : hours?.[0]?.amount) ?? collect?.amount ?? 0;
			setText(amount, texts.number(brings));
			earns.hidden = !collect;
			clock.hidden = rest === null;
			gather.hidden = rest === null || !mine;
			gather.disabled = rest !== 0;
			choose.hidden = !hours || rest !== null || !mine;
			block(choose, nobody ? needs : null);
			hire.hidden = !helpers || !mine;

			let text = "";
			if (rest !== null) text = rest > 0 ? texts.readyIn(texts.duration(rest)) : texts.ready;
			else if (helpers) text = texts.helpersHired(texts.number(helpers.hired), texts.number(helpers.names.length));
			else if (orders && kind.harvest) text = texts.harvestHint;
			else if (orders && mine && nobody) text = needs;
			setText(state, text);
			state.hidden = !text;
			if (rest === null) return;
			const all = activity?.started != null ? ready! - activity.started : collect?.seconds ?? 0;
			bar.style.clipPath = `inset(0 ${(rest / Math.max(all, rest, 1) * 100).toFixed(1)}% 0 0)`;
			if (rest > 0) return nextSecond(rest);
		},
	};
}

/** Who has to go inside. A list is for animals, except in the fortress and the mixer. */
function needsInside(game: World, { accepts, collect, window }: Kind) {
	if (!Array.isArray(accepts) || window) return texts.needsUnits;
	if (collect) return texts.needsAnimals;
	return accepts.some(id => game.kind(id)?.animal === false) ? texts.needsUnits : texts.breedHint;
}

/** The places in a building: a click on somebody lets them out, a click on an empty place calls a villager. */
export function placesPart({ game, id, thing, windows, dispatch, signal, orders }: PartContext): Part {
	const { kind } = thing(), workers = kind.accepts === "workers";
	const empty = workers ? texts.callWorker : needsInside(game, kind);
	const list = element("ul", "ui-places"), capacity = element("p", "ui-capacity");
	const places: { readonly button: HTMLButtonElement; readonly show: (unit: number | null) => void }[] = [];

	function create() {
		let shown: number | null | undefined;
		const place = order("ui-place", signal, () => {
			if (shown != null) dispatch({ type: "leave", id, kind: shown });
			else if (workers) dispatch({ type: "callWorker", id });
		});
		list.append(element("li", "", place));
		return {
			button: place,
			show(unit: number | null) {
				if (unit === shown) return;
				shown = unit;
				const inside = unit === null ? null : game.kind(unit);
				place.classList.toggle("ui-taken", unit !== null);
				place.replaceChildren(unit === null ? icon("place") : inside ? windows.thumbnail(inside) : icon("unit"));
				const label = unit !== null ? texts.sendOut(inside?.name ?? texts.unknownValue) : empty;
				place.setAttribute("aria-label", label);
				place.dataset.tip = label;
			},
		};
	}
	return {
		nodes: [element("div", "ui-inside", list, capacity)],
		update() {
			const now = thing(), { activity } = now;
			const size = activity?.capacity ?? 0, inside = activity?.inside ?? [];
			list.parentElement!.hidden = !size;
			while (places.length < size) places.push(create());
			while (places.length > size) places.pop()!.button.parentElement!.remove();
			places.forEach((place, i) => {
				place.show(inside[i] ?? null);
				place.button.disabled = !orders;
			});
			setText(capacity, texts.capacity(texts.number(inside.length), texts.number(size)));
		},
	};
}

/** EP_SelfCustomActionBuilding.initDictionary: the word is in the picture. Others have a plain button. */
const ENTRANCES: { readonly [K in NonNullable<Kind["window"]>]?: string } = {
	market: "market", allies: "market", themes: "weather", time: "timemachine", recruits: "allies", table: "allies", wonder: "allies", knights: "allies",
	spellbook: "magic", islands: "harbour", graveyard: "graveyard", altar: "graveyard", fallen: "graveyard", unitStorage: "warehouse", mixer: "soulmixer",
	dragons: "dragonnest", monsters: "dragonnest", temple: "dragonnest", riders: "dragonnest", taming: "dragonnest",
};
const entrances = import.meta.glob<string>("./original/open-*.webp", { eager: true, import: "default", query: "?url" });

/** The building has a window of its own. */
export function windowPart({ game, id, thing, windows, signal }: PartContext): Part {
	const { window, name } = thing().kind;
	const open = button("ui-green", signal, () => {
		if (open.getAttribute("aria-disabled") === "true") return;
		switch (window) {
			case "market": openMarket(windows); break;
			case "unitStorage": openUnitStorage(windows); break;
			case "forge": openForge(windows); break;
			case "spellbook": openSpellbook(windows); break;
			case "mixer": openMixer(windows, id); break;
			case "dragons": case "monsters": openNest(windows, window); break;
			case "islands": windows.links.islands(); break;
			case null: break;
			default: openWindow(windows, window);
		}
	}, texts.open);
	const entrance = window && ENTRANCES[window], address = entrance && entrances[`./original/open-${entrance}.webp`];
	if (address) {
		const picture = element("img");
		picture.src = address;
		picture.alt = "";
		picture.draggable = false;
		open.className = "ui-entrance";
		open.replaceChildren(picture, element("span", "ui-hidden", texts.open));
	}
	const state = element("p", "ui-ready");
	/** null until all helpers are hired */
	function inside(): unknown {
		const { status } = game;
		switch (window) {
			case "mixer": return thing().activity?.helpers ? null : thing().activity;
			case "spellbook": return game.status.magic;
			case null: return null;
			case "islands": return true;
			case "market": case "unitStorage": case "forge": case "dragons": case "monsters": return status[window];
			default: return status.houses[window];
		}
	}
	return {
		nodes: [state, open],
		update() {
			open.hidden = window !== "forge" && !isMine(thing());
			block(open, inside() ? null : texts.helpersHint(name));
			const training = window === "mixer" ? thing().activity?.training : null, nest = window === "dragons" || window === "monsters" ? game.status[window] : null;
			const ready = training?.ready ?? (nest?.activate || nest?.kind == null ? null : nest.ready);
			const rest = ready === null ? 0 : Math.max(0, ready - game.time());
			setText(state, rest > 0 ? `${texts.finishesIn}: ${texts.duration(rest)}` : "");
			state.hidden = rest <= 0;
			if (rest > 0) return nextSecond(rest);
		},
	};
}
