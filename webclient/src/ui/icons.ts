// The small pictures of the original game.
import attack from "./original/attack.webp";
import cash from "./original/cash.webp";
import food from "./original/food.webp";
import gold from "./original/gold.webp";
import move from "./original/move.webp";
import remove from "./original/remove.webp";
import rotate from "./original/rotate.webp";
import speed from "./original/speed.webp";
import stone from "./original/stone.webp";
import army from "./original/tab-army.webp";
import buildings from "./original/tab-buildings.webp";
import decorations from "./original/tab-decorations.webp";
import defense from "./original/tab-defense.webp";
import wonders from "./original/tab-wonders.webp";
import tick from "./original/tick.webp";
import timer from "./original/timer.webp";
import unit from "./original/unit.webp";
import wood from "./original/wood.webp";
import { element } from "./dom.ts";
import type { Resource } from "../game/types.ts";

const PICTURES = {
	gold, wood, stone, food, cash, attack, speed, timer, move, rotate, remove, tick, unit,
	buildings, decorations, defense, army, wonders,
} satisfies Record<Resource, string> & Record<string, string>;

export type Icon = keyof typeof PICTURES;

/** Without a label it is hidden from screen readers: the text next to it says the same. */
export function icon(name: Icon, label = "") {
	const picture = element("img", `ui-icon ui-icon-${name}`);
	picture.src = PICTURES[name];
	picture.alt = label;
	picture.draggable = false;
	return picture;
}
