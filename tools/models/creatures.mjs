import {
	Clay,
	clamp,
	eyeball,
	fbm,
	hex,
	lerp,
	merge,
	mix3,
	noise,
	resample,
	sheet,
	smooth,
	spike,
} from "./sculpt.mjs";

const SIDES = [
	["L", -1],
	["R", 1],
];
const IVORY = hex("#e9dcb8");
const GUM = hex("#7c2a2b");
const TONGUE = hex("#c4545a");
const CLAW = hex("#3a2f28");

/** Resample a labelled spine and blend its bones along the way. */
function spineChain(clay, controls, count, opts) {
	const pts = resample(
		controls.map((c) => c.slice(1)),
		count,
	);
	const bones = pts.map((_, i) => {
		const t = (i / (count - 1)) * (controls.length - 1);
		const k = Math.min(controls.length - 2, Math.floor(t));
		const f = t - k;
		const a = controls[k][0];
		const b = controls[k + 1][0];
		return a === b ? a : { [a]: 1 - f, [b]: f };
	});
	clay.chain(pts, bones, opts);
	return pts;
}

const bonesFromSpine = (controls, order, root) => {
	const find = (n) => controls.find((c) => c[0] === n).slice(1, 4);
	return order.map(([name, parent]) => ({
		name,
		parent,
		pos: name === root ? find(root) : find(name),
	}));
};

// ---------------------------------------------------------------- patterns

/**
 * Hide colouring shared by the living dinosaurs: dark back, pale belly and a
 * species-specific pattern over the top.
 */
function hide({
	back,
	flank = back,
	belly,
	mark,
	pattern = "stripe",
	density = 26,
	glow = null,
	bellyLine = -0.25,
	headPos,
}) {
	const [B, F, U, M] = [back, flank, belly, mark].map(hex);
	return (c) => {
		const [x, y, z] = c.p;
		const n1 = fbm(x * 5, y * 5, z * 5);
		const n2 = noise(x * 22, y * 22, z * 22);
		const body = c.tag("body");
		const limb = c.tag("limb");
		const head = c.tag("head");
		const up =
			body * c.dorsal +
			limb * lerp(0.1, 0.5, clamp(c.n[1] + 0.5)) +
			head * clamp((y - headPos[1]) * 3.4 + 0.22, -1, 1);
		const lower = smooth(
			bellyLine + 0.16,
			bellyLine - 0.2,
			up + (n1 - 0.5) * 0.35 + c.n[1] * 0.18 * body,
		);
		let col = mix3(F, B, smooth(0.05, 0.75, up + (n1 - 0.5) * 0.5));
		col = mix3(col, M, (n2 - 0.4) * 0.28);

		let m = 0;
		const wob = (n1 - 0.5) * 1.8 + c.dorsal * 0.45;
		if (pattern === "stripe") {
			const band = Math.sin(c.u * density * 2.6 + wob * 2.2);
			m = smooth(-0.05, 0.48, band) * smooth(-0.34, 0.12, up) * body;
			const leg = Math.sin(y * density * 1.15 + wob * 2.4);
			m += smooth(0.25, 0.7, leg) * limb * 0.75 * smooth(0.05, 0.35, y);
			m +=
				smooth(0.3, 0.75, Math.sin((x - headPos[0]) * density * 0.9 + n1 * 4)) *
				head *
				smooth(0, 0.5, up) *
				0.55;
		} else if (pattern === "spot") {
			const cell = noise(x * 11 + n1 * 2, y * 11, z * 11);
			m = smooth(0.52, 0.66, cell) * smooth(-0.3, 0.3, up);
		} else if (pattern === "mottle") {
			const blot = fbm(x * 7 + 4, y * 7, z * 7);
			m = smooth(0.42, 0.62, blot + up * 0.34) * smooth(-0.05, 0.55, up);
		}
		col = mix3(col, M, clamp(m) * 0.98);
		col = mix3(col, U, lower * (1 - limb * 0.82));
		// Broken lateral stripe and dark stockings follow the rig in the rest pose.
		const line = Math.abs(up + 0.12 + (n1 - 0.5) * 0.42);
		col = mix3(col, U, body * smooth(0.14, 0.025, line) * smooth(0.34, 0.6, n2) * 0.85);
		col = mix3(col, M, limb * smooth(0.52, 0.14, y) * 0.92);
		// Belly folds
		const fold = Math.sin(c.u * 150) * 0.5 + 0.5;
		const k = 1 - lower * body * fold * 0.16;
		const g = glow ? glow(c) : 0;
		return [col[0] * k, col[1] * k, col[2] * k, g];
	};
}

// ---------------------------------------------------------------- theropods

