// The bubbles above buildings that can be collected, and the amount that rises after that.
import { CanvasSource, Container, Rectangle, Sprite, Text, Texture } from "pixi.js";
import cash from "./original/cash.webp";
import food from "./original/food.webp";
import gold from "./original/gold.webp";
import stone from "./original/stone.webp";
import wood from "./original/wood.webp";
import type { Price, Resource } from "../game/types.ts";
import type { ThingView } from "./thingView.ts";

const FILES: Record<Resource, string> = { gold, wood, stone, food, cash };
const SCALE = 0.5;	// the files have twice the size
const SMALLEST = 0.6;	// zoom from which they do not get smaller on the screen
const LARGEST = 2;	// times their size
const OVERLAP = 12;	// px the tip is inside of the picture, buildings have some space above them
const HEIGHT = 4, SPEED = 3;	// px and radians per second

const RISE = 60;	// px
const LIFE = 1.2;	// seconds
const COLORS: Record<Resource, number> = { gold: 0xffe04a, wood: 0xe9b06c, stone: 0xe4e4e4, food: 0xffa25c, cash: 0x9be86a };

/** How large a sign is at a zoom: readable from far away, but not as large as the buildings. */
export const signScale = (zoom: number) => Math.min(Math.max(1, SMALLEST / zoom), LARGEST);

/** Up and down, not all at the same time. */
export const bobbing = (seconds: number, id: number) => -HEIGHT * (1 + Math.sin(seconds * SPEED + id * 1.7)) / 2;

export class Signs {
	readonly root = new Container();
	readonly #sprites = new Map<number, Sprite>();
	readonly #textures = new Map<Resource, Texture>();
	readonly #texts: { readonly text: Text; readonly y: number; age: number }[] = [];
	readonly #still = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") ?? { matches: false };
	#source: CanvasSource | null = null;
	#destroyed = false;

	/** Puts all pictures into one texture. */
	async load() {
		const pictures = await Promise.all((Object.keys(FILES) as Resource[]).map(async name => {
			const image = new Image();
			image.src = FILES[name];
			await image.decode();
			return { name, image };
		}));
		if (this.#destroyed) return;
		const canvas = document.createElement("canvas");
		canvas.width = pictures.reduce((sum, { image }) => sum + image.width + 2, 0);
		canvas.height = Math.max(...pictures.map(({ image }) => image.height)) + 2;
		const context = canvas.getContext("2d")!;
		const source = this.#source = new CanvasSource({ resource: canvas });
		let x = 0;
		for (const { name, image } of pictures) {
			context.drawImage(image, x, 0);
			this.#textures.set(name, new Texture({ source, frame: new Rectangle(x, 0, image.width, image.height) }));
			x += image.width + 2;
		}
	}

	/** For every building on the screen in every frame. */
	show(id: number, view: ThingView, ready: boolean, seconds: number, zoom: number) {
		const sprite = this.#sprites.get(id);
		const top = ready ? view.top() : null, texture = this.#textures.get(view.thing.kind.collect?.resource ?? "gold");
		if (!top || !texture) {
			if (sprite) sprite.visible = false;
			return;
		}
		const shown = sprite ?? this.#add(id);
		shown.visible = true;
		shown.texture = texture;
		shown.scale.set(SCALE * signScale(zoom));
		shown.position.set(top[0], top[1] + OVERLAP + (this.#still.matches ? 0 : bobbing(seconds, id)));
	}

	#add(id: number): Sprite {
		const sprite = this.root.addChild(new Sprite());
		sprite.anchor.set(0.5, 1);
		this.#sprites.set(id, sprite);
		return sprite;
	}

	hide(id: number) {
		const sprite = this.#sprites.get(id);
		if (sprite) sprite.visible = false;
	}

	remove(id: number) {
		this.#sprites.get(id)?.destroy();
		this.#sprites.delete(id);
	}

	/** The building whose sign is at a point of the world. */
	at(x: number, y: number): number | null {
		let result: number | null = null, front = -Infinity;
		for (const [id, { visible, position, scale, texture }] of this.#sprites) {
			if (!visible || Math.abs(x - position.x) > texture.width * scale.x / 2 || y > position.y || y < position.y - texture.height * scale.y) continue;
			if (position.y >= front) {
				front = position.y;
				result = id;
			}
		}
		return result;
	}

	collected(view: ThingView, { resource, amount }: Price, zoom: number) {
		const top = view.top();
		if (!top || !amount) return;
		const text = new Text({
			text: `+${amount.toLocaleString("en-US")}`,
			style: { fontFamily: "Arial Rounded MT Bold, Arial, sans-serif", fontWeight: "bold", fontSize: 30, fill: COLORS[resource], stroke: { color: 0x2a1a00, width: 6, join: "round" } },
			resolution: 2,
		});
		text.anchor.set(0.5, 1);
		text.scale.set(signScale(zoom));
		text.position.set(top[0], top[1] + OVERLAP);
		this.root.addChild(text);
		this.#texts.push({ text, y: text.y, age: 0 });
	}

	/** Lets the amounts rise. */
	update(elapsed: number) {
		for (let i = this.#texts.length; i--;) {
			const item = this.#texts[i]!, part = (item.age += elapsed) / LIFE;
			if (part >= 1) {
				item.text.destroy();
				this.#texts.splice(i, 1);
				continue;
			}
			if (!this.#still.matches) item.text.y = item.y - RISE * (1 - (1 - part) ** 2);
			item.text.alpha = Math.min(1, (1 - part) * 3);
		}
	}

	destroy() {
		this.#destroyed = true;
		for (const { text } of this.#texts) text.destroy();
		this.#texts.length = 0;
		for (const sprite of this.#sprites.values()) sprite.destroy();
		this.#sprites.clear();
		for (const texture of this.#textures.values()) texture.destroy();
		this.#source?.destroy();
	}
}
