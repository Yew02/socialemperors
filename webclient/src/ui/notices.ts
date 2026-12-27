// Short messages about what just happened, and the window for what can only be solved by opening the village again.
import type { Dialogs } from "./dialog.ts";
import { button, element, setText } from "./dom.ts";
import { icon } from "./icons.ts";
import { texts } from "./texts.ts";
import type { Piece, Price, Refusal, Resource } from "../game/types.ts";

const REFUSED_MS = 4500;
const COLLECTED_MS = 2500;

/** @param over for refusals while a window is open: everything behind it is dark */
export function createNotices(dialogs: Dialogs, over: HTMLElement, onReload: () => void) {
	const refused = element("p", "ui-notice ui-refused"), collected = element("p", "ui-notice ui-collected");
	const box = element("div", "ui-notices");
	// Stays in the page while empty: screen readers only announce changes of an element they already know.
	box.setAttribute("role", "log");
	box.setAttribute("aria-live", "polite");
	const sums = new Map<Resource, number>();
	let refusedTimer: ReturnType<typeof setTimeout> | undefined, collectedTimer: ReturnType<typeof setTimeout> | undefined;
	let lost: { readonly reason: Refusal; readonly close: () => void } | null = null;

	const hideRefused = () => refused.remove();
	const hideCollected = () => { sums.clear(); collected.remove(); };

	function say(text: string, isBad = true) {
		setText(refused, text);
		refused.classList.toggle("ui-refused", isBad);
		(dialogs.layer.hidden ? box : over).append(refused);
		clearTimeout(refusedTimer);
		refusedTimer = setTimeout(hideRefused, REFUSED_MS);
	}

	return {
		box,
		say: (text: string) => say(text),
		refuse(reason: Refusal, resource?: Resource) {
			if (reason === "takenOver" || reason === "offline") {
				// Several commands can fail together. That the village is open elsewhere explains more.
				if (lost?.reason === reason || lost?.reason === "takenOver") return;
				const close = dialogs.open({
					title: reason === "offline" ? texts.offlineTitle : texts.takenOverTitle,
					className: "ui-question",
					alert: true,
					fixed: true,
					content(signal) {
						const reload = button("ui-brown", signal, onReload, texts.reload);
						return { nodes: [element("p", "", texts.refusals[reason]), element("div", "ui-buttons", reload)], focus: reload };
					},
				});
				lost = { reason, close };
				return;
			}
			say(reason === "notEnough" && resource ? texts.missingResource(texts.resources[resource]) : texts.refusals[reason]);
		},
		collect({ resource, amount }: Price) {
			sums.set(resource, (sums.get(resource) ?? 0) + amount);
			collected.replaceChildren(...[...sums].flatMap(([name, sum], i) =>
				[i ? texts.and : "", icon(name), " ", texts.gained(texts.number(sum), texts.resources[name])]));
			box.prepend(collected);
			clearTimeout(collectedTimer);
			collectedTimer = setTimeout(hideCollected, COLLECTED_MS);
		},
		/** Part of a collection */
		found({ name, of, owned, count }: Piece) { say(texts.found(name, of, `${texts.number(owned)}/${texts.number(count)}`), false); },
		stop() {
			clearTimeout(refusedTimer);
			clearTimeout(collectedTimer);
			hideRefused();
			hideCollected();
			lost?.close();
			lost = null;
		},
	};
}
