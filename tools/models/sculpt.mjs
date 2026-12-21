/**
 * A tiny digital-clay kit: describe a creature as blended tapered capsules on a
 * skeleton and get back a smooth, coloured, skinned mesh.
 *
 * Axes: +x is forward, +y is up, +z is the creature's right-hand side.
 */
import { MeshoptSimplifier } from "meshoptimizer";

export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => {
	const t = clamp((x - a) / (b - a));
	return t * t * (3 - 2 * t);
};
export const mix3 = (a, b, t) => [
	lerp(a[0], b[0], t),
	lerp(a[1], b[1], t),
	lerp(a[2], b[2], t),
];
/** "#rrggbb" to linear RGB. */
export const hex = (s) =>
	[1, 3, 5].map((i) => {
		const c = Number.parseInt(s.slice(i, i + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});

const hash = (x, y, z) => {
	const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
	return s - Math.floor(s);
};
export function noise(x, y, z) {
	const xi = Math.floor(x);
	const yi = Math.floor(y);
	const zi = Math.floor(z);
	const f = (t) => t * t * (3 - 2 * t);
	const u = f(x - xi);
	const v = f(y - yi);
	const w = f(z - zi);
	const h = (a, b, c) => hash(xi + a, yi + b, zi + c);
	return lerp(
		lerp(lerp(h(0, 0, 0), h(1, 0, 0), u), lerp(h(0, 1, 0), h(1, 1, 0), u), v),
		lerp(lerp(h(0, 0, 1), h(1, 0, 1), u), lerp(h(0, 1, 1), h(1, 1, 1), u), v),
		w,
	);
}
export const fbm = (x, y, z) =>
	noise(x, y, z) * 0.55 +
	noise(x * 2.1, y * 2.1, z * 2.1) * 0.3 +
	noise(x * 4.3, y * 4.3, z * 4.3) * 0.15;

/** Catmull-Rom resample of control points `[x, y, z, r, ...]`. */
export function resample(points, count) {
	const out = [];
	const n = points.length - 1;
	for (let i = 0; i < count; i++) {
		const t = (i / (count - 1)) * n;
		const k = Math.min(n - 1, Math.floor(t));
		const f = t - k;
		const p = [k - 1, k, k + 1, k + 2].map((j) => points[clamp(j, 0, n)]);
		out.push(
			p[1].map((_, c) => {
				const [a, b, d, e] = p.map((q) => q[c]);
				return (
					0.5 *
					(2 * b +
						(d - a) * f +
						(2 * a - 5 * b + 4 * d - e) * f * f +
						(3 * b - a - 3 * d + e) * f * f * f)
				);
			}),
		);
	}
	return out;
}

/** Add a bone name, or a `{ bone: weight }` map, to a set of weights. */
function bind(out, bone, w) {
	if (typeof bone === "string") out[bone] = (out[bone] || 0) + w;
	else for (const k in bone) out[k] = (out[k] || 0) + bone[k] * w;
}

/** One blended solid. Creatures usually have two: the body and the jaw. */
export class Clay {
	prims = [];
	cuts = [];
	planes = [];
	displace = null;

	constructor(voxel = 0.024) {
		this.voxel = voxel;
	}

	/** Tapered capsule from a to b. `bones` is one name, or [atA, atB]. */
	cone(a, b, ra, rb, bones, opts = {}) {
		const [ba, bb] = Array.isArray(bones) ? bones : [bones, bones];
		this.prims.push({
			type: 0,
			a,
			b,
			ra,
			rb,
			ba,
			bb,
			k: 0.06,
			sy: 1,
			sz: 1,
			tag: "body",
			u: null,
			...opts,
		});
		return this;
	}
	ball(p, r, bone, opts = {}) {
		return this.cone(p, [p[0] + 1e-4, p[1], p[2]], r, r, bone, opts);
	}
	/** Rounded box; `h` is half-extents. */
	box(p, h, bone, opts = {}) {
		this.prims.push({
			type: 1,
			a: p,
			b: p,
			h,
			round: 0.02,
			ba: bone,
			bb: bone,
			k: 0.012,
			tag: "plate",
			u: null,
			...opts,
		});
		return this;
	}
	/** Disc whose axis is z: a robot joint. */
	disc(p, r, half, bone, opts = {}) {
		this.prims.push({
			type: 2,
			a: p,
			b: p,
			ra: r,
			half,
			round: 0.015,
			ba: bone,
			bb: bone,
			k: 0.008,
			tag: "joint",
			u: null,
			...opts,
		});
		return this;
	}
	/** Chain of cones through `[x,y,z,r]` points, tagged with 0..1 along it. */
	chain(points, bones, opts = {}) {
		const n = points.length - 1;
		for (let i = 0; i < n; i++) {
			const [p, q] = [points[i], points[i + 1]];
			this.cone(
				p.slice(0, 3),
				q.slice(0, 3),
				p[3],
				q[3],
				[bones[i], bones[i + 1]],
				{ ...opts, u: [i / n, (i + 1) / n] },
			);
		}
		return this;
	}
	cut(p, r, opts = {}) {
		this.cuts.push({ p, r, k: 0.03, sz: 1, sy: 1, ...opts });
		return this;
	}
	/** Keep only the side of a plane the normal points away from. */
	plane(p, n, opts = {}) {
		this.planes.push({ p, n, k: 0.03, where: null, ...opts });
		return this;
	}

	primDistance(q, x, y, z, out) {
		if (q.type === 1) {
			let dx = x - q.a[0];
			let dy = y - q.a[1];
			const dz = Math.abs(z - q.a[2]) - q.h[2] + q.round;
			if (q.rot) {
				const c = Math.cos(q.rot);
				const s = Math.sin(q.rot);
				[dx, dy] = [dx * c + dy * s, -dx * s + dy * c];
			}
			dx = Math.abs(dx) - q.h[0] + q.round;
			dy = Math.abs(dy) - q.h[1] + q.round;
			out.t = 0;
			return (
				Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) +
				Math.min(Math.max(dx, dy, dz), 0) -
				q.round
			);
		}
		if (q.type === 2) {
			const dr = Math.hypot(x - q.a[0], y - q.a[1]) - q.ra + q.round;
			const dz = Math.abs(z - q.a[2]) - q.half + q.round;
			out.t = 0;
			return (
				Math.hypot(Math.max(dr, 0), Math.max(dz, 0)) +
				Math.min(Math.max(dr, dz), 0) -
				q.round
			);
		}
		const bx = q.b[0] - q.a[0];
		const by = (q.b[1] - q.a[1]) * q.sy;
		const bz = (q.b[2] - q.a[2]) * q.sz;
		const px = x - q.a[0];
		const py = (y - q.a[1]) * q.sy;
		const pz = (z - q.a[2]) * q.sz;
		const h = clamp(
			(px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz + 1e-12),
		);
		out.t = h;
		return (
			(Math.hypot(px - bx * h, py - by * h, pz - bz * h) -
				(q.ra + (q.rb - q.ra) * h)) /
			Math.max(1, Math.min(q.sy, q.sz))
		);
	}

	distance(x, y, z) {
		const out = Clay.scratch;
		let d = 1e9;
		for (const q of this.prims) {
			const e = this.primDistance(q, x, y, z, out);
			const h = Math.max(q.k - Math.abs(d - e), 0) / q.k;
			d = Math.min(d, e) - h * h * q.k * 0.25;
		}
		for (const c of this.cuts) {
			const e = -(
				Math.hypot(
					x - c.p[0],
					(y - c.p[1]) * c.sy,
					(z - c.p[2]) * c.sz,
				) - c.r
			);
			const h = Math.max(c.k - Math.abs(d - e), 0) / c.k;
			d = Math.max(d, e) + h * h * c.k * 0.25;
		}
		for (const c of this.planes) {
			if (c.where && !c.where(x, y, z)) continue;
			const e =
				(x - c.p[0]) * c.n[0] + (y - c.p[1]) * c.n[1] + (z - c.p[2]) * c.n[2];
			const h = Math.max(c.k - Math.abs(d - e), 0) / c.k;
			d = Math.max(d, e) + h * h * c.k * 0.25;
		}
		if (this.displace && Math.abs(d) < 0.15) d += this.displace(x, y, z);
		return d;
	}
	static scratch = { t: 0 };

	gradient(x, y, z, e = 0.006) {
		const g = [
			this.distance(x + e, y, z) - this.distance(x - e, y, z),
			this.distance(x, y + e, z) - this.distance(x, y - e, z),
			this.distance(x, y, z + e) - this.distance(x, y, z - e),
		];
		const l = Math.hypot(...g) || 1;
		return g.map((v) => v / l);
	}

	/** March from `p` along `dir` to the surface; returns the hit point. */
	surface(p, dir, max = 2) {
		let t = 0;
		for (let i = 0; i < 400 && t < max; i++) {
			const q = p.map((v, k) => v + dir[k] * t);
			const d = this.distance(...q);
			if (d < 0.001) return q;
			t += Math.max(0.0015, d * 0.5);
		}
		return null;
	}

	/** Blend weights and pattern coordinates at a surface point. */
	context(x, y, z, sharp = 0.03) {
		const out = Clay.scratch;
		const bones = {};
		const tags = {};
		let total = 0;
		let u = 0;
		let uTotal = 0;
		let axisY = 0;
		let radius = 0;
		let min = 1e9;
		const ds = this.prims.map((q) => {
			const d = this.primDistance(q, x, y, z, out);
			min = Math.min(min, d);
			return [q, d, out.t];
		});
		for (const [q, d, t] of ds) {
			const w = Math.exp(-(d - min) / sharp);
			if (w < 0.004) continue;
			total += w;
			bind(bones, q.ba, w * (1 - t));
			bind(bones, q.bb, w * t);
			tags[q.tag] = (tags[q.tag] || 0) + w;
			if (q.u) {
				uTotal += w;
				u += w * lerp(q.u[0], q.u[1], t);
				axisY += w * lerp(q.a[1], q.b[1], t);
				radius += w * lerp(q.ra, q.rb, t);
			}
		}
		for (const k in bones) bones[k] /= total;
		for (const k in tags) tags[k] /= total;
		const hasU = uTotal > 1e-4;
		return {
			bones,
			tags,
			tag: (name) => tags[name] || 0,
			u: hasU ? u / uTotal : 0,
			dorsal: hasU ? (y - axisY / uTotal) / (radius / uTotal) : 0,
		};
	}

	mesh(color, { triangles = 9000, sharp = 0.03 } = {}) {
		const v = this.voxel;
		const lo = [1e9, 1e9, 1e9];
		const hi = [-1e9, -1e9, -1e9];
		for (const q of this.prims) {
			const r = q.type === 1 ? Math.hypot(...q.h) : Math.max(q.ra, q.rb ?? 0);
			for (const p of [q.a, q.b])
				for (let i = 0; i < 3; i++) {
					lo[i] = Math.min(lo[i], p[i] - r - 0.08);
					hi[i] = Math.max(hi[i], p[i] + r + 0.08);
				}
		}
		const n = lo.map((l, i) => Math.ceil((hi[i] - l) / v) + 1);
		const at = (i, j, k) => i + n[0] * (j + n[1] * k);
		const field = new Float32Array(n[0] * n[1] * n[2]).fill(1);
		const B = 6;
		for (let k = 0; k < n[2]; k += B)
			for (let j = 0; j < n[1]; j += B)
				for (let i = 0; i < n[0]; i += B) {
					const c = this.distance(
						lo[0] + (i + B / 2) * v,
						lo[1] + (j + B / 2) * v,
						lo[2] + (k + B / 2) * v,
					);
					const skip = Math.abs(c) > B * v * 1.6;
					for (let kk = k; kk < Math.min(k + B, n[2]); kk++)
						for (let jj = j; jj < Math.min(j + B, n[1]); jj++)
							for (let ii = i; ii < Math.min(i + B, n[0]); ii++)
								field[at(ii, jj, kk)] = skip
									? c
									: this.distance(
											lo[0] + ii * v,
											lo[1] + jj * v,
											lo[2] + kk * v,
										);
				}

		// Naive surface nets
		const ids = new Int32Array(field.length).fill(-1);
		const pos = [];
		const idx = [];
		for (let k = 0; k < n[2] - 1; k++)
			for (let j = 0; j < n[1] - 1; j++)
				for (let i = 0; i < n[0] - 1; i++) {
					let mask = 0;
					for (let c = 0; c < 8; c++)
						if (field[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))] < 0)
							mask |= 1 << c;
					if (mask === 0 || mask === 255) continue;
					let sx = 0;
					let sy = 0;
					let sz = 0;
					let count = 0;
					for (let c = 0; c < 8; c++)
						for (const bit of [1, 2, 4]) {
							if (c & bit) continue;
							const e = c | bit;
							if (((mask >> c) & 1) === ((mask >> e) & 1)) continue;
							const da = field[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))];
							const db = field[at(i + (e & 1), j + ((e >> 1) & 1), k + (e >> 2))];
							const t = da / (da - db);
							sx += (c & 1) + (bit === 1 ? t : 0);
							sy += ((c >> 1) & 1) + (bit === 2 ? t : 0);
							sz += (c >> 2) + (bit === 4 ? t : 0);
							count++;
						}
					ids[at(i, j, k)] = pos.length / 3;
					pos.push(
						lo[0] + (i + sx / count) * v,
						lo[1] + (j + sy / count) * v,
						lo[2] + (k + sz / count) * v,
					);
				}
		const quad = (a, b, c, d, flip) => {
			if (a < 0 || b < 0 || c < 0 || d < 0) return;
			if (flip) idx.push(a, c, b, a, d, c);
			else idx.push(a, b, c, a, c, d);
		};
		for (let k = 1; k < n[2] - 1; k++)
			for (let j = 1; j < n[1] - 1; j++)
				for (let i = 1; i < n[0] - 1; i++) {
					const s = field[at(i, j, k)] < 0;
					if (s !== field[at(i + 1, j, k)] < 0)
						quad(
							ids[at(i, j - 1, k - 1)],
							ids[at(i, j, k - 1)],
							ids[at(i, j, k)],
							ids[at(i, j - 1, k)],
							!s,
						);
					if (s !== field[at(i, j + 1, k)] < 0)
						quad(
							ids[at(i - 1, j, k - 1)],
							ids[at(i - 1, j, k)],
							ids[at(i, j, k)],
							ids[at(i, j, k - 1)],
							!s,
						);
					if (s !== field[at(i, j, k + 1)] < 0)
						quad(
							ids[at(i - 1, j - 1, k)],
							ids[at(i, j - 1, k)],
							ids[at(i, j, k)],
							ids[at(i - 1, j, k)],
							!s,
						);
				}

		// Snap to the true surface, then shade
		const count = pos.length / 3;
		const nor = [];
		const col = [];
		const joints = [];
		for (let i = 0; i < count; i++) {
			let p = pos.slice(i * 3, i * 3 + 3);
			let g = [0, 1, 0];
			for (let s = 0; s < 2; s++) {
				g = this.gradient(...p);
				const d = clamp(this.distance(...p), -v, v);
				p = p.map((c, k) => c - g[k] * d);
			}
			pos.splice(i * 3, 3, ...p);
			g = this.gradient(...p);
			nor.push(...g);
			let ao = 0;
			for (const s of [0.03, 0.07, 0.14, 0.24])
				ao += Math.max(
					0,
					s - this.distance(p[0] + g[0] * s, p[1] + g[1] * s, p[2] + g[2] * s),
				) / s;
			const ctx = this.context(...p, sharp);
			ctx.p = p;
			ctx.n = g;
			ctx.ao = clamp(1 - ao * 0.24, 0.18, 1);
			const c = color(ctx);
			const occ = lerp(0.35, 1, ctx.ao);
			col.push(c[0] * occ, c[1] * occ, c[2] * occ, c[3] ?? 0);
			joints.push(ctx.bones);
		}

		// Decimate, keeping colour boundaries
		const positions = new Float32Array(pos);
		const attrs = new Float32Array(count * 7);
		for (let i = 0; i < count; i++) {
			attrs.set(nor.slice(i * 3, i * 3 + 3), i * 7);
			for (let c = 0; c < 4; c++)
				attrs[i * 7 + 3 + c] = Math.sqrt(clamp(col[i * 4 + c]));
		}
		const [kept] = MeshoptSimplifier.simplifyWithAttributes(
			new Uint32Array(idx),
			positions,
			3,
			attrs,
			7,
			[0.4, 0.4, 0.4, 1.2, 1.2, 1.2, 1.5],
			null,
			triangles * 3,
			0.05,
			[],
		);
		return compact({ pos, nor, col, joints, idx: kept });
	}
}

