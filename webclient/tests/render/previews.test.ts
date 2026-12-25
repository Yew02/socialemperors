import { expect, test } from "vitest";
import { Previews } from "../../src/render/previews.ts";
import type { Page } from "../../src/render/pixiGpu.ts";
import type { AssetSource, AtlasData } from "../../src/render/types.ts";

test("sheets for what is near the screen are not released and loaded in turns", async () => {
	const names = Array.from({ length: 12 }, (_, i) => `u${i}`), loads: string[] = [];
	const data = { kind: "frames", version: 3, fps: 1, scale: 1, names, pages: names.map(name => `${name}.webp`), states: names.map((_, i) => [[i, 0, 0, 8, 8, 0, 0]]) } as unknown as AtlasData;
	const assets = {
		atlas: async () => data,
		page: async (file: string) => { loads.push(file); return { width: 2048, height: 1024, close() {} } as unknown as ImageBitmap; },
	} as unknown as AssetSource;
	const gpu = { page: () => ({ source: {}, mask: null, destroy() {} }) as unknown as Page, sendRows() {}, finishPage: () => 0 };
	const previews = new Previews(assets, gpu, () => {});
	const run = async (count: number, wanted: readonly string[]) => {
		for (let i = 0; i < count; i++) {
			previews.update();
			for (const name of wanted) previews.prepare(name, 1);
			await new Promise(done => setImmediate(done));
		}
	};
	await run(100, names);
	expect(new Set(loads).size).toBe(loads.length);
	expect(previews.bytes).toBeGreaterThan(64e6);
	await run(2, []);
	expect(previews.bytes).toBeLessThanOrEqual(64e6);
	await run(400, []);
	expect(previews.bytes).toBe(0);
});
