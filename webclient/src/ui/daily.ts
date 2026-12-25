// The reward for playing every day, PopupNewDailyMC of the original.
import { block, element, order } from "./dom.ts";
import { icon } from "./icons.ts";
import { rewardPicture } from "./rewards.ts";
import { texts } from "./texts.ts";
import type { Windows } from "./windows.ts";

export function openDaily(windows: Windows) {
	const status = windows.world()?.status;
	if (!status?.daily?.ready || status.readOnly) return;
	const { days, today } = status.daily;
	windows.open({
		title: texts.daily,
		className: "ui-plated ui-daily",
		content(signal) {
			const claim = order("ui-lime", signal, () => windows.dispatch({ type: "claimDaily" }), texts.getPrize);
			const list = element("ol", "ui-days", ...days.map((rewards, i) => {
				const day = element("li", i === today ? "ui-today" : "", element("strong", "", texts.day(texts.number(i + 1))),
					element("div", rewards.length > 1 ? "ui-several" : "", ...rewards.map(reward =>
						element("span", "ui-day-reward", ...rewardPicture(windows, reward, id => windows.world()?.kind(id) ?? null)))));
				if (i < today) day.append(icon("done", texts.claimed));
				if (i === today || i === today + 1) day.append(element("em", "", i === today ? texts.today : texts.tomorrow));
				return day;
			}));
			return {
				nodes: [element("p", "", texts.dailyText), list, element("div", "ui-buttons", claim)],
				focus: claim,
				// The window with the reward takes its place.
				update() { block(claim, windows.world()?.status.daily?.ready ? null : texts.refusals.notReady); },
			};
		},
	});
}
