// The choice of how long the villagers in a building work, PopupCollectMC of the original.
import { element, order, setText } from "./dom.ts";
import { icon, workPhoto } from "./icons.ts";
import { texts } from "./texts.ts";
import type { Windows } from "./windows.ts";

export function openHours(windows: Windows, id: number) {
	const thing = () => windows.world()?.things.get(id);
	const hours = thing()?.activity?.hours;
	const resource = thing()?.kind.collect?.resource;
	if (!hours?.length || !resource) return;
	const names = texts.timeNames(texts.resources[resource]);
	windows.open({
		title: texts.selectTime,
		className: "ui-plated ui-hours",
		content(signal, close) {
			const amounts = new Map<number, HTMLElement>();
			const cards = hours.map(({ choice, seconds, amount }, i) => {
				const value = element("span", "ui-number", texts.number(amount));
				amounts.set(choice, value);
				const name = names[Math.min(i, names.length - 1)]!;
				const select = order("ui-plaque", signal, () => {
					windows.dispatch({ type: "hours", id, choice });
					close();
				}, texts.select);
				select.setAttribute("aria-label", `${texts.select}: ${name}, ${texts.duration(seconds)}`);
				return element("li", "ui-hour",
					element("strong", "ui-plaque", name), workPhoto(resource, i),
					element("dl", "",
						element("dt", "", texts.time), element("dd", "", icon("timer"), " ", texts.duration(seconds)),
						element("dt", "", texts.collects), element("dd", "", icon(resource, texts.resources[resource]), " ", value)),
					select);
			});
			return {
				nodes: [element("ul", "ui-grid", ...cards)],
				focus: cards[0]!.querySelector("button")!,
				update() {
					const now = thing();
					if (!now?.activity?.hours || now.ready !== null) return false;
					for (const { choice, amount } of now.activity.hours) {
						const value = amounts.get(choice);
						if (value) setText(value, texts.number(amount));
					}
				},
			};
		},
	});
}
