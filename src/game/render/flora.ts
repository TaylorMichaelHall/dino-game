import * as THREE from "three";

type V3 = [number, number, number];

/** Tiny deterministic generator so every plant looks the same each visit. */
export function rng(seed: number) {
	let s = seed;
	return () => {
		s = (s * 16807) % 2147483647;
		return s / 2147483647;
	};
}

/** Collects coloured triangles. `sway` says how far the wind moves a vertex. */
class Builder {
	private pos: number[] = [];
	private col: number[] = [];
	private swayed: number[] = [];

	tri(a: V3, b: V3, c: V3, ca: THREE.Color, cb = ca, cc = ca) {
		this.pos.push(...a, ...b, ...c);
		for (const k of [ca, cb, cc]) this.col.push(k.r, k.g, k.b);
		for (const p of [a, b, c]) this.swayed.push(Math.max(0, p[1]));
	}
	quad(a: V3, b: V3, c: V3, d: V3, near: THREE.Color, far = near) {
		this.tri(a, b, c, near, near, far);
		this.tri(a, c, d, near, far, far);
	}
	/** Tapered tube along a list of points. */
	tube(
		path: V3[],
		radius: (t: number) => number,
		sides: number,
		base: THREE.Color,
		top = base,
	) {
		const ring = (i: number): V3[] => {
			const r = radius(i / (path.length - 1));
			return Array.from({ length: sides }, (_, k) => {
				const a = (k / sides) * Math.PI * 2;
				return [
					path[i][0] + Math.cos(a) * r,
					path[i][1],
					path[i][2] + Math.sin(a) * r,
				];
			});
		};
		for (let i = 0; i < path.length - 1; i++) {
			const [a, b] = [ring(i), ring(i + 1)];
			const c0 = base.clone().lerp(top, i / (path.length - 1));
			const c1 = base.clone().lerp(top, (i + 1) / (path.length - 1));
			for (let k = 0; k < sides; k++) {
				const n = (k + 1) % sides;
				this.quad(a[k], b[k], b[n], a[n], c0, c1);
			}
		}
	}
	/** Arching frond with paired leaflets. */
	frond(
		from: V3,
		angle: number,
		length: number,
		rise: number,
		droop: number,
		width: number,
		pairs: number,
		base: THREE.Color,
		tip: THREE.Color,
	) {
		const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
		const at = (t: number): V3 => [
			from[0] + dx * length * t,
			from[1] + rise * t - droop * t * t,
			from[2] + dz * length * t,
		];
		for (let i = 0; i < pairs; i++) {
			const t0 = 0.08 + (i / pairs) * 0.92;
			const t1 = t0 + 0.92 / pairs;
			const p = at(t0);
			const q = at(t1);
			const w =
				width * Math.sin(Math.PI * Math.min(1, t0 * 0.86 + 0.14)) ** 0.7;
			const c0 = base.clone().lerp(tip, t0);
			const c1 = c0.clone().lerp(tip, 0.55);
			for (const s of [-1, 1]) {
				const e: V3 = [
					(p[0] + q[0]) / 2 + dx * w * 0.55 - dz * w * s,
					(p[1] + q[1]) / 2 - w * 0.22,
					(p[2] + q[2]) / 2 + dz * w * 0.55 + dx * w * s,
				];
				this.tri(p, q, e, c0, c0, c1);
			}
		}
	}
	add(geometry: THREE.BufferGeometry, color: (p: V3) => THREE.Color) {
		const g = geometry.index ? geometry.toNonIndexed() : geometry;
		const p = g.getAttribute("position");
		const at = (i: number): V3 => [p.getX(i), p.getY(i), p.getZ(i)];
		for (let i = 0; i < p.count; i += 3) {
			const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
			this.tri(a, b, c, color(a), color(b), color(c));
		}
	}
	build(still = false) {
		const g = new THREE.BufferGeometry();
		g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
		g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
		g.setAttribute(
			"sway",
			new THREE.Float32BufferAttribute(
				still ? this.swayed.map(() => 0) : this.swayed,
				1,
			),
		);
		g.computeVertexNormals();
		return g;
	}
}

const C = (hex: string) => new THREE.Color(hex);

