import { AlphaMask } from "./picking.ts";

const LARGE = 1024;	// pages above this get a coarser mask

let context: OffscreenCanvasRenderingContext2D | null = null;

/** Takes one pixel out of every square, without smoothing: the browser does not have to read the others. */
export function createMask(bitmap: ImageBitmap): AlphaMask | null {
	if (typeof OffscreenCanvas === "undefined") return null;
	const step = Math.max(bitmap.width, bitmap.height) > LARGE ? 8 : 4;
	const width = Math.ceil(bitmap.width / step), height = Math.ceil(bitmap.height / step);
	context ??= new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
	if (!context) return null;
	const { canvas } = context;
	if (canvas.width < width) canvas.width = width;
	if (canvas.height < height) canvas.height = height;
	context.imageSmoothingEnabled = false;
	context.globalCompositeOperation = "copy";
	context.drawImage(bitmap, 0, 0, width * step, height * step, 0, 0, width, height);
	const { data } = context.getImageData(0, 0, width, height), alpha = new Uint8Array(width * height);
	for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3]!;
	return new AlphaMask(width, height, step, alpha);
}
