// The only file that knows all layers: creates and connects them.
import { createWorld } from "./game/world.ts";
import { connectInput } from "./input.ts";
import { createApi, NetError } from "./net/api.ts";
import { createRenderer } from "./render/renderer.ts";
import type { Renderer } from "./render/types.ts";
import { createUi } from "./ui/ui.ts";
import type { Command, CommandResult, Start, VillageData, World } from "./game/types.ts";
import type { Settings, Ui } from "./ui/types.ts";

declare global { interface Window { game?: { world: World; renderer: Renderer } } }

const TOWN = "town";	// for the time after a reload
const root = document.getElementById("app")!;
let world: World | undefined, renderer: Renderer | undefined, settings: Settings | undefined;

function apply() {
	if (!renderer || !settings) return;
	renderer.showFootprints(settings.footprints);
	renderer.setBudget(settings.textureBudget === null ? null : settings.textureBudget * 1e6);
}

/** Ends what is on the screen now. */
let leave = () => {};

async function show(ui: Ui, village: VillageData, begun: number) {
	leave();
	let isShown = true;
	const send = async (command: Command): Promise<CommandResult> => isShown ? api.send(command) : { ok: false, time: null, reason: "takenOver" };
	const game = world = createWorld(village, { send: village.readOnly && !village.visit ? undefined : send });
	const drawing = renderer = await createRenderer(game, api, root);
	drawing.setPurse(token => ui.placeOf(token));
	const disconnect = connectInput(game, drawing);
	ui.attach(game);
	apply();

	let last = performance.now(), shown = last, frame = 0;
	const loop = (now: number) => {
		game.update(Math.min(Math.max(now - last, 0), 100) / 1000);	// no jumps after the tab was in the background
		last = now;
		drawing.draw(now);
		if (now - shown >= 1000) {
			ui.showStats(drawing.stats());
			shown = now;
		}
		if (isShown) frame = requestAnimationFrame(loop);
	};
	frame = requestAnimationFrame(loop);
	leave = () => {
		leave = () => {};
		isShown = false;
		world = renderer = undefined;
		cancelAnimationFrame(frame);
		disconnect();
		drawing.destroy();
	};

	await drawing.ready();
	if (!isShown) return;
	ui.showMessage({ type: "loaded", seconds: (performance.now() - begun) / 1000, missing: [...drawing.missing] });
	window.game = { world: game, renderer: drawing };	// for tests
}

async function start(ui: Ui) {
	const begun = performance.now();
	ui.showMessage({ type: "loading" });
	root.addEventListener("wheel", ({ target }) => { if (target instanceof HTMLCanvasElement) world?.dispatch({ type: "did", watch: "zoom" }); }, { passive: true });
	const players = await api.players();
	const wanted = new URLSearchParams(location.search).get("player");
	const player = players.find(({ id }) => id === wanted) ?? (players.length > 1 ? null : players[0]);
	await show(ui, await api.open(player === null ? await ui.choosePlayer(players) : player?.id, Number(sessionStorage.getItem(TOWN)) || 0), begun);
}

/** To an island or a neighbor. The answer: why it is not possible, or null */
async function depart(order: Start) {
	const begun = performance.now(), result = await api.depart(order);
	if (!result.ok) return result.reason;
	ui.showMessage({ type: "loading" });
	show(ui, result.village, begun).catch(fail);
	return null;
}

function open(player: string) {
	const begun = performance.now();
	sessionStorage.removeItem(TOWN);
	ui.showMessage({ type: "loading" });
	api.idle().then(() => api.open(player)).then(village => show(ui, village, begun)).catch(fail);
}

/** To a village of the same player, after an island, a visit or a look at a rival the one from before. */
function goHome(town = world?.status.visit?.home ?? world?.status.spy?.home ?? world?.status.towns.current ?? 0) {
	const player = world?.status.player?.id, begun = performance.now();
	sessionStorage.setItem(TOWN, String(town));
	ui.showMessage({ type: "loading" });
	api.idle().then(() => api.open(player, town)).then(village => show(ui, village, begun)).catch(fail);
}

function fail(error: unknown) {
	console.error(error);
	const detail = error instanceof Error ? error.message : String(error);
	const graphics = document.createElement("canvas").getContext("webgl2");
	ui.showMessage({ type: "error", reason: error instanceof NetError ? error.reason : graphics ? "unknown" : "graphics", detail });
}

const api = createApi({ onRetry: attempt => ui.showMessage({ type: "retrying", attempt }) });
const ui = createUi(root, {
	loadCatalog: () => api.catalog(),
	loadCollections: () => api.collections(),
	loadIslands: () => api.islands(),
	loadRivals: () => api.rivals(),
	loadNeighbors: () => api.neighbors(),
	onVisit: neighbor => depart({ type: "visit", neighbor }),
	onDepart: depart,
	onReturn: () => goHome(),
	onTravel: goHome,
	thumbnail: image => api.thumbnail(image),
	figure: image => api.figure(image),
	picture: name => api.picture(name),
	look: (x, y) => renderer?.look(x, y),
	async createVillage(village) {
		try {
			return await api.create(village);
		} catch (error) {
			console.error(error);
			return { reason: "offline" };
		}
	},
	onOpen: open,
	onReload: () => location.reload(),
	dispatch: action => world?.dispatch(action),
	onSettings: value => { settings = value; apply(); },
});
start(ui).catch(fail);
