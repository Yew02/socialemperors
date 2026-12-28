// The buttons at the right of the scroll and the pennants above them, GuiMC.bgBar of the original.
import { block, button, element, setText, tool } from "./dom.ts";
import { texts } from "./texts.ts";
import { withBubble } from "./facts.ts";
import type { Icon } from "./icons.ts";
import type { Windows } from "./windows.ts";
import type { Kind, Thing, World } from "../game/types.ts";

const STRONG = 1000;	// life, IsoEngine.selectSpecialUnits

export interface ToolsOptions {
	readonly build: () => void;
	readonly storage: () => void;
	readonly darts: () => void;
	readonly land: () => void;
	readonly collections: () => void;
	readonly pieces: () => void;
	readonly islands: () => void; readonly raids: () => void;
	readonly towns: () => void;
	readonly sandbox: () => void;
	/** Ends a battle on an island. */
	readonly retreat: () => void;
}

/** All own units outside of buildings, a click selects those of a kind: PopupAllUnits. */
export function openUnits(windows: Windows) {
	windows.open({
		title: texts.units,
		className: "ui-plated ui-units",
		content(signal, close) {
			const list = element("ul", "ui-grid"), empty = element("p", "ui-empty-line", texts.noUnits), info = withBubble(list, signal);
			let shown = "";
			return {
				nodes: [element("p", "", texts.unitsHint), empty, list, info.bubble],
				update() {
					const world = windows.world();
					if (!world) return false;
					const counts = new Map<number, { readonly kind: Kind; count: number }>();
					for (const { kind, own } of world.things.values()) {
						if (!own || !kind.unit) continue;
						const found = counts.get(kind.id);
						if (found) found.count++;
						else counts.set(kind.id, { kind, count: 1 });
					}
					const key = [...counts.values()].map(({ kind, count }) => `${kind.id}x${count}`).join();
					empty.hidden = counts.size > 0;
					if (key === shown) return;
					shown = key;
					const focused = list.contains(document.activeElement);
					list.replaceChildren(...[...counts.values()].sort((a, b) => b.kind.attack - a.kind.attack || a.kind.id - b.kind.id).map(({ kind, count }) => {
						const use = button("ui-blue", signal, () => {
							const ids = [...windows.world()?.things.values() ?? []].filter(thing => thing.own && thing.kind.id === kind.id).map(({ id }) => id);
							windows.dispatch({ type: "select", ids });
							close();
						}, texts.select);
						use.setAttribute("aria-label", `${texts.select}: ${kind.name}`);
						return info.of(kind, element("li", "", element("span", "ui-unit-name", kind.name),
							element("div", "ui-unit", windows.thumbnail(kind), element("span", "ui-count", `×${texts.number(count)}`)), use));
					}));
					if (focused) list.querySelector("button")?.focus();
				},
			};
		},
	});
}

