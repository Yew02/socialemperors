// The top of the screen: what the player owns, the level, and the name of the village.
import { cashButton } from "./cash.ts";
import { button, element, setText } from "./dom.ts";
import { texts } from "./texts.ts";
import type { Resource, Status } from "../game/types.ts";

export const RESOURCES: readonly Resource[] = ["gold", "wood", "food", "stone", "cash"];
const HIGHLIGHT_MS = 1000;
const LONG = 21;	// characters that fit on the bar in the normal size

function createCounter(resource: Resource) {
	const value = element("span", "ui-number");
	value.dataset.resource = resource;
	const item = element("li", `ui-${resource}`, element("span", "ui-hidden", texts.resources[resource]), " ", value);
	item.dataset.tip = texts.resourceHints[resource];
	return { resource, item, value, shown: null as number | null, timer: undefined as ReturnType<typeof setTimeout> | undefined };
}

/** onRename: the player clicked on the name of the village, onCash: wants more cash. */
export function createResourceBar(badge: HTMLElement, onRename: () => void, onCash: () => void, signal: AbortSignal) {
	const called = element("span"), name = button("ui-name", signal, onRename, called), level = element("span", "ui-number"), star = element("span", "ui-star", level);
	const fill = element("span", "ui-fill"), experience = element("span", "ui-xp");
	const progress = element("div", "ui-progress", fill, experience);
	progress.setAttribute("role", "progressbar");
	progress.setAttribute("aria-valuemin", "0");
	progress.setAttribute("aria-valuemax", "100");

	const counters = RESOURCES.map(createCounter);
	const cash = counters.at(-1)!;
	const more = cashButton(signal, onCash);
	const people = element("p", "ui-population");
	people.dataset.tip = texts.populationHint;
	const bar = element("section", "ui-bar",
		element("ul", "ui-resources", ...counters.filter(counter => counter !== cash).map(({ item }) => item)),
		element("div", "ui-middle", element("div", "ui-experience", progress, star), element("div", "ui-purse", more, element("ul", "ui-wealth", cash.item))),
		element("div", "ui-empire", name, people, badge));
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
		/** Middle of the picture, on the screen */
		placeOf(token: "gold" | "xp") {
			const { left, top, width, height } = (token === "xp" ? star : counters.find(({ resource }) => resource === token)!.item).getBoundingClientRect();
			return { x: left + (token === "xp" ? width / 2 : Math.min(width, height) / 2), y: top + height / 2 };
		},
		show(status: Status) {
			bar.hidden = status.island !== null;	// islands.ts has another one
			setText(called, status.towns.list[status.towns.current]?.name || status.visit?.name || status.player?.name || texts.noName);
			name.disabled = status.readOnly;
			more.hidden = status.readOnly || status.sandbox;
			name.dataset.tip = texts.house.rename;
			name.title = name.textContent;
			name.classList.toggle("ui-long", name.title.length > 13);
			setText(level, texts.number(status.level));
			star.dataset.tip = texts.level(texts.number(status.level));
			const { xp, levelStart, nextLevel } = status;
			const numbers = [xp, nextLevel ?? 0].map(texts.number) as [string, string];
			const short = status.visit ? status.visit.name : status.sandbox ? texts.sandbox.title : nextLevel === null ? texts.highestLevel : texts.experienceShort(...numbers);
			const percent = nextLevel === null ? 100 : nextLevel > levelStart ? Math.min(100, Math.max(0, Math.floor((xp - levelStart) / (nextLevel - levelStart) * 100))) : 0;
			setText(experience, short);
			experience.classList.toggle("ui-long", short.length > LONG);
			fill.style.clipPath = `inset(0 ${100 - percent}% 0 0)`;
			progress.setAttribute("aria-valuenow", String(percent));
			progress.setAttribute("aria-valuetext", nextLevel === null ? texts.highestLevel : texts.experience(...numbers));

			const { used, limit } = status.population;
			setText(people, `${texts.number(used)}/${texts.number(limit)}`);
			people.setAttribute("aria-label", `${texts.population}: ${people.textContent}`);
			people.classList.toggle("ui-bad", used >= limit);

			for (const counter of counters) {
				const amount = status.resources[counter.resource], { shown, value } = counter;
				if (amount === shown) continue;
				counter.shown = amount;
				setText(value, status.sandbox ? texts.sandbox.unlimited : texts.number(amount));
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
