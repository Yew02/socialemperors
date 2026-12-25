// Which unit goes into the mixer: PopupGenericUnitSelector of the original, a small paper over the window.
import { button, element, setText } from "./dom.ts";
import { withBubble } from "./facts.ts";
import { texts } from "./texts.ts";
import type { Windows } from "./windows.ts";
import type { Kind } from "../game/types.ts";

const PAGE = 8;	// 2 rows of 4

/** Every kind of the own units on the map that fits, with their number: IsoEngine.getCurrentArmy */
export function armyFor(windows: Windows, accepts: Kind["accepts"]): readonly { readonly kind: Kind; readonly count: number }[] {
	const counts = new Map<number, { readonly kind: Kind; count: number }>();
	for (const { kind, own, summoned } of windows.world()?.things.values() ?? []) {
		if (!own || summoned || !kind.unit || !Array.isArray(accepts) || !accepts.includes(kind.id)) continue;
		const found = counts.get(kind.id);
		if (found) found.count++;
		else counts.set(kind.id, { kind, count: 1 });
	}
	return [...counts.values()];
}

export function createSoulChooser(windows: Windows, signal: AbortSignal, accepts: () => Kind["accepts"], onChoose: (kind: number) => void) {
	const list = element("ul", "ui-souls-list"), info = withBubble(list, signal), empty = element("p", "ui-empty-line", texts.noUnits);
	let page = 0, shown = "", opener: HTMLElement | null = null;
	const turn = (by: number) => { page += by; update(); };
	const previous = button("ui-arrow", signal, () => turn(-1)), next = button("ui-arrow ui-next", signal, () => turn(1));
	previous.setAttribute("aria-label", texts.previous);
	next.setAttribute("aria-label", texts.next);
	const close = button("ui-close", signal, hide);
	close.setAttribute("aria-label", texts.close);
	const paper = element("div", "ui-soul-paper", previous, list, empty, next, close, info.bubble), box = element("div", "ui-soul-chooser", paper);
	paper.setAttribute("role", "dialog");
	paper.setAttribute("aria-label", texts.selectSoul);
	paper.tabIndex = -1;
	box.hidden = true;
	box.addEventListener("click", event => { if (event.target === box) hide(); }, { signal });

	/** Whether it was open */
	function hide(): boolean {
		if (box.hidden) return false;
		box.hidden = true;
		info.hide();
		opener?.focus();
		return true;
	}

	function update() {
		if (box.hidden) return;
		const army = armyFor(windows, accepts()), pages = Math.max(1, Math.ceil(army.length / PAGE));
		page = Math.min(Math.max(page, 0), pages - 1);
		previous.hidden = next.hidden = pages === 1;
		previous.disabled = page === 0;
		next.disabled = page === pages - 1;
		empty.hidden = army.length > 0;
		const now = army.slice(page * PAGE, (page + 1) * PAGE), key = now.map(({ kind, count }) => `${kind.id}x${count}`).join();
		if (key === shown) return;
		shown = key;
		info.hide();
		const focused = list.contains(document.activeElement);
		list.replaceChildren(...now.map(({ kind, count }) => {
			const number = element("span", "ui-count");
			setText(number, `x${texts.number(count)}`);
			const cell = button("ui-soul-cell", signal, () => {
				hide();
				onChoose(kind.id);
			}, windows.thumbnail(kind), number);
			cell.setAttribute("aria-label", `${kind.name} ×${texts.number(count)}`);
			return element("li", "", info.of(kind, cell));
		}));
		if (focused) (list.querySelector("button") ?? paper).focus();
	}

	return {
		box, hide, update,
		open(by: HTMLElement) {
			opener = by;
			page = 0;
			shown = "";
			box.hidden = false;
			update();
			(list.querySelector("button") ?? paper).focus();
		},
	};
}
