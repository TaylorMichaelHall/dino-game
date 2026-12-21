import * as THREE from "three";
import type { World } from "../sim/World.ts";
import { Creature } from "./Creature";
import { NOISE } from "./glsl";
import { Kind, type Particles } from "./Particles";
import { ease, land, lerp, smooth, wx, wy } from "./space";

const FIRE = new THREE.Color("#ff8a2b").multiplyScalar(2.2);
const EMBER = new THREE.Color("#ff4a12").multiplyScalar(1.6);
const SMOKE = new THREE.Color("#2b2027");
const STAR = new THREE.Color("#bfe9ff").multiplyScalar(1.8);
export const PARTY = [
	"#ff4f8b",
	"#ffd23f",
	"#3ddc97",
	"#4cc9f0",
	"#b56bff",
].map((c) => new THREE.Color(c));

/** The dino in the night sky, nose to the right, in a unit box with y down. */
const STARS = [
	[1.0, 0.13],
	[0.91, 0.03],
	[0.82, 0.26],
	[0.68, 0.46],
	[0.47, 0.38],
	[0.28, 0.47],
	[0.12, 0.62],
	[0.0, 0.56],
	[0.9, 0.2],
	[0.76, 0.58],
	[0.66, 0.72],
	[0.44, 0.74],
	[0.3, 0.7],
	[0.67, 1.0],
	[0.33, 1.0],
	[0.93, 0.1],
];
const LINKS = [
	[0, 1],
	[1, 2],
	[2, 3],
	[3, 4],
	[4, 5],
	[5, 6],
	[6, 7],
	[0, 8],
	[8, 9],
	[9, 10],
	[10, 11],
	[11, 12],
	[12, 6],
	[10, 13],
	[12, 14],
];

interface Meteor {
	mesh: THREE.Mesh;
	from: THREE.Vector3;
	to: THREE.Vector3;
	t: number;
	live: boolean;
}

/** Set pieces: meteors, the asteroid, the star dino, and passers-by. */
export class Spectacle {
	readonly root = new THREE.Group();
	onImpact: (strength: number) => void = () => {};

	private meteors: Meteor[] = [];
	private big: THREE.Group;
	private rock: THREE.Mesh;
	private pinata: THREE.Group;
	private time = { value: 0 };
	private starPoints: THREE.Points;
	private starLines: THREE.LineSegments;
	private starStart: [number, number][] = [];
	private starAlpha = { value: 0 };
	private hadStars = false;
	private scroll = 0;
	private flock: Creature[] = [];
	private flockX = -40;
	private flockY = 6;
	private herd: { creature: Creature; x: number; z: number }[] = [];

	constructor(
		private particles: Particles,
		/** Things that belong to the scenery go here. */
		private country: THREE.Group,
	) {
		const rock = this.rockMaterial();
		for (let i = 0; i < 6; i++) {
			const mesh = new THREE.Mesh(boulder(0.24, i), rock);
			mesh.visible = false;
			this.root.add(mesh);
			this.meteors.push({
				mesh,
				from: new THREE.Vector3(),
				to: new THREE.Vector3(),
				t: 0,
				live: false,
			});
		}
		this.rock = new THREE.Mesh(boulder(1, 9), rock);
		this.pinata = pinata();
		this.big = new THREE.Group();
		this.big.add(this.rock, this.pinata);
		this.big.visible = false;
		this.root.add(this.big);

		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute(
			"position",
			new THREE.BufferAttribute(new Float32Array(STARS.length * 3), 3),
		);
		this.starPoints = new THREE.Points(
			geometry,
			new THREE.ShaderMaterial({
				transparent: true,
				depthWrite: false,
				blending: THREE.AdditiveBlending,
				uniforms: {
					uAlpha: this.starAlpha,
					uTime: this.time,
					uSize: { value: 1 },
				},
				vertexShader: /* glsl */ `
					uniform float uTime, uSize; varying float vTwinkle;
					void main(){
						vTwinkle = .75 + .25 * sin(uTime * 6. + position.x * 7. + position.y * 11.);
						vec4 mv = modelViewMatrix * vec4(position, 1.);
						gl_Position = projectionMatrix * mv; gl_PointSize = uSize * vTwinkle / -mv.z;
					}`,
				fragmentShader: /* glsl */ `
					uniform float uAlpha; varying float vTwinkle;
					void main(){
						vec2 p = gl_PointCoord * 2. - 1.; float r = length(p);
						float a = pow(max(1. - r, 0.), 3.) * 2.2 + smoothstep(.05, 0., abs(p.x * p.y)) * smoothstep(1., .1, r) * .8;
						gl_FragColor = vec4(vec3(1.1, 1.7, 2.2) * a * vTwinkle, uAlpha);
					}`,
			}),
		);
		const lines = new THREE.BufferGeometry();
		lines.setAttribute(
			"position",
			new THREE.BufferAttribute(new Float32Array(LINKS.length * 6), 3),
		);
		this.starLines = new THREE.LineSegments(
			lines,
			new THREE.LineBasicMaterial({
				color: new THREE.Color("#8fdcff").multiplyScalar(1.6),
				transparent: true,
				depthWrite: false,
				blending: THREE.AdditiveBlending,
				fog: false,
			}),
		);
		for (const o of [this.starPoints, this.starLines]) {
			o.frustumCulled = false;
			o.visible = false;
			this.root.add(o);
		}
	}

