// The window with everything that can be built, arranged like the store of the original.
import { cashButton, openCash } from "./cash.ts";
import { arrowKeys, button, element, setText } from "./dom.ts";
import { createBubble, introduce, rowsOf, tableOf } from "./facts.ts";
import { icon } from "./icons.ts";
import type { Icon } from "./icons.ts";
import { offerCard, openOffer, openPack, packCard } from "./packs.ts";
import { RESOURCES } from "./resources.ts";
import { texts } from "./texts.ts";
import type { Thumbnail } from "./thumbnail.ts";
import type { Windows } from "./windows.ts";
import type { KindOf, Purchase } from "./rewards.ts";
import type { Catalog, CatalogEntry, Kind, Status, Stored } from "../game/types.ts";

type Group = keyof typeof texts.groups;
interface Shelf { readonly picture: Icon; readonly name: string; readonly groups: readonly Group[] }

const shelfOf = (shelf: CatalogEntry["shelf"], ...groups: Group[]): Shelf => ({ picture: shelf === "units" ? "unit" : shelf, name: texts.shelves[shelf], groups });
const idOf = ({ picture }: Shelf) => picture === "unit" ? "units" : picture;
const NEWS = shelfOf("news", "limited", "new", "special", "packs");	// the packs had an own tab in the last version of the original
const BUILDINGS = shelfOf("buildings", "houses", "resources", "village", "investigation");
const EXPAND: Shelf = { picture: "expand", name: texts.expand, groups: [] }, STORAGE: Shelf = { picture: "storage", name: texts.storage, groups: [] };
const SHELVES: readonly Shelf[] = [
	NEWS, BUILDINGS,
	shelfOf("decorations", "trees", "flowers", "flags", "statues", "others"),
	shelfOf("defense", "turrets", "walls", "castles", "refuges"),
	shelfOf("army", "infantry", "archers", "cavalry", "siege", "elite"),
	shelfOf("units", "infantry", "archers", "cavalry", "siege", "elite"),
	EXPAND, STORAGE,
	shelfOf("wonders", "wonders"),
];

/** The part of a shelf where it is, null: not there. News also has what is new or costs cash on the other shelves. */
function groupIn(shelf: Shelf, entry: CatalogEntry): Group | null {
	if (entry.shelf === idOf(shelf)) return entry.group;
	return shelf !== NEWS ? null : entry.isNew ? "new" : entry.price.resource === "cash" ? "special" : null;
}

const COLUMN = 142, WIDE = 289;	// a card (of a pack) and the gap, see shop.css

/** Why it can not be bought now, null: it can. */
export function obstacle({ price, level, left }: CatalogEntry, status: Status): string | null {
	if (left !== null && left <= 0) return texts.limitReached;
	if (status.level < level) return texts.needsLevel(texts.number(level));
	return price.amount > status.resources[price.resource] ? texts.needsMore(texts.resources[price.resource]) : null;
}

/** Of something in the storage */
function detailsOf(kind: Kind) {
	const rows: [string, ...(Node | string)[]][] = [], { collect } = kind;
	if (collect) {
		rows.push([texts.earns, texts.number(collect.amount), " ", icon(collect.resource, texts.resources[collect.resource])]);
		rows.push([texts.timer, texts.duration(collect.seconds)]);
	}
	const size: typeof rows = kind.unit ? [] : [[texts.sizeLabel, texts.size(kind.width, kind.height)]];
	return [...rows, ...rowsOf(kind), ...size];
}

