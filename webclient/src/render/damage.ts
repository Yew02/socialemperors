// What can be seen of the life of things: bars above them, fire on buildings, and the numbers that rise (BarraVidaMC, FireMC
// and NumberParticle of the Flash client).
import { CanvasSource, Container, Rectangle, Sprite, Texture } from "pixi.js";
import { signScale } from "./signs.ts";
import type { Thing } from "../game/types.ts";
import type { Effects } from "./effects.ts";
import type { ThingView } from "./thingView.ts";

/** Units and buildings that are selected show their life, all others only while they are hurt. */
export function showsLife({ kind, life, own, enemy, activity }: Pick<Thing, "kind" | "life" | "own" | "enemy" | "activity">, selected: boolean): boolean {
	if (kind.life <= 0 || kind.harvest) return false;
	return life < kind.life || selected && (own || enemy || activity !== null);	// neutral things can not be attacked
}

/** Which fire burns on a building, 0: none. IsoBuilding.updateFlamesGraphics */
export function fireStage(life: number, full: number): 0 | 1 | 2 | 3 | 4 {
	const percent = full > 0 ? life / full * 100 : 100;
	return percent <= 0 ? 4 : percent < 34 ? 3 : percent < 67 ? 2 : percent < 100 ? 1 : 0;
}

// ---- bars ----

const WIDTH = 48, HEIGHT = 4.8;	// px, 0.6 times the size of BarraVidaMC
const LINE = 0.6;
const SHARP = 4;	// the picture is so much larger
const ABOVE = 5;	// px above the picture of the thing

/** On ThingView.bar while it is shown. */
export class LifeBar extends Container {
	readonly lost: Sprite;

	constructor({ back, lost }: { readonly back: Texture; readonly lost: Texture }) {
		super();
		const all = this.addChild(new Sprite(back));
		all.scale.set(1 / SHARP);
		all.position.set(-WIDTH / 2, -HEIGHT);
		this.lost = this.addChild(new Sprite(lost));
		this.lost.anchor.set(1, 0);	// it grows from the right side
		this.lost.height = HEIGHT - LINE * 2;
		this.lost.position.set(WIDTH / 2 - LINE, LINE - HEIGHT);
	}
}

export class LifeBars {
	readonly root = new Container();
	readonly #free: LifeBar[] = [];
	#source: CanvasSource | null = null;
	#textures: { readonly back: Texture; readonly lost: Texture } | null = null;

	/** Every frame for what is on the screen. Returns whether there is one. */
	show(view: ThingView, selected: boolean, zoom: number): boolean {
		const { thing } = view, top = showsLife(thing, selected) ? view.top() : null;
		if (!top) {
			this.hide(view);
			return false;
		}
		let { bar } = view;
		if (!bar) {
			bar = view.bar = this.#free.pop() ?? this.root.addChild(new LifeBar(this.#textures ??= this.#draw()));
			bar.visible = true;
		}
		bar.position.set(top[0], top[1] - ABOVE);
		bar.scale.set(signScale(zoom));
		const part = 1 - Math.min(Math.max(thing.life / thing.kind.life, 0), 1);
		bar.lost.visible = part > 0;
		bar.lost.width = part * (WIDTH - LINE * 2);
		return true;
	}

	hide(view: ThingView) {
		const { bar } = view;
		if (!bar) return;
		view.bar = null;
		bar.visible = false;
		this.#free.push(bar);
	}

