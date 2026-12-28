// Which picture of a building is shown, like IsoElement.controlAnimation and setGraphic of the Flash client.
// Only fields move there while somebody works. What turns in other buildings (mills) always turns.
import type { Thing, Time } from "../game/types.ts";

const FIELD = 44;	// variants of all fields: a man works, a woman works, both of them after the harvest
const MAN = 20, WOMAN = 42;	// ends of the first two
const MOST = 10;	// with more variants (and not a field) it is something that the Flash client only uses in quests
const MEN: readonly number[] = [500, 580];	// ID_UNIT_PEASANT_MALE, ID_UNIT_TROLL_PEASANT_MALE

const range = (first: number, end: number) => Array.from({ length: end - first }, (_, i) => first + i);

/** The variants that every look after the first one plays. */
export function lookVariants(count: number): readonly (readonly number[])[] {
	if (count === FIELD) return [range(0, MAN), range(MAN, WOMAN), [WOMAN], [WOMAN + 1]];
	return count <= MOST ? range(0, count).map(i => [i]) : [];
}

/** Number of the look. `variants`: how many the atlas has */
export function lookOf({ kind, activity, ready, look }: Pick<Thing, "kind" | "activity" | "ready" | "look">, variants: number, time: Time): number {
	if (look) return variants <= MOST ? Math.min(look, variants) : 0;
	if (!activity || !variants || kind.harvest) return 0;	// the variants of trees are seasons
	if (activity.helpers) return 1;	// half built
	const { inside } = activity;
	if (!inside.length) return 0;
	if (kind.accepts === "workers" && variants === FIELD) return (ready !== null && ready <= time ? 3 : 1) + (MEN.includes(inside[0]!) ? 0 : 1);
	// ranches: one more animal for every one inside. The other buildings only have the half built look
	return Array.isArray(kind.accepts) && variants <= MOST ? Math.min(inside.length, variants) : 0;
}
