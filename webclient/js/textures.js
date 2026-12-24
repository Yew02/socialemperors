// Loads texture pages. Decoding happens in the background, and at most one page per frame is sent to the GPU.
let renderer = null;
const queue = [];
export const stats = { bytes: 0 };

export function useRenderer(value) { renderer = value; }

/** Call once per frame. */
export function uploadNext() {
	const next = queue.shift();
	if (!next) return;
	renderer.texture.initSource(next.source);
	stats.bytes += next.source.pixelWidth * next.source.pixelHeight * 4;
	next.done(next.source);
}

export async function loadPage(url) {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`${url}: ${response.status}`);
	const resource = await createImageBitmap(await response.blob(), { premultiplyAlpha: "premultiply" });
	const source = new PIXI.ImageSource({ resource, alphaMode: "premultiplied-alpha", autoGarbageCollect: false });
	return new Promise(done => queue.push({ source, done }));
}
