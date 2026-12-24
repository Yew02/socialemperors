// The panel at the bottom: what is selected, and what can be done with it.
import type { Dialogs } from "./dialog.ts";
import { button, element, setText, tool } from "./dom.ts";
import { icon } from "./icons.ts";
import { texts } from "./texts.ts";
import type { Thumbnail } from "./thumbnail.ts";
import type { Action, Kind, Price, Thing, World } from "../game/types.ts";

interface Content {
	readonly key: string;
	readonly nodes: readonly Node[];
	/** Only what changes while the same things are selected. */
	readonly update?: () => void;
}

export function createSelectionPanel(thumbnail: Thumbnail, dialogs: Dialogs, dispatch: (action: Action) => void) {
	const panel = element("section", "ui-selection ui-info-box");
	panel.setAttribute("aria-label", texts.selection);
	panel.hidden = true;
	let world: World | null = null;
	let content: Content | null = null;
	let listeners = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let asked: { readonly id: number; readonly close: () => void } | null = null;	// the question before selling

	function askToSell(thing: Thing, sell: Price) {
		const close = dialogs.open({
			title: sell.amount > 0 ? texts.sellQuestion(texts.number(sell.amount), texts.resources[sell.resource]) : texts.sellNothing,
			className: "ui-question",
			alert: true,
			content(signal, close) {
				const no = button("ui-brown", signal, close, texts.no);
				const yes = button("ui-brown", signal, () => {
					close();
					dispatch({ type: "sell", id: thing.id });
				}, texts.yes);
				return { nodes: [element("p", "", thing.kind.name), element("div", "ui-buttons", yes, no)], focus: no };
			},
			onClose: () => { asked = null; },
		});
		asked = { id: thing.id, close };
	}

	function fact(name: "attack" | "speed", value: number) {
		const result = element("li", "ui-fact", icon(name, texts[name]), " ", texts.number(value));
		result.dataset.tip = texts[name];
		return result;
	}

	/** The picture with the life below it. */
	function portrait(kind: Kind) {
		return element("div", "ui-portrait", thumbnail(kind),
			element("span", "ui-life", element("span", "ui-hidden", `${texts.life} `), texts.number(kind.life)));
	}

	/** What it earns, and the time until then. */
	function production(game: World, thing: Thing, orders: boolean) {
		const { collect } = thing.kind, info: Node[] = [];
		if (collect) {
			const earns = element("p", "ui-earns", texts.earns, " ", icon(collect.resource, texts.resources[collect.resource]), " ", texts.number(collect.amount));
			earns.title = texts.produces(texts.number(collect.amount), texts.resources[collect.resource], texts.duration(collect.seconds));
			info.push(earns);
		}
		const bar = element("span", "ui-fill"), clock = element("div", "ui-time", bar), state = element("p", "ui-ready");
		const gather = button("ui-green", listeners.signal, () => dispatch({ type: "collect", id: thing.id }), texts.collect);
		info.push(clock, state);
		if (orders) info.push(gather);
		const update = () => {
			// The game may replace the object, only the number stays.
			const ready = game.things.get(thing.id)?.ready ?? null, rest = ready === null ? null : Math.max(0, ready - game.time());
			clock.hidden = state.hidden = gather.hidden = rest === null;
			gather.disabled = rest !== 0;
			if (rest === null) return;
			setText(state, rest > 0 ? texts.readyIn(texts.duration(rest)) : texts.ready);
			bar.style.clipPath = `inset(0 ${(rest / Math.max(collect?.seconds ?? 0, rest, 1) * 100).toFixed(1)}% 0 0)`;
			if (rest > 0) timer = setTimeout(show, Math.max(50, (rest % 1 || 1) * 1000));	// when the text changes
		};
		return { info, update };
	}

	/** @param orders the player can do something with it */
	function single(game: World, thing: Thing, key: string, orders: boolean): Content {
		const { kind } = thing, { signal } = listeners;
		const info = element("div", "ui-info"), tools = element("div", "ui-tools");
		if (kind.unit || kind.attack > 0) {
			const facts = element("ul", "ui-facts", fact("attack", kind.attack));
			if (kind.unit) facts.append(fact("speed", kind.velocity));
			info.append(facts);
		}
		let update: (() => void) | undefined;
		if (kind.collect || thing.ready !== null) {
			const part = production(game, thing, orders);
			info.append(...part.info);
			update = part.update;
		}
		if (kind.unit && thing.own) info.append(element("p", "ui-walk", texts.walkHint));
		if (orders) {
			if (!kind.unit) tools.append(tool("move", signal, () => dispatch({ type: "startMoving", id: thing.id }), texts.move));
			const { sell } = kind;
			if (sell) tools.append(tool("remove", signal, () => askToSell(thing, sell), texts.sell));
		}
		return { key, nodes: [element("h2", "ui-title", kind.name), portrait(kind), info, ...tools.childElementCount ? [tools] : []], update };
	}

	function several(things: readonly Thing[], key: string, counts: ReadonlyMap<Kind, number>): Content {
		const list = element("ul", "ui-kinds");
		for (const [kind, count] of counts) {
			const item = element("li", "", thumbnail(kind, kind.name), element("span", "ui-count", `×${texts.number(count)}`));
			item.dataset.tip = kind.name;
			list.append(item);
		}
		const nodes: Node[] = [element("h2", "ui-title", texts.selected(texts.number(things.length))), list];
		if (things.some(({ kind, own }) => kind.unit && own)) nodes.push(element("p", "ui-walk", texts.walkHint));
		return { key, nodes };
	}

	function create(game: World, things: readonly Thing[]): Content | null {
		const { readOnly } = game.status, first = things[0];
		if (!first) return null;
		if (things.length === 1) {
			const orders = first.own && !readOnly, key = `${first.id} ${first.own} ${readOnly}`;
			return content?.key === key ? content : (renew(), single(game, first, key, orders));
		}
		const counts = new Map<Kind, number>();
		for (const { kind } of things) counts.set(kind, (counts.get(kind) ?? 0) + 1);
		const key = `${[...counts].map(([kind, count]) => `${kind.id}x${count}`)} ${things.some(({ own }) => own)}`;
		return content?.key === key ? content : (renew(), several(things, key, counts));
	}
	function renew() {
		listeners.abort();
		listeners = new AbortController();
	}

	function show() {
		clearTimeout(timer);
		if (!world) return;
		if (asked && !world.things.has(asked.id)) asked.close();
		const things: Thing[] = [];
		if (!world.placement) for (const id of world.selection) {
			const thing = world.things.get(id);
			if (thing) things.push(thing);
		}
		const next = create(world, things);
		if (next !== content) {
			content = next;
			panel.replaceChildren(...next?.nodes ?? []);
			panel.classList.toggle("ui-many", things.length > 1);
		}
		panel.hidden = !next;
		next?.update?.();
	}

	return {
		panel,
		attach(game: World) { content = null; world = game; show(); },
		show,
		stop() {
			clearTimeout(timer);
			asked?.close();
			listeners.abort();
			content = null;
			world = null;
			panel.replaceChildren();
			panel.hidden = true;
		},
	};
}
