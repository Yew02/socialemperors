// The bubbles above buildings that can be collected, and the amount that rises after that.
import { CanvasSource, Container, Rectangle, Sprite, Text, Texture } from "pixi.js";
import cash from "./original/cash.webp";
import food from "./original/food.webp";
import gold from "./original/gold.webp";
import gem from "./original/sign-gem.webp";
import helpers from "./original/helpers.webp";
import key from "./original/sign-key.webp";
import stone from "./original/stone.webp";
import wood from "./original/wood.webp";
import zz from "./original/zz.webp";
import type { Price, Resource, Thing, Time } from "../game/types.ts";
import type { ThingView } from "./thingView.ts";

/** zz: somebody is there, but the player has not chosen for how long. helpers: has to be finished by them. key, gem: from a quest */
type Sign = Resource | "zz" | "helpers" | "key" | "gem";
const FILES: Record<Sign, string> = { zz, gold, wood, stone, food, cash, helpers, key, gem };
/** collect_type "al" and "ag" of the config: activators of quests, there is no resource in them. */
const KEYS: ReadonlySet<number> = new Set([146, 210, 488, 491, 494, 497, 499, 1201, 1203, 1206, 1210]), GEMS: ReadonlySet<number> = new Set([88, 287]);
const ITEM = 90, BUBBLE = 122;	// px in the file: largest side of a key or gem, and height without the tip
const SCALE = 0.5;	// the files have twice the size
const SMALLEST = 0.6;	// zoom from which they do not get smaller on the screen
const LARGEST = 2;	// times their size
const OVERLAP = 12;	// px the tip is inside of the picture, buildings have some space above them
const RAISED = 11;	// px above the picture if there is a life bar
const HEIGHT = 4, SPEED = 3;	// px and radians per second

const RISE = 60;	// px
const LIFE = 1.2;	// seconds
const COLORS: Record<Resource, number> = { gold: 0xffe04a, wood: 0xe9b06c, stone: 0xe4e4e4, food: 0xffa25c, cash: 0x9be86a };

const BAR_WIDTH = 64, BAR_HEIGHT = 9;	// px
const BORDER = 1.5;
const BAR_SPACE = 14;	// px that a sign is higher if there is a bar below it

/** The Flash client shows them in the same cases, only for helpers it has no sign. */
export function signOf({ kind, ready, activity }: Pick<Thing, "kind" | "ready" | "activity">, time: Time): Sign | null {
	if (ready !== null && ready <= time) return kind.collect?.resource ?? (KEYS.has(kind.id) ? "key" : GEMS.has(kind.id) ? "gem" : "gold");
	if (activity?.helpers) return "helpers";
	return activity?.hours && (activity.inside.length || !activity.capacity) ? "zz" : null;
}

/** 0 to 1 while a unit is trained, two are mixed or something is harvested. */
export function progressOf({ kind, ready, activity }: Pick<Thing, "kind" | "ready" | "activity">, time: Time): number | null {
	const training = activity?.training;
	let begin: number, end: number;
	if (training) [begin, end] = [training.started, training.ready];
	else if (kind.harvest && activity && activity.started !== null && ready !== null && ready > time) [begin, end] = [activity.started, ready];
	else return null;
	return end > begin ? Math.min(Math.max((time - begin) / (end - begin), 0), 1) : 1;
}

/** How large a sign is at a zoom: readable from far away, but not as large as the buildings. */
export const signScale = (zoom: number) => Math.min(Math.max(1, SMALLEST / zoom), LARGEST);

/** Up and down, not all at the same time. */
export const bobbing = (seconds: number, id: number) => -HEIGHT * (1 + Math.sin(seconds * SPEED + id * 1.7)) / 2;

export class Signs {
	readonly root = new Container();
	readonly #sprites = new Map<number, Sprite>();
	readonly #bars = new Map<number, { readonly root: Container; readonly fill: Sprite }>();
	readonly #textures = new Map<Sign | "back" | "fill", Texture>();
	readonly #texts: { readonly text: Text; readonly y: number; age: number }[] = [];
	readonly #still = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") ?? { matches: false };
	#source: CanvasSource | null = null;
	#destroyed = false;

