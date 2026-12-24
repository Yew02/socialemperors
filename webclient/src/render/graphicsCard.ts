// What the name of the graphics card says about its memory.

const DEDICATED = 1536e6, SHARED = 512e6;	// bytes of textures, see decision 2 in ARCHITECTURE.md

/** Takes the name out of what ANGLE reports, for example "ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 (0x25E2) Direct3D11 ...)". */
export function cardName(renderer: string): string {
	return /^ANGLE \([^,]+, (.+?)(?: \(0x\w+\))? Direct3D/.exec(renderer)?.[1] ?? renderer;
}

/** Whether it has its own memory. Unknown ones count as no. */
export function isDedicated(renderer: string): boolean {
	const name = renderer.replace(/\((?:TM|R)\)/gi, " ").replace(/\s+/g, " ");
	if (/swiftshader|llvmpipe|softpipe|basic render/i.test(name)) return false;
	if (/\b(?:geforce|rtx|gtx|quadro)\b/i.test(name)) return true;
	if (/\bradeon (?:rx |pro )?vega (?:\d|1[01])\b/i.test(name)) return false;	// part of a Ryzen processor
	if (/\bradeon (?:rx|pro)\b(?! graphics)/i.test(name)) return true;
	return /\barc (?:pro )?[ab]\d/i.test(name);
}

export const defaultBudget = (renderer: string) => isDedicated(renderer) ? DEDICATED : SHARED;
