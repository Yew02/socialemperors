// The rules of what can be seen of a fight.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { fireStage, numberColor, numberText, showsLife } from "../../src/render/damage.ts";
import { pictureName, PICTURES } from "../../src/render/effects.ts";
import { canFall, visibility } from "../../src/render/fallen.ts";
import { curveHeight, flightAt } from "../../src/render/projectiles.ts";
import { barPart, cameraPart, thingAlpha } from "../../src/render/scene.ts";
import { LOOKS } from "../../src/render/sights.ts";
import { signOf } from "../../src/render/signs.ts";
import { makeKind } from "./fixtures.ts";
import { ThingView } from "../../src/render/thingView.ts";
import type { PixiAnimation, PixiAtlas } from "../../src/render/thingView.ts";

test("something flies in a curve and points where it goes", () => {
	const flight = { x0: 0, y0: 0, x1: 100, y1: 0, height: 30 };
	expect({ ...flightAt(flight, 0) }).toMatchObject({ x: 0, y: 0 });
	expect(flightAt(flight, 0).rotation).toBeLessThan(Math.PI / 2);	// up and right
	expect(flightAt(flight, 0.5)).toMatchObject({ x: 50, y: -30 });
	expect(flightAt(flight, 0.5).rotation).toBeCloseTo(Math.PI / 2);	// the pictures point up
	expect(flightAt(flight, 1).x).toBe(100);
	expect(flightAt(flight, 1).y).toBeCloseTo(0);
	expect(flightAt(flight, 1).rotation).toBeGreaterThan(Math.PI / 2);
	expect(flightAt({ x0: 0, y0: 0, x1: -10, y1: 0, height: 0 }, 0.5).rotation).toBeCloseTo(Math.PI * 1.5);
});

test("the height of the curve", () => {
	expect(curveHeight("arrow", 0.5)).toBeCloseTo(15 * 4 * 0.3);
	expect(curveHeight("boulder", 0.5)).toBeCloseTo(60);
	expect(curveHeight("solar", 1)).toBe(0);
	expect(curveHeight("somethingNew", 1)).toBeCloseTo(24);
});

test("names of projectiles", () => {
	expect(["arrow", "p.rock", "p.unheard", "toString"].map(pictureName)).toEqual(["arrow", "rock", "arrow", "arrow"]);
	for (const [name, { frames }] of Object.entries(PICTURES)) expect(frames.length, name).toBeGreaterThan(0);
	for (const name of ["fire1", "fire2", "fire3", "fire4"]) expect(PICTURES[name]!.frames.length).toBeGreaterThan(1);
});

test("every special attack and ailment has a picture", () => {
	for (const name of [...Object.values(LOOKS).map(look => look!.picture), "burning", "poisoned", "electrified"]) expect(PICTURES[name], name).toBeDefined();
});

test("everything that the special attacks throw has a picture", () => {
	const text = ["skills", "autos"].map(name => readFileSync(new URL(`../../src/game/original/${name}.json`, import.meta.url), "utf8")).join();
	const names = new Set([...text.matchAll(/"(?:shoot|beams)":"(\w+)"/g)].map(([, name]) => name!));
	expect(names.size).toBeGreaterThan(30);
	expect([...names].filter(name => !PICTURES[name])).toEqual([]);
});

test("who is thrown is higher, but not behind others", () => {
	const thing = { kind: makeKind({ unit: true }), x: 4, y: 6, orientation: 0, direction: 0 as const, mirrored: false, animation: 0, lift: 0 };
	const view = new ThingView(thing, {} as PixiAtlas);
	expect([view.move(), view.move()]).toEqual([true, false]);
	const { x, y } = view;
	thing.lift = 100;
	expect([view.move(), view.x, view.y]).toEqual([true, x, y - 100]);
});

