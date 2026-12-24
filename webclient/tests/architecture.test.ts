import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { expect, test } from "vitest";

const src = resolve(import.meta.dirname, "../src");
const files = (readdirSync(src, { recursive: true }) as string[]).filter(file => file.endsWith(".ts"));

/** Files of other layers that a layer may use, only for types. */
const ALLOWED: Record<string, string[]> = {
	game: [],
	render: ["game/types.ts"],
	ui: ["game/types.ts"],
	net: ["game/types.ts", "render/types.ts"],
};
const FORBIDDEN: Record<string, RegExp> = {
	game: /\b(document|window(?=\s*[.[])|fetch|localStorage|requestAnimationFrame|PIXI)\b|pixi\.js/,
	render: /\b(fetch|localStorage)\s*\(|XMLHttpRequest/,
	ui: /\bfetch\s*\(|pixi\.js/,
	net: /\bdocument\b|pixi\.js/,
};

for (const file of files.filter(file => /[\\/]/.test(file))) {
	test(`${file} only uses what its layer may use`, () => {
		const text = readFileSync(join(src, file), "utf8");
		const layer = file.split(/[\\/]/)[0]!;
		const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
		expect(code).not.toMatch(FORBIDDEN[layer]!);
		for (const [, typeOnly, path] of code.matchAll(/(?:import|export)\s+(type\s+)?[^;"']*?from\s+["'](\.[^"']+)["']/g)) {
			const target = relative(src, resolve(src, dirname(file), path!)).replaceAll("\\", "/");
			if (target.startsWith(layer + "/")) continue;
			expect(ALLOWED[layer], `${file} imports ${target}`).toContain(target);
			expect(typeOnly, `${file} must use "import type" for ${target}`).toBeTruthy();
		}
	});
}
