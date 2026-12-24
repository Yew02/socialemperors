import { expect, test } from "vitest";
import { Camera, inside, MAX_ZOOM, MIN_ZOOM } from "../../src/render/camera.ts";
import { corners, footprint, sortKey, tileX, tileY } from "../../src/render/map.ts";
import type { Kind } from "../../src/game/types.ts";

const kind = (width: number, height: number): Kind => ({ id: 1, name: "", image: "", unit: false, width, height, velocity: 0 });

test("tiles to pixels", () => {
	expect([tileX(3, 1), tileY(3, 1)]).toEqual([108, 108]);
	expect([tileX(0, 2), tileY(0, 2)]).toEqual([-108, 54]);
});

test("corners are half a tile before the middle", () => {
	expect(corners(0, 0, 1, 1)).toEqual([0, -27, 54, 0, 0, 27, -54, 0]);
	expect(footprint(kind(2, 3), 5, 5)).toEqual(corners(4, 3, 6, 6));
});

test("sorts by the middle of the footprint", () => {
	expect(sortKey(kind(1, 1), 10, 10)).toBe(19);
	// a unit beside the front corner of a large building is in front of it, one behind it is not
	expect(sortKey(kind(1, 1), 10, 11)).toBeGreaterThan(sortKey(kind(4, 4), 10, 10));
	expect(sortKey(kind(1, 1), 6, 7)).toBeLessThan(sortKey(kind(4, 4), 10, 10));
});

test("look puts a tile in the middle of the screen", () => {
	const camera = new Camera();
	camera.look(50, 40, 800, 600);
	expect(camera.zoom).toBe(0.7);
	expect(tileX(50, 40) * camera.zoom + camera.x).toBeCloseTo(400);
	expect(tileY(50, 40) * camera.zoom + camera.y).toBeCloseTo(300);
	camera.look(1, 1, 800, 600, 99);
	expect(camera.zoom).toBe(MAX_ZOOM);
});

test("zooming keeps the point under the mouse and stays in the limits", () => {
	const camera = new Camera();
	camera.look(50, 50, 800, 600);
	const world = () => [(123 - camera.x) / camera.zoom, (456 - camera.y) / camera.zoom] as const;
	const [x, y] = world();
	for (const factor of [1.3, 0.2, 0.01, 1000]) {
		camera.zoomAt(123, 456, factor);
		expect(world()[0]).toBeCloseTo(x);
		expect(world()[1]).toBeCloseTo(y);
		expect(camera.zoom).toBeGreaterThanOrEqual(MIN_ZOOM);
		expect(camera.zoom).toBeLessThanOrEqual(MAX_ZOOM);
	}
});

test("areas: margins of the prototype on the screen, more is prepared", () => {
	const camera = new Camera();
	camera.zoom = 0.5;
	camera.x = 100;
	camera.y = -50;
	camera.updateAreas(1000, 600);
	expect(camera.visible).toEqual({ left: -900, top: 0, right: 2500, bottom: 2000 });
	expect(camera.near).toEqual({ left: -1900, top: -1000, right: 3500, bottom: 3000 });
	expect(inside(camera.visible, 0, 100)).toBe(true);
	expect(inside(camera.visible, 0, -1)).toBe(false);
	expect(inside(camera.near, 0, -1)).toBe(true);
	camera.zoom = 2;
	camera.updateAreas(1000, 600);
	expect(camera.near.right - camera.visible.right).toBe(500);	// not less
});
