import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { PickupKind } from "../sim/rules.ts";
import type { Coin, Pickup } from "../sim/World.ts";
import { wx, wy } from "./space";

export const PICKUP_COLOR: Record<PickupKind, string> = {
	BONE: "#ffd978",
	DIAMOND: "#8ea2ff",
	EMERALD: "#2dd4a8",
	ROBOT: "#7dd3fc",
	MAGNET: "#ff6257",
	QUETZAL: "#5db8ff",
	GRAVITY_FLIP: "#b56bff",
	DIRECTION_FLIP: "#21f0ff",
	TOXIC_WASTE: "#8dff1f",
	BURNING: "#ff7a1f",
	LIGHTNING: "#ffe93b",
};

const indexed = (g: THREE.BufferGeometry) => {
	if (!g.index)
		g.setIndex(
			Array.from({ length: g.getAttribute("position").count }, (_, i) => i),
		);
	return g;
};

/** Gold piece stamped with a three-toed footprint on both sides. */
function coinGeometry() {
	const parts: THREE.BufferGeometry[] = [
		new THREE.LatheGeometry(
			[
				[0, -0.02],
				[0.088, -0.02],
				[0.094, -0.032],
				[0.118, -0.032],
				[0.126, -0.02],
				[0.126, 0.02],
				[0.118, 0.032],
				[0.094, 0.032],
				[0.088, 0.02],
				[0, 0.02],
			].map(([x, y]) => new THREE.Vector2(x, y)),
			28,
		).rotateX(Math.PI / 2),
	];
	for (const side of [1, -1]) {
		for (const a of [-0.55, 0, 0.55]) {
			const toe = new THREE.CapsuleGeometry(0.011, 0.042, 3, 6);
			toe
				.translate(0, 0.032, 0)
				.rotateZ(-a)
				.translate(0, -0.012, side * 0.021);
			parts.push(toe);
		}
		parts.push(
			new THREE.SphereGeometry(0.021, 10, 6)
				.scale(1, 1, 0.5)
				.translate(0, -0.028, side * 0.021),
		);
	}
	return mergeGeometries(parts.map(indexed));
}

export class Coins {
	readonly mesh: THREE.InstancedMesh;
	private m = new THREE.Matrix4();
	private e = new THREE.Euler();
	private q = new THREE.Quaternion();
	private p = new THREE.Vector3();
	private s = new THREE.Vector3(1.12, 1.12, 1.12);

	constructor() {
		this.mesh = new THREE.InstancedMesh(
			coinGeometry(),
			new THREE.MeshStandardMaterial({
				color: "#ffae1a",
				metalness: 1,
				roughness: 0.24,
				envMapIntensity: 1.25,
				emissive: "#ff8a00",
				emissiveIntensity: 0.16,
			}),
			420,
		);
		this.mesh.frustumCulled = false;
		this.mesh.castShadow = true;
	}

	update(coins: Coin[], ahead: number, time: number) {
		const n = Math.min(coins.length, 420);
		for (let i = 0; i < n; i++) {
			const c = coins[i];
			const x = wx(c.x);
			this.e.set(0, time * 3.6 - x * 0.7, c.vy === null ? 0 : time * 5 + c.id);
			this.p.set(x - ahead, wy(c.y), 0);
			this.m.compose(this.p, this.q.setFromEuler(this.e), this.s);
			this.mesh.setMatrixAt(i, this.m);
		}
		this.mesh.count = n;
		this.mesh.instanceMatrix.needsUpdate = true;
	}
}

// ------------------------------------------------------------------ pickups

const std = (color: string, o: THREE.MeshStandardMaterialParameters = {}) =>
	new THREE.MeshStandardMaterial({ color, roughness: 0.35, ...o });
const mesh = (
	g: THREE.BufferGeometry,
	m: THREE.Material,
	x = 0,
	y = 0,
	z = 0,
) => {
	const o = new THREE.Mesh(g, m);
	o.position.set(x, y, z);
	return o;
};
const extrude = (points: [number, number][], depth: number) => {
	const shape = new THREE.Shape(
		points.map(([x, y]) => new THREE.Vector2(x, y)),
	);
	return new THREE.ExtrudeGeometry(shape, {
		depth,
		bevelEnabled: true,
		bevelSize: 0.012,
		bevelThickness: 0.012,
		bevelSegments: 2,
	}).translate(0, 0, -depth / 2);
};