function theropod(s) {
	const clay = new Clay(s.voxel ?? 0.021);
	const bones = [];
	const horn = [];
	const eyes = [];
	const sheets = [];
	const spine = s.spine;
	bones.push(
		...bonesFromSpine(
			spine,
			[
				["hips", null],
				["spine", "hips"],
				["chest", "spine"],
				["neck1", "chest"],
				["neck2", "neck1"],
				["tail1", "hips"],
				["tail2", "tail1"],
				["tail3", "tail2"],
				["tail4", "tail3"],
				["tail5", "tail4"],
			],
			"hips",
		),
	);
	const robot = !!s.robot;
	const pts = spineChain(clay, spine, 34, {
		k: 0.05,
		sz: s.flat ?? 1.22,
		tag: "body",
	});

	// Head, built around its own origin then pitched into place
	const H = s.head;
	const hp = H.pos;
	const S = H.size;
	const cos = Math.cos(H.pitch ?? 0);
	const sin = Math.sin(H.pitch ?? 0);
	const T = (x, y, z) => [
		hp[0] + (x * cos - y * sin) * S,
		hp[1] + (x * sin + y * cos) * S,
		z * S,
	];
	const L = H.length;
	bones.push(
		{ name: "head", parent: "neck2", pos: T(0, 0, 0) },
		{ name: "jaw", parent: "head", pos: T(0.08, -0.13, 0) },
	);
	const hd = { tag: "head", k: 0.06 * S };
	clay.cone(T(-0.02, 0.02, 0), T(0.3, 0.05, 0), 0.23 * S, 0.215 * S, "head", hd);
	const snoutH = H.snoutH ?? 0.15;
	clay.cone(T(0.28, 0.03, 0), T(L, -0.005, 0), 0.2 * S, snoutH * S, "head", {
		...hd,
		sz: H.narrow ?? 1.2,
	});
	if (H.bulge)
		clay.ball(T(L, 0.0, 0), H.bulge * S, "head", { ...hd, sz: 0.95 });
	for (const [, z] of SIDES) {
		clay.cone(
			T(0.14, 0.183, z * 0.155),
			T(0.435, 0.122, z * 0.164),
			0.05 * S,
			0.04 * S,
			"head",
			{ ...hd, k: 0.05 * S },
		);
		clay.cone(
			T(0.44, 0.12, z * 0.09),
			T(L - 0.02, snoutH * 0.62, z * 0.06),
			0.04 * S,
			0.032 * S,
			"head",
			hd,
		);
		// Sweep the cheekbone under the socket, tapering into the muzzle.
		clay.cone(T(0.04, -0.04, z * 0.14), T(0.34, -0.042, z * 0.157),
			0.129 * S, 0.052 * S, "head", hd);
		if (s.quills) {
			for (let i = 0; i < 7; i++) {
				const x = 0.23 - i * 0.055;
				const y = 0.22 - i * 0.012;
				horn.push(spike(T(x, y, z * 0.075), T(x - 0.32, y + 0.18 - i * 0.018, z * 0.13),
					0.061 * S, "head", hex("#40202a"),
					{ bend: [-0.04, -0.075, 0], flat: 0.42, tipColor: hex("#ff9935") }));
			}
		}
		clay.cut(T(L + 0.04, snoutH * 0.45, z * 0.085), 0.03 * S, { k: 0.02 });
		clay.cut(T(0.31, 0.075, z * 0.235), 0.06 * S, { k: 0.05 });
		if (H.horns)
			clay.cone(
				T(0.3, 0.17, z * 0.12),
				T(0.195, 0.413, z * 0.18),
				0.092 * S,
				0.012 * S,
				"head",
				{ ...hd, tag: "crest" },
			);
	}
	// Flat palate with a dark gum line
	const mouthY = -0.1;
	const lip = (x, y) => {
		const lx = ((x - hp[0]) * cos + (y - hp[1]) * sin) / S;
		return lx;
	};
	clay.plane(T(0.5, mouthY, 0), [sin, -cos, 0], {
		k: 0.02 * S,
		where: (x, y) => lip(x, y) > 0.17,
	});

	// Legs
	const G = s.leg;
	for (const [side, z] of SIDES) {
		const w = G.width * z;
		const [hip, knee, ankle, foot] = G.joints.map(([x, y], i) => [
			x,
			y,
			w * [0.8, 1.05, 1.02, 1.04][i],
		]);
		bones.push(
			{ name: `thigh${side}`, parent: "hips", pos: hip },
			{ name: `shin${side}`, parent: `thigh${side}`, pos: knee },
			{ name: `foot${side}`, parent: `shin${side}`, pos: ankle },
			{ name: `toes${side}`, parent: `foot${side}`, pos: foot },
		);
		const o = { tag: "limb", k: 0.075 };
		const R = G.radii;
		clay.cone(hip, knee, R[0], R[1], `thigh${side}`, {
			...o,
			sz: 1.35,
			k: 0.1,
		});
		const calf = knee.map((v, i) => lerp(v, ankle[i], 0.32));
		calf[0] -= R[2] * 0.32;
		clay.cone(knee, calf, R[1] * 0.92, R[2] * 1.05, `shin${side}`, o);
		clay.cone(calf, ankle, R[2] * 1.05, R[3], `shin${side}`, o);
		clay.cone(ankle, foot, R[3] * 0.98, R[3] * 0.92, `foot${side}`, {
			...o,
			k: 0.05,
		});
		const tl = G.toe;
		if (s.quills) {
			const knuckle = [foot[0] + 0.105, 0.155, foot[2] - z * 0.06];
			clay.cone(foot, knuckle, 0.043, 0.036, `toes${side}`, o);
			horn.push(spike(knuckle, [knuckle[0] + 0.2, 0.235, knuckle[2]], 0.039,
				`toes${side}`, CLAW, {bend: [-0.08,-0.16,0]}));
		}
		for (const a of [-0.42, 0, 0.42]) {
			const len = tl * (a === 0 ? 1.12 : 0.95);
			const mid = [
				foot[0] + Math.cos(a) * len * 0.55,
				foot[1] * 0.92 + 0.01,
				foot[2] + Math.sin(a) * len * 0.62,
			];
			const end = [
				foot[0] + Math.cos(a) * len,
				R[3] * 0.42,
				foot[2] + Math.sin(a) * len,
			];
			const tr = R[3] * 0.62;
			clay.cone(foot, mid, tr * 1.1, tr, `toes${side}`, { ...o, k: 0.035 });
			clay.cone(mid, end, tr, tr * 0.72, `toes${side}`, { ...o, k: 0.02 });
			const tip = [
				end[0] + Math.cos(a) * tl * 0.38,
				0.008,
				end[2] + Math.sin(a) * tl * 0.38,
			];
			horn.push(
				spike(
					[end[0], end[1] + 0.01, end[2]],
					tip,
					tr * 0.62,
					`toes${side}`,
					robot ? hex("#aab4c0") : s.claw ? hex(s.claw) : CLAW,
					{ bend: [0, 0.02, 0] },
				),
			);
		}

		// Arms
		const A = s.arm;
		const [sh, el, wr] = A.joints.map(([x, y, zz]) => [x, y, zz * z]);
		bones.push(
			{ name: `arm${side}`, parent: "chest", pos: sh },
			{ name: `fore${side}`, parent: `arm${side}`, pos: el },
			{ name: `hand${side}`, parent: `fore${side}`, pos: wr },
		);
		const ar = A.r;
		clay.cone(sh, el, ar * 1.5, ar, `arm${side}`, { ...o, k: 0.06 });
		clay.cone(el, wr, ar * 1.02, ar * 0.72, `fore${side}`, { ...o, k: 0.03 });
		for (const f of A.fingers ?? [-0.3, 0.3]) {
			const end = [wr[0] + ar * 1.5, wr[1] - ar * 0.9, wr[2] + f * ar * 2.4];
			clay.cone(wr, end, ar * 0.5, ar * 0.36, `hand${side}`, { ...o, k: 0.02 });
			horn.push(
				spike(
					end,
					[end[0] + ar * 0.9, end[1] - ar * 1.3, end[2]],
					ar * 0.33,
					`hand${side}`,
					robot ? hex("#aab4c0") : s.claw ? hex(s.claw) : CLAW,
					{ bend: [-ar * 0.4, 0, 0] },
				),
			);
		}
	}

	if (s.folds)
		clay.displace = (x, y, z) => {
			const n = noise(x * 9, y * 9, z * 9);
			return (
				Math.sin((x * 1.1 + y * 0.9) * 46 + n * 5) * 0.0015 * s.folds +
				(n - 0.5) * 0.009 * s.folds
			);
		};

	// Lower jaw
	const jaw = new Clay((s.voxel ?? 0.021) * 0.72);
	const open = -(H.open ?? 0.12);
	const jc = Math.cos(open);
	const js = Math.sin(open);
	const J = (x, y, z) => {
		const dx = x - 0.08;
		const dy = y + 0.13;
		return T(0.08 + dx * jc - dy * js, -0.13 + dx * js + dy * jc, z);
	};
	const jl = L - 0.05;
	const jr = H.jawR ?? 0.085;
	const jo = { tag: "jaw", k: 0.05 * S };
	jaw.cone(J(0.0, -0.1, 0), J(0.32, -0.205, 0), 0.165 * S, jr * 1.4 * S, "jaw", {
		...jo,
		sz: 0.9,
	});
	jaw.cone(
		J(0.3, -0.21, 0),
		J(jl, -0.185, 0),
		jr * 1.35 * S,
		jr * S,
		"jaw",
		{ ...jo, sz: (H.narrow ?? 1.2) * 0.9 },
	);
	const jt = open;
	const ca = Math.cos((H.pitch ?? 0) + jt);
	const sa = Math.sin((H.pitch ?? 0) + jt);
	jaw.plane(J(0.4, -0.15, 0), [-sa, ca, 0], { k: 0.015 * S });

	// Stretch the folds at the corners of the mouth as the jaw opens.
	for (const [, side] of SIDES) {
		sheets.push(sheet(8, 6, (u, v) => {
			const x = lerp(0.11, 0.355, u) - 0.048 * Math.sin(v * Math.PI);
			const z = side * lerp(0.12, 0.072, u);
			const top = T(x, -0.075, z);
			const bottom = J(x, -0.18, z);
			return {
				p: top.map((value, i) => lerp(value, bottom[i], v)),
				bones: {head: 1 - v, jaw: v},
				c: mix3(hex("#391022"), TONGUE, u ** 3),
			};
		}, 0.004));
	}
	sheets.push(sheet(16, 6, (u, v) => {
		const arch = Math.sin(Math.PI * u);
		const z = (2 * v - 1) * jr * 0.59;
		return {
			p: J(lerp(0.15, jl, u), -0.163 + arch * (0.052 - Math.abs(z) * 0.48), z),
			bones: {jaw: 1},
			c: mix3(GUM, TONGUE, arch),
		};
	}, 0.006));

	// Teeth, set by probing the finished surfaces
	const N = H.teeth ?? 8;
	const width = (x) =>
		lerp(0.2, snoutH, clamp((x - 0.28) / (L - 0.28))) / (H.narrow ?? 1.2);
	const down = [-sin, cos, 0];
	for (const [, z] of SIDES)
		for (let i = 0; i < N; i++) {
			const x = lerp(0.36, L + snoutH * 0.55, (i + 0.4) / N);
			const over = clamp((x - L) / (snoutH * 0.7));
			const zz = z * width(x) * 0.8 * Math.sqrt(1 - over * over);
			const big = (H.tooth ?? 0.055) * (0.78 + 0.38 * hash(i * 3.7)) * S;
			const up = clay.surface(T(x, mouthY - 0.12, zz), down, 0.5);
			if (up)
				horn.push(
					spike(
						[up[0] + down[0] * 0.02 * S, up[1] + down[1] * 0.02 * S, up[2]],
						[up[0] - down[0] * big * 1.32, up[1] - down[1] * big * 1.32, up[2] * 0.98],
						big * 0.44,
						"head",
						robot ? hex("#c9d2dc") : IVORY,
						{ bend: [-big * 0.3, 0, 0], sides: 6, rings: 3 },
					),
				);
			const lx = lerp(0.38, jl + jr * 0.6, (i + 0.1) / N);
			const lw =
				(lerp(jr * 1.35, jr, clamp((lx - 0.3) / (jl - 0.3))) /
					((H.narrow ?? 1.2) * 0.9)) *
				0.78;
			const lo = clamp((lx - jl) / (jr * 0.8));
			const upv = [-sa, ca, 0];
			const from = J(lx, 0.05, z * lw * Math.sqrt(1 - lo * lo));
			const hit = jaw.surface(from, [-upv[0], -upv[1], 0], 0.6);
			if (hit)
				horn.push(
					spike(
						[hit[0] - upv[0] * 0.015 * S, hit[1] - upv[1] * 0.015 * S, hit[2]],
						[hit[0] + upv[0] * big * 0.91, hit[1] + upv[1] * big * 0.91, hit[2]],
						big * 0.32,
						"jaw",
						robot ? hex("#c9d2dc") : IVORY,
						{ sides: 6, rings: 3 },
					),
				);
		}

	// Eyes
	const er = (H.eye ?? 0.062) * S;
	for (const [, z] of SIDES) {
		const hit = clay.surface(T(0.31, 0.075, z * 0.6), [0, 0, -z], 1);
		if (hit)
			eyes.push(
				eyeball(
					[hit[0], hit[1], hit[2] - z * er * 0.34],
					er,
					[0.42, 0.1, z],
					"head",
				),
			);
	}

	// Ridge of scutes down the back
	if (s.scutes) {
		const { count, size, color } = s.scutes;
		for (let i = 0; i < count; i++) {
			const t = lerp(0.12, 0.93, i / (count - 1));
			const q = t * (pts.length - 1);
			const a = pts[Math.floor(q)];
			const b = pts[Math.min(pts.length - 1, Math.floor(q) + 1)];
			const f = q - Math.floor(q);
			const c = a.map((v, k) => lerp(v, b[k], f));
			const tx = b[0] - a[0];
			const ty = b[1] - a[1];
			const l = Math.hypot(tx, ty);
			const nrm = [-ty / l, tx / l];
			const h = size * (0.55 + 0.6 * Math.sin(t * Math.PI)) * (i % 2 ? 0.75 : 1);
			const top = [c[0] + nrm[0] * c[3], c[1] + nrm[1] * c[3]];
			const ctx = clay.context(top[0], top[1], 0);
			const bone = Object.entries(ctx.bones).sort((m, n) => n[1] - m[1])[0][0];
			horn.push(
				spike(
					[top[0] - nrm[0] * h * 0.3, top[1] - nrm[1] * h * 0.3, 0],
					[top[0] + nrm[0] * h - 0.4 * h, top[1] + nrm[1] * h, 0],
					h * 0.62,
					bone,
					hex(color),
					{ flat: 1, tipColor: hex(s.scutes.tip ?? color), sides: 6, rings: 3 },
				),
			);
		}
	}

	// Sail
	if (s.sail) {
		const { from, to, height, color, rib, glow } = s.sail;
		const [C, R] = [hex(color), hex(rib)];
		const names = spine.map((c) => c[0]);
		sheets.push(
			sheet(
				64,
				14,
				(a, b) => {
					const t = lerp(from, to, a);
					const q = t * (pts.length - 1);
					const i = Math.floor(q);
					const f = q - i;
					const base = pts[i].map((v, k) =>
						lerp(v, pts[Math.min(i + 1, pts.length - 1)][k], f),
					);
					const profile = Math.sin(Math.PI * a ** 0.92) ** 0.62;
					const ribs = Math.abs(Math.sin(a * Math.PI * 11));
					const h = height * profile * (1 - 0.105 * ribs * b);
					const k = t * (names.length - 1);
					const n = Math.min(names.length - 2, Math.floor(k));
					const w = k - n;
					const bones =
						names[n] === names[n + 1]
							? { [names[n]]: 1 }
							: { [names[n]]: 1 - w, [names[n + 1]]: w };
					const spineLine = 1 - smooth(0.05, 0.4, ribs);
					const y0 = base[1] + base[3] * 0.72;
					const z = Math.sin(a * Math.PI * 22) * 0.006;
					const edge = glow ? hex("#58ffe3") : hex("#ffba36");
					const band = smooth(0.16, 0.04, Math.abs(b - 0.68 + ribs * 0.12));
					let c = mix3(C, edge, band * 0.92 + smooth(0.87, 1, b));
					c = mix3(c, R, spineLine * 0.9);
					c = mix3(c, hex("#2b120c"), smooth(0.72, 0.88, b) * (1 - smooth(0.88, 1, b)) * 0.9);
					c = mix3(c, R, smooth(0.35, 0, b) * 0.35);
					const n1 = noise(a * 34, b * 9, 2);
					const crack = glow
						? smooth(
								0.1,
								0.01,
								Math.abs(noise(a * 12 + n1 * 0.8, b * 6, 7) - 0.5),
							) *
								0.9 +
							spineLine * 0.45 * smooth(0, 0.9, b)
						: 0;
					return {
						p: [base[0] - b * h * 0.2, y0 + h * b, z],
						bones,
						c: [...c, clamp(crack)],
					};
				},
				0.014,
			),
		);
	}

	const headColor = s.color({ ...s, headPos: hp });
	const jawTop = (c) => c.n[0] * -sa + c.n[1] * ca;
	const palate = (c) => c.n[0] * sin - c.n[1] * cos;
	return {
		bones,
		skin: [
			clay.mesh(
				(c) => {
					const base = headColor(c);
					if (robot) return base;
					const x = lip(...c.p);
					const y = ((c.p[1] - hp[1]) * cos - (c.p[0] - hp[0]) * sin) / S;
					const mask = smooth(0.12, 0.045, Math.abs(y - 0.078 + 0.19 * (x - 0.31))) *
						smooth(0.59, 0.36, x) * c.tag("head");
					const face = mix3(base, hex("#180f19"), mask * 0.96);
					const brow = smooth(0.14, 0.19, y + (x - 0.31) * 0.2) * smooth(0.51, 0.34, x) * smooth(0.01, 0.24, x) * c.tag("head");
					const tint = mix3(face, hex(s.brow ?? "#edab43"), clamp(brow * 0.68 + c.tag("crest")));
					const inside =
						c.tag("head") *
						smooth(0.75, 0.93, palate(c)) *
						smooth(0.16, 0.22, lip(...c.p));
					return [...mix3(tint, GUM, inside), base[3]];
				},
				{ triangles: s.triangles ?? 14500 },
			),
			jaw.mesh(
				(c) => {
					const base = headColor({
						...c,
						tag: (t) => (t === "head" ? 1 : 0),
					});
					if (robot) return base;
					const m = smooth(0.7, 0.93, jawTop(c));
					const mid = 1 - smooth(0.02, 0.07, Math.abs(c.p[2]) / S);
					return [...mix3(base, mix3(GUM, TONGUE, mid), m), 0];
				},
				{ triangles: 2200 },
			),
			...sheets,
		],
		horn,
		eyes,
	};
}
function hash(n) {
	const s = Math.sin(n * 91.7) * 43758.5;
	return s - Math.floor(s);
}

