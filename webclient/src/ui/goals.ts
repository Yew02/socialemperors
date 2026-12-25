// What the player should do next: the list at the left, the window of a goal and the message when one is finished,
// MissionPopup of the original.
import { block, button, element, setText } from "./dom.ts";
import { goalIcon, icon, largeIcon } from "./icons.ts";
import { texts } from "./texts.ts";
import { payButton, tooExpensive } from "./windows.ts";
import type { News } from "./news.ts";
import type { Windows } from "./windows.ts";
import type { Goal, Resource } from "../game/types.ts";

const SHOWN = 5;
const DONE_MS = 3500;
const NAMES = 4;	// of goals that are finished together

const progress = ({ done, needed }: Goal) => `${texts.number(Math.min(done, needed))}/${texts.number(needed)}`;

export function openGoal(windows: Windows, id: number) {
	const find = () => windows.world()?.status.goals.find(goal => goal.id === id);
	const goal = find();
	if (!goal) return;
	const { title, text, image, person, reward, skip, possible } = goal;
	windows.open({
		title: texts.goalInfo,
		className: "ui-plated ui-goal-info",
		content(signal, close) {
			const counted = element("span", "ui-number"), ok = button("ui-brown", signal, close, texts.ok);
			const pay = skip && payButton(signal, texts.complete, skip, () => windows.dispatch({ type: "skipGoal", goal: id }));
			const body = element("div", "ui-goal-text", element("h3", "", title), element("p", "", text));
			if (image) body.append(windows.picture(image, "ui-goal-image"));
			if (!possible) body.append(element("p", "ui-bad", texts.impossible));
			body.append(element("p", "", `${texts.progress}: `, counted));
			if (reward) body.append(element("p", "ui-goal-reward", `${texts.reward}: `, texts.number(reward.amount), " ", largeIcon(reward.resource, texts.resources[reward.resource])));
			return {
				nodes: [
					element("div", "ui-goal-body", windows.picture(person, "ui-person", () => goalIcon(id)), body),
					element("div", "ui-buttons", ok, ...pay ? [pay] : []),
				],
				focus: ok,
				update() {
					const now = find(), world = windows.world();
					if (!now || !world) return false;
					setText(counted, progress(now));
					if (pay) block(pay, world.status.readOnly ? texts.readOnly : tooExpensive(world, [skip]));
				},
			};
		},
	});
}

export function createGoals(windows: Windows, news: News, openDaily: () => void, signal: AbortSignal) {
	interface Row { readonly button: HTMLButtonElement; readonly update: (goal: Goal) => void }
	const list = element("ul", "ui-goal-list");
	const scroll = (step: number) => { offset += step; update(); };
	const up = button("ui-goal-arrow ui-up", signal, () => scroll(-1)), down = button("ui-goal-arrow", signal, () => scroll(1));
	up.setAttribute("aria-label", texts.previous);
	down.setAttribute("aria-label", texts.next);
	const bonus = button("ui-goal", signal, openDaily, icon("bonus"), element("span", "ui-ribbon", texts.daily));
	bonus.setAttribute("aria-label", texts.daily);
	const box = element("nav", "ui-goals", bonus, up, list, down);
	box.setAttribute("aria-label", texts.goals);

	const message = element("div", "ui-goal-done");
	message.setAttribute("role", "status");
	const rows = new Map<number, Row>(), finished: Goal[] = [];
	let offset = 0;
	let known: Set<number> | null = null;	// goals that are not new
	let timer: ReturnType<typeof setTimeout> | undefined;

	function create({ id, title }: Goal): Row {
		const count = element("span", "ui-goal-count"), mark = element("span", "ui-goal-new", icon("pointer"), texts.newGoal);
		const row = button("ui-goal", signal, () => { known?.add(id); update(); openGoal(windows, id); },
			goalIcon(id), element("span", "ui-ribbon", element("span", "ui-goal-title", title), count), mark);
		return {
			button: row,
			update(goal) {
				setText(count, progress(goal));
				const isNew = !known?.has(id) && goal.possible;
				mark.hidden = !isNew;
				row.classList.toggle("ui-impossible", !goal.possible);
				row.setAttribute("aria-label", `${isNew ? `${texts.newGoal} ` : ""}${title}, ${progress(goal)}${goal.possible ? "" : `. ${texts.impossible}`}`);
			},
		};
	}
	function update() {
		const status = windows.world()?.status, goals = status?.goals ?? [];
		if (status) known ??= new Set(goals.map(({ id }) => id));
		offset = Math.max(0, Math.min(offset, goals.length - SHOWN));
		bonus.hidden = !status?.daily?.ready || status.readOnly;
		up.hidden = down.hidden = goals.length <= SHOWN;
		up.disabled = offset === 0;
		down.disabled = offset >= goals.length - SHOWN;
		box.hidden = !goals.length && bonus.hidden;
		for (const id of rows.keys()) if (!goals.some(goal => goal.id === id)) rows.delete(id);
		const shown = goals.slice(offset, offset + SHOWN).map(goal => {
			let row = rows.get(goal.id);
			if (!row) rows.set(goal.id, row = create(goal));
			row.update(goal);
			return row.button;
		});
		const there = [...list.children].map(item => item.firstElementChild);
		if (shown.length !== there.length || shown.some((row, i) => row !== there[i])) {
			const focused = list.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
			list.replaceChildren(...shown.map(row => element("li", "", row)));
			if (focused) (focused.isConnected ? focused : shown[0] ?? bonus).focus();
		}
	}

	/** The next message, unless there is one or the player is busy. */
	function next() {
		if (timer !== undefined || !finished.length || !news.free()) return;
		// All that wait together: an old village can finish many at once.
		const goals = finished.splice(0), sums = new Map<Resource, number>();
		for (const { reward } of goals) if (reward) sums.set(reward.resource, (sums.get(reward.resource) ?? 0) + reward.amount);
		const lines = goals.length > 1 ? [...goals.slice(0, NAMES).map(({ title }) => title), ...goals.length > NAMES ? [`+${texts.number(goals.length - NAMES)}`] : []] : [];
		message.replaceChildren(element("div", "", icon("done"), element("p", "",
			element("strong", "", goals.length > 1 ? texts.goalsDone(texts.number(goals.length)) : texts.goalDone(goals[0]!.title)),
			...lines.map(line => element("small", "", line)),
			...sums.size ? [element("span", "", texts.goalReward([...sums].map(([resource, amount]) => `${texts.number(amount)} ${texts.resources[resource]}`).join(texts.and)))] : [])));
		timer = setTimeout(() => { hide(); next(); }, DONE_MS);
	}
	function hide() {
		clearTimeout(timer);
		timer = undefined;
		message.replaceChildren();
	}

	box.hidden = true;
	return {
		box, message, update, next,
		add(goals: readonly Goal[]) { finished.push(...goals); next(); },
		stop() {
			hide();
			finished.length = 0;
			rows.clear();
			list.replaceChildren();
			known = null;
			offset = 0;
			update();
		},
	};
}
