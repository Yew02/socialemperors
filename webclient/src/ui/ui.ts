// The user interface: a panel and messages on top of the canvas, plain HTML.
import "./ui.css";
import { BUDGETS, loadSettings, saveSettings } from "./settings.ts";
import { zhTW as texts } from "./texts.ts";
import type { CreateUi, Message, PanelStats, Settings } from "./types.ts";

const MANY = 50;	// units for the performance test
const NAMES = 5;	// missing pictures in a message
const LOADED_MS = 5000;

// What the canvas or its parent could react to. Not pointerup and pointermove: a drag that
// started on the canvas may end above the panel.
const KEPT = ["pointerdown", "mousedown", "touchstart", "click", "dblclick", "contextmenu", "wheel", "keydown"];

/** Children are always text or elements, never HTML: names come from outside. */
function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", ...children: (Node | string)[]) {
	const result = document.createElement(tag);
	if (className) result.className = className;
	result.append(...children);
	return result;
}

function select(choices: readonly (readonly [value: string, text: string])[]) {
	const result = element("select");
	for (const [value, text] of choices) {
		const option = element("option", "", text);
		option.value = value;
		result.append(option);
	}
	return result;
}

const number = (value: number, digits: number) => Number.isFinite(value) ? value.toFixed(digits) : texts.unknownValue;
const megabytes = (bytes: number) => number(bytes / 1e6, 0);

const ROWS: readonly { name: string; label: string; hint?: string; value: (stats: PanelStats) => string }[] = [
	{ name: "fps", label: texts.fps, value: s => number(s.fps, 0) },
	{ name: "slowest", label: texts.slowest, value: s => texts.milliseconds(number(s.slowest, 1)) },
	{ name: "cpu", label: texts.cpu, value: s => texts.milliseconds(number(s.cpu, 1)) },
	{ name: "things", label: texts.things, value: s => texts.count(s.things, s.visible) },
	{ name: "kinds", label: texts.kinds, value: s => String(s.atlases) },
	{ name: "memory", label: texts.memory, hint: texts.memoryHint, value: s => texts.megabytes(megabytes(s.textureBytes), megabytes(s.budgetBytes)) },
];

function describe(message: Message): string {
	switch (message.type) {
		case "loading": return texts.loading;
		case "loaded": {
			const { missing } = message;
			return texts.loaded(number(message.seconds, 1))
				+ (missing.length ? texts.missing(missing.slice(0, NAMES), Math.max(0, missing.length - NAMES)) : "");
		}
		case "retrying": return texts.retrying(message.attempt);
		case "error": return texts.errors[message.reason];
	}
}

export const createUi: CreateUi = (parent, { dispatch, onSettings, storage }) => {
	const listeners = new AbortController();
	const { signal } = listeners;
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

	const budget = select([["", texts.budgetAuto], ...BUDGETS.map(mb => [String(mb), texts.budgetValue(mb)] as const)]);
	budget.name = "textureBudget";
	budget.value = String(settings.textureBudget ?? "");
	budget.addEventListener("change", () => change({ textureBudget: budget.value ? Number(budget.value) : null }), { signal });
	const hint = element("p", "ui-small ui-hint", texts.budgetHint);
	hint.id = "ui-budget-hint";
	budget.setAttribute("aria-describedby", hint.id);

	const add = element("button", "ui-add", texts.addUnits(MANY));
	add.type = "button";
	add.addEventListener("click", () => dispatch({ type: "addUnits", count: MANY }), { signal });

	const body = element("div", "ui-body",
		stats, gpu,
		element("label", "", texts.animation, animation),
		element("label", "", footprints, " ", texts.footprints),
		element("label", "", texts.budget, budget), hint,
		add);
	body.id = "ui-body";

	const toggle = element("button", "ui-toggle", texts.panel);
	toggle.type = "button";
	toggle.setAttribute("aria-controls", body.id);
	toggle.setAttribute("aria-expanded", "true");
	toggle.addEventListener("click", () => {
		body.hidden = !body.hidden;
		toggle.setAttribute("aria-expanded", String(!body.hidden));
	}, { signal });

	const panel = element("section", "ui-panel", toggle, body);
	panel.setAttribute("aria-label", texts.panel);
	// Stays in the page while empty: screen readers only announce changes of an element they already know.
	const status = element("div", "ui-status");
	status.setAttribute("role", "status");
	for (const box of [panel, status]) for (const type of KEPT) {
		box.addEventListener(type, event => event.stopPropagation(), { signal, passive: true });
	}

	const root = element("div", "ui", panel, status);
	root.lang = texts.language;
	parent.append(root);

	let timer: ReturnType<typeof setTimeout> | undefined;
	onSettings(settings);

	return {
		showStats(current) {
			ROWS.forEach((row, i) => { values[i]!.textContent = row.value(current); });
			gpu.textContent = texts.gpu(current.gpu || texts.unknownGpu);
		},
		showMessage(message) {
			clearTimeout(timer);
			status.replaceChildren();
			if (!message || signal.aborted) return;
			const box = element("div", "ui-message", element("p", "", describe(message)));
			if (message.type === "error") {
				box.classList.add("ui-error");
				if (message.detail) box.append(element("p", "ui-small", message.detail));
			}
			status.append(box);
			if (message.type === "loaded" && !message.missing.length) timer = setTimeout(() => status.replaceChildren(), LOADED_MS);
		},
		destroy() {
			clearTimeout(timer);
			listeners.abort();
			root.remove();
		},
	};
};
