// The LIMIT and the four special attacks of the selected unit: PortraitLimitAttack and PortraitSpecialAttack of the Flash client.
import { button, element } from "./dom.ts";
import { texts } from "./texts.ts";
import type { Part, PartContext } from "./part.ts";

const OFTEN = 0.2;	// seconds between two looks, as long as the transitions in ui.css

export function skillsPart({ id, thing, signal, dispatch, windows, orders }: PartContext): Part {
	const { skills } = thing();
	if (!skills || !orders) return { nodes: [], update() {} };
	const box = element("div", "ui-skills"), { limit, all } = skills;
	const fill = element("span", "ui-limit-fill"), bar = limit && button("ui-limit", signal, () => {
		if (bar?.getAttribute("aria-disabled") === "false") dispatch({ type: "skill", id, skill: "limit" });
	}, fill, element("span", "ui-limit-word", ...[..."LIMIT"].map(letter => element("span", "", letter))));
	if (bar) {
		bar.dataset.tip = texts.limitHint;
		box.append(bar);
	}
	const masks = all.map(() => element("span", "ui-skill-wait"));
	box.append(element("div", "ui-skill-list", ...all.map(({ name, image }, skill) => {
		const one = button("ui-skill", signal, () => dispatch({ type: "skill", id, skill }), windows.thumbnail({ image, unit: true }), masks[skill]!);
		one.setAttribute("aria-label", name);
		one.dataset.tip = name;
		return one;
	})));
	return {
		nodes: [box],
		update() {
			const now = thing().skills;
			box.hidden = !now;
			if (!now) return;
			const wait = `${now.left / now.cooldown * 100}%`;
			for (const mask of masks) if (mask.style.height !== wait) mask.style.height = wait;
			if (bar && now.limit) {
				const part = now.limit.value / now.limit.full, waits = String(part < 1);
				fill.style.clipPath = `inset(${(1 - part) * 100}% 0 0)`;
				if (bar.getAttribute("aria-disabled") !== waits) bar.setAttribute("aria-disabled", waits);
				bar.setAttribute("aria-label", `LIMIT ${Math.floor(part * 100)}%`);
			}
			return OFTEN;
		},
	};
}
