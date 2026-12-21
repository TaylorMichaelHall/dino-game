import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { DNA_COLORS, RULES } from "../sim/rules.ts";
import type { Gate } from "../sim/World.ts";
import { wx, wy } from "./space";

const RADIUS = RULES.OBSTACLE_WIDTH / 200;
const LENGTH = 15;
const TURN = 2.1;

/**
 * A strand of DNA standing on its open end at y = 0 and running up out of
 * sight. Vertex colour red marks how brightly a part shines.
 */
function helix() {
	const parts: THREE.BufferGeometry[] = [];
	const shine = (g: THREE.BufferGeometry, v: number) => {
		const n = g.getAttribute("position").count;
		g.setAttribute(
			"color",
			new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(v), 3),
		);
		g.deleteAttribute("uv");
		parts.push(g);
	};
	const r = RADIUS * 0.8;
	class Coil extends THREE.Curve<THREE.Vector3> {
		constructor(private phase: number) {
			super();
		}
		getPoint(t: number, out = new THREE.Vector3()) {
			const y = t * LENGTH;
			const a = y * TURN + this.phase;
			return out.set(Math.cos(a) * r, y + 0.02, Math.sin(a) * r);
		}
	}
	for (const phase of [0, Math.PI])
		shine(new THREE.TubeGeometry(new Coil(phase), 230, 0.052, 7), 1);
	for (let y = 0.1; y < LENGTH; y += 0.225) {
		const a = y * TURN;
		const rung = new THREE.CylinderGeometry(0.017, 0.017, r * 2, 5);
		rung
			.rotateZ(Math.PI / 2)
			.rotateY(-a)
			.translate(0, y, 0);
		shine(rung, 0.35);
		for (const s of [1, -1]) {
			const node = new THREE.IcosahedronGeometry(0.036, 1);
			node.translate(Math.cos(a) * r * 0.38 * s, y, Math.sin(a) * r * 0.38 * s);
			shine(mergeIndex(node), 0.8);
		}
	}
	return mergeGeometries(parts);
}
/** Icosahedra come unindexed; the rest don't. */
function mergeIndex(g: THREE.BufferGeometry) {
	g.setIndex(
		Array.from({ length: g.getAttribute("position").count }, (_, i) => i),
	);
	return g;
}

interface Pair {
	group: THREE.Group;
	coils: THREE.Mesh[];
}

