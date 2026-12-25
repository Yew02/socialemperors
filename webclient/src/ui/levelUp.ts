// Congratulations for a new level, PopupLevelUpMC of the original.
import { button, element } from "./dom.ts";
import { largeIcon } from "./icons.ts";
import { texts } from "./texts.ts";
import type { Windows } from "./windows.ts";
import type { LevelUp } from "../game/types.ts";

export function openLevelUp(windows: Windows, { level, name, reward, unlocked }: LevelUp) {
	const kinds = unlocked.flatMap(id => windows.world()?.kind(id) ?? []);
	windows.open({
		title: texts.levelTitle(texts.number(level)),
		className: "ui-level-up",
		content(signal, close) {
			const nodes: Node[] = [element("p", "ui-rank", texts.rank(name))];
			if (reward) {
				nodes.push(element("h3", "", texts.levelReward),
					element("p", "ui-reward", texts.number(reward.amount), " ", largeIcon(reward.resource, texts.resources[reward.resource])));
			}
			if (kinds.length) {
				nodes.push(element("h3", "ui-unlocked", texts.unlocked),
					element("ul", "ui-new", ...kinds.map(kind => element("li", "", windows.thumbnail(kind), element("span", "", kind.name)))));
			}
			const ok = button("ui-green", signal, close, texts.ok);
			return { nodes: [element("div", "ui-news", ...nodes), element("div", "ui-buttons", ok)], focus: ok };
		},
	});
}
