// The panel at the bottom: what is selected, and what can be done with it.
import { button, element, order, setText, tool } from "./dom.ts";
import { factsOf } from "./facts.ts";
import { openHours } from "./hours.ts";
import { icon } from "./icons.ts";
import { skillsPart } from "./skills.ts";
import { texts } from "./texts.ts";
import { trainingPart } from "./training.ts";
import { openUpgrade } from "./upgrade.ts";
import { placesPart, productionPart, windowPart } from "./work.ts";
import type { Part, PartContext } from "./part.ts";
import type { Update, Windows } from "./windows.ts";
import type { Kind, Thing, World } from "../game/types.ts";

interface Content {
	readonly key: string;
	readonly nodes: readonly Node[];
	/** Only what changes while the same things are selected. */
	readonly update?: Update;
}

export function createSelectionPanel(windows: Windows) {
	const { thumbnail, dispatch } = windows;
	const panel = element("section", "ui-selection ui-info-box");
	panel.setAttribute("aria-label", texts.selection);
	panel.hidden = true;
	let world: World | null = null;
	let content: Content | null = null;
	let listeners = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let offered: number | null = null;	// the building for which the choice of the hours opened by itself

	function askToSell({ id, kind }: Thing) {
		const { sell } = kind;
		if (!sell) return;
		windows.ask(sell.amount > 0 ? texts.sellQuestion(texts.number(sell.amount), texts.resources[sell.resource]) : texts.sellNothing,
			kind.name, () => dispatch({ type: "sell", id }), { valid: () => world?.things.get(id)?.kind === kind });
	}

	const factList = (kind: Kind) => element("ul", "ui-facts", ...factsOf(kind).map(({ picture, label, value }) => {
		const fact = element("li", "ui-fact", icon(picture, label), " ", texts.number(value));
		fact.dataset.tip = label;
		return fact;
	}));

	/** The picture with the life below it. */
	function portrait(kind: Kind, thing: () => Thing): Part {
		const lost = element("span", "ui-lost"), value = element("span", "ui-life-value");
		return {
			nodes: [element("div", "ui-portrait", thumbnail(kind),
				element("span", "ui-life", lost, element("span", "ui-hidden", `${texts.life} `), value))],
			update() {
				const life = Math.max(0, thing().life), all = kind.life, hurt = life < all;
				setText(value, all ? `${Math.ceil(life)}/${all}` : "");
				lost.style.width = hurt ? `${(1 - life / all) * 100}%` : "0";
			},
		};
	}

	function toolsPart({ id, thing, signal, orders }: PartContext): Part {
		const { kind } = thing(), tools: HTMLElement[] = [];
		if (!kind.unit) tools.push(tool("move", signal, () => dispatch({ type: "startMoving", id }), texts.move));
		if (!kind.unit && kind.orientations > 1) tools.push(tool("rotate", signal, () => dispatch({ type: "turn", id }), texts.rotate));
		if (kind.sell && !kind.unit) {
			const store = tool("store", signal, () => dispatch({ type: "store", id }), texts.store, undefined, order);
			store.classList.add("ui-lettered");
			store.dataset.tip = texts.store;
			tools.push(store);
		}
		if (kind.sell && !thing().summoned) tools.push(tool("remove", signal, () => askToSell(thing()), texts.sell));
		const box = element("div", "ui-tools");
		// AbstractEpIsoElement.showHideTools: one button for them, the better building has its own
		const menu = element("div", "ui-pennant ui-tool-menu", ...tools);
		menu.hidden = true;
		const toggle = button("ui-tool", signal, () => {
			menu.hidden = !menu.hidden;
			toggle.setAttribute("aria-expanded", String(!menu.hidden));
		}, icon("tools"));
		toggle.setAttribute("aria-label", texts.tools);
		toggle.setAttribute("aria-expanded", "false");
		if (tools.length) box.append(toggle, menu);
		if (kind.upgrade) box.append(tool("upgrade", signal, () => openUpgrade(windows, id), texts.upgrade));
		return {
			nodes: orders && box.children.length ? [box] : [],
			update() { box.hidden = !thing().own; },
		};
	}

	function single(game: World, first: Thing, key: string): Content {
		const { id, kind } = first, orders = !game.status.readOnly;
		const context: PartContext = {
			game, id, windows, dispatch, orders, signal: listeners.signal,
			thing: () => game.things.get(id) ?? first,
		};
		const info = element("div", "ui-info"), parts: Part[] = [], beside: Part[] = [];
		if (kind.unit || kind.attack > 0 && !kind.harvest && kind.trains === null) info.append(factList(kind));
		if (kind.trains !== null) parts.push(trainingPart(context));
		else if (!kind.unit) parts.push(productionPart(context));
		if (kind.window) parts.push(windowPart(context));
		if (first.skills && orders) beside.push(skillsPart(context));
		else if (kind.unit) {
			const hint = element("p", "ui-walk", texts.walkHint);
			parts.push({ nodes: [hint], update() {
				const { own } = context.thing();
				hint.hidden = !own && !(kind.animal && orders);
				setText(hint, own ? texts.walkHint : texts.catchHint);
			} });
		}
		if (kind.accepts && kind.window !== "unitStorage") beside.push(placesPart(context));
		if (kind.harvest && orders) beside.push(harvestPart(context));
		const tools = toolsPart(context), picture = portrait(kind, context.thing);
		info.append(...parts.flatMap(({ nodes }) => nodes));
		const all = [...parts, ...beside, tools, picture];
		const title = element("h2", "ui-title", kind.name), trained = kind.trains === null ? null : game.kind(kind.trains);
		return {
			key,
			nodes: [trained ? element("div", "ui-names", title, element("strong", "ui-title", trained.name)) : title, ...picture.nodes,
				element("div", "ui-middle-part", info, ...beside.flatMap(({ nodes }) => nodes)), ...tools.nodes],
			update() {
				const delays = all.map(({ update }) => update()).filter(delay => typeof delay === "number");
				if (delays.length) return Math.min(...delays);
			},
		};
	}

	function harvestPart({ id, thing, signal }: PartContext): Part {
		const call = tool("worker", signal, () => dispatch({ type: "callWorker", id }), texts.callWorker, undefined, order);
		return {
			nodes: [call],
			update() { call.hidden = thing().ready !== null; },
		};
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
		const first = things[0];
		if (!first) {
			if (content) renew();
			return null;
		}
		if (things.length === 1) {
			const key = `${first.id} ${first.kind.id} ${game.status.readOnly}`;
			return content?.key === key ? content : (renew(), single(game, first, key));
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
		const delay = next?.update?.();
		if (typeof delay === "number") timer = setTimeout(show, delay * 1000);
	}

	return {
		panel, askToSell,
		attach(game: World) { content = null; offered = null; world = game; show(); },
		show,
		/** The player selected something: villagers who wait for work in it need the hours first, as in the original. */
		offerHours() {
			const [id, ...others] = world?.selection ?? [];
			if (id === undefined || others.length) offered = null;
			if (!world || world.status.readOnly || world.placement || id === undefined || others.length || id === offered) return;
			offered = id;
			const thing = world.things.get(id);
			if (thing?.own && thing.ready === null && thing.activity?.hours && thing.activity.inside.length) openHours(windows, id);
		},
		stop() {
			clearTimeout(timer);
			listeners.abort();
			content = null;
			world = null;
			panel.replaceChildren();
			panel.hidden = true;
		},
	};
}
