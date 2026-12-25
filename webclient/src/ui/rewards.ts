// What the player got from a pack, an offer, a nest or for playing every day. PopupOpenPack of the original shows one
// unit after another and loads an animation for each: here all cards turn within a second, and a click shows them at once.
import { block, button, element } from "./dom.ts";
import { largeIcon } from "./icons.ts";
import { texts } from "./texts.ts";
import { payButton, tooExpensive } from "./windows.ts";
import type { Windows } from "./windows.ts";
import type { Action, GameEvent, Kind, Price, Reward } from "../game/types.ts";

export type KindOf = (id: number) => Kind | null;
export interface Purchase { readonly action: Action; readonly price: Price }

const TURN_MS = 90, ALL_MS = 700;	// between two cards, and for all of them

/** Picture and amount. */
export function rewardPicture(windows: Windows, reward: Reward, kindOf: KindOf): Node[] {
	if ("resource" in reward) return [largeIcon(reward.resource, texts.rewards[reward.resource]), element("span", "ui-count", texts.number(reward.amount))];
	const kind = kindOf(reward.kind), count = reward.count > 1 ? [element("span", "ui-count", `×${texts.number(reward.count)}`)] : [];
	return [kind ? windows.thumbnail(kind, kind.name) : element("span", "ui-thumb", "?"), ...count];
}

/** The golden card of a unit. note: for example the chance */
export function unitCard(windows: Windows, kind: Kind | null, count = 1, note = "") {
	return element("div", "ui-unit-card", kind ? windows.thumbnail(kind) : element("span", "ui-thumb", "?"),
		...count > 1 ? [element("span", "ui-count", `×${texts.number(count)}`)] : [],
		element("span", "ui-unit-name", kind?.name ?? texts.unknownValue), ...note ? [element("span", "ui-note", note)] : []);
}

export function openRewards(windows: Windows, { by, rewards }: Extract<GameEvent, { type: "got" }>, openStorage: () => void, again: Purchase | null) {
	const kindOf: KindOf = id => windows.world()?.kind(id) ?? null;
	// the units of a treasure come to the map
	const units = rewards.some(reward => "kind" in reward && (by !== "collect" || kindOf(reward.kind)?.unit === false));
	windows.open({
		title: by === "claimDaily" ? texts.daily : by === "collect" ? texts.treasure : texts.congratulations,
		className: "ui-pack-window ui-opening",
		content(signal, close) {
			const step = Math.min(TURN_MS, ALL_MS / Math.max(1, rewards.length));
			const cards = element("ul", "ui-got", ...rewards.map((reward, i) => {
				const card = element("li", "", "kind" in reward ? unitCard(windows, kindOf(reward.kind), reward.count)
					: element("div", "ui-got-resource", ...rewardPicture(windows, reward, kindOf), element("span", "ui-unit-name", texts.rewards[reward.resource])));
				card.style.animationDelay = `${Math.round(i * step)}ms`;
				return card;
			}));
			const show = () => cards.classList.add("ui-shown");
			window.addEventListener("pointerdown", show, { signal, capture: true });
			window.addEventListener("keydown", show, { signal, capture: true });

			const pay = again && payButton(signal, texts.buyAgain, again.price, () => windows.dispatch(again.action));
			const done = units ? button("ui-brown", signal, openStorage, texts.openStorage) : button("ui-brown", signal, close, texts.ok);
			return {
				nodes: [element("p", "ui-won", texts.youWon), cards, ...units ? [element("p", "", texts.inStorage)] : [], element("div", "ui-foot", ...pay ? [pay] : [], done)],
				focus: done,
				update() {
					const world = windows.world();
					if (world && pay) block(pay, tooExpensive(world, [again.price]));
				},
			};
		},
	});
}
