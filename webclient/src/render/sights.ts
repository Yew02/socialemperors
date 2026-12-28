// What can be seen of special attacks: fire, diamonds or a wave at a place, and words above units.
import { CanvasSource, Container, Sprite, Texture } from "pixi.js";
import { tileX, tileY } from "./map.ts";
import type { Sight, Tile } from "../game/types.ts";
import { PICTURES } from "./effects.ts";
import type { Effects } from "./effects.ts";

interface Look {
	/** In PICTURES */
	readonly picture: string;
	/** null: once through all pictures */
	readonly seconds: number | null;
	/** Under the units, as large as the area. Others have the size of their picture. */
	readonly ground?: boolean;
	/** Under the units, in the size of its picture */
	readonly flat?: boolean;
	readonly alpha?: number;
	/** Times its picture */
	readonly scale?: number;
}
export const LOOKS: Readonly<Partial<Record<Sight, Look>>> = {
	fire: { picture: "magicFire", seconds: 0.8 }, flames: { picture: "magicFlames", seconds: 1.5 },
	diamonds: { picture: "blastDiamonds", seconds: 2.5 }, explosion: { picture: "blastExplosion", seconds: null },
	slime: { picture: "slime", seconds: 40, flat: true }, wave: { picture: "blastEnergy", seconds: null, ground: true },
	hole: { picture: "antimatter", seconds: 4, ground: true },
	stone: { picture: "magicStone", seconds: null }, fireArrow: { picture: "magicFireArrow", seconds: null }, boulder: { picture: "magicBoulder", seconds: null }, tail: { picture: "magicTail", seconds: null },
	crack: { picture: "magicCrack", seconds: null, ground: true },
	spellFire: { picture: "spellFire", seconds: null, scale: 2 }, spellFrozen: { picture: "spellFrozen", seconds: null, scale: 0.5, alpha: 0.7 },
	spellShield: { picture: "spellShield", seconds: null, alpha: 0.3 }, spellHole: { picture: "spellHole", seconds: null, flat: true, alpha: 0.85 },
};
const FADES = 0.25;	// seconds
const RADIUS = Math.SQRT2 * (tileX(1, 0) - tileX(0, 0));	// px to the side, of an area of one tile
const MOST = 200;

interface Shown { readonly sprite: Sprite; readonly look: Look; readonly size: number; readonly seconds: number | null; age: number }

export class Sights {
	readonly root = new Container();
	/** What lies on the ground */
	readonly ground = new Container();
	readonly #effects: Effects;
	readonly #shown: Shown[] = [];

	constructor(effects: Effects) { this.#effects = effects; }

	get count() { return this.#shown.length; }

	show(sight: Sight, x: Tile, y: Tile, size: number, seconds?: number) {
		if (this.#shown.length >= MOST) return;
		const look = LOOKS[sight] ?? { picture: sight, seconds: null };
		if (!(look.picture in PICTURES)) return;	// some types have none, also in Flash
		const sprite = new Sprite();
		sprite.visible = false;
		sprite.position.set(tileX(x, y), tileY(x, y));
		(look.ground || look.flat ? this.ground : this.root).addChild(sprite);
		this.#effects.prepare(look.picture);
		this.#shown.push({ sprite, look, size, seconds: seconds ?? look.seconds, age: 0 });
	}

	update(elapsed: number) {
		for (let i = this.#shown.length; i--;) {
			const one = this.#shown[i]!, { sprite, look: { picture, ground, alpha = 1, scale: times = 1 }, seconds, size } = one, effect = this.#effects.get(picture);
			one.age += elapsed;
			const lasts = seconds ?? (effect ? effect.textures.length / effect.fps : 1);
			if (one.age >= lasts) {
				sprite.destroy();
				this.#shown.splice(i, 1);
				continue;
			}
			if (!effect) continue;
			const { textures, fps, scale } = effect, frame = Math.floor(one.age * fps);
			sprite.visible = true;
			sprite.texture = textures[frame % textures.length]!;
			sprite.anchor.copyFrom(sprite.texture.defaultAnchor!);
			sprite.scale.set(ground ? size * RADIUS * 2 / Math.max(...textures.map(({ width }) => width)) : scale * times * Math.max(1, size));
			sprite.alpha = alpha * Math.min(1, (lasts - one.age) / FADES);
		}
	}

	destroy() {
		for (const { sprite } of this.#shown) sprite.destroy();
		this.#shown.length = 0;
	}
}

// ---- words ----

const RISE = 40, SECONDS = 1.6;
const FONT = 16, LARGE = 2, PAD = 6;	// px, how much larger the picture is, and around it

/** Text.showText of the Flash client: black the name of an attack, red why it is not possible. */
export class Words {
	readonly root = new Container();
	readonly #shown: { readonly sprite: Sprite; readonly x: number; readonly y: number; age: number }[] = [];

	say(text: string, refused: boolean, x: number, y: number) {
		const canvas = document.createElement("canvas"), context = canvas.getContext("2d")!;
		const font = `${FONT * LARGE}px "Game Title", "Arial Rounded MT Bold", Arial, sans-serif`;
		context.font = font;
		canvas.width = Math.ceil(context.measureText(text).width) + PAD * 2 * LARGE;
		canvas.height = (FONT + PAD * 2) * LARGE;
		context.font = font;	// forgotten with the new size
		context.textBaseline = "middle";
		context.lineJoin = "round";
		context.lineWidth = 3 * LARGE;
		context.strokeStyle = "#fff";
		context.fillStyle = refused ? "#d00000" : "#000";
		context.strokeText(text, PAD * LARGE, canvas.height / 2);
		context.fillText(text, PAD * LARGE, canvas.height / 2);
		const sprite = this.root.addChild(new Sprite(new Texture({ source: new CanvasSource({ resource: canvas }) })));
		sprite.anchor.set(0.5, 1);
		for (const one of this.#shown) if (Math.abs(one.x - x) < 1 && Math.abs(one.y - y) < 1) one.age = SECONDS;	// clicked quickly
		this.#shown.push({ sprite, x, y, age: 0 });
	}

	update(elapsed: number, zoom: number) {
		for (let i = this.#shown.length; i--;) {
			const one = this.#shown[i]!, { sprite, x, y } = one, part = (one.age += elapsed) / SECONDS;
			if (part >= 1) {
				sprite.destroy({ texture: true, textureSource: true });
				this.#shown.splice(i, 1);
				continue;
			}
			sprite.scale.set(1 / LARGE / zoom);	// always as large on the screen
			sprite.position.set(x, y - RISE * part / zoom);
			sprite.alpha = Math.min(1, (1 - part) * 3);
		}
	}

	destroy() {
		for (const { sprite } of this.#shown) sprite.destroy({ texture: true, textureSource: true });
		this.#shown.length = 0;
	}
}
