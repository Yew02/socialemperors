// Packs of units and special offers, UnitPacksTab and PopupShowPack of the original.
import { block, button, element, order } from "./dom.ts";
import { icon } from "./icons.ts";
import { rewardPicture, unitCard } from "./rewards.ts";
import { texts } from "./texts.ts";
import { price as priceTag, tooExpensive } from "./windows.ts";
import type { KindOf, Purchase } from "./rewards.ts";
import type { Windows } from "./windows.ts";
import type { Offer, Pack, Price, Status } from "../game/types.ts";

const THUMBS = 6;	// on the card of an offer

const percent = (chance: number) => `${chance >= 1 ? Math.round(chance) : Math.round(chance * 100) / 100}%`;

/** Some packs in the data of the game are not finished. */
const description = ({ text }: Pack) => /NOT SET UP|DO NOT BUY/i.test(text) ? "" : text;

/** Rounded up like on the server. */
const discounted = ({ resource, amount }: Price, count: number, less: number): Price =>
	({ resource, amount: Math.ceil(amount * count * (100 - less) / 100) });

/** Why it can not be bought at all, null: it can. */
export function packObstacle({ left, level }: Pack, status: Status): string | null {
	if (left !== null && left <= 0) return texts.limitReached;
	return status.level < level ? texts.needsLevel(texts.number(level)) : null;
}

export function packCard(windows: Windows, pack: Pack, signal: AbortSignal, onOpen: () => void) {
	const { name, image, price, left } = pack, text = description(pack);
	const reason = element("span", "ui-reason");
	const card = button("ui-pack", signal, onOpen, windows.picture(image, "ui-pack-image"),
		element("span", "ui-pack-text", text), ...left === null ? [] : [element("span", "ui-pack-left", texts.packsLeft(texts.number(Math.max(0, left))))],
		element("span", "ui-pack-name", name), priceTag(price), reason);
	return {
		card,
		update(status: Status) {
			reason.textContent = packObstacle(pack, status) ?? "";
			card.classList.toggle("ui-locked", reason.textContent !== "");
		},
	};
}

export function offerCard(windows: Windows, { price, rewards, choices, surprise }: Offer, kindOf: KindOf, signal: AbortSignal, onOpen: () => void) {
	const parts = [
		...rewards.map(reward => element("span", "ui-offer-part", ...rewardPicture(windows, reward, kindOf))),
		...choices.map(() => element("span", "ui-offer-part ui-question-mark", "?")),
		...surprise.length ? [element("span", "ui-offer-part ui-question-mark", "?")] : [],
	];
	const more = parts.length - THUMBS;
	return button("ui-pack ui-offer-card", signal, onOpen, element("span", "ui-offer-parts", ...parts.slice(0, THUMBS), more > 0 ? `+${more}` : ""),
		element("span", "ui-pack-name", texts.offer), priceTag(price));
}

/** The red button of the original with the price, and a line above it. */
function buyButton(signal: AbortSignal, label: string, price: Price, onClick: () => void) {
	const buy = order("ui-red", signal, onClick, texts.buy, " ", priceTag(price));
	buy.setAttribute("aria-label", `${label ? `${label}: ` : ""}${texts.buy} ${texts.number(price.amount)} ${texts.resources[price.resource]}`);
	return { buy, box: element("div", "ui-buy", ...label ? [element("span", "", label)] : [], buy) };
}

function chances(windows: Windows, units: Offer["surprise"], kindOf: KindOf) {
	return element("ul", "ui-chances", ...units.map(({ kind, chance }) => element("li", "", unitCard(windows, kindOf(kind), 1, percent(chance)))));
}

export function openPack(windows: Windows, pack: Pack, kindOf: KindOf, onBuy: (purchase: Purchase) => void, onClose: () => void) {
	const { id, name, price, left, discounts, units } = pack, text = description(pack);
	windows.open({
		title: name, className: "ui-pack-window", onClose,
		content(signal) {
			const counts = [{ count: 1, percent: 0 }, ...discounts.filter(({ count }) => count > 1 && (left === null || count <= left))];
			const buttons = counts.map(({ count, percent: less }) => {
				const cost = discounted(price, count, less);
				const label = texts.packs(count) + (less ? ` −${less}%` : "");
				return { cost, ...buyButton(signal, label, cost, () => onBuy({ action: { type: "buyPack", pack: id, count }, price: cost })) };
			});
			const sum = units.reduce((all, { chance }) => all + chance, 0), rest = !units.length ? texts.packAny : sum < 99.5 ? texts.packRest : "";	// the chances are rounded
			return {
				nodes: [
					...text ? [element("p", "", text)] : [], ...left === null ? [] : [element("p", "", texts.packsLeft(texts.number(Math.max(0, left))))],
					element("div", "ui-inside-pack", ...units.length ? [element("h3", "", texts.packUnits), chances(windows, units, kindOf)] : [],
						...rest ? [element("p", "", rest)] : []),
					element("div", "ui-foot", ...buttons.map(({ box }) => box)),
				],
				focus: buttons[0]!.buy,
				update() {
					const world = windows.world();
					if (world) for (const { buy, cost } of buttons) block(buy, packObstacle(pack, world.status) ?? tooExpensive(world, [cost]));
				},
			};
		},
	});
}

export function openOffer(windows: Windows, { id, price, rewards, choices, surprise }: Offer, kindOf: KindOf, onBuy: (purchase: Purchase) => void, onClose: () => void) {
	windows.open({
		title: texts.offer, className: "ui-pack-window", onClose,
		content(signal) {
			const picks: (number | undefined)[] = choices.map(list => list.length === 1 ? list[0] : undefined);
			const update = () => {
				const world = windows.world();
				if (world) block(buy, picks.includes(undefined) ? texts.pickFirst : tooExpensive(world, [price]));
			};
			const { buy, box } = buyButton(signal, "", price, () => {
				const chosen = picks.filter(pick => pick !== undefined);
				if (chosen.length === choices.length) onBuy({ action: { type: "buyOffer", offer: id, picks: chosen }, price });
			});
			const lists = choices.map((list, i) => {
				const options = list.map(unit => {
					const option = button("ui-pick", signal, () => {
						picks[i] = unit;
						for (const [n, one] of options.entries()) one.setAttribute("aria-pressed", String(list[n] === unit));
						update();
					}, unitCard(windows, kindOf(unit)), icon("done"));
					option.setAttribute("aria-pressed", String(picks[i] === unit));
					return option;
				});
				const group = element("div", "ui-chances", ...options);
				group.setAttribute("role", "group");
				group.setAttribute("aria-label", texts.pickOne);
				return [element("h3", "", texts.pickOne), group];
			});
			return {
				nodes: [
					element("div", "ui-inside-pack",
						...rewards.length ? [element("ul", "ui-chances", ...rewards.map(reward => element("li", "", "kind" in reward
							? unitCard(windows, kindOf(reward.kind), reward.count)
							: element("div", "ui-got-resource", ...rewardPicture(windows, reward, kindOf), element("span", "ui-unit-name", texts.rewards[reward.resource])))))] : [],
						...lists.flat(),
						...surprise.length ? [element("h3", "", texts.surprise), chances(windows, surprise, kindOf)] : []),
					element("div", "ui-foot", box),
				],
				update,
			};
		},
	});
}