const living = (o) => (s) => hide({ ...o, headPos: s.headPos });

const TREX = {
	folds: 1,
	flat: 1.12,
	spine: [
		["tail5", -2.35, 1.0, 0, 0.018],
		["tail5", -2.0, 0.98, 0, 0.055],
		["tail4", -1.62, 1.0, 0, 0.1],
		["tail3", -1.25, 1.05, 0, 0.15],
		["tail2", -0.9, 1.1, 0, 0.205],
		["tail1", -0.58, 1.15, 0, 0.265],
		["hips", -0.22, 1.2, 0, 0.335],
		["spine", 0.14, 1.21, 0, 0.36],
		["chest", 0.5, 1.33, 0, 0.33],
		["neck1", 0.78, 1.55, 0, 0.245],
		["neck2", 0.94, 1.78, 0, 0.215],
		["neck2", 1.08, 1.93, 0, 0.215],
	],
	head: {
		pos: [1.14, 1.98, 0],
		size: 1.08,
		length: 0.72,
		pitch: -0.04,
		open: 0.2,
		snoutH: 0.187,
		narrow: 1.12,
		bulge: 0.16,
		tooth: 0.06,
		jawR: 0.095,
		eye: 0.074,
	},
	leg: {
		width: 0.27,
		joints: [
			[-0.2, 1.12],
			[0.08, 0.72],
			[-0.2, 0.34],
			[-0.06, 0.075],
		],
		radii: [0.31, 0.185, 0.145, 0.092],
		toe: 0.21,
	},
	arm: {
		joints: [
			[0.66, 1.26, 0.25],
			[0.7, 1.05, 0.31],
			[0.86, 0.97, 0.29],
		],
		r: 0.048,
	},
};
const with_ = (base, over) => ({
	...base,
	...over,
	head: { ...base.head, ...over.head },
	leg: { ...base.leg, ...over.leg },
	arm: { ...base.arm, ...over.arm },
});

export const trex = () =>
	theropod(
		with_(TREX, {
			color: living({
				back: "#14534a",
				flank: "#72aa42",
				belly: "#d9c08e",
				mark: "#082b2b",
				density: 33,
			}),
			scutes: { count: 31, size: 0.088, color: "#103831", tip: "#b9d95b" },
		}),
	);