	/** Puts all pictures into one texture. */
	async load() {
		const pictures = await Promise.all((Object.keys(FILES) as Sign[]).map(async name => {
			const image = new Image();
			image.src = FILES[name];
			await image.decode();
			return { name, image };
		}));
		if (this.#destroyed) return;
		const canvas = document.createElement("canvas"), bubble = pictures[0]!.image;
		canvas.width = pictures.reduce((sum, { name, image }) => sum + (name === "key" || name === "gem" ? bubble : image).width + 2, 0) + BAR_WIDTH * 2 + 12;
		canvas.height = Math.max(...pictures.map(({ image }) => image.height)) + 2;
		const context = canvas.getContext("2d")!;
		const source = this.#source = new CanvasSource({ resource: canvas });
		let x = 0;
		for (const { name, image } of pictures) {
			if (name === "key" || name === "gem") {	// in the bubble of zz, without its letters
				const scale = ITEM / Math.max(image.width, image.height), width = image.width * scale, height = image.height * scale;
				context.drawImage(bubble, x, 0);
				context.fillStyle = "#fff";
				context.fillRect(x + 16, 16, bubble.width - 32, BUBBLE - 32);
				context.drawImage(image, x + (bubble.width - width) / 2, (BUBBLE - height) / 2, width, height);
				this.#textures.set(name, new Texture({ source, frame: new Rectangle(x, 0, bubble.width, bubble.height) }));
				x += bubble.width + 2;
				continue;
			}
			context.drawImage(image, x, 0);
			this.#textures.set(name, new Texture({ source, frame: new Rectangle(x, 0, image.width, image.height) }));
			x += image.width + 2;
		}
		const cut = (name: "back" | "fill", left: number, width: number, height: number) =>
			this.#textures.set(name, new Texture({ source, frame: new Rectangle(left, 0, width, height) }));
		const width = BAR_WIDTH / SCALE, height = BAR_HEIGHT / SCALE, border = BORDER / SCALE;
		context.fillStyle = "#000";
		context.fillRect(x, 0, width, height);
		context.fillStyle = "#fff";
		context.fillRect(x + border, border, width - border * 2, height - border * 2);
		cut("back", x, width, height);
		x += width + 2;
		const inner = height - border * 2;
		for (const [color, top, end] of [["#ffd800", 0, 1], ["#fff3a0", 0.12, 0.35], ["#e6c200", 0.6, 1]] as const) {
			context.fillStyle = color;
			context.fillRect(x, inner * top, 6, inner * (end - top));
		}
		cut("fill", x + 2, 2, inner);	// all columns are the same, it is stretched
	}

	/** For every building on the screen in every frame. */
	show(id: number, view: ThingView, sign: Sign | null, progress: number | null, seconds: number, zoom: number, raised = false) {
		const sprite = this.#sprites.get(id), bar = this.#bars.get(id);
		const top = sign || progress !== null ? view.top() : null, texture = sign && this.#textures.get(sign);
		if (sprite) sprite.visible = false;
		if (bar) bar.root.visible = false;
		if (!top || !this.#source) return;
		const scale = signScale(zoom), above = raised ? top[1] - RAISED * scale : top[1] + OVERLAP;	// there is a life bar
		if (progress !== null) {
			const { root, fill } = bar ?? this.#addBar(id);
			root.visible = true;
			root.position.set(top[0], above);
			root.scale.set(scale);
			fill.width = (BAR_WIDTH - BORDER * 2) * progress;
		}
		if (!texture) return;
		const shown = sprite ?? this.#add(id);
		shown.visible = true;
		shown.texture = texture;
		shown.scale.set(SCALE * scale);
		const move = this.#still.matches ? 0 : bobbing(seconds, id);
		shown.position.set(top[0], above + move - (progress === null ? 0 : BAR_SPACE * scale));
	}

	#add(id: number): Sprite {
		const sprite = this.root.addChild(new Sprite());
		sprite.anchor.set(0.5, 1);
		this.#sprites.set(id, sprite);
		return sprite;
	}

	#addBar(id: number) {
		const root = this.root.addChild(new Container()), back = root.addChild(new Sprite(this.#textures.get("back")!));
		const fill = root.addChild(new Sprite(this.#textures.get("fill")!));
		back.setSize(BAR_WIDTH, BAR_HEIGHT);
		back.position.set(-BAR_WIDTH / 2, -BAR_HEIGHT);
		fill.height = BAR_HEIGHT - BORDER * 2;
		fill.position.set(BORDER - BAR_WIDTH / 2, BORDER - BAR_HEIGHT);
		const bar = { root, fill };
		this.#bars.set(id, bar);
		return bar;
	}

	hide(id: number) {
		const sprite = this.#sprites.get(id);
		if (sprite) sprite.visible = false;
		const bar = this.#bars.get(id);
		if (bar) bar.root.visible = false;
	}

	remove(id: number) {
		this.#sprites.get(id)?.destroy();
		this.#sprites.delete(id);
		this.#bars.get(id)?.root.destroy({ children: true });
		this.#bars.delete(id);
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
		for (const { root } of this.#bars.values()) root.destroy({ children: true });
		this.#bars.clear();
		for (const texture of this.#textures.values()) texture.destroy();
		this.#source?.destroy();
	}
}
