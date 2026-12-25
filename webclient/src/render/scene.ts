// The camera shows how a boss leaves or a door opens, like Scene.moveTo of the Flash client. The player can not move the map meanwhile.
import { Container, Graphics, Text } from "pixi.js";
import { tileX, tileY } from "./map.ts";
import { signScale } from "./signs.ts";
import type { Scene } from "../game/types.ts";
import type { Camera } from "./camera.ts";
import type { ThingView } from "./thingView.ts";

type Times = Pick<Scene, "arrive" | "delay" | "fade" | "leave" | "end">;
const BAR = 0.2, BARS = 1;	// of the height of the screen, and seconds: Scene.cortinaIn
const LINE = 1.2, TAIL = 14, SIDE = 20, EDGE = 9, FONT = 17;	// px, of BS_MC

const limit = (value: number) => Math.min(Math.max(value, 0), 1);
const easeOutCubic = (part: number) => 1 - (1 - limit(part)) ** 3;
/** 0 at the end if it takes no time. */
const share = (seconds: number, all: number) => all > 0 ? seconds / all : seconds >= 0 ? 1 : 0;

/** 0: the camera is where the player left it, 1: at the scene */
export const cameraPart = (seconds: number, { arrive, leave }: Times) =>
	seconds < leave ? easeOutCubic(share(seconds, arrive)) : 1 - easeOutCubic(share(seconds - leave, arrive));
/** How visible the thing is. */
export const thingAlpha = (seconds: number, { arrive, delay, fade }: Times) => 1 - limit(share(seconds - arrive - delay, fade));
/** How far the black bars are on the screen. They go away after the camera is back. */
export const barPart = (seconds: number, { arrive, leave, end }: Times) =>
	seconds < leave + arrive ? easeOutCubic(seconds / BARS) : 1 - easeOutCubic(share(seconds - leave - arrive, end - leave - arrive));

export class ScenePlayer {
	/** On the screen, not on the map. */
	readonly bars = new Graphics();
	readonly root = new Container();	// the bubble, on the map
	readonly #camera: Camera;
	#scene: Scene | null = null;
	#seconds = 0;
	#height = 0;	// of the bubble, px
	#screen = 0;	// height, px
	#from = { x: 0, y: 0 };

	constructor(camera: Camera) { this.#camera = camera; }

	/** Every frame, before anything else asks the camera. `began`: a scene has just begun */
	update(scene: Scene | null, elapsed: number, width: number, height: number, began: () => void) {
		const camera = this.#camera;
		if (scene !== this.#scene) {
			if (this.#scene) {	// it can end earlier, too
				camera.x = this.#from.x;
				camera.y = this.#from.y;
			}
			this.#clear();
			this.#scene = scene;
			this.#seconds = 0;
			if (scene) {
				this.#from = { x: camera.x, y: camera.y };
				if (scene.says) this.#say(scene.says);
				began();
			}
		} else if (scene) this.#seconds += elapsed;
		if (!scene) return;
		this.#screen = height;
		const part = cameraPart(this.#seconds, scene), { x, y } = this.#from;
		camera.x = x + (width / 2 - tileX(scene.x, scene.y) * camera.zoom - x) * part;
		camera.y = y + (height / 2 - tileY(scene.x, scene.y) * camera.zoom - y) * part;
		const bar = height * BAR * barPart(this.#seconds, scene);
		this.bars.clear();
		if (bar > 0) this.bars.rect(0, 0, width, bar).rect(0, height - bar, width, bar).fill(0);
	}

	/** After the thing was drawn. undefined: it is gone */
	show(view: ThingView | undefined) {
		const scene = this.#scene;
		if (!scene) return;
		const alpha = view ? thingAlpha(this.#seconds, scene) : 0, top = view?.top();
		if (view) view.root.alpha = alpha;
		this.root.visible = !!top && this.#seconds >= scene.arrive && alpha > 0;
		if (!top || !this.root.visible) return;
		this.root.alpha = alpha;
		const { y, zoom } = this.#camera, scale = signScale(zoom);
		this.root.scale.set(scale);
		// some bosses are higher than the screen: not behind the black bar
		this.root.position.set(top[0], Math.max(top[1], (this.#screen * BAR + EDGE - y) / zoom + this.#height * scale));
	}

	/** BS_MC: the tip is at the lower left, above the thing. */
	#say(says: string) {
		const text = new Text({ text: says, resolution: 2, style: { fontFamily: "Game Text, Arial Rounded MT Bold, Arial, sans-serif", fontSize: FONT, align: "center", fill: 0 } });
		const width = Math.max(text.width + SIDE * 2, 80), height = text.height + EDGE * 2, radius = Math.min(height / 2, 20), bottom = -TAIL;
		const shape = new Graphics().moveTo(0, 0).lineTo(7, bottom - radius * 0.3).arcTo(0, bottom - radius * 0.6, 0, bottom - radius, radius)
			.lineTo(0, bottom - height + radius).arcTo(0, bottom - height, radius, bottom - height, radius)
			.lineTo(width - radius, bottom - height).arcTo(width, bottom - height, width, bottom - height + radius, radius)
			.lineTo(width, bottom - radius).arcTo(width, bottom, width - radius, bottom, radius)
			.lineTo(27, bottom).closePath().fill(0xffffff).stroke({ width: LINE, color: 0 });
		this.#height = height + TAIL;
		text.position.set((width - text.width) / 2, bottom - height + EDGE);
		this.root.addChild(shape, text);
		this.root.visible = false;
	}

	#clear() {
		for (const child of this.root.removeChildren()) child.destroy();
		this.bars.clear();
	}

	destroy() { this.#clear(); }
}
