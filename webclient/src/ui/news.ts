// Windows that open by themselves: one after another, and never while the player is busy with something else.
import type { Dialogs } from "./dialog.ts";
import type { Windows } from "./windows.ts";

export type News = ReturnType<typeof createNews>;

export function createNews(windows: Windows, dialogs: Dialogs) {
	const waiting: (() => void)[] = [];
	const free = () => { const world = windows.world(); return world !== null && !world.placement && dialogs.layer.hidden; };

	function next() {
		// Some do not open anything, because it is too late for them.
		while (waiting.length && free()) waiting.shift()!();
	}
	return {
		free, next,
		add(open: () => void) { waiting.push(open); next(); },
		stop() { waiting.length = 0; },
	};
}
