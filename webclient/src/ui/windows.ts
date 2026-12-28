// Windows that stay up to date while they are open.
import type { DialogOptions, Dialogs } from "./dialog.ts";
import { button, element, order } from "./dom.ts";
import { icon } from "./icons.ts";
import { texts } from "./texts.ts";
import type { Picture, Thumbnail } from "./thumbnail.ts";
import type { Action, Price, World } from "../game/types.ts";

/** After how many seconds it changes by itself. false: there is nothing to show any more, the window closes. */
export type Update = () => number | false | void;

export interface WindowOptions extends Omit<DialogOptions, "content"> {
	readonly content: (signal: AbortSignal, close: () => void) => { readonly nodes: readonly Node[]; readonly focus?: HTMLElement; readonly update?: Update };
}

export type Windows = ReturnType<typeof createWindows>;

export function createWindows(dialogs: Dialogs, thumbnail: Thumbnail, picture: Picture, dispatch: (action: Action) => void, world: () => World | null, figure: Thumbnail) {
	let current: { readonly update?: Update; readonly close: () => void } | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;

	function update() {
		clearTimeout(timer);
		const result = current?.update?.();
		if (result === false) current?.close();
		else if (typeof result === "number") timer = setTimeout(update, result * 1000);
	}
	function open(options: WindowOptions) {
		let mine: typeof current = null;
		const close = dialogs.open({
			...options,
			content(signal, close) {
				const made = options.content(signal, close);
				mine = { update: made.update, close };
				return made;
			},
			onClose() {
				if (current === mine) {
					current = null;
					clearTimeout(timer);
				}
				options.onClose?.();
			},
		});
		current = mine;
		update();
		return close;
	}
	return {
		thumbnail, picture, figure, dispatch, world, open, update,
		/** What other parts can open, set by createIslands */
		links: { forgeIslands: () => {}, islands: () => {} },
		/** Yes or no, no is the default. */
		ask(title: string, name: string, onYes: () => void, options: { readonly valid?: () => boolean; readonly onClose?: () => void } = {}) {
			return open({
				title, className: "ui-question", alert: true, onClose: options.onClose,
				content(signal, close) {
					const no = button("ui-brown", signal, close, texts.no);
					const yes = button("ui-brown", signal, () => { onYes(); close(); }, texts.yes);
					return {
						nodes: [element("p", "", name), element("div", "ui-buttons", yes, no)],
						focus: no,
						update: () => options.valid?.() === false ? false : undefined,
					};
				},
			});
		},
		busy: () => !dialogs.layer.hidden,
		close: () => current?.close(),
	};
}

/** An amount with the picture of the resource. */
export const price = ({ resource, amount }: Price) =>
	element("span", "ui-price", texts.number(amount), " ", icon(resource, texts.resources[resource]));

/** Green button to pay for something. */
export function payButton(signal: AbortSignal, label: string, cost: Price, onClick: () => void, create = order) {
	return create("ui-green", signal, onClick, `${label} `, price(cost));
}

/** Why this can not be paid, null: it can. */
export function tooExpensive(world: World, prices: readonly Price[]): string | null {
	const missing = prices.find(({ resource, amount }) => world.status.resources[resource] < amount);
	return missing ? texts.needsMore(texts.resources[missing.resource]) : null;
}
