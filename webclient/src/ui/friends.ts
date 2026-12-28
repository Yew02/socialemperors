// Buildings where friends help, here they are villagers: PopupRecruitment, PopupRecruitmentPopulation, PopupSocialBuilding, PopupSelectResource
// and PopupSocialFeeds of the original.
import { element } from "./dom.ts";
import { openHouse } from "./house.ts";
import { pages } from "./houses.ts";
import type { Tools } from "./house.ts";
import { largeIcon } from "./icons.ts";
import star from "./original/isle-star.webp";
import noStar from "./original/isle-no-star.webp";
import { texts } from "./texts.ts";
import type { Windows } from "./windows.ts";
import type { Houses, Resource, World } from "../game/types.ts";

type Name = "recruits" | "wonder" | "knights" | "allies" | "table";
/** Kinds for "hire" and "open": the server knows the building by it. */
const kindOf = (world: World, name: Name) => [...world.things.values()].find(({ kind }) => kind.window === name)?.kind.id ?? 0;
const GOODS: readonly Resource[] = ["gold", "wood", "stone", "food"];	// their numbers for the server
const text = texts.house;

const who = (hired: number) => (place: number) => place < hired ? text.villager : text.friend;

const hire = (tools: Tools, name: Name, { hired, needed, price }: NonNullable<Houses[Name]>) =>
	tools.order(text.hireFriend, "hire", kindOf(tools.world, name), { price, reason: hired >= needed ? texts.refusals.full : null });

const open = (tools: Tools, name: Name, label: string, reason: string | null) => tools.order(label, "open", kindOf(tools.world, name), { reason, className: "ui-brown" });

function openRecruits(windows: Windows) {
	let page = -1;
	openHouse(windows, {
		title: text.recruits, className: "ui-recruits", find: world => world.status.houses.recruits,
		draw(now, tools) {
			const { prizes, hired } = now;
			if (!prizes.length) return [element("p", "ui-empty-line", text.recruitsNone)];
			// the last one that can be had, as in the original
			if (page < 0) page = Math.max(0, prizes.findLastIndex(prize => prize.open));
			page = Math.min(page, prizes.length - 1);
			const prize = prizes[page]!, isReady = prize.open && hired >= prize.needed;
			return [
				element("p", "ui-house-lead", !prize.open ? text.recruitsWait : isReady ? text.recruitsReady : texts.recruitsNeeded(texts.number(prize.needed))),
				element("div", prize.open ? "ui-recruit" : "ui-recruit ui-locked", windows.picture(prize.picture, "ui-recruit-picture"), tools.unit(prize.kinds[0]!),
					...prize.open ? [] : [element("span", "ui-reason", texts.needsLevel(texts.number(prize.level)))]),
				element("p", "ui-recruit-text", prize.text),
				tools.places(hired, prize.needed, who(hired)),
				element("div", "ui-foot", isReady ? tools.order(text.getReward, "recruit", prize.id, { className: "ui-brown" }) : hire(tools, "recruits", now)),
				...pages(tools, prizes.length, page, next => { page = next; }),
			];
		},
	});
}

function openWonder(windows: Windows) {
	openHouse(windows, {
		title: text.wonder, className: "ui-wonder", find: world => world.status.houses.wonder,
		draw(now, tools) {
			const { steps, most, each, hired, needed } = now, isDone = steps >= most;
			const stars = element("span", "ui-stars", ...Array.from({ length: most }, (_, i) => {
				const picture = element("img");
				picture.src = i < steps ? star : noStar;
				picture.alt = "";
				return picture;
			}));
			return [
				element("p", "ui-house-lead", isDone ? text.wonderDone : texts.wonderText(texts.number(each), texts.number(needed))),
				element("div", "ui-wonder-top", windows.picture("470_maravilla_popup.jpg", "ui-wonder-picture"),
					element("div", "", stars, element("p", "", texts.wonderSteps(texts.number(steps * each), texts.number((most - steps) * each))))),
				...isDone ? [] : [tools.places(hired, needed, who(hired)),
					element("div", "ui-foot", hired >= needed ? open(tools, "wonder", text.getReward, null) : hire(tools, "wonder", now))],
			];
		},
	});
}

function openKnights(windows: Windows) {
	openHouse(windows, {
		title: text.knights, className: "ui-knights", find: world => world.status.houses.knights,
		draw(now, tools) {
			const { hired, needed, kind } = now, { population: { used, limit } } = tools.world.status;
			const room = used + needed * (tools.world.kind(kind)?.population ?? 1) <= limit;
			return [
				element("div", "ui-friends-top", tools.unit(kind), element("p", "", text.knightsText)),
				tools.places(hired, needed, who(hired)),
				element("div", "ui-foot", hired >= needed ? open(tools, "knights", text.callKnights, room ? null : texts.refusals.population) : hire(tools, "knights", now)),
			];
		},
	});
}

function openAllies(windows: Windows) {
	let chooses = false;
	openHouse(windows, {
		title: text.allies, className: "ui-allies", find: world => world.status.houses.allies,
		draw(now, tools) {
			const { resource, amount, each, hired, needed, ready } = now;
			if (!resource || chooses) {
				chooses = false;
				return [element("p", "ui-house-lead", text.alliesChoose), element("ul", "ui-grid", ...GOODS.map((one, i) =>
					element("li", "ui-house-card ui-goods", largeIcon(one, ""), tools.order(texts.resources[one], "goods", i))))];
			}
			const change = tools.choice(text.changeGoods, () => { chooses = true; });
			return [
				element("div", "ui-friends-top", element("p", "", text.alliesText), element("dl", "ui-paper",
					...ready === null ? [] : [element("dt", "", text.collectIn), element("dd", "", tools.until(ready))],
					element("dt", "", text.earns), element("dd", "", largeIcon(resource, texts.resources[resource]), ` ${texts.number(amount)}`))),
				tools.places(hired, needed, () => `+${texts.number(each)}`),
				element("div", "ui-foot", change, hire(tools, "allies", now), open(tools, "allies", text.collectNow, ready === null ? null : texts.refusals.notReady)),
			];
		},
	});
}

function openTable(windows: Windows) {
	openHouse(windows, {
		title: text.table, className: "ui-table", find: world => world.status.houses.table,
		draw(now, tools) {
			const { hired, needed, rewards, heroes, ready } = now;
			const steps = rewards.map(({ needed: least, reward }) => element("li", hired >= least ? "ui-here" : "",
				element("b", "", reward ? texts.number(reward.amount) : `1 ${text.hero}`), reward ? largeIcon(reward.resource, texts.rewards[reward.resource]) : tools.unit(heroes[0]!),
				element("small", "", texts.accepts(texts.number(least)))));
			const reason = ready !== null || hired < (rewards[0]?.needed ?? 0) ? texts.refusals.notReady : null;
			return [
				element("div", "ui-friends-top", element("p", "", text.tableText), element("div", "", element("p", "", text.tableRewards), element("ol", "ui-prizes", ...steps)),
					...ready === null ? [] : [element("dl", "ui-paper", element("dt", "", text.collectIn), element("dd", "", tools.until(ready)))]),
				tools.places(hired, needed, who(hired)),
				element("div", "ui-foot", hire(tools, "table", now), open(tools, "table", text.getReward, reason)),
			];
		},
	});
}

export function openFriends(windows: Windows, name: Name) {
	({ recruits: openRecruits, wonder: openWonder, knights: openKnights, allies: openAllies, table: openTable })[name](windows);
}
