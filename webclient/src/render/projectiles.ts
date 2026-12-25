// Arrows, rocks and beams on their way to the target, like ParabolicProjectile of the Flash client.
import { Container, Sprite } from "pixi.js";
import { pictureName, PICTURES } from "./effects.ts";
import type { Effect, Effects } from "./effects.ts";

const TICKS = 30;	// per second in the Flash client
const CURVE = 0.2;	// ProjectileDefinition: magic and everything that is not here
const CURVES: Readonly<Record<string, number>> = {
	arrow: 0.3, fireArrow: 0.3, royalArrow: 0.3, largeArrow: 0.3, largeArrowGold: 0.3, goldArrow: 0.3, goldenArrow: 0.3, elfArrow: 0.3,
	windArrow: 0.3, fireWindArrow: 0.3, ulisesArrow: 0.3, orcArrowSmall: 0.3, elfCrossbowArrow: 0.3, elfCrossbowSuperArrow: 0.3,
	spear: 0.3, turkSpear: 0.3, horusSpear: 0.3, gladiatorSpear: 0.3, lance: 0.3, orcWarriorLance: 0.3, orcWarriorLancePoisoned: 0.3, centaurNet: 0.3,
	axes: 0.6, destral: 0.6, axeMonster: 0.6, axeSkeleton: 0.6, necroAxe: 0.6, spinningAxe: 0.6, godAxe: 0.6,
	rock: 0.6, snow: 0.6, zombieHead: 0.6, pumpkin: 0.6, bigRock: 0.6, runeRock: 0.6, flamingRock: 0.6, barril: 0.6, banana: 0.6,
	boulder: 1, catapultFireball: 1, cannonBall: 0.5, cannon: 0.5, solar: 0,
};
const SPREAD = 20;	// px, projectiles do not all hit the same point
const FADE = 0.2;	// of the time of a beam

/** How high the middle of the way is above the straight line, px. */
export const curveHeight = (name: string, seconds: number) => Math.max(1, seconds * TICKS) * 4 * (CURVES[name] ?? CURVE);

export interface Flight { x0: number; y0: number; x1: number; y1: number; height: number }

/** Where it is and how far it is turned (pictures point up). part: 0 to 1. The result is used again. */
export function flightAt({ x0, y0, x1, y1, height }: Flight, part: number): Readonly<typeof AT> {
	AT.x = x0 + (x1 - x0) * part;
	AT.y = y0 + (y1 - y0) * part - Math.sin(part * Math.PI) * height;
	AT.rotation = Math.atan2(y1 - y0 - Math.cos(part * Math.PI) * Math.PI * height, x1 - x0) + Math.PI / 2;
	return AT;
}
const AT = { x: 0, y: 0, rotation: 0 };

class Shot implements Flight {
	x0 = 0; y0 = 0; x1 = 0; y1 = 0; height = 0;
	name = "";
	seconds = 0;
	age = 0;
	effect: Effect | null = null;

	constructor(readonly sprite: Sprite) {}
}

export class Projectiles {
	readonly root = new Container();
	readonly #effects: Effects;
	readonly #flying: Shot[] = [];
	readonly #free: Shot[] = [];

	constructor(effects: Effects) { this.#effects = effects; }

	get count() { return this.#flying.length; }

	/** All in pixels of the world. */
	shoot(projectile: string, seconds: number, x0: number, y0: number, x1: number, y1: number) {
		const name = pictureName(projectile), shot = this.#free.pop() ?? new Shot(this.root.addChild(new Sprite()));
		this.#effects.prepare(name);
		const spread = PICTURES[name]!.length ? 0 : SPREAD;
		shot.name = name;
		shot.x0 = x0;
		shot.y0 = y0;
		shot.x1 = x1 + (Math.random() - 0.5) * spread;
		shot.y1 = y1 + (Math.random() - 0.5) * spread;
		shot.height = curveHeight(name, seconds);
		shot.seconds = Math.max(seconds, 0.05);
		shot.age = 0;
		shot.effect = null;
		shot.sprite.visible = false;
		this.#flying.push(shot);
	}

	update(elapsed: number) {
		for (let i = this.#flying.length; i--;) {
			const shot = this.#flying[i]!, { sprite } = shot, part = (shot.age += elapsed) / shot.seconds;
			if (part >= 1) {
				sprite.visible = false;
				this.#flying[i] = this.#flying.at(-1)!;
				this.#flying.pop();
				this.#free.push(shot);
				continue;
			}
			const effect = shot.effect ??= this.#effects.get(shot.name);
			if (!effect) continue;	// the first ones of a fight can not be seen: their picture is loading
			const { textures, scale, length } = effect;
			sprite.visible = true;
			sprite.texture = textures[Math.floor(shot.age * effect.fps) % textures.length]!;
			sprite.anchor.copyFrom(sprite.texture.defaultAnchor!);
			if (length !== null) {
				const dx = shot.x1 - shot.x0, dy = shot.y1 - shot.y0;
				sprite.position.set(shot.x0, shot.y0);
				sprite.rotation = Math.atan2(dy, dx);
				sprite.scale.set(Math.hypot(dx, dy) / length * scale, scale * 0.6);
				sprite.alpha = Math.min(1, part / FADE, (1 - part) / FADE);
				continue;
			}
			const { x, y, rotation } = flightAt(shot, part);
			sprite.position.set(x, y);
			sprite.rotation = effect.upright ? 0 : rotation;
			sprite.scale.set(effect.upright && shot.x1 < shot.x0 ? -scale : scale, scale);
			sprite.alpha = 1;
		}
	}

	destroy() {
		for (const { sprite } of [...this.#flying, ...this.#free]) sprite.destroy();
		this.#flying.length = this.#free.length = 0;
	}
}
