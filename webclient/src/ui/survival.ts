// The survival arenas: PopupSurvival, what is seen meanwhile (GuiMC.barraAttackArriba, frame 5) and PopupSurvivalResults of the original.
import { block, button, element, order, setText } from "./dom.ts";
import { withBubble } from "./facts.ts";
import { icon } from "./icons.ts";
import { nextSecond } from "./part.ts";
import { clock, texts } from "./texts.ts";
import { payButton, tooExpensive } from "./windows.ts";
import type { UiOptions } from "./types.ts";
import type { Windows } from "./windows.ts";
import type { Island, Refusal } from "../game/types.ts";

const HEARTS = 3;

/** With hours, as in the original */
export const long = (seconds: number) => seconds < 3600 ? `00:${clock(seconds)}` : clock(seconds);

export function openArenas(windows: Windows, onDepart: UiOptions["onDepart"], refuse: (reason: Refusal) => void, back: () => void) {
	const find = () => windows.world()?.status.survival ?? null;
	const first = find();
	if (!first) return;
	windows.open({
		title: texts.arenas, className: "ui-plated ui-arenas",
		content(signal) {
			let leaving = false;
			const hearts = element("span", "ui-arena-hearts"), next = element("span", "ui-arena-next");
			hearts.setAttribute("role", "img");
			const buy = payButton(signal, texts.buyLife, first.price, () => windows.dispatch({ type: "buyLife" }));
			const box = element("div", "ui-arena-maps"), info = withBubble(box, signal);
			const arenas = first.arenas.map(({ id, name, picture, open, prizes }) => {
				const best = element("span", "ui-arena-best");
				const enter = order("ui-arena", signal, async () => {
					if (leaving) return;
					leaving = true;
					const reason = await onDepart({ type: "startIsland", island: id, difficulty: 1, army: [] });
					leaving = false;
					if (reason) refuse(reason);
				}, windows.picture(picture, "ui-arena-picture"), ...open ? [] : [element("span", "ui-arena-lock")], best);
				enter.setAttribute("aria-label", name);
				// mcWin: beside the map that the mouse is over
				const list = element("div", "ui-arena-prizes", element("strong", "", texts.surviveAndWin), ...prizes.map(({ minutes, kind: number }) => {
					const kind = windows.world()?.kind(number);
					const row = element("p", "", element("span", "", texts.minutes(texts.number(minutes))), ...kind ? [windows.thumbnail(kind), element("span", "ui-hidden", kind.name)] : []);
					return row;
				}));
				const node = element("div", "ui-arena-place", element("strong", "ui-arena-name", name), enter, ...prizes.length ? [list] : []);
				return { node, enter, best, open };
			});
			box.append(...arenas.map(({ node }) => node));
			return {
				nodes: [
					element("div", "ui-arena-lives", hearts, next, buy), box, element("p", "ui-arena-rules", first.text.replace(/\n\s*\n/g, "\n")),
					element("div", "ui-buttons", button("ui-brown", signal, back, texts.back)), info.bubble,
				],
				update() {
					const now = find(), world = windows.world();
					if (!now || !world) return false;
					const waiting = now.back.filter(time => time > world.time()), lives = now.lives - waiting.length;
					hearts.setAttribute("aria-label", texts.lives(texts.number(lives)));
					// more than three: one heart and the number
					hearts.replaceChildren(...lives > HEARTS ? [icon("heart"), element("strong", "", `×${texts.number(lives)}`)]
						: Array.from({ length: HEARTS }, (_, i) => { const heart = icon("heart"); heart.classList.toggle("ui-arena-used", i >= lives); return heart; }));
					const rest = waiting.length ? waiting[0]! - world.time() : null;
					setText(next, rest === null ? "" : texts.nextLife(long(rest)));
					block(buy, world.status.readOnly ? texts.readOnly : tooExpensive(world, [now.price]));
					arenas.forEach(({ enter, best, open }, i) => {
						const reason = !open ? texts.isleLater : world.status.level < now.level ? texts.needsLevel(texts.number(now.level)) : lives <= 0 ? texts.noLife : world.status.readOnly ? texts.readOnly : null;
						setText(best, open ? texts.bestTime(long(now.arenas[i]!.best)) : texts.isleLater);
						block(enter, reason);
					});
					if (rest !== null) return nextSecond(rest);
				},
			};
		},
	});
}

/** The bar above the battle */
export function createArenaBar(windows: Windows) {
	const time = element("span", "ui-number ui-arena-time"), killed = element("span", "ui-number ui-arena-killed"), place = element("span", "ui-battle-place");
	const picture = element("span", "ui-arena-relic"), life = element("i"), points = element("span", "ui-number");
	const attacked = element("strong", "ui-arena-attacked"), coming = element("strong", "ui-arena-coming");
	coming.setAttribute("role", "log");
	const named = (value: HTMLElement, label: string) => element("p", "", element("span", "ui-hidden", `${label}: `), value);
	const panel = element("section", "ui-bar ui-battle ui-arena-bar",
		element("div", "ui-battle-reward", named(time, texts.survivalTime), named(killed, texts.killed)),
		element("div", "ui-arena-middle", element("div", "ui-arena-life", picture, element("div", "", element("div", "ui-arena-points", life), points)), attacked, coming),
		element("div", "ui-battle-banner", place));
	panel.setAttribute("aria-label", texts.arenas);
	panel.hidden = true;
	let shown: unknown = null;
	return { panel, update() {
		const world = windows.world(), now = world?.survival ?? null;
		panel.hidden = !now;
		if (!world || !now) return;
		const { relic, seconds, coming: next } = now;
		if (shown !== world) {
			shown = world;
			picture.replaceChildren(windows.thumbnail(relic.kind));
		}
		setText(place, world.status.island?.name ?? "");
		setText(time, long(seconds));
		setText(killed, texts.number(now.killed));
		life.style.width = `${100 * Math.max(0, relic.life) / relic.kind.life}%`;
		setText(points, `${texts.number(Math.max(0, Math.ceil(relic.life)))}/${texts.number(relic.kind.life)}`);
		setText(attacked, relic.life <= 0 ? texts.relicLost : now.attacked ? texts.relicAttacked : "");
		setText(coming, !next ? "" : (next.boss ? texts.bossComes : texts.waveComes)(texts.number(next.number)));
	} };
}

export function openArenaResult(windows: Windows, { result }: Island, onReturn: () => void) {
	const { prizes, survived } = result!, kinds = prizes.flatMap(({ kind }) => windows.world()?.kind(kind) ?? []), won = kinds.length > 0;
	windows.open({
		title: won ? texts.arenaWon : texts.arenaLost, className: "ui-plated ui-arena-result", onClose: onReturn,
		content(signal, close) {
			const home = button("ui-blue", signal, close, texts.goHome);
			return {
				nodes: [
					windows.picture(won ? "aldeana-regalos.png" : "ataque_perdido.jpg", "ui-arena-photo"),
					element("p", "", texts.arenaTime), element("strong", "ui-arena-total", long(survived!.seconds)),
					...survived!.best ? [element("p", "", texts.newRecord)] : [],
					...won ? [element("p", "", texts.arenaPrize), ...kinds.map(kind => element("div", "ui-arena-prize", element("div", "ui-unit", windows.thumbnail(kind)), element("span", "", kind.name)))] : [],
					element("div", "ui-buttons", home),
				],
				focus: home,
			};
		},
	});
}
