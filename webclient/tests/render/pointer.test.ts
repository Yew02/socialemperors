import { describe, expect, test } from "vitest";
import { Camera } from "../../src/render/camera.ts";
import { PointerTracker } from "../../src/render/pointer.ts";
import type { PointerInput } from "../../src/render/pointer.ts";

function setup() {
	const calls: unknown[][] = [], camera = new Camera();
	camera.zoom = 1;
	camera.x = camera.y = 0;
	const tracker = new PointerTracker(camera, {
		click: (x, y, { shift, ctrl }) => calls.push(["click", x, y, shift, ctrl]),
		alternate: (x, y) => calls.push(["alternate", x, y]),
		box: (left, top, right, bottom) => calls.push(["box", left, top, right, bottom]),
	});
	const input = (x: number, y: number, more: Partial<PointerInput> = {}): PointerInput => ({ id: 1, x, y, button: 0, touch: false, shift: false, ctrl: false, ...more });
	const drag = (points: [number, number][], more: Partial<PointerInput> = {}) => {
		tracker.down(input(...points[0]!, more));
		for (const point of points.slice(1)) tracker.move(input(...point, more));
		tracker.up(input(...points.at(-1)!, more));
	};
	return { calls, camera, tracker, input, drag };
}

describe("mouse", () => {
	test("a click may slip a little and is reported where it began", () => {
		const { calls, camera, drag } = setup();
		drag([[100, 100], [103, 104]], { ctrl: true });
		expect(calls).toEqual([["click", 100, 100, false, true]]);
		expect([camera.x, camera.y]).toEqual([0, 0]);
	});

	test("dragging moves the camera, also back to where it began", () => {
		const { calls, camera, drag } = setup();
		drag([[100, 100], [110, 100], [130, 90]]);
		expect([camera.x, camera.y]).toEqual([30, -10]);
		drag([[0, 0], [50, 0], [0, 0]]);
		expect([camera.x, camera.y]).toEqual([30, -10]);
		expect(calls).toEqual([]);
	});

	test("the right button", () => {
		const { calls, camera, drag } = setup();
		drag([[10, 10]], { button: 2 });
		drag([[10, 10], [40, 10]], { button: 2, shift: true });
		drag([[10, 10]], { button: 1 });
		expect(calls).toEqual([["alternate", 10, 10]]);
		expect(camera.x).toBe(30);
	});

	test("shift draws a box in every direction and does not move the camera", () => {
		const { calls, camera, tracker, input } = setup();
		tracker.down(input(100, 100, { shift: true }));
		tracker.move(input(102, 100, { shift: true }));
		expect(tracker.box).toBeNull();
		tracker.move(input(60, 140));	// shift can be released
		expect(tracker.box).toEqual({ left: 60, top: 100, right: 100, bottom: 140 });
		expect(calls).toEqual([]);
		tracker.up(input(50, 150));
		expect(calls).toEqual([["box", 50, 100, 100, 150]]);
		expect(tracker.box).toBeNull();
		expect(camera.x).toBe(0);
	});

	test("nothing after it was cancelled", () => {
		const { calls, tracker, input } = setup();
		for (const shift of [false, true]) {
			tracker.down(input(0, 0, { shift }));
			if (shift) tracker.move(input(50, 50));
			tracker.cancel(1);
			expect(tracker.box).toBeNull();
			tracker.up(input(0, 0));
		}
		expect(calls).toEqual([]);
	});

	test("the wheel keeps the point under the mouse, also while dragging", () => {
		const { camera, tracker, input } = setup();
		tracker.wheel(200, 100, -300);
		expect(camera.zoom).toBeGreaterThan(1);
		expect([camera.worldX(200), camera.worldY(100)].map(Math.round)).toEqual([200, 100]);
		tracker.down(input(200, 100));
		tracker.move(input(220, 100));
		tracker.wheel(220, 100, 200);
		tracker.move(input(230, 100));
		expect(camera.worldX(230)).toBeCloseTo(200);
	});

	test("hover follows the mouse and not a finger", () => {
		const { tracker, input } = setup();
		tracker.move(input(5, 6));
		expect(tracker.hover).toEqual({ x: 5, y: 6 });
		tracker.leave();
		expect(tracker.hover).toBeNull();
		tracker.move(input(5, 6));
		tracker.down(input(9, 9, { id: 2, touch: true }));
		tracker.move(input(10, 9, { id: 2, touch: true }));
		expect(tracker.hover).toBeNull();
	});
});

describe("fingers", () => {
	const finger = (id: number) => ({ id, touch: true });

	test("may slip more than the mouse", () => {
		const { calls, drag } = setup();
		drag([[0, 0], [8, 0]], finger(1));
		drag([[0, 0], [12, 0]], finger(1));
		expect(calls).toEqual([["click", 0, 0, false, false]]);
	});

	test("two zoom around their middle, without a click at the end", () => {
		const { calls, camera, tracker, input } = setup();
		tracker.down(input(100, 100, finger(1)));
		tracker.down(input(200, 100, finger(2)));
		tracker.move(input(50, 100, finger(1)));
		tracker.move(input(250, 100, finger(2)));
		expect(camera.zoom).toBeCloseTo(2);
		expect(camera.worldX(150)).toBeCloseTo(150);
		tracker.up(input(250, 100, finger(2)));
		const { x } = camera;
		tracker.move(input(60, 100, finger(1)));	// the other one goes on without a jump
		expect(camera.x).toBeCloseTo(x + 10);
		tracker.up(input(60, 100, finger(1)));
		expect(calls).toEqual([]);
		tracker.down(input(0, 0, finger(3)));
		tracker.up(input(0, 0, finger(3)));
		expect(calls).toHaveLength(1);
	});
});
