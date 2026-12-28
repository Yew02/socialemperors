// The spellbook: the book in the corner with the spells to cast (PopupMagic of the original), the window where they are learned
// (PopupWizardry) and the one where mana is bought.
import { block, button, element, order, setText } from "./dom.ts";
import { icon } from "./icons.ts";
import { texts } from "./texts.ts";
import { tooExpensive } from "./windows.ts";
import type { Windows } from "./windows.ts";
import type { Price, Spell, SpellRank, World } from "../game/types.ts";

const PER_PAGE = 6, IN_REACH = 3;	// spells in the window, and around the small book
const MARQUEE_MS = 1800;
const COLORS: Readonly<Record<number, string>> = {	// MagicCastMarquee
	2: "#e03020", 3: "#9a6234", 4: "#28c8dc", 5: "#4cb42c", 6: "#8a8a8a", 7: "#7a4a24", 8: "#d030c8", 9: "#2f6fe0", 10: "#a0a8b0", 11: "#e8c000",
};
type Resource = "gold" | "cash";

const usesOf = ({ status }: World, { id }: Spell): number | undefined => status.magic.learned[id];
const starsOf = (uses: number, ranks: readonly number[]) => 1 + ranks.filter(needed => uses >= needed).length;

function describe(does: SpellRank): string {
	const { area, damage, burns, times, seconds, less, heals, healsMore, freezes, infects, life } = does, { number, spell } = texts, parts: string[] = [];
	if (area) parts.push(`${spell.area}: ${area}x${area}`);
	if (damage) parts.push(`${spell.damage}: ${number(damage)}${burns ? `+${number(burns)}` : ""}${times ? ` x${times}` : ""}`);
	if (freezes) parts.push(`${spell.freezes}: ${spell.seconds(freezes)}`);
	if (heals) parts.push(`${spell.heals}: ${number(heals)}${healsMore ? `+${number(healsMore)}` : ""}`);
	if (life) parts.push(`${spell.life}: ${number(life)}`);
	if (seconds) parts.push(`${spell.lasts}: ${spell.seconds(seconds)}`);
	if (less) parts.push(`${spell.less}: ${less}%`);
	if (infects) parts.push(spell.infects(infects));
	return parts.join(" / ");
}

export function openBuyMana(windows: Windows) {
	const book = windows.world()?.spellbook;
	if (!book) return;
	windows.open({
		title: texts.manaBank,
		className: "ui-plated ui-mana-shop",
		content(signal) {
			const owned = element("span", "ui-mana");
			const rows = book.manaPrices.map(price => {
				const buy = order("ui-blue", signal, () => windows.dispatch({ type: "buyMana", resource: price.resource as Resource }), texts.buyNow);
				return { price, buy, row: element("p", "ui-mana-offer", icon(price.resource), element("strong", "", texts.number(price.amount)), element("span", "ui-mana-arrow", "➜"),
					element("span", "ui-mana", texts.number(book.manaAmount)), buy) };
			});
			return {
				nodes: [element("div", "ui-mana-body", windows.picture("mago_altar.png", "ui-mana-wizard"),
					element("div", "", element("p", "ui-mana-hint", texts.manaHint), ...rows.map(({ row }) => row), element("p", "ui-mana-hint", `${texts.manaPoints} `, owned)))],
				focus: rows[0]?.buy,
				update() {
					const world = windows.world();
					if (!world) return false;
					setText(owned, texts.number(world.status.magic.mana));
					for (const { price, buy } of rows) block(buy, world.status.readOnly ? texts.readOnly : tooExpensive(world, [price]));
				},
			};
		},
	});
}

