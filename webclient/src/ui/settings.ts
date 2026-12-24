// The settings of the player, kept in the browser.
import type { Settings, UiOptions } from "./types.ts";

type Store = NonNullable<UiOptions["storage"]>;

export const STORAGE_KEY = "socialemperors.settings";
/** MB */
export const BUDGETS: readonly number[] = [256, 512, 1024, 1536, 2048, 3072];

export function loadSettings(storage: Store | undefined): Settings {
	let stored: { footprints?: unknown; textureBudget?: unknown } | null = null;
	try {
		stored = JSON.parse((storage ?? localStorage).getItem(STORAGE_KEY) ?? "null");
	} catch { /* broken, or the browser does not allow storage: defaults */ }
	const budget = stored?.textureBudget;
	return {
		footprints: stored?.footprints === true,
		textureBudget: typeof budget === "number" && BUDGETS.includes(budget) ? budget : null,
	};
}

export function saveSettings(storage: Store | undefined, settings: Settings) {
	try {
		(storage ?? localStorage).setItem(STORAGE_KEY, JSON.stringify(settings));
	} catch { /* full or not allowed: the settings are used until the page is closed */ }
}
