// The other villages at the bottom of the screen, and what is shown while the player visits one: FriendsWindow, FriendButton,
// PopOverVisit and StateNeighbour of the original.
import { button, element, order, setText } from "./dom.ts";
import { texts } from "./texts.ts";
import type { UiOptions } from "./types.ts";
import type { Windows } from "./windows.ts";
import type { Helper, Neighbor, Refusal, World } from "../game/types.ts";

const SHOWN = 6;
const PITCH = 88;	// from one card to the next, px
const MOST = 5;	// MOST_ASSISTS in api/neighbors.py
const NO_PICTURE = "/img/profile/default.jpg";

/** The picture can be on another server, or gone. */
function portrait(address: string) {
	const picture = element("img", "ui-ally-picture");
	picture.alt = "";
	picture.draggable = false;
	picture.referrerPolicy = "no-referrer";
	picture.addEventListener("error", () => { picture.src = NO_PICTURE; }, { once: true });
	picture.src = address;
	return picture;
}

export function createNeighbors(windows: Windows, options: Pick<UiOptions, "loadNeighbors" | "onVisit" | "onReturn">, say: (text: string) => void, refuse: (reason: Refusal) => void, signal: AbortSignal) {
	const row = element("div", "ui-allies-row"), popover = element("div", "ui-visit");
	popover.hidden = true;
	const turn = (name: string, label: string, by: number) => {
		const result = button(`ui-ally-turn ${name}`, signal, () => { first += by; show(); });
		result.setAttribute("aria-label", label);
		return result;
	};
	const back = [turn("ui-ally-page", texts.alliesBack, -SHOWN), turn("ui-ally-one", texts.allyBack, -1)];
	const on = [turn("ui-ally-page ui-ally-on", texts.alliesOn, SHOWN), turn("ui-ally-one ui-ally-on", texts.allyOn, 1)];
	const panel = element("section", "ui-allies", ...back, row, ...on, popover);
	panel.setAttribute("aria-label", texts.allies);
	panel.hidden = true;

	const lightning = Array.from({ length: MOST }, () => element("i"));
	const left = element("div", "ui-assists", ...lightning);
	left.setAttribute("role", "img");
	const home = button("ui-go-home", signal, () => options.onReturn());	// the words are in the picture
	home.setAttribute("aria-label", texts.backToTown);
	left.hidden = home.hidden = true;

	let list: readonly Neighbor[] = [], first = 0, opener: HTMLElement | null = null, number = 0, isLeaving = false;

	function close() {
		if (popover.contains(document.activeElement)) opener?.focus();
		popover.hidden = true;
		opener = null;
	}
	async function visit(id: string) {
		if (isLeaving) return;
		isLeaving = true;
		close();
		try {
			const reason = await options.onVisit(id);
			if (reason) refuse(reason);
		} finally {
			isLeaving = false;
		}
	}
	function offer(card: HTMLElement, place: number, { id, name }: Neighbor) {
		const go = button("ui-blue", signal, () => void visit(id), texts.visit);
		go.setAttribute("aria-label", `${texts.visit}: ${name}`);
		popover.replaceChildren(go);
		popover.style.left = `${29 + place * PITCH + 68}px`;
		popover.classList.toggle("ui-visit-left", place === SHOWN - 1);
		popover.hidden = false;
		opener = card;
		go.focus();
	}
	function cardOf(neighbor: Neighbor | undefined, place: number) {
		const isAway = !!windows.world()?.status.visit;	// nothing can be done with them from there
		if (!neighbor) {
			const card = button("ui-ally ui-no-ally", signal, () => say(texts.addAllyHint));
			card.setAttribute("aria-label", texts.addAlly);
			card.disabled = isAway;
			return card;
		}
		const { name, level, xp, picture, assist } = neighbor;
		const card = button("ui-ally", signal, () => offer(card, place, neighbor),
			element("span", "ui-ally-name", name || texts.noName), portrait(picture), element("span", "ui-ally-level", element("span", "ui-hidden", `${texts.levelWord} `), texts.number(level)),
			element("span", "ui-ally-xp", `XP: ${texts.number(xp)}`), ...assist ? [element("span", "ui-ally-assist", texts.assist)] : []);
		card.disabled = isAway;
		return card;
	}
	function show() {
		close();
		// the king and the strongest are at the right end, empty places at the left
		const cards = [...Array.from({ length: Math.max(0, SHOWN - list.length) }, () => undefined), ...list];
		first = Math.min(Math.max(0, first), cards.length - SHOWN);
		row.replaceChildren(...cards.slice(first, first + SHOWN).map(cardOf));
		for (const one of back) one.disabled = first === 0;
		for (const one of on) one.disabled = first === cards.length - SHOWN;
	}
	async function load() {
		const mine = ++number;
		try {
			const { neighbors } = await options.loadNeighbors();
			if (mine !== number || signal.aborted) return;
			list = neighbors;
			first = list.length;
		} catch (error) {
			console.error(error);
		}
		if (mine === number && !signal.aborted) show();
	}

	popover.addEventListener("pointerleave", close, { signal });
	window.addEventListener("pointerdown", event => { if (!popover.hidden && !(event.target instanceof Node && popover.contains(event.target))) close(); }, { signal, capture: true });
	panel.addEventListener("keydown", event => {
		if (event.key !== "Escape" || popover.hidden) return;
		event.stopPropagation();
		close();
	}, { signal });

	return {
		panel, left, home,
		attach() {
			show();
			void load();
		},
		update(game: World) {
			const { visit, island } = game.status, isHidden = !!island || !!game.status.spy || game.status.sandbox || game.placement !== null || game.selection.size > 0;
			if (isHidden && !panel.hidden) close();
			panel.hidden = isHidden;
			left.hidden = home.hidden = !visit;
			if (!visit) return;
			lightning.forEach((one, i) => { one.classList.toggle("ui-used", i >= visit.left); });
			left.setAttribute("aria-label", texts.assistsLeft(texts.number(visit.left)));
		},
		stop() {
			number++;
			close();
		},
	};
}

/** Somebody helped in this village: infoFriendAssistPopup. In the original they wait in it with a cart. */
export function openHelper(windows: Windows, { id, name, picture, count }: Helper) {
	const isThere = () => windows.world()?.status.helpers.some(one => one.id === id) ?? false;
	if (!isThere()) return;
	windows.open({
		title: name || texts.someAlly,
		className: "ui-helper",
		content(signal) {
			const say = (accept: boolean) => () => windows.dispatch({ type: "answerHelper", id, accept });
			const yes = order("ui-blue", signal, say(true), texts.accept), no = order("ui-brown", signal, say(false), texts.no), text = element("p");
			setText(text, texts.wantsToHelp(texts.number(count)));
			return {
				nodes: [portrait(picture), text, element("div", "ui-buttons", yes, no)],
				focus: yes,
				update: () => isThere() ? undefined : false,
			};
		},
	});
}