	/** Needs the models, so happens once they've loaded. */
	populate() {
		for (let i = 0; i < 5; i++) {
			const c = new Creature("ptero", 2.1, false);
			this.flock.push(c);
			this.country.add(c.root);
		}
		for (const [x, z, size] of [
			[14, -15, 7],
			[22, -18.5, 6],
			[70, -16, 7.5],
		]) {
			const creature = new Creature("brachio", size, false);
			this.herd.push({ creature, x, z });
			this.country.add(creature.root);
		}
	}

	private rockMaterial() {
		const m = new THREE.MeshStandardMaterial({
			color: "#3b2620",
			roughness: 1,
		});
		m.onBeforeCompile = (s) => {
			s.uniforms.uClock = this.time;
			s.vertexShader = s.vertexShader
				.replace("#include <common>", "#include <common>\nvarying vec3 vRest;")
				.replace(
					"#include <begin_vertex>",
					"#include <begin_vertex>\nvRest = normalize(position);",
				);
			s.fragmentShader = s.fragmentShader
				.replace(
					"#include <common>",
					`#include <common>\nvarying vec3 vRest; uniform float uClock;\n${NOISE}`,
				)
				.replace(
					"#include <emissivemap_fragment>",
					`float a = fbm(vRest.xy * 2.6 + vRest.z * 2.1 + 3.);
					float b = fbm(vRest.yz * 2.6 - vRest.x * 1.7 + 9.);
					float crack = smoothstep(.09, .0, abs(a - b));
					float rim = pow(1. - abs(dot(normalize(vViewPosition), normal)), 2.2);
					totalEmissiveRadiance += vec3(3.2, .8, .12) * crack * (1.2 + .4 * sin(uClock * 9.)) + vec3(2.6, .7, .12) * rim;`,
				);
		};
		return m;
	}

	reset() {
		for (const m of this.meteors) {
			m.live = false;
			m.mesh.visible = false;
		}
		this.big.visible = false;
		this.hadStars = false;
	}

	meteor(right: number) {
		const m = this.meteors.find((m) => !m.live);
		if (!m) return;
		const x = lerp(-2, right, Math.random());
		const z = -4 - Math.random() * 9;
		m.to.set(x, land(x + this.scroll, z) + 0.05, z);
		m.from.set(x + 7 + Math.random() * 4, 13, z - 6);
		m.t = 0;
		m.live = true;
		m.mesh.visible = true;
	}

	/** Colourful paper everywhere. */
	party(x: number, y: number, count: number) {
		for (let i = 0; i < count; i++)
			this.particles.burst(1, 7, {
				kind: Kind.Confetti,
				x,
				y,
				vy: 3,
				life: 2.6,
				size: 0.13,
				grow: 1,
				add: 0,
				color: PARTY[i % PARTY.length],
				gravity: 5,
				drag: 1.4,
				drift: true,
				stretch: 1,
			});
	}

