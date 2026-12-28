// Two units become a new one, PopupSoulMixer of the original.
import { block, element, order, setText } from "./dom.ts";
import { nextSecond } from "./part.ts";
import noSoul from "./original/no-soul.webp";
import { createSoulChooser } from "./soulChooser.ts";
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
	let hideChooser = () => false;
	windows.open({
		title: texts.mixer,
		className: "ui-mixer",
		onEscape: () => hideChooser(),
		content(signal) {
			/** What is on the left and on the right. The server only knows an order. */
			const places: (number | null)[] = [null, null];
			let wanted = 0;	// the place that the player chooses for
			function arrange(inside: readonly number[]) {
				const rest = [...inside];
				places.forEach((kind, i) => {
					const at = kind === null ? -1 : rest.indexOf(kind);
					if (at < 0) places[i] = null;
					else rest.splice(at, 1);
				});
				for (const kind of rest) {
					const free = places[wanted] === null ? wanted : places.indexOf(null);
					if (free >= 0) places[free] = kind;
				}
			}
			const chooser = createSoulChooser(windows, signal, () => thing()?.kind.accepts ?? null,
				kind => windows.dispatch({ type: "put", id, kind, instead: places[wanted] ?? null }));
			hideChooser = chooser.hide;
			/** Asks first if better results were bought, then this one comes out. */
			function loses(kind: number) {
				if ((thing()?.activity?.mix?.amount ?? 0) <= 1) return false;	// the price of the first one
				windows.ask(texts.house.powerUp, texts.house.losePowerUps, () => windows.dispatch({ type: "leave", id, kind }), { onClose: () => queueMicrotask(() => openMixer(windows, id)) });
				return true;
			}
			const souls = [0, 1].map(i => {
				let shown: number | null | undefined;
				const name = element("span", "ui-soul-name"), frame = element("span", "ui-soul");
				const out = order("ui-soul-out", signal, () => { if (shown != null && !loses(shown)) windows.dispatch({ type: "leave", id, kind: shown }); });
				const choose = order("ui-soul-choose", signal, () => {
					if (shown != null && loses(shown)) return;
					wanted = i;
					chooser.open(choose);
				}, texts.selectSoul);
				return {
					box: element("div", "", name, element("div", "ui-soul-place", frame, out), choose),
					show(unit: number | null, busy: boolean) {
						choose.hidden = busy;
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
			const result = element("div", "ui-result"), hint = element("p", "ui-mix-hint", texts.chooseSouls), time = element("strong");
			const mix = order("ui-mix", signal, () => windows.dispatch({ type: "mix", id }), texts.startMixing);
			const powerUp = order("ui-green ui-power-up", signal, () => windows.dispatch({ type: "powerUp", id }), texts.house.powerUp);
			let shadow: number | null = null;
			const speedUp = order("ui-green", signal, () => windows.dispatch({ type: "speedUp", id }), texts.speedUp);
			const powerPrice = withPrice(powerUp), speedPrice = withPrice(speedUp);
			const remaining = element("div", "ui-remaining", element("span", "", texts.remaining), time, speedUp);
			return {
				nodes: [element("div", "ui-souls", souls[0]!.box, element("div", "ui-mix-middle", result, hint, powerUp, mix, remaining), souls[1]!.box), element("p", "ui-mix-text", texts.mixerHint), chooser.box],
				update() {
					const world = windows.world(), activity = thing()?.activity;
					if (!world || !activity) return false;
					const { inside, mix: cost, training } = activity;
					const busy = world.status.readOnly || training !== null;
					arrange(inside);
					souls.forEach((soul, i) => soul.show(places[i]!, busy));
					if (busy) chooser.hide();
					else chooser.update();
					const kind = activity.result === null ? null : world.kind(activity.result);
					if (activity.result !== shadow) {
						shadow = activity.result;
						result.replaceChildren(...kind ? [windows.figure(kind, texts.mixResult)] : []);
					}
					result.hidden = !kind;
					remaining.hidden = !training;
					powerUp.hidden = mix.hidden = !cost || training !== null;
					hint.hidden = training !== null || cost !== null;
					if (cost) {
						powerPrice(cost);
						block(mix, world.status.readOnly ? texts.readOnly : null);
						block(powerUp, world.status.readOnly ? texts.readOnly : tooExpensive(world, [cost]));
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
