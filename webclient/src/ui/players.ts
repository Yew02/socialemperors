// The window that asks which village to open.
import type { Dialogs } from "./dialog.ts";
import { arrowKeys, button, element } from "./dom.ts";
import { texts } from "./texts.ts";
import type { PlayerChoice } from "./types.ts";

export function choosePlayer(dialogs: Dialogs, players: readonly PlayerChoice[]): Promise<string> {
	return new Promise(resolve => {
		dialogs.open({
			title: texts.choosePlayer,
			className: "ui-players",
			fixed: true,
			content(signal, close) {
				const buttons = players.map(({ id, name, level }) => button("ui-brown ui-choice", signal, () => {
					close();
					resolve(id);
				}, element("span", "ui-name", name || texts.noName), element("span", "ui-level", texts.level(texts.number(level)))));
				const list = element("ul", "ui-list", ...buttons.map(choice => element("li", "", choice)));
				arrowKeys(list, signal, () => buttons);
				return { nodes: [element("p", "", texts.choosePlayerHint), list], focus: buttons[0] };
			},
		});
	});
}