	update(
		dt: number,
		time: number,
		world: World,
		acc: number,
		scrolled: number,
		facing: number,
		pixelScale: number,
		scroll: number,
	) {
		this.time.value = time;
		this.scroll = scroll;
		const p = this.particles;
		for (const m of this.meteors) {
			if (!m.live) continue;
			m.t += dt / 0.85;
			m.mesh.position.lerpVectors(m.from, m.to, Math.min(1, m.t));
			m.mesh.rotation.set(time * 5, time * 3, 0);
			const { x, y, z } = m.mesh.position;
			for (let i = 0; i < 3; i++) {
				p.emit({
					kind: Kind.Glow,
					x: x + Math.random() * 0.3,
					y: y + Math.random() * 0.3,
					z,
					vx: 2 + Math.random(),
					vy: 3 + Math.random(),
					life: 0.45,
					size: 0.9,
					grow: 0.1,
					color: i ? FIRE : EMBER,
					alpha: 0.7,
				});
			}
			p.emit({
				kind: Kind.Smoke,
				x,
				y,
				z,
				vx: 1,
				vy: 1.5,
				life: 1.4,
				size: 0.5,
				grow: 3.4,
				color: SMOKE,
				add: 0,
				alpha: 0.55,
				drift: true,
			});
			if (m.t < 1) continue;
			m.live = false;
			m.mesh.visible = false;
			this.blast(x, y, z, 1);
			this.onImpact(0.6);
		}
		this.updateBig(time, world, acc);
		this.updateStars(world, acc, pixelScale);
		this.updateFlock(dt, scrolled, facing);
		for (const h of this.herd) {
			h.x -= scrolled;
			if (h.x < -70) h.x += 150;
			if (h.x > 80) h.x -= 150;
			const { creature: c, z } = h;
			c.root.position.set(h.x, land(h.x + scroll, z) + c.standing - 0.15, z);
			c.root.rotation.y = z < -17 ? 2.6 : 0.5;
			c.root.visible = Math.abs(h.x) < 45;
			if (c.root.visible)
				c.update(dt, {
					ground: 1,
					speed: 0,
					fall: Math.sin(time * 0.4 + z) * 1.4,
				});
		}
	}

	blast(x: number, y: number, z: number, scale: number) {
		const p = this.particles;
		p.emit({
			kind: Kind.Glow,
			x,
			y,
			z,
			life: 0.35,
			size: 7 * scale,
			color: FIRE,
			grow: 1.4,
		});
		p.burst(
			26,
			9 * scale,
			{
				kind: Kind.Streak,
				x,
				y,
				z,
				vy: 3,
				life: 0.8,
				size: 0.09,
				stretch: 6,
				color: FIRE,
				gravity: 14,
				drag: 1,
			},
			{ aim: Math.PI / 2, spread: Math.PI * 1.1, depth: 1.2 },
		);
		p.burst(
			14,
			3 * scale,
			{
				kind: Kind.Smoke,
				x,
				y,
				z,
				vy: 1,
				life: 1.6,
				size: 0.9 * scale,
				grow: 2.4,
				color: SMOKE,
				add: 0,
				alpha: 0.7,
				drag: 2,
				drift: true,
			},
			{ aim: Math.PI / 2, spread: Math.PI * 1.2, depth: 1 },
		);
	}

	private updateBig(time: number, world: World, acc: number) {
		const b = world.bigOne;
		this.big.visible = !!b && b.phase !== "waiting";
		if (!b || !this.big.visible) return;
		const party = b.phase === "bouncing";
		const y = b.y + (party ? b.vy * acc : 0);
		this.big.position.set(
			wx(b.x),
			wy(y),
			party ? 0 : lerp(-14, 0, smooth(6, 95, b.radius)),
		);
		const r = b.radius / 100;
		const s = b.squash * 0.32;
		this.big.scale.set(r * (1 + s), r * (1 - s), r * (1 + s));
		this.rock.visible = !party;
		this.pinata.visible = party;
		if (party)
			this.pinata.rotation.set(
				0,
				Math.sin(time * 2) * 0.35,
				Math.sin(time * 5) * 0.14,
			);
		else {
			this.rock.rotation.set(time * 0.9, time * 0.5, 0);
			const { x, y, z } = this.big.position;
			for (let i = 0; i < 4; i++) {
				const a = Math.random() * Math.PI * 2;
				this.particles.emit({
					kind: i ? Kind.Glow : Kind.Smoke,
					x: x + Math.cos(a) * r * 0.9,
					y: y + Math.sin(a) * r * 0.9,
					z: z - r * 0.5,
					vx: 1.6,
					vy: 2.4 + Math.random() * 2,
					life: i ? 0.55 : 1.3,
					size: r * (i ? 1 : 1.2),
					grow: i ? 0.2 : 2,
					color: i ? (i % 2 ? FIRE : EMBER) : SMOKE,
					alpha: i ? 0.5 : 0.5,
					add: i ? 1 : 0,
				});
			}
		}
	}

