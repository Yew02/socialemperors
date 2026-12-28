// Dragon riders and the temple of the Supreme Dragon: PopupDragonRiders, PopupDragonRiderTraining, PopupDragonTaming and
// PopupBahamutSupremeInvocationTemple of the original. The games of skill of its training are left out, as with its button "Fast train".
import { button, element } from "./dom.ts";
import { rowsOf } from "./facts.ts";
import { openHouse } from "./house.ts";
import type { Tools } from "./house.ts";
import { icon, largeIcon } from "./icons.ts";
import noBoth from "./original/no-both.webp";
import noDragon from "./original/no-dragon.webp";
import noRider from "./original/no-rider.webp";
import { texts } from "./texts.ts";
import type { Windows } from "./windows.ts";
import type { World } from "../game/types.ts";

const text = texts.house;

function bar(done: number, all: number) {
	const fill = element("span", "ui-steps-fill");
	fill.style.width = `${all ? done / all * 100 : 0}%`;
	return element("div", "ui-steps-bar", element("span", "", texts.progress), element("span", "ui-steps-back", fill), element("span", "", `${texts.number(done)}/${texts.number(all)}`));
}

function rider(windows: Windows, tools: Tools, id: number) {
	const kind = tools.world.kind(id);
	return kind ? windows.picture(`${kind.image}_training.png`, "ui-rider-picture", () => windows.thumbnail(kind)) : element("span", "ui-rider-picture");
}

function openRiders(windows: Windows) {
	let shown = 0;
	openHouse(windows, {
		title: text.riders, className: "ui-riders", find: world => world.status.houses.riders,
		draw({ list, training }, tools) {
			if (training) {
				const { kind, step, steps, ready, skip } = training, isDone = step >= steps && ready === null;
				return [
					element("h3", "", tools.name(kind)), bar(step, steps),
					element("div", "ui-rider-training", rider(windows, tools, kind),
						...ready === null ? [] : [element("div", "ui-wait", element("span", "", text.recovered), tools.until(ready), tools.order(text.recoverNow, "skipRider", 0, { price: skip, className: "ui-green" }))]),
					element("p", "", text.trainText),
					element("div", "ui-foot", isDone ? tools.order(text.getRider, "takeRider") : tools.order(text.train, "trainRider", 0, { reason: ready === null ? null : texts.refusals.notReady })),
				];
			}
			const now = list[shown];
			return [
				element("h3", "", text.chooseRider),
				element("ul", "ui-hero-list", ...list.map(({ kind, level }, i) => {
					const look = button("ui-rider", tools.signal, () => { shown = i; tools.redraw(); }, rider(windows, tools, kind), element("strong", "", tools.name(kind)));
					look.setAttribute("aria-pressed", String(i === shown));
					return element("li", "", look, tools.world.status.level < level ? element("span", "ui-reason", texts.needsLevel(texts.number(level))) : tools.order(text.train, "chooseRider", i + 1));
				})),
				element("h4", "", text.ridersFit),
				element("div", "ui-rider-dragons", ...now?.dragons.map(kind => tools.unit(kind)) ?? []),
				element("p", "ui-house-end", now ? texts.riderGives(texts.number(now.attack), texts.number(now.life)) : ""),
			];
		},
	});
}

const stable = (world: World) => [...world.things.values()].find(({ kind }) => kind.window === "taming");

