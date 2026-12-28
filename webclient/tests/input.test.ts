import { expect, test } from "vitest";
import type { Action, Kind, Placement, Scene, Thing, Tool } from "../src/game/types.ts";
import { createPointerHandler, keyAction } from "../src/input.ts";

const kind = (unit: boolean, more: Partial<Kind> = {}): Kind => ({
	id: unit ? 1 : 10, name: "", image: "", unit, width: 1, height: 1, orientations: 1, velocity: 0, life: 1, attack: 0, sell: null, collect: null,
	defense: 0, range: 1, interval: 1, fights: null, siege: false, freezes: 0, population: 1, boss: false, summons: [], projectile: null,
	accepts: null, trains: null, upgrade: null, worker: false, animal: false, home: false, harvest: false, window: null, ...more,
});
const thing = (id: number, ofKind: Kind, more: Partial<Thing> = {}): Thing => ({
	id, kind: ofKind, enemy: false, life: ofKind.life, x: 0, y: 0, orientation: 0, direction: 0, mirrored: false, animation: 0, lift: 0, ailments: [], skills: null, summoned: false, copy: false, hidden: false, size: 1, recharging: false, ready: null, activity: null, own: true, ...more,
});

const UNIT = 1, HOUSE = 2, READY = 3, READY_NOW = 4, NOT_READY = 5, GONE = 99;
const WORKER = 6, ENEMY_WORKER = 7, MINE = 8, BARRACKS = 9, ENEMY_MINE = 10, TREE = 11, READY_TREE = 12;
const UNIT_2 = 13, ENEMY_UNIT = 14, SHEEP = 15, WILD_SHEEP = 16, RANCH = 17, READY_UNIT = 18;
const THINGS = [
	thing(UNIT, kind(true)), thing(HOUSE, kind(false)),
	thing(READY, kind(false), { ready: 50 }), thing(READY_NOW, kind(false), { ready: 100 }), thing(NOT_READY, kind(false), { ready: 101 }),
	thing(WORKER, kind(true, { id: 2, worker: true })), thing(ENEMY_WORKER, kind(true, { id: 2, worker: true }), { own: false }),
	thing(MINE, kind(false, { accepts: "workers" })), thing(BARRACKS, kind(false, { accepts: "units" })),
	thing(ENEMY_MINE, kind(false, { accepts: "workers" }), { own: false }),
	thing(TREE, kind(false, { harvest: true }), { own: false }), thing(READY_TREE, kind(false, { harvest: true }), { own: false, ready: 50 }),
	thing(UNIT_2, kind(true)), thing(ENEMY_UNIT, kind(true), { own: false }),
	thing(SHEEP, kind(true, { id: 3, animal: true })), thing(WILD_SHEEP, kind(true, { id: 3, animal: true }), { own: false }),
	thing(RANCH, kind(false, { id: 4, accepts: [3] })), thing(READY_UNIT, kind(true, { id: 5 }), { ready: 50 }),
];
const PLACEMENT: Placement = { kind: kind(false), thing: null, stored: false, x: 4, y: 5, orientation: 0, allowed: true, waiting: false };
const NONE = { shift: false, ctrl: false }, SHIFT = { shift: true, ctrl: false }, CTRL = { shift: false, ctrl: true };

function setup({ selection = [], placement = null, tool = "select" }: { selection?: number[]; placement?: Placement | null; tool?: Tool } = {}) {
	const actions: Action[] = [];
	const world = {
		things: new Map(THINGS.map(one => [one.id, one])),
		selection: new Set(selection),
		placement,
		tool,
		scene: null as Scene | null,
		helpable: null as ReadonlySet<number> | null,
		time: () => 100,
		dispatch: (action: Action) => { actions.push(action); },
	};
	const clock = { now: 0 };	// ms
	const cursors: string[] = [];
	return { world, actions, clock, cursors, handler: createPointerHandler(world, () => clock.now, cursor => { cursors.push(cursor); }) };
}
const at = (id: number | null) => ({ x: 7, y: 8, thing: id });
const WALK = { type: "walk", x: 7, y: 8 };