	private updateStars(world: World, acc: number, pixelScale: number) {
		const s = world.stars;
		const show = !!s;
		this.starPoints.visible = this.starLines.visible = show;
		if (!s) {
			this.hadStars = false;
			return;
		}
		if (!this.hadStars) {
			this.hadStars = true;
			this.starStart = STARS.map(() => [
				Math.random() * (world.edge + 200) - 100,
				Math.random() * 260 - 40,
			]);
		}
		const forming = s.phase === "forming" ? s.timer / 2.4 : 1;
		const gather = smooth(0, 0.7, forming);
		const burst = s.phase === "collected" ? 1 + (s.timer / 0.7) * 0.7 : 1;
		const x = s.x - (s.phase === "drifting" ? 150 * acc : 0);
		const dots = this.starPoints.geometry.getAttribute("position");
		STARS.forEach(([px, py], i) => {
			const hx = x + (px - 0.5) * 230 * burst;
			const hy = s.y + (py - 0.5) * 150 * burst;
			const [sx, sy] = this.starStart[i];
			dots.setXYZ(i, wx(lerp(sx, hx, gather)), wy(lerp(sy, hy, gather)), -0.2);
		});
		dots.needsUpdate = true;
		const drawn = smooth(0.7, 1, forming) * LINKS.length;
		const lines = this.starLines.geometry.getAttribute("position");
		LINKS.forEach(([a, b], i) => {
			const t = Math.min(1, Math.max(0, drawn - i));
			lines.setXYZ(i * 2, dots.getX(a), dots.getY(a), -0.2);
			lines.setXYZ(
				i * 2 + 1,
				lerp(dots.getX(a), dots.getX(b), t),
				lerp(dots.getY(a), dots.getY(b), t),
				-0.2,
			);
		});
		lines.needsUpdate = true;
		this.starAlpha.value = s.alpha;
		(this.starLines.material as THREE.LineBasicMaterial).opacity =
			s.alpha * 0.75;
		(this.starPoints.material as THREE.ShaderMaterial).uniforms.uSize.value =
			pixelScale * 0.27;
		if (s.phase !== "forming" && Math.random() < 0.4) {
			const i = Math.floor(Math.random() * STARS.length);
			this.particles.emit({
				kind: Kind.Star,
				x: dots.getX(i) + (Math.random() - 0.5) * 0.3,
				y: dots.getY(i) + (Math.random() - 0.5) * 0.3,
				life: 0.7,
				size: 0.25,
				color: STAR,
				alpha: s.alpha,
			});
		}
	}

	private updateFlock(dt: number, scrolled: number, facing: number) {
		this.flockX += dt * 2.3 * facing - scrolled * 0.12;
		if (Math.abs(this.flockX) > 55) {
			this.flockX = -44 * facing;
			this.flockY = 5 + Math.random() * 3.5;
		}
		this.flock.forEach((c, i) => {
			const wing = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
			const x = this.flockX - Math.abs(wing) * 1.9 * facing;
			c.root.position.set(
				x,
				this.flockY +
					Math.abs(wing) * 0.35 +
					Math.sin(this.time.value * 0.8 + i) * 0.2,
				-20 + wing * 1.5,
			);
			c.root.rotation.y = lerp(
				c.root.rotation.y,
				facing > 0 ? 0.15 : Math.PI - 0.15,
				ease(3, dt),
			);
			c.root.visible = Math.abs(x) < 34;
			if (c.root.visible) c.update(dt, { ground: 0.6, speed: 3, fall: 0 });
		});
	}
}

