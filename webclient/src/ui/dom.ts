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

/** A button that is a picture with a word below it, like the tools of the original. */
export function tool(name: Icon, signal: AbortSignal, onClick: () => void, label: string, key?: string) {
	const word = element("span", "ui-word", label);
	const result = button("ui-tool", signal, onClick, icon(name), word);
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