// ---- click ----

test("a click places and confirms, whatever is there", () => {
	for (const id of [null, UNIT, READY]) {
		const { handler, actions } = setup({ placement: PLACEMENT, selection: [UNIT] });
		handler.click(at(id), NONE);
		expect(actions).toEqual([{ type: "place", x: 7, y: 8 }, { type: "confirm" }]);
	}
});

test.each([[[], false], [[HOUSE], false], [[GONE], false], [[UNIT], true], [[HOUSE, UNIT], true]])("a click on the ground with %j selected", (selection, walks) => {
	for (const id of [null, GONE]) {	// a thing that was just removed is ground
		const { handler, actions } = setup({ selection });
		handler.click(at(id), NONE);
		expect(actions).toEqual([walks ? WALK : { type: "select", ids: [] }]);
	}
});

test.each([READY, READY_NOW])("a click collects what is ready (%i)", id => {
	const { handler, actions } = setup({ selection: [UNIT] });
	handler.click(at(id), NONE);
	expect(actions).toEqual([{ type: "collect", id }]);
});

test.each([UNIT, HOUSE, NOT_READY])("a click selects what is not ready (%i)", id => {
	const { handler, actions } = setup({ selection: [UNIT] });
	handler.click(at(id), NONE);
	expect(actions).toEqual([{ type: "select", ids: [id], add: false }]);
});

test.each([SHIFT, CTRL])("%j adds to the selection, also what is ready", modifiers => {
	const { handler, actions } = setup();
	handler.click(at(READY), modifiers);
	handler.click(at(UNIT), modifiers);
	expect(actions).toEqual([{ type: "select", ids: [READY], add: true }, { type: "select", ids: [UNIT], add: true }]);
});

test.each<[string, number, number[], boolean]>([
	["a worker works", MINE, [WORKER], true],
	["one worker is enough", MINE, [HOUSE, UNIT, WORKER], true],
	["other units do not work", MINE, [UNIT], false],
	["workers of others do not work", MINE, [ENEMY_WORKER], false],
	["nobody is selected", MINE, [], false],
	["the selected one is gone", MINE, [GONE], false],
	["any unit can be stored", BARRACKS, [UNIT], true],
	["a building can not be stored", BARRACKS, [HOUSE], false],
	["units of others can not be stored", BARRACKS, [ENEMY_WORKER], false],
	["buildings of others are closed", ENEMY_MINE, [WORKER], false],
	["trees belong to nobody", TREE, [WORKER], true],
	["only workers harvest", TREE, [UNIT], false],
	["nothing to do in a house", HOUSE, [WORKER], false],
	["sheep go to their ranch", RANCH, [UNIT, SHEEP], true],
	["others do not", RANCH, [UNIT, WORKER], false],
	["wild sheep neither", RANCH, [WILD_SHEEP], false],
])("enter: %s", (_, id, selection, enters) => {
	const { handler, actions } = setup({ selection });
	handler.click(at(id), NONE);
	expect(actions).toEqual([enters ? { type: "enter", id } : { type: "select", ids: [id], add: false }]);
});

test("collecting is more important than entering, shift and ctrl always select", () => {
	const { handler, actions } = setup({ selection: [WORKER] });
	handler.click(at(READY_TREE), NONE);
	handler.click(at(MINE), SHIFT);
	handler.click(at(TREE), CTRL);
	expect(actions).toEqual([{ type: "collect", id: READY_TREE }, { type: "select", ids: [MINE], add: true }, { type: "select", ids: [TREE], add: true }]);
});

