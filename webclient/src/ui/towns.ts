// The villages of the player, and how to get the second one: PopupRaceSelector.
import { block, button, element } from "./dom.ts";
import { texts } from "./texts.ts";
import { payButton, tooExpensive } from "./windows.ts";
import type { Windows } from "./windows.ts";
import type { World } from "../game/types.ts";

type Race = World["status"]["towns"]["list"][number]["race"];

const PICTURES: Readonly<Record<Race, string>> = { humans: "townHuman.png", trolls: "townTroll.png" };
const SECOND = 1;

export function openTowns(windows: Windows, onTravel: (town: number) => void) {
	let isBuying = false;
	windows.open({
		title: texts.selectTown,
		className: "ui-plated ui-towns",
		content(signal, close) {
			const row = element("div", "ui-town-row");
			const travel = (town: number) => { close(); onTravel(town); };
			let shown = "";

			function card(race: Race, ...below: Node[]) {
				const picture = windows.picture(PICTURES[race], "ui-town-picture");
				return element("section", "ui-town", picture, element("h3", "", texts.races[race]), ...below);
			}
			return {
				nodes: [row],
				update() {
					const world = windows.world();
					if (!world || world.status.island) return false;
					const { towns: { current, list, offer }, level } = world.status;
					if (isBuying && list.length > SECOND) {	// the original travels there at once
						isBuying = false;
						queueMicrotask(() => travel(SECOND));
						return;
					}
					const reasons = offer?.prices.map(price => level < offer.level ? texts.needsLevel(texts.number(offer.level)) : tooExpensive(world, [price])) ?? [];
					const key = JSON.stringify([current, list, offer, reasons]);
					if (key === shown) return;
					shown = key;
					const focused = row.contains(document.activeElement);
					row.replaceChildren(...list.map((town, number) => {
						const go = button("ui-brown", signal, () => { if (number !== current) travel(number); }, number === current ? texts.townHere : texts.travel);
						if (number === current) block(go, texts.townHere);
						go.setAttribute("aria-label", `${go.textContent}: ${texts.races[town.race]}`);
						return card(town.race, element("p", "", texts.townLevel(texts.number(town.level))), go);
					}));
					if (offer) {
						row.append(card("trolls", element("p", "ui-town-hint", texts.unlockTownHint), ...offer.prices.map((price, i) => {
							const pay = payButton(signal, texts.unlockTown, price, () => {
								isBuying = true;
								windows.dispatch({ type: "buyTown", resource: price.resource === "cash" ? "cash" : "gold" });
							});
							block(pay, reasons[i]!);
							return pay;
						})));
					}
					if (focused) row.querySelector("button")?.focus();
				},
			};
		},
	});
}
