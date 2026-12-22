import * as THREE from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import type { Elemental } from "../sim/rules.ts";
import { clamp, ease, lerp } from "./space";

type Gait = "biped" | "quad" | "flyer" | "swimmer";
interface Breed {
	gait: Gait;
	/** Iris colour; `lit` eyes glow. */
	eye: string;
	lit?: number;
	/** Colour of the glowing parts painted into the model. */
	glow?: string;
	/** How open the mouth was sculpted, so it can be shut. */
	gape: number;
	roughness?: number;
}
const BREEDS: Record<string, Breed> = {
	raptor: { gait: "biped", eye: "#ffd21f", gape: 0.1 },
	ptero: { gait: "flyer", eye: "#ffe14a", gape: 0.12 },
	trex: { gait: "biped", eye: "#ffc21c", gape: 0.2 },
	spino: { gait: "biped", eye: "#ffd84a", gape: 0.24 },
	mosa: { gait: "swimmer", eye: "#ffe04a", gape: 0.18, roughness: 0.28 },
	allo: { gait: "biped", eye: "#ff9d2e", gape: 0.1 },
	superTrex: { gait: "biped", eye: "#8fe8ff", lit: 5, gape: 0.62 },
	superSpino: {
		gait: "biped",
		eye: "#7dffea",
		lit: 5,
		glow: "#35ffe0",
		gape: 0.5,
	},
	roboAllo: {
		gait: "biped",
		eye: "#ff3a1c",
		lit: 6,
		glow: "#ff2408",
		gape: 0.05,
	},
	roboBrachio: {
		gait: "quad",
		eye: "#ff3a1c",
		lit: 6,
		glow: "#ff2408",
		gape: 0.05,
	},
	roboTriceratops: {
		gait: "quad",
		eye: "#ff3a1c",
		lit: 6,
		glow: "#ff2408",
		gape: 0.05,
	},
	quetz: { gait: "flyer", eye: "#ffe14a", gape: 0.12 },
	brachio: { gait: "quad", eye: "#000000", gape: 0 },
};
export const MODELS = Object.keys(BREEDS);

const library = new Map<string, THREE.Object3D>();

export async function loadModels(progress: (done: number) => void) {
	const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
	let done = 0;
	await Promise.all(
		MODELS.map(async (name) => {
			const url = `${import.meta.env.BASE_URL}models/${name}.glb`;
			library.set(name, (await loader.loadAsync(url)).scene);
			progress(++done / MODELS.length);
		}),
	);
}

/** Slit pupil on a mottled iris, with the texture centre facing outward. */
function eyeTexture(color: string) {
	const c = document.createElement("canvas");
	c.width = c.height = 128;
	const g = c.getContext("2d");
	if (!g) return null;
	g.fillStyle = "#241a12";
	g.fillRect(0, 0, 128, 128);
	const iris = g.createRadialGradient(64, 64, 4, 64, 64, 40);
	iris.addColorStop(0, "#fffbe0");
	iris.addColorStop(0.35, color);
	iris.addColorStop(0.85, color);
	iris.addColorStop(1, "#2a1a0c");
	g.fillStyle = iris;
	g.beginPath();
	g.arc(64, 64, 40, 0, 7);
	g.fill();
	g.fillStyle = "#0a0605";
	g.beginPath();
	g.ellipse(64, 64, 8, 31, 0, 0, 7);
	g.fill();
	g.fillStyle = "#fff";
	g.beginPath();
	g.arc(74, 49, 6, 0, 7);
	g.fill();
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
}

const ELEMENT_COLOR: Record<Elemental, THREE.Color> = {
	BURNING: new THREE.Color("#ff5a10"),
	TOXIC_WASTE: new THREE.Color("#7fff00"),
	LIGHTNING: new THREE.Color("#fff25a"),
};
const ELEMENT_ID: Record<Elemental, number> = {
	BURNING: 1,
	TOXIC_WASTE: 2,
	LIGHTNING: 3,
};

export interface Motion {
	/** 0 airborne .. 1 running on the track. */
	ground: number;
	/** Ground speed in units per second. */
	speed: number;
	/** Falling speed towards its own feet, -1..1. */
	fall: number;
}

