// Small helpers for plain HTML.
import { icon } from "./icons.ts";
import type { Icon } from "./icons.ts";

/** Children are always text or elements, never HTML: names come from outside. */
export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", ...children: (Node | string)[]) {
	const result = document.createElement(tag);
	if (className) result.className = className;
	result.append(...children);
	return result;
}

export function button(className: string, signal: AbortSignal, onClick: () => void, ...children: (Node | string)[]) {
	const result = element("button", className, ...children);
	result.type = "button";
	result.addEventListener("click", onClick, { signal });
	return result;
}

const BUSY_MS = 700;

/**
 * A button for an order to the server: it looks pressed for a moment and does not take a second click by mistake.
 * Not for orders that are often given several times in a row, see `quick`.
 */
export function order(className: string, signal: AbortSignal, onClick: () => void, ...children: (Node | string)[]) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const result = button(className, signal, () => {
		if (result.getAttribute("aria-disabled") === "true" || result.getAttribute("aria-busy") === "true") return;
		result.setAttribute("aria-busy", "true");
		timer = setTimeout(() => result.removeAttribute("aria-busy"), BUSY_MS);
		onClick();
	}, ...children);
	signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
	return result;
}

/** A button for an order that can be given again at once. It only flashes. */
export function quick(className: string, signal: AbortSignal, onClick: () => void, ...children: (Node | string)[]) {
	const result = button(className, signal, () => {
		if (result.getAttribute("aria-disabled") === "true") return;
		result.classList.remove("ui-pressed");
		void result.offsetWidth;	// or the animation would not start again
		result.classList.add("ui-pressed");
		onClick();
	}, ...children);
	return result;
}

/** The button does nothing and says why, but can still get the focus. null: it works */
export function block(target: HTMLElement, reason: string | null) {
	target.setAttribute("aria-disabled", String(reason !== null));
	if (reason) target.dataset.tip = reason;
	else delete target.dataset.tip;
}

/** A button that is a picture with a word below it, like the tools of the original. */
export function tool(name: Icon, signal: AbortSignal, onClick: () => void, label: string, key?: string, create = button) {
	const word = element("span", "ui-word", label);
	const result = create("ui-tool", signal, onClick, icon(name), word);
	if (key) word.append(" ", element("kbd", "", key));
	return result;
}

/** Leaves the page alone if nothing changed. */
export function setText(node: HTMLElement, text: string) {
	if (node.textContent !== text) node.textContent = text;
}

/** The buttons (or other elements) that the arrow keys, Home and End go through. */
export function arrowKeys(box: HTMLElement, signal: AbortSignal, items: () => readonly HTMLElement[], onMove?: (item: HTMLElement) => void) {
	box.addEventListener("keydown", event => {
		const list = items(), at = list.indexOf(document.activeElement as HTMLElement);
		if (at < 0) return;
		let next: number;
		switch (event.key) {
			case "ArrowRight": case "ArrowDown": next = (at + 1) % list.length; break;
			case "ArrowLeft": case "ArrowUp": next = (at + list.length - 1) % list.length; break;
			case "Home": next = 0; break;
			case "End": next = list.length - 1; break;
			default: return;
		}
		event.preventDefault();
		list[next]!.focus();
		onMove?.(list[next]!);
	}, { signal });
}