export function createTools(windows: Windows, options: ToolsOptions, signal: AbortSignal) {
	const { dispatch } = windows;
	const menus: { readonly toggle: HTMLButtonElement; readonly list: HTMLElement }[] = [];
	const closeMenus = () => {
		for (const { toggle, list } of menus) {
			if (!list.hidden && list.contains(document.activeElement)) toggle.focus();
			list.hidden = true;
			toggle.setAttribute("aria-expanded", "false");
		}
	};
	const item = (name: Icon, label: string, onClick: () => void) => tool(name, signal, () => {
		if (blocked.has(name)) return;
		closeMenus();
		onClick();
	}, label);
	const blocked = new Set<Icon>();
	/** Needs fights, which this version does not have. */
	const later = (name: Icon, label: string) => {
		const result = item(name, label, () => {});
		blocked.add(name);
		block(result, texts.impossible);
		return result;
	};

	function menu(name: string, label: string, onClick: (() => boolean) | null, ...items: HTMLElement[]) {
		const list = element("div", "ui-pennant", ...items);
		list.hidden = true;
		const toggle = button(`ui-${name}-button`, signal, () => {
			const wasOpen = !list.hidden;
			closeMenus();
			if (onClick?.() || wasOpen) return;
			list.hidden = false;
			toggle.setAttribute("aria-expanded", "true");
		});
		toggle.setAttribute("aria-label", label);
		toggle.setAttribute("aria-expanded", "false");
		menus.push({ toggle, list });
		return { toggle, box: element("div", `ui-menu ui-menu-${name}`, toggle, list) };
	}

	const expand = item("sign", texts.expand, options.land);
	const mouse = menu("mouse", texts.mouse, () => {
		dispatch({ type: "select", ids: [] });	// Base.returnMouse
		if ((windows.world()?.tool ?? "select") === "select") return !!windows.world()?.status.island;
		dispatch({ type: "tool", tool: "select" });
		return true;
	},
		item("collect", texts.fastCollect, () => dispatch({ type: "tool", tool: "collect" })),
		item("remove", texts.remove, () => dispatch({ type: "tool", tool: "remove" })),
		item("mouse", texts.multiTool, () => {	// Base.setMouseToInquire
			dispatch({ type: "tool", tool: "select" });
			dispatch({ type: "select", ids: [] });
		}));
	const quests = item("quests", texts.quests, options.islands);
	const world = menu("world", texts.world, null,
		later("tourney", texts.tourney), item("pvp", texts.pvp, options.raids), quests, item("towns", texts.towns, options.towns), item("wonders", texts.sandbox.title, options.sandbox), expand);
	const count = element("span", "ui-gift-count");
	const darts = item("dart", texts.house.darts, options.darts);
	const gifts = menu("gift", texts.gifts, null,
		item("pieces", texts.piecesShort, options.pieces), item("unit", texts.units, options.collections), item("gift", texts.gifts, options.storage), darts);
	gifts.toggle.append(count);
	const box = button("ui-box-button", signal, () => {
		closeMenus();
		dispatch({ type: "tool", tool: windows.world()?.tool === "box" ? "select" : "box" });
	}, element("span", "ui-word", texts.squareTool));
	box.dataset.tip = texts.squareToolHint;
	const build = button("ui-build", signal, () => { closeMenus(); options.build(); });	// the word is in the picture
	build.setAttribute("aria-label", texts.build);

	// IsoEngine.selectAllUnits, selectSpecialUnits
	const choose = (name: string, label: string, test: (thing: Thing) => boolean) => {
		const result = button(name, signal, () => {
			const ids = [...windows.world()?.things.values() ?? []].filter(thing => thing.own && thing.kind.unit && !thing.copy && test(thing)).map(({ id }) => id);
			dispatch({ type: "tool", tool: "select" });
			dispatch({ type: "select", ids });
		});	// the words are in the picture
		result.setAttribute("aria-label", label);
		result.dataset.tip = label;
		return result;
	};
	const battle = [choose("ui-select-all", texts.selectAll, () => true), choose("ui-select-specials", texts.selectSpecials, ({ skills, kind }) => !!skills || kind.life > STRONG),
		button("ui-brown ui-retreat", signal, options.retreat, texts.retreat)];
	const root = element("div", "ui-toolbar", mouse.box, build, box, world.box, gifts.box, ...battle);
	root.hidden = true;
	// A click anywhere else closes them, also one on the map.
	window.addEventListener("pointerdown", event => {
		if (!(event.target instanceof Element && event.target.closest(".ui-menu"))) closeMenus();
	}, { signal, capture: true });
	root.addEventListener("keydown", event => {
		if (event.key !== "Escape" || menus.every(({ list }) => list.hidden)) return;
		event.stopPropagation();
		closeMenus();
	}, { signal });

	return {
		root, build,
		update(game: World) {
			root.hidden = game.status.readOnly || game.placement !== null;
			if (root.hidden) closeMenus();
			const { island } = game.status;
			for (const one of [build, world.box, gifts.box]) one.hidden = island !== null;	// StateAssault: nothing of the village there
			for (const one of battle) one.hidden = !island || !!island.result;
			root.classList.toggle("ui-in-battle", island !== null);
			mouse.toggle.classList.toggle("ui-on", game.tool !== "select");
			mouse.toggle.setAttribute("aria-label", game.tool === "select" ? texts.mouse : texts.cancel);
			box.setAttribute("aria-pressed", String(game.tool === "box"));
			quests.hidden = game.status.sandbox;
			expand.hidden = !game.status.landOffer;
			const stored = game.status.storage.reduce((sum, { count }) => sum + count, 0);
			setText(count, texts.number(stored));
			count.hidden = stored === 0;
		},
		close: closeMenus,
	};
}