export const superTrex = () =>
	theropod(
		with_(TREX, {
			folds: 1,
			brow: "#53eafa",
			triangles: 14000,
			head: { size: 1.2, open: 0.62, tooth: 0.082, pitch: 0.1, jawR: 0.1 },
			color: living({
				back: "#12223e",
				flank: "#257787",
				belly: "#cdb27c",
				mark: "#091325",
				density: 30,
			}),
			scutes: { count: 24, size: 0.195, color: "#113951", tip: "#83ffff" },
			claw: "#d8c9a0",
		}),
	);

const RAPTOR = {
	folds: 0.4,
	flat: 1.28,
	spine: [
		["tail5", -2.3, 1.36, 0, 0.015],
		["tail5", -1.95, 1.3, 0, 0.035],
		["tail4", -1.58, 1.24, 0, 0.06],
		["tail3", -1.22, 1.18, 0, 0.09],
		["tail2", -0.88, 1.14, 0, 0.13],
		["tail1", -0.56, 1.12, 0, 0.175],
		["hips", -0.24, 1.12, 0, 0.225],
		["spine", 0.08, 1.12, 0, 0.245],
		["chest", 0.4, 1.23, 0, 0.225],
		["neck1", 0.62, 1.45, 0, 0.15],
		["neck2", 0.7, 1.74, 0, 0.13],
		["neck2", 0.82, 1.94, 0, 0.14],
	],
	head: {
		pos: [0.88, 1.98, 0],
		size: 0.86,
		length: 0.78,
		pitch: -0.1,
		open: 0.1,
		snoutH: 0.1,
		narrow: 1.3,
		tooth: 0.04,
		jawR: 0.066,
		eye: 0.08,
		teeth: 10,
	},
	leg: {
		width: 0.2,
		joints: [
			[-0.2, 1.05],
			[0.1, 0.72],
			[-0.22, 0.36],
			[-0.04, 0.055],
		],
		radii: [0.2, 0.11, 0.08, 0.048],
		toe: 0.17,
	},
	arm: {
		joints: [
			[0.5, 1.2, 0.17],
			[0.46, 0.95, 0.24],
			[0.74, 0.88, 0.22],
		],
		r: 0.044,
		fingers: [-0.45, 0, 0.45],
	},
};
export const raptor = () =>
	theropod(
		with_(RAPTOR, {
			quills: true,
			color: living({
				back: "#953720",
				flank: "#df7720",
				belly: "#f0dcae",
				mark: "#331932",
				density: 30,
			}),
		}),
	);

export const allo = () =>
	theropod(
		with_(TREX, {
			folds: 0.7,
			flat: 1.25,
			spine: TREX.spine.map(([n, x, y, z, r], i) => [
				n,
				x * 1.03,
				y + (i < 5 ? 0.12 - i * 0.02 : 0),
				z,
				r * (i < 6 ? 0.86 : i > 8 ? 0.84 : 0.84),
			]),
			head: {
				size: 0.98,
				length: 0.74,
				open: 0.1,
				horns: true,
				narrow: 1.35,
				bulge: 0,
				snoutH: 0.13,
				pitch: -0.12,
				tooth: 0.045,
			},
			leg: { radii: [0.24, 0.13, 0.1, 0.062], width: 0.23 },
			arm: {
				joints: [
					[0.64, 1.28, 0.2],
					[0.62, 1.0, 0.28],
					[0.86, 0.9, 0.25],
				],
				r: 0.052,
				fingers: [-0.45, 0, 0.45],
			},
			color: living({
				back: "#ae201d",
				flank: "#d57738",
				belly: "#cbb98a",
				mark: "#471634",
				pattern: "mottle",
			}),
			scutes: { count: 25, size: 0.119, color: "#80192b", tip: "#ff9339" },
		}),
	);

const SPINO = {
	folds: 0.6,
	flat: 1.2,
	spine: [
		["tail5", -2.5, 0.92, 0, 0.018],
		["tail5", -2.15, 0.95, 0, 0.05],
		["tail4", -1.75, 1.0, 0, 0.09],
		["tail3", -1.35, 1.06, 0, 0.135],
		["tail2", -0.98, 1.1, 0, 0.185],
		["tail1", -0.62, 1.13, 0, 0.24],
		["hips", -0.24, 1.16, 0, 0.295],
		["spine", 0.18, 1.18, 0, 0.32],
		["chest", 0.58, 1.28, 0, 0.29],
		["neck1", 0.9, 1.5, 0, 0.195],
		["neck2", 1.08, 1.74, 0, 0.165],
		["neck2", 1.24, 1.88, 0, 0.165],
	],
	head: {
		pos: [1.3, 1.92, 0],
		size: 0.92,
		length: 1.05,
		pitch: -0.12,
		open: 0.24,
		snoutH: 0.085,
		narrow: 1.32,
		bulge: 0.1,
		tooth: 0.05,
		jawR: 0.066,
		eye: 0.062,
		teeth: 13,
	},
	leg: {
		width: 0.25,
		joints: [
			[-0.2, 1.08],
			[0.08, 0.68],
			[-0.2, 0.32],
			[-0.05, 0.065],
		],
		radii: [0.26, 0.155, 0.12, 0.076],
		toe: 0.19,
	},
	arm: {
		joints: [
			[0.72, 1.2, 0.23],
			[0.68, 0.94, 0.3],
			[0.96, 0.84, 0.27],
		],
		r: 0.058,
		fingers: [-0.45, 0, 0.45],
	},
};
const SPINO_HIDE = {
	back: "#14434b",
	flank: "#439489",
	belly: "#ead7a8",
	mark: "#092836",
	density: 28,
};
export const spino = () =>
	theropod(
		with_(SPINO, {
			color: living(SPINO_HIDE),
			sail: {
				from: 0.37,
				to: 0.8,
				height: 0.86,
				color: "#c2481c",
				rib: "#7a2710",
			},
		}),
	);
export const superSpino = () =>
	theropod(
		with_(SPINO, {
			triangles: 13000,
			head: { size: 1.02, open: 0.5, tooth: 0.066 },
			color: living({ ...SPINO_HIDE, back: "#251942", flank: "#55519e", mark: "#130d2a" }),
			sail: {
				from: 0.3,
				to: 0.82,
				height: 1.05,
				color: "#32798d",
				rib: "#15122d",
				glow: true,
			},
			scutes: { count: 16, size: 0.06, color: "#2b3a38", tip: "#8ff5e6" },
			claw: "#d8c9a0",
		}),
	);

// ---------------------------------------------------------------- robots

/** Plated steel with panel lines, rivets and hot vents. */
function steel(s) {
	const base = hex("#293f5d");
	const dark = hex("#080e1c");
	const light = hex("#d4e8f3");
	return (c) => {
		const [x, y, z] = c.p;
		const panel = noise(
			Math.floor(c.u * 34),
			Math.floor(c.dorsal * 2.2 + 4),
			z > 0 ? 1 : 0,
		);
		const shell = c.tag("body") * smooth(0.06, 0.24, c.dorsal);
		let col = mix3(base, light, 0.08 * panel + shell * 0.72);
		const trim = smooth(0.13, 0.045, Math.abs(c.dorsal - 0.16)) * c.tag("body");
		col = mix3(col, hex("#ff6616"), Math.max(trim, c.tag("plate")));
		const joint = c.tag("joint");
		const core = c.tag("core");
		col = mix3(col, dark, core * 0.85);
		col = mix3(col, light, joint * 0.4);
		const groove = s.groove(c);
		col = mix3(col, dark, groove * 0.85);
		col = col.map((v) => v * lerp(0.75, 1.1, fbm(x * 6, y * 6, z * 6)));
		const vent = c.tag("vent");
		if (vent > 0.5) return [0.55, 0.03, 0.01, 1];
		return [...col, 0];
	};
}

function armour(clay, { rings = 30, depth = 0.014 } = {}) {
	const body = clay.prims.filter((q) => q.tag === "body");
	const groove = (c) => {
		if (c.tag("body") < 0.6) return 0;
		const f = Math.abs(((c.u * rings) % 1) - 0.5) * 2;
		const side = Math.abs(Math.sin(c.dorsal * 2.6 + 0.4));
		return Math.max(smooth(0.84, 0.96, f), smooth(0.13, 0.05, side));
	};
	const out = { t: 0 };
	clay.displace = (x, y, z) => {
		let best = 1e9;
		let u = 0;
		let dorsal = 0;
		for (const q of body) {
			const d = clay.primDistance(q, x, y, z, out);
			if (d < best) {
				best = d;
				u = lerp(q.u[0], q.u[1], out.t);
				dorsal =
					(y - lerp(q.a[1], q.b[1], out.t)) / lerp(q.ra, q.rb, out.t);
			}
		}
		if (best > 0.06) return 0;
		const f = Math.abs(((u * rings) % 1) - 0.5) * 2;
		const side = Math.abs(Math.sin(dorsal * 2.6 + 0.4));
		return (
			Math.max(smooth(0.82, 0.95, f), smooth(0.14, 0.06, side)) * depth
		);
	};
	return groove;
}