/** A rigged animal, posed entirely in code. */
export class Creature {
	/** Put this where the animal's middle should be. */
	readonly root = new THREE.Group();
	private body = new THREE.Group();
	private bones: Record<string, THREE.Bone> = {};
	private breed: Breed;
	/** Middle of the body to the soles, in world units. */
	readonly standing: number;
	readonly length: number;
	private stride = Math.random() * 6;
	private flap = 0;
	private time = Math.random() * 10;
	private kick = 0;
	private mouth = 0;
	private mouthGoal = 0;
	private roarTime = 0;
	private lag = 0;
	private uniforms = {
		uFlash: { value: 0 },
		uElement: { value: new THREE.Color() },
		uElementAmount: { value: 0 },
		uElementKind: { value: 0 },
		uGlow: { value: new THREE.Color("#ffffff") },
		uClock: { value: 0 },
		uFade: { value: 1 },
	};

	constructor(
		readonly name: string,
		length: number,
		castShadow = true,
	) {
		const source = library.get(name);
		if (!source) throw new Error(`Model ${name} isn't loaded`);
		const model = clone(source);
		this.breed = BREEDS[name];
		model.traverse((o) => {
			if (o instanceof THREE.Bone) this.bones[o.name] = o;
			if (o instanceof THREE.SkinnedMesh) {
				o.frustumCulled = false;
				o.castShadow = castShadow;
				o.receiveShadow = castShadow;
				o.material = this.material((o.material as THREE.Material).name);
			}
		});
		model.updateMatrixWorld(true);
		const box = new THREE.Box3().setFromObject(model, true);
		const size = box.getSize(new THREE.Vector3());
		const mid = box.getCenter(new THREE.Vector3());
		const scale = length / size.x;
		this.length = length;
		this.standing = (mid.y - box.min.y) * scale;
		model.position.set(-mid.x, -mid.y, 0);
		this.body.scale.setScalar(scale);
		this.body.add(model);
		this.root.add(this.body);
		this.uniforms.uGlow.value.set(this.breed.glow ?? "#000");
	}

