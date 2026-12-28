// What the windows of houses.ts, friends.ts and dragons.ts have in common. They are drawn again when something in them has changed.
import { block, button, element, order, setText } from "./dom.ts";
import { withBubble } from "./facts.ts";
import free from "./original/helper-open.webp";
import hired from "./original/helper-hired.webp";
import { nextSecond } from "./part.ts";
import { clock, texts } from "./texts.ts";
import { price, tooExpensive } from "./windows.ts";
import type { Windows } from "./windows.ts";
import type { HouseOrder, Price, World } from "../game/types.ts";

type Do = HouseOrder["do"];

interface ButtonOptions {
	readonly price?: Price | null;
	/** Why it does not work, null: it does */
	readonly reason?: string | null;
	readonly className?: string;
	/** A question before it: its title and what it is about */
	readonly ask?: readonly [string, string];
}

export type Tools = ReturnType<typeof createTools>;

function createTools(windows: Windows, signal: AbortSignal, world: World, bubble: ReturnType<typeof withBubble>, redraw: () => void, reopen: () => void) {
	const waits: { readonly node: HTMLElement; readonly until: number }[] = [];
	return {
		world, waits, redraw, signal,
		order(label: string, what: Do, id = 0, { price: cost, reason = null, className = "ui-blue", ask }: ButtonOptions = {}) {
			const send = () => windows.dispatch({ type: "house", do: what, id });
			const result = order(className, signal, () => ask ? windows.ask(ask[0], ask[1], send, { onClose: () => queueMicrotask(reopen) }) : send(), label, ...cost?.amount ? [" ", price(cost)] : []);
			block(result, world.status.readOnly ? texts.readOnly : reason ?? (cost ? tooExpensive(world, [cost]) : null));
			return result;
		},
		/** Only changes what the window shows */
		choice: (label: string, onClick: () => void) => button("ui-blue", signal, () => { onClick(); redraw(); }, label),
		/** Counts down, the window is drawn again at the end. */
		until(time: number) {
			const node = element("strong", "ui-house-time", clock(time - world.time()));
			waits.push({ node, until: time });
			return node;
		},
		/** The picture of a kind with its values under the mouse */
		unit(id: number, className = "") {
			const kind = world.kind(id), box = element("div", `ui-house-unit ${className}`);
			if (kind) {
				box.append(windows.thumbnail(kind, kind.name));
				bubble.of(kind, box);
			}
			return box;
		},
		name: (id: number) => world.kind(id)?.name ?? texts.unknownValue,
		/** Those who came and the free places. */
		places(count: number, needed: number, names: (place: number) => string) {
			return element("ul", "ui-grid ui-friends", ...Array.from({ length: needed }, (_, i) => {
				const picture = element("img");
				picture.src = i < count ? hired : free;
				picture.alt = "";
				return element("li", i < count ? "ui-here" : "", picture, element("span", "ui-helper", names(i)));
			}));
		},
	};
}

export interface HouseOptions<T> {
	readonly title: string;
	readonly className: string;
	/** null: the building is gone, the window closes. */
	readonly find: (world: World) => T | null | undefined;
	readonly draw: (now: T, tools: Tools) => readonly Node[];
}

export function openHouse<T>(windows: Windows, options: HouseOptions<T>) {
	const { title, className, find, draw } = options;
	const first = windows.world();
	if (!first || find(first) == null) return;
	windows.open({
		title,
		className: `ui-plated ui-house ${className}`,
		content(signal) {
			const box = element("div", "ui-house-body"), bubble = withBubble(box, signal);
			let shown = "", tools: Tools | null = null;
			const redraw = () => { shown = ""; windows.update(); };
			return {
				nodes: [box, bubble.bubble],
				update() {
					const world = windows.world(), now = world && find(world);
					if (!world || now == null) return false;
					const { resources, level, readOnly, population, magic: { mana } } = world.status;
					const waiting = () => tools?.waits.filter(({ until }) => until > world.time()) ?? [];
					const key = JSON.stringify([now, resources, level, readOnly, population, mana]);
					if (key !== shown || waiting().length < (tools?.waits.length ?? 0)) {
						const buttons = () => [...box.querySelectorAll("button")], at = buttons().indexOf(document.activeElement as HTMLButtonElement);
						shown = key;
						bubble.hide();
						tools = createTools(windows, signal, world, bubble, redraw, () => openHouse(windows, options));
						box.replaceChildren(...draw(now, tools));
						if (at >= 0) (buttons()[at] ?? buttons()[0])?.focus();
					}
					let next = Infinity;
					for (const { node, until } of waiting()) {
						const rest = until - world.time();
						setText(node, clock(rest));
						next = Math.min(next, nextSecond(rest));
					}
					if (next < Infinity) return next;
				},
			};
		},
	});
}
