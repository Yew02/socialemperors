// What enemies leave on the ground, Token of the Flash client: it jumps out, waits, and flies to the top of the screen when it is picked up.
import { CanvasSource, Container, Rectangle, Sprite, Texture } from "pixi.js";
import type { Effects } from "./effects.ts";
import { tileX, tileY } from "./map.ts";
import file from "./original/pieces.webp";
import type { Drop } from "../game/types.ts";

interface Point { readonly x: number; readonly y: number }
/** px of the world, from the tile where the enemy died: where it begins and where it lies */
const PATHS: Record<Drop["token"], readonly [number, number]> = { gold: [30, 80], xp: [-30, -80], piece: [0, 0] };
const DEEP = 60;
const JUMP = 1, FLIGHT = 0.7, FADE = 0.5;	// seconds
const SIZE = 1.2, PIECE = 60, PIECE_SIZE = 0.85;
const TOUCH = 26;	// px on the screen around the middle

/** easeOutBounce */
export function bounce(t: number): number {
	if (t < 1 / 2.75) return 7.5625 * t * t;
	const [middle, height] = t < 2 / 2.75 ? [1.5, 0.75] : t < 2.5 / 2.75 ? [2.25, 0.9375] : [2.625, 0.984375];
	return 7.5625 * (t - middle / 2.75) ** 2 + height;
}

interface Lying { readonly drop: Drop; readonly sprite: Sprite; age: number }
interface Flying { readonly sprite: Sprite; readonly drop: Drop; readonly from: Point; readonly to: Point; age: number }

export class Drops {
	/** In the world */
	readonly root = new Container();
	/** On the screen */
	readonly flying = new Container();
	readonly #effects: Effects;
	readonly #lying = new Map<number, Lying>();
	#flights: Flying[] = [];
	#pieces: CanvasSource | null = null;
	readonly #textures = new Map<string, Texture>();

	constructor(effects: Effects) { this.#effects = effects; }

	get count() { return this.#lying.size; }

	show(drop: Drop) {
		const sprite = new Sprite();
		sprite.visible = false;
		this.root.addChild(sprite);
		if (drop.token !== "piece") this.#effects.prepare(pictureOf(drop.token));
		else if (!this.#pieces) void this.#load();
		this.#lying.set(drop.id, { drop, sprite, age: 0 });
	}

	async #load() {
		const canvas = document.createElement("canvas"), source = this.#pieces = new CanvasSource({ resource: canvas }), image = new Image();
		image.src = file;
		try {
			await image.decode();
		} catch {
			return;	// what it is can be read when it is picked up
		}
		if (source.destroyed) return;
		source.resize(image.width, image.height);
		canvas.getContext("2d")!.drawImage(image, 0, 0);
		source.update();
	}

	/** The one at this point of the world, null: none */
	at(x: number, y: number, zoom: number): number | null {
		let found: number | null = null;
		for (const [id, { sprite }] of this.#lying) if (Math.hypot(sprite.x - x, sprite.y - y) * zoom <= TOUCH) found = id;	// the last one is in front
		return found;
	}

	/** (x, y): from the world to the screen. to: on the screen */
	pickUp(drop: Drop, toScreen: (at: Point) => Point, to: Point) {
		const lying = this.#lying.get(drop.id);
		if (!lying) return;
		this.#lying.delete(drop.id);
		this.#place(lying);
		this.#flights.push({ sprite: lying.sprite, drop, from: toScreen(lying.sprite), to, age: 0 });
		this.flying.addChild(lying.sprite);
	}

	#place({ drop, sprite, age }: Lying) {
		const [begin, end] = PATHS[drop.token], t = Math.min(age / JUMP, 1);
		sprite.position.set(tileX(drop.x, drop.y) + begin + (end - begin) * t, tileY(drop.x, drop.y) + DEEP * bounce(t));
	}

	/** false: still loading */
	#draw(sprite: Sprite, drop: Drop, seconds: number, size: number): boolean {
		if (drop.token === "piece") {
			const { collection, place } = drop.piece!, key = `${collection},${place}`;
			if (!this.#pieces || this.#pieces.width < PIECE) return false;
			let texture = this.#textures.get(key);
			if (!texture) {
				texture = new Texture({ source: this.#pieces, frame: new Rectangle((place - 1) * PIECE, (collection - 1) * PIECE, PIECE, PIECE) });
				this.#textures.set(key, texture);
			}
			sprite.texture = texture;
			sprite.anchor.set(0.5);
			sprite.scale.set(size * PIECE_SIZE);
		} else {
			const effect = this.#effects.get(pictureOf(drop.token));
			if (!effect) return false;
			sprite.texture = effect.textures[Math.floor(seconds * effect.fps) % effect.textures.length]!;
			sprite.anchor.copyFrom(sprite.texture.defaultAnchor!);
			sprite.scale.set(size * effect.scale);
		}
		return true;
	}

	update(elapsed: number, zoom: number) {
		for (const lying of this.#lying.values()) {
			lying.age += elapsed;
			this.#place(lying);
			lying.sprite.visible = this.#draw(lying.sprite, lying.drop, lying.age, SIZE / zoom);	// always the same size on the screen
		}
		this.#flights = this.#flights.filter(flight => {
			const { sprite, drop, from, to } = flight;
			flight.age += elapsed;
			const t = Math.min(flight.age / FLIGHT, 1), after = Math.max(0, flight.age - FLIGHT) / FADE;
			if (after >= 1) {
				sprite.destroy();
				return false;
			}
			sprite.position.set(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t * t);
			sprite.visible = this.#draw(sprite, drop, flight.age, 1 + after);
			sprite.alpha = 1 - 0.7 * after;
			return true;
		});
	}

	destroy() {
		for (const { sprite } of [...this.#lying.values(), ...this.#flights]) sprite.destroy();
		this.#lying.clear();
		this.#flights = [];
		for (const texture of this.#textures.values()) texture.destroy();
		this.#pieces?.destroy();
	}
}

const pictureOf = (token: "gold" | "xp") => token === "gold" ? "tokenGold" : "tokenXp";
