// What a building, a tree or a mine brings, and the villagers who work there.
import { block, button, element, order, setText } from "./dom.ts";
import { openHelpers } from "./helpers.ts";
import { openHours } from "./hours.ts";
import { icon } from "./icons.ts";
import { openMarket } from "./market.ts";
import { isMine, nextSecond } from "./part.ts";
import { texts } from "./texts.ts";
import { openUnitStorage } from "./unitStorage.ts";
import type { Part, PartContext } from "./part.ts";

/** What it brings, the time until then, and the button for the next step. */
export function productionPart({ game, id, thing, windows, dispatch, signal, orders }: PartContext): Part {
	const { kind } = thing(), { collect } = kind;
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
			const nobody = kind.accepts === "workers" && !kind.harvest && activity?.inside.length === 0;

			const brings = activity?.amount ?? (nobody ? null : hours?.[0]?.amount) ?? collect?.amount ?? 0;
			setText(amount, texts.number(brings));
			earns.hidden = !collect;
			clock.hidden = rest === null;
			gather.hidden = rest === null || !mine;
			gather.disabled = rest !== 0;
			choose.hidden = !hours || rest !== null || !mine;
			block(choose, nobody ? texts.needsWorkers : null);
			hire.hidden = !helpers || !mine;

			let text = "";
			if (rest !== null) text = rest > 0 ? texts.readyIn(texts.duration(rest)) : texts.ready;
			else if (helpers) text = texts.helpersHired(texts.number(helpers.hired), texts.number(helpers.names.length));
			else if (orders && kind.harvest) text = texts.harvestHint;
			else if (orders && mine && nobody) text = texts.needsWorkers;
			setText(state, text);
			state.hidden = !text;
			if (rest === null) return;
			// How long it takes in all is only known from the choice with the same result.
			const all = hours?.find(one => one.amount === activity?.amount)?.seconds ?? collect?.seconds ?? 0;
			bar.style.clipPath = `inset(0 ${(rest / Math.max(all, rest, 1) * 100).toFixed(1)}% 0 0)`;
			if (rest > 0) return nextSecond(rest);
		},
	};
}

/** The places in a building: a click on somebody lets them out, a click on an empty place calls a villager. */
export function placesPart({ game, id, thing, windows, dispatch, signal, orders }: PartContext): Part {
	const { kind } = thing(), workers = kind.accepts === "workers";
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
				const label = unit !== null ? texts.sendOut(inside?.name ?? texts.unknownValue) : workers ? texts.callWorker : texts.needsUnits;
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

/** The building has a window of its own. */
export function windowPart({ game, thing, windows, signal }: PartContext): Part {
	const { window, name } = thing().kind;
	const open = button("ui-green", signal, () => {
		if (open.getAttribute("aria-disabled") === "true") return;
		if (window === "market") openMarket(windows);
		else openUnitStorage(windows);
	}, texts.open);
	return {
		nodes: [open],
		update() {
			open.hidden = !isMine(thing());
			// It is closed until all helpers are hired.
			block(open, (window === "market" ? game.status.market : game.status.unitStorage) ? null : texts.helpersHint(name));
		},
	};
}
