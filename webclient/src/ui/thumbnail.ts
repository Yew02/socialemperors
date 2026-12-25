import { element } from "./dom.ts";
import { icon } from "./icons.ts";
import type { Kind } from "../game/types.ts";
import type { UiOptions } from "./types.ts";

export type Thumbnail = (kind: Pick<Kind, "image" | "unit">, label?: string) => HTMLElement;

/** A picture of a kind that is only loaded when it is nearly visible, or one for all if there is none. */
export function createThumbnails(address: UiOptions["thumbnail"], signal: AbortSignal): Thumbnail {
	const missing = new Set<string>();
	return (kind, label) => {
		const box = element("span", "ui-thumb");
		const fallback = () => box.replaceChildren(icon(kind.unit ? "unit" : "buildings", label));
		if (missing.has(kind.image)) {
			fallback();
			return box;
		}
		const picture = element("img");
		picture.loading = "lazy";	// before src, or it starts at once
		picture.decoding = "async";
		picture.draggable = false;
		picture.alt = label ?? "";
		picture.addEventListener("error", () => { missing.add(kind.image); fallback(); }, { signal, once: true });
		picture.src = address(kind.image);
		box.append(picture);
		return box;
	};
}

export type Picture = (name: string | null, className: string, instead?: () => Node) => HTMLElement;

/** A picture of a goal, a person or a pack. Without one: `instead`, or nothing. */
export function createPictures(address: UiOptions["picture"], signal: AbortSignal): Picture {
	return (name, className, instead) => {
		const box = element("span", className);
		const missing = () => box.replaceChildren(...instead ? [instead()] : []);
		if (name === null) {
			missing();
			return box;
		}
		const picture = element("img");
		picture.decoding = "async";
		picture.draggable = false;
		picture.alt = "";
		picture.addEventListener("error", missing, { signal, once: true });
		picture.src = address(name);
		box.append(picture);
		return box;
	};
}
