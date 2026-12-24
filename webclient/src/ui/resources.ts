// The bar at the top: who plays, the level, and what the player owns.
import { element, setText } from "./dom.ts";
import { icon } from "./icons.ts";
import { zhTW as texts } from "./texts.ts";
import type { Resource, Status } from "../game/types.ts";

export const RESOURCES: readonly Resource[] = ["gold", "wood", "stone", "food", "cash"];
const HIGHLIGHT_MS = 1000;

export function createResourceBar() {
	const name = element("strong", "ui-name"), level = element("span", "ui-level");
	const fill = element("span", "ui-fill"), progress = element("span", "ui-progress", fill);
	progress.setAttribute("role", "progressbar");
	progress.setAttribute("aria-valuemin", "0");
	progress.setAttribute("aria-valuemax", "100");
	const experience = element("span", "ui-xp");

	const list = element("ul", "ui-resources");
	const counters = RESOURCES.map(resource => {
		const value = element("span", "ui-number");
		value.dataset.resource = resource;
		const item = element("li", "", icon(resource, texts.resources[resource]), value);
		item.title = texts.resources[resource];
		list.append(item);
		return { resource, value, shown: null as number | null, timer: undefined as ReturnType<typeof setTimeout> | undefined };
	});

	const bar = element("section", "ui-bar",
		element("div", "ui-player", element("div", "ui-who", name, level), progress, experience),
		list);
	bar.setAttribute("aria-label", texts.status);
	bar.hidden = true;

	const stop = () => {
		for (const counter of counters) {
			clearTimeout(counter.timer);
			counter.value.classList.remove("ui-more", "ui-less");
			counter.shown = null;
		}
	};
	return {
		bar,
		show(status: Status) {
			bar.hidden = false;
			setText(name, status.player?.name || texts.noName);
			name.title = name.textContent;
			setText(level, texts.level(texts.number(status.level)));
			const { xp, levelStart, nextLevel } = status;
			const text = nextLevel === null ? texts.highestLevel : texts.experience(texts.number(xp), texts.number(nextLevel));
			const percent = nextLevel === null ? 100 : nextLevel > levelStart ? Math.min(100, Math.max(0, Math.floor((xp - levelStart) / (nextLevel - levelStart) * 100))) : 0;
			setText(experience, text);
			fill.style.width = `${percent}%`;
			progress.setAttribute("aria-valuenow", String(percent));
			progress.setAttribute("aria-valuetext", text);

			for (const counter of counters) {
				const amount = status.resources[counter.resource], { shown, value } = counter;
				if (amount === shown) continue;
				counter.shown = amount;
				setText(value, texts.number(amount));
				if (shown === null) continue;
				clearTimeout(counter.timer);
				value.classList.remove("ui-more", "ui-less");
				void value.offsetWidth;	// or the animation would not start again
				value.classList.add(amount > shown ? "ui-more" : "ui-less");
				counter.timer = setTimeout(() => value.classList.remove("ui-more", "ui-less"), HIGHLIGHT_MS);
			}
		},
		/** The next numbers are new ones, not changes. */
		stop,
	};
}
