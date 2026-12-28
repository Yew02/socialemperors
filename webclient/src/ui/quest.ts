// The quest on the map: the face above the scroll (mcTrolls), its window (PopupQuestInfo2MC), and the bubble when somebody
// attacks the village (showMissionBoxAlertattack).
import { button, element, setText } from "./dom.ts";
import { icon } from "./icons.ts";
import { clock, texts } from "./texts.ts";
import type { UiOptions } from "./types.ts";
import type { Windows } from "./windows.ts";
import type { Quest } from "../game/types.ts";

export const SEEN_KEY = "socialemperors.quest";	// QuestInfo_ of the Flash client: the last one that opened by itself
const ALARM_MS = 5000;
/** By the number of the quest, assets/images_new/quest_<name>.jpg */
const PHOTOS = `princess archers kidnapped treasure villagers troll prince mill healers stone_mine allies cages siege undead chinos_fuegos
	egypt_golem vikingos_cerveza yeti_negro altar_azteca vibora arbolvida egypt_sarcofago rockdriller chinos_dragones cleopatra ent
	atlantes_tesoro balrog portales magos`.split(/\s+/);

/** Trolls have others (IMAGES_QUESTSINMAP_TROLL). */
const CAGE = "jaulaanimal_SCREEN.jpg";
const OF_TROLLS: Readonly<Record<number, string>> = { 1: CAGE, 2: CAGE, 5: "prisontroll.png", 10: CAGE, 12: CAGE, 13: "estatuaesqueletopopup.jpg" };

export const questPhoto = ({ id }: Pick<Quest, "id">, trolls = false) => trolls && OF_TROLLS[id] ? OF_TROLLS[id] : PHOTOS[id] ? `quest_${PHOTOS[id]}.jpg` : null;
const progress = ({ step, steps }: Quest) => `${texts.number(Math.min(step, steps))}/${texts.number(steps)}`;

type Options = Pick<UiOptions, "look" | "onReload" | "storage">;

export function createQuest(windows: Windows, { look, onReload, storage }: Options, signal: AbortSignal) {
	const label = element("span", "ui-quest-label");
	const face = button("ui-quest-button", signal, open, icon("quest"), label);
	face.hidden = true;
	const alarmBox = element("div", "ui-alarm-place");
	alarmBox.setAttribute("role", "alert");	// stays in the page, or it would not be read out
	const root = element("div", "ui-quest-corner", alarmBox, face);
	let timer: ReturnType<typeof setTimeout> | undefined, alarmTimer: ReturnType<typeof setTimeout> | undefined;

	const quest = () => windows.world()?.status.quest ?? null;
	const isTrolls = () => {
		const towns = windows.world()?.status.towns;
		return towns?.list[towns.current]?.race === "trolls";
	};
	/** Seconds until the next one, null: this one goes on. */
	const left = ({ next }: Quest) => next === null ? null : Math.max(0, next - windows.world()!.time());

	function update() {
		clearTimeout(timer);
		const now = quest();
		face.hidden = !now;
		if (!now) return;
		const seconds = left(now), text = seconds === null ? progress(now) : seconds > 0 ? clock(seconds) : texts.newGoal;
		setText(label, text);
		face.setAttribute("aria-label", `${texts.quest}: ${now.title}, ${text}`);
		face.classList.toggle("ui-quest-over", seconds !== null && seconds > 0);
		if (seconds) timer = setTimeout(update, 1000);
	}

	function open() {
		const first = quest();
		if (!first) return;
		windows.open({
			title: first.title,
			className: "ui-plated ui-quest",
			content(signal, close) {
				const counted = element("span", "ui-number"), state = element("p", "", `${texts.progress}: `, counted);
				const stamp = element("strong", "ui-completed", texts.questCompleted), wait = element("p", "ui-quest-next");
				const ok = button("ui-brown", signal, close, texts.ok);
				const show = button("ui-brown", signal, () => {
					const place = quest()?.place;
					close();
					if (place) look?.(place.x, place.y);
				}, texts.showPlace);
				const again = button("ui-brown", signal, onReload, texts.reload);
				return {
					nodes: [
						element("div", "ui-quest-body",
							element("div", "ui-quest-picture", windows.picture(questPhoto(first, isTrolls()), "ui-quest-photo", () => icon("quest")), stamp),
							element("p", "ui-quest-text", first.text), state, wait),
						element("div", "ui-buttons", show, again, ok),
					],
					focus: ok,
					update() {
						const now = quest();
						if (now?.id !== first.id || now.title !== first.title) return false;	// other texts when it is over
						const seconds = left(now);
						setText(counted, progress(now));
						stamp.hidden = wait.hidden = seconds === null;
						show.hidden = !now.place || !look;
						again.hidden = seconds !== 0;
						if (seconds !== null) setText(wait, seconds > 0 ? texts.nextQuest(clock(seconds)) : texts.questWaits);
						return seconds ? 1 : undefined;
					},
				};
			},
		});
	}

	function hideAlarm() {
		clearTimeout(alarmTimer);
		alarmBox.replaceChildren();
	}

	return {
		root, update,
		/** A quest that the player has not seen yet opens by itself, once. */
		introduce() {
			const now = quest(), world = windows.world();
			if (!now || now.next !== null || !world || world.status.readOnly) return;
			const key = `${SEEN_KEY}.${world.status.player?.id ?? ""}`, value = String(now.id);
			try {
				const store = storage ?? localStorage;
				if (store.getItem(key) === value) return;
				store.setItem(key, value);
			} catch { /* not allowed: it opens every time */ }
			open();
		},
		alarm(x: number, y: number) {
			hideAlarm();
			alarmBox.append(element("div", "ui-alarm", element("p", "", element("strong", "", texts.alarm), " ", texts.alarmText),
				button("ui-green", signal, () => { hideAlarm(); look?.(x, y); }, texts.help)));
			alarmTimer = setTimeout(hideAlarm, ALARM_MS);
		},
		stop() {
			clearTimeout(timer);
			hideAlarm();
			face.hidden = true;
		},
	};
}