function robotLimb(clay, bones, horn, side, z, L) {
	const n = L.names.map((b) => b + side);
	const P = L.joints.map(([x, y, w]) => [x, y, w * z]);
	L.names.forEach((_, i) => {
		bones.push({
			name: n[i],
			parent: i ? n[i - 1] : L.parent,
			pos: P[i],
		});
	});
	const o = { k: 0.01 };
	const R = L.radii;
	for (let i = 0; i < P.length - 1; i++) {
		const a = P[i];
		const b = P[i + 1];
		clay.cone(a, b, R[i] * 0.55, R[i + 1] * 0.55, n[i], { ...o, tag: "core" });
		// Bevelled casing wrapped round the piston
		const mid = a.map((v, k) => lerp(v, b[k], 0.46));
		const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
		const rot = Math.atan2(b[1] - a[1], b[0] - a[0]);
		clay.box(
			mid,
			[len * 0.33, R[i] * (i ? 0.92 : 1.05), R[i] * (i ? 0.72 : 0.62)],
			n[i],
			{ rot, round: 0.035, tag: "plate" },
		);
		clay.disc(a, R[i] * 0.98, R[i] * 0.92, n[i], { round: 0.02 });
		clay.disc(
			[a[0], a[1], a[2] + z * R[i] * 0.95],
			R[i] * 0.55,
			0.022,
			n[i],
			{ tag: "core" },
		);
		clay.disc(
			[a[0], a[1], a[2] + z * R[i] * 1.0],
			R[i] * 0.3,
			0.03,
			n[i],
			{ tag: i === 0 ? "vent" : "joint" },
		);
	}
	const f = P[P.length - 1];
	const last = n[n.length - 1];
	const fr = R[R.length - 1];
	if (L.hand) {
		clay.box(f, [fr * 1.1, fr * 0.8, fr * 0.8], last, { round: 0.02 });
		for (const t of [-0.6, 0, 0.6])
			horn.push(
				spike(
					[f[0] + fr, f[1], f[2] + t * fr],
					[f[0] + fr * 2.1, f[1] - fr * 1.5, f[2] + t * fr],
					fr * 0.32,
					last,
					hex("#c3ccd6"),
					{ sides: 6, rings: 3, bend: [-fr * 0.5, 0, 0] },
				),
			);
		return;
	}
	clay.box([f[0] + fr * 0.5, fr * 0.62, f[2]], [fr * 1.3, fr * 0.62, fr * 1.05], last, {
		round: 0.03,
	});
	for (const t of [-0.62, 0, 0.62]) {
		const b = [f[0] + fr * 1.7, fr * 0.42, f[2] + t * fr];
		clay.box(b, [fr * 0.5, fr * 0.4, fr * 0.25], last, { round: 0.02 });
		horn.push(
			spike(
				[b[0] + fr * 0.35, b[1], b[2]],
				[b[0] + fr * 1.05, 0.01, b[2]],
				fr * 0.26,
				last,
				hex("#c3ccd6"),
				{ sides: 6, rings: 3 },
			),
		);
	}
}

function backVents(clay, pts, spine, range, count) {
	for (let i = 0; i < count; i++) {
		const t = lerp(range[0], range[1], i / (count - 1));
		const q = pts[Math.round(t * (pts.length - 1))];
		const bone = spine[Math.round(t * (spine.length - 1))][0];
		const y = q[1] + q[3];
		clay.box([q[0], y + 0.025, 0], [0.075, 0.075, 0.1], bone, { round: 0.02, tag: "plate" });
		clay.box([q[0], y + 0.095, 0], [0.045, 0.02, 0.07], bone, {
			round: 0.008,
			tag: "vent",
		});
		for (const [, z] of SIDES)
			clay.box(
				[q[0], q[1] + q[3] * 0.3, z * q[3] * 0.86],
				[0.05, 0.022, 0.03],
				bone,
				{ round: 0.008, tag: i % 2 ? "vent" : "plate" },
			);
	}
}

const spineBones = (spine) =>
	bonesFromSpine(
		spine,
		[
			["hips", null],
			["spine", "hips"],
			["chest", "spine"],
			["neck1", "chest"],
			["neck2", "neck1"],
			["tail1", "hips"],
			["tail2", "tail1"],
			["tail3", "tail2"],
			["tail4", "tail3"],
			["tail5", "tail4"],
		],
		"hips",
	);

/** Robot skull: slab-sided snout, visor eyes and a piston jaw. */
function robotHead(clay, jaw, bones, horn, eyes, H) {
	const { pos, size: S, length: L } = H;
	const T = (x, y, z) => [pos[0] + x * S, pos[1] + y * S, z * S];
	bones.push(
		{ name: "head", parent: "neck2", pos },
		{ name: "jaw", parent: "head", pos: T(0.1, -0.12, 0) },
	);
	const mid = (0.1 + L) / 2;
	const plate = { tag: "plate", k: 0.02 * S };
	clay.box(T(0.08, 0.05, 0), [0.2 * S, 0.17 * S, 0.17 * S], "head", {
		round: 0.08 * S,
		rot: -0.12,
	});
	clay.cone(T(0.16, 0.04, 0), T(L, -0.01, 0), 0.19 * S, 0.095 * S, "head", {
		...plate,
		sz: 1.18,
	});
	clay.box(T(L + 0.02, -0.0, 0), [0.09 * S, 0.075 * S, 0.075 * S], "head", {
		round: 0.03 * S,
		rot: -0.15,
	});
	clay.box(T(mid + 0.02, 0.15, 0), [(L - 0.1) * 0.46 * S, 0.035 * S, 0.055 * S], "head", {
		round: 0.02 * S,
		rot: -0.2,
	});
	clay.plane(T(0.4, -0.085, 0), [0, -1, 0], {
		k: 0.01,
		where: (x) => x > pos[0] + 0.17 * S,
	});
	for (const [, z] of SIDES) {
		clay.disc(T(0.08, -0.07, z * 0.19), 0.11 * S, 0.035 * S, "head");
		clay.disc(T(0.08, -0.07, z * 0.23), 0.055 * S, 0.02 * S, "head", {
			tag: "vent",
		});
		clay.box(T(0.33, 0.16, z * 0.12), [0.16 * S, 0.03 * S, 0.05 * S], "head", {
			round: 0.015,
			rot: -0.28,
		});
		clay.box(T(L * 0.72 + 0.06, 0.03, z * 0.115), [0.1 * S, 0.02 * S, 0.02 * S], "head", {
			round: 0.006,
			tag: "core",
		});
		eyes.push(
			eyeball(T(0.33, 0.08, z * 0.135), 0.052 * S, [0.5, 0, z], "head"),
		);
	}
	jaw.box(T(mid + 0.02, -0.2, 0), [(L - 0.06) * 0.5 * S, 0.05 * S, 0.085 * S], "jaw", {
		round: 0.03 * S,
		rot: -0.16,
	});
	jaw.box(T(0.14, -0.15, 0), [0.1 * S, 0.08 * S, 0.13 * S], "jaw", {
		round: 0.03 * S,
	});
	if (H.teeth)
		for (const [, z] of SIDES)
			for (let i = 0; i < H.teeth; i++) {
				const x = lerp(0.32, L + 0.05, i / (H.teeth - 1));
				horn.push(
					spike(
						T(x, -0.06, z * lerp(0.13, 0.05, i / (H.teeth - 1))),
						T(x, -0.16, z * lerp(0.13, 0.05, i / (H.teeth - 1))),
						0.026 * S,
						"head",
						hex("#d5dde6"),
						{ sides: 4, rings: 1 },
					),
					spike(
						T(x - 0.04, -0.17 - x * 0.12, z * 0.068),
						T(x - 0.04, -0.09 - x * 0.12, z * 0.068),
						0.024 * S,
						"jaw",
						hex("#d5dde6"),
						{ sides: 4, rings: 1 },
					),
				);
			}
}

