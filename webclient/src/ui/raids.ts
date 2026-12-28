// Attacks on other villages: the window (PopupPvp), what is seen in the village of a rival (StateSpy), during the battle
// (StateAssault, frame 8 of GuiMC.barraAttackArriba) and at the end (PopupPVPFinished). The original has no list to choose from.
import { block, button, element, order, setText } from "./dom.ts";
import { largeIcon } from "./icons.ts";
import { clock, texts } from "./texts.ts";
import { payButton, tooExpensive } from "./windows.ts";
import type { UiOptions } from "./types.ts";
import type { Windows } from "./windows.ts";
import type { Island, Kind, Loot, Refusal, Rivals, World } from "../game/types.ts";

const RESOURCES = ["gold", "food", "wood", "stone"] as const;	// from top to bottom
const HURRY = 30;	// seconds, then the time is red

const t = texts.raid;

/** The numbers beside the pictures of the resources */
function createLoot(label: string) {
	const values = RESOURCES.map(() => element("span", "ui-number"));
	const list = element("ul", "ui-raid-loot", ...values.map((value, i) => element("li", "", element("span", "ui-hidden", `${texts.resources[RESOURCES[i]!]}: `), value)));
	list.setAttribute("aria-label", label);
	return { list, show(loot: Loot) { values.forEach((value, i) => setText(value, texts.number(Math.floor(loot[RESOURCES[i]!])))); } };
}
function createSide(name: string, label: string) {
	const level = element("span", "ui-raid-level"), called = element("strong", "ui-raid-name"), loot = createLoot(label);
	return { level, called, loot, box: element("div", `ui-raid-side ${name}`, called, element("span", "ui-hidden", `${texts.levelWord} `), level, loot.list) };
}

type Options = Pick<UiOptions, "loadRivals" | "onDepart" | "onReturn">;

