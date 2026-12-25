// Workers that have to be hired before a building is finished, PopupSocialBuildingMC of the original without the friends.
import { block, element, quick, setText } from "./dom.ts";
import hired from "./original/helper-hired.webp";
import free from "./original/helper-open.webp";
import { texts } from "./texts.ts";
import { payButton, tooExpensive } from "./windows.ts";
import type { Windows } from "./windows.ts";

export function openHelpers(windows: Windows, id: number) {
	const helpers = () => windows.world()?.things.get(id)?.activity?.helpers;
	const kind = windows.world()?.things.get(id)?.kind, first = helpers();
	if (!kind || !first) return;
	windows.open({
		title: kind.name,
		className: "ui-plated ui-helpers",
		content(signal) {
			const cells = first.names.map(name => {
				const picture = element("img"), state = element("span", "ui-hidden");
				picture.alt = "";
				return { picture, state, cell: element("li", "", picture, element("span", "ui-helper", name), state) };
			});
			const pay = payButton(signal, texts.hire, first.price, () => windows.dispatch({ type: "hire", id }), quick);
			const count = element("p", "ui-count-line");
			count.setAttribute("role", "status");
			return {
				nodes: [
					element("p", "", texts.helpersHint(kind.name)),
					element("ul", "ui-grid", ...cells.map(({ cell }) => cell)),
					element("div", "ui-foot", count, pay),
				],
				focus: pay,
				update() {
					const world = windows.world(), now = helpers();
					if (!world || !now) return false;
					cells.forEach(({ picture, state }, i) => {
						const here = i < now.hired;
						picture.src = here ? hired : free;
						setText(state, here ? texts.hired : "");
					});
					setText(count, texts.helpersHired(texts.number(now.hired), texts.number(now.names.length)));
					block(pay, tooExpensive(world, [now.price]));
				},
			};
		},
	});
}