test.each<[string, number, number[], boolean]>([
	["with a unit", WILD_SHEEP, [HOUSE, UNIT], true],
	["not without one", WILD_SHEEP, [HOUSE], false],
	["not with the unit of somebody else", WILD_SHEEP, [ENEMY_UNIT], false],
	["not one that is own already", SHEEP, [UNIT], false],
	["enemies are no animals", ENEMY_UNIT, [UNIT], false],
])("capture: %s", (_, id, selection, captures) => {
	const { handler, actions } = setup({ selection });
	handler.click(at(id), NONE);
	expect(actions).toEqual([captures ? { type: "capture", id } : { type: "select", ids: [id], add: false }]);
});

test("shift and ctrl select an animal", () => {
	const { handler, actions } = setup({ selection: [UNIT] });
	handler.click(at(WILD_SHEEP), SHIFT);
	handler.click(at(WILD_SHEEP), CTRL);
	expect(actions).toEqual(Array(2).fill({ type: "select", ids: [WILD_SHEEP], add: true }));
});

// ---- double click ----

const ALL_UNITS = [{ type: "select", ids: [UNIT, UNIT_2] }, { type: "did", watch: "doubleClick" }];
const one = (id: number, add = false) => ({ type: "select", ids: [id], add });

test("a double click selects all own units of the kind", () => {
	const { handler, actions, clock } = setup();
	handler.click(at(UNIT), NONE);
	clock.now = 399;
	handler.click(at(UNIT), NONE);
	expect(actions).toEqual([one(UNIT), ...ALL_UNITS]);
});

test("two slow clicks are not a double click", () => {
	const { handler, actions, clock } = setup();
	handler.click(at(UNIT), NONE);
	clock.now = 400;
	handler.click(at(UNIT), NONE);
	expect(actions).toEqual([one(UNIT), one(UNIT)]);
});

test("clicks on different things are not a double click, also of the same kind", () => {
	for (const between of [UNIT_2, null, GONE]) {
		const { handler, actions } = setup();
		for (const id of [UNIT, between, UNIT]) handler.click(at(id), NONE);
		expect(actions).toEqual([one(UNIT), between === UNIT_2 ? one(UNIT_2) : { type: "select", ids: [] }, one(UNIT)]);
	}
});

test("a double click only works for own units, without shift and ctrl", () => {
	for (const [id, modifiers] of [[HOUSE, NONE], [ENEMY_UNIT, NONE], [UNIT, SHIFT], [UNIT, CTRL]] as const) {
		const { handler, actions } = setup();
		handler.click(at(id), modifiers);
		handler.click(at(id), modifiers);
		expect(actions).toEqual(Array(2).fill(one(id, modifiers !== NONE)));
	}
});

test("the second click of a double click does not collect", () => {
	const { handler, actions } = setup();
	handler.click(at(READY_UNIT), NONE);
	handler.click(at(READY_UNIT), NONE);
	expect(actions).toEqual([{ type: "collect", id: READY_UNIT }, { type: "select", ids: [READY_UNIT] }, { type: "did", watch: "doubleClick" }]);
});

test("works with the clock of the browser", () => {
	const { world, actions } = setup();
	const handler = createPointerHandler(world);
	handler.click(at(UNIT), NONE);
	handler.click(at(UNIT), NONE);
	expect(actions).toEqual([one(UNIT), ...ALL_UNITS]);
});

// ---- box, hover, alternate ----

test("a box selects, ctrl adds, shift is needed for the box itself", () => {
	const { handler, actions } = setup();
	handler.box([UNIT], SHIFT);
	handler.box([UNIT], { shift: true, ctrl: true });
	const did = { type: "did", watch: "box" };
	expect(actions).toEqual([one(UNIT), did, one(UNIT, true), did]);
});

test("an empty box selects nothing and does not count", () => {
	const { handler, actions } = setup();
	handler.box([], SHIFT);
	expect(actions).toEqual([{ type: "select", ids: [], add: false }]);
});

test("a box does nothing while placing", () => {
	const { handler, actions } = setup({ placement: PLACEMENT });
	handler.box([UNIT], SHIFT);
	expect(actions).toEqual([]);
});