export function createRaids(windows: Windows, { loadRivals, onDepart, onReturn }: Options, refuse: (reason: Refusal) => void, signal: AbortSignal) {
	let isLeaving = false;
	async function leave(start: Parameters<UiOptions["onDepart"]>[0]) {
		if (isLeaving) return;
		isLeaving = true;
		try {
			const reason = await onDepart(start);
			if (reason) refuse(reason);
		} finally {
			isLeaving = false;
		}
	}

	// ---- the window ----

	function open() {
		windows.open({
			title: t.title, className: "ui-plated ui-raids",
			content(signal) {
				const place = element("div", "ui-raids-place"), heading = element("h3", "ui-raids-heading");
				const world = windows.world();
				let data: Rivals | null = null, shown: "army" | "rivals" | "log" = "army";
				const kindOf = (id: number): Kind | null => windows.world()?.kind(id) ?? (data!.kinds[id] ? { ...data!.kinds[id]!, id } : null);

				const army = ({ army }: Rivals) => army.length ? [element("ul", "ui-raids-army", ...army.flatMap(({ kind: id, count }) => {
					const kind = kindOf(id);
					if (!kind) return [];
					const one = element("li", "ui-unit", windows.thumbnail(kind), element("span", "ui-hidden", kind.name), element("span", "ui-count", texts.number(count)));
					one.dataset.tip = kind.name;
					return [one];
				}))] : [element("p", "ui-empty-line", texts.noArmy)];
				const rivals = ({ rivals, level }: Rivals) => rivals.length ? [element("ul", "ui-raids-list", ...rivals.map(({ id, name, level: theirs, type, shield }) => {
					const look = order("ui-blue", signal, () => void leave({ type: "spy", rival: id }), t.look);
					look.setAttribute("aria-label", `${t.look}: ${name}`);
					const now = windows.world();
					block(look, now && now.status.level < level ? texts.needsLevel(texts.number(level)) : shield !== null ? t.hasShield : null);
					return element("li", "", element("span", "ui-raids-level", element("span", "ui-hidden", `${texts.levelWord} `), texts.number(theirs)),
						element("span", "", element("strong", "", name || texts.noName), element("small", "", shield !== null ? t.hasShield : t.types[type])), look);
				}))] : [element("p", "ui-empty-line", t.nobody)];
				const log = ({ attacks }: Rivals) => attacks.length ? [element("ul", "ui-raids-list ui-raids-log", ...attacks.map(({ name, level, time, won, lost }) => element("li", "",
					element("span", "ui-raids-level", element("span", "ui-hidden", `${texts.levelWord} `), texts.number(level)),
					element("span", "", element("strong", "", name || texts.noName), element("small", "", new Date(time * 1000).toLocaleString(texts.language)),
						element("small", won ? "ui-bad" : "", `${won ? t.wasLost : t.wasWon} ${RESOURCES.map(resource => `${texts.resources[resource]} −${texts.number(lost[resource])}`).join(", ")}`)))))]
					: [element("p", "ui-empty-line", t.noAttacks)];

				const turn = (to: typeof shown, label: string) => button("ui-brown ui-raids-turn", signal, () => { shown = shown === to ? "army" : to; show(); }, label);
				const turns = { rivals: turn("rivals", t.choose), log: turn("log", t.log) };
				const search = payButton(signal, t.search, { resource: "gold", amount: 0 }, () => void leave({ type: "spy", rival: "" }));
				const side = element("div", "ui-raids-side", element("span", "ui-raids-shield"), element("p", "", world?.status.sandbox ? t.practice : t.rules), search);
				block(search, texts.loading);

				function show() {
					setText(heading, { army: t.army, rivals: t.rivals, log: t.log }[shown]);
					for (const [name, one] of Object.entries(turns)) one.setAttribute("aria-pressed", String(name === shown));
					if (!data) return;
					place.replaceChildren(...{ army, rivals, log }[shown](data));
					place.scrollTop = 0;
				}
				async function fill() {
					place.replaceChildren(element("p", "ui-empty-line", texts.loading));
					try {
						const loaded = await loadRivals(), now = windows.world();
						if (signal.aborted) return;
						data = loaded;
						const price = { resource: "gold" as const, amount: data.cost };
						const next = payButton(signal, t.search, price, () => void leave({ type: "spy", rival: "" }));
						block(next, !now ? null : now.status.level < data.level ? texts.needsLevel(texts.number(data.level)) : tooExpensive(now, [price]));
						side.lastElementChild!.replaceWith(next);
						if (data.shield !== null) side.querySelector("p")!.append(" ", t.ownShield);
						show();
					} catch (error) {
						if (signal.aborted) return;
						console.error(error);
						place.replaceChildren(element("div", "ui-empty-line", element("p", "", t.error), button("ui-brown", signal, () => void fill(), texts.retry)));
					}
				}
				show();
				void fill();
				return { nodes: [element("div", "ui-raids-left", heading, element("div", "ui-raids-frame", place), element("div", "ui-raids-turns", turns.rivals, turns.log)), side] };
			},
		});
	}

	// ---- the village of a rival ----

	const rival = createSide("ui-raid-red", t.toSteal);
	const watched = element("section", "ui-bar ui-raid ui-spy", rival.box);
	watched.setAttribute("aria-label", t.title);
	const home = button("ui-spy-home", signal, () => onReturn());	// the words are in the picture
	home.setAttribute("aria-label", texts.backToTown);
	const price = element("span", "ui-price");
	const next = order("ui-green", signal, () => void leave({ type: "spy", rival: "" }), `${t.next} `, price, largeIcon("gold", texts.resources.gold));
	const attack = order("ui-brown ui-spy-attack", signal, () => {
		const now = windows.world()?.status.spy;
		if (!now) return;
		if (now.shield) windows.ask(t.attack, t.endsShield, () => void leave({ type: "raid" }));
		else void leave({ type: "raid" });
	}, t.attack);
	const choices = element("div", "ui-spy-choices", home, next, attack);
	watched.hidden = choices.hidden = true;

	// ---- the battle ----

	const theirs = createSide("ui-raid-red", t.toSteal), ours = createSide("ui-raid-blue", t.stolen);
	const damage = element("strong", "ui-raid-damage"), time = element("span", "ui-raid-time ui-number"), xp = element("span", "ui-raid-xp ui-number");
	ours.box.append(element("span", "ui-hidden", "XP: "), xp);
	const panel = element("section", "ui-bar ui-raid", theirs.box, element("div", "ui-raid-middle", damage, element("span", "ui-hidden", `${t.time}: `), time), ours.box);
	panel.setAttribute("aria-label", t.title);
	panel.hidden = true;

	/** Every second, and when a building loses life */
	function updateBattle() {
		const world = windows.world(), now = world?.raid, island = world?.status.island;
		if (!now || !island) return;
		theirs.loot.show(now.left);
		ours.loot.show(now.stolen);
		setText(damage, t.damage(texts.number(now.percent)));
		setText(time, clock(now.seconds));
		time.classList.toggle("ui-hurry", now.seconds <= HURRY);
	}

	// ---- the end ----

	function openResult(world: World, { name, xp, raid, result }: Island) {
		const { won, honor, lost, recovered, stolen } = result!, { resources, percent, practice } = stolen!, fallen = lost.reduce((sum, { count }) => sum + count, 0);
		windows.open({
			title: t.end, className: "ui-plated ui-raid-end", onClose: onReturn,
			content(signal, close) {
				const back = button("ui-brown", signal, close, texts.goHome);
				const flag = (color: string, label: string, level: number, called: string) => element("div", `ui-raid-flag ui-raid-flag-${color}`, element("span", "", label),
					element("span", "ui-raids-level", element("span", "ui-hidden", `${texts.levelWord} `), texts.number(level)), element("strong", "", called || texts.noName));
				const units = lost.flatMap(({ kind: id, count }) => {
					const kind = world.kind(id);
					if (!kind) return [];
					const one = element("li", "ui-unit", windows.thumbnail(kind), element("span", "ui-hidden", kind.name), element("span", "ui-count", texts.number(count)));
					one.dataset.tip = kind.name;
					return [one];
				});
				return {
					nodes: [
						element("div", "ui-raid-flags", flag("red", t.defender, raid!.level, name), element("strong", `ui-raid-word${won ? " ui-won" : ""}`, won ? texts.battleWon : t.lost),
							flag("blue", t.attacker, world.status.level, world.status.player?.name ?? "")),
						element("div", "ui-raid-gains", element("h3", "", t.stolen),
							element("p", "", ...RESOURCES.map(resource => element("span", "", largeIcon(resource, texts.resources[resource]), " ", texts.number(resources[resource])))),
							element("p", "ui-raid-points", element("span", "", t.damage(texts.number(percent))), element("span", "", `+${texts.number(practice ? 0 : xp)} `, largeIcon("xp", texts.rewards.xp)), element("span", "", texts.honor(texts.number(honor)))),
							...practice ? [element("p", "ui-raid-practice", t.nothingWon)] : []),
						element("div", "ui-raid-dead", element("h3", "", fallen ? texts.unitsLost(texts.number(fallen)) : texts.noUnitsLost), ...units.length ? [element("ul", "ui-raids-army", ...units)] : [],
							...recovered ? [element("p", "", texts.recovered(texts.number(recovered)))] : []),
						element("div", "ui-buttons", back),
					],
					focus: back,
				};
			},
		});
	}

	let ended = false;
	return {
		panel, watched, choices, open, updateBattle,
		/** Something of the status has changed. */
		update() {
			const world = windows.world(), spy = world?.status.spy ?? null, island = world?.status.island ?? null, isRaid = !!island?.raid;
			watched.hidden = choices.hidden = !spy;
			panel.hidden = !isRaid;
			if (spy) {
				setText(rival.called, spy.name || texts.noName);
				setText(rival.level, texts.number(spy.level));
				rival.loot.show(spy.resources);
				setText(price, texts.number(spy.cost));
				block(attack, spy.army ? null : texts.noArmy);
			}
			if (!isRaid) {
				ended = false;
				return;
			}
			setText(theirs.called, island!.name || texts.noName);
			setText(theirs.level, texts.number(island!.raid!.level));
			setText(ours.called, world!.status.player?.name || texts.noName);
			setText(ours.level, texts.number(world!.status.level));
			setText(xp, texts.number(island!.xp));
			updateBattle();
			if (island!.result && !ended) {
				ended = true;
				openResult(world!, island!);
			}
		},
	};
}
