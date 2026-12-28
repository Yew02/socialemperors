// The user interface on top of the canvas, plain HTML. This file puts the parts together.
import "./ui.css";
import "./shop.css";
import "./windows.css";
import "./forge.css";
import "./houses.css";
import "./tools.css";
import "./goals.css";
import "./magic.css";
import "./rewards.css";
import "./quest.css";
import "./islands.css";
import "./survival.css";
import "./neighbors.css";
import "./sandbox.css";
import "./raids.css";
import { createDeveloperPanel, decimals } from "./developer.ts";
import { createDialogs } from "./dialog.ts";
import { openCash } from "./cash.ts";
import { openDaily } from "./daily.ts";
import { openDarts } from "./darts.ts";
import { button, element } from "./dom.ts";
import { createGoals } from "./goals.ts";
import { createMagic } from "./magic.ts";
import { openLand } from "./land.ts";
import { openLevelUp } from "./levelUp.ts";
import { createNeighbors, openHelper } from "./neighbors.ts";
import { createNews } from "./news.ts";
import { createNotices } from "./notices.ts";
import { createPlacementBar } from "./placement.ts";
import { choosePlayer } from "./players.ts";
import { openRename, openTowns } from "./towns.ts";
import { createIslands } from "./islands.ts";
import { createQuest } from "./quest.ts";
import { createRaids } from "./raids.ts";
import { createResourceBar } from "./resources.ts";
import { openRewards } from "./rewards.ts";
import { openSandbox } from "./sandbox.ts";
import { createSelectionPanel } from "./selection.ts";
import { createCollections } from "./collections.ts";
import { createPieces } from "./pieces.ts";
import { createShop } from "./shop.ts";
import { texts } from "./texts.ts";
import { createPictures, createThumbnails } from "./thumbnail.ts";
import { createTools, openUnits } from "./tools.ts";
import { createWindows } from "./windows.ts";
import type { Action, Drop, GameEvent, Price, World } from "../game/types.ts";
import type { CreateUi, Message } from "./types.ts";

