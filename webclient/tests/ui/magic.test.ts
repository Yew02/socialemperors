// @vitest-environment jsdom
// The spellbook and the book in the corner.
import { expect, test } from "vitest";
import type { Status } from "../../src/game/types.ts";
import { fakeWorld, setup } from "./fakeWorld.ts";

const spell = (id: number, level: number) => ({
	id, name: `Spell ${id}`, text: `Text ${id}`, image: `magic_${id}`, mana: 5, level, prices: [{ resource: "gold", amount: 1000 }, { resource: "cash", amount: 3 }] as const, summons: [],
	does: [{ area: 5, damage: 150 }, { area: 7, damage: 200 }, { area: 9, damage: 250 }],
});
function open(magic: Status["magic"], level = 12) {
	const t = setup(), world = fakeWorld({ magic, level });
	world.spellbook = { spells: [2, 3, 4, 5, 6, 7, 8].map((id, i) => spell(id, 10 + i)), ranks: [25, 50], manaPrices: [{ resource: "gold", amount: 20000 }, { resource: "cash", amount: 1 }], manaAmount: 5 };
	t.ui.attach(world);
	return { ...t, world };
}

test("the window shows what can be learned", () => {
	const t = open({ mana: 0, learned: { 3: 30 } });
	t.button(".ui-cast", "Open Book")!.click();
	const states = () => [...t.parent.querySelectorAll<HTMLElement>(".ui-spell-entry")].map(one => one.dataset.state);
	expect(states()).toEqual(["available", "learned", "available", "locked", "locked", "locked"]);
	expect(t.text(".ui-spell-page")).toBe("page 1 / 2");
	expect(t.text(".ui-spell-ranks")).toContain("Area: 5x5 / Damage: 150");
	t.buttons(".ui-spell-learn")[1]!.click();
	expect(t.actions()).toEqual([{ type: "learnSpell", spell: 2, resource: "cash" }]);
	t.buttons(".ui-spells")[3]!.click();
	expect(t.buttons(".ui-spell-learn")).toHaveLength(1);	// only with cash before the level
	t.buttons(".ui-spells")[1]!.click();
	expect(t.text(".ui-spell-learn")).toBeNull();
	expect(t.parent.querySelectorAll(".ui-spell-stars .ui-on")).toHaveLength(2);
	expect(t.text(".ui-spell-known small")).toBe("30 / 50");
	t.parent.querySelector<HTMLElement>(".ui-spellbook .ui-next")!.click();
	expect(states()).toEqual(["locked"]);
});

test("a spell is chosen in the corner", () => {
	const t = open({ mana: 5, learned: { 2: 0, 3: 0, 4: 0, 5: 0 } }), book = t.find(".ui-cast-book")!;
	expect(t.buttons(".ui-cast-spells")).toHaveLength(0);
	book.click();
	expect(t.buttons(".ui-cast-spells").map(one => one.dataset.tip)).toEqual(["Spell 2", "Spell 3", "Spell 4"]);
	t.find(".ui-cast .ui-next")!.click();
	t.buttons(".ui-cast-spells")[2]!.click();
	expect(t.actions()).toEqual([{ type: "prepareSpell", spell: 5 }]);
	t.world.tool = "magic";
	t.world.emit({ type: "tool" });
	expect(t.text(".ui-cast-hint")).toBe("Cancel casting");
	book.click();
	expect(t.actions().at(-1)).toEqual({ type: "tool", tool: "select" });
	t.world.emit({ type: "cast", spell: t.world.spellbook.spells[0]!, x: 1, y: 1 });
	expect(t.text(".ui-marquee")).toBe("Spell 2");
});

test("without mana it is offered", () => {
	const t = open({ mana: 4, learned: { 2: 0 } });
	t.find(".ui-cast-book")!.click();
	t.buttons(".ui-cast-spells")[0]!.click();
	expect(t.find(".ui-mana-shop")).not.toBeNull();
	t.buttons(".ui-mana-offer")[1]!.click();
	expect(t.actions()).toEqual([{ type: "buyMana", resource: "cash" }]);
});

test("nothing of it can be used in a village that is only shown", () => {
	const t = setup(), world = fakeWorld({ readOnly: true });
	t.ui.attach(world);
	expect(t.visible(t.find(".ui-cast"))).toBe(false);
});
