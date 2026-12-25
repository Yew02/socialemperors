// The nests for dragons and monsters, PopupDragons, PopupMonstersNest and PopupInactiveNest of the original.
import { block, element, order, setText } from "./dom.ts";
import { withBubble } from "./facts.ts";
import dragonsNone from "./original/dragons-none.webp";
import lock from "./original/lock.webp";
import monstersNone from "./original/monsters-none.webp";
import { nextSecond } from "./part.ts";
import { clock, texts } from "./texts.ts";
import { price, tooExpensive } from "./windows.ts";
import type { Windows } from "./windows.ts";
import type { Nest } from "../game/types.ts";

function picture(address: string, className: string) {
	const result = element("img", className);
	result.src = address;
	result.alt = "";
	return result;
}

export function openNest(windows: Windows, nest: "dragons" | "monsters") {
	const words = texts.nests[nest], find = () => windows.world()?.status[nest];
	if (!find()) return;
	windows.open({
		title: words.title,
		className: "ui-plated ui-nest",
		content(signal) {
			const box = element("div", "ui-nest-body"), info = withBubble(box, signal);
			let shown = "", refresh: (now: Nest) => number | void = () => {};

			/** Has to be bought, or there is nothing left. */
			function inactive({ activate }: Nest) {
				const buttons = (activate ?? []).map(cost => ({ cost, button: order("ui-blue ui-start", signal,
					() => windows.dispatch({ type: "nest", nest, do: "activate", resource: cost.resource }), `${texts.nestStart} `, price(cost)) }));
				box.replaceChildren(element("p", "", activate ? texts.nestHint : texts.nestEmpty),
					picture(nest === "dragons" ? dragonsNone : monstersNone, "ui-nest-image"), element("div", "ui-foot", ...buttons.map(({ button }) => button)));
				refresh = () => { for (const { cost, button } of buttons) block(button, tooExpensive(windows.world()!, [cost])); };
			}
			function active({ kind: id, steps }: Nest) {
				const kind = id === null ? null : windows.world()?.kind(id);
				const fill = element("span", "ui-fill"), count = element("span", "ui-number"), time = element("strong"), cost = element("span");
				const care = order("ui-blue ui-care", signal, () => windows.dispatch({ type: "nest", nest, do: find()?.step === steps ? "take" : "step" }));
				const skip = order("ui-green", signal, () => windows.dispatch({ type: "nest", nest, do: "skip" }), `${texts.speedUp} `, cost);
				const countdown = element("div", "ui-countdown", element("span", "", texts.finishesIn), time, skip);
				const portrait = element("div", "ui-hatching", kind ? windows.thumbnail(kind) : "?", picture(lock, "ui-lock"));
				if (kind) info.of(kind, portrait);
				info.hide();
				box.replaceChildren(
					element("p", "ui-nest-progress", texts.progress, element("span", "ui-nest-bar", fill), count),
					element("div", "ui-nest-middle", element("figure", "", portrait, element("figcaption", "", kind?.name ?? texts.unknownValue)), countdown),
					element("p", "", words.hint), element("div", "ui-foot", care));
				let asked = "";
				refresh = now => {
					const world = windows.world()!, rest = now.ready === null ? 0 : Math.max(0, now.ready - world.time()), hatched = now.step >= steps;
					setText(count, `${texts.number(now.step)}/${texts.number(steps)}`);
					fill.style.width = `${Math.min(100, now.step / Math.max(1, steps) * 100)}%`;
					portrait.classList.toggle("ui-locked", !hatched || rest > 0);
					setText(care, hatched ? words.take : texts.takeCare);
					block(care, rest > 0 ? texts.refusals.notReady : null);
					countdown.hidden = rest <= 0;
					setText(time, clock(rest));
					skip.hidden = !now.skip;
					if (now.skip) {
						const key = JSON.stringify(now.skip);
						if (key !== asked) cost.replaceChildren(price(now.skip));
						asked = key;
						block(skip, tooExpensive(world, [now.skip]));
					}
					if (rest > 0) return nextSecond(rest);
				};
			}
			return {
				nodes: [box, info.bubble],
				update() {
					const now = find();
					if (!now) return false;
					const key = JSON.stringify([now.kind, now.activate, now.steps]);
					if (key !== shown) {
						shown = key;
						const focused = box.contains(document.activeElement);
						if (now.activate || now.kind === null) inactive(now);
						else active(now);
						if (focused) box.closest<HTMLElement>(".ui-dialog")?.focus();
					}
					const { readOnly } = windows.world()!.status, delay = refresh(now);
					if (readOnly) for (const one of box.querySelectorAll("button")) block(one, texts.readOnly);
					return delay;
				},
			};
		},
	});
}