function robot({ spine, rings, head, legs, vents, extra, triangles = 15000 }) {
	const clay = new Clay(0.02);
	const jaw = new Clay(0.018);
	const bones = spineBones(spine);
	const horn = [];
	const eyes = [];
	const pts = spineChain(clay, spine, 40, { k: 0.02, sz: 1.12, tag: "body" });
	robotHead(clay, jaw, bones, horn, eyes, head);
	for (const L of legs)
		for (const [side, z] of SIDES) robotLimb(clay, bones, horn, side, z, L);
	backVents(clay, pts, spine, vents[0], vents[1]);
	extra?.({ clay, horn, bones, pts });
	const groove = armour(clay, { rings });
	const color = steel({ groove });
	return {
		bones,
		metal: [
			clay.mesh(color, { triangles, sharp: 0.012 }),
			jaw.mesh(color, { triangles: 1500, sharp: 0.012 }),
		],
		horn,
		eyes,
	};
}

export const roboAllo = () =>
	robot({
		spine: TREX.spine.map(([n, x, y, z, r], i) => [
			n,
			x,
			y,
			z,
			r * (i > 8 ? 0.82 : 0.92),
		]),
		rings: 26,
		vents: [[0.32, 0.72], 6],
		head: { pos: [1.14, 1.96, 0], size: 1.12, length: 0.72, teeth: 8 },
		legs: [
			{
				names: ["thigh", "shin", "foot", "toes"],
				parent: "hips",
				joints: [
					[-0.2, 1.14, 0.3],
					[0.1, 0.72, 0.32],
					[-0.2, 0.36, 0.32],
					[-0.06, 0.09, 0.32],
				],
				radii: [0.25, 0.15, 0.11, 0.1],
			},
			{
				names: ["arm", "fore", "hand"],
				parent: "chest",
				joints: [
					[0.62, 1.28, 0.28],
					[0.68, 1.02, 0.3],
					[0.86, 0.92, 0.28],
				],
				radii: [0.1, 0.065, 0.05],
				hand: true,
			},
		].map((l) => l),
		extra: () => {},
	});

const quadLegs = (hipX, chestX, y, w, r) => [
	{
		names: ["thigh", "shin", "foot"],
		parent: "hips",
		joints: [
			[hipX, y, w],
			[hipX + 0.08, y * 0.52, w * 1.04],
			[hipX, 0.13, w * 1.04],
		],
		radii: [r, r * 0.68, r * 0.6],
	},
	{
		names: ["arm", "fore", "hand"],
		parent: "chest",
		joints: [
			[chestX, y * 0.96, w],
			[chestX - 0.06, y * 0.5, w * 1.04],
			[chestX + 0.02, 0.13, w * 1.04],
		],
		radii: [r * 0.95, r * 0.64, r * 0.58],
	},
];

const BRACHIO_SPINE = [
	["tail5", -2.3, 0.55, 0, 0.02],
	["tail5", -1.95, 0.58, 0, 0.05],
	["tail4", -1.6, 0.66, 0, 0.09],
	["tail3", -1.25, 0.78, 0, 0.14],
	["tail2", -0.92, 0.9, 0, 0.2],
	["tail1", -0.6, 1.0, 0, 0.27],
	["hips", -0.25, 1.06, 0, 0.35],
	["spine", 0.12, 1.1, 0, 0.38],
	["chest", 0.5, 1.2, 0, 0.35],
	["neck1", 0.82, 1.55, 0, 0.2],
	["neck2", 0.98, 2.05, 0, 0.14],
	["neck2", 1.12, 2.55, 0, 0.115],
];
export const roboBrachio = () =>
	robot({
		spine: BRACHIO_SPINE,
		rings: 32,
		vents: [[0.3, 0.72], 6],
		head: { pos: [1.14, 2.66, 0], size: 0.78, length: 0.56 },
		legs: quadLegs(-0.28, 0.52, 0.92, 0.29, 0.21),
	});

const CERA_SPINE = [
	["tail5", -2.15, 0.62, 0, 0.02],
	["tail5", -1.85, 0.66, 0, 0.055],
	["tail4", -1.5, 0.74, 0, 0.1],
	["tail3", -1.18, 0.84, 0, 0.155],
	["tail2", -0.88, 0.92, 0, 0.22],
	["tail1", -0.58, 0.97, 0, 0.3],
	["hips", -0.25, 1.0, 0, 0.38],
	["spine", 0.12, 1.02, 0, 0.42],
	["chest", 0.48, 0.99, 0, 0.38],
	["neck1", 0.76, 1.0, 0, 0.28],
	["neck2", 0.92, 1.02, 0, 0.25],
	["neck2", 1.05, 1.0, 0, 0.23],
];
export const roboTriceratops = () =>
	robot({
		spine: CERA_SPINE,
		rings: 24,
		vents: [[0.32, 0.7], 6],
		head: { pos: [1.12, 0.96, 0], size: 1.12, length: 0.62 },
		legs: quadLegs(-0.3, 0.46, 0.82, 0.32, 0.23),
		triangles: 16000,
		extra: ({ clay, horn }) => {
			// Frill: a fan of overlapping plates, tipped with spikes
			const c = [1.02, 1.12, 0];
			const n = 9;
			for (let i = 0; i < n; i++) {
				const a = lerp(-1.75, 1.75, i / (n - 1));
				const dir = [-0.42, Math.cos(a) * 0.9, Math.sin(a)];
				const at = (r) => c.map((v, k) => v + dir[k] * r);
				clay.cone(at(0.2), at(0.5), 0.09, 0.105, "head", {
					tag: "plate",
					k: 0.008,
				});
				if (i % 2 === 0)
					clay.ball(at(0.42).map((v, k) => v + [0.09, 0, 0][k]), 0.04, "head", {
						tag: "vent",
						k: 0.005,
					});
				horn.push(
					spike(at(0.55), at(0.78), 0.062, "head", hex("#8d99a6"), {
						tipColor: hex("#e8eef5"),
					}),
				);
			}
			for (const [, z] of SIDES)
				horn.push(
					spike(
						[1.42, 1.16, z * 0.15],
						[2.12, 1.56, z * 0.3],
						0.085,
						"head",
						hex("#8d99a6"),
						{ bend: [0.06, 0.16, 0], tipColor: hex("#f2f7fc"), rings: 8, sides: 12 },
					),
				);
			horn.push(
				spike([1.86, 1.02, 0], [2.02, 1.32, 0], 0.07, "head", hex("#8d99a6"), {
					bend: [0.06, 0.02, 0],
					tipColor: hex("#f2f7fc"),
				}),
				spike([1.88, 0.9, 0], [2.0, 0.66, 0], 0.09, "head", hex("#5d6874"), {
					bend: [-0.02, 0, 0],
				}),
			);
		},
	});

/** Living long-neck that wanders the distant valley. */
export const brachio = () => {
	const clay = new Clay(0.026);
	const eyes = [];
	const bones = spineBones(BRACHIO_SPINE);
	spineChain(clay, BRACHIO_SPINE, 26, { k: 0.08, sz: 1.15, tag: "body" });
	const hp = [1.14, 2.66, 0];
	bones.push(
		{ name: "head", parent: "neck2", pos: hp },
		{ name: "jaw", parent: "head", pos: hp },
	);
	clay.cone([1.12, 2.64, 0], [1.42, 2.6, 0], 0.13, 0.085, "head", {
		tag: "head",
	});
	clay.ball([1.23, 2.702, 0], 0.117, "head", { tag: "head" });
	clay.cone([1.24, 2.57, 0], [1.41, 2.545, 0], 0.087, 0.072, "jaw", { tag: "head" });
	for (const [, z] of SIDES) {
		clay.cut([1.415, 2.647, z * 0.067], 0.026, { k: 0.009 });
		eyes.push(eyeball([1.219, 2.666, z * 0.103], 0.046, [0.35, 0, z], "head"));
	}
	for (const L of quadLegs(-0.28, 0.52, 0.92, 0.27, 0.19))
		for (const [side, z] of SIDES) {
			const P = L.joints.map(([x, y, w]) => [x, y, w * z]);
			L.names.forEach((n, i) => {
				bones.push({
					name: n + side,
					parent: i ? L.names[i - 1] + side : L.parent,
					pos: P[i],
				});
			});
			for (let i = 0; i < 2; i++)
				clay.cone(P[i], P[i + 1], L.radii[i], L.radii[i + 1], L.names[i] + side, {
					tag: "limb",
				});
			for (const a of [-0.65, 0, 0.65])
				clay.ball([P[2][0] + 0.13 * Math.cos(a), 0.056, P[2][2] + Math.sin(a) * 0.135],
					0.056, L.names[2] + side, {tag: "nail", k: 0.012});
			clay.ball([P[2][0] + 0.03, 0.1, P[2][2]], 0.13, L.names[2] + side, {
				tag: "limb",
			});
		}
	const color = hide({
		back: "#224651",
		flank: "#53a49a",
		belly: "#c9bd98",
		mark: "#103342",
		pattern: "mottle",
		headPos: hp,
	});
	return { bones, skin: [clay.mesh((c) => {
		const mouth = smooth(0.022, 0.005, Math.abs(c.p[1] - 2.563)) * smooth(1.26, 1.37, c.p[0]);
		const base = mix3(color(c), CLAW, mouth);
		return [...mix3(base, IVORY, c.tag("nail")), 0];
	}, { triangles: 11500, sharp: 0.014 })], horn: [], eyes };
};

