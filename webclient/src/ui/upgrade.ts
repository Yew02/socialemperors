// The question before a building is replaced by the next better one.
import { block, button, element, setText } from "./dom.ts";
import { icon } from "./icons.ts";
import { texts } from "./texts.ts";
import { price, tooExpensive } from "./windows.ts";
import type { Windows } from "./windows.ts";
import type { Kind } from "../game/types.ts";

export function openUpgrade(windows: Windows, id: number) {
	const now = windows.world()?.things.get(id)?.kind, upgrade = now?.upgrade;
	if (!now || !upgrade) return;
	const next = windows.world()?.kind(upgrade.kind);
	const picture = (name: string, kind: Kind | null | undefined) =>
		element("figure", "", kind ? element("div", "ui-portrait", windows.thumbnail(kind)) : "", element("figcaption", "", name));
	windows.open({
		title: texts.upgradeQuestion(upgrade.name),
		className: "ui-question ui-upgrade",
		alert: true,
		content(signal, close) {
			const reason = element("p", "ui-reason");
			const no = button("ui-brown", signal, close, texts.no);
			const yes = button("ui-brown", signal, () => {
				if (yes.getAttribute("aria-disabled") === "true") return;
				windows.dispatch({ type: "upgrade", id });
				close();
			}, texts.yes);
			return {
				nodes: [
					element("div", "ui-steps", picture(now.name, now), icon("upgrade"), picture(upgrade.name, next)),
					element("p", "", texts.cost, " ", price(upgrade.price)), reason,
					element("div", "ui-buttons", yes, no),
				],
				focus: no,
				update() {
					const world = windows.world(), thing = world?.things.get(id);
					if (!world || thing?.kind.id !== now.id || !thing.own) return false;
					const problem = world.status.level < upgrade.level ? texts.upgradeLevel(texts.number(upgrade.level)) : tooExpensive(world, [upgrade.price]);
					setText(reason, problem ?? "");
					block(yes, problem);
				},
			};
		},
	});
}
