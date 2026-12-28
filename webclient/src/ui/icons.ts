// The small pictures of the original game.
import attack from "./original/attack.webp";
import bonus from "./original/bonus.webp";
import cash from "./original/cash.webp";
import dart from "./original/dart.webp";
import tools from "./original/tools.webp";
import done from "./original/done.webp";
import food from "./original/food.webp";
import gold from "./original/gold.webp";
import largeCash from "./original/large-cash.webp";
import largeFood from "./original/large-food.webp";
import largeGold from "./original/large-gold.webp";
import largeMana from "./original/large-mana.webp";
import largePotions from "./original/large-potions.webp";
import largeStone from "./original/large-stone.webp";
import largeWood from "./original/large-wood.webp";
import largeXp from "./original/large-xp.webp";
import collect from "./original/menu-collect.webp";
import pieces from "./original/menu-pieces.webp";
import mouse from "./original/menu-mouse.webp";
import pvp from "./original/menu-pvp.webp";
import quests from "./original/menu-quests.webp";
import towns from "./original/menu-towns.webp";
import tourney from "./original/menu-tourney.webp";
import sign from "./original/sign.webp";
import gift from "./original/tool-gift.webp";
import move from "./original/move.webp";
import people from "./original/people.webp";
import place from "./original/place.webp";
import pointer from "./original/pointer.webp";
import quest from "./original/quest.webp";
import range from "./original/range.webp";
import remove from "./original/remove.webp";
import rotate from "./original/rotate.webp";
import speed from "./original/speed.webp";
import stone from "./original/stone.webp";
import store from "./original/store.webp";
import packs from "./original/tab-packs.webp";
import army from "./original/tab-army.webp";
import buildings from "./original/tab-buildings.webp";
import decorations from "./original/tab-decorations.webp";
import defense from "./original/tab-defense.webp";
import storage from "./original/tab-storage.webp";
import wonders from "./original/tab-wonders.webp";
import news from "./original/tab-news.webp";
import expand from "./original/tab-expand.webp";
import heart from "./original/heart.webp";
import discount from "./original/discount.webp";
import healing from "./original/healing.webp";
import tick from "./original/tick.webp";
import timer from "./original/timer.webp";
import unit from "./original/unit.webp";
import upgrade from "./original/upgrade.webp";
import wood from "./original/wood.webp";
import worker from "./original/worker.webp";
import { element } from "./dom.ts";
import type { Resource, Reward } from "../game/types.ts";

const PICTURES = {
	news, expand, heart, discount, healing, gold, wood, stone, food, cash, attack, range, speed, timer, move, rotate, remove, tick, unit,
	people, place, worker, store, upgrade, buildings, decorations, defense, army, storage, wonders, packs,
	bonus, dart, tools, done, pointer, collect, mouse, pvp, quests, tourney, towns, sign, gift, quest, pieces,
} satisfies Record<Resource, string> & Record<string, string>;

export type Icon = keyof typeof PICTURES;

type Counted = Extract<Reward, { amount: number }>["resource"];
const LARGE: Readonly<Record<Counted, string>> = {
	xp: largeXp, mana: largeMana, potions: largePotions,
	 gold: largeGold, wood: largeWood, stone: largeStone, food: largeFood, cash: largeCash,
};
/** Crown, helmet, scroll and shield. */
const GOALS = import.meta.glob<string>("./original/goal-?.webp", { eager: true, import: "default", query: "?url" });
/** Villagers at work, four for each resource: gold-0.jpg to stone-3.jpg */
const PHOTOS = import.meta.glob<string>("./original/*-?.jpg", { eager: true, import: "default", query: "?url" });

function image(address: string, className: string, label: string) {
	const picture = element("img", className);
	picture.src = address;
	picture.alt = label;
	picture.draggable = false;
	return picture;
}

/** Without a label it is hidden from screen readers: the text next to it says the same. */
export function icon(name: Icon, label = "") {
	return image(PICTURES[name], `ui-icon ui-icon-${name}`, label);
}

export const largeIcon = (resource: Counted, label = "") => image(LARGE[resource], "ui-large", label);

/** The original has four, by the number of the goal. */
export const goalIcon = (id: number) => image(GOALS[`./original/goal-${Math.abs(id) % 4}.webp`]!, "ui-goal-icon", "");

/** The more, the higher the number. */
export function workPhoto(resource: Resource, amount: number) {
	return image(PHOTOS[`./original/${resource}-${Math.min(3, amount)}.jpg`] ?? LARGE[resource], "ui-photo", "");
}