function compact({ pos, nor, col, joints, idx }) {
	const map = new Map();
	const out = { pos: [], nor: [], col: [], uv: [], joints: [], idx: [] };
	for (const i of idx) {
		if (!map.has(i)) {
			map.set(i, map.size);
			out.pos.push(...pos.slice(i * 3, i * 3 + 3));
			out.nor.push(...nor.slice(i * 3, i * 3 + 3));
			out.col.push(...col.slice(i * 4, i * 4 + 4));
			out.uv.push(0, 0);
			out.joints.push(joints[i]);
		}
		out.idx.push(map.get(i));
	}
	return out;
}

/** Curved spike: teeth, claws, horns, spines. */
export function spike(base, tip, radius, bone, color, opts = {}) {
	const { bend = [0, 0, 0], sides = 8, rings = 5, flat = 1, tipColor } = opts;
	const mesh = { pos: [], nor: [], col: [], uv: [], joints: [], idx: [] };
	const axis = tip.map((v, i) => v - base[i]);
	const len = Math.hypot(...axis);
	const d = axis.map((v) => v / len);
	const ref = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
	const cross = (a, b) => [
		a[1] * b[2] - a[2] * b[1],
		a[2] * b[0] - a[0] * b[2],
		a[0] * b[1] - a[1] * b[0],
	];
	const norm = (a) => a.map((v) => v / Math.hypot(...a));
	const s = norm(cross(d, ref));
	const t = cross(d, s);
	for (let r = 0; r <= rings; r++) {
		const f = r / rings;
		const rad = radius * (1 - f) ** 0.8;
		const c = base.map((v, i) => v + axis[i] * f + bend[i] * f * f);
		for (let k = 0; k < sides; k++) {
			const a = (k / sides) * Math.PI * 2;
			const dir = s.map(
				(v, i) => v * Math.cos(a) + t[i] * Math.sin(a) * flat,
			);
			mesh.pos.push(...c.map((v, i) => v + dir[i] * rad));
			mesh.nor.push(...norm(dir.map((v, i) => v + d[i] * (radius / len))));
			const tint = tipColor ? mix3(color, tipColor, f) : color;
			const shade = lerp(0.6, 1, f);
			mesh.col.push(...tint.slice(0, 3).map((v) => v * shade), color[3] ?? 0);
			mesh.uv.push(0, 0);
			mesh.joints.push({ [bone]: 1 });
			if (r < rings) {
				const a0 = r * sides + k;
				const a1 = r * sides + ((k + 1) % sides);
				mesh.idx.push(a0, a1, a0 + sides, a1, a1 + sides, a0 + sides);
			}
		}
	}
	// The winding depends on the frame, so make it agree with the normals.
	const [i0, i1, i2] = mesh.idx;
	const P = (i) => mesh.pos.slice(i * 3, i * 3 + 3);
	const e1 = P(i1).map((v, i) => v - P(i0)[i]);
	const e2 = P(i2).map((v, i) => v - P(i0)[i]);
	const face = cross(e1, e2);
	const nn = mesh.nor.slice(i0 * 3, i0 * 3 + 3);
	if (face[0] * nn[0] + face[1] * nn[1] + face[2] * nn[2] < 0)
		for (let i = 0; i < mesh.idx.length; i += 3)
			[mesh.idx[i + 1], mesh.idx[i + 2]] = [mesh.idx[i + 2], mesh.idx[i + 1]];
	return mesh;
}

