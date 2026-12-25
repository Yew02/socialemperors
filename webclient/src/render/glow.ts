// The white line around the bosses of a quest: IsoElement.glow(0xffffff, 4, 10) of the Flash client. Only few things have it,
// because each is drawn into a texture of its own first.
import { defaultFilterVert, Filter, GlProgram } from "pixi.js";

const RADIUS = 3;	// px on the screen

const FRAGMENT = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform highp vec4 uInputSize;	// as in the vertex shader, or they do not fit together
uniform highp vec4 uInputClamp;

float alphaAt(vec2 move) {
	return texture(uTexture, clamp(vTextureCoord + move * uInputSize.zw, uInputClamp.xy, uInputClamp.zw)).a;
}

void main() {
	vec4 color = texture(uTexture, vTextureCoord);
	float around = 0.0;
	for (int i = 0; i < 12; i++) {
		float angle = float(i) * 0.5235988;
		vec2 to = vec2(cos(angle), sin(angle));
		around = max(around, max(alphaAt(to * ${RADIUS.toFixed(1)}) * 0.75, alphaAt(to * ${(RADIUS / 2).toFixed(1)})));
	}
	finalColor = color + vec4(max(around - color.a, 0.0));
}`;

export const createGlow = () => new Filter({
	glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment: FRAGMENT, name: "glow" }),
	resources: {}, padding: RADIUS + 1, resolution: "inherit",
});