test("whose life is shown", () => {
	const kind = makeKind({ life: 100 }), thing = { kind, life: 100, own: true, enemy: false, activity: null };
	expect(showsLife(thing, false)).toBe(false);
	expect(showsLife(thing, true)).toBe(true);
	expect(showsLife({ ...thing, life: 99 }, false)).toBe(true);
	expect(showsLife({ ...thing, own: false }, true)).toBe(false);
	expect(showsLife({ ...thing, own: false, enemy: true }, true)).toBe(true);
	expect(showsLife({ ...thing, kind: makeKind({ life: 0 }), life: 0 }, true)).toBe(false);
	expect(showsLife({ ...thing, kind: makeKind({ life: 100, harvest: true }), life: 1 }, true)).toBe(false);
});

test("how much a building burns", () => {
	expect([100, 99, 67, 66, 34, 33, 1, 0].map(life => fireStage(life, 100))).toEqual([0, 1, 1, 2, 2, 3, 3, 4]);
	expect(fireStage(0, 0)).toBe(0);
});

test("numbers", () => {
	expect([-12.4, 7].map(numberText)).toEqual(["-12", "+7"]);
	expect([numberColor({ enemy: true }, -1), numberColor({ enemy: false }, -1), numberColor({ enemy: true }, 1)]).toEqual([0, 1, 2]);
});

test("who died lies there for a while if there is a picture for it", () => {
	expect([0, 4, 4.5, 5, 9].map(seconds => visibility(seconds, true))).toEqual([1, 1, 0.5, 0, 0]);
	expect([0, 0.5, 1].map(seconds => visibility(seconds, false))).toEqual([1, 0.5, 0]);
	const atlas = (frames: unknown[] | null, kind = "frames") =>
		({ data: { kind }, animations: frames ? [,,, { failed: false, layout: { states: [frames] } }] : [] }) as unknown as PixiAtlas;
	expect([atlas(null), atlas([]), atlas([null]), atlas([[0, 0, 0, 9, 9, 0, 0]]), atlas([[0, 0]], "rig"), atlas([[0, 3]], "rig")].map(canFall)).toEqual([false, false, false, true, false, true]);
});

test("who dies falls down once, whatever the direction", () => {
	const drawn: string[] = [], animation = (number: number) => ({ layout: { number }, clip: {
		states: Array.from({ length: 5 }, () => new Array(10).fill(null)), fps: 30, offset: () => [0, 0],
		show(_node: unknown, _parent: unknown, state: number, frame: number) { drawn.push(`${state}/${frame}`); return null; },
	} }) as unknown as PixiAnimation;
	const thing = { kind: makeKind({ unit: true }), x: 1, y: 1, orientation: 0, direction: 3 as const, mirrored: false, animation: 0 };
	const view = new ThingView(thing, {} as PixiAtlas);
	view.show(animation(0), 0);
	expect(drawn.pop()).toMatch(/^3/);
	view.playOnce(3);
	const dying = animation(3);
	for (const seconds of [5, 5.15, 5.4, 8]) view.show(dying, seconds);
	expect(drawn).toEqual(["0/0", "0/4", "0/9"]);	// lies there, does not stand up again
});

test("activators of a quest have a sign of their own", () => {
	const sign = (id: number, ready: number | null) => signOf({ kind: makeKind({ id }), ready, activity: null }, 10);
	expect([sign(146, 0), sign(88, 0), sign(5, 0), sign(146, null)]).toEqual(["key", "gem", "gold", null]);
});

test("the times of a scene", () => {
	const times = { arrive: 1, delay: 0.5, fade: 2, leave: 4, end: 6 };
	expect([0, 0.5, 1, 3.9, 4, 4.5, 5, 6].map(seconds => cameraPart(seconds, times))).toEqual([0, 0.875, 1, 1, 1, 0.125, 0, 0]);
	expect([0, 1.5, 2.5, 3.5, 9].map(seconds => thingAlpha(seconds, times))).toEqual([1, 1, 0.5, 0, 0]);
	expect([0, 0.5, 1, 5, 5.5, 6].map(seconds => barPart(seconds, times))).toEqual([0, 0.875, 1, 1, 0.125, 0]);
	expect(thingAlpha(2, { ...times, fade: 0 })).toBe(0);
	expect(cameraPart(0, { ...times, arrive: 0 })).toBe(1);
});