/** Eyeball whose UV centre (0.5, 0.5) faces along `look`. */
export function eyeball(p, r, look, bone) {
	const mesh = { pos: [], nor: [], col: [], uv: [], joints: [], idx: [] };
	const W = 20;
	const H = 14;
	const l = Math.hypot(...look);
	const f = look.map((v) => v / l);
	// right = up x forward, so the texture's vertical stays upright
	const rl = Math.hypot(f[2], f[0]);
	const right = [f[2] / rl, 0, -f[0] / rl];
	const up = [
		f[1] * right[2] - f[2] * right[1],
		f[2] * right[0] - f[0] * right[2],
		f[0] * right[1] - f[1] * right[0],
	];
	for (let j = 0; j <= H; j++)
		for (let i = 0; i <= W; i++) {
			const a = (j / H) * Math.PI;
			const b = (i / W) * Math.PI * 2;
			const x = Math.sin(a) * Math.cos(b);
			const y = Math.sin(a) * Math.sin(b);
			const z = Math.cos(a);
			const n = [0, 1, 2].map((k) => right[k] * x + up[k] * y + f[k] * z);
			mesh.pos.push(...n.map((v, k) => p[k] + v * r));
			mesh.nor.push(...n);
			mesh.col.push(1, 1, 1, 0);
			mesh.uv.push(0.5 + x * (a / Math.PI) , 0.5 - y * (a / Math.PI));
			mesh.joints.push({ [bone]: 1 });
			if (j < H && i < W) {
				const q = j * (W + 1) + i;
				mesh.idx.push(q, q + W + 1, q + 1, q + 1, q + W + 1, q + W + 2);
			}
		}
	return mesh;
}