function gem(color: string, square: boolean) {
	const m = new THREE.MeshPhysicalMaterial({
		color,
		roughness: 0.03,
		metalness: 0.1,
		envMapIntensity: 3.2,
		flatShading: true,
		emissive: color,
		emissiveIntensity: 0.5,
		clearcoat: 1,
	});
	const g = new THREE.Group();
	if (square) {
		const s = new THREE.CylinderGeometry(0.13, 0.2, 0.11, 8, 1);
		const t = new THREE.CylinderGeometry(0.2, 0.05, 0.2, 8, 1);
		const body = new THREE.Group();
		body.add(mesh(s, m, 0, 0.055), mesh(t, m, 0, -0.1));
		body.scale.set(0.85, 1, 1.25);
		body.rotation.x = Math.PI / 2;
		g.add(body);
	} else
		g.add(
			mesh(new THREE.CylinderGeometry(0.12, 0.21, 0.09, 8, 1), m, 0, 0.09),
			mesh(
				new THREE.ConeGeometry(0.21, 0.25, 8, 1).rotateX(Math.PI),
				m,
				0,
				-0.08,
			),
		);
	return g;
}

const BUILD: Record<PickupKind, () => THREE.Object3D> = {
	BONE: () => {
		const m = std("#fff2d2", { emissive: "#ffb84a", emissiveIntensity: 0.25 });
		const g = new THREE.Group();
		g.add(mesh(new THREE.CapsuleGeometry(0.045, 0.24, 6, 12), m));
		for (const x of [-0.05, 0.05])
			for (const y of [-0.15, 0.15])
				g.add(mesh(new THREE.SphereGeometry(0.066, 14, 10), m, x, y));
		g.rotation.z = -0.7;
		return g;
	},
	DIAMOND: () => gem("#9db4ff", false),
	EMERALD: () => gem("#12c98c", true),
	ROBOT: () => {
		// Hex bolt with a nut and thread
		const m = std("#aebdcc", {
			metalness: 1,
			roughness: 0.2,
			envMapIntensity: 2,
		});
		const lit = std("#0a1a22", { emissive: "#38c6ff", emissiveIntensity: 3 });
		const g = new THREE.Group();
		g.add(
			mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.09, 6), m, 0, 0.17),
			mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.38, 14), m, 0, -0.03),
			mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 6), m, 0, -0.06),
			mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 20), lit, 0, 0.22),
		);
		for (let i = 0; i < 4; i++)
			g.add(
				mesh(
					new THREE.TorusGeometry(0.077, 0.012, 6, 18).rotateX(Math.PI / 2),
					m,
					0,
					-0.13 - i * 0.032,
				),
			);
		g.rotation.z = 0.5;
		return g;
	},
	MAGNET: () => {
		const red = std("#f03a30", { roughness: 0.2 });
		const tip = std("#e8eef4", {
			metalness: 1,
			roughness: 0.18,
			envMapIntensity: 2,
		});
		const g = new THREE.Group();
		g.add(
			mesh(new THREE.TorusGeometry(0.13, 0.055, 12, 24, Math.PI), red, 0, 0.03),
		);
		for (const x of [-0.13, 0.13])
			g.add(
				mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.1, 14), red, x, -0.02),
				mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.08, 14), tip, x, -0.11),
			);
		return g;
	},
	QUETZAL: () => {
		// A curved feather with split barbs
		const g = new THREE.Group();
		const pos: number[] = [];
		const col: number[] = [];
		const [a, b] = [new THREE.Color("#1f8dff"), new THREE.Color("#ff8a2a")];
		const N = 18;
		for (let i = 0; i < N; i++)
			for (const s of [-1, 1]) {
				const at = (k: number) => {
					const t = k / N;
					return [t * t * 0.1 - 0.04, t * 0.5 - 0.25] as const;
				};
				const [x0, y0] = at(i);
				const [x1, y1] = at(i + 1);
				const w = Math.sin(((i + 1.5) / (N + 1.5)) * Math.PI) ** 0.7 * 0.12;
				if (i % 6 === 4) continue;
				pos.push(x0, y0, 0, x1, y1, 0, x0 + s * w, y0 + 0.065, 0.02);
				const c = a.clone().lerp(b, (i / N) ** 2);
				for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
			}
		const geo = new THREE.BufferGeometry();
		geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
		geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
		geo.computeVertexNormals();
		g.add(
			mesh(
				geo,
				new THREE.MeshStandardMaterial({
					vertexColors: true,
					side: THREE.DoubleSide,
					emissive: "#1d6fc0",
					emissiveIntensity: 0.4,
				}),
			),
			mesh(
				new THREE.CylinderGeometry(0.006, 0.012, 0.6, 6),
				std("#fff6e0"),
				-0.01,
				-0.03,
			),
		);
		g.rotation.z = -0.45;
		return g;
	},
	GRAVITY_FLIP: () => {
		// The upside-down smile
		const g = new THREE.Group();
		const skin = std("#ffcf33", {
			emissive: "#c47a00",
			emissiveIntensity: 0.35,
		});
		const ink = std("#3a2208");
		g.add(mesh(new THREE.SphereGeometry(0.2, 28, 20), skin));
		for (const side of [1, -1]) {
			for (const x of [-0.07, 0.07])
				g.add(
					mesh(
						new THREE.SphereGeometry(0.03, 12, 8).scale(0.8, 1.25, 0.5),
						ink,
						x,
						0.055,
						side * 0.182,
					),
				);
			const smile = mesh(
				new THREE.TorusGeometry(0.095, 0.014, 8, 20, Math.PI * 0.8),
				ink,
				0,
				0.0,
				side * 0.178,
			);
			smile.rotation.z = Math.PI + Math.PI * 0.1;
			g.add(smile);
		}
		g.rotation.x = Math.PI;
		return g;
	},
	DIRECTION_FLIP: () => {
		const m = std("#d9ffff", { emissive: "#0be6ff", emissiveIntensity: 1.3 });
		const g = new THREE.Group();
		const arrow = extrude(
			[
				[-0.17, -0.03],
				[0.03, -0.03],
				[0.03, -0.085],
				[0.18, 0],
				[0.03, 0.085],
				[0.03, 0.03],
				[-0.17, 0.03],
			],
			0.05,
		);
		const back = mesh(arrow, m, 0, -0.09);
		back.rotation.z = Math.PI;
		g.add(mesh(arrow, m, 0, 0.09), back);
		return g;
	},
	TOXIC_WASTE: () => {
		const g = new THREE.Group();
		const drum = std("#f0c419", { roughness: 0.4, metalness: 0.3 });
		const rib = std("#3b3f2a", { metalness: 0.5 });
		const goo = std("#4a9a00", { emissive: "#7dff14", emissiveIntensity: 2.2 });
		g.add(mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.34, 20), drum));
		for (const y of [-0.165, -0.055, 0.055, 0.165])
			g.add(
				mesh(
					new THREE.TorusGeometry(0.142, 0.013, 8, 24).rotateX(Math.PI / 2),
					rib,
					0,
					y,
				),
			);
		g.add(
			mesh(
				new THREE.SphereGeometry(0.12, 16, 8).scale(1, 0.4, 1),
				goo,
				0,
				0.17,
			),
		);
		for (const [a, l] of [
			[0.4, 0.13],
			[1.9, 0.08],
			[3.7, 0.16],
			[5.2, 0.1],
		])
			g.add(
				mesh(
					new THREE.CapsuleGeometry(0.024, l, 4, 8),
					goo,
					Math.cos(a) * 0.14,
					0.16 - l / 2,
					Math.sin(a) * 0.14,
				),
			);
		g.rotation.z = 0.25;
		return g;
	},
	BURNING: () => {
		const g = new THREE.Group();
		const rock = std("#3a211b", { roughness: 0.9, flatShading: true });
		const lava = std("#ff4a00", {
			emissive: "#ff5a08",
			emissiveIntensity: 3.4,
		});
		g.add(
			mesh(new THREE.CylinderGeometry(0.075, 0.22, 0.27, 9), rock, 0, -0.07),
			mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.02, 12), lava, 0, 0.066),
			mesh(new THREE.SphereGeometry(0.045, 10, 8), lava, 0.02, 0.15),
			mesh(new THREE.SphereGeometry(0.028, 10, 8), lava, -0.07, 0.19),
			mesh(new THREE.SphereGeometry(0.02, 10, 8), lava, 0.09, 0.22),
		);
		for (const a of [0.5, 2.2, 4.4]) {
			const run = mesh(new THREE.CapsuleGeometry(0.018, 0.17, 4, 6), lava);
			run.position.set(Math.cos(a) * 0.137, -0.03, Math.sin(a) * 0.137);
			run.rotation.set(Math.sin(a) * -0.5, 0, Math.cos(a) * 0.5);
			g.add(run);
		}
		return g;
	},
	LIGHTNING: () => {
		const bolt = extrude(
			[
				[0.04, 0.25],
				[-0.13, -0.03],
				[-0.02, -0.03],
				[-0.07, -0.25],
				[0.13, 0.06],
				[0.02, 0.06],
				[0.12, 0.25],
			],
			0.06,
		);
		const g = new THREE.Group();
		g.add(
			mesh(
				bolt,
				std("#fff3a0", { emissive: "#ffd800", emissiveIntensity: 1.8 }),
			),
		);
		return g;
	},
};

