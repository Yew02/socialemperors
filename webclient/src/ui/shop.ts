// The window with everything that can be built.
import type { Dialogs } from "./dialog.ts";
import { arrowKeys, button, element, setText } from "./dom.ts";
import { icon } from "./icons.ts";
import { zhTW as texts } from "./texts.ts";
import type { Thumbnail } from "./thumbnail.ts";
import type { CatalogEntry, Status } from "../game/types.ts";

type Category = CatalogEntry["category"];
const CATEGORIES: readonly Category[] = ["houses", "resources", "village", "army", "defense", "decorations", "other"];

/** Why it can not be bought now, null: it can. */
export function obstacle({ price, level, left }: CatalogEntry, status: Status): string | null {
	if (left !== null && left <= 0) return texts.limitReached;
	if (status.level < level) return texts.needsLevel(texts.number(level));
	const missing = price.amount - status.resources[price.resource];
	return missing > 0 ? texts.needsMore(texts.number(missing), texts.resources[price.resource]) : null;
}

export function createShop(
	thumbnail: Thumbnail, dialogs: Dialogs, load: () => Promise<readonly CatalogEntry[]>,
	status: () => Status | undefined, onChoose: (entry: CatalogEntry) => void,
) {
	let category: Category = "houses";	// opened again with the same one
	let close: (() => void) | null = null;
	let updates: (() => void)[] = [];	// of the visible cards

	function card(entry: CatalogEntry, signal: AbortSignal) {
		const { kind, price, level, left } = entry;
		const reason = element("span", "ui-reason");
		const cost = element("span", "ui-price", icon(price.resource, texts.resources[price.resource]), price.amount > 0 ? texts.number(price.amount) : texts.free);
		const details = element("span", "ui-details",
			element("span", "", texts.size(kind.width, kind.height)),
			element("span", "", texts.level(texts.number(level))));
		if (left !== null && left > 0) details.append(element("span", "", texts.left(texts.number(left))));
		const result = button("ui-card", signal, () => {
			close?.();
			onChoose(entry);
		}, thumbnail(kind), element("span", "ui-name", kind.name), cost, details, reason);
		updates.push(() => {
			const now = status(), problem = now ? obstacle(entry, now) : null;
			result.disabled = problem !== null;
			setText(reason, problem ?? "");
		});
		return result;
	}

	function shelves(entries: readonly CatalogEntry[], signal: AbortSignal): Node[] {
		const groups = CATEGORIES
			.map(name => ({ name, entries: entries.filter(entry => entry.category === name) }))
			.filter(group => group.entries.length > 0);
		if (!groups.length) return [element("p", "ui-empty", texts.catalogEmpty)];

		const panel = element("div", "ui-cards");
		panel.id = "ui-shop-cards";
		panel.setAttribute("role", "tabpanel");
		const tabs = groups.map(group => {
			const tab = button("ui-tab", signal, () => show(group.name), texts.categories[group.name]);
			tab.id = `ui-tab-${group.name}`;
			tab.setAttribute("role", "tab");
			tab.setAttribute("aria-controls", panel.id);
			return tab;
		});
		const bar = element("div", "ui-tabs", ...tabs);
		bar.setAttribute("role", "tablist");
		arrowKeys(bar, signal, () => tabs, tab => tab.click());

		let cards = new AbortController();
		signal.addEventListener("abort", () => cards.abort(), { once: true });
		function show(name: Category) {
			category = name;
			groups.forEach((group, i) => {
				const active = group.name === name;
				tabs[i]!.setAttribute("aria-selected", String(active));
				tabs[i]!.tabIndex = active ? 0 : -1;
			});
			panel.setAttribute("aria-labelledby", `ui-tab-${name}`);
			cards.abort();
			cards = new AbortController();
			updates = [];
			panel.replaceChildren(...groups.find(group => group.name === name)!.entries.map(entry => card(entry, cards.signal)));
			panel.scrollTop = 0;
			update();
		}
		show(groups.some(group => group.name === category) ? category : groups[0]!.name);
		return [bar, panel];
	}

	function update() {
		for (const one of updates) one();
	}

	return {
		open() {
			close = dialogs.open({
				title: texts.build,
				className: "ui-shop",
				content(signal) {
					const box = element("div", "ui-shelves");
					box.setAttribute("aria-live", "polite");
					const fill = async () => {
						const hadFocus = box.contains(document.activeElement);
						box.replaceChildren(element("p", "ui-empty", texts.catalogLoading));
						if (hadFocus) box.closest<HTMLElement>(".ui-dialog")?.focus();	// the button is gone
						try {
							const entries = await load();
							if (signal.aborted) return;
							box.removeAttribute("aria-live");	// nobody wants to hear all cards
							const dialog = box.closest(".ui-dialog"), waiting = document.activeElement === dialog;
							box.replaceChildren(...shelves(entries, signal));
							if (waiting) box.querySelector<HTMLElement>("[aria-selected=true]")?.focus();
						} catch (error) {
							if (signal.aborted) return;
							console.error(error);
							box.replaceChildren(element("div", "ui-empty", element("p", "", texts.catalogError), button("ui-main", signal, fill, texts.retry)));
						}
					};
					void fill();
					return { nodes: [box] };
				},
				onClose: () => { close = null; updates = []; },
			});
		},
		/** After the resources or the level changed. */
		update,
		close: () => close?.(),
	};
}