test("touching what an enemy left picks it up", () => {
	const { handler, actions, world } = setup({ selection: [UNIT] });
	handler.hover({ x: 4, y: 5, thing: null, drop: 8 });
	expect(actions).toEqual([{ type: "pickUp", id: 8 }]);
	handler.click({ x: 4, y: 5, thing: null, drop: 9 }, NONE);	// nobody walks there
	expect(actions).toEqual([{ type: "pickUp", id: 8 }, { type: "pickUp", id: 9 }]);
	world.scene = {} as Scene;
	handler.hover({ x: 4, y: 5, thing: null, drop: 8 });
	expect(actions.length).toBe(2);
});

test("hover moves the placement, but only to another tile", () => {
	const { handler, actions } = setup({ placement: PLACEMENT });
	handler.hover({ x: 4, y: 5, thing: null });
	expect(actions).toEqual([]);
	handler.hover({ x: 4, y: 6, thing: null });
	handler.hover({ x: 3, y: 5, thing: HOUSE });
	expect(actions).toEqual([{ type: "place", x: 4, y: 6 }, { type: "place", x: 3, y: 5 }]);
});

test("hover does nothing without a placement", () => {
	const { handler, actions } = setup({ selection: [UNIT] });
	handler.hover(at(HOUSE));
	expect(actions).toEqual([]);
});

test("the other button cancels, walks or does nothing", () => {
	for (const [options, expected] of [
		[{ placement: PLACEMENT, selection: [UNIT] }, [{ type: "cancel" }]],
		[{ selection: [UNIT] }, [WALK]],
		[{ selection: [HOUSE] }, []],
		[{}, []],
	] as const) {
		const { handler, actions } = setup({ ...options, selection: [...("selection" in options ? options.selection : [])] });
		handler.alternate(at(HOUSE), NONE);
		expect(actions).toEqual(expected);
	}
});

// ---- keys ----

test("keys", () => {
	const placing = setup({ placement: PLACEMENT }), idle = setup({ selection: [UNIT] });
	expect(keyAction("Escape", placing.world)).toEqual({ type: "cancel" });
	expect(keyAction("Escape", idle.world)).toEqual({ type: "select", ids: [] });
	for (const key of ["r", "R"]) {
		expect(keyAction(key, placing.world)).toEqual({ type: "rotate" });
		expect(keyAction(key, idle.world)).toBeNull();
	}
	expect(keyAction("x", placing.world)).toBeNull();
	expect([...placing.actions, ...idle.actions]).toEqual([]);	// keyAction only says what to do
});

test("a click between the fences of a building is a click on it", () => {
	const RANCH_4 = thing(30, kind(false, { id: 4, accepts: [3], width: 4, height: 4 }), { x: 8, y: 9 });
	for (const [x, y, inside] of [[8, 9, true], [5, 6, true], [4, 6, false], [5, 5, false], [9, 9, false]] as const) {
		const { world, actions, handler } = setup();
		world.things.set(30, RANCH_4);
		handler.click({ x, y, thing: null }, NONE);
		expect(actions).toEqual([{ type: "select", ids: inside ? [30] : [], ...(inside && { add: false }) }]);
	}
});

// ---- tools ----

const SELECT = { type: "tool", tool: "select" };

test("the hand collects what the mouse touches or clicks, nothing else", () => {
	const { handler, actions, cursors } = setup({ tool: "collect" });
	for (const id of [READY, HOUSE, NOT_READY, null]) handler.hover(at(id));
	handler.click(at(READY_NOW), NONE);
	handler.click(at(UNIT), NONE);
	expect(actions).toEqual([{ type: "collect", id: READY }, { type: "collect", id: READY_NOW }]);
	expect(cursors).toEqual(Array(4).fill("collect"));
});