const NAMES = 5;	// missing pictures in a message
const LOADED_MS = 5000;
const FLIGHT_MS = 700;	// as in render/drops.ts
const LIFE_MS = 100;	// between two changes of the life in the panel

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
	let calling = false;	// a villager, the game answers at once if there is none
	function dispatch(action: Action) {
		calling = action.type === "callWorker";
		try {
			options.dispatch(action);
		} finally {
			calling = false;
		}
	}
	const listeners = new AbortController(), { signal } = listeners;
	let world: World | null = null, stopListening: (() => void) | null = null;

	const developer = createDeveloperPanel(options, signal);
	const thumbnail = createThumbnails(options.thumbnail, signal);

	const badge = element("details", "ui-badge", element("summary", "", texts.readOnly), element("p", "", texts.readOnlyHint));
	badge.hidden = true;
	const resources = createResourceBar(badge, () => openRename(windows), () => openCash(windows), signal);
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
	const over = element("div", "ui-over");	// messages above an open window
	over.setAttribute("role", "log");
	over.setAttribute("aria-live", "polite");
	const dialogs = createDialogs([main], () => tools.build, signal, () => { news.next(); goals.next(); });
	const windows = createWindows(dialogs, thumbnail, createPictures(options.picture, signal), dispatch, () => world, createThumbnails(options.figure, signal));
	const news = createNews(windows, dialogs);
	const goals = createGoals(windows, news, () => openDaily(windows), signal);
	const magic = createMagic(windows, signal);
	side.prepend(goals.box, magic.box);
	main.append(goals.message, magic.marquee);
	const prices = new Map<number, Price>();	// of what was chosen in the shop, a placement does not know it
	const shop = createShop(windows, async () => options.loadCatalog(), ({ kind, price }) => {
		prices.set(kind.id, price);
		dispatch({ type: "startBuilding", kind });
	}, () => openLand(windows), windows.figure);
	const selection = createSelectionPanel(windows);
	const placement = createPlacementBar(thumbnail, kind => prices.get(kind.id), dispatch, signal);
	const notices = createNotices(dialogs, over, options.onReload);
	const collections = createCollections(windows, async () => options.loadCollections(), () => openUnits(windows));
	const pieces = createPieces(windows, async () => options.loadCollections());
	const tools = createTools(windows, { collections: collections.open, pieces: pieces.open, islands: () => islands.open(), raids: () => raids.open(), retreat: () => islands.retreat(), build: () => shop.open(), storage: () => shop.openStorage(), darts: () => openDarts(windows), land: () => openLand(windows), towns: () => openTowns(windows, options.onTravel), sandbox: () => openSandbox(windows, dialogs, options) }, signal);
	const quest = createQuest(windows, options, signal);
	const islands = createIslands(windows, options, reason => notices.refuse(reason), signal);
	const raids = createRaids(windows, options, reason => notices.refuse(reason), signal);
	resources.bar.after(islands.panel, islands.arena.panel, raids.panel, raids.watched);
	// The scroll at the bottom
	const allies = createNeighbors(windows, options, text => notices.say(text), reason => notices.refuse(reason), signal);
	resources.bar.after(allies.left);
	const dock = element("div", "ui-dock", allies.panel, allies.home, selection.panel, placement.panel, tools.root, quest.root, raids.choices);
	dock.hidden = true;
	bottom.append(status, notices.box, dock);

	const root = element("div", "ui", main, dialogs.layer, over);
	root.lang = document.documentElement.lang = texts.language;
	for (const type of KEPT) root.addEventListener(type, event => event.stopPropagation(), { signal, passive: true });
	// input.ts does not hear these keys while a button has the focus, for example the one that was just clicked.
	root.addEventListener("keydown", event => {
		if (!world || !dialogs.layer.hidden || event.ctrlKey || event.metaKey || event.altKey) return;
		if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
		if (event.key === "Escape") dispatch(world.placement ? { type: "cancel" } : world.tool !== "select" ? { type: "tool", tool: "select" } : { type: "select", ids: [] });
		else if (event.key.toLowerCase() === "r" && world.placement) dispatch({ type: "rotate" });
	}, { signal });
	parent.append(root);

	/** Still on the ground or on its way up. It belongs to the player already, only the numbers wait for it. */
	const waiting = { gold: 0, xp: 0 };
	const landings = new Set<ReturnType<typeof setTimeout>>();
	function forgetWaiting() {
		for (const landing of landings) clearTimeout(landing);
		landings.clear();
		waiting.gold = waiting.xp = 0;
	}
	function pickedUp({ token, amount, piece }: Drop) {
		if (token === "piece") {
			notices.found(piece!);
			pieces.changed();
			return;
		}
		const landing = setTimeout(() => {
			landings.delete(landing);
			waiting[token] -= amount;
			if (world) showResources(world);
		}, FLIGHT_MS);
		landings.add(landing);
	}
	const showResources = ({ status }: World) => resources.show({ ...status, xp: Math.max(status.levelStart, status.xp - waiting.xp),
		resources: { ...status.resources, gold: Math.max(0, status.resources.gold - waiting.gold) } });
	function showStatus(game: World) {
		const { status } = game;
		showResources(game);
		developer.update(status);
		dock.hidden = false;
		badge.hidden = !status.readOnly || !!status.visit || !!status.spy;
		// StateSpy: nothing of the own village
		if (status.spy) resources.bar.hidden = true;
		goals.update();
		magic.update();
		quest.update();
		islands.update();
		raids.update();
	}
	/** The lower part of the screen. */
	function showBottom(game: World) {
		const active = document.activeElement, inside = active !== null && bottom.contains(active), before = !placement.panel.hidden;
		placement.show(game.placement);
		selection.show();
		tools.update(game);
		allies.update(game);
		if (!inside) return;
		// What had the focus can be gone, and the keys for the placement are heard in its bar.
		if (game.placement && !before) placement.panel.focus();
		else if (!tools.root.hidden && (!active.isConnected || active.closest("[hidden]"))) tools.build.focus();
	}
	let lifeTimer: ReturnType<typeof setTimeout> | undefined;
	function hear(game: World, event: GameEvent) {
		if (event.type === "added" || event.type === "attack" || event.type === "died") return;	// not in the panel, and there can be many
		if (event.type === "dropped") {
			if (event.drop.token !== "piece") waiting[event.drop.token] += event.drop.amount;
			return;
		}
		if (event.type === "pickedUp") return pickedUp(event.drop);
		if (event.type === "life") {
			if (lifeTimer === undefined && game.selection.has(event.thing.id)) lifeTimer = setTimeout(() => { lifeTimer = undefined; selection.show(); }, LIFE_MS);
			return;
		}
		if (event.type === "survival") return islands.arena.update();
		if (event.type === "raid") return raids.updateBattle();
		if (event.type === "alarm") return game.status.island ? undefined : quest.alarm(event.x, event.y);
		if (event.type === "cast") return magic.cast(event.spell);
		if (event.type === "tool") magic.update();
		if (event.type === "status") showStatus(game);
		if (event.type === "collected") notices.collect(event.gained);
		if (event.type === "refused") {
			if (calling && event.reason === "notFound") notices.say(texts.noWorker);
			else if (game.status.visit && event.reason === "limit") notices.say(texts.noAssists);
			else notices.refuse(event.reason, event.resource);
		}
		showBottom(game);
		windows.update();
		if (event.type === "askToSell") selection.askToSell(event.thing);
		if (event.type === "selection") selection.offerHours();
		if (event.type === "levelUp") for (const level of event.levels) news.add(() => openLevelUp(windows, level));
		if (event.type === "goals") goals.add(event.goals);
		if (event.type === "got" && (event.by === "buyCollected" || event.by === "claimCollection")) {
			collections.changed();
			for (const one of event.rewards) if ("resource" in one && one.resource === "cash") notices.collect({ resource: "cash", amount: one.amount });
		} else if (event.type === "got") {
			if (event.by === "finishPieces") pieces.changed();
			const again = event.by === "buyPack" || event.by === "buyOffer" ? shop.bought() : null;
			const show = () => openRewards(windows, event, shop.openStorage, again);
			if (game.placement) news.add(show);
			else show();	// takes the place of the window where it was bought
		}
		news.next();	// perhaps the placement is over
		goals.next();
	}
	function detach() {
		stopListening?.();
		stopListening = null;
		world = null;
		clearTimeout(lifeTimer);
		lifeTimer = undefined;
		allies.stop();
		quest.stop();
		news.stop();
		windows.close();
		goals.stop();
		magic.stop();
		selection.stop();
		notices.stop();
		resources.stop();
		forgetWaiting();
	}

	let loaded = false, offered: World | null = null;
	/** Once for every village, after it was loaded. */
	function offerDaily() {
		if (!loaded || !world || world.status.island || world.status.visit || world.status.spy || offered === world) return;
		offered = world;
		news.add(() => openDaily(windows));
		news.add(quest.introduce);
		for (const helper of world.status.helpers) news.add(() => openHelper(windows, helper));
	}

	let timer: ReturnType<typeof setTimeout> | undefined;
	function showMessage(message: Message | null) {
		clearTimeout(timer);
		status.replaceChildren();
		if (!message || signal.aborted) return;
		loaded = message.type === "loaded" || loaded && message.type !== "loading";
		const box = element("div", "ui-message", element("p", "", describe(message)));
		if (message.type === "error") {
			box.classList.add("ui-error");
			if (message.detail) box.append(element("p", "ui-small", message.detail));
		}
		status.append(box);
		offerDaily();
		if (message.type === "loaded" && !message.missing.length) timer = setTimeout(() => status.replaceChildren(), LOADED_MS);
	}

	developer.start();
	return {
		async choosePlayer(players) {
			showMessage(null);	// nothing is being loaded while the player thinks
			const id = await choosePlayer(dialogs, players, options.createVillage);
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
			allies.attach();
			offerDaily();
		},
		showStats: developer.show,
		placeOf: token => token === "piece" ? { x: window.innerWidth / 2, y: window.innerHeight * 0.8 } : resources.placeOf(token),
		showMessage,
		destroy() {
			clearTimeout(timer);
			detach();
			listeners.abort();
			root.remove();
		},
	};
};
