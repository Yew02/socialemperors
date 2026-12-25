// Who died: falls down, lies there for a while and fades away. The game does not know them any more.
import type { PixiAnimation, PixiAtlas, ThingView } from "./thingView.ts";

const DYING = 3;	// ANIMATION_DYING
const LIES = 4, FADES = 1;	// seconds: TIMER_DEAD_DISAPPEAR, and the Tweener after it
const MOST = 150;

type Visible = (view: ThingView) => boolean;
interface Preparer { near(atlas: PixiAtlas, number: number, distance: number): void }

/** Some atlases have no such animation, or an empty one. */
export function canFall(atlas: Pick<PixiAtlas, "data" | "animations">): boolean {
	const animation: PixiAnimation | undefined = atlas.animations[DYING], rig = atlas.data?.kind === "rig";
	return !!animation && !animation.failed && animation.layout.states.some(frames => frames.some(frame => frame !== null && (!rig || frame[1] > 0)));
}

/** How visible it is after some seconds, 0: it is over. `falls`: there is an animation for it */
export const visibility = (seconds: number, falls: boolean) => Math.min(Math.max(1 - (seconds - (falls ? LIES : 0)) / FADES, 0), 1);

export class Fallen {
	readonly #all: { readonly view: ThingView; readonly falls: boolean; begun: number }[] = [];

	get views(): readonly ThingView[] { return this.#all.map(({ view }) => view); }

	/** Loads the animation of somebody who is hurt, or it would come too late. */
	prepare({ atlas }: ThingView, library: Preparer, distance: number) { if (atlas.animations[DYING]) library.near(atlas, DYING, distance); }

	/** The view belongs to this from now on. */
	add(view: ThingView) {
		const falls = view.unit && canFall(view.atlas);
		view.fallen = true;
		if (falls) view.playOnce(DYING);
		this.#all.push({ view, falls, begun: NaN });
		if (this.#all.length > MOST) this.#all.shift()!.view.destroy();
	}

	/** `show`: draws the view with this animation. */
	update(seconds: number, visible: Visible, show: (view: ThingView, number: number) => void) {
		for (let i = this.#all.length; i--;) {
			const one = this.#all[i]!, { view, falls } = one;
			if (Number.isNaN(one.begun)) one.begun = seconds;
			const alpha = visibility(seconds - one.begun, falls);
			if (alpha <= 0) {
				this.#all.splice(i, 1);
				view.destroy();
			} else if (visible(view)) {
				show(view, falls ? DYING : view.shown?.layout.number ?? 0);
				view.root.alpha = alpha;
			} else view.hide();
		}
	}

	destroy() {
		for (const { view } of this.#all) view.destroy();
		this.#all.length = 0;
	}
}
