// The marks on the ground under selected things. They look like PeanaMC and PeanaBuilding2x2MC of the Flash client.
import { Container, Graphics, Sprite } from "pixi.js";
import { TILE } from "./map.ts";
import type { Renderer, Texture } from "pixi.js";
import type { Kind } from "../game/types.ts";
import type { ThingView } from "./thingView.ts";

type Color = readonly [number, number, number];
type Side = "own" | "enemy" | "other";
const COLORS: Record<Side, { readonly side: Color; readonly middle: Color }> = {
	own: { side: [255, 218, 0], middle: [240, 172, 0] },
	enemy: { side: [255, 40, 0], middle: [190, 14, 0] },	// PeanaEnemyMC
	other: { side: [235, 235, 235], middle: [170, 170, 170] },
};
const WIDTH = 8;	// px, of the band
const RING = 34;	// px, half the width of the ring of a unit on one tile
const PIECES = 48;	// of a ring; the color changes a little from one to the next
const HOVERED = 0.6;	// alpha
const RESOLUTION = 2;	// zoom 2 is the largest

/** Points around the middle, outer and inner edge: [x, y, x, y] */
export function outline(kind: Pick<Kind, "unit" | "width" | "height">): [number, number, number, number][] {
	const { unit, width, height } = kind, result: [number, number, number, number][] = [];
	if (unit) {
		const radius = RING * (width + height) / 2;
		for (let i = 0; i < PIECES; i++) {
			const angle = i / PIECES * Math.PI * 2, x = Math.cos(angle), y = Math.sin(angle) / 2;
			result.push([x * radius, y * radius, x * (radius - WIDTH), y * (radius - WIDTH)]);
		}
		return result;
	}
	// the corners of the footprint, right, bottom, left, top; its middle is (0, 0)
	const right = [TILE * (width + height) / 2, TILE * (width - height) / 4], bottom = [TILE * (width - height) / 2, TILE * (width + height) / 4];
	const corners = [right, bottom, right.map(v => -v), bottom.map(v => -v)] as [number, number][];
	const steps = PIECES / 4, move = WIDTH * 0.75;
	corners.forEach(([x0, y0], i) => {
		const [x1, y1] = corners[(i + 1) % 4]!, inner = (x: number, y: number, corner: number): [number, number] =>
			corner % 2 ? [x, y - Math.sign(y) * move] : [x - Math.sign(x) * move * 2, y];
		const [a0, b0] = inner(x0, y0, i), [a1, b1] = inner(x1, y1, i + 1);
		for (let step = 0; step < steps; step++) {
			const part = step / steps, mix = (from: number, to: number) => from + (to - from) * part;
			result.push([mix(x0, x1), mix(y0, y1), mix(a0, a1), mix(b0, b1)]);
		}
	});
	return result;
}

function draw(kind: Kind, whose: Side): Graphics {
	const points = outline(kind), { side, middle } = COLORS[whose], graphics = new Graphics();
	const highest = Math.max(...points.map(point => Math.abs(point[1])));
	points.forEach((from, i) => {
		const to = points[(i + 1) % points.length]!, part = Math.abs(from[1] + to[1]) / 2 / highest;
		const [red, green, blue] = side.map((value, n) => Math.round(value + (middle[n]! - value) * part)) as [number, number, number];
		graphics.poly([from[0], from[1], to[0], to[1], to[2], to[3], from[2], from[3]]).fill(red << 16 | green << 8 | blue);
	});
	for (const edge of [0, 2]) graphics.poly(points.flatMap(point => [point[edge]!, point[edge + 1]!])).stroke({ width: 1, color: 0 });
	return graphics;
}

/** One picture for all things of the same size. */
export class Marks {
	readonly root = new Container();
	readonly #renderer: Renderer;
	readonly #textures = new Map<string, Texture>();
	readonly #sprites = new Map<number, Sprite>();

	constructor(renderer: Renderer) { this.#renderer = renderer; }

	/** Every frame, because things move. `hovered`: gets a lighter mark, something can be done with it */
	update(selection: ReadonlySet<number>, views: ReadonlyMap<number, ThingView>, hovered: number | null) {
		if (!selection.size && !this.#sprites.size && hovered === null) return;
		for (const [id, sprite] of this.#sprites) {
			if ((selection.has(id) || id === hovered) && views.has(id)) continue;
			sprite.destroy();
			this.#sprites.delete(id);
		}
		for (const id of hovered === null || selection.has(hovered) ? selection : [...selection, hovered]) {
			const view = views.get(id);
			if (!view) continue;
			const { kind, own, enemy } = view.thing;
			let sprite = this.#sprites.get(id);
			if (!sprite) {
				this.#sprites.set(id, sprite = this.root.addChild(new Sprite()));
				sprite.anchor.set(0.5);
			}
			sprite.alpha = selection.has(id) ? 1 : HOVERED;
			sprite.texture = this.#texture(kind, own ? "own" : enemy ? "enemy" : "other");
			const back = kind.unit ? 0 : 1;	// a building is drawn from its front tile, the footprint has its middle further back
			sprite.position.set(view.x - TILE * (kind.width - kind.height) / 2 * back, view.y - TILE / 4 * (kind.width + kind.height - 2) * back);
		}
	}

	#texture(kind: Kind, whose: Side): Texture {
		const key = `${kind.unit} ${kind.width} ${kind.height} ${whose}`;
		let texture = this.#textures.get(key);
		if (!texture) {
			const graphics = draw(kind, whose);
			this.#textures.set(key, texture = this.#renderer.generateTexture({ target: graphics, resolution: RESOLUTION, antialias: true }));
			graphics.destroy();
		}
		return texture;
	}

	/** Also for a new WebGL context: they are drawn again. */
	clear() {
		for (const sprite of this.#sprites.values()) sprite.destroy();
		this.#sprites.clear();
		for (const texture of this.#textures.values()) texture.destroy(true);
		this.#textures.clear();
	}
}
