// The units inside a fortress: they stand on it, FortressDelegate of the Flash client.
import { Container } from "pixi.js";
import { ThingView } from "./thingView.ts";
import type { Kind } from "../game/types.ts";
import type { PixiAtlas, Subject } from "./thingView.ts";

/** px in the picture: unit1 to unit6 in 469_fortaleza.swf, and its width */
const PLACES: readonly (readonly [number, number])[] = [[56, 290], [558, 269], [221, 245], [406, 345], [239, 391], [438, 151]];
const WIDTH = 648;
const BEHIND = [0, 2, 4, 3, 1, 5];	// in this order one is in front of the other
const SIDE = 2;	// direction

interface Guard { readonly place: Container; readonly view: ThingView<Subject> }

/** Whether units shoot from there. */
export const isFortress = ({ fights, accepts }: Kind) => fights === "tower" && Array.isArray(accepts);

export class Guards {
	readonly #all = new Map<ThingView, { readonly inside: readonly number[]; readonly guards: readonly (Guard | null)[] }>();
	readonly #kindOf: (id: number) => Kind | null;
	readonly #atlas: (kind: Kind) => PixiAtlas;

	constructor(kindOf: (id: number) => Kind | null, atlas: (kind: Kind) => PixiAtlas) {
		this.#kindOf = kindOf;
		this.#atlas = atlas;
	}

	*views() { for (const { guards } of this.#all.values()) for (const guard of guards) if (guard) yield guard.view; }

	/** Draws them after the fortress. */
	show(fortress: ThingView, draw: (view: ThingView<Subject>) => void) {
		const inside = fortress.thing.activity?.inside ?? [], known = this.#all.get(fortress);
		if (!known || known.inside.length !== inside.length || inside.some((id, i) => id !== known.inside[i])) this.#fill(fortress, inside);
		for (const [i, guard] of this.#all.get(fortress)!.guards.entries()) {
			if (!guard) continue;
			const spot = this.#spot(fortress, i);
			guard.place.visible = !!spot;	// not in the small pictures
			if (!spot) continue;
			guard.place.position.set(spot[0], spot[1]);
			guard.place.scale.x = fortress.turned ? -1 : 1;
			draw(guard.view);
		}
	}

	/** Where somebody stands, in pixels of the world. */
	position(fortress: ThingView, place: number): readonly [number, number] {
		const spot = this.#spot(fortress, place);
		return spot ? [fortress.x + spot[0], fortress.y + spot[1]] : [fortress.x, fortress.y - fortress.height() / 2];
	}

	#spot(fortress: ThingView, place: number): readonly [number, number] | null {
		const at = PLACES[place];
		if (!at || !fortress.shown) return null;
		const { x, y } = fortress.corner;
		return [x + (fortress.turned ? WIDTH - at[0] : at[0]), y + at[1]];
	}

	#fill(fortress: ThingView, inside: readonly number[]) {
		this.remove(fortress);
		const guards = PLACES.map((_, i): Guard | null => {
			const kind = i < inside.length ? this.#kindOf(inside[i]!) : null;
			if (!kind) return null;
			const place = new Container();
			const view = new ThingView<Subject>({ kind, x: 0, y: 0, orientation: 0, direction: SIDE, mirrored: false, animation: 0 }, this.#atlas(kind));
			view.atlas.users++;
			place.addChild(view.root);
			return { place, view };
		});
		for (const i of BEHIND) if (guards[i]) fortress.root.addChild(guards[i].place);
		this.#all.set(fortress, { inside: [...inside], guards });
	}

	remove(fortress: ThingView) {
		for (const guard of this.#all.get(fortress)?.guards ?? []) {
			if (!guard) continue;
			guard.view.atlas.users--;
			guard.view.destroy();
			guard.place.destroy();
		}
		this.#all.delete(fortress);
	}

	destroy() { for (const fortress of [...this.#all.keys()]) this.remove(fortress); }
}
