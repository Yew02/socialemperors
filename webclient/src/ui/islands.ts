// The islands of the world: the map (PopupQuestsManager), the window before a battle (PopupLoadingQuest), what is seen meanwhile
// (GuiManager.assaultUpdate, countdownAssault) and the result (PopupQuestFinished).
import { block, button, element, order, setText } from "./dom.ts";
import { withBubble } from "./facts.ts";
import { material, openForge } from "./forge.ts";
import { largeIcon } from "./icons.ts";
import { nextSecond } from "./part.ts";
import { createArenaBar, long, openArenaResult, openArenas } from "./survival.ts";
import { texts } from "./texts.ts";
import type { UiOptions } from "./types.ts";
import type { Windows } from "./windows.ts";
import type { Island, Islands, Kind, Refusal } from "../game/types.ts";

const PAGE = 723, PAGES = 7;	// px of a page of the map
const STARS = [1, 2, 3];
const LEFT = { relic: () => "", raid: () => "", enemies: texts.enemiesAlive, halls: texts.hallsLeft, keys: texts.keysLeft, gems: texts.gemsLeft, braziers: texts.braziersLeft };
const FEW = 20;	// units, then the original asks whether the player is sure

type Options = Pick<UiOptions, "loadIslands" | "onDepart" | "onReturn" | "look">;
type Entry = Islands["islands"][number];

const stars = (count: number) => {
	const row = element("span", "ui-isle-stars", ...STARS.map(star => element("i", star <= count ? "ui-on" : "")));
	row.setAttribute("role", "img");
	row.setAttribute("aria-label", texts.stars(count));
	return row;
};