// ---------------------------------------------------------------- mosasaur

export const mosa = () => {
	const spine = [
		["tail5", -2.35, 1.12, 0, 0.05],
		["tail5", -2.0, 1.02, 0, 0.08],
		["tail4", -1.62, 0.98, 0, 0.135],
		["tail3", -1.25, 0.99, 0, 0.2],
		["tail2", -0.88, 1.02, 0, 0.265],
		["tail1", -0.5, 1.05, 0, 0.32],
		["hips", -0.1, 1.07, 0, 0.36],
		["spine", 0.3, 1.08, 0, 0.375],
		["chest", 0.68, 1.09, 0, 0.35],
		["neck1", 0.98, 1.12, 0, 0.29],
		["neck2", 1.2, 1.14, 0, 0.26],
		["neck2", 1.38, 1.14, 0, 0.24],
	];
	const clay = new Clay(0.026);
	const jaw = new Clay(0.02);
	const bones = spineBones(spine);
	const horn = [];
	const eyes = [];
	spineChain(clay, spine, 34, { k: 0.05, sz: 1.1, tag: "body" });
	const hp = [1.42, 1.14, 0];
	bones.push(
		{ name: "head", parent: "neck2", pos: hp },
		{ name: "jaw", parent: "head", pos: [1.45, 1.02, 0] },
	);
	const o = { tag: "head", k: 0.07 };
	clay.cone([1.42, 1.15, 0], [1.72, 1.16, 0], 0.235, 0.17, "head", o);
	clay.cone([1.7, 1.15, 0], [2.42, 1.09, 0], 0.17, 0.075, "head", {
		...o,
		sz: 1.2,
	});
	clay.plane([1.8, 1.045, 0], [0.04, -1, 0], {
		k: 0.02,
		where: (x) => x > 1.56,
	});
	const j = [Math.cos(-0.2), Math.sin(-0.2)];
	const J = (x, y, z) => [1.45 + x * j[0] - y * j[1], 1.0 + x * j[1] + y * j[0], z];
	jaw.cone(J(0, -0.05, 0), J(0.3, -0.05, 0), 0.17, 0.12, "jaw", {
		tag: "head",
		sz: 0.95,
	});
	jaw.cone(J(0.3, -0.05, 0), J(0.88, -0.03, 0), 0.12, 0.06, "jaw", {
		tag: "head",
		sz: 1.1,
	});
	jaw.plane(J(0.4, 0.01, 0), [-j[1], j[0], 0], { k: 0.015 });
	for (const [side, z] of SIDES) {
		clay.cone([1.6, 1.31, z * 0.1], [1.84, 1.27, z * 0.085], 0.04, 0.035, "head", o);
		clay.cut([1.72, 1.21, z * 0.2], 0.05, { k: 0.04 });
		const hit = clay.surface([1.72, 1.21, z * 0.6], [0, 0, -z], 1);
		if (hit)
			eyes.push(
				eyeball([hit[0], hit[1], hit[2] - z * 0.02], 0.062, [0.35, 0.05, z], "head"),
			);
		for (let i = 0; i < 13; i++) {
			const x = lerp(1.72, 2.46, i / 12);
			const w = lerp(0.135, 0.045, i / 12) * z;
			const h = 0.07 + 0.03 * hash(i);
			horn.push(
				spike([x, 1.06, w], [x - 0.02, 1.06 - h, w], 0.02, "head", IVORY, {
					sides: 6,
					rings: 2,
				}),
				spike(
					J(lerp(0.3, 0.9, i / 12), -0.01, w * 0.9),
					J(lerp(0.3, 0.9, i / 12) - 0.01, h * 0.8, w * 0.9),
					0.018,
					"jaw",
					IVORY,
					{ sides: 6, rings: 2 },
				),
			);
		}
		// Flippers
		for (const [name, parent, at, len, r] of [
			["arm", "chest", [0.72, 0.86, 0.24], 0.72, 0.13],
			["thigh", "hips", [-0.32, 0.84, 0.22], 0.52, 0.1],
		]) {
			const a = [at[0], at[1], at[2] * z];
			const b = [a[0] - len * 0.42, a[1] - len * 0.3, a[2] + z * len * 0.55];
			const c = [b[0] - len * 0.52, b[1] - len * 0.16, b[2] + z * len * 0.35];
			const [n1, n2] = name === "arm" ? ["arm", "fore"] : ["thigh", "shin"];
			bones.push(
				{ name: n1 + side, parent, pos: a },
				{ name: n2 + side, parent: n1 + side, pos: b },
			);
			clay.cone(a, b, r * 1.1, r * 1.35, [n1 + side, n2 + side], {
				tag: "limb",
				sy: 1.9,
				k: 0.07,
			});
			clay.cone(b, c, r * 1.35, r * 0.3, n2 + side, {
				tag: "limb",
				sy: 2.3,
				k: 0.05,
			});
		}
	}
	// Swept ridge blends into the back and follows the torso.
	clay.cone([-0.12, 1.34, 0], [-0.43, 1.66, 0], 0.19, 0.015, "hips", {
		tag: "fin", sz: 3, k: 0.075,
	});
	// Tail fluke
	clay.cone([-2.15, 1.05, 0], [-2.72, 1.68, 0], 0.13, 0.03, "tail5", {
		tag: "limb",
		sz: 2.6,
		k: 0.08,
	});
	clay.cone([-2.1, 1.02, 0], [-2.6, 0.6, 0], 0.12, 0.03, "tail5", {
		tag: "limb",
		sz: 2.6,
		k: 0.08,
	});
	const color = hide({
		back: "#10234a",
		flank: "#16859a",
		belly: "#e6e2c8",
		mark: "#081239",
		pattern: "spot",
		bellyLine: -0.3,
		headPos: [1.42, 1.13, 0],
	});
	return {
		bones,
		skin: [
			clay.mesh(
				(c) => {
					const base = mix3(color(c), hex("#10234a"), c.tag("fin"));
					const mask = smooth(0.115, 0.035, Math.abs(c.p[1] - 1.21)) * c.tag("head");
					const pal =
						c.tag("head") * smooth(0.8, 0.95, -c.n[1]) * smooth(1.56, 1.64, c.p[0]);
					return [...mix3(mix3(base, hex("#08132b"), mask), GUM, pal), 0];
				},
				{ triangles: 10000 },
			),
			jaw.mesh(
				(c) => {
					const m = smooth(0.75, 0.93, c.n[1] * j[0] - c.n[0] * j[1]);
					const base = mix3(hex("#e6e2c8"), hex("#16859a"), smooth(0.95, 1.02, c.p[1]) * 0.5);
					return [...mix3(base, mix3(GUM, TONGUE, 0.5), m), 0];
				},
				{ triangles: 2000 },
			),
		],
		horn,
		eyes,
	};
};

// ---------------------------------------------------------------- flyers

