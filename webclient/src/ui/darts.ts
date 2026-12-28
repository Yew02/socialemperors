// The darts, PopupDarts of the original: a unit in every balloon, the first dart of a day is free.
import { block, button, element, setText } from "./dom.ts";
import { withBubble } from "./facts.ts";
import arrow from "./original/dart.webp";
import { nextSecond } from "./part.ts";
import { texts } from "./texts.ts";
import { payButton, price as priceOf, tooExpensive } from "./windows.ts";
import type { Windows } from "./windows.ts";
import type { World } from "../game/types.ts";

// from the first to the last in PopupDartsMC: red, green, orange, blue
const COLORS = [1, 2, 1, 3, 4, 3, 3, 1, 2, 3, 4, 4, 2, 4, 1, 4, 1, 1, 2, 3, 2, 3, 4, 1, 4];
const files = import.meta.glob<string>("./original/balloon-?.webp", { eager: true, import: "default" });
const text = texts.house;

function image(address: string, className = "") {
	const picture = element("img", className);
	picture.src = address;
	picture.alt = "";
	picture.draggable = false;
	return picture;
}

export function openDarts(windows: Windows) {
	const find = (world: World | null) => world?.status.darts ?? null, first = find(windows.world());
	if (!first) return;
	windows.open({
		title: text.darts,
		className: "ui-plated ui-darts",
		content(signal) {
			let throwing = false;
			const box = element("div", "ui-darts-body"), info = withBubble(box, signal);
			const balloons = Array.from({ length: first.count }, (_, i) => {
				const one = button("ui-balloon", signal, () => {
					if (!throwing || one.getAttribute("aria-disabled") === "true") return;
					throwing = false;
					one.classList.add("ui-hit");
					windows.dispatch({ type: "house", do: "dart", id: i });
					windows.update();
				}, image(files[`./original/balloon-${COLORS[i % COLORS.length]}.webp`] ?? ""));
				one.setAttribute("aria-label", `${text.balloon} ${i + 1}`);
				return one;
			});
			const card = (id: number) => {
				const world = windows.world()!, kind = world.kind(id), node = element("li", "ui-dart-prize");
				if (kind) node.append(windows.thumbnail(kind), element("strong", "", kind.name)), info.of(kind, node);
				return node;
			};
			const prizes = first.prizes.map(card), extra = card(first.extra);
			extra.classList.add("ui-dart-extra");
			const board = element("div", "ui-darts-board", ...balloons), hint = element("p"), won = element("div", "ui-darts-won"), price = element("span");
			const play = payButton(signal, "", { resource: "cash", amount: 0 }, () => { throwing = true; windows.update(); });
			play.className = "ui-blue";
			const until = element("p", "ui-darts-until");
			let shownPrice = "", last = first.shot.length;
			box.append(element("div", "ui-darts-top", board, element("div", "ui-darts-side", element("div", "ui-paper", hint, won), element("div", "ui-darts-play", image(arrow), play), until)),
				element("p", "ui-darts-extra", text.dartsExtra), element("ul", "ui-darts-prizes", ...prizes, element("li", "ui-darts-arrow", "➜"), extra));
			return {
				nodes: [box, info.bubble],
				focus: play,
				update() {
					const world = windows.world(), now = find(world);
					if (!world || !now || now.prizes.join() !== first.prizes.join()) return false;	// another week
					const popped = new Map(now.shot.map(({ balloon, prize }) => [balloon, prize])), isOver = popped.size >= now.count;
					balloons.forEach((balloon, i) => {
						balloon.classList.toggle("ui-popped", popped.has(i));
						if (popped.has(i) || !throwing) balloon.classList.remove("ui-hit");
						block(balloon, popped.has(i) || !throwing ? text.dartsPlay : null);
						if (popped.has(i)) balloon.replaceChildren();
					});
					box.classList.toggle("ui-throwing", throwing);
					const found = new Set(popped.values());
					prizes.forEach((prize, i) => prize.classList.toggle("ui-here", found.has(i)));
					extra.classList.toggle("ui-here", now.hasExtra);
					if (now.shot.length > last) {
						const kind = world.kind(now.prizes[now.shot.at(-1)!.prize] ?? 0);
						if (kind) won.replaceChildren(windows.thumbnail(kind), element("strong", "", kind.name));
					}
					last = now.shot.length;
					setText(hint, isOver ? text.dartsEnd : throwing ? text.dartsThrow : text.dartsText);
					play.parentElement!.hidden = isOver;
					const key = JSON.stringify(now.price);
					if (key !== shownPrice) {
						shownPrice = key;
						price.replaceChildren(...now.price ? [priceOf(now.price)] : [text.dartsFree]);
						play.replaceChildren(`${text.dartsPlay} `, price);
					}
					block(play, world.status.readOnly ? texts.readOnly : throwing ? text.dartsThrow : now.price && tooExpensive(world, [now.price]));
					until.hidden = now.until === null;
					if (now.until === null) return;
					const rest = Math.max(0, now.until - world.time());
					setText(until, `${text.dartsNew} ${texts.duration(rest)}`);
					return nextSecond(rest);
				},
			};
		},
	});
}
