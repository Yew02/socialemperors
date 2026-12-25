// The building that is being placed: a transparent picture, its footprint, and the tiles around it.
import { Container, Graphics } from "pixi.js";
import { footprint, tileX, tileY } from "./map.ts";
import { ThingView } from "./thingView.ts";
import type { Kind, Placement } from "../game/types.ts";
import type { PixiAnimation, PixiAtlas, StillOrMoving, Subject } from "./thingView.ts";

const GRID = 4;	// tiles around the footprint
const ALLOWED = 0x3ddc3d, FORBIDDEN = 0xff3b30;
const PICTURE = 0.6, WAITING = 0.3;	// alpha
export const LEFT_BEHIND = 0.35;	// alpha of the building at its old place

type Library = {
	atlas(name: string, unit: boolean): PixiAtlas;
	choose(atlas: PixiAtlas, animation: number, shown: PixiAnimation | null, distance: number, covered: boolean): PixiAnimation | null;
};
type Previews = { get(name: string, distance: number): readonly StillOrMoving[] | null };

export class PlacementView {
	/** On the ground, and above all things. */
	readonly ground = new Graphics();
	readonly root = new Container();
	#view: ThingView<{ -readonly [K in keyof Subject]: Subject[K] }> | null = null;
	#kind: Kind | null = null;
	#look = "";	// what the graphics show

	get view() { return this.#view; }

	/** Between begin() and end() of the library. */
	update(placement: Placement | null, library: Library, previews: Previews, seconds: number) {
		if (!placement) {
			this.clear();
			return;
		}
		const { kind, x, y, orientation, allowed, waiting } = placement;
		if (kind.image !== this.#kind?.image || !this.#view) {
			this.clear();
			this.#view = new ThingView({ kind, x, y, orientation, direction: 3, mirrored: false, animation: 0 } as { -readonly [K in keyof Subject]: Subject[K] }, library.atlas(kind.image, kind.unit));
			this.root.addChild(this.#view.root);
		}
		this.#kind = kind;
		const view = this.#view, { thing } = view;
		Object.assign(thing, { kind, x, y, orientation });
		view.move();
		const stills = view.shown ? null : previews.get(kind.image, 0), animation = library.choose(view.atlas, 0, view.shown, 0, !!stills);
		if (!animation && stills?.length) view.showMiniature(stills[view.stateOf(stills.length)]!, seconds);
		else view.show(animation, seconds);
		this.root.alpha = waiting ? WAITING : PICTURE;

		this.ground.visible = true;
		this.ground.position.set(tileX(x, y), tileY(x, y));
		this.ground.alpha = waiting ? 0.5 : 1;
		const look = `${kind.width} ${kind.height} ${allowed}`;
		if (look === this.#look) return;
		this.#look = look;
		this.#draw(kind, allowed);
	}

	/** Relative to the front tile, so that it only has to be moved. */
	#draw(kind: Kind, allowed: boolean) {
		const graphics = this.ground.clear(), color = allowed ? ALLOWED : FORBIDDEN;
		const left = -kind.width + 0.5 - GRID, top = -kind.height + 0.5 - GRID, end = 0.5 + GRID;
		const point = (x: number, y: number) => [tileX(x, y), tileY(x, y)] as const;
		for (let x = left; x <= end; x++) graphics.moveTo(...point(x, top)).lineTo(...point(x, end));
		for (let y = top; y <= end; y++) graphics.moveTo(...point(left, y)).lineTo(...point(end, y));
		graphics.stroke({ width: 1.5, color: 0xffffff, alpha: 0.35 });
		graphics.poly(footprint(kind, 0, 0)).fill({ color, alpha: 0.45 }).stroke({ width: 3, color });
	}

	clear() {
		this.#view?.destroy();
		this.#view = null;
		this.#kind = null;
		this.ground.visible = false;
	}
}
