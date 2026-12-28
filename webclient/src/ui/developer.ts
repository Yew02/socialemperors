// Numbers and tools for whoever works on the client, behind the button with the wheels.
import { button, element, setText } from "./dom.ts";
import { BUDGETS, loadSettings, saveSettings } from "./settings.ts";
import { texts } from "./texts.ts";
import type { PanelStats, Settings, UiOptions } from "./types.ts";
import type { Status } from "../game/types.ts";

const MANY = 50;	// units for the performance test

function select(choices: readonly (readonly [value: string, text: string])[]) {
	const result = element("select");
	for (const [value, text] of choices) {
		const option = element("option", "", text);
		option.value = value;
		result.append(option);
	}
	return result;
}

export const decimals = (value: number, digits: number) => Number.isFinite(value) ? value.toFixed(digits) : texts.unknownValue;
const megabytes = (bytes: number) => decimals(bytes / 1e6, 0);

const ROWS: readonly { name: string; label: string; hint?: string; value: (stats: PanelStats) => string }[] = [
	{ name: "fps", label: texts.fps, value: s => decimals(s.fps, 0) },
	{ name: "slowest", label: texts.slowest, value: s => texts.milliseconds(decimals(s.slowest, 1)) },
	{ name: "cpu", label: texts.cpu, value: s => texts.milliseconds(decimals(s.cpu, 1)) },
	{ name: "things", label: texts.things, value: s => texts.count(s.things, s.visible) },
	{ name: "kinds", label: texts.kinds, value: s => String(s.atlases) },
	{ name: "memory", label: texts.memory, hint: texts.memoryHint, value: s => texts.megabytes(megabytes(s.textureBytes), megabytes(s.budgetBytes)) },
];

export function createDeveloperPanel({ dispatch, onSettings, storage }: UiOptions, signal: AbortSignal) {
	let settings = loadSettings(storage);
	const change = (part: Partial<Settings>) => {
		settings = { ...settings, ...part };
		saveSettings(storage, settings);
		onSettings(settings);
	};

	const stats = element("dl", "ui-stats");
	const values = ROWS.map(({ name, label, hint }) => {
		const term = element("dt", "", label), value = element("dd", "", texts.unknownValue);
		if (hint) term.title = hint;
		value.dataset.value = name;
		stats.append(term, value);
		return value;
	});
	const gpu = element("p", "ui-small", texts.gpu(texts.unknownValue));
	gpu.dataset.value = "gpu";

	const animation = select(texts.animations.map((text, id) => [String(id), text]));
	animation.name = "animation";
	animation.addEventListener("change", () => dispatch({ type: "animate", animation: Number(animation.value) }), { signal });

	const footprints = element("input");
	footprints.type = "checkbox";
	footprints.name = "footprints";
	footprints.checked = settings.footprints;
	footprints.addEventListener("change", () => change({ footprints: footprints.checked }), { signal });

	const waits = element("input");
	waits.type = "checkbox";
	waits.name = "waits";
	waits.disabled = true;
	waits.addEventListener("change", () => dispatch({ type: "setWaits", on: waits.checked }), { signal });
	const waitsHint = element("p", "ui-small ui-hint", texts.waitsHint);
	waitsHint.id = "ui-waits-hint";
	waits.setAttribute("aria-describedby", waitsHint.id);

	const budget = select([["", texts.budgetAuto], ...BUDGETS.map(mb => [String(mb), texts.budgetValue(mb)] as const)]);
	budget.name = "textureBudget";
	budget.value = String(settings.textureBudget ?? "");
	budget.addEventListener("change", () => change({ textureBudget: budget.value ? Number(budget.value) : null }), { signal });
	const hint = element("p", "ui-small ui-hint", texts.budgetHint);
	hint.id = "ui-budget-hint";
	budget.setAttribute("aria-describedby", hint.id);

	const body = element("div", "ui-body",
		element("label", "", waits, " ", texts.waits), waitsHint,
		stats, gpu,
		element("label", "", texts.animation, animation),
		element("label", "", footprints, " ", texts.footprints),
		element("label", "", texts.budget, budget), hint,
		button("ui-brown ui-add", signal, () => dispatch({ type: "addUnits", count: MANY }), texts.addUnits(MANY)));
	body.id = "ui-body";
	body.hidden = true;

	const toggle = element("button", "ui-toggle");
	toggle.type = "button";
	toggle.dataset.tip = texts.panel;
	toggle.setAttribute("aria-label", texts.panel);
	toggle.setAttribute("aria-controls", body.id);
	toggle.setAttribute("aria-expanded", "false");
	toggle.addEventListener("click", () => {
		body.hidden = !body.hidden;
		toggle.setAttribute("aria-expanded", String(!body.hidden));
	}, { signal });

	body.setAttribute("role", "group");
	body.setAttribute("aria-label", texts.panel);

	return {
		toggle,
		body,
		start: () => onSettings(settings),
		update({ waits: now, sandbox, readOnly, island, visit, spy }: Status) {
			waits.checked = now !== null;
			waits.disabled = sandbox || readOnly || !!island || !!visit || !!spy;
		},
		show(current: PanelStats) {
			ROWS.forEach((row, i) => setText(values[i]!, row.value(current)));
			setText(gpu, texts.gpu(current.gpu || texts.unknownGpu));
		},
	};
}
