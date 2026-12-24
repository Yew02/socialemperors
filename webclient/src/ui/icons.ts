// Pictures of the interface, drawn for this client. Constant text, nothing from outside gets in here.
import type { Resource } from "../game/types.ts";

const LINE = 'stroke="#4a2c12" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"';

const DRAWINGS = {
	gold: `<ellipse cx="12" cy="16.5" rx="8.5" ry="4.5" fill="#d98e12" ${LINE}/><ellipse cx="12" cy="12.5" rx="8.5" ry="4.5" fill="#f0ae22" ${LINE}/><ellipse cx="12" cy="8.5" rx="8.5" ry="4.5" fill="#ffd95a" ${LINE}/><path d="M8.5 8.2q3.5-2 7 0" fill="none" stroke="#fff3b8" stroke-width="1.5" stroke-linecap="round"/>`,
	wood: `<path d="M7 5.5 20 3v7.500L7 13z" fill="#a8672f" ${LINE}/><path d="M7 12.500 21 10.500v7.500L7 20.500z" fill="#8f5325" ${LINE}/><ellipse cx="6.500" cy="9.200" rx="3" ry="3.800" fill="#efc88a" ${LINE}/><ellipse cx="6.500" cy="16.500" rx="3" ry="4" fill="#efc88a" ${LINE}/><path d="M6.500 8.200v2M6.500 15.500v2" stroke="#a8672f" stroke-width="1.500" stroke-linecap="round"/>`,
	stone: `<path d="M3 18.500 5 10l5-5 7 1.500 4 6-1.500 6.500z" fill="#a9b0b5" ${LINE}/><path d="m5 10 5-5 7 1.500-5 4z" fill="#d9dee1"/><path d="m12 10.500 1.500 8.500h6L21 12.500l-4-6z" fill="#7f888e"/><path d="M3 18.500 5 10l5-5 7 1.500 4 6-1.500 6.500z" fill="none" ${LINE}/>`,
	food: `<path d="M15 3.500c4 .5 6 4 5 8-1 3.500-5 5-8.500 3.500L9 12.500C7.500 8 10.500 3 15 3.500z" fill="#c8622b" ${LINE}/><path d="M9 12.500 5.800 15.700a2.200 2.200 0 1 0-1.300 3.300 2.200 2.200 0 1 0 3.800 1.200l3.200-5.200z" fill="#fff4dc" ${LINE}/><path d="M13 7q1.500-1.500 3.500-1" fill="none" stroke="#f2a368" stroke-width="1.500" stroke-linecap="round"/>`,
	cash: `<rect x="2.500" y="6" width="19" height="12.500" rx="1.800" fill="#6fb52c" ${LINE}/><rect x="5" y="8.500" width="14" height="7.500" rx="1" fill="#c9ec9a"/><circle cx="12" cy="12.200" r="3" fill="#4d8a17"/>`,
	life: `<path d="M12 20.500C4 14.500 3 11 3 8.500a4.500 4.500 0 0 1 9-1.200 4.500 4.500 0 0 1 9 1.200c0 2.500-1 6-9 12z" fill="#d8382c" ${LINE}/><path d="M6 8.500q0-2 2-2.300" fill="none" stroke="#ffb3a8" stroke-width="1.500" stroke-linecap="round"/>`,
	attack: `<path d="M19.500 3 21 4.500 11 16l-3-3z" fill="#dfe6ea" ${LINE}/><path d="m5.500 11.500 7 7-1.700 1.300-6.600-6.600z" fill="#f0ae22" ${LINE}/><path d="m7.500 15-4 4 1.700 1.700 4-4z" fill="#8f5325" ${LINE}/>`,
	hammer: `<path d="m11.500 9 3 3L6 21l-3-3z" fill="#a8672f" ${LINE}/><path d="M8 6.500 12 3l8.500 7.500-3.800 4z" fill="#c4ccd1" ${LINE}/>`,
	house: `<path d="M5 11v9.500h14V11" fill="#f3dfb4" ${LINE}/><path d="M2.500 12 12 3.500 21.500 12l-2 1.500L12 7l-7.500 6.500z" fill="#c4472f" ${LINE}/><path d="M10 20.500V15h4v5.500z" fill="#8f5325" ${LINE}/>`,
	helmet: `<path d="M4 20V11a8 8 0 0 1 16 0v9h-5v-6H9v6z" fill="#c4ccd1" ${LINE}/><path d="M12 3v11" fill="none" ${LINE}/><path d="M12 3q4-2 6 1-3 0-6 2z" fill="#d8382c" ${LINE}/>`,
} as const satisfies Record<Resource, string> & Record<string, string>;

export type Icon = keyof typeof DRAWINGS;

/** Hidden from screen readers: the text next to it says the same, or the caller gives a label. */
export function icon(name: Icon, label?: string): SVGSVGElement {
	const holder = document.createElement("div");
	holder.innerHTML = `<svg class="ui-icon" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" focusable="false">${DRAWINGS[name]}</svg>`;
	const svg = holder.firstElementChild as SVGSVGElement;
	if (label === undefined) {
		svg.setAttribute("aria-hidden", "true");
	} else {
		svg.setAttribute("role", "img");
		svg.setAttribute("aria-label", label);
	}
	return svg;
}
