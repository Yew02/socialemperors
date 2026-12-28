// More cash. The Flash client only opened a page of the publisher where it cost money (Base.gotoCash). Here it is free.
import { button, element, order, setText } from "./dom.ts";
import { icon, largeIcon } from "./icons.ts";
import { texts } from "./texts.ts";
import type { Windows } from "./windows.ts";

const AMOUNTS = [20, 50, 100, 250, 500, 1300];	// CASH_AMOUNTS in api/bonuses.py

/** AddCashButton of the original, the words are in the picture. */
export function cashButton(signal: AbortSignal, onClick: () => void) {
	const result = button("ui-add-cash", signal, onClick);
	result.setAttribute("aria-label", texts.addCash);
	return result;
}

export function openCash(windows: Windows, onClose?: () => void) {
	const status = windows.world()?.status;
	if (!status || status.readOnly || status.island) return;
	windows.open({
		title: texts.moreCash,
		className: "ui-plated ui-market ui-cash-shop",
		onClose,
		content(signal) {
			const cards = AMOUNTS.map(amount => {
				const buy = order("ui-plaque", signal, () => windows.dispatch({ type: "buyCash", amount }), texts.buy);
				buy.setAttribute("aria-label", `${texts.buy}: ${texts.number(amount)} ${texts.resources.cash}`);
				return { buy, card: element("li", "ui-offer", element("span", "ui-amount", `+${texts.number(amount)}`), largeIcon("cash"), element("p", "", texts.free), buy) };
			});
			const owned = element("span", "ui-number");
			return {
				nodes: [element("p", "", texts.moreCashText), element("ul", "ui-grid", ...cards.map(({ card }) => card)),
					element("p", "ui-foot", `${texts.yourCash} `, owned, icon("cash", texts.resources.cash))],
				focus: cards[0]!.buy,
				update() {
					const now = windows.world()?.status;
					if (!now || now.readOnly || now.island) return false;
					setText(owned, texts.number(now.resources.cash));
				},
			};
		},
	});
}
