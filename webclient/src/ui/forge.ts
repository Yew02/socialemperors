// The Hell's Forge, PopupIslandForge of the original: six materials, the sword that shows the progress, and two dragons.
import { block, button, element, order, setText } from "./dom.ts";
import { withBubble } from "./facts.ts";
import done from "./original/forge-done.webp";
import sword from "./original/forge-sword.webp";
import { nextSecond } from "./part.ts";
import { clock, texts } from "./texts.ts";
import { price, tooExpensive } from "./windows.ts";
import type { Windows } from "./windows.ts";
import type { Forge, Price } from "../game/types.ts";

const COPPER = 1, HAMMER = 6;
const HANDLE = 44, STEP = 35, HEIGHT = 430;	// px of the sword: below the 10, for every 10, all of it
const files = import.meta.glob<string>("./original/forge-?.webp", { eager: true, import: "default" });

/** The picture of a material */
export function material(id: number) {
	const picture = element("img", "ui-material");
	picture.src = files[`./original/forge-${id}.webp`] ?? "";
	picture.alt = "";
	return picture;
}

/** A label with a price that can change. */
function labelled(target: HTMLElement, label: string) {
	let shown = "";
	return (cost: Price | null) => {
		const key = JSON.stringify(cost);
		target.hidden = !cost;
		if (cost && key !== shown) target.replaceChildren(`${label} `, price(cost));
		shown = key;
	};
}

export function openForge(windows: Windows) {
	const find = () => windows.world()?.status.forge ?? null;
	const first = find();
	if (!first) return;
	windows.open({
		title: texts.forge,
		className: "ui-forge",
		content(signal) {
			const send = (what: "buy" | "skip" | "take" | "prize" | "all", id = 0) => () => windows.dispatch({ type: "forge", do: what, id });
			const box = element("div", "ui-forge-body"), info = withBubble(box, signal);
			const items = first.items.map(({ id, name, text }) => {
				const count = element("span", "ui-forge-count"), time = element("strong", "ui-forge-time");
				const go = id === COPPER ? button("ui-green", signal, () => windows.links.forgeIslands(), texts.forgeIslands)
					: id === HAMMER ? order("ui-green", signal, send("take", id), texts.forgeHammer) : null;
				const buy = order("ui-green", signal, send("buy", id)), skip = order("ui-green", signal, send("skip", id));
				const showBuy = labelled(buy, texts.buyOne), showSkip = labelled(skip, texts.speedUp);
				const hint = element("span", "ui-forge-hint", element("strong", "", name), text);
				hint.id = `ui-forge-${id}`;
				const picture = element("div", "ui-forge-picture", material(id), count, hint);
				picture.tabIndex = 0;
				picture.setAttribute("role", "img");
				picture.setAttribute("aria-label", name);
				picture.setAttribute("aria-describedby", hint.id);
				const node = element("li", `ui-forge-${id}`, picture, element("span", "ui-forge-name", name), time, ...go ? [go] : [], buy, skip);
				return { node, update(now: Forge["items"][number]): number {
					const world = windows.world()!, rest = now.ready === null ? 0 : Math.max(0, now.ready - world.time()), isDone = now.count >= now.needed;
					setText(count, `${texts.number(now.count)}/${texts.number(now.needed)}`);
					node.classList.toggle("ui-done", isDone);
					setText(time, clock(rest));
					time.hidden = rest <= 0;
					if (go) go.hidden = isDone || rest > 0;
					showSkip(rest > 0 ? now.skip : null);
					showBuy(now.price);
					if (now.price) block(buy, tooExpensive(world, [now.price]));
					if (now.skip) block(skip, tooExpensive(world, [now.skip]));
					return rest;
				} };
			});
			const prizes = first.prizes.map(({ kind: id }, i) => {
				const kind = windows.world()?.kind(id), get = order("ui-brown", signal, send("prize", id), texts.forgeTake);
				const area = element("div", "ui-forge-area");
				area.tabIndex = 0;
				area.setAttribute("aria-label", kind?.name ?? texts.unknownValue);
				if (kind) info.of(kind, area);
				const node = element("div", `ui-forge-prize ui-forge-prize-${i + 1}`, area, get);
				return { node, update({ needed, taken }: Forge["prizes"][number], progress: number) {
					node.classList.toggle("ui-taken", taken);
					get.hidden = taken || progress < needed;
				} };
			});
			const blade = element("img", "ui-forge-sword"), progress = element("strong"), all = order("ui-green ui-forge-all", signal, send("all")), showAll = labelled(all, texts.forgeAll);
			blade.alt = "";
			box.append(blade, element("p", "ui-forge-text", texts.forgeText), ...prizes.map(({ node }) => node), element("ul", "", ...items.map(({ node }) => node)),
				element("p", "ui-forge-progress", texts.progress, " ", progress), all);
			return {
				nodes: [box, info.bubble],
				update() {
					const now = find();
					if (!now) return false;
					const steps = Math.floor(now.progress / 10), [lower] = now.prizes;
					const isWhole = lower !== undefined && now.progress >= lower.needed, address = now.progress >= now.total ? done : sword;
					if (blade.getAttribute("src") !== address) blade.src = address;
					blade.hidden = steps === 0;
					blade.classList.toggle("ui-whole", isWhole);
					blade.style.setProperty("--height", `${Math.min(HEIGHT, HANDLE + STEP * steps)}px`);
					setText(progress, `${texts.number(now.progress)}/${texts.number(now.total)}`);
					now.prizes.forEach((prize, i) => prizes[i]?.update(prize, now.progress));
					showAll(now.all);
					if (now.all) block(all, tooExpensive(windows.world()!, [now.all]));
					const waiting = now.items.flatMap((item, i) => items[i]?.update(item) || []);
					if (windows.world()!.status.readOnly) for (const one of box.querySelectorAll("button")) block(one, texts.readOnly);
					if (waiting.length) return nextSecond(Math.min(...waiting));
				},
			};
		},
	});
}