	private material(part: string) {
		const { eye, lit = 0, roughness = 0.6 } = this.breed;
		if (part === "eyes") {
			const map = eyeTexture(eye);
			return new THREE.MeshStandardMaterial({
				map,
				roughness: 0.06,
				envMapIntensity: 1.6,
				emissive: new THREE.Color(eye),
				emissiveMap: map,
				emissiveIntensity: lit || 0.12,
			});
		}
		const metal = part === "metal";
		const m = new THREE.MeshStandardMaterial({
			vertexColors: true,
			roughness: metal ? 0.34 : part === "horn" ? 0.35 : roughness,
			metalness: metal ? 0.82 : 0,
			envMapIntensity: metal ? 0.75 : 0.6,
			side: part === "skin" ? THREE.DoubleSide : THREE.FrontSide,
		});
		m.onBeforeCompile = (s) => {
			Object.assign(s.uniforms, this.uniforms);
			s.vertexShader = s.vertexShader
				.replace("#include <common>", "#include <common>\nvarying vec3 vRest;")
				.replace(
					"#include <begin_vertex>",
					"#include <begin_vertex>\nvRest = position;",
				);
			s.fragmentShader = s.fragmentShader
				.replace(
					"#include <common>",
					`#include <common>
					varying vec3 vRest;
					uniform float uFlash, uElementAmount, uElementKind, uClock, uFade;
					uniform vec3 uElement, uGlow;
					vec3 h33(vec3 p){ p = fract(p * vec3(.1031, .103, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
					float scales(vec3 p){
						vec3 i = floor(p), f = fract(p); float a = 9., b = 9.;
						for (int k = 0; k < 27; k++) {
							vec3 g = vec3(float(k % 3), float((k / 3) % 3), float(k / 9)) - 1.;
							float d = length(g + h33(i + g) * .8 - f);
							if (d < a) { b = a; a = d; } else if (d < b) b = d;
						}
						return smoothstep(0., .22, b - a);
					}
					float vn(vec3 p){ return h33(floor(p)).x; }
					float soft(vec3 p){
						vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
						return mix(mix(mix(vn(i), vn(i + vec3(1,0,0)), f.x), mix(vn(i + vec3(0,1,0)), vn(i + vec3(1,1,0)), f.x), f.y),
							mix(mix(vn(i + vec3(0,0,1)), vn(i + vec3(1,0,1)), f.x), mix(vn(i + vec3(0,1,1)), vn(i + 1.), f.x), f.y), f.z);
					}`,
				)
				.replace(
					"#include <normal_fragment_maps>",
					part === "skin"
						? `#include <normal_fragment_maps>
						{
							vec3 q = vRest * 62.;
							float fine = 1. - smoothstep(.12, .5, length(fwidth(q)));
							if (fine > .01) {
								float s = scales(q);
								vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
								vec3 r1 = cross(dy, normal), r2 = cross(normal, dx);
								float det = dot(dx, r1);
								vec3 grad = sign(det) * (dFdx(s) * r1 + dFdy(s) * r2);
								vec3 bumped = abs(det) * normal - grad * .0012 * fine;
								if (dot(bumped, bumped) > 1e-18) normal = normalize(bumped);
								diffuseColor.rgb *= mix(1., .87 + .16 * s, fine);
							}
						}`
						: "#include <normal_fragment_maps>",
				)
				.replace(
					"#include <opaque_fragment>",
					"outgoingLight = min(max(outgoingLight, 0.), 9.);\n#include <opaque_fragment>",
				)
				.replace(
					"#include <emissivemap_fragment>",
					`#include <emissivemap_fragment>
					float pulse = .75 + .25 * sin(uClock * 7. + vRest.x * 9.);
					totalEmissiveRadiance += uGlow * vColor.a * 5. * pulse;
					if (uElementAmount > .001) {
						float n = soft(vRest * 9. + vec3(0., -uClock * 1.6, uClock * .4));
						float rim = pow(1. - abs(dot(normalize(vViewPosition), normal)), 2.);
						if (uElementKind < 1.5) {
							float veins = smoothstep(.12, .0, abs(n - .5));
							diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.5, .16, .08), uElementAmount * .8);
							totalEmissiveRadiance += (uElement * (veins * 2.6 + rim * 1.8) + vec3(.35, .04, 0.) ) * uElementAmount;
						} else if (uElementKind < 2.5) {
							float ooze = smoothstep(.45, .7, n);
							diffuseColor.rgb = mix(diffuseColor.rgb, uElement * .55, uElementAmount * (.35 + .5 * ooze));
							totalEmissiveRadiance += uElement * (ooze * .55 + rim * 1.3) * uElementAmount;
						} else {
							float zap = smoothstep(.05, .0, abs(soft(vRest * 13. + floor(uClock * 18.) * 3.7) - .5));
							totalEmissiveRadiance += (uElement * rim * 1.6 + vec3(2.4, 2.4, 3.) * zap) * uElementAmount;
						}
					}
					totalEmissiveRadiance += vec3(uFlash);
					if (uFade < .99) {
						vec2 c = mod(floor(gl_FragCoord.xy), 4.);
						if (uFade < (mod(c.x * 2. + c.y * 3. + c.x * c.y, 4.) + .5) / 4.) discard;
					}`,
				);
		};
		m.customProgramCacheKey = () => `creature-${part}`;
		return m;
	}

	jump() {
		this.kick = 1;
	}
	/** Snap at something tasty. */
	bite() {
		this.mouthGoal = Math.max(this.mouthGoal, 0.7);
	}
	roar(seconds = 0.9) {
		this.roarTime = seconds;
	}
	/** World position of a named bone. */
	bonePosition(name: string, out: THREE.Vector3) {
		return (this.bones[name] ?? this.root).getWorldPosition(out);
	}

	set flash(v: number) {
		this.uniforms.uFlash.value = v;
	}
	set fade(v: number) {
		this.uniforms.uFade.value = v;
	}
	setElement(kind: Elemental | null, dt: number) {
		const u = this.uniforms;
		if (kind) {
			u.uElement.value.copy(ELEMENT_COLOR[kind]);
			u.uElementKind.value = ELEMENT_ID[kind];
		}
		u.uElementAmount.value = lerp(
			u.uElementAmount.value,
			kind ? 1 : 0,
			ease(6, dt),
		);
	}

	private turn(name: string, x: number, y: number, z: number) {
		this.bones[name]?.rotation.set(x, y, z);
	}