/**
 * Double-sided sheet for sails, wings and frills. `point(s, t)` returns
 * `{ p, bones, c }` for s, t in 0..1.
 */
export function sheet(cols, rows, point, thickness = 0.01) {
	const mesh = { pos: [], nor: [], col: [], uv: [], joints: [], idx: [] };
	const grid = [];
	for (let j = 0; j <= rows; j++)
		for (let i = 0; i <= cols; i++) grid.push(point(i / cols, j / rows));
	const G = (i, j) =>
		grid[clamp(j, 0, rows) * (cols + 1) + clamp(i, 0, cols)].p;
	for (const side of [1, -1]) {
		const start = mesh.pos.length / 3;
		for (let j = 0; j <= rows; j++)
			for (let i = 0; i <= cols; i++) {
				const g = grid[j * (cols + 1) + i];
				const du = G(i + 1, j).map((v, k) => v - G(i - 1, j)[k]);
				const dv = G(i, j + 1).map((v, k) => v - G(i, j - 1)[k]);
				let n = [
					du[1] * dv[2] - du[2] * dv[1],
					du[2] * dv[0] - du[0] * dv[2],
					du[0] * dv[1] - du[1] * dv[0],
				];
				const l = Math.hypot(...n) || 1;
				n = n.map((v) => (v / l) * side);
				mesh.pos.push(...g.p.map((v, k) => v + n[k] * thickness));
				mesh.nor.push(...n);
				mesh.col.push(...g.c.slice(0, 3), g.c[3] ?? 0);
				mesh.uv.push(i / cols, j / rows);
				mesh.joints.push(g.bones);
				if (i < cols && j < rows) {
					const q = start + j * (cols + 1) + i;
					const w = cols + 1;
					if (side > 0) mesh.idx.push(q, q + 1, q + w, q + 1, q + w + 1, q + w);
					else mesh.idx.push(q, q + w, q + 1, q + 1, q + w, q + w + 1);
				}
			}
	}
	return mesh;
}

export function merge(meshes) {
	const out = { pos: [], nor: [], col: [], uv: [], joints: [], idx: [] };
	for (const m of meshes) {
		const start = out.pos.length / 3;
		for (const k of ["pos", "nor", "col", "uv", "joints"])
			for (const v of m[k]) out[k].push(v);
		for (const i of m.idx) out.idx.push(i + start);
	}
	return out;
}