export function createShop(
	windows: Windows, load: () => Promise<Catalog>, onChoose: (entry: CatalogEntry) => void, onExpand: () => void, figure: Thumbnail,
) {
	const { thumbnail, dispatch } = windows;
	const status = () => windows.world()?.status;
	// opened again with the same ones
	let shelf = BUILDINGS;
	let group: Group | null = null;	// null: all of the shelf
	let close: (() => void) | null = null;
	let last: (Purchase & { readonly left: number | null }) | null = null;	// what was bought
	let updates: (() => void)[] = [];	// of the visible cards

	function card(entry: CatalogEntry, limitedDays: number, signal: AbortSignal) {
		const { kind, price } = entry;
		const reason = element("span", "ui-reason");
		const result = button("ui-card", signal, () => {
			if (result.getAttribute("aria-disabled") === "true") return;	// can still get the focus, for the details
			close?.();
			onChoose(entry);
		},
		element("span", "ui-name", kind.name), thumbnail(kind),
		...entry.shelf === "news" ? [element("span", "ui-limited", texts.limited(texts.number(limitedDays)))] : entry.isNew ? [element("span", "ui-new", texts.isNew)] : [], reason,
		element("span", "ui-gain", element("small", "", texts.xpGained), " ", element("span", "ui-number", texts.exp(texts.number(entry.xp)))),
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

	function wallet(signal: AbortSignal) {
		const numbers = RESOURCES.map(resource => ({ resource, value: element("span", "ui-number") }));
		const list = element("ul", "ui-wallet", ...numbers.map(({ resource, value }) => element("li", "", icon(resource, texts.resources[resource]), " ", value)));
		const more = cashButton(signal, () => openCash(windows, back));	// StoreMC.btnCash
		more.hidden = !status() || status()!.readOnly || status()!.sandbox;
		list.append(element("li", "", more));
		const update = () => {
			const now = status();
			if (now) for (const { resource, value } of numbers) setText(value, now.sandbox ? texts.sandbox.unlimited : texts.number(now.resources[resource]));
		};
		return { list, update };
	}

	/** back: to the shop, when the window of the pack is closed. If something was bought another window is open then. */
	const back = () => queueMicrotask(open);
	const buy = (left: number | null) => (purchase: Purchase) => {
		last = { ...purchase, left };
		dispatch(purchase.action);
	};

	function shelves({ entries, limitedDays, packs, offers, kinds }: Catalog, signal: AbortSignal): Node[] {
		const kindOf: KindOf = id => windows.world()?.kind(id) ?? (kinds[id] ? { ...kinds[id], id } : null);
		const stored = () => status()?.storage ?? [];
		const surprises = packs.length + offers.length;
		const present = SHELVES.filter(one => one === STORAGE || one === EXPAND || one === NEWS && surprises || entries.some(entry => groupIn(one, entry)));
		if (!entries.length && !surprises && !stored().length) return [element("p", "ui-empty", texts.catalogEmpty)];

		const cards = element("div", "ui-cards"), { bubble, show: showBubble, hide: hideBubble } = createBubble();
		cards.id = "ui-shop-cards";
		bubble.id = "ui-shop-bubble";
		cards.setAttribute("role", "tabpanel");
		const tabs = present.map(one => {
			const tab = button("ui-tab", signal, () => {
				if (one === EXPAND) { close?.(); return onExpand(); }
				group = null;
				show(one);
			}, icon(one.picture), element("span", "ui-word", one.name));
			tab.id = `ui-tab-${one.picture}`;
			tab.setAttribute("role", "tab");
			tab.setAttribute("aria-controls", cards.id);
			return tab;
		});
		const bar = element("div", "ui-tabs", ...tabs), pills = element("div", "ui-pills");
		bar.setAttribute("role", "tablist");
		arrowKeys(bar, signal, () => tabs, tab => { if (tab !== tabs[present.indexOf(EXPAND)]) tab.click(); });

		const turn = (pages: number) => { 
			const column = group === "packs" ? WIDE : COLUMN;
			cards.scrollLeft += pages * column * Math.max(1, Math.floor((cards.clientWidth + 14) / column));
		};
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

		const details = new Map<Element, () => Node[]>();
		const about = ({ kind, info, left }: CatalogEntry) => () => {
			const nodes = introduce(info, info.trains && kindOf(info.trains.kind), figure);
			if (left !== null) nodes.push(element("p", "ui-left", `${texts.leftLabel}: ${texts.number(Math.max(0, left))}`));
			return nodes.length ? nodes : tableOf(kind.name, detailsOf(kind));
		};
		const point = (event: Event) => {
			const target = event.target instanceof Element ? event.target.closest<HTMLElement>(".ui-card") : null;
			const entry = target && details.get(target);
			if (entry) showBubble(entry(), target, cards);
			else hideBubble();
		};
		for (const type of ["pointerover", "focusin"]) cards.addEventListener(type, point, { signal });
		for (const type of ["pointerleave", "focusout"]) cards.addEventListener(type, hideBubble, { signal });

		// Only the units of a sandbox are so many that somebody has to search.
		const find = element("input", "ui-find");
		find.type = "search";
		find.placeholder = texts.sandbox.find;
		find.setAttribute("aria-label", texts.sandbox.find);
		find.addEventListener("keydown", event => { if (event.key !== "Escape") event.stopPropagation(); }, { signal });
		find.addEventListener("input", () => show(shelf), { signal });
		const isWanted = ({ kind }: CatalogEntry) => find.hidden || kind.name.toLowerCase().includes(find.value.trim().toLowerCase());

		let listeners = new AbortController();
		signal.addEventListener("abort", () => listeners.abort(), { once: true });
		function show(one: Shelf) {
			shelf = one;
			find.hidden = idOf(one) !== "units";
			listeners.abort();
			listeners = new AbortController();
			tabs.forEach((tab, i) => {
				const active = present[i] === one;
				tab.setAttribute("aria-selected", String(active));
				tab.tabIndex = active ? 0 : -1;
			});
			cards.setAttribute("aria-labelledby", `ui-tab-${one.picture}`);

			const choices = one.groups.filter(name => name === "packs" ? surprises : entries.some(entry => groupIn(one, entry) === name));
			if (group && !choices.includes(group)) group = null;
			const again = pills.contains(document.activeElement);
			pills.replaceChildren(...choices.length ? [null, ...choices].map(name => {
				const pill = button("ui-pill", listeners.signal, () => { group = name; show(one); }, name ? texts.groups[name] : texts.all);
				pill.setAttribute("aria-pressed", String(name === group));
				return pill;
			}) : []);
			if (again) pills.querySelector<HTMLElement>("[aria-pressed=true]")?.focus();

			updates = [];
			details.clear();
			cards.scrollLeft = 0;
			cards.classList.toggle("ui-packs", group === "packs");
			hideBubble();
			if (one === STORAGE) {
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
						details.set(made, () => tableOf(kind.name, detailsOf(kind)));
						return made;
					}));
					if (!cards.children.length) cards.append(element("p", "ui-empty-line", texts.storageEmpty));
					if (focused) (cards.querySelector("button") ?? tabs[present.indexOf(one)])?.focus();
					updateArrows();
				});
			} else if (group === "packs") {
				cards.replaceChildren(...packs.map(pack => {
					const { card, update } = packCard(windows, pack, listeners.signal, () => openPack(windows, pack, kindOf, buy(pack.left), back));
					updates.push(() => { const now = status(); if (now) update(now); });
					return card;
				}), ...offers.map(offer => offerCard(windows, offer, kindOf, listeners.signal, () => openOffer(windows, offer, kindOf, buy(null), back))));
			} else {
				cards.replaceChildren(...entries.flatMap(entry => {
					const place = groupIn(one, entry);
					if (!place || group && place !== group || !isWanted(entry)) return [];
					const made = card(entry, limitedDays, listeners.signal);
					details.set(made, about(entry));
					return made;
				}));
			}
			update();
			requestAnimationFrame(() => { if (!signal.aborted) updateArrows(); });	// after the layout
		}
		show(present.includes(shelf) ? shelf : present.find(one => one !== EXPAND)!);
		return [bar, pills, find, previous, cards, next, bubble];
	}

	let updateWallet = () => {};
	function update() {
		updateWallet();
		for (const one of updates) one();
	}

	function open() {
		if (!windows.busy()) show();
	}
	function show() {
		if (!windows.world()) return;
		close = windows.open({
			title: texts.build,
			className: "ui-shop",
			content(signal) {
				const purse = wallet(signal);
				updateWallet = purse.update;
				updateWallet();
				const box = element("div", "ui-shelves");
				box.setAttribute("aria-live", "polite");
				const fill = async () => {
					const hadFocus = box.contains(document.activeElement);
					box.replaceChildren(element("p", "ui-empty", texts.catalogLoading));
					if (hadFocus) box.closest<HTMLElement>(".ui-dialog")?.focus();	// the button is gone
					try {
						const catalog = await load();
						if (signal.aborted) return;
						box.removeAttribute("aria-live");	// nobody wants to hear all cards
						const dialog = box.closest(".ui-dialog"), waiting = document.activeElement === dialog;
						box.replaceChildren(...shelves(catalog, signal));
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
	return {
		open,
		/** Takes the place of an open window. */
		openStorage() { shelf = STORAGE; group = null; show(); },
		/** To buy the same again. */
		bought(): Purchase | null {
			if (!last) return null;
			const { action, left } = last, count = action.type === "buyPack" ? action.count : 1;
			if (left === null) return last;
			last = { ...last, left: left - count };
			return last.left! >= count ? last : null;
		},
	};
}
