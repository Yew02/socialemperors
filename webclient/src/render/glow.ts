// The white line around the bosses of a quest: IsoElement.glow(0xffffff, 4, 10) of the Flash client. The red light around dragons that can
// not teleport yet: IsoSpecialUnit.endTeleport. Only few things have them, because each is drawn into a texture of its own first.
import { defaultFilterVert, Filter, GlProgram, UniformGroup } from "pixi.js";

const RADIUS = 3, WIDE = 9;	// px on the screen
const PULSE = 1.1;	// seconds: it grows and disappears, then a short break

const FRAGMENT = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform highp vec4 uInputSize;	// as in the vertex shader, or they do not fit together
uniform highp vec4 uInputClamp;
uniform vec3 uColor;
uniform float uRadius;

float alphaAt(vec2 move) {
	return texture(uTexture, clamp(vTextureCoord + move * uInputSize.zw, uInputClamp.xy, uInputClamp.zw)).a;
}

void main() {
	vec4 color = texture(uTexture, vTextureCoord);
	float around = 0.0;
	for (int i = 0; i < 12; i++) {
		float angle = float(i) * 0.5235988;
		vec2 to = vec2(cos(angle), sin(angle));
		around = max(around, max(alphaAt(to * uRadius) * 0.75, alphaAt(to * uRadius * 0.5)));
	}
	finalColor = color + vec4(uColor, 1.0) * max(around - color.a, 0.0);
}`;

function create(color: readonly [number, number, number], radius: number) {
	const uniforms = new UniformGroup({ uColor: { value: new Float32Array(color), type: "vec3<f32>" }, uRadius: { value: radius, type: "f32" } });
	const filter = new Filter({
		glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment: FRAGMENT, name: "glow" }),
		resources: { glow: uniforms }, padding: radius + 1, resolution: "inherit",
	});
	return { filter, uniforms };
}

export const createGlow = () => create([1, 1, 1], RADIUS).filter;

/** All that are shown pulse together. */
export function createRedGlow() {
	const { filter, uniforms } = create([1, 0, 0], WIDE);
	return { filter, pulse(seconds: number) { uniforms.uniforms.uRadius = Math.max(0, Math.sin(Math.min(seconds % PULSE, 1) * Math.PI)) * WIDE; } };
}
