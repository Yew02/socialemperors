// The pictures of projectiles, fire and special attacks, made by convert/projectiles.py. There are four pages: what normal units use,
// the other projectiles, what is seen where a special attack hits, and the spells.
// Nothing is loaded before the first fight.
import { CanvasSource, Rectangle, Texture } from "pixi.js";
import common from "./original/projectiles.webp";
import more from "./original/projectiles1.webp";
import special from "./original/projectiles2.webp";
import spells from "./original/projectiles3.webp";
import json from "./original/projectiles.json";

interface PictureData {
	readonly page: number;
	readonly fps: number;
	readonly scale: number;
	/** x, y, width, height, offset x, offset y */
	readonly frames: readonly (readonly number[])[];
	/** A beam: it begins at the attacker, and is stretched until the target. px */
	readonly length?: number;
	/** Is not turned in the direction of the flight. */
	readonly upright?: boolean;
}
export const PICTURES = json as unknown as Readonly<Record<string, PictureData>>;

export interface Effect {
	readonly fps: number;
	readonly scale: number;
	readonly length: number | null;
	readonly upright: boolean;
	/** The anchor is the point that flies, or the ground below a fire. */
	readonly textures: readonly Texture[];
}

/** Both "arrow" and "p.arrow", the name in the Flash client. What has no picture looks like an arrow. */
export function pictureName(name: string): string {
	const short = name.startsWith("p.") ? name.slice(2) : name;
	return Object.hasOwn(PICTURES, short) ? short : "arrow";
}

export class Effects {
	readonly #files = [common, more, special, spells];
	readonly #sources: (CanvasSource | "loading" | "failed" | undefined)[] = [];
	readonly #effects = new Map<string, Effect>();
	#destroyed = false;

	/** Starts loading the page that has it. */
	prepare(name: string) {
		const { page } = PICTURES[name]!;
		if (this.#sources[page]) return;
		this.#sources[page] = "loading";
		void this.#load(page);
	}

	async #load(page: number) {
		try {
			const image = new Image();
			image.src = this.#files[page]!;
			await image.decode();
			if (this.#destroyed) return;
			const canvas = document.createElement("canvas");
			canvas.width = image.width;
			canvas.height = image.height;
			canvas.getContext("2d")!.drawImage(image, 0, 0);
			this.#sources[page] = new CanvasSource({ resource: canvas });
		} catch (error) {
			this.#sources[page] = "failed";
			console.warn("The pictures of projectiles and fire can not be shown", error);
		}
	}

	/** `name`: a key of PICTURES. null: not loaded yet */
	get(name: string): Effect | null {
		const known = this.#effects.get(name);
		if (known) return known;
		const data = PICTURES[name]!, source = this.#sources[data.page];
		if (!source) this.prepare(name);
		if (!source || typeof source === "string") return null;
		const textures = data.frames.map(([x, y, width, height, left, top]) => new Texture({
			source, frame: new Rectangle(x, y, width, height), defaultAnchor: { x: -left! / width!, y: -top! / height! },
		}));
		const effect = { fps: data.fps, scale: 1 / data.scale, length: data.length ?? null, upright: !!data.upright, textures };
		this.#effects.set(name, effect);
		return effect;
	}

	destroy() {
		this.#destroyed = true;
		for (const { textures } of this.#effects.values()) for (const texture of textures) texture.destroy();
		this.#effects.clear();
		for (const source of this.#sources) if (source && typeof source !== "string") source.destroy();
	}
}
