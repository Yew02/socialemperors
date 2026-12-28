// Villages to try things out. The original has nothing like it.
import type { Dialogs } from "./dialog.ts";
import { block, button, element, order, quick, setText } from "./dom.ts";
import { texts } from "./texts.ts";
import type { CreateVillage, UiOptions } from "./types.ts";
import type { Windows } from "./windows.ts";

const SHORTEST = 3, LONGEST = 16, FIRST_LEVEL = 30, MOST_LEVELS = 100;
const NAME = /^[A-Za-z0-9 ]+$/;	// what the login page of the Flash game allows

function field(label: string, value: string) {
	const input = element("input");
	input.value = value;
	return { input, line: element("label", "ui-field", element("span", "", label), input) };
}

function levelField(level: number) {
	const made = field(texts.levelWord, String(level)), { input } = made;
	input.type = "number";
	input.min = "1";
	input.max = String(MOST_LEVELS);
	return { ...made, level: () => Number.isInteger(input.valueAsNumber) && input.valueAsNumber >= 1 && input.valueAsNumber <= MOST_LEVELS ? input.valueAsNumber : null };
}

/** Asks for a name and creates the village. `level`: only for a new empty one. */
function openForm(dialogs: Dialogs, create: UiOptions["createVillage"], title: string, hint: string, request: Omit<CreateVillage, "name" | "level">, asksLevel: boolean, done: (player: string) => void, cancelled?: () => void) {
	let isDone = false;
	dialogs.open({
		title, className: "ui-question ui-form",
		onClose: () => { if (!isDone && cancelled) queueMicrotask(cancelled); },
		content(signal, close) {
			const name = field(texts.sandbox.name, ""), level = levelField(FIRST_LEVEL), problem = element("p", "ui-bad");
			let isBusy = false;
			problem.setAttribute("role", "alert");
			name.input.maxLength = LONGEST;
			const text = () => name.input.value.trim();
			const why = () => text().length < SHORTEST || !NAME.test(text()) ? texts.sandbox.nameRule : asksLevel && level.level() === null ? texts.sandbox.levelRule : null;
			const send = async () => {
				if (isBusy || why()) return;
				isBusy = true;
				const result = await create({ ...request, name: text(), level: asksLevel ? level.level() : null });
				isBusy = false;
				if (signal.aborted) return;
				if ("reason" in result) return setText(problem, result.reason === "name" ? texts.sandbox.nameRule : texts.sandbox.failed);
				isDone = true;
				close();
				done(result.player);
			};
			const ok = quick("ui-brown", signal, () => void send(), texts.sandbox.create), check = () => block(ok, why());
			for (const { input } of [name, level]) {
				input.addEventListener("input", check, { signal });
				input.addEventListener("keydown", event => {
					event.stopPropagation();	// not a shortcut of the game
					if (event.key === "Enter") void send();
					if (event.key === "Escape") close();
				}, { signal });
			}
			check();
			return { nodes: [element("p", "", hint), name.line, ...asksLevel ? [level.line] : [], problem, element("div", "ui-buttons", button("ui-brown", signal, close, texts.cancel), ok)], focus: name.input };
		},
	});
}

export const openNewSandbox = (dialogs: Dialogs, create: UiOptions["createVillage"], from: string | null, done: (player: string) => void, cancelled?: () => void) =>
	openForm(dialogs, create, texts.sandbox.fresh, from === null ? texts.sandbox.emptyHint : texts.sandbox.copyHint, { from, sandbox: true }, from === null, done, cancelled);

/** The window of the menu */
export function openSandbox(windows: Windows, dialogs: Dialogs, options: UiOptions) {
	const status = windows.world()?.status;
	if (!status) return;
	const player = status.player?.id ?? null;
	windows.open({
		title: status.sandbox ? texts.sandbox.here : texts.sandbox.title, className: "ui-plated ui-sandbox",
		content(signal, close) {
			const level = levelField(status.level);
			const set = order("ui-blue", signal, () => {
				const wanted = level.level();
				if (wanted !== null) windows.dispatch({ type: "setLevel", level: wanted });
			}, texts.sandbox.setLevel);
			level.input.addEventListener("input", () => block(set, level.level() === null ? texts.sandbox.levelRule : null), { signal });
			level.input.addEventListener("keydown", event => { if (event.key !== "Escape") event.stopPropagation(); }, { signal });
			level.line.append(set);
			const row = (label: string, hint: string, onClick: () => void) => {
				const choice = button("ui-brown", signal, () => { close(); queueMicrotask(onClick); }, label);
				return element("li", "", choice, element("p", "", hint));
			};
			const first = row(texts.sandbox.empty, texts.sandbox.emptyHint, () => openNewSandbox(dialogs, options.createVillage, null, options.onOpen));
			return {
				nodes: [
					element("p", "", status.sandbox ? texts.sandbox.rules : texts.sandbox.intro),
					...status.sandbox ? [level.line] : [],
					element("ul", "ui-sandbox-list",
						...status.sandbox ? [row(texts.sandbox.keep, texts.sandbox.keepHint,
							() => openForm(dialogs, options.createVillage, texts.sandbox.keep, texts.sandbox.keepHint, { from: player, sandbox: false }, false, options.onOpen))] : [],
						first,
						row(texts.sandbox.copy, texts.sandbox.copyHint, () => openNewSandbox(dialogs, options.createVillage, player, options.onOpen)),
						row(texts.sandbox.other, texts.sandbox.otherHint, options.onReload)),
				],
			};
		},
	});
}