export function openSpellbook(windows: Windows, first?: number) {
	const world = windows.world(), book = world?.spellbook;
	if (!book?.spells.length) return;
	const { spells, ranks } = book, pages = Math.ceil(spells.length / PER_PAGE);
	let chosen = spells.find(({ id }) => id === first) ?? spells[0]!, page = Math.floor(spells.indexOf(chosen) / PER_PAGE);
	const statusOf = (world: World, spell: Spell) => usesOf(world, spell) !== undefined ? "learned" : world.status.level < spell.level ? "locked" : "available";
	windows.open({
		title: texts.spellbook,
		className: "ui-spellbook",
		content(signal) {
			const mana = element("span", "ui-mana"), buyMana = button("ui-blue ui-buy-mana", signal, () => openBuyMana(windows), texts.buyMana);
			const list = element("ul", "ui-spells"), count = element("p", "ui-spell-page"), side = element("section", "ui-spell");
			side.setAttribute("aria-live", "polite");
			const turn = (by: number) => { page += by; showPage(); windows.update(); };
			const back = button("ui-arrow", signal, () => turn(-1)), next = button("ui-arrow ui-next", signal, () => turn(1));
			back.setAttribute("aria-label", texts.previous);
			next.setAttribute("aria-label", texts.next);

			let entries: { readonly spell: Spell; readonly row: HTMLButtonElement; readonly state: HTMLElement }[] = [];
			function showPage() {
				entries = spells.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map(spell => {
					const state = element("span", "ui-spell-state");
					const row = button("ui-spell-entry", signal, () => { chosen = spell; showSpell(); windows.update(); }, windows.picture(`${spell.image}.jpg`, "ui-spell-photo"),
						element("span", "ui-spell-lock", element("small", "", texts.unlockAt), element("b", "", String(spell.level))), element("span", "ui-spell-name", spell.name), state);
					return { spell, row, state };
				});
				list.replaceChildren(...entries.map(({ row }) => element("li", "", row)));
				setText(count, texts.page(page + 1, pages));
				back.disabled = page === 0;
				next.disabled = page === pages - 1;
			}

			let offers: { readonly price: Price; readonly buy: HTMLButtonElement; readonly early: HTMLElement }[] = [];
			const learn = element("div", "ui-spell-learn"), known = element("div", "ui-spell-known"), fill = element("i"), bar = element("div", "ui-spell-bar", fill), uses = element("small");
			let stars: HTMLElement[] = [];
			function showSpell() {
				const { id, name, text, image, does, level, prices } = chosen as (typeof spells)[number];
				offers = prices.map(price => ({
					price, early: element("span", "ui-spell-early", element("small", "", texts.unlockAt), element("b", "", String(level))),
					buy: order("ui-blue", signal, () => windows.dispatch({ type: "learnSpell", spell: id, resource: price.resource as Resource }), texts.buyNow),
				}));
				learn.replaceChildren(element("h3", "", texts.learnSpell), ...offers.map(({ price, buy, early }) =>
					element("p", "", element("span", "", `${texts.spellCost}:`), element("span", "", texts.number(price.amount)), icon(price.resource, texts.resources[price.resource]), early, buy)));
				stars = [0, ...ranks].map(needed => {
					const star = element("i");
					if (needed) star.dataset.tip = texts.spellUses(needed);
					return star;
				});
				known.replaceChildren(element("h3", "", texts.spellLearned), element("div", "ui-spell-stars", ...stars), bar, uses);
				const help = element("span", "ui-spell-help", "?");
				help.tabIndex = 0;
				help.dataset.tip = texts.spellHelp(ranks[0] ?? 0, ranks[1] ?? 0);
				side.replaceChildren(element("h3", "ui-spell-title", name), help, windows.picture(`prev_${image}.jpg`, "ui-spell-large"), element("p", "ui-spell-text", text),
					element("p", "ui-spell-cost", `${texts.manaCost}: `, element("b", "", String(chosen.mana)), element("span", "ui-mana")),
					element("ol", "ui-spell-ranks", ...does.map((rank, i) => element("li", "", element("span", "", "★".repeat(i + 1)), describe(rank) || texts.spell.once))),
					learn, known);
			}
			showPage();
			showSpell();
			return {
				nodes: [element("p", "ui-spell-mana", `${texts.manaPoints}:`), mana, buyMana, list, back, next, count, side],
				focus: entries[0]?.row,
				update() {
					const world = windows.world();
					if (!world) return false;
					const { status } = world;
					setText(mana, texts.number(status.magic.mana));
					buyMana.hidden = status.readOnly;
					for (const { spell, row, state } of entries) {
						const name = statusOf(world, spell);
						setText(state, texts.spellStates[name]);
						row.dataset.state = name;
						row.setAttribute("aria-pressed", String(spell === chosen));
					}
					const used = usesOf(world, chosen);
					learn.hidden = used !== undefined;
					known.hidden = used === undefined;
					for (const { price, buy, early } of offers) {
						early.hidden = price.resource === "cash" || status.level >= chosen.level;
						buy.hidden = !early.hidden;
						block(buy, status.readOnly ? texts.readOnly : tooExpensive(world, [price]));
					}
					if (used === undefined) return;
					const reached = starsOf(used, ranks), from = ranks[reached - 2] ?? 0, to = ranks[reached - 1];
					stars.forEach((star, i) => star.classList.toggle("ui-on", i < reached));
					fill.style.width = `${to === undefined ? 100 : (used - from) / (to - from) * 100}%`;
					setText(uses, to === undefined ? texts.spellUses(used) : `${used} / ${to}`);
				},
			};
		},
	});
}

