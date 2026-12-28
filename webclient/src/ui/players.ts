// The window that asks which village to open.
import type { Dialogs } from "./dialog.ts";
import { arrowKeys, button, element } from "./dom.ts";
import { openNewSandbox } from "./sandbox.ts";
import { texts } from "./texts.ts";
import type { PlayerChoice, UiOptions } from "./types.ts";

export function choosePlayer(dialogs: Dialogs, players: readonly PlayerChoice[], create: UiOptions["createVillage"]): Promise<string> {
	return new Promise(resolve => {
		const open = () => void dialogs.open({
			title: texts.choosePlayer,
			className: "ui-players",
			fixed: true,
			content(signal, close) {
				const buttons = players.map(({ id, name, level, sandbox }) => button("ui-brown ui-choice", signal, () => {
					close();
					resolve(id);
				}, element("span", "ui-name", name || texts.noName, ...sandbox ? [element("span", "ui-tag", texts.sandbox.tag)] : []), element("span", "ui-level", texts.level(texts.number(level)))));
				const list = element("ul", "ui-list", ...buttons.map(choice => element("li", "", choice)));
				const more = button("ui-brown ui-new-sandbox", signal, () => openNewSandbox(dialogs, create, null, resolve, open), texts.sandbox.fresh);
				arrowKeys(list, signal, () => buttons);
				return { nodes: [element("p", "", texts.choosePlayerHint), list, more], focus: buttons[0] };
			},
		});
		open();
	});
}
