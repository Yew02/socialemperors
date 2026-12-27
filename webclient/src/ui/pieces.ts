// The collections of what enemies, trees and stones leave, popupCollections of the original: five pieces are exchanged for a unit or a decoration.
import { block, button, element, order, setText } from "./dom.ts";
import { texts } from "./texts.ts";
import { payButton, tooExpensive } from "./windows.ts";
import type { Windows } from "./windows.ts";
import type { Collections, Price, Trophy } from "../game/types.ts";

const LINES = 3, SIZE = 60;	// on a page, px of a picture

export function createPieces(windows: Windows, load: () => Promise<Collections>) {
	let page = 0, reload = () => {};

	function open() {
		windows.open({
			title: texts.pieces, className: "ui-plated ui-collections ui-pieces", onClose: () => { reload = () => {}; },
			content(signal) {
				const box = element("div", "ui-collection-box"), number = element("span", "ui-page");
				let data: Collections | null = null, listeners = new AbortController(), offers: { readonly buy: HTMLButtonElement; readonly cost: Price }[] = [];
				signal.addEventListener("abort", () => listeners.abort(), { once: true });
				const turn = (pages: number) => { page += pages; show(); };
				const previous = button("ui-arrow", signal, () => turn(-1)), next = button("ui-arrow ui-next", signal, () => turn(1));
				previous.setAttribute("aria-label", texts.previous);
				next.setAttribute("aria-label", texts.next);

				function line({ id, name, pieces, reward, price, problem, done }: Trophy) {
					const known = data!.kinds[reward], kind = known ? { ...known, id: reward } : null, prize = kind?.name ?? texts.unknownValue;
					const list = element("ul", "", ...pieces.map((piece, i) => {
						const picture = element("span", "ui-fragment"), title = piece.count ? piece.name : texts.unknownPiece;
						picture.style.backgroundPosition = `${-i * SIZE}px ${-(id - 1) * SIZE}px`;
						const item = element("li", piece.count ? "" : "ui-missing", picture, element("span", "ui-hidden", title), " ", element("span", "ui-count", `×${texts.number(piece.count)}`));
						item.title = title;
						return item;
					}));
					const claim = order("ui-lime", listeners.signal, () => windows.dispatch({ type: "finishPieces", collection: id, buy: false }), texts.getReward);
					claim.setAttribute("aria-label", `${texts.getReward}: ${prize}`);
					block(claim, problem === null ? null : problem === "notReady" ? texts.piecesMissing : problem === "limit" ? texts.onlyOne : texts.collectionDone);
					const buttons = [claim];
					if (price) {
						const buy = payButton(listeners.signal, texts.completeFor, price, () => windows.dispatch({ type: "finishPieces", collection: id, buy: true }));
						offers.push({ buy, cost: price });
						buttons.push(buy);
					}
					return element("section", "ui-collection", element("h3", "", name), ...done ? [element("span", "ui-collection-count", texts.collectionDone)] : [], list,
						element("div", "ui-prize", element("div", "ui-unit", kind ? windows.thumbnail(kind) : element("span", "ui-thumb", "?")), element("span", "ui-unit-name", prize)),
						element("div", "ui-choices", ...buttons));
				}
				function update() {
					const world = windows.world();
					if (world) for (const { buy, cost } of offers) block(buy, tooExpensive(world, [cost]));
				}
				function show() {
					if (!data) return;
					const pages = Math.max(1, Math.ceil(data.pieces.length / LINES));
					page = Math.min(Math.max(0, page), pages - 1);
					listeners.abort();
					listeners = new AbortController();
					offers = [];
					const focused = box.contains(document.activeElement);
					box.replaceChildren(...data.pieces.length ? data.pieces.slice(page * LINES, (page + 1) * LINES).map(line) : [element("p", "ui-empty-line", texts.noPieces)]);
					if (focused) next.focus();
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
						box.replaceChildren(element("div", "ui-empty-line", element("p", "", texts.piecesError), button("ui-brown", signal, () => void fill(), texts.retry)));
					}
				}
				reload = () => void fill();
				void fill();
				return { nodes: [element("p", "ui-collection-total", texts.piecesHint), box, element("div", "ui-foot", previous, number, next)], update };
			},
		});
	}
	return { open, /** Something was found or exchanged. */ changed: () => reload() };
}
