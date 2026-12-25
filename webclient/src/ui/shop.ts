// The window with everything that can be built, arranged like the store of the original.
import { arrowKeys, button, element, setText } from "./dom.ts";
import { icon } from "./icons.ts";
import type { Icon } from "./icons.ts";
import { RESOURCES } from "./resources.ts";
import { texts } from "./texts.ts";
import type { Windows } from "./windows.ts";
import type { CatalogEntry, Kind, Status, Stored } from "../game/types.ts";

type Category = CatalogEntry["category"];
interface Shelf { readonly picture: Icon; readonly name: string; readonly categories: readonly Category[]; readonly storage?: boolean }

const SHELVES: readonly Shelf[] = [
	{ picture: "buildings", name: texts.buildings, categories: ["houses", "resources", "village"] },
	{ picture: "decorations", name: texts.categories.decorations, categories: ["decorations"] },
	{ picture: "defense", name: texts.categories.defense, categories: ["defense"] },
	{ picture: "army", name: texts.categories.army, categories: ["army"] },
	{ picture: "wonders", name: texts.categories.other, categories: ["other"] },
	{ picture: "storage", name: texts.storage, categories: [], storage: true },
];

const COLUMN = 142;	// a card and the gap, see shop.css

/** Why it can not be bought now, null: it can. */
export function obstacle({ price, level, left }: CatalogEntry, status: Status): string | null {
	if (left !== null && left <= 0) return texts.limitReached;
	if (status.level < level) return texts.needsLevel(texts.number(level));
	return price.amount > status.resources[price.resource] ? texts.needsMore(texts.resources[price.resource]) : null;
}

/** The bubble with the details of a card, there is only one. */
function createBubble() {
	const bubble = element("div", "ui-bubble");
	bubble.id = "ui-shop-bubble";
	bubble.setAttribute("role", "tooltip");
	bubble.hidden = true;
	return {
		bubble,
		hide() { bubble.hidden = true; },
		show(kind: Kind, left: number | null, card: HTMLElement, cards: HTMLElement) {
			const rows: [string, ...(Node | string)[]][] = [];
			const { collect } = kind;
			if (collect) {
				rows.push([texts.earns, texts.number(collect.amount), " ", icon(collect.resource, texts.resources[collect.resource])]);
				rows.push([texts.timer, texts.duration(collect.seconds)]);
			}
			rows.push([texts.life, texts.number(kind.life)]);
			if (kind.attack > 0) rows.push([texts.attack, texts.number(kind.attack), " ", icon("attack")]);
			rows.push([texts.sizeLabel, texts.size(kind.width, kind.height)]);
			if (left !== null) rows.push([texts.leftLabel, texts.number(Math.max(0, left))]);
			bubble.replaceChildren(element("strong", "", kind.name),
				element("dl", "", ...rows.flatMap(([label, ...value]) => [element("dt", "", label), element("dd", "", ...value)])));
			bubble.hidden = false;
			// The middle of the card, but never out of the window.
			const middle = cards.offsetLeft + card.offsetLeft - cards.scrollLeft + card.offsetWidth / 2, half = bubble.offsetWidth / 2;
			const x = Math.max(half, Math.min(middle, cards.offsetLeft + cards.offsetWidth + 12 - half));
			bubble.style.left = `${x}px`;
			bubble.style.setProperty("--arrow", `${middle - x}px`);
			bubble.style.top = `${cards.offsetTop + card.offsetTop - cards.scrollTop + 26}px`;
		},
	};
}