	update(dt: number, m: Motion) {
		this.time += dt;
		this.uniforms.uClock.value = this.time;
		this.kick *= Math.exp(-4.2 * dt);
		this.lag = lerp(this.lag, m.fall, ease(9, dt));
		this.roarTime = Math.max(0, this.roarTime - dt);
		if (this.roarTime > 0) this.mouthGoal = 1;
		this.mouth = lerp(this.mouth, this.mouthGoal, ease(16, dt));
		this.mouthGoal *= Math.exp(-7 * dt);

		const { gait, gape } = this.breed;
		const roaring = clamp(this.roarTime * 3);
		const shake = roaring * Math.sin(this.time * 46) * 0.035;
		this.turn("jaw", 0, 0, lerp(gape * 0.78, gape - 0.62, this.mouth));

		if (gait === "biped" || gait === "quad") this.walk(dt, m, gait, shake);
		else if (gait === "flyer") this.fly(dt, m);
		else this.swim(dt, m);

		// Tail: a travelling sway, dragged behind by vertical motion
		const sway = gait === "swimmer" ? 0 : gait === "flyer" ? 0.05 : 0.1;
		if (sway)
			for (let i = 1; i <= 5; i++)
				this.turn(
					`tail${i}`,
					0,
					Math.sin(this.time * 4.2 - i * 0.75) * sway * (0.6 + i * 0.14),
					-this.lag * 0.13 +
						Math.sin(this.time * 2.6 - i * 0.6) * 0.03 -
						roaring * 0.02,
				);
	}

	private walk(dt: number, m: Motion, gait: "biped" | "quad", shake: number) {
		// Cadence follows speed but saturates, so sprints don't blur
		const cadence = lerp(6.5, (m.speed / (m.speed + 4)) * 22 + 3, m.ground);
		this.stride += dt * (m.speed > 0.05 ? cadence : 0);
		const p = this.stride;
		const moving = m.speed > 0.05 ? 1 : 0;
		const g = m.ground;
		const k = this.kick;
		const amp = lerp(0.35, gait === "quad" ? 0.62 : 0.85, g) * moving;
		const leg = (
			names: [string, string, string, string?],
			phase: number,
			front: boolean,
		) => {
			const s = Math.sin(p + phase);
			const lift = Math.max(0, Math.sin(p + phase + 1.9));
			const bend = front && gait === "quad" ? 1 : -1;
			const tuck = (1 - g) * moving;
			this.turn(
				names[0],
				0,
				0,
				s * amp + tuck * (0.42 - k * 1.1) * (front ? 0.7 : 1),
			);
			this.turn(
				names[1],
				0,
				0,
				bend *
					(moving * 0.1 +
						lift * 1.15 * (0.35 + amp * 0.7) +
						tuck * (0.75 - k * 0.7)),
			);
			this.turn(
				names[2],
				0,
				0,
				-bend * (lift * 0.7 * amp + tuck * (0.55 - k * 0.9)),
			);
			if (names[3]) this.turn(names[3], 0, 0, -lift * 0.7 * amp - tuck * 0.5);
		};
		leg(["thighL", "shinL", "footL", "toesL"], 0, false);
		leg(["thighR", "shinR", "footR", "toesR"], Math.PI, false);
		if (gait === "quad") {
			leg(["armL", "foreL", "handL"], Math.PI * 1.15, true);
			leg(["armR", "foreR", "handR"], Math.PI * 0.15, true);
		} else {
			for (const [side, z] of [
				["L", -1],
				["R", 1],
			] as const) {
				const a = Math.sin(p + (z > 0 ? 0 : Math.PI));
				this.turn(`arm${side}`, -z * k * 0.9, 0, a * 0.2 * moving + k * 1.1);
				this.turn(`fore${side}`, 0, 0, 0.25 + a * 0.15 * moving + k * 0.5);
				this.turn(`hand${side}`, 0, 0, -0.2 + Math.sin(this.time * 3) * 0.08);
			}
		}
		const bob = Math.sin(p * 2) * moving * g;
		const breath = Math.sin(this.time * 2.2) * (1 - moving * 0.7);
		this.body.position.y =
			(Math.abs(Math.sin(p)) - 0.6) * 0.045 * this.length * g * moving;
		this.turn(
			"hips",
			Math.sin(p) * 0.04 * amp,
			Math.sin(p) * 0.07 * amp,
			bob * 0.025 + k * 0.1,
		);
		this.turn(
			"spine",
			0,
			-Math.sin(p) * 0.05 * amp,
			-bob * 0.02 + breath * 0.012,
		);
		this.turn("chest", 0, -Math.sin(p) * 0.04 * amp, breath * 0.02);
		const crane = this.lag * 0.12;
		const roar = clamp(this.roarTime * 3);
		this.turn("neck1", 0, 0, -bob * 0.03 + crane + roar * 0.16);
		this.turn("neck2", shake, shake, bob * 0.03 + crane + roar * 0.1);
		this.turn(
			"head",
			shake * 1.4,
			shake * 2 + Math.sin(this.time * 0.9) * 0.05,
			bob * 0.05 + crane * 0.6 - roar * 0.08 + this.mouth * 0.1,
		);
	}

