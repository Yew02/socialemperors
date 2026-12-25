// Gold for other resources and back, PopupMarketMC and ButtonMarketMC of the original.
import { block, element, quick, setText } from "./dom.ts";
import { icon, largeIcon } from "./icons.ts";
import { texts } from "./texts.ts";
import type { Windows } from "./windows.ts";

export function openMarket(windows: Windows) {
	const first = windows.world()?.status.market;
	if (!first) return;
	windows.open({
		title: texts.market,
		className: "ui-plated ui-market",
		content(signal) {
			// first the three that are bought, below them the same ones to sell
			const cards = [true, false].flatMap(buy => first.offers.map(({ resource }) => {
				const amount = element("span", "ui-amount"), gold = element("span", "ui-number"), reason = element("span", "ui-reason");
				const verb = buy ? texts.buy : texts.sell;
				const trade = quick("ui-plaque", signal, () => windows.dispatch({ type: "trade", resource, buy }), verb);
				const card = element("li", "ui-offer", amount, largeIcon(resource, texts.resources[resource]),
					element("p", "", gold, " ", icon("gold", texts.resources.gold)), reason, trade);
				return { buy, resource, verb, amount, gold, reason, trade, card };
			}));
			const left = element("span", "ui-number"), trades = element("p", "ui-trades", texts.tradesLeft, " ", left);
			const reset = element("p", "ui-reset");
			return {
				nodes: [element("ul", "ui-grid", ...cards.map(({ card }) => card)), element("div", "ui-foot", trades, reset)],
				focus: cards[0]?.trade,
				update() {
					const world = windows.world(), now = world?.status.market;
					if (!world || !now) return false;
					const { resources } = world.status, empty = now.left !== null && now.left <= 0;
					for (const { buy, resource, verb, amount, gold, reason, trade } of cards) {
						const offer = now.offers.find(one => one.resource === resource);
						if (!offer) continue;
						const price = buy ? offer.buy : offer.sell;
						setText(amount, `${texts.number(now.amount)}x`);
						setText(gold, texts.number(price));
						const missing = buy ? resources.gold < price : resources[resource] < now.amount;
						const problem = empty ? texts.marketEmpty : missing ? texts.needsMore(texts.resources[buy ? "gold" : resource]) : null;
						block(trade, problem);
						setText(reason, missing && !empty ? problem! : "");
						trade.setAttribute("aria-label", texts.trade(verb, texts.number(now.amount), texts.resources[resource]));
					}
					trades.hidden = now.left === null;
					setText(left, now.left === null ? "" : texts.number(now.left));
					const rest = now.until === null ? null : now.until - world.time();
					reset.hidden = rest === null || rest <= 0;
					if (rest === null || rest <= 0) return;
					setText(reset, `${empty ? `${texts.marketEmpty} ` : ""}${texts.marketReset(texts.duration(rest))}`);
					return Math.max(0.05, rest % 1 || 1);
				},
			};
		},
	});
}
