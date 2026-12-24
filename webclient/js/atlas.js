// Texture atlases made by webclient/convert/convert.py
const DIRECTIONS = 5;

export let textureBytes = 0;

export class Atlas {
	/** @type {Map<string, Promise<Atlas|null>>} */
	static cache = new Map();

	static get(name) {
		if (!Atlas.cache.has(name)) Atlas.cache.set(name, Atlas.load(name));
		return Atlas.cache.get(name);
	}

	static async load(name) {
		const response = await fetch(`atlas/${name}.json`);
		return response.ok ? new Atlas(await response.json()) : null;
	}

	constructor(data) {
		this.data = data;
		this.pages = new Map();
		this.animations = new Map();
	}

	page(number) {
		if (!this.pages.has(number)) {
			this.pages.set(number, PIXI.Assets.load(`atlas/${this.data.pages[number]}`).then(texture => {
				textureBytes += texture.source.width * texture.source.height * 4;
				return texture.source;
			}));
		}
		return this.pages.get(number);
	}

	/** Frames of the 5 directions of an animation. Its textures are only loaded the first time it is used. */
	animation(number) {
		if (!this.animations.has(number)) this.animations.set(number, this.loadAnimation(number));
		return this.animations.get(number);
	}

	async loadAnimation(number) {
		const states = this.data.states.slice(number * DIRECTIONS, (number + 1) * DIRECTIONS);
		if (!states.length) return this.animation(0);
		const needed = [...new Set(states.flat().filter(Boolean).map(frame => frame[0]))];
		const sources = new Map(await Promise.all(needed.map(async n => [n, await this.page(n)])));
		const { scale } = this.data;
		return states.map(frames => frames.map(frame => {
			if (!frame) return null;
			const [page, x, y, w, h, offsetX, offsetY] = frame;
			return {
				texture: new PIXI.Texture({ source: sources.get(page), frame: new PIXI.Rectangle(x, y, w, h) }),
				x: offsetX / scale,
				y: offsetY / scale,
				bottom: (offsetY + h) / scale,
				right: (offsetX + w) / scale,
			};
		}));
	}
}
