// What units do by themselves while they attack, read by webclient/convert/autos.py from the delegates of the Flash client.
// src/game/specials.ts has the ones written by hand, they come first.
import original from "./original/autos.json" with { type: "json" };
import { gap } from "./grid.ts";
import type { Battle } from "./battle.ts";
import { run } from "./recipes.ts";
import type { Steps } from "./recipes.ts";
import type { Special } from "./specials.ts";
import type { Unit } from "./units.ts";

/** null: a normal attack. Empty: nothing at all */
type Attack = Steps | null;
interface Zone {
	/** Up to this distance to the target */
	readonly far: number;
	/** One after the other, then again */
	readonly attacks: readonly Attack[];
	/** Instead of these, when that many seconds have passed */
	readonly timed?: readonly { readonly every: number; readonly does: Steps }[];
}
interface Auto {
	readonly phases?: { readonly every: readonly number[]; readonly lasts: readonly number[]; readonly does: readonly Attack[] };
	readonly zones?: readonly Zone[];
	readonly enters?: Steps;
	readonly died?: Steps;
	readonly leaves?: Special["leaves"];
	/** As long as it lives */
	readonly always?: { readonly every: number; readonly does: Steps };
}
const { kinds, books } = original as unknown as { readonly kinds: Readonly<Record<string, number>>; readonly books: readonly Auto[] };

const play = (steps: Steps, by: Unit, battle: Battle) => run(steps, { by, battle, one: null, count: 1 });

function special({ phases, zones = [], enters, died, leaves, always }: Auto): Special {
	return {
		...phases ? { times: phases } : {},
		attacks(by, target, battle, state, number) {
			const phase = number === null ? null : phases!.does[number];
			if (phase) {
				play(phase, by, battle);
				return true;
			}
			if (number !== null) return false;
			const far = gap(by, target), zone = zones.findIndex(one => far <= one.far), now = zones[zone === -1 ? zones.length - 1 : zone];
			if (!now) return false;
			for (const [i, { every, does }] of (now.timed ?? []).entries()) {
				const ready = state.ready.get(i);
				if (ready === undefined) {
					state.ready.set(i, false);
					battle.later(every, () => state.ready.set(i, true));
				} else if (ready) {
					state.ready.delete(i);
					play(does, by, battle);
					return true;
				}
			}
			const count = state.counts.get(zone) ?? 0, attack = now.attacks[count % now.attacks.length];
			state.counts.set(zone, count + 1);
			if (!attack) return false;
			play(attack, by, battle);
			return true;
		},
		...always ? { begins(by, battle) {
			const again = () => battle.later(always.every, () => {
				if (by.removed || by.life <= 0) return;
				play(always.does, by, battle);
				again();
			});
			again();
		} } : {},
		...enters ? { enters: (by, battle) => play(enters, by, battle) } : {},
		...leaves ? { leaves } : {},
		...died ? { died: (by, battle) => play(died, by, battle) } : {},
	};
}

const all = books.map(special);
export const autoOf = (kind: number): Special | null => all[kinds[kind] ?? -1] ?? null;
export const automatic: readonly number[] = Object.keys(kinds).map(Number);