export function createIslands(windows: Windows, { loadIslands, onDepart, onReturn, look }: Options, refuse: (reason: Refusal) => void, signal: AbortSignal) {
	const enemies = element("strong"), place = element("span", "ui-battle-place");
	const gold = element("span", "ui-battle-gold ui-number"), xp = element("span", "ui-battle-xp ui-number");
	const named = (value: HTMLElement, label: string) => element("p", "", element("span", "ui-hidden", `${label}: `), value);
	// GuiMC.barraAttackArriba, the words are in the picture
	const panel = element("section", "ui-bar ui-battle", element("div", "ui-battle-reward", named(gold, texts.resources.gold), named(xp, texts.rewards.xp)), enemies,
		element("div", "ui-battle-banner", place));
	panel.setAttribute("aria-label", texts.quests);
	panel.hidden = true;
	const arena = createArenaBar(windows);
	let lastPage = -1, showed = "";	// the page the player has seen last; the island whose treasure or result was shown

	const island = () => windows.world()?.status.island ?? null;

	/** Seconds until the next battle, null: now */
	function restOf(forge: boolean) {
		const world = windows.world(), waits = world?.status.waits;
		const next = forge ? waits?.forge : waits?.islands.left === 0 ? waits.islands.next : null;
		return world && next && next > world.time() ? next - world.time() : null;
	}

	// ---- the map ----

	/** forge: only the islands of the Hell's Forge (PopupIslandQuestsManager) */
	function open(forge = false) {
		const count = forge ? 1 : PAGES;
		let page = forge ? 0 : lastPage;
		windows.dispatch({ type: "did", watch: "islands" });
		windows.open({
			title: forge ? texts.forge : texts.quests, className: "ui-islands",
			content(signal) {
				const total = element("p", "ui-isle-total"), wait = element("p", "ui-isle-wait"), pages = element("div", "ui-isle-pages"), view = element("div", "ui-isle-view", pages);
				const turn = (by: number) => { page += by; move(); if (!forge) lastPage = page; };
				const previous = button("ui-arrow", signal, () => turn(-1)), next = button("ui-arrow ui-next", signal, () => turn(1));
				previous.setAttribute("aria-label", texts.previous);
				next.setAttribute("aria-label", texts.next);
				let listeners = new AbortController();
				signal.addEventListener("abort", () => listeners.abort(), { once: true });

				function move() {
					page = Math.min(Math.max(0, page), count - 1);
					pages.style.transform = `translateX(${-page * PAGE}px)`;
					previous.disabled = page === 0;
					next.disabled = page === count - 1;
					[...pages.children].forEach((one, i) => { (one as HTMLElement).inert = i !== page; });
				}
				function place(data: Islands, one: Entry) {
					const reason = !one.playable ? texts.impossible : one.locked ? one.level > (windows.world()?.status.level ?? 0) ? texts.needsLevel(texts.number(one.level)) : texts.isleLocked : null;
					const enter = button("ui-isle", listeners.signal, () => { if (!reason) openStart(data, one, forge); },
						element("span", `ui-isle-enter${one.locked ? " ui-isle-locked" : ""}`, one.locked ? "" : one.playable ? texts.enterIsle : texts.isleLater),
						element("span", "ui-isle-name", one.name), stars(one.stars));
					block(enter, reason);
					enter.classList.toggle("ui-isle-later", !one.playable);
					enter.style.left = `${one.x % PAGE}px`;
					enter.style.top = `${one.y}px`;
					return enter;
				}
				function show(data: Islands) {
					listeners.abort();
					listeners = new AbortController();
					const islands = forge ? data.forge : data.islands;
					pages.replaceChildren(...Array.from({ length: count }, (_, number) => element("div", "ui-isle-page",
						windows.picture(`${forge ? "quests_island" : "quests"}_manager_img_${number + 1}.jpg`, "ui-isle-sea"),
						...islands.filter(({ x }) => Math.floor(x / PAGE) === number).map(one => place(data, one)))));
					setText(total, `${islands.reduce((sum, one) => sum + one.stars, 0)}/${islands.length * STARS.length}`);
					if (page < 0) page = Math.floor((islands.findLast(one => one.playable && !one.locked)?.x ?? 0) / PAGE);
					move();
				}
				async function fill() {
					view.replaceChildren(element("p", "ui-empty-line", texts.loading));
					try {
						const data = await loadIslands();
						if (signal.aborted) return;
						view.replaceChildren(pages);
						show(data);
					} catch (error) {
						if (signal.aborted) return;
						console.error(error);
						view.replaceChildren(element("div", "ui-empty-line", element("p", "", texts.islandsError), button("ui-brown", signal, () => void fill(), texts.retry)));
					}
				}
				previous.disabled = next.disabled = true;
				void fill();
				const beside = forge ? button("ui-blue ui-isle-beside", signal, () => openForge(windows), texts.back)
					: button("ui-blue ui-isle-beside", signal, () => openForge(windows), texts.forge);
				const arenas = button("ui-blue ui-isle-beside ui-isle-arenas", signal, () => openArenas(windows, onDepart, refuse, () => open()), texts.arenas);
				arenas.hidden = forge || !windows.world()?.status.survival;
				previous.hidden = next.hidden = forge;
				return {
					nodes: [view, total, wait, previous, next, beside, arenas],
					update() {
						const rest = restOf(forge), islands = windows.world()?.status.waits?.islands;
						setText(wait, rest !== null ? texts.nextIsland(long(rest)) : islands && !forge ? texts.islandsLeft(texts.number(islands.left || islands.most), texts.number(islands.most)) : "");
						if (rest !== null) return nextSecond(rest);
					},
				};
			},
		});
	}

	// ---- before the battle ----

	function openStart({ army, kinds }: Islands, one: Entry, forge: boolean) {
		const kindOf = (id: number): Kind | null => windows.world()?.kind(id) ?? (kinds[id] ? { ...kinds[id], id } : null);
		windows.open({
			title: one.name, className: "ui-plated ui-isle-start",
			content(signal) {
				let difficulty = Math.min(one.stars + 1, STARS.length), leaving = false;
				const { team } = one, isGod = new Map(army.map(({ kind, god }) => [kind, god]));
				const most = new Map(army.map(({ kind, count, limit }) => [kind, team && limit ? Math.min(count, limit) : count]));
				const chosen = new Map(army.map(({ kind }) => [kind, 0]));
				const total = () => [...chosen.values()].reduce((sum, now) => sum + now, 0);
				/** As many as can go, `now` of this kind are there already. */
				const room = (kind: number) => Math.min(most.get(kind)!, team ? team.most - total() + chosen.get(kind)! : Infinity);
				/** The gods first, then the strongest. */
				const fill = () => {
					const strength = (kind: number) => (isGod.get(kind) ? 1e9 : 0) + (kindOf(kind)?.attack ?? 0);
					for (const { kind } of [...army].sort((a, b) => strength(b.kind) - strength(a.kind))) chosen.set(kind, room(kind));
				};
				fill();
				const reward = element("span", "ui-number"), count = element("span"), few = element("p", "ui-isle-few");
				const choices = STARS.map(star => {
					const choice = button("ui-isle-star", signal, () => { if (star <= one.stars + 1) { difficulty = star; update(); } });
					choice.setAttribute("aria-label", texts.stars(star));
					block(choice, star > one.stars + 1 ? texts.starLocked(texts.stars(star - 1)) : null);
					return choice;
				});
				const list = element("ul", "ui-grid"), info = withBubble(list, signal);
				const rows = army.flatMap(({ kind: id }) => {
					const kind = kindOf(id);
					if (!kind) return [];
					const number = element("span", "ui-count");
					const change = (label: string, name: string, by: (now: number) => number) => {
						const result = button("ui-blue", signal, () => { chosen.set(id, Math.min(room(id), Math.max(0, by(chosen.get(id)!)))); update(); }, label);
						result.setAttribute("aria-label", `${name}: ${kind.name}`);
						return result;
					};
					const less = change("−", texts.fewer, now => now - 1), more = change("+", texts.more, now => now + 1);
					const picture = button("ui-unit", signal, () => { chosen.set(id, chosen.get(id) ? 0 : room(id)); update(); }, windows.thumbnail(kind), number);
					picture.setAttribute("aria-label", `${kind.name}: ${texts.allOrNone}`);
					const row = info.of(kind, element("li", "", element("span", "ui-unit-name", kind.name), picture, element("div", "ui-isle-count", less, more)));
					return [{ row, attack: kind.attack, update() {
						const now = chosen.get(id)!;
						setText(number, `${texts.number(now)}/${texts.number(most.get(id)!)}`);
						row.classList.toggle("ui-missing", now === 0);
						less.disabled = now === 0;
						more.disabled = now >= room(id);
					} }];
				}).sort((a, b) => b.attack - a.attack);
				list.append(...rows.map(({ row }) => row));
				const everybody = (all: boolean) => () => { if (all) fill(); else for (const { kind } of army) chosen.set(kind, 0); update(); };
				const start = order("ui-brown", signal, async () => {
					if (leaving) return;
					leaving = true;
					const reason = await onDepart({ type: "startIsland", island: one.id, difficulty, army: [...chosen].filter(([, count]) => count > 0).map(([kind, count]) => ({ kind, count })) });
					leaving = false;
					if (reason) refuse(reason);
				}, texts.startBattle);

				function update() {
					const soldiers = total(), gods = [...chosen].reduce((sum, [kind, now]) => sum + (isGod.get(kind) ? now : 0), 0);
					choices.forEach((choice, i) => {
						choice.classList.toggle("ui-on", i < difficulty);
						choice.setAttribute("aria-pressed", String(i + 1 === difficulty));
					});
					setText(reward, texts.number(one.gold[difficulty - 1] ?? 0));
					setText(count, texts.unitsChosen(team ? `${texts.number(soldiers)}/${texts.number(team.most)}` : texts.number(soldiers))
						+ (team?.gods ? ` – ${texts.godsChosen(`${texts.number(gods)}/${texts.number(team.gods)}`)}` : ""));
					setText(few, soldiers > 0 && soldiers < FEW ? texts.fewUnits : "");
					for (const row of rows) row.update();
					const rest = restOf(forge);
					block(start, !soldiers ? texts.noArmy : team && gods < team.gods ? texts.teamGods(texts.number(team.gods)) : rest !== null ? texts.islandsWait(long(rest)) : null);
					if (rest !== null) return nextSecond(rest);
				}
				update();
				return {
					update,
					nodes: [
						element("div", "ui-isle-info", windows.picture("TESORO.jpg", "ui-isle-photo"), element("div", "",
							element("p", "ui-isle-task", one.text),
							element("p", "", `${texts.difficulty}: `, element("span", "ui-isle-choice", ...choices)),
							element("p", "", `${texts.reward}: `, ...forge ? [material(1)] : [reward, " ", largeIcon("gold", texts.resources.gold)]),
							...team ? [element("p", "ui-isle-rule", texts.teamRule(texts.number(team.most)), ...team.gods ? [" ", texts.teamGods(texts.number(team.gods)), "."] : [])] : [],
							element("p", "ui-isle-rule", texts.isleRule))),
						element("div", "ui-isle-army", count, button("ui-blue", signal, everybody(true), texts.everybody), button("ui-blue", signal, everybody(false), texts.nobody), few),
						army.length ? list : element("p", "ui-empty-line", texts.noArmy),
						element("div", "ui-buttons", button("ui-brown", signal, () => open(forge), texts.back), start), info.bubble,
					],
					focus: start,
				};
			},
		});
	}

	// ---- the result ----

	function openResult({ name, gold, xp, difficulty, result }: Island) {
		const { won, honor, lost, recovered, prizes, found } = result!, fallen = lost.reduce((sum, { count }) => sum + count, 0);
		windows.open({
			title: texts.battleResult, className: "ui-plated ui-isle-result", onClose: onReturn,
			content(signal, close) {
				const home = button("ui-brown", signal, close, texts.goHome);
				const list = (all: typeof lost) => all.flatMap(({ kind: id, count }) => {
					const kind = windows.world()?.kind(id);
					return kind ? [element("li", "", element("span", "ui-unit-name", kind.name), element("div", "ui-unit", windows.thumbnail(kind), element("span", "ui-count", `×${texts.number(count)}`)))] : [];
				});
				const units = list(lost), gifts = list(prizes);
				return {
					nodes: [
						element("p", "ui-isle-gains", `${texts.collectedShort} `, element("span", "", texts.number(gold), " ", largeIcon("gold", texts.resources.gold)), " ",
							element("span", "", texts.number(xp), " ", largeIcon("xp", texts.rewards.xp)), " ", element("span", "", texts.honor(texts.number(honor)))),
						element("div", "ui-isle-end", windows.picture(won ? "ataque_ganado.jpg" : "ataque_perdido.jpg", "ui-isle-photo"),
							element("p", "ui-isle-word", won ? texts.battleWon : texts.battleLost), element("p", "", name, " ", stars(won ? difficulty : 0))),
						...gifts.length ? [element("h3", "", texts.prizes), element("ul", "ui-grid", ...gifts)] : [],
						...found ? [element("p", "ui-isle-found", material(found.place), ` ${found.name} ${texts.number(found.owned)}/${texts.number(found.count)}`)] : [],
						element("h3", "", fallen ? texts.unitsLost(texts.number(fallen)) : texts.noUnitsLost),
						...units.length ? [element("ul", "ui-grid", ...units)] : [],
						...recovered ? [element("p", "", texts.recovered(texts.number(recovered)))] : [],
						element("div", "ui-buttons", home),
					],
					focus: home,
				};
			},
		});
	}

	windows.links.forgeIslands = () => open(true);
	windows.links.islands = () => open();
	return {
		panel, arena, open: () => open(),
		retreat: () => windows.ask(texts.retreat, island()?.survival ? texts.leaveArena : island()?.raid ? texts.raid.retreat : texts.retreatText, () => windows.dispatch({ type: "leaveIsland" }), { valid: () => !!island() && !island()!.result }),
		/** Something of the status has changed. */
		update() {
			const now = island();
			panel.hidden = !now || !!now.survival || !!now.raid;
			arena.update();
			if (!now || now.raid) {	// see raids.ts
				showed = "";
				return;
			}
			const world = windows.world()!;
			setText(enemies, now.goal === "boss" || !now.enemies && now.result ? "" : !now.enemies ? texts.openChest : LEFT[now.goal](texts.number(now.enemies)));
			setText(place, now.name);
			setText(gold, texts.number(now.gold));
			setText(xp, texts.number(now.xp));
			if (now.result && showed !== "result") {
				showed = "result";
				if (now.result.survived) openArenaResult(windows, now, onReturn);
				else openResult(now);
			} else if (now.survival) {
				// nothing else to do
			} else if (!now.result && !now.enemies && !showed) {
				showed = "chest";
				const chest = [...world.things.values()].find(({ kind, own, ready }) => !own && !kind.unit && ready !== null);
				if (chest) look?.(chest.x, chest.y);
			}
		},
	};
}