	#draw() {
		const canvas = document.createElement("canvas"), width = WIDTH * SHARP, height = Math.round(HEIGHT * SHARP), line = LINE * SHARP;
		canvas.width = width + 6;
		canvas.height = height;
		const context = canvas.getContext("2d")!;
		context.fillStyle = "#000";
		context.fillRect(0, 0, width, height);
		context.fillStyle = "#009933";
		context.fillRect(line, line, width - line * 2, height - line * 2);
		context.fillStyle = "#cc0000";
		context.fillRect(width + 2, 0, 4, height);
		const source = this.#source = new CanvasSource({ resource: canvas });
		return { back: new Texture({ source, frame: new Rectangle(0, 0, width, height) }), lost: new Texture({ source, frame: new Rectangle(width + 3, 1, 2, height - 2) }) };
	}

	/** After the views are gone. */
	destroy() {
		this.root.destroy({ children: true });
		this.#free.length = 0;
		this.#textures?.back.destroy();
		this.#textures?.lost.destroy();
		this.#source?.destroy();
	}
}

// ---- fire ----

/** Every frame for the buildings on the screen. The fire is part of the view, so what stands in front covers it. */
export function showFire(view: ThingView, effects: Effects, seconds: number) {
	const { thing } = view, stage = thing.kind.harvest ? 0 : fireStage(thing.life, thing.kind.life);
	if (!stage) {
		view.fire?.destroy();
		view.fire = null;
		return;
	}
	const effect = effects.get(FIRES[stage - 1]!);
	if (!effect) return;
	const fire = view.fire ??= view.root.addChild(new Sprite());
	fire.texture = effect.textures[Math.floor((seconds + thing.id * 0.37) * effect.fps) % effect.textures.length]!;
	fire.anchor.copyFrom(fire.texture.defaultAnchor!);
	fire.scale.set(effect.scale);
}
/** What can be seen of the ailments of a unit, every frame for those on the screen. */
export function showAilments(view: ThingView, effects: Effects, seconds: number) {
	const { ailments, id } = view.thing;
	const tint = ailments.includes("frozen") ? FROZEN : ailments.includes("angry") ? ANGRY : 0xffffff;
	if (view.root.tint !== tint) view.root.tint = tint;
	const name = ailments.find(one => one === "burning" || one === "poisoned" || one === "electrified"), effect = name && effects.get(name);
	if (!effect) {
		view.fire?.destroy();
		view.fire = null;
		return;
	}
	const sprite = view.fire ??= view.root.addChild(new Sprite());
	sprite.texture = effect.textures[Math.floor((seconds + id * 0.37) * effect.fps) % effect.textures.length]!;
	sprite.anchor.copyFrom(sprite.texture.defaultAnchor!);
	sprite.scale.set(effect.scale);
	sprite.alpha = name === "electrified" ? 0.5 : 1;
}
const FROZEN = 0x66b3ff, ANGRY = 0xff9080;

const FIRES = ["fire1", "fire2", "fire3", "fire4"];

// ---- numbers ----

const RISE = 60;	// px on the screen, 2 in each of the 30 ticks
const LIFE = 1;	// seconds
const PAUSE = 0.5;	// seconds until the same thing shows the next one: 15 ticks
const MOST = 200;	// at the same time
const CRITICAL = 1.3;
const FONT = 20, LARGE = 2;	// px, and how much larger the picture is
const ROW = 32;	// px
const PAD = 4 * LARGE;	// px of the picture around every character, for the white line
const CHARACTERS = "0123456789+-";
/** COST_DAMAGE_ENEMY, COST_DAMAGE_SELF and COST_HEAL */
const COLORS = ["#000000", "#ff0000", "#00ff00"];
type Color = 0 | 1 | 2;

export const numberColor = ({ enemy }: Pick<Thing, "enemy">, amount: number): Color => amount > 0 ? 2 : enemy ? 0 : 1;
export const numberText = (amount: number) => `${amount > 0 ? "+" : "-"}${Math.abs(Math.round(amount))}`;

interface FloatingNumber { readonly root: Container; readonly digits: Sprite[]; x: number; y: number; age: number; scale: number }

export class Numbers {
	readonly root = new Container();
	readonly #shown: FloatingNumber[] = [];
	readonly #free: FloatingNumber[] = [];
	readonly #last = new Map<number, number>();	// thing, negative (minus 1) if it was healed -> when it had one
	readonly #glyphs: { readonly texture: Texture; readonly width: number }[] = [];	// color * characters + character
	readonly #still = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") ?? { matches: false };
	#source: CanvasSource | null = null;
	#seconds = 0;