export function createShop(
	windows: Windows, load: () => Promise<readonly CatalogEntry[]>, onChoose: (entry: CatalogEntry) => void,
) {
	const { thumbnail, dispatch } = windows;
	const status = () => windows.world()?.status;
	// opened again with the same ones
	let shelf = SHELVES[0]!;
	let category: Category | null = null;	// null: all of the shelf
	let close: (() => void) | null = null;
	let updates: (() => void)[] = [];	// of the visible cards

	function card(entry: CatalogEntry, signal: AbortSignal) {
		const { kind, price } = entry;
		const reason = element("span", "ui-reason");
		const result = button("ui-card", signal, () => {
			if (result.getAttribute("aria-disabled") === "true") return;	// can still get the focus, for the details
			close?.();
			onChoose(entry);
		},
		element("span", "ui-name", kind.name), thumbnail(kind), reason,
		element("span", "ui-price", element("small", "", texts.cost), " ",
			element("span", "ui-number", price.amount > 0 ? texts.number(price.amount) : texts.free), " ", icon(price.resource, texts.resources[price.resource])));
		result.setAttribute("aria-describedby", "ui-shop-bubble");
		if (kind.name.length > 13) result.classList.add("ui-long");
		updates.push(() => {
			const now = status(), problem = now ? obstacle(entry, now) : null;
			result.setAttribute("aria-disabled", String(problem !== null));
			setText(reason, problem ?? "");
		});
		return result;
	}

	/** Something in the storage: it can be placed again or sold. */
	function stock({ kind: id, count, sell }: Stored, kind: Kind, signal: AbortSignal) {
		const place = button("ui-blue", signal, () => {
			close?.();
			dispatch({ type: "startBuilding", kind, stored: true });
		}, texts.place);
		place.setAttribute("aria-label", `${texts.place}: ${kind.name}`);
		const nodes: Node[] = [element("span", "ui-name", kind.name), thumbnail(kind), element("span", "ui-count", `×${texts.number(count)}`), place];
		if (sell) {
			const away = button("ui-plaque", signal, () => {
				const { amount, resource } = sell;
				windows.ask(amount > 0 ? texts.sellQuestion(texts.number(amount), texts.resources[resource]) : texts.sellNothing, kind.name,
					() => dispatch({ type: "sellStored", kind: id }),
					{ onClose: () => queueMicrotask(open) });	// back to the storage, when the question is gone
			}, texts.sell);
			away.setAttribute("aria-label", `${texts.sell}: ${kind.name}`);
			nodes.push(away);
		}
		const result = element("div", "ui-card ui-stock", ...nodes);
		if (kind.name.length > 13) result.classList.add("ui-long");
		return result;
	}

	function wallet() {
		const numbers = RESOURCES.map(resource => ({ resource, value: element("span", "ui-number") }));
		const list = element("ul", "ui-wallet", ...numbers.map(({ resource, value }) => element("li", "", icon(resource, texts.resources[resource]), " ", value)));
		const update = () => {
			const now = status();
			if (now) for (const { resource, value } of numbers) setText(value, texts.number(now.resources[resource]));
		};
		return { list, update };
	}

	function shelves(entries: readonly CatalogEntry[], signal: AbortSignal): Node[] {
		const stored = () => status()?.storage ?? [];
		const present = SHELVES.filter(({ categories, storage }) => storage ? entries.length || stored().length : entries.some(entry => categories.includes(entry.category)));
		if (!present.length) return [element("p", "ui-empty", texts.catalogEmpty)];

		const cards = element("div", "ui-cards"), { bubble, show: showBubble, hide: hideBubble } = createBubble();
		cards.id = "ui-shop-cards";
		cards.setAttribute("role", "tabpanel");
		const tabs = present.map(one => {
			const tab = button("ui-tab", signal, () => { category = null; show(one); }, icon(one.picture), element("span", "ui-word", one.name));
			tab.id = `ui-tab-${one.picture}`;
			tab.setAttribute("role", "tab");
			tab.setAttribute("aria-controls", cards.id);
			return tab;
		});
		const bar = element("div", "ui-tabs", ...tabs), pills = element("div", "ui-pills");
		bar.setAttribute("role", "tablist");
		arrowKeys(bar, signal, () => tabs, tab => tab.click());

		const turn = (pages: number) => { cards.scrollLeft += pages * COLUMN * Math.max(1, Math.floor(cards.clientWidth / COLUMN)); };
		const previous = button("ui-arrow", signal, () => turn(-1)), next = button("ui-arrow ui-next", signal, () => turn(1));
		previous.setAttribute("aria-label", texts.previous);
		next.setAttribute("aria-label", texts.next);
		const updateArrows = () => {
			previous.disabled = cards.scrollLeft <= 1;
			next.disabled = cards.scrollLeft + cards.clientWidth >= cards.scrollWidth - 1;
		};
		cards.addEventListener("scroll", () => { updateArrows(); hideBubble(); }, { signal, passive: true });
		window.addEventListener("resize", updateArrows, { signal });
		cards.addEventListener("wheel", event => {	// a mouse only has a wheel for up and down
			if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) cards.scrollBy({ left: event.deltaY, behavior: "instant" });
		}, { signal, passive: true });

		const details = new Map<Element, Pick<CatalogEntry, "kind" | "left">>();
		const point = (event: Event) => {
			const target = event.target instanceof Element ? event.target.closest<HTMLElement>(".ui-card") : null;
			const entry = target && details.get(target);
			if (entry) showBubble(entry.kind, entry.left, target, cards);
			else hideBubble();
		};
		for (const type of ["pointerover", "focusin"]) cards.addEventListener(type, point, { signal });
		for (const type of ["pointerleave", "focusout"]) cards.addEventListener(type, hideBubble, { signal });

		let listeners = new AbortController();
		signal.addEventListener("abort", () => listeners.abort(), { once: true });
		function show(one: Shelf) {
			shelf = one;
			listeners.abort();
			listeners = new AbortController();
			tabs.forEach((tab, i) => {
				const active = present[i] === one;
				tab.setAttribute("aria-selected", String(active));
				tab.tabIndex = active ? 0 : -1;
			});
			cards.setAttribute("aria-labelledby", `ui-tab-${one.picture}`);

			const choices = one.categories.filter(name => entries.some(entry => entry.category === name));
			if (category && !choices.includes(category)) category = null;
			const again = pills.contains(document.activeElement);
			pills.replaceChildren(...choices.length > 1 ? [null, ...choices].map(name => {
				const pill = button("ui-pill", listeners.signal, () => { category = name; show(one); }, name ? texts.categories[name] : texts.all);
				pill.setAttribute("aria-pressed", String(name === category));
				return pill;
			}) : []);
			if (again) pills.querySelector<HTMLElement>("[aria-pressed=true]")?.focus();

			updates = [];
			details.clear();
			cards.scrollLeft = 0;
			hideBubble();
			if (one.storage) {
				let shown = "";
				updates.push(() => {
					const key = JSON.stringify(stored());
					if (key === shown) return;
					shown = key;
					const focused = cards.contains(document.activeElement);
					details.clear();
					cards.replaceChildren(...stored().flatMap(one => {
						const kind = windows.world()?.kind(one.kind);
						if (!kind || one.count <= 0) return [];
						const made = stock(one, kind, listeners.signal);
						details.set(made, { kind, left: null });
						return made;
					}));
					if (!cards.children.length) cards.append(element("p", "ui-empty-line", texts.storageEmpty));
					if (focused) (cards.querySelector("button") ?? tabs[present.indexOf(one)])?.focus();
					updateArrows();
				});
			} else {
				cards.replaceChildren(...entries.flatMap(entry => {
					if (category ? entry.category !== category : !one.categories.includes(entry.category)) return [];
					const made = card(entry, listeners.signal);
					details.set(made, entry);
					return made;
				}));
			}
			update();
			requestAnimationFrame(() => { if (!signal.aborted) updateArrows(); });	// after the layout
		}
		show(present.includes(shelf) ? shelf : present[0]!);
		return [bar, pills, previous, cards, next, bubble];
	}

	let updateWallet = () => {};
	function update() {
		updateWallet();
		for (const one of updates) one();
	}

	function open() {
		if (!windows.world() || windows.busy()) return;
		close = windows.open({
			title: texts.build,
			className: "ui-shop",
			content(signal) {
				const purse = wallet();
				updateWallet = purse.update;
				updateWallet();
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
						box.replaceChildren(element("div", "ui-empty", element("p", "", texts.catalogError), button("ui-brown", signal, fill, texts.retry)));
					}
				};
				void fill();
				return { nodes: [purse.list, box], update };
			},
			onClose: () => { close = null; updates = []; updateWallet = () => {}; },
		});
	}
	return { open };
}