function openTaming(windows: Windows) {
	openHouse(windows, {
		title: text.taming, className: "ui-taming", find: world => world.status.houses.taming,
		draw({ rider: man, dragon, result }, tools) {
			const { world } = tools;
			const side = (id: number | null, empty: string, hint: string) => {
				if (id === null) return element("div", "ui-tame-side", element("p", "", hint), silhouette(empty));
				const out = button("ui-blue", tools.signal, () => {
					const building = stable(windows.world() ?? world);
					if (building) windows.dispatch({ type: "leave", id: building.id, kind: id });
				}, text.takeOut);
				return element("div", "ui-tame-side", element("strong", "", tools.name(id)), id === man ? rider(windows, tools, id) : tools.unit(id, "ui-tame-unit"), out);
			};
			const both = result === null ? null : world.kind(result), before = dragon === null ? null : world.kind(dragon);
			const middle = element("div", "ui-tame-middle",
				element("p", "", both ? text.rideReady : man && dragon ? text.rideWrong : text.rideNeeds),
				tools.order(text.ride, "tame", 0, { reason: both ? null : man && dragon ? text.rideWrong : text.rideNeeds }),
				result === null ? silhouette(noBoth) : tools.unit(result, "ui-tame-unit"));
			const gains = both && before ? [element("div", "ui-tame-gains",
				element("strong", "", `${text.obtain} ${both.name}`), element("p", "", ...rowsOf(both).flatMap(([label, ...value]) => [`${label} `, ...value, " "])),
				element("strong", "", text.gains), element("p", "", icon("attack", texts.attackDamage), ` +${texts.number(both.attack - before.attack)} `, icon("heart", texts.life), ` +${texts.number(both.life - before.life)}`))] : [];
			return [element("div", "ui-tame", side(man, noRider, text.putRider), middle, side(dragon, noDragon, text.putDragon)), ...gains];
		},
	});
}

function silhouette(address: string) {
	const picture = element("img", "ui-silhouette");
	picture.src = address;
	picture.alt = "";
	return picture;
}

function openTemple(windows: Windows) {
	openHouse(windows, {
		title: text.temple, className: "ui-temple", find: world => world.status.houses.temple,
		draw({ kind, steps, ready, skip }, tools) {
			const done = steps.filter(step => step.done).length, isDone = done === steps.length, { world } = tools;
			return [
				element("p", "", isDone ? text.templeDone : text.templeText),
				element("ul", "ui-temple-steps", ...steps.map(({ offer, done, here }, i) => {
					let picture: HTMLElement, name: string, reason: string | null = null, ask: readonly [string, string] | undefined;
					if ("kind" in offer) {
						picture = tools.unit(offer.kind);
						name = tools.name(offer.kind);
						if (!here) reason = text.missing;
						if (world.kind(offer.kind)?.unit) ask = [text.sacrifice, texts.sureToSacrifice(name)];
					} else {
						const { resource, amount } = offer, owned = resource === "mana" ? world.status.magic.mana : resource === "xp" || resource === "potions" ? 0 : world.status.resources[resource];
						picture = element("div", "ui-house-unit", largeIcon(resource, ""));
						name = `${texts.number(amount)} ${texts.rewards[resource]}`;
						if (owned < amount) reason = texts.needsMore(texts.rewards[resource]);
						if (resource === "cash") ask = [text.offer, name];
					}
					return element("li", done ? "ui-here" : "", picture, element("span", "", name),
						done ? icon("tick", text.offered) : tools.order(ask && "kind" in offer ? text.sacrifice : text.offer, "offer", i, { reason: ready === null ? reason : texts.refusals.notReady, ...ask && { ask } }));
				})),
				bar(done, steps.length),
				element("div", "ui-temple-end", tools.unit(kind, "ui-tame-unit"), element("strong", "", tools.name(kind)),
					...ready === null ? [] : [element("div", "ui-wait", element("span", "", text.nextStep), tools.until(ready), tools.order(texts.speedUp, "skipTemple", 0, { price: skip, className: "ui-green" }))],
					...isDone ? [tools.order(text.getDragon, "takeSupreme", 0, { reason: ready === null ? null : texts.refusals.notReady, className: "ui-brown" })] : []),
			];
		},
	});
}

export function openDragons(windows: Windows, name: "riders" | "taming" | "temple") {
	({ riders: openRiders, taming: openTaming, temple: openTemple })[name](windows);
}