export function grass() {
	const b = new Builder();
	const r = rng(3);
	for (let i = 0; i < 11; i++) {
		const a = r() * 6.28;
		const d = r() * 0.16;
		const h = 0.16 + r() * 0.24;
		const lean = 0.05 + r() * 0.14;
		const w = 0.012 + r() * 0.01;
		const [x, z] = [Math.cos(a) * d, Math.sin(a) * d];
		const [lx, lz] = [Math.cos(a) * lean, Math.sin(a) * lean];
		const [px, pz] = [-Math.sin(a) * w, Math.cos(a) * w];
		const c0 = C("#213d18");
		const c1 = C("#5f9434").lerp(C("#98a548"), r() * 0.55);
		const m: V3 = [x + lx * 0.35, h * 0.6, z + lz * 0.35];
		b.quad(
			[x - px, 0, z - pz],
			[x + px, 0, z + pz],
			[m[0] + px * 0.8, m[1], m[2] + pz * 0.8],
			[m[0] - px * 0.8, m[1], m[2] - pz * 0.8],
			c0,
			c1,
		);
		b.tri(
			[m[0] - px * 0.8, m[1], m[2] - pz * 0.8],
			[m[0] + px * 0.8, m[1], m[2] + pz * 0.8],
			[x + lx, h, z + lz],
			c1,
		);
	}
	return b.build();
}

export function fern() {
	const b = new Builder();
	const r = rng(11);
	for (let i = 0; i < 13; i++) {
		const a = (i / 13) * 6.28 + r() * 0.4;
		const l = 0.5 + r() * 0.35;
		b.frond(
			[0, 0.02, 0],
			a,
			l,
			0.55 + r() * 0.45,
			0.55 + r() * 0.35,
			0.13,
			13,
			C("#2c5a22"),
			C("#86b83e"),
		);
	}
	return b.build();
}

export function palm(seed = 5) {
	const b = new Builder();
	const r = rng(seed);
	const lean = 0.5 + r() * 0.5;
	const h = 3.1;
	const path: V3[] = Array.from({ length: 9 }, (_, i) => {
		const t = i / 8;
		return [lean * t * t, h * t, 0.15 * Math.sin(t * 3)];
	});
	b.tube(
		path,
		(t) => 0.15 - t * 0.07 + (Math.round(t * 8) % 2 ? 0.012 : 0),
		7,
		C("#4e3a28"),
		C("#8a6b48"),
	);
	const top = path[8];
	for (let i = 0; i < 15; i++) {
		const a = (i / 15) * 6.28 + r() * 0.3;
		const up = i % 3 === 0;
		b.frond(
			top,
			a,
			1.35 + r() * 0.45,
			up ? 1.25 : 0.75,
			up ? 1.35 : 1.75,
			0.27,
			17,
			C("#2f5f24"),
			C("#7fb23e"),
		);
	}
	b.add(new THREE.IcosahedronGeometry(0.15, 0).translate(...top), () =>
		C("#6b4a24"),
	);
	return b.build();
}

/** Monkey-puzzle: bare trunk, umbrella crown. */
export function conifer(seed = 8) {
	const b = new Builder();
	const r = rng(seed);
	const h = 6.4;
	b.tube(
		[
			[0, -0.4, 0],
			[0.05, h * 0.3, 0],
			[0, h * 0.62, 0.05],
			[0.04, h, 0],
		],
		(t) => 0.24 * (1 - t * 0.75),
		7,
		C("#43332a"),
		C("#6d5340"),
	);
	for (let i = 0; i < 26; i++) {
		const t = i / 25;
		const y = h * (0.52 + t * 0.5);
		const a = i * 2.4 + r();
		const l = 1.75 * (1 - t * 0.72) * (0.8 + r() * 0.35);
		b.frond(
			[0, y, 0],
			a,
			l,
			0.35 + r() * 0.3,
			0.4,
			0.42 * (1 - t * 0.3),
			8,
			C("#1f4326"),
			C("#4f7f3c"),
		);
		b.frond(
			[0, y + 0.08, 0],
			a + 0.5,
			l * 0.7,
			0.6,
			0.35,
			0.36,
			6,
			C("#2a5530"),
			C("#6b9a45"),
		);
	}
	return b.build();
}

export function rock(seed = 2) {
	const b = new Builder();
	const r = rng(seed);
	const g = new THREE.IcosahedronGeometry(0.5, 2);
	const p = g.getAttribute("position");
	const dents = Array.from({ length: 9 }, () => ({
		n: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(),
		d: 0.26 + r() * 0.2,
	}));
	const v = new THREE.Vector3();
	for (let i = 0; i < p.count; i++) {
		v.fromBufferAttribute(p, i);
		// Slice flat facets off a ball
		for (const c of dents) {
			const over = v.dot(c.n) - c.d;
			if (over > 0) v.addScaledVector(c.n, -over);
		}
		p.setXYZ(i, v.x * 1.25, v.y * 0.95 + 0.12, v.z);
	}
	b.add(g, ([, y]) =>
		C("#5b5a58").lerp(C("#a39b8c"), Math.min(1, y * 1.6 + 0.25)),
	);
	return b.build(true);
}