/** The book in the corner. */
export function createMagic(windows: Windows, signal: AbortSignal) {
	let isOpen = false, from = 0;	// the first spell that is shown
	const spells = element("div", "ui-cast-spells"), hint = element("p", "ui-cast-hint");
	const book = button("ui-cast-book", signal, () => {
		const world = windows.world();
		if (world?.tool === "magic") windows.dispatch({ type: "tool", tool: "select" });
		else isOpen = !isOpen;
		update();
	});
	const orb = button("ui-mana ui-cast-mana", signal, () => openBuyMana(windows));
	const turn = (by: number) => { from += by; update(); };
	const back = button("ui-arrow", signal, () => turn(-1)), next = button("ui-arrow ui-next", signal, () => turn(1));
	back.setAttribute("aria-label", texts.previous);
	next.setAttribute("aria-label", texts.next);
	const box = element("section", "ui-cast", spells, back, next, hint, book, button("ui-blue ui-cast-open", signal, () => openSpellbook(windows), texts.openBook), orb);
	box.setAttribute("aria-label", texts.spellbook);
	box.hidden = true;
	const marquee = element("div", "ui-marquee");
	marquee.setAttribute("role", "status");
	let timer: ReturnType<typeof setTimeout> | undefined, shown = "";

	function choose(spell: Spell) {
		const world = windows.world();
		if (!world) return;
		if (world.status.magic.mana < spell.mana) return openBuyMana(windows);
		isOpen = false;
		windows.dispatch({ type: "prepareSpell", spell: spell.id });
		update();
	}

	function update() {
		const world = windows.world();
		box.hidden = !world || world.status.readOnly || !world.spellbook.spells.length;
		if (!world || box.hidden) return;
		const casting = world.tool === "magic", { mana } = world.status.magic;
		const learned = world.spellbook.spells.filter(spell => usesOf(world, spell) !== undefined);
		from = Math.max(0, Math.min(from, learned.length - IN_REACH));
		const list = isOpen && !casting ? learned.slice(from, from + IN_REACH) : [];
		box.classList.toggle("ui-open", isOpen || casting);
		book.setAttribute("aria-label", casting ? texts.cancelSpell : texts.castSpell);
		book.setAttribute("aria-expanded", String(isOpen && !casting));
		setText(hint, casting ? texts.cancelSpell : !isOpen ? "" : learned.length ? texts.selectSpell : texts.noSpells);
		back.hidden = next.hidden = !isOpen || casting || learned.length <= IN_REACH;
		back.disabled = from === 0;
		next.disabled = from >= learned.length - IN_REACH;
		setText(orb, texts.number(mana));
		orb.setAttribute("aria-label", `${texts.manaPoints}: ${texts.number(mana)}`);
		orb.dataset.tip = `${texts.manaPoints}: ${texts.number(mana)}`;
		const key = list.map(({ id, mana: cost }) => `${id} ${mana >= cost}`).join();
		if (key === shown) return;
		shown = key;
		spells.replaceChildren(...list.map(spell => {
			const one = button("ui-cast-spell", signal, () => choose(spell), windows.picture(`${spell.image}.jpg`, ""), element("span", "ui-mana", String(spell.mana)));
			one.setAttribute("aria-label", `${spell.name}, ${texts.manaCost}: ${spell.mana}`);
			one.dataset.tip = spell.name;
			one.classList.toggle("ui-poor", mana < spell.mana);
			return one;
		}));
	}
	return {
		box, marquee, update,
		cast({ id, name }: Spell) {
			clearTimeout(timer);
			const words = element("strong", "", name);
			words.style.setProperty("--spell", COLORS[id] ?? "#7040c0");
			marquee.replaceChildren(words);
			timer = setTimeout(() => marquee.replaceChildren(), MARQUEE_MS);
		},
		stop() {
			clearTimeout(timer);
			marquee.replaceChildren();
			isOpen = false;
			from = 0;
			update();
		},
	};
}
