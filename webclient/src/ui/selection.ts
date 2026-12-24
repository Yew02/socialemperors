// The panel at the bottom: what is selected, and what can be done with it.
import type { Dialogs } from "./dialog.ts";
import { button, element, setText } from "./dom.ts";
import { icon } from "./icons.ts";
import { zhTW as texts } from "./texts.ts";
import type { Thumbnail } from "./thumbnail.ts";
import type { Action, Kind, Price, Thing, World } from "../game/types.ts";

const priceText = (text: (amount: string, resource: string) => string, { amount, resource }: Price) =>
	text(texts.number(amount), texts.resources[resource]);

interface Content {
	readonly key: string;
	readonly nodes: readonly Node[];
	/** Only what changes while the same things are selected. */
	readonly update?: () => void;
}

export function createSelectionPanel(thumbnail: Thumbnail, dialogs: Dialogs, dispatch: (action: Action) => void) {
	const panel = element("section", "ui-selection ui-card-box");
	panel.setAttribute("aria-label", texts.selection);
	panel.hidden = true;
	let world: World | null = null;
	let content: Content | null = null;
	let listeners = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let asked: { readonly id: number; readonly close: () => void } | null = null;	// the question before selling

	function askToSell(thing: Thing, sell: Price) {
		const close = dialogs.open({
			title: texts.sellQuestion(thing.kind.name),
			className: "ui-question",
			alert: true,
			content(signal, close) {
				const no = button("", signal, close, texts.cancel);
				const yes = button("ui-danger", signal, () => {
					close();
					dispatch({ type: "sell", id: thing.id });
				}, texts.sell);
				return {
					nodes: [
						element("p", "ui-gain", sell.amount > 0 ? priceText(texts.sellGain, sell) : texts.sellNothing),
						element("p", "", texts.sellFinal),
						element("div", "ui-buttons", no, yes),
					],
					focus: no,
				};
			},
			onClose: () => { asked = null; },
		});
		asked = { id: thing.id, close };
	}

	function fact(name: "life" | "attack", value: number) {
		return element("span", "ui-fact", icon(name), `${texts[name]} ${texts.number(value)}`);
	}

	function single(game: World, thing: Thing, readOnly: boolean): Content {
		const { kind } = thing, { signal } = listeners;
		const facts = element("p", "ui-facts", fact("life", kind.life));
		if (kind.unit) facts.append(fact("attack", kind.attack));
		const info = element("div", "ui-info", element("h2", "ui-title", kind.name), facts);
		const buttons = element("div", "ui-buttons");
		let update: (() => void) | undefined;

		if (kind.collect) {
			info.append(element("p", "ui-fact", icon(kind.collect.resource),
				texts.produces(texts.number(kind.collect.amount), texts.resources[kind.collect.resource], texts.duration(kind.collect.seconds))));
		}
		if (kind.collect || thing.ready !== null) {
			const state = element("p", "ui-ready");
			info.append(state);
			const collect = button("ui-main", signal, () => dispatch({ type: "collect", id: thing.id }), texts.collect);
			if (!readOnly) buttons.append(collect);
			update = () => {
				// The game may replace the object, only the number stays.
				const ready = game.things.get(thing.id)?.ready ?? null, rest = ready === null ? null : ready - game.time();
				state.hidden = rest === null;
				if (rest !== null) setText(state, rest > 0 ? texts.readyIn(texts.duration(rest)) : texts.ready);
				state.classList.toggle("ui-now", rest !== null && rest <= 0);
				collect.disabled = rest === null || rest > 0;
				if (rest !== null && rest > 0) timer = setTimeout(show, Math.max(50, (rest % 1 || 1) * 1000));	// when the text changes
			};
		}
		if (kind.unit) info.append(element("p", "ui-walk", texts.walkHint));
		if (!readOnly) {
			if (!kind.unit) buttons.append(button("", signal, () => dispatch({ type: "startMoving", id: thing.id }), texts.move));
			const { sell } = kind;
			if (sell) buttons.append(button("ui-danger", signal, () => askToSell(thing, sell), texts.sell));
		}
		return { key: `${thing.id} ${readOnly}`, nodes: [thumbnail(kind), info, ...buttons.childElementCount ? [buttons] : []], update };
	}

	function several(things: readonly Thing[], key: string, counts: ReadonlyMap<Kind, number>): Content {
		const list = element("ul", "ui-kinds");
		for (const [kind, count] of counts) {
			const item = element("li", "", thumbnail(kind, kind.name), element("span", "ui-count", `×${texts.number(count)}`));
			item.title = kind.name;
			list.append(item);
		}
		const nodes: Node[] = [element("h2", "ui-title", texts.selected(texts.number(things.length))), list];
		if (things.some(({ kind }) => kind.unit)) nodes.push(element("p", "ui-walk", texts.walkHint));
		return { key, nodes: [element("div", "ui-info", ...nodes)] };
	}

	function create(game: World, things: readonly Thing[]): Content | null {
		const { readOnly } = game.status, first = things[0];
		if (!first) return null;
		if (things.length === 1) {
			return content?.key === `${first.id} ${readOnly}` ? content : (renew(), single(game, first, readOnly));
		}
		const counts = new Map<Kind, number>();
		for (const { kind } of things) counts.set(kind, (counts.get(kind) ?? 0) + 1);
		const key = `${[...counts].map(([kind, count]) => `${kind.id}x${count}`)}`;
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
