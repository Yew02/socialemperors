// Pictures made by webclient/convert/convert.py. There are two kinds, both give views with show(frame).
import { loadPage } from "./textures.js";
import { rigFrames, rigParts, RigView } from "./rig.js";

const DIRECTIONS = 5;

export class Atlas {
	static cache = new Map();

	static get(name) {
		if (!Atlas.cache.has(name)) Atlas.cache.set(name, Atlas.load(name));
		return Atlas.cache.get(name);
	}

	static async load(name) {
		const response = await fetch(`atlas/${name}.json`);
		if (!response.ok) return null;
		const data = await response.json();
		return data.kind === "rig" ? new RigAtlas(name, data) : new FrameAtlas(name, data);
	}

	constructor(name, data) {
		this.name = name;
		this.data = data;
		this.pages = new Map();
		this.animations = new Map();
	}

	page(number) {
		if (!this.pages.has(number)) this.pages.set(number, loadPage(`atlas/${this.data.pages[number]}`));
		return this.pages.get(number);
	}

	has(number) { return this.data.states.length > number * DIRECTIONS; }

	/** Frames of the 5 directions of an animation, loaded the first time it is used. */
	animation(number) {
		if (!this.has(number)) number = 0;
		if (!this.animations.has(number)) {
			this.animations.set(number, this.loadAnimation(this.data.states.slice(number * DIRECTIONS, (number + 1) * DIRECTIONS)));
		}
		return this.animations.get(number);
	}
}

class FrameAtlas extends Atlas {
	async loadAnimation(states) {
		const needed = [...new Set(states.flat().filter(Boolean).map(frame => frame[0]))];
		const sources = new Map(await Promise.all(needed.map(async n => [n, await this.page(n)])));
		const { scale } = this.data;
		return states.map(frames => frames.map(frame => {
			if (!frame) return null;
			const [page, x, y, w, h, offsetX, offsetY] = frame;
			return {
				texture: new PIXI.Texture({ source: sources.get(page), frame: new PIXI.Rectangle(x, y, w, h) }),
				scale: 1 / scale,
				x: offsetX / scale,
				y: offsetY / scale,
				bottom: (offsetY + h) / scale,
				right: (offsetX + w) / scale,
			};
		}));
	}

	createView(parent) { return new FrameView(parent); }
}

class FrameView {
	constructor(parent) { this.sprite = parent.addChild(new PIXI.Sprite()); }

	show(frame) {
		this.sprite.visible = !!frame;
		if (!frame) return;
		this.sprite.texture = frame.texture;
		this.sprite.scale.set(frame.scale);
		this.sprite.position.set(frame.x, frame.y);
	}
}

class RigAtlas extends Atlas {
	/** Parts are used by several animations, so all of them are loaded together. */
	async loadAnimation(states) {
		this.shared ??= Promise.all([
			fetch(`atlas/${this.name}.bin`).then(response => response.arrayBuffer()),
			Promise.all(this.data.pages.map((_, i) => this.page(i))),
		]).then(([vertices, sources]) => rigParts(vertices, sources));
		return rigFrames(states, await this.shared);
	}

	createView(parent) { return new RigView(parent); }
}