	get count() { return this.#shown.length; }

	/** (x, y): the thing. */
	add(thing: Thing, amount: number, critical: boolean, x: number, y: number) {
		const key = amount > 0 ? -1 - thing.id : thing.id, last = this.#last.get(key);	// in a fight a healing is not hidden by the damage
		if (!Math.round(amount) || last !== undefined && this.#seconds - last < PAUSE || this.#shown.length >= MOST) return;
		this.#last.set(key, this.#seconds);
		if (!this.#source) this.#draw();
		const number = this.#free.pop() ?? { root: this.root.addChild(new Container()), digits: [], x: 0, y: 0, age: 0, scale: 1 };
		const text = numberText(amount), first = numberColor(thing, amount) * CHARACTERS.length;
		let width = 0;
		for (let i = 0; i < Math.max(text.length, number.digits.length); i++) {
			const digit = number.digits[i] ??= number.root.addChild(new Sprite()), glyph = i < text.length ? this.#glyphs[first + CHARACTERS.indexOf(text[i]!)] : undefined;
			digit.visible = !!glyph;
			if (!glyph) continue;
			digit.texture = glyph.texture;
			digit.position.set(width, 0);
			width += glyph.width;
		}
		number.root.pivot.set(width / 2 + PAD, ROW * LARGE);
		number.root.visible = true;
		Object.assign(number, { x, y, age: 0, scale: critical ? CRITICAL : 1 });
		this.#shown.push(number);
	}

	forget(id: number) {
		this.#last.delete(id);
		this.#last.delete(-1 - id);
	}

	#draw() {
		const canvas = document.createElement("canvas"), context = canvas.getContext("2d")!, font = `${FONT * LARGE}px "Game Title", "Arial Rounded MT Bold", Arial, sans-serif`;
		const row = ROW * LARGE, pad = PAD;
		context.font = font;
		const widths = [...CHARACTERS].map(character => Math.ceil(context.measureText(character).width));
		canvas.width = widths.reduce((sum, width) => sum + width + pad * 2, 0);
		canvas.height = row * COLORS.length;
		context.font = font;	// forgotten with the new size
		context.textBaseline = "middle";
		context.lineJoin = "round";
		context.lineWidth = 3 * LARGE;
		context.strokeStyle = "#fff";
		const source = this.#source = new CanvasSource({ resource: canvas });
		COLORS.forEach((color, line) => {
			let x = 0;
			[...CHARACTERS].forEach((character, i) => {
				const width = widths[i]!, y = row * (line + 0.5);
				context.fillStyle = color;
				context.strokeText(character, x + pad, y);
				context.fillText(character, x + pad, y);
				this.#glyphs.push({ width, texture: new Texture({ source, frame: new Rectangle(x, row * line, width + pad * 2, row) }) });
				x += width + pad * 2;
			});
		});
	}

	update(elapsed: number, zoom: number) {
		this.#seconds += elapsed;
		for (let i = this.#shown.length; i--;) {
			const number = this.#shown[i]!, { root } = number, part = (number.age += elapsed) / LIFE;
			if (part >= 1) {
				root.visible = false;
				this.#shown[i] = this.#shown.at(-1)!;
				this.#shown.pop();
				this.#free.push(number);
				continue;
			}
			root.scale.set(number.scale / LARGE / zoom);	// always as large on the screen
			root.position.set(number.x, number.y - (this.#still.matches ? RISE / 2 : RISE * part) / zoom);
			root.alpha = Math.min(1, (1 - part) * 2);
		}
	}

	destroy() {
		this.root.destroy({ children: true });
		for (const { texture } of this.#glyphs) texture.destroy();
		this.#source?.destroy();
		this.#shown.length = this.#free.length = 0;
	}
}