test("the cross asks before anything is sold", () => {
	const { handler, actions } = setup({ tool: "remove" });
	for (const id of [READY, UNIT, null]) handler.click(at(id), NONE);
	expect(actions).toEqual([{ type: "askToSell", id: READY }, { type: "askToSell", id: UNIT }]);
});

test("the square tool is for one box or click", () => {
	const box = setup({ tool: "box" }), click = setup({ tool: "box" });
	box.handler.box([UNIT], NONE);
	expect(box.actions.slice(0, 2)).toEqual([SELECT, one(UNIT)]);
	click.handler.click(at(UNIT), NONE);
	expect(click.actions).toEqual([SELECT, one(UNIT)]);
});

test("escape and the other button put a tool away, space takes the square", () => {
	const { world, handler, actions } = setup({ tool: "remove", selection: [UNIT] }), idle = setup(), box = setup({ tool: "box" });
	expect(keyAction("Escape", world)).toEqual(SELECT);
	handler.alternate(at(null), NONE);
	expect(actions).toEqual([SELECT]);
	expect(keyAction(" ", idle.world)).toEqual({ type: "tool", tool: "box" });
	expect(keyAction(" ", box.world)).toEqual(SELECT);
	expect(keyAction(" ", setup({ placement: PLACEMENT }).world)).toBeNull();
});

test("the other button does the same with a thing as a click", () => {
	for (const [unit, id, type] of [[WORKER, MINE, "enter"], [UNIT, WILD_SHEEP, "capture"], [SHEEP, RANCH, "enter"]] as const) {
		const { handler, actions } = setup({ selection: [unit] });
		handler.alternate(at(id), NONE);
		expect(actions).toEqual([{ type, id }]);
	}
});

test.each<[number, number | null, string]>([
	[UNIT, WILD_SHEEP, "catch"], [WORKER, MINE, "enter"], [WORKER, TREE, "pick"], [UNIT, TREE, ""], [UNIT, HOUSE, ""], [UNIT, null, ""], [WORKER, READY_TREE, ""],
])("the picture of the mouse with %i selected over %j", (unit, id, cursor) => {
	const { handler, cursors } = setup({ selection: [unit] });
	handler.refresh();	// the mouse was not there yet
	handler.hover(at(id));
	expect(cursors).toEqual([cursor]);
});

// ---- fights ----

const KNIGHT = 30, HEALER = 31, TROLL = 32, ENEMY_TOWER = 33, HURT = 34, HURT_MINE = 35, HURT_ENEMY = 36, BUSY = 37, HURT_TREE = 38;
const FIGHTERS = [
	thing(KNIGHT, kind(true, { id: 30, attack: 5, fights: "seeker" })), thing(HEALER, kind(true, { id: 31, attack: 5, fights: "healer" })),
	thing(TROLL, kind(true, { id: 32 }), { own: false, enemy: true }), thing(ENEMY_TOWER, kind(false, { id: 33 }), { own: false, enemy: true }),
	thing(HURT, kind(false, { life: 10 }), { life: 4 }), thing(HURT_MINE, kind(false, { life: 10, accepts: "workers" }), { life: 4 }),
	thing(HURT_ENEMY, kind(false, { life: 10 }), { life: 4, own: false, enemy: true }),
	thing(BUSY, kind(false, { life: 10 }), { life: 4, own: false, activity: { inside: [], capacity: 0, hours: null, amount: null, started: null, helpers: null, training: null, mix: null, result: null } }),
	thing(HURT_TREE, kind(false, { life: 10, harvest: true }), { life: 4, own: false }),
];
function battle(selection: number[]) {
	const result = setup({ selection });
	for (const one of FIGHTERS) result.world.things.set(one.id, one);
	return result;
}