/** A lumpy rock, a different one per seed. */
function boulder(radius: number, seed: number) {
	const g = new THREE.IcosahedronGeometry(radius, 5);
	const p = g.getAttribute("position");
	const v = new THREE.Vector3();
	for (let i = 0; i < p.count; i++) {
		v.fromBufferAttribute(p, i).normalize();
		const k = seed * 3.7;
		const lump =
			Math.sin(v.x * 4 + k) * Math.sin(v.y * 5 + k * 2) * 0.12 +
			Math.sin(v.z * 7 + k) * Math.sin(v.x * 8 - k) * 0.06 -
			Math.max(0, Math.sin(v.y * 6 + k) * Math.sin(v.z * 6) - 0.5) * 0.35;
		v.multiplyScalar(radius * (0.95 + lump));
		p.setXYZ(i, v.x, v.y, v.z);
	}
	g.computeVertexNormals();
	return g;
}

/** Rows of paper fringe on a ball, with a daft grin. */
function pinata() {
	const group = new THREE.Group();
	const rows = 13;
	const pos: number[] = [];
	const col: number[] = [];
	const nor: number[] = [];
	const at = (lat: number, lon: number, r: number) =>
		new THREE.Vector3(
			Math.cos(lat) * Math.cos(lon) * r,
			Math.sin(lat) * r,
			Math.cos(lat) * Math.sin(lon) * r,
		);
	for (let row = 0; row < rows; row++) {
		const top = Math.PI / 2 - (row / rows) * Math.PI;
		const low = top - (Math.PI / rows) * 1.35;
		const n = Math.max(8, Math.round(54 * Math.cos((top + low) / 2)));
		for (let i = 0; i < n; i++) {
			const a = (i / n) * Math.PI * 2;
			const b = ((i + 0.86) / n) * Math.PI * 2;
			const flare = 1.04 + ((i * 7 + row * 3) % 5) * 0.014;
			const quad = [
				at(top, a, 0.97),
				at(top, b, 0.97),
				at(low, b, flare),
				at(low, a, flare),
			];
			const c = PARTY[row % PARTY.length];
			const shade = 0.85 + ((i * 13 + row) % 4) * 0.06;
			for (const k of [0, 1, 2, 0, 2, 3]) {
				pos.push(...quad[k].toArray());
				nor.push(...quad[k].clone().normalize().toArray());
				col.push(c.r * shade, c.g * shade, c.b * shade);
			}
		}
	}
	const g = new THREE.BufferGeometry();
	g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
	g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
	g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
	const paper = new THREE.Mesh(
		g,
		new THREE.MeshStandardMaterial({
			vertexColors: true,
			side: THREE.DoubleSide,
			roughness: 0.8,
		}),
	);
	paper.castShadow = true;
	group.add(paper);
	const white = new THREE.MeshStandardMaterial({
		color: "#fffaf0",
		roughness: 0.3,
	});
	const ink = new THREE.MeshStandardMaterial({
		color: "#2a1030",
		roughness: 0.3,
	});
	const add = (
		geo: THREE.BufferGeometry,
		m: THREE.Material,
		x: number,
		y: number,
		z: number,
	) => {
		const o = new THREE.Mesh(geo, m);
		o.position.set(x, y, z);
		group.add(o);
		return o;
	};
	// A face on each side, for when we're watching from behind
	for (const s of [1, -1]) {
		for (const x of [-0.34, 0.34]) {
			add(new THREE.SphereGeometry(0.21, 20, 14), white, x, 0.26, s * 0.88);
			add(new THREE.SphereGeometry(0.1, 14, 10), ink, x * 0.85, 0.23, s * 1.05);
		}
		const grin = add(
			new THREE.TorusGeometry(0.4, 0.065, 10, 26, Math.PI),
			ink,
			0,
			-0.12,
			s * 0.93,
		);
		grin.rotation.z = Math.PI;
	}
	for (const [x, y, z] of [
		[0, 1.1, 0],
		[1.1, 0, 0],
		[-1.1, 0, 0],
	]) {
		const cone = add(
			new THREE.ConeGeometry(0.24, 0.6, 14),
			new THREE.MeshStandardMaterial({
				color: PARTY[(x ? 1 : 0) + 1],
				roughness: 0.7,
			}),
			x,
			y,
			z,
		);
		if (x) cone.rotation.z = -Math.sign(x) * (Math.PI / 2);
	}
	return group;
}