export class Gates {
	readonly root = new THREE.Group();
	private pool: Pair[] = [];
	private used = new Map<number, Pair>();
	private flash = { value: 0 };
	private time = { value: 0 };
	private coil = helix();
	private sleeve = new THREE.CylinderGeometry(
		RADIUS,
		RADIUS,
		LENGTH,
		28,
		1,
		true,
	).translate(0, LENGTH / 2, 0);
	private collar = new THREE.LatheGeometry(
		[
			[RADIUS - 0.05, 0.0],
			[RADIUS + 0.045, 0.0],
			[RADIUS + 0.06, 0.03],
			[RADIUS + 0.06, 0.13],
			[RADIUS + 0.03, 0.17],
			[RADIUS - 0.02, 0.17],
		].map(([x, y]) => new THREE.Vector2(x, y)),
		32,
	);
	private lip = new THREE.TorusGeometry(RADIUS + 0.005, 0.026, 10, 40).rotateX(
		Math.PI / 2,
	);
	private steel = new THREE.MeshStandardMaterial({
		color: "#39424f",
		metalness: 0.9,
		roughness: 0.32,
		envMapIntensity: 1.3,
	});
	private looks = DNA_COLORS.map((hex) => {
		const color = new THREE.Color(hex);
		const lit = (gain: number, vary: boolean) => {
			const m = new THREE.MeshStandardMaterial({
				color: color.clone().multiplyScalar(0.5),
				vertexColors: vary,
				roughness: 0.25,
				emissive: color,
				emissiveIntensity: gain,
			});
			m.onBeforeCompile = (s) => {
				s.uniforms.uFlash = this.flash;
				s.fragmentShader = s.fragmentShader
					.replace(
						"#include <common>",
						"#include <common>\nuniform float uFlash;",
					)
					.replace(
						"#include <emissivemap_fragment>",
						`${vary ? "totalEmissiveRadiance = mix(vec3(.5), totalEmissiveRadiance, smoothstep(.3, .9, vColor.r));" : ""}
						totalEmissiveRadiance += vec3(uFlash * 1.6);`,
					);
			};
			m.customProgramCacheKey = () => `gate-${vary}`;
			return m;
		};
		const glass = new THREE.ShaderMaterial({
			transparent: true,
			depthWrite: false,
			side: THREE.DoubleSide,
			uniforms: {
				uColor: { value: color },
				uFlash: this.flash,
				uTime: this.time,
			},
			vertexShader: /* glsl */ `
				varying vec3 vN, vV; varying float vY;
				void main(){
					vec4 mv = modelViewMatrix * vec4(position, 1.);
					vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vY = position.y;
					gl_Position = projectionMatrix * mv;
				}`,
			fragmentShader: /* glsl */ `
				uniform vec3 uColor; uniform float uFlash, uTime;
				varying vec3 vN, vV; varying float vY;
				void main(){
					float rim = pow(1. - abs(dot(normalize(vN), vV)), 1.8);
					float band = smoothstep(.96, 1., sin(vY * 5. - uTime * 5.));
					float mouth = exp(-vY * 2.6);
					vec3 c = uColor * (rim * .95 + band * .22 + mouth * .5) + vec3(uFlash * .6);
					gl_FragColor = vec4(c, clamp(.09 + rim * .3 + mouth * .1, 0., 1.));
				}`,
		});
		return { coil: lit(1.5, true), lip: lit(3.2, false), glass };
	});

	private make(): Pair {
		const group = new THREE.Group();
		const coils: THREE.Mesh[] = [];
		for (const up of [1, -1]) {
			const strand = new THREE.Group();
			strand.scale.y = up;
			const coil = new THREE.Mesh(this.coil);
			coil.castShadow = true;
			const collar = new THREE.Mesh(this.collar, this.steel);
			collar.castShadow = true;
			const lip = new THREE.Mesh(this.lip);
			lip.position.y = 0.01;
			const glass = new THREE.Mesh(this.sleeve);
			glass.renderOrder = 5;
			for (const o of [coil, collar, lip, glass]) o.frustumCulled = false;
			strand.add(coil, collar, lip, glass);
			coils.push(coil);
			group.add(strand);
		}
		this.root.add(group);
		return { group, coils };
	}

	/** `ahead` is how much further they've moved since the last tick. */
	update(gates: Gate[], ahead: number, time: number, flash: number) {
		this.time.value = time;
		this.flash.value = flash;
		const live = new Set<number>();
		for (const g of gates) {
			live.add(g.id);
			let pair = this.used.get(g.id);
			if (!pair) {
				pair = this.pool.pop() ?? this.make();
				this.used.set(g.id, pair);
				const look = this.looks[g.color];
				for (const strand of pair.group.children) {
					const [coil, , lip, glass] = strand.children as THREE.Mesh[];
					coil.material = look.coil;
					lip.material = look.lip;
					glass.material = look.glass;
				}
				pair.group.visible = true;
				pair.group.children[0].position.y = wy(g.top);
				pair.group.children[1].position.y = wy(g.top + RULES.GAP_SIZE);
			}
			pair.group.position.x = wx(g.x + RULES.OBSTACLE_WIDTH / 2) - ahead;
			pair.coils[0].rotation.y = time * 1.7 + g.id;
			pair.coils[1].rotation.y = -time * 1.7 + g.id;
		}
		for (const [id, pair] of this.used)
			if (!live.has(id)) {
				pair.group.visible = false;
				this.used.delete(id);
				this.pool.push(pair);
			}
	}
}
