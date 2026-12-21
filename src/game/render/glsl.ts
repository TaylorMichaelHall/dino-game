import { TRACK } from "./space";

export const NOISE = /* glsl */ `
float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){
	vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
	return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + 1.), f.x), f.y);
}
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
`;

/** Lie of the land. Must match `land()` in space.ts. */
export const LAND = /* glsl */ `
float land(float x, float z){
	float roll = sin(x * .21 + z * .13) * .5 + sin(x * .083 - z * .21 + 1.7) * .8 + sin(x * .047 + z * .05) * 1.2;
	float back = smoothstep(2.4, 9., -z);
	float lake = smoothstep(8., 13., -z + sin(x * .17) * 1.2) * (1. - smoothstep(25., 34., -z));
	float far = smoothstep(27., 60., -z);
	float front = smoothstep(2.6, 9., z);
	return ${TRACK.toFixed(3)} + back * roll * .4 - lake * (1.7 + .5 * sin(x * .11)) + far * (roll * 1.6 + 3.) - front * .5;
}
`;

/** 0 in the biome being left, 1 in the one being entered. */
export const BIOME = /* glsl */ `
uniform float uScroll, uTime, uBorder, uBorderDir;
float biomeMix(float x){ return smoothstep(-2.5, 2.5, (x - uBorder) * uBorderDir); }
`;
