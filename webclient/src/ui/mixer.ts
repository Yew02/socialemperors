// Two units become a new one, PopupSoulMixer of the original.
import { block, element, order, setText } from "./dom.ts";
import { nextSecond } from "./part.ts";
import noSoul from "./original/no-soul.webp";
import { clock, texts } from "./texts.ts";
import { price, tooExpensive } from "./windows.ts";
import type { Windows } from "./windows.ts";
import type { Price } from "../game/types.ts";

/** A button with a price that can change. */
function withPrice(target: HTMLElement) {
	const cost = element("span");
	target.append(" ", cost);
	let shown = "";
	return (now: Price) => {
		const key = JSON.stringify(now);
		if (key !== shown) cost.replaceChildren(price(now));
		shown = key;
	};
}

export function openMixer(windows: Windows, id: number) {
	const thing = () => windows.world()?.things.get(id);
	if (!thing()?.activity) return;
	windows.open({
		title: texts.mixer,
		className: "ui-mixer",
		content(signal) {
			const souls = [0, 1].map(i => {
				let shown: number | null | undefined;
				const name = element("span", "ui-soul-name"), frame = element("span", "ui-soul");
				const out = order("ui-cancel", signal, () => { if (shown != null) windows.dispatch({ type: "leave", id, kind: shown }); });
				return {
					box: element("div", "", name, frame, out),
					show(unit: number | null, busy: boolean) {
						out.hidden = unit === null || busy;
						if (unit === shown) return;
						shown = unit;
						const kind = unit === null ? null : windows.world()?.kind(unit);
						setText(name, unit === null ? texts.noSoul : kind?.name ?? texts.unknownValue);
						out.setAttribute("aria-label", texts.sendOut(name.textContent!));
						const empty = element("img");
						empty.src = noSoul;
						empty.alt = "";
						frame.replaceChildren(kind ? windows.thumbnail(kind) : empty);
						frame.classList.toggle("ui-second", i === 1);
					},
				};
			});
			const result = element("div", "ui-soul ui-result", "?"), hint = element("p", "ui-mix-hint", texts.chooseSouls), time = element("strong");
			const mix = order("ui-mix", signal, () => windows.dispatch({ type: "mix", id }), texts.startMixing);
			const speedUp = order("ui-green", signal, () => windows.dispatch({ type: "speedUp", id }), texts.speedUp);
			const mixPrice = withPrice(mix), speedPrice = withPrice(speedUp);
			const remaining = element("div", "ui-remaining", element("span", "", texts.remaining), time, speedUp);
			return {
				nodes: [element("div", "ui-souls", souls[0]!.box, element("div", "ui-mix-middle", result, hint, mix, remaining), souls[1]!.box), element("p", "ui-mix-text", texts.mixerHint)],
				update() {
					const world = windows.world(), activity = thing()?.activity;
					if (!world || !activity) return false;
					const { inside, mix: cost, training } = activity;
					souls.forEach((soul, i) => soul.show(inside[i] ?? null, world.status.readOnly || training !== null));
					result.hidden = remaining.hidden = !training;
					mix.hidden = !cost || training !== null;
					hint.hidden = training !== null || cost !== null;
					if (cost) {
						mixPrice(cost);
						block(mix, world.status.readOnly ? texts.readOnly : tooExpensive(world, [cost]));
					}
					if (!training) return;
					speedPrice(training.speedUp);
					block(speedUp, world.status.readOnly ? texts.readOnly : tooExpensive(world, [training.speedUp]));
					const rest = Math.max(0, training.ready - world.time());
					setText(time, clock(rest));
					if (rest > 0) return nextSecond(rest);
				},
			};
		},
	});
}