	private fly(dt: number, m: Motion) {
		// Beat hard on each jump, settle into a glide when falling
		const effort = clamp(
			0.32 + this.kick * 1.1 + m.ground * 0.4 - m.fall * 0.12,
		);
		this.flap += dt * lerp(7, 19, this.kick);
		const beat = Math.sin(this.flap);
		const late = Math.sin(this.flap - 0.9);
		const glide = 0.34 + clamp(m.fall) * 0.3;
		for (const [side, z] of [
			["L", -1],
			["R", 1],
		] as const) {
			this.turn(
				`wing${side}`,
				-z * (glide + beat * 0.95 * effort),
				z * 0.1,
				0.05,
			);
			this.turn(`wingB${side}`, -z * (-0.12 + late * 0.5 * effort), 0, 0);
			this.turn(`wingC${side}`, -z * (-0.22 + late * 0.6 * effort), 0, 0);
			this.turn(`thigh${side}`, 0, 0, Math.sin(this.time * 3 + z) * 0.12);
			this.turn(`shin${side}`, 0, 0, Math.sin(this.time * 3.3 + z) * 0.1);
		}
		this.body.position.y = -beat * 0.03 * this.length * effort;
		this.turn("spine", 0, 0, beat * 0.03 * effort);
		this.turn("neck1", 0, 0, this.lag * 0.14 - beat * 0.04 * effort);
		this.turn("neck2", 0, 0, this.lag * 0.12 - beat * 0.04 * effort);
		this.turn("head", 0, Math.sin(this.time * 0.8) * 0.06, this.lag * 0.12);
	}

	private swim(dt: number, m: Motion) {
		this.flap += dt * (5 + this.kick * 15 + m.ground * 4);
		const w = 0.12 + this.kick * 0.12 + m.ground * 0.05;
		const wave = (lag: number, amount: number) =>
			Math.sin(this.flap - lag) * w * amount;
		const chain = [
			"chest",
			"spine",
			"tail1",
			"tail2",
			"tail3",
			"tail4",
			"tail5",
		];
		this.turn("hips", 0, wave(0, 0.3), 0);
		chain.forEach((name, i) => {
			this.turn(
				name,
				0,
				wave(i * 0.62, 0.35 + i * 0.36),
				-this.lag * 0.05 * (i > 1 ? 1 : 0),
			);
		});
		this.turn("neck1", 0, -wave(0.4, 0.5), this.lag * 0.08);
		this.turn("neck2", 0, -wave(0.7, 0.4), this.lag * 0.08);
		this.turn("head", 0, wave(0.2, 0.35), this.lag * 0.06);
		for (const [side, z] of [
			["L", -1],
			["R", 1],
		] as const) {
			const row = Math.sin(this.flap * 0.75);
			this.turn(`arm${side}`, z * (row * 0.3 + this.kick * 0.7), 0, row * 0.22);
			this.turn(`fore${side}`, z * row * 0.25, 0, 0);
			this.turn(`thigh${side}`, z * -row * 0.3, 0, -row * 0.15);
			this.turn(`shin${side}`, z * -row * 0.2, 0, 0);
		}
	}

	dispose() {
		this.root.removeFromParent();
		this.root.traverse((o) => {
			if (o instanceof THREE.SkinnedMesh) {
				(o.material as THREE.Material).dispose();
				o.skeleton.dispose();
			}
		});
	}
}
