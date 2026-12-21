/**
 * The rules work in field pixels (800 x 600, y down). The world is 3D with one
 * unit per 100 pixels, x forward, y up, and the action on the z = 0 plane.
 */
export const wx = (fieldX: number) => (fieldX - 400) / 100;
export const wy = (fieldY: number) => (600 - fieldY) / 100;
export const fieldX = (x: number) => x * 100 + 400;

/** Height of the running track, a little under the field's bottom edge. */
export const TRACK = -0.42;
export const WATER = -1.05;

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
	const t = clamp((x - a) / (b - a));
	return t * t * (3 - 2 * t);
};
/** Frame-rate independent easing factor. */
export const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Lie of the land. Must match `land()` in glsl.ts. */
export function land(x: number, z: number) {
	const roll =
		Math.sin(x * 0.21 + z * 0.13) * 0.5 +
		Math.sin(x * 0.083 - z * 0.21 + 1.7) * 0.8 +
		Math.sin(x * 0.047 + z * 0.05) * 1.2;
	const back = smooth(2.4, 9, -z);
	const lake =
		smooth(8, 13, -z + Math.sin(x * 0.17) * 1.2) * (1 - smooth(25, 34, -z));
	const far = smooth(27, 60, -z);
	const front = smooth(2.6, 9, z);
	return (
		TRACK +
		back * roll * 0.4 -
		lake * (1.7 + 0.5 * Math.sin(x * 0.11)) +
		far * (roll * 1.6 + 3) -
		front * 0.5
	);
}
