// Windows in the middle of the screen. Only one is open, and nothing else can be used meanwhile.
import { button, element } from "./dom.ts";
import { texts } from "./texts.ts";

export interface DialogOptions {
	/** Whether Escape closed something inside, then the window stays. */
	readonly onEscape?: () => boolean;
	readonly title: string;
	readonly className?: string;
	/** The listeners of the content belong to the signal. */
	readonly content: (signal: AbortSignal, close: () => void) => { readonly nodes: readonly Node[]; readonly focus?: HTMLElement };
	/** Interrupts the player with something important. */
	readonly alert?: boolean;
	/** The player can not close it. */
	readonly fixed?: boolean;
	readonly onClose?: () => void;
}

export interface Dialogs {
	/** Replaces an open one. Returns the function that closes it. */
	open(options: DialogOptions): () => void;
	readonly layer: HTMLElement;
}

/**
 * @param behind everything else, can not be used while a dialog is open
 * @param fallback gets the focus if the element that had it before is gone
 * @param onIdle called after a dialog was closed and no other one took its place
 */
export function createDialogs(behind: readonly HTMLElement[], fallback: () => HTMLElement, signal: AbortSignal, onIdle?: () => void): Dialogs {
	const layer = element("div", "ui-layer");
	layer.hidden = true;
	let current: { readonly options: DialogOptions; readonly listeners: AbortController } | null = null;
	let before: Element | null = null;

	function remove() {
		const closed = current;
		current = null;
		closed?.listeners.abort();
		layer.replaceChildren();
		closed?.options.onClose?.();
	}
	function close() {
		remove();
		layer.hidden = true;
		for (const box of behind) box.inert = false;
		const target = before instanceof HTMLElement && before !== document.body ? before : null;
		target?.focus();
		// It was removed or hidden meanwhile.
		if (target && document.activeElement !== target) fallback().focus();
		before = null;
		onIdle?.();
	}

	layer.addEventListener("click", event => {
		if (event.target === layer && current && !current.options.fixed) close();
	}, { signal });
	// On the window and before everybody else: the focus can be outside of the dialog after a click next to it.
	window.addEventListener("keydown", event => {
		if (!current) return;
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopImmediatePropagation();
			if (!current.options.onEscape?.() && !current.options.fixed) close();
		} else if (!(event.target instanceof Node && layer.contains(event.target))) {
			event.stopImmediatePropagation();
		}
	}, { signal, capture: true });
	signal.addEventListener("abort", () => { current?.listeners.abort(); current = null; }, { once: true });

	return {
		layer,
		open(options) {
			if (current) remove();
			else before = document.activeElement;
			const listeners = new AbortController();
			const mine = current = { options, listeners };
			const finish = () => { if (current === mine) close(); };

			const title = element("h2", "ui-title", options.title);
			title.id = "ui-dialog-title";
			const head = element("header", "ui-head", title);
			if (!options.fixed) {
				const cross = button("ui-close", listeners.signal, finish);
				cross.setAttribute("aria-label", texts.close);
				head.append(cross);
			}
			const { nodes, focus } = options.content(listeners.signal, finish);
			const box = element("section", `ui-dialog ${options.className ?? ""}`, head, ...nodes);
			box.setAttribute("role", options.alert ? "alertdialog" : "dialog");
			box.setAttribute("aria-modal", "true");
			box.setAttribute("aria-labelledby", title.id);
			box.tabIndex = -1;
			layer.replaceChildren(box);
			layer.hidden = false;
			for (const other of behind) other.inert = true;
			(focus ?? box).focus();
			return finish;
		},
	};
}