test.each<[string, number[], number, Action["type"], string]>([
	["fighters attack an enemy", [KNIGHT], TROLL, "attack", "attack"],
	["one of several is enough", [HEALER, HOUSE, KNIGHT], ENEMY_TOWER, "attack", "attack"],
	["healers do not attack", [HEALER], TROLL, "select", ""],
	["units without an attack do not", [UNIT], TROLL, "select", ""],
	["nobody is selected", [], TROLL, "select", ""],
	["villagers repair", [WORKER], HURT, "repair", "repair"],
	["repairing comes before going inside", [WORKER], HURT_MINE, "repair", "repair"],
	["villagers go into what is not hurt", [WORKER], MINE, "enter", "enter"],
	["a building where somebody is trained", [WORKER], BUSY, "repair", "repair"],
	["knights do not repair", [KNIGHT], HURT, "select", ""],
	["nobody repairs for the enemy", [WORKER], HURT_ENEMY, "select", ""],
	["trees are not repaired", [WORKER], HURT_TREE, "enter", "pick"],
])("%s", (_, selection, target, type, cursor) => {
	const { handler, actions, cursors } = battle(selection);
	handler.hover(at(target));
	expect(cursors.at(-1)).toBe(cursor);
	handler.click(at(target), NONE);
	expect(actions).toEqual([type === "select" ? { type, ids: [target], add: false } : { type, id: target }]);
	if (type === "select") return;
	handler.alternate(at(target), NONE);
	expect(actions.at(-1)).toEqual({ type, id: target });
});

test("a box does not select enemies", () => {
	const { handler, actions } = battle([]);
	handler.box([TROLL, KNIGHT, ENEMY_TOWER], NONE);
	expect(actions).toEqual([{ type: "select", ids: [KNIGHT], add: false }, { type: "did", watch: "box" }]);
	actions.length = 0;
	handler.box([TROLL], NONE);
	expect(actions).toEqual([{ type: "select", ids: [], add: false }]);
});

test("a treasure is collected, even with fighters selected", () => {
	const { handler, actions, world } = battle([KNIGHT]);
	world.things.set(40, thing(40, kind(false), { own: false, ready: 0 }));
	handler.click(at(40), NONE);
	expect(actions).toEqual([{ type: "collect", id: 40 }]);
});

test("the mouse changes when the thing under it is repaired", () => {
	const { handler, cursors, world } = battle([WORKER]);
	handler.hover(at(HURT));
	world.things.set(HURT, thing(HURT, kind(false, { life: 10 })));
	handler.changed(HOUSE);
	expect(cursors).toEqual(["repair"]);
	handler.changed(HURT);
	expect(cursors).toEqual(["repair", ""]);
});

test("nothing can be done with the mouse while the camera shows something", () => {
	const { handler, actions, cursors, world } = battle([KNIGHT]);
	world.scene = { x: 1, y: 1, thing: FIGHTERS[0]!, says: null, arrive: 1, delay: 1, fade: 1, leave: 4, end: 6 };
	for (const id of [null, TROLL, READY, HOUSE]) {
		handler.hover(at(id));
		handler.click(at(id), NONE);
		handler.alternate(at(id), NONE);
	}
	handler.box([KNIGHT], NONE);
	world.placement = PLACEMENT;
	handler.hover(at(null));
	handler.click(at(null), NONE);
	expect(actions).toEqual([]);
	expect(new Set(cursors)).toEqual(new Set([""]));
	world.scene = world.placement = null;
	handler.click(at(TROLL), NONE);
	expect(actions).toEqual([{ type: "attack", id: TROLL }]);
});

test("in the village of a neighbor a click only helps", () => {
	const { world, actions, cursors, handler } = setup();
	world.helpable = new Set([HOUSE]);
	handler.hover(at(HOUSE));
	handler.hover(at(MINE));
	expect(cursors).toEqual(["assist", ""]);
	for (const id of [HOUSE, MINE, UNIT, null]) handler.click(at(id), NONE);
	handler.alternate(at(TREE), NONE);
	handler.box([UNIT], NONE);
	expect(actions).toEqual([{ type: "assist", id: HOUSE }]);
});
