// The only file that knows all layers: creates and connects them.
import { createWorld } from "./game/world.ts";
import { connectInput } from "./input.ts";
import { createApi, NetError } from "./net/api.ts";
import { createRenderer } from "./render/renderer.ts";
import type { Renderer } from "./render/types.ts";
import { createUi } from "./ui/ui.ts";
import type { World } from "./game/types.ts";
import type { Settings, Ui } from "./ui/types.ts";

declare global { interface Window { game?: { world: World; renderer: Renderer } } }

const root = document.getElementById("app")!;
let world: World | undefined, renderer: Renderer | undefined, settings: Settings | undefined;

function apply() {
	if (!renderer || !settings) return;
	renderer.showFootprints(settings.footprints);
	renderer.setBudget(settings.textureBudget === null ? null : settings.textureBudget * 1e6);
}

async function start(ui: Ui) {
	const begun = performance.now();
	ui.showMessage({ type: "loading" });
	const players = await api.players();
	const wanted = new URLSearchParams(location.search).get("player");
	const player = players.find(({ id }) => id === wanted) ?? (players.length > 1 ? null : players[0]);
	const village = await api.open(player === null ? await ui.choosePlayer(players) : player?.id);
	const game = world = createWorld(village, { send: village.readOnly ? undefined : api.send });
	const drawing = renderer = await createRenderer(game, api, root);
	drawing.setPurse(token => ui.placeOf(token));
	connectInput(game, drawing);
	root.addEventListener("wheel", ({ target }) => { if (target instanceof HTMLCanvasElement) game.dispatch({ type: "did", watch: "zoom" }); }, { passive: true });
	ui.attach(game);
	apply();

	let last = performance.now(), shown = last;
	const loop = (now: number) => {
		game.update(Math.min(Math.max(now - last, 0), 100) / 1000);	// no jumps after the tab was in the background
		last = now;
		drawing.draw(now);
		if (now - shown >= 1000) {
			ui.showStats(drawing.stats());
			shown = now;
		}
		requestAnimationFrame(loop);
	};
	requestAnimationFrame(loop);

	await drawing.ready();
	ui.showMessage({ type: "loaded", seconds: (performance.now() - begun) / 1000, missing: [...drawing.missing] });
	window.game = { world: game, renderer: drawing };	// for tests
}

const api = createApi({ onRetry: attempt => ui.showMessage({ type: "retrying", attempt }) });
const ui = createUi(root, {
	loadCatalog: () => api.catalog(),
	loadCollections: () => api.collections(),
	thumbnail: image => api.thumbnail(image),
	picture: name => api.picture(name),
	look: (x, y) => renderer?.look(x, y),
	onReload: () => location.reload(),
	dispatch: action => world?.dispatch(action),
	onSettings: value => { settings = value; apply(); },
});
start(ui).catch((error: unknown) => {
	console.error(error);
	const detail = error instanceof Error ? error.message : String(error);
	const graphics = document.createElement("canvas").getContext("webgl2");
	ui.showMessage({ type: "error", reason: error instanceof NetError ? error.reason : graphics ? "unknown" : "graphics", detail });
});