function flyer(s) {
	const spine = [
		["tail2", -0.95, 0.98, 0, 0.02],
		["tail1", -0.7, 1.0, 0, 0.055],
		["hips", -0.4, 1.02, 0, 0.12],
		["spine", -0.1, 1.05, 0, 0.17],
		["chest", 0.2, 1.1, 0, 0.18],
		["neck1", 0.45, 1.2, 0, 0.12],
		["neck2", 0.45 + s.neck * 0.5, 1.2 + s.neck * 0.3, 0, 0.09],
		["neck2", 0.45 + s.neck, 1.2 + s.neck * 0.5, 0, 0.095],
	];
	const clay = new Clay(0.02);
	const bones = bonesFromSpine(
		spine,
		[
			["hips", null],
			["spine", "hips"],
			["chest", "spine"],
			["neck1", "chest"],
			["neck2", "neck1"],
			["tail1", "hips"],
			["tail2", "tail1"],
		],
		"hips",
	);
	const horn = [];
	const eyes = [];
	const sheets = [];
	spineChain(clay, spine, 24, { k: 0.04, sz: 1.05, tag: "body" });
	const hx = 0.45 + s.neck + 0.04;
	const hy = 1.2 + s.neck * 0.5 + 0.03;
	bones.push(
		{ name: "head", parent: "neck2", pos: [hx, hy, 0] },
		{ name: "jaw", parent: "head", pos: [hx + 0.1, hy - 0.05, 0] },
	);
	const o = { tag: "head", k: 0.04 };
	clay.cone([hx, hy, 0], [hx + 0.2, hy, 0], 0.125, 0.1, "head", o);
	clay.cone([hx + 0.16, hy + 0.01, 0], [hx + s.beak, hy - 0.03, 0], 0.095, 0.012, "head", {
		tag: "beak",
		k: 0.03,
		sz: 1.5,
	});
	const B = s.beak * 0.92;
	clay.cone([hx + 0.08, hy - 0.08, 0], [hx + 0.35, hy - 0.13, 0], 0.06, 0.045, "jaw", {
		tag: "beak",
		k: 0.015,
		sz: 1.4,
	});
	clay.cone([hx + 0.35, hy - 0.13, 0], [hx + B, hy - 0.17, 0], 0.045, 0.01, "jaw", {
		tag: "beak",
		k: 0.01,
		sz: 1.4,
	});
	const crest = resample(s.crest, 9);
	for (let i = 0; i < 8; i++)
		clay.cone(
			[hx + crest[i][0], hy + crest[i][1], 0],
			[hx + crest[i + 1][0], hy + crest[i + 1][1], 0],
			crest[i][2],
			crest[i + 1][2],
			"head",
			{ tag: "crest", k: 0.03, sz: 2 },
		);
	const cols = Object.fromEntries(
		Object.entries(s.colors).map(([k, v]) => [k, hex(v)]),
	);
	for (const [side, z] of SIDES) {
		const hit = clay.surface([hx + 0.15, hy + 0.035, z * 0.5], [0, 0, -z], 1);
		if (hit)
			eyes.push(
				eyeball([hit[0], hit[1], hit[2] - z * 0.012], 0.042, [0.4, 0.05, z], "head"),
			);
		// Wing spar: shoulder, elbow, wrist, tip
		const W = [
			[0.22, 1.16, 0.12],
			[0.02, 1.2, 0.55],
			[0.34, 1.24, 1.05],
			[-0.35, 1.2, s.span],
		].map((p) => [p[0], p[1], p[2] * z]);
		const names = [`wing${side}`, `wingB${side}`, `wingC${side}`];
		for (let i = 0; i < 3; i++) {
			bones.push({
				name: names[i],
				parent: i ? names[i - 1] : "chest",
				pos: W[i],
			});
			const r = [0.06, 0.045, 0.034, 0.008];
			clay.cone(W[i], W[i + 1], r[i], r[i + 1], names[i], {
				tag: "spar",
				k: 0.03,
			});
		}
		for (let i = 0; i < 3; i++)
			horn.push(
				spike(
					[W[2][0] + 0.02, W[2][1], W[2][2] - z * i * 0.03],
					[W[2][0] + 0.15, W[2][1] - 0.05, W[2][2] - z * i * 0.05],
					0.016,
					names[1],
					CLAW,
					{ sides: 5, rings: 2 },
				),
			);
		const spar = (t) => {
			const k = Math.min(2, Math.floor(t * 3));
			const f = t * 3 - k;
			return {
				p: W[k].map((v, i) => lerp(v, W[k + 1][i], f)),
				bone: k,
				f,
			};
		};
		sheets.push(
			sheet(
				36,
				12,
				(t, v) => {
					const a = spar(t);
					// Trailing edge sweeps from the hip out to the wingtip, scalloped
					const back = [
						lerp(-0.62, W[3][0], t ** 0.8),
						lerp(0.98, W[3][1], t),
						lerp(0.1 * z, W[3][2], t),
					];
					const scallop = Math.abs(Math.sin(t * Math.PI * 3)) * 0.12 * (1 - t);
					back[0] += scallop;
					const p = a.p.map((q, i) => lerp(q, back[i], v));
					p[1] += Math.sin(v * Math.PI) * 0.035;
					const bones = {};
					const names2 = ["chest", ...names];
					const blend = smooth(0.7, 1, a.f);
					if (a.bone < 2) {
						bones[names2[a.bone + 1]] = 1 - blend * 0.5;
						bones[names2[a.bone + 2]] = blend * 0.5;
					} else bones[names2[3]] = 1;
					const body = smooth(0.2, 0, t) * v;
					for (const k in bones) bones[k] *= 1 - body;
					bones.spine = (bones.spine || 0) + body;
					const vein = smooth(0.5, 0.95, Math.abs(Math.sin(t * 26 + v * 3)));
					let c = mix3(cols.wing, cols.wingEdge, smooth(0.55, 1, v) * 0.8);
					c = mix3(c, cols.wingRoot, smooth(0.35, 0, v) * 0.8);
					const border = v + 0.09 * Math.cos(28 * t + 2 * v);
					c = mix3(c, cols.wingRoot, vein * 0.36);
					c = mix3(c, cols.belly, smooth(0.095, 0.02, Math.abs(border - 0.68)));
					c = mix3(c, cols.wingEdge, smooth(0.76, 0.83, border));
					c = mix3(c, cols.wingRoot, smooth(0.88, 0.98, v));
					return { p, bones, c: [...c, 0] };
				},
				0.008,
			),
		);
		// Little trailing legs
		const lh = [-0.42, 0.95, z * 0.09];
		const lk = [-0.68, 0.84, z * 0.14];
		const lf = [-0.98, 0.86, z * 0.14];
		bones.push(
			{ name: `thigh${side}`, parent: "hips", pos: lh },
			{ name: `shin${side}`, parent: `thigh${side}`, pos: lk },
		);
		clay.cone(lh, lk, 0.06, 0.04, `thigh${side}`, { tag: "limb", k: 0.03 });
		clay.cone(lk, lf, 0.038, 0.024, `shin${side}`, { tag: "limb", k: 0.02 });
		for (const t of [-1, 0, 1])
			horn.push(
				spike(
					lf,
					[lf[0] - 0.13, lf[1] - 0.03, lf[2] + t * 0.05],
					0.022,
					`shin${side}`,
					CLAW,
					{ sides: 5, rings: 2 },
				),
			);
	}
	return {
		bones,
		skin: [
			clay.mesh(
				(c) => {
					const n = fbm(c.p[0] * 7, c.p[1] * 7, c.p[2] * 7);
					const up = c.dorsal + (n - 0.5) * 0.7;
					let col = mix3(cols.belly, cols.back, smooth(-0.45, 0.05, up));
					const neck = smooth(0.72, 0.85, c.u) * c.tag("body");
					col = mix3(col, cols.neck, neck * smooth(-0.35, 0.05, up));
					col = mix3(col, cols.neck, c.tag("head") * smooth(-0.6, 0.2, c.n[1]));
					col = mix3(col, cols.limb, Math.max(c.tag("limb"), c.tag("spar")));
					col = mix3(col, cols.beak, c.tag("beak"));
					const bars = Math.sin((c.p[1] - hy) * 42 + c.p[0] * 5);
					col = mix3(col, mix3(cols.crest, cols.belly, smooth(0.35, 0.88, bars)), c.tag("crest"));
					col = mix3(col, cols.wingRoot, c.tag("beak") * smooth(0.69, 0.88, (c.p[0] - hx) / s.beak));
					col = mix3(col, CLAW, c.tag("head") * smooth(0.08, 0.03, Math.abs(c.p[1] - hy - 0.035)));
					col = mix3(
						col,
						cols.limb,
						smooth(0.55, 0.75, noise(c.p[0] * 13, c.p[1] * 13, c.p[2] * 13)) *
							0.35 *
							(1 - c.tag("beak")),
					);
					return [...col, 0];
				},
				{ triangles: 8000 },
			),
			...sheets,
		],
		horn,
		eyes,
	};
}
export const ptero = () =>
	flyer({
		neck: 0.18,
		beak: 0.86,
		span: 2.15,
		crest: [
			[0.12, 0.08, 0.05],
			[-0.12, 0.2, 0.06],
			[-0.42, 0.36, 0.035],
			[-0.62, 0.44, 0.01],
		],
		colors: {
			back: "#8a3d14",
			belly: "#e9b865",
			neck: "#a8501c",
			limb: "#5a2410",
			beak: "#e8872e",
			crest: "#d8361c",
			wing: "#d99a48",
			wingEdge: "#61223c",
			wingRoot: "#32182b",
		},
	});
export const quetz = () =>
	flyer({
		neck: 0.62,
		beak: 1.05,
		span: 2.6,
		crest: [
			[0.24, 0.06, 0.05],
			[0.14, 0.2, 0.09],
			[-0.02, 0.34, 0.08],
			[-0.12, 0.42, 0.03],
		],
		colors: {
			back: "#7a4524",
			belly: "#f1d9a0",
			neck: "#1c6fd0",
			limb: "#4d2c18",
			beak: "#f4c98a",
			crest: "#f07a1a",
			wing: "#ef6a18",
			wingEdge: "#174b81",
			wingRoot: "#7a3a1a",
		},
	});

export const mergeParts = merge;
