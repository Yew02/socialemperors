// The user interface on top of the canvas, plain HTML. This file puts the parts together.
import "./ui.css";
import "./shop.css";
import { createDeveloperPanel, decimals } from "./developer.ts";
import { createDialogs } from "./dialog.ts";
import { button, element } from "./dom.ts";
import { createNotices } from "./notices.ts";
import { createPlacementBar } from "./placement.ts";
import { choosePlayer } from "./players.ts";
import { createResourceBar } from "./resources.ts";
import { createSelectionPanel } from "./selection.ts";
import { createShop } from "./shop.ts";
import { texts } from "./texts.ts";
import { createThumbnails } from "./thumbnail.ts";
import type { GameEvent, Price, World } from "../game/types.ts";
import type { CreateUi, Message } from "./types.ts";

const NAMES = 5;	// missing pictures in a message
const LOADED_MS = 5000;

// What the canvas or its parent could react to. Not pointerup and pointermove: a drag that
// started on the canvas may end above the panel.
const KEPT = ["pointerdown", "mousedown", "touchstart", "click", "dblclick", "contextmenu", "wheel", "keydown"];

function describe(message: Message): string {
	switch (message.type) {
		case "loading": return texts.loading;
		case "loaded": {
			const { missing } = message;
			return texts.loaded(decimals(message.seconds, 1))
				+ (missing.length ? texts.missing(missing.slice(0, NAMES), Math.max(0, missing.length - NAMES)) : "");
		}
		case "retrying": return texts.retrying(message.attempt);
		case "error": return texts.errors[message.reason];
	}
}

export const createUi: CreateUi = (parent, options) => {
	const { dispatch } = options;
	const listeners = new AbortController(), { signal } = listeners;
	let world: World | null = null, stopListening: (() => void) | null = null;

	const developer = createDeveloperPanel(options, signal);
	const thumbnail = createThumbnails(options.thumbnail, signal);

	const badge = element("details", "ui-badge", element("summary", "", texts.readOnly), element("p", "", texts.readOnlyHint));
	badge.hidden = true;
	const resources = createResourceBar(badge);
	// Stays in the page while empty, like the notices.
	const status = element("div", "ui-status");
	status.setAttribute("role", "status");

	const screen = button("ui-screen", signal, () => {
		// The browser can refuse it, then nothing has to happen.
		void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
	});
	screen.hidden = !document.fullscreenEnabled;
	screen.dataset.tip = texts.fullScreen;
	screen.setAttribute("aria-label", texts.fullScreen);
	document.addEventListener("fullscreenchange", () => screen.classList.toggle("ui-on", document.fullscreenElement !== null), { signal });

	const bottom = element("footer", "ui-bottom");
	const side = element("div", "ui-side", element("div", "ui-options", developer.toggle, screen), developer.body);
	const main = element("div", "ui-main-layer", resources.bar, side, bottom);
	const build = button("ui-build", signal, () => shop.open());	// the word is in the picture
	build.setAttribute("aria-label", texts.build);
	build.hidden = true;

	const dialogs = createDialogs([main], () => build, signal);
	const prices = new Map<number, Price>();	// of what was chosen in the shop, a placement does not know it
	const shop = createShop(thumbnail, dialogs, async () => options.loadCatalog(), () => world?.status, ({ kind, price }) => {
		prices.set(kind.id, price);
		dispatch({ type: "startBuilding", kind });
	});
	const selection = createSelectionPanel(thumbnail, dialogs, dispatch);
	const placement = createPlacementBar(thumbnail, kind => prices.get(kind.id), dispatch, signal);
	const notices = createNotices(dialogs, options.onReload);
	// The scroll at the bottom, with room at the right for more buttons of the original: gifts, quests, tools...
	const dock = element("div", "ui-dock", selection.panel, placement.panel, build);
	dock.hidden = true;
	bottom.append(status, notices.box, dock);

	const root = element("div", "ui", main, dialogs.layer);
	root.lang = document.documentElement.lang = texts.language;
	for (const type of KEPT) root.addEventListener(type, event => event.stopPropagation(), { signal, passive: true });
	// input.ts does not hear these keys while a button has the focus, for example the one that was just clicked.
	root.addEventListener("keydown", event => {
		if (!world || !dialogs.layer.hidden || event.ctrlKey || event.metaKey || event.altKey) return;
		if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
		if (event.key === "Escape") dispatch(world.placement ? { type: "cancel" } : { type: "select", ids: [] });
		else if (event.key.toLowerCase() === "r" && world.placement) dispatch({ type: "rotate" });
	}, { signal });
	parent.append(root);

	function showStatus({ status }: World) {
		resources.show(status);
		dock.hidden = false;
		badge.hidden = !status.readOnly;
		shop.update();
	}
	/** The lower part of the screen. */
	function showBottom(game: World) {
		const active = document.activeElement, inside = active !== null && bottom.contains(active), before = !placement.panel.hidden;
		placement.show(game.placement);
		selection.show();
		build.hidden = game.status.readOnly || game.placement !== null;
		if (!inside) return;
		// What had the focus can be gone, and the keys for the placement are heard in its bar.
		if (game.placement && !before) placement.panel.focus();
		else if (!build.hidden && (!active.isConnected || active.closest("[hidden]"))) build.focus();
	}
	function hear(game: World, event: GameEvent) {
		if (event.type === "added") return;	// can not be selected yet, and there can be many
		if (event.type === "status") showStatus(game);
		if (event.type === "collected") notices.collect(event.gained);
		if (event.type === "refused") notices.refuse(event.reason, event.resource);
		showBottom(game);
	}
	function detach() {
		stopListening?.();
		stopListening = null;
		world = null;
		shop.close();
		selection.stop();
		notices.stop();
		resources.stop();
	}

	let timer: ReturnType<typeof setTimeout> | undefined;
	function showMessage(message: Message | null) {
		clearTimeout(timer);
		status.replaceChildren();
		if (!message || signal.aborted) return;
		const box = element("div", "ui-message", element("p", "", describe(message)));
		if (message.type === "error") {
			box.classList.add("ui-error");
			if (message.detail) box.append(element("p", "ui-small", message.detail));
		}
		status.append(box);
		if (message.type === "loaded" && !message.missing.length) timer = setTimeout(() => status.replaceChildren(), LOADED_MS);
	}

	developer.start();
	return {
		async choosePlayer(players) {
			showMessage(null);	// nothing is being loaded while the player thinks
			const id = await choosePlayer(dialogs, players);
			showMessage({ type: "loading" });
			return id;
		},
		attach(game) {
			if (signal.aborted) return;
			detach();
			world = game;
			stopListening = game.listen(event => hear(game, event));
			selection.attach(game);
			showStatus(game);
			showBottom(game);
		},
		showStats: developer.show,
		showMessage,
		destroy() {
			clearTimeout(timer);
			detach();
			listeners.abort();
			root.remove();
		},
	};
};
