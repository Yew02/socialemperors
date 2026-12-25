// The building trains units, EP_NewBarracksMC of the original.
import { block, element, order, quick, setText } from "./dom.ts";
import { withBubble } from "./facts.ts";
import { icon } from "./icons.ts";
import { isMine, nextSecond } from "./part.ts";
import { clock, texts } from "./texts.ts";
import { price, tooExpensive } from "./windows.ts";
import type { Part, PartContext } from "./part.ts";
import type { Price } from "../game/types.ts";

const QUEUE = 5;	// pictures

export function trainingPart({ game, id, thing, windows, dispatch, signal, orders }: PartContext): Part {
	const unit = thing().kind.trains!, kind = game.kind(unit), costs = game.status.training[unit];
	const pie = element("span", "ui-pie"), rest = element("span", "ui-rest");
	const people = element("span", "ui-people", icon("people", texts.population), costs ? texts.number(costs.population) : "");
	const picture = element("div", "ui-portrait", kind ? windows.thumbnail(kind) : icon("unit"), pie, people, rest);

	const rows = costs?.prices.map(({ resource, amount }) =>
		element("span", "ui-cost", icon(resource, texts.resources[resource]), " ", texts.number(amount))) ?? [];
	const train = quick("ui-train", signal, () => dispatch({ type: "train", id }),
		element("strong", "", texts.train), element("span", "ui-costs", ...rows), element("span", "ui-cost", costs ? clock(costs.seconds) : ""));

	const cost = element("span");
	const speedUp = order("ui-green", signal, () => dispatch({ type: "speedUp", id }), `${texts.speedUp} `, cost);
	const queue = Array.from({ length: QUEUE }, () => element("span", "ui-queued", icon("place")));
	const count = element("span", "ui-hidden");
	const cancel = quick("ui-cancel", signal, () => dispatch({ type: "cancelTraining", id }));
	cancel.setAttribute("aria-label", texts.cancelTraining);
	cancel.dataset.tip = texts.cancelTraining;
	const reason = element("p", "ui-ready ui-bad");
	const line = element("div", "ui-queue", ...queue, count, cancel);
	let shown = 0, asked: Price | null = null;

	const box = element("div", "ui-training"), info = withBubble(box, signal);
	if (kind) info.of(kind, picture);
	box.append(
		element("div", "ui-trained", element("strong", "ui-title", kind?.name ?? ""), picture), ...orders ? [train] : [],
		element("div", "ui-orders", ...orders ? [speedUp] : [], reason, line), info.bubble);

	return {
		nodes: [box],
		update() {
			const now = thing(), training = now.activity?.training ?? null, mine = isMine(now);
			train.hidden = !mine;
			const { used, limit } = game.status.population;
			const problem = !costs ? texts.refusals.notAllowed
				: training && training.count >= training.limit ? texts.fullQueue : used + costs.population > limit ? texts.fullPopulation : tooExpensive(game, costs.prices);
			block(train, problem);

			speedUp.hidden = !training;
			cancel.hidden = !training || !orders;
			line.hidden = !training && !mine;
			setText(reason, training || !orders || !mine ? "" : problem ?? "");
			reason.hidden = !reason.textContent;
			const amount = training?.count ?? 0;
			if (amount !== shown) {
				queue.forEach((box, i) => {
					if (i < amount === i < shown) return;
					box.replaceChildren(i < amount && kind ? windows.thumbnail(kind) : icon("place"));
				});
				shown = amount;
			}
			setText(count, amount ? texts.inTraining(texts.number(amount)) : "");
			pie.hidden = rest.hidden = !training;
			if (!training) return;
			const { started, ready } = training;
			if (asked?.amount !== training.speedUp.amount || asked.resource !== training.speedUp.resource) {
				asked = training.speedUp;
				cost.replaceChildren(price(asked));
			}
			block(speedUp, tooExpensive(game, [training.speedUp]));
			const left = Math.max(0, ready - game.time());
			setText(rest, clock(left));
			pie.style.setProperty("--left", `${(left / Math.max(ready - started, left, 1) * 100).toFixed(1)}%`);
			if (left > 0) return nextSecond(left);
		},
	};
}
