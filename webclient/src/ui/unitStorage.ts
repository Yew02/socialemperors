// The units in the building that stores them, PopupUnitWarehouseMC of the original.
import { block, element, order, quick, setText } from "./dom.ts";
import { withBubble } from "./facts.ts";
import { texts } from "./texts.ts";
import { price, tooExpensive } from "./windows.ts";
import type { Windows } from "./windows.ts";

export function openUnitStorage(windows: Windows) {
	if (!windows.world()?.status.unitStorage) return;
	windows.open({
		title: texts.unitStorage,
		className: "ui-plated ui-units",
		content(signal) {
			const list = element("ul", "ui-grid"), used = element("span", "ui-number"), free = element("span", "ui-number"), info = withBubble(list, signal);
			const empty = element("p", "ui-empty-line", texts.unitStorageEmpty);
			const cards = new Map<number, { readonly card: HTMLElement; readonly count: HTMLElement }>();
			const cost = element("span");
			let asked = "";
			const enlarge = order("ui-blue", signal, () => windows.dispatch({ type: "enlargeStorage" }), `${texts.enlarge} `, cost);
			return {
				nodes: [
					element("p", "", texts.unitStorageHint), empty, list, info.bubble,
					element("dl", "ui-foot", element("dt", "", texts.slotsUsed), element("dd", "", used), element("dt", "", texts.slotsEmpty), element("dd", "", free)), enlarge,
				],
				update() {
					const world = windows.world(), storage = world?.status.unitStorage;
					if (!world || !storage) return false;
					enlarge.hidden = !storage.enlarge || world.status.readOnly;
					if (storage.enlarge) {
						const key = JSON.stringify(storage.enlarge);
						if (key !== asked) cost.replaceChildren(price(storage.enlarge));
						asked = key;
						block(enlarge, tooExpensive(world, [storage.enlarge]));
					}
					const focused = list.contains(document.activeElement);
					let sum = 0;
					for (const { kind: id, count } of storage.units) {
						sum += count;
						const kind = world.kind(id);
						if (!kind) continue;
						let made = cards.get(id);
						if (!made) {
							const number = element("span", "ui-count");
							const use = quick("ui-blue", signal, () => windows.dispatch({ type: "takeUnit", kind: id }), texts.useUnit);
							use.setAttribute("aria-label", `${texts.useUnit}: ${kind.name}`);
							const card = info.of(kind, element("li", "", element("span", "ui-unit-name", kind.name), element("div", "ui-unit", windows.thumbnail(kind), number), use));
							cards.set(id, made = { card, count: number });
							list.append(card);
						}
						setText(made.count, `×${texts.number(count)}`);
					}
					for (const [id, { card }] of cards) if (!storage.units.some(({ kind }) => kind === id)) {
						card.remove();
						cards.delete(id);
					}
					if (focused && !list.contains(document.activeElement)) (list.querySelector("button") ?? list.closest<HTMLElement>(".ui-dialog"))?.focus();
					empty.hidden = sum > 0;
					setText(used, texts.number(sum));
					setText(free, texts.number(Math.max(0, storage.capacity - sum)));
				},
			};
		},
	});
}