export function snag() {
	const b = new Builder();
	const r = rng(21);
	const [c0, c1] = [C("#1d1715"), C("#4b3f3a")];
	b.tube(
		[
			[0, -0.2, 0],
			[0.08, 0.9, 0.04],
			[-0.06, 1.8, 0],
			[0.16, 2.7, 0.08],
		],
		(t) => 0.2 * (1 - t * 0.86),
		6,
		c0,
		c1,
	);
	for (let i = 0; i < 7; i++) {
		const y = 0.9 + i * 0.27;
		const a = i * 2.2 + r();
		const l = 0.85 - i * 0.07;
		b.tube(
			[
				[0, y, 0],
				[Math.cos(a) * l * 0.5, y + 0.12, Math.sin(a) * l * 0.5],
				[Math.cos(a) * l, y + 0.55, Math.sin(a) * l],
			],
			(t) => 0.055 * (1 - t * 0.85),
			4,
			c0,
			c1,
		);
	}
	return b.build(true);
}

export function mushroom() {
	const b = new Builder();
	b.tube(
		[
			[0, 0, 0],
			[0.05, 0.5, 0],
			[0, 1.0, 0],
		],
		(t) => 0.12 - t * 0.04,
		8,
		C("#7a8c80"),
		C("#cfe0c8"),
	);
	const cap = new THREE.LatheGeometry(
		[
			[0.07, 0.94],
			[0.55, 0.9],
			[0.62, 0.98],
			[0.5, 1.2],
			[0.26, 1.36],
			[0, 1.42],
		].map(([x, y]) => new THREE.Vector2(x, y)),
		14,
	);
	b.add(cap, ([, y]) => C("#2bd6b4").lerp(C("#1a5f8c"), (y - 0.9) * 2));
	return b.build();
}

export function crystal() {
	const b = new Builder();
	const r = rng(33);
	for (let i = 0; i < 6; i++) {
		const h = i === 0 ? 1.5 : 0.5 + r() * 0.65;
		const g = new THREE.CylinderGeometry(0.02, h * 0.16, h, 5, 2);
		g.translate(0, h / 2 - 0.1, 0);
		g.rotateZ(i === 0 ? 0.08 : (r() - 0.5) * 1.3);
		g.rotateY(r() * 6.28);
		b.add(g, ([, y]) => C("#5a35b8").lerp(C("#c79bff"), Math.min(1, y / 1.2)));
	}
	return b.build(true);
}

export function reed() {
	const b = new Builder();
	const r = rng(9);
	for (let i = 0; i < 9; i++) {
		const [x, z] = [(r() - 0.5) * 0.5, (r() - 0.5) * 0.5];
		const h = 0.7 + r() * 0.9;
		b.tube(
			[
				[x, 0, z],
				[x + 0.02, h * 0.5, z],
				[x + (r() - 0.5) * 0.2, h, z],
			],
			(t) => 0.022 * (1 - t * 0.5),
			4,
			C("#3f6430"),
			C("#a8b45e"),
		);
		b.add(new THREE.CapsuleGeometry(0.035, 0.14, 2, 5).translate(x, h, z), () =>
			C("#7a5230"),
		);
	}
	return b.build();
}

/** Half-buried ribcage of something enormous. */
export function ribs() {
	const b = new Builder();
	const [c0, c1] = [C("#8d8069"), C("#efe4c8")];
	for (let i = 0; i < 8; i++) {
		const s = Math.sin(((i + 1.2) / 10) * Math.PI);
		for (const side of [-1, 1]) {
			const path: V3[] = Array.from({ length: 8 }, (_, k) => {
				const a = (k / 7) * 2.5 - 0.35;
				return [
					i * 0.42 + Math.sin(a) * 0.12,
					Math.sin(a) * 1.5 * s + 0.1,
					side * (0.12 + (1 - Math.cos(a)) * 0.55 * s + (a > 1.5 ? 0 : 0)),
				];
			});
			b.tube(path, (t) => 0.075 * (1.1 - t * 0.7), 5, c1, c0);
		}
	}
	return b.build(true);
}