/** The object on its own, for icons. */
export const pickupModel = (kind: PickupKind) => {
	const g = new THREE.Group();
	g.add(BUILD[kind]());
	return g;
};

const bubbleGeometry = new THREE.SphereGeometry(0.36, 32, 22);
const bubble = (color: string) =>
	new THREE.ShaderMaterial({
		transparent: true,
		depthWrite: false,
		uniforms: {
			uColor: { value: new THREE.Color(color) },
			uTime: { value: 0 },
		},
		vertexShader: /* glsl */ `
			varying vec3 vN, vV, vP;
			void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.); vP = position;
				vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
		fragmentShader: /* glsl */ `
			uniform vec3 uColor; uniform float uTime; varying vec3 vN, vV, vP;
			void main(){
				float f = 1. - max(dot(normalize(vN), vV), 0.);
				float rim = pow(f, 2.6);
				float sheen = smoothstep(.75, 1., dot(normalize(vN), normalize(vec3(-.5, .7, .55))));
				float swirl = .5 + .5 * sin(vP.y * 14. + sin(vP.x * 9. + uTime * 2.) * 1.6 + uTime * 2.4);
				vec3 c = uColor * (rim * 2.6 + .12 + swirl * rim * .8) + vec3(sheen * .9);
				gl_FragColor = vec4(c, clamp(.1 + rim * .75 + sheen * .5, 0., .95));
			}`,
	});

interface Shown {
	group: THREE.Group;
	model: THREE.Object3D;
	shell: THREE.ShaderMaterial;
}

export class Pickups {
	readonly root = new THREE.Group();
	private pool = new Map<PickupKind, Shown[]>();
	private used = new Map<number, [PickupKind, Shown]>();

	/** Build one of each up front so none has to compile mid-run. */
	constructor() {
		for (const kind of Object.keys(BUILD) as PickupKind[])
			this.pool.set(kind, [this.make(kind)]);
	}

	private make(kind: PickupKind): Shown {
		const group = new THREE.Group();
		const model = pickupModel(kind);
		model.traverse((o) => {
			o.castShadow = true;
		});
		const shell = bubble(PICKUP_COLOR[kind]);
		const ball = new THREE.Mesh(bubbleGeometry, shell);
		ball.renderOrder = 6;
		group.add(model, ball);
		group.visible = false;
		this.root.add(group);
		return { group, model, shell };
	}

	update(
		pickups: Pickup[],
		ahead: number,
		time: number,
		trail: (x: number, y: number, kind: PickupKind) => void,
	) {
		const live = new Set<number>();
		for (const p of pickups) {
			live.add(p.id);
			let entry = this.used.get(p.id);
			if (!entry) {
				const shown = this.pool.get(p.kind)?.pop() ?? this.make(p.kind);
				entry = [p.kind, shown];
				this.used.set(p.id, entry);
				shown.group.visible = true;
			}
			const { group, model, shell } = entry[1];
			group.position.set(
				wx(p.x) - ahead,
				wy(p.y) + Math.sin(time * 3.4 + p.id) * 0.045,
				0,
			);
			model.rotation.y =
				p.kind === "DIRECTION_FLIP" || p.kind === "GRAVITY_FLIP"
					? Math.sin(time * 2.4) * 0.6
					: time * 1.9;
			shell.uniforms.uTime.value = time;
			trail(group.position.x, group.position.y, p.kind);
		}
		for (const [id, [kind, shown]] of this.used)
			if (!live.has(id)) {
				shown.group.visible = false;
				this.used.delete(id);
				this.pool.get(kind)?.push(shown);
			}
	}
}
