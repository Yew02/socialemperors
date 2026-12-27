// The book of all units, PopupAllUnits of the original: whoever has all units of a line gets a reward.
import { block, button, element, order, setText } from "./dom.ts";
import { withBubble } from "./facts.ts";
import { texts } from "./texts.ts";
import { payButton, price, tooExpensive } from "./windows.ts";
import type { Windows } from "./windows.ts";
import type { Collection, Collections, Kind, Price } from "../game/types.ts";

const LINES = 3;	// on a page

export function createCollections(windows: Windows, load: () => Promise<Collections>, openUnits: () => void) {
	let page = 0, reload = () => {};

	function open() {
		windows.open({
			title: texts.collections, className: "ui-plated ui-collections", onClose: () => { reload = () => {}; },
			content(signal) {
				const total = element("p", "ui-collection-total"), box = element("div", "ui-collection-box"), number = element("span", "ui-page"), info = withBubble(box, signal);
				let data: Collections | null = null, listeners = new AbortController(), offers: { readonly buy: HTMLButtonElement; readonly cost: Price }[] = [];
				signal.addEventListener("abort", () => listeners.abort(), { once: true });
				const turn = (pages: number) => { page += pages; show(); };
				const previous = button("ui-arrow", signal, () => turn(-1)), next = button("ui-arrow ui-next", signal, () => turn(1));
				previous.setAttribute("aria-label", texts.previous);
				next.setAttribute("aria-label", texts.next);

				const kindOf = (id: number): Kind | null => windows.world()?.kind(id) ?? (data?.kinds[id] ? { ...data.kinds[id], id } : null);
				function unit({ id }: Collection, { kind: wanted, price: cost, owned }: Collection["units"][number]) {
					const kind = kindOf(wanted), name = kind?.name ?? texts.unknownValue;
					const card = element("li", owned ? "" : "ui-missing", element("div", "ui-unit", kind ? windows.thumbnail(kind) : element("span", "ui-thumb", "?")), element("span", "ui-unit-name", name));
					if (!owned) {
						const buy = payButton(listeners.signal, "", cost, () => windows.dispatch({ type: "buyCollected", collection: id, kind: wanted }));
						buy.setAttribute("aria-label", `${texts.buy}: ${name}, ${texts.number(cost.amount)} ${texts.resources[cost.resource]}`);
						offers.push({ buy, cost });
						card.append(buy);
					}
					return kind ? info.of(kind, card) : card;
				}
				function line(one: Collection) {
					const owned = one.units.filter(unit => unit.owned).length, full = owned === one.units.length;
					const claim = full && !one.done ? [order("ui-lime", listeners.signal, () => windows.dispatch({ type: "claimCollection", collection: one.id }), `${texts.getReward} `, price(one.reward))] : [];
					return element("section", "ui-collection", element("h3", "", one.name),
						element("span", "ui-collection-count", one.done ? texts.collectionDone : `${owned}/${one.units.length}`), ...claim,
						element("ul", "", ...one.units.map(each => unit(one, each))));
				}
				function update() {
					const world = windows.world();
					if (world) for (const { buy, cost } of offers) block(buy, tooExpensive(world, [cost]));
				}
				function show() {
					if (!data) return;
					const pages = Math.max(1, Math.ceil(data.collections.length / LINES));
					page = Math.min(Math.max(0, page), pages - 1);
					listeners.abort();
					listeners = new AbortController();
					offers = [];
					info.hide();
					const focused = box.contains(document.activeElement);
					box.replaceChildren(...data.collections.slice(page * LINES, (page + 1) * LINES).map(line));
					if (focused) (box.querySelector("button") ?? next).focus();
					const units = new Map(data.collections.flatMap(one => one.units.map(({ kind, owned }) => [kind, owned] as const)));
					setText(total, texts.collected(texts.number([...units.values()].filter(Boolean).length), texts.number(units.size)));
					setText(number, `${page + 1}/${pages}`);
					previous.disabled = page === 0;
					next.disabled = page === pages - 1;
					update();
				}
				async function fill() {
					if (!data) box.replaceChildren(element("p", "ui-empty-line", texts.loading));
					try {
						const loaded = await load();
						if (signal.aborted) return;
						data = loaded;
						show();
					} catch (error) {
						if (signal.aborted) return;
						console.error(error);
						data = null;
						box.replaceChildren(element("div", "ui-empty-line", element("p", "", texts.collectionsError), button("ui-brown", signal, () => void fill(), texts.retry)));
					}
				}
				reload = () => void fill();
				void fill();
				return {
					nodes: [total, box, element("div", "ui-foot", previous, number, next, button("ui-brown", signal, openUnits, texts.unitsOnMap)), info.bubble],
					update,
				};
			},
		});
	}
	return { open, /** Something was bought or claimed. */ changed: () => reload() };
}
