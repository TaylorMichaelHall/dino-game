import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { BIOMES, type Biome, type FloraKind, HOURS, type Hour } from "./biomes";
import * as flora from "./flora";
import { BIOME, LAND, NOISE } from "./glsl";
import { clamp, ease, lerp, smooth, WATER } from "./space";

const FAR_FOG = 0.0066;

interface Scatter {
	geometry: THREE.BufferGeometry;
	count: number;
	/** Length of country before the arrangement repeats. */
	span: number;
	z: [number, number];
	/** Keep this strip along the track clear. */
	clear: number;
	size: [number, number];
	glow?: number;
	leafy?: boolean;
	sink?: number;
}

/**
 * Everything that isn't the action: sky, light, land, water and plants. It all
 * scrolls in shaders, so the world is endless and costs the CPU nothing.
 */
export class Stage {
	readonly root = new THREE.Group();
	readonly key = new THREE.DirectionalLight();
	private rim = new THREE.DirectionalLight();
	private fill = new THREE.HemisphereLight();
	readonly fog = new THREE.FogExp2(0xffffff, FAR_FOG);

	scroll = 0;
	private from: Biome = BIOMES[0];
	private to: Biome = BIOMES[0];
	private air = new THREE.Color("#ffffff");
	private airAmount = 0;

	/** 0..1 gloom from a meteor shower, and dread from the big one. */
	storm = 0;
	dread = 0;

	readonly uniforms = {
		uScroll: { value: 0 },
		uTime: { value: 0 },
		uBorder: { value: -1e6 },
		uBorderDir: { value: 1 },
		uGroundA: { value: new THREE.Color() },
		uGroundA2: { value: new THREE.Color() },
		uPathA: { value: new THREE.Color() },
		uGroundB: { value: new THREE.Color() },
		uGroundB2: { value: new THREE.Color() },
		uPathB: { value: new THREE.Color() },
		uWaterA: { value: new THREE.Color() },
		uWaterB: { value: new THREE.Color() },
		uLeafA: { value: new THREE.Color() },
		uLeafB: { value: new THREE.Color() },
		uLava: { value: new THREE.Vector2() },
		uTop: { value: new THREE.Color() },
		uMid: { value: new THREE.Color() },
		uLow: { value: new THREE.Color() },
		uSunColor: { value: new THREE.Color() },
		uSunDir: { value: new THREE.Vector3(0.3, 0.2, -1) },
		uMoonDir: { value: new THREE.Vector3(-0.3, 0.6, -1) },
		uStars: { value: 0 },
		uBack: { value: new THREE.Color() },
		uFogDensity: { value: FAR_FOG },
	};
	private floraDensity = new Map<FloraKind, { value: THREE.Vector2 }>();
	private sky: THREE.Mesh;
	private ranges: THREE.Mesh[] = [];
	private hour: Hour = {
		...HOURS[0],
		top: new THREE.Color(),
		mid: new THREE.Color(),
		low: new THREE.Color(),
		sun: new THREE.Color(),
		skyFill: new THREE.Color(),
		groundFill: new THREE.Color(),
		rim: new THREE.Color(),
	};

	constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
		scene.add(this.root);
		scene.fog = this.fog;
		const pmrem = new THREE.PMREMGenerator(renderer);
		scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
		scene.environmentIntensity = 0.32;
		pmrem.dispose();

		this.key.castShadow = true;
		this.key.shadow.mapSize.set(2048, 2048);
		this.key.shadow.radius = 5;
		this.key.shadow.bias = -0.0006;
		this.key.shadow.normalBias = 0.03;
		const cam = this.key.shadow.camera;
		cam.left = -10;
		cam.right = 10;
		cam.top = 9;
		cam.bottom = -5;
		cam.far = 40;
		scene.add(this.key, this.key.target, this.fill);
		this.root.add(this.rim, this.rim.target);

		this.sky = this.makeSky();
		this.root.add(this.sky, this.makeLand(), this.makeWater());
		this.makeRanges();
		this.makeFlora();
		this.setBiome(0);
	}

	// ------------------------------------------------------------- building

	private makeSky() {
		const material = new THREE.ShaderMaterial({
			side: THREE.BackSide,
			depthWrite: false,
			depthTest: false,
			fog: false,
			uniforms: this.uniforms,
			vertexShader: /* glsl */ `
				varying vec3 vDir;
				void main(){
					vDir = position;
					gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
				}`,
			fragmentShader: /* glsl */ `
				uniform vec3 uTop, uMid, uLow, uSunColor, uSunDir, uMoonDir;
				uniform float uTime, uStars, uScroll;
				varying vec3 vDir;
				${NOISE}
				void main(){
					vec3 d = normalize(vDir);
					float y = max(d.y, 0.);
					vec3 sky = mix(uLow, uMid, smoothstep(0., .2, y));
					sky = mix(sky, uTop, smoothstep(.14, .62, y));
					float s = max(dot(d, normalize(uSunDir)), 0.);
					float up = smoothstep(-.12, .02, uSunDir.y);
					sky += uSunColor * (pow(s, 9.) * .2 + pow(s, 90.) * .4) * up;
					vec3 disc = mix(uSunColor * 1.7, vec3(2., 1.8, 1.5), .4);
					float sun = smoothstep(.9986, .9989, s) * up * smoothstep(-.03, .0, d.y);

					// Stars, denser along a milky band
					float band = exp(-pow((d.x * .5 + d.y - .52) * 3.2, 2.));
					vec2 p = vec2(atan(d.x, -d.z) * 38., d.y * 46.);
					vec2 id = floor(p);
					float r = hash21(id);
					vec2 off = vec2(hash21(id + 3.1), hash21(id + 7.7)) * .7 + .15;
					float star = smoothstep(.02 + .05 * fract(r * 57.), .0, length(fract(p) - off)) * step(.8 - band * .25, r);
					star *= .55 + .45 * sin(uTime * (1. + r * 3.) + r * 60.);
					sky += uStars * (star * vec3(1.6, 1.8, 2.3) + band * fbm(d.xy * 7.) * vec3(.05, .06, .13)) * smoothstep(.02, .2, d.y);

					// Moon
					vec3 md = normalize(uMoonDir);
					float m = dot(d, md);
					vec3 mr = normalize(cross(md, vec3(0., 1., 0.)));
					vec2 mp = vec2(dot(d, mr), d.y - md.y) * 24.;
					float moon = smoothstep(.99735, .9977, m);
					float craters = fbm(mp * 1.7 + 4.);
					sky += uStars * (pow(max(m, 0.), 90.) * vec3(.22, .3, .5));
					sky = mix(sky, vec3(1.5, 1.6, 1.8) * (.55 + craters * .75), moon * smoothstep(.35, .8, uStars));

					// Long flat clouds lit from the sun's side
					float az = atan(d.x, -d.z);
					vec2 cp = vec2(az * 2.6 + uScroll * .0016 + uTime * .004, d.y * 11.);
					float c = fbm(cp * vec2(1., 1.4) + fbm(cp * 1.7) * .9);
					float cover = smoothstep(.5, .78, c) * smoothstep(.015, .09, d.y) * smoothstep(.62, .22, d.y);
					float lit = smoothstep(.35, .8, fbm(cp * vec2(1., 1.4) + vec2(.0, -.22) + fbm(cp * 1.7) * .9));
					vec3 cloud = mix(mix(uMid, uTop, .25) * .85, uLow * 1.05 + uSunColor * .32, 1. - lit * .8);
					cloud += uSunColor * pow(s, 14.) * .9 * up;
					sun *= 1. - cover * .85;
					sky = mix(sky, cloud, cover * .78);
					sky = mix(sky, disc, sun);
					sky = mix(uLow * .92, sky, smoothstep(-.03, .035, d.y));
					gl_FragColor = vec4(sky, 1.);
				}`,
		});
		const mesh = new THREE.Mesh(
			new THREE.SphereGeometry(300, 48, 32),
			material,
		);
		mesh.renderOrder = -100;
		mesh.frustumCulled = false;
		return mesh;
	}

	/** Hook a standard material up to the biome uniforms. */
	private patch(
		material: THREE.MeshStandardMaterial,
		edit: (shader: THREE.WebGLProgramParametersWithUniforms) => void,
		key: string,
	) {
		material.onBeforeCompile = (shader) => {
			Object.assign(shader.uniforms, this.uniforms);
			edit(shader);
		};
		material.customProgramCacheKey = () => key;
		return material;
	}

	private makeLand() {
		const xs = 190;
		const zs: number[] = [];
		for (let z = 26; z > 4; z -= 1.4) zs.push(z);
		for (let z = 4; z > -12; z -= 0.42) zs.push(z);
		for (let z = -12; z > -84; z -= 1.1) zs.push(z);
		const pos: number[] = [];
		const idx: number[] = [];
		zs.forEach((z, j) => {
			for (let i = 0; i <= xs; i++) {
				pos.push((i / xs - 0.5) * (z < -12 ? 190 : 130), 0, z);
				if (i === xs || j === zs.length - 1) continue;
				const a = j * (xs + 1) + i;
				idx.push(a, a + 1, a + xs + 1, a + 1, a + xs + 2, a + xs + 1);
			}
		});
		const g = new THREE.BufferGeometry();
		g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
		g.setAttribute(
			"normal",
			new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3),
		);
		g.setIndex(idx);
		const m = this.patch(
			new THREE.MeshStandardMaterial({ roughness: 0.96 }),
			(s) => {
				s.vertexShader = s.vertexShader
					.replace(
						"#include <common>",
						`#include <common>
						uniform float uScroll;
						varying vec3 vLand;
						${LAND}`,
					)
					.replace(
						"#include <beginnormal_vertex>",
						`float lx = position.x + uScroll;
						float e = .12;
						float h0 = land(lx, position.z);
						vec3 objectNormal = normalize(vec3(h0 - land(lx + e, position.z), e, h0 - land(lx, position.z + e)));`,
					)
					.replace(
						"#include <begin_vertex>",
						`vec3 transformed = vec3(position.x, h0, position.z);
						vLand = vec3(lx, h0, position.z);`,
					);
				s.fragmentShader = s.fragmentShader
					.replace(
						"#include <common>",
						`#include <common>
						varying vec3 vLand;
						uniform vec3 uGroundA, uGroundA2, uPathA, uGroundB, uGroundB2, uPathB;
						uniform vec2 uLava;
						${BIOME}${NOISE}`,
					)
					.replace(
						"#include <color_fragment>",
						`float b = biomeMix(vLand.x);
						float n = fbm(vLand.xz * .55);
						float fine = fbm(vLand.xz * vec2(4.5, 6.));
						float grit = vnoise(vLand.xz * vec2(24., 30.));
						vec3 g1 = mix(uGroundA, uGroundB, b);
						vec3 g2 = mix(uGroundA2, uGroundB2, b);
						vec3 path = mix(uPathA, uPathB, b);
						vec3 ground = mix(g1, g2, smoothstep(.3, .75, n + (fine - .5) * .4));
						float edge = abs(vLand.z + .05 + (fbm(vec2(vLand.x * .4, 3.)) - .5) * 1.1);
						float track = 1. - smoothstep(.55, 1.35, edge + (fine - .5) * .9);
						ground = mix(ground, path * (.82 + .3 * fine), track * .88);
						// Worn ruts and pebbles
						float rut = smoothstep(.2, .0, abs(edge - .42)) * track;
						ground *= 1. - rut * .16;
						ground *= .8 + .34 * grit * mix(.6, 1., track) + (fine - .5) * .22;
						// Damp shore
						ground = mix(ground, path * .55, smoothstep(${(WATER + 0.55).toFixed(2)}, ${(WATER + 0.05).toFixed(2)}, vLand.y));
						diffuseColor.rgb = ground;
						float lava = mix(uLava.x, uLava.y, b);`,
					)
					.replace(
						"#include <emissivemap_fragment>",
						`if (lava > .01) {
							vec2 q = vLand.xz * .9;
							q += (vec2(fbm(q * 1.3), fbm(q * 1.3 + 9.)) - .5) * 1.4;
							vec2 c = abs(fract(q) - .5);
							float crack = smoothstep(.055, .0, .5 - max(c.x, c.y)) * smoothstep(.42, .62, n) * (1. - track);
							totalEmissiveRadiance += vec3(2.6, .55, .08) * crack * lava * (.7 + .3 * sin(uTime * 2. + vLand.x));
						}`,
					);
			},
			"land",
		);
		const mesh = new THREE.Mesh(g, m);
		mesh.receiveShadow = true;
		mesh.frustumCulled = false;
		return mesh;
	}

	private makeWater() {
		const material = new THREE.ShaderMaterial({
			uniforms: this.uniforms,
			vertexShader: /* glsl */ `
				varying vec3 vAt, vWorld;
				uniform float uScroll;
				void main(){
					vAt = vec3(position.x + uScroll, position.y, position.z);
					vec4 w = modelMatrix * vec4(position, 1.);
					vWorld = w.xyz;
					gl_Position = projectionMatrix * viewMatrix * w;
				}`,
			fragmentShader: /* glsl */ `
				varying vec3 vAt, vWorld;
				uniform vec3 uWaterA, uWaterB, uLow, uMid, uTop, uSunColor, uSunDir;
				uniform vec2 uLava;
				uniform float uFogDensity;
				${BIOME}${NOISE}
				void main(){
					float b = biomeMix(vAt.x);
					float lava = mix(uLava.x, uLava.y, b);
					vec3 tint = mix(uWaterA, uWaterB, b);
					vec3 view = normalize(cameraPosition - vWorld);
					vec2 p = vAt.xz * vec2(.7, 1.6);
					float t = uTime * .5;
					float e = .08;
					float h = fbm(p + t * vec2(.5, .3)) + fbm(p * 2.3 - t * vec2(.4, .6)) * .5;
					float hx = fbm(p + vec2(e, 0.) + t * vec2(.5, .3)) + fbm((p + vec2(e, 0.)) * 2.3 - t * vec2(.4, .6)) * .5;
					float hz = fbm(p + vec2(0., e) + t * vec2(.5, .3)) + fbm((p + vec2(0., e)) * 2.3 - t * vec2(.4, .6)) * .5;
					float calm = 1.1 * smoothstep(60., 14., length(cameraPosition - vWorld)) + .12;
					vec3 n = normalize(vec3((h - hx) * calm, 1., (h - hz) * calm));
					float fres = pow(1. - max(dot(n, view), 0.), 3.);
					vec3 r = reflect(-view, n);
					vec3 sky = mix(uLow, mix(uMid, uTop, smoothstep(.2, .6, r.y)), smoothstep(.02, .3, r.y));
					vec3 col = mix(tint * (uLow * .3 + uMid * .25 + .12), sky, clamp(.25 + fres * .75, 0., 1.));
					vec3 sd = normalize(vec3(uSunDir.x, max(uSunDir.y, .06), uSunDir.z));
					float glint = pow(max(dot(normalize(r + vec3(0., .02, 0.)), sd), 0.), 140.);
					float path = pow(max(dot(normalize(vec3(r.x, .0, r.z)), normalize(vec3(sd.x, 0., sd.z))), 0.), 40.);
					col += uSunColor * (glint * 1.6 + path * smoothstep(.62, .95, h) * .55) * smoothstep(-.1, .05, uSunDir.y);
					float crust = fbm(vAt.xz * .8 + fbm(vAt.xz * .5 + t * .25) * 1.6);
					vec3 molten = mix(vec3(.09, .02, .015), vec3(3.4, .75, .09), smoothstep(.44, .7, crust));
					col = mix(col, molten, lava);
					float d = length(cameraPosition - vWorld);
					col = mix(col, uLow, 1. - exp(-pow(uFogDensity * d, 2.)));
					gl_FragColor = vec4(col, 1.);
				}`,
		});
		const g = new THREE.PlaneGeometry(200, 34, 1, 1).rotateX(-Math.PI / 2);
		g.translate(0, WATER, -23);
		const mesh = new THREE.Mesh(g, material);
		mesh.frustumCulled = false;
		return mesh;
	}

	/** Mountains and a smoking volcano, repeating every 300 units. */
	private makeRanges() {
		const span = 300;
		const w = 260;
		const d = 26;
		const g = new THREE.PlaneGeometry(span, 62, w, d).rotateX(-Math.PI / 2);
		const p = g.getAttribute("position");
		const colors: number[] = [];
		// Noise that wraps in x, so the two copies meet cleanly
		const r = flora.rng(77);
		const waves = Array.from({ length: 26 }, (_, i) => ({
			k: Math.round(2 + i * 1.8 + r() * 2),
			kz: (r() - 0.5) * 0.12 * (1 + i * 0.12),
			ph: r() * 6.28,
			a: 1 / (1 + i * 0.42),
		}));
		const ridge = (x: number, z: number) => {
			let s = 0;
			let t = 0;
			for (const v of waves) {
				s +=
					(1 -
						Math.abs(Math.sin((x / span) * Math.PI * v.k + z * v.kz + v.ph))) *
					v.a;
				t += v.a;
			}
			return s / t;
		};
		const volcanoX = 38;
		const rock = new THREE.Color("#5a5568");
		const low = new THREE.Color("#4e6a4a");
		const snow = new THREE.Color("#eef3ff");
		const cinder = new THREE.Color("#3a2a30");
		const c = new THREE.Color();
		for (let i = 0; i < p.count; i++) {
			const x = p.getX(i);
			const z = p.getZ(i);
			const depth = smooth(31, 4, z);
			let h = (ridge(x, z) - 0.36) * 62 * depth;
			h += 3 * depth;
			c.copy(low).lerp(rock, smooth(5, 13, h));
			c.lerp(snow, smooth(17, 21, h + Math.sin(x * 1.7 + z) * 1.4) * 0.9);
			const q = Math.hypot(x - volcanoX, (z + 2) * 1.05);
			const cone = 34 * Math.exp(-((q / 15) ** 1.15)) - smooth(3.4, 0, q) * 5;
			if (cone > h) {
				h = cone + Math.sin(Math.atan2(z + 2, x - volcanoX) * 9) * q * 0.045;
				c.copy(low).lerp(cinder, smooth(3, 9, h));
			}
			p.setY(i, h - 1.5);
			colors.push(c.r, c.g, c.b);
		}
		g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
		g.computeVertexNormals();
		const m = new THREE.MeshStandardMaterial({
			vertexColors: true,
			roughness: 1,
			envMapIntensity: 0.4,
		});
		const glow = new THREE.SpriteMaterial({
			map: radialTexture(),
			color: new THREE.Color(1.9, 0.5, 0.12),
			blending: THREE.AdditiveBlending,
			depthWrite: false,
			fog: false,
		});
		for (let i = 0; i < 2; i++) {
			const mesh = new THREE.Mesh(g, m);
			mesh.position.z = -112;
			mesh.frustumCulled = false;
			const fire = new THREE.Sprite(glow);
			fire.position.set(volcanoX, 29, 0);
			fire.scale.set(11, 8, 1);
			mesh.add(fire);
			for (let k = 0; k < 9; k++) {
				const puff = new THREE.Sprite(
					new THREE.SpriteMaterial({
						map: radialTexture(),
						transparent: true,
						depthWrite: false,
						opacity: 0.4,
					}),
				);
				puff.userData.age = k / 9;
				puff.userData.home = volcanoX;
				mesh.add(puff);
			}
			this.ranges.push(mesh);
			this.root.add(mesh);
		}
	}

	private makeFlora() {
		const kinds: Record<FloraKind, Scatter> = {
			grass: {
				geometry: flora.grass(),
				count: 6600,
				span: 58,
				z: [-10, 7],
				clear: 0.75,
				size: [0.6, 1.35],
				leafy: true,
			},
			fern: {
				geometry: flora.fern(),
				count: 420,
				span: 70,
				z: [-13, 3.2],
				clear: 1.5,
				size: [0.45, 1.15],
				leafy: true,
			},
			palm: {
				geometry: flora.palm(),
				count: 90,
				span: 110,
				z: [-36, -3.4],
				clear: 0,
				size: [0.7, 1.5],
				leafy: true,
			},
			conifer: {
				geometry: flora.conifer(),
				count: 260,
				span: 170,
				z: [-74, -8],
				clear: 0,
				size: [0.6, 1.5],
				leafy: true,
			},
			rock: {
				geometry: flora.rock(),
				count: 160,
				span: 90,
				z: [-34, 3.4],
				clear: 1.6,
				size: [0.25, 1.5],
				sink: 0.1,
			},
			snag: {
				geometry: flora.snag(),
				count: 90,
				span: 110,
				z: [-40, -2.2],
				clear: 0,
				size: [0.6, 1.5],
			},
			mushroom: {
				geometry: flora.mushroom(),
				count: 170,
				span: 80,
				z: [-22, 2.8],
				clear: 1.7,
				size: [0.25, 1.5],
				glow: 0.7,
			},
			crystal: {
				geometry: flora.crystal(),
				count: 150,
				span: 90,
				z: [-38, 3],
				clear: 1.7,
				size: [0.35, 2.1],
				glow: 0.5,
			},
			reed: {
				geometry: flora.reed(),
				count: 320,
				span: 80,
				z: [-13, -5.4],
				clear: 0,
				size: [0.7, 1.3],
				leafy: true,
			},
			ribs: {
				geometry: flora.ribs(),
				count: 9,
				span: 120,
				z: [-10, -3.2],
				clear: 0,
				size: [0.7, 1.3],
			},
		};
		let seed = 100;
		for (const [kind, s] of Object.entries(kinds) as [FloraKind, Scatter][])
			this.root.add(this.scatter(kind, s, seed++));
	}

	private scatter(kind: FloraKind, s: Scatter, seed: number) {
		const r = flora.rng(seed * 991);
		const g = new THREE.InstancedBufferGeometry();
		g.setAttribute("position", s.geometry.getAttribute("position"));
		g.setAttribute("normal", s.geometry.getAttribute("normal"));
		g.setAttribute("color", s.geometry.getAttribute("color"));
		g.setAttribute("sway", s.geometry.getAttribute("sway"));
		const place = new Float32Array(s.count * 4);
		const luck = new Float32Array(s.count * 2);
		for (let i = 0; i < s.count; i++) {
			let z = 0;
			do z = lerp(s.z[0], s.z[1], r());
			while (Math.abs(z) < s.clear);
			place.set(
				[r() * s.span, z, lerp(s.size[0], s.size[1], r() ** 1.7), r() * 6.283],
				i * 4,
			);
			luck.set([r(), r()], i * 2);
		}
		g.setAttribute("place", new THREE.InstancedBufferAttribute(place, 4));
		g.setAttribute("luck", new THREE.InstancedBufferAttribute(luck, 2));
		g.instanceCount = s.count;

		const density = { value: new THREE.Vector2() };
		this.floraDensity.set(kind, density);
		const material = this.patch(
			new THREE.MeshStandardMaterial({
				vertexColors: true,
				side: THREE.DoubleSide,
				roughness: kind === "crystal" ? 0.18 : 0.82,
				envMapIntensity: kind === "crystal" ? 1.5 : 0.35,
			}),
			(shader) => {
				shader.uniforms.uDensity = density;
				shader.vertexShader = shader.vertexShader
					.replace(
						"#include <common>",
						`#include <common>
						attribute vec4 place; attribute vec2 luck; attribute float sway;
						uniform vec2 uDensity;
						varying float vMix, vLuck;
						${BIOME}${LAND}`,
					)
					.replace(
						"#include <beginnormal_vertex>",
						`const float SPAN = ${s.span.toFixed(1)};
						float ax = place.x + floor((uScroll + SPAN * .5 - place.x) / SPAN) * SPAN;
						float lie = land(ax, place.y);
						vMix = biomeMix(ax);
						vLuck = luck.x;
						float grown = place.z * step(luck.y, mix(uDensity.x, uDensity.y, step(.5, vMix)));
						grown *= step(${(WATER + 0.12).toFixed(2)}, lie);
						// Fade in at the ends of the span so nothing pops
						grown *= smoothstep(SPAN * .5, SPAN * .5 - 2., abs(ax - uScroll));
						float ca = cos(place.w), sa = sin(place.w);
						mat2 turn = mat2(ca, -sa, sa, ca);
						vec3 objectNormal = normal;
						objectNormal.xz = turn * objectNormal.xz;
						${s.leafy ? "objectNormal = normalize(mix(objectNormal, vec3(0., 1., .15), .62));" : ""}`,
					)
					.replace(
						"#include <begin_vertex>",
						`vec3 transformed = position;
						transformed.xz = turn * transformed.xz;
						transformed *= grown;
						float gust = sin(uTime * 1.7 + ax * .6 + place.y * .5) * .6 + sin(uTime * 3.9 + ax * 1.7) * .25;
						transformed.x += gust * sway * sway * ${kind === "palm" || kind === "conifer" ? ".012" : ".12"} * grown;
						transformed += vec3(ax - uScroll, lie - ${(s.sink ?? 0.03).toFixed(2)}, place.y);`,
					);
				shader.fragmentShader = shader.fragmentShader
					.replace(
						"#include <common>",
						`#include <common>
						varying float vMix, vLuck;
						uniform vec3 uLeafA, uLeafB, uBack;`,
					)
					.replace(
						"#include <color_fragment>",
						`#include <color_fragment>
						diffuseColor.rgb *= ${s.leafy ? "mix(uLeafA, uLeafB, vMix) *" : ""} (.72 + .5 * vLuck);`,
					)
					.replace(
						"#include <emissivemap_fragment>",
						s.glow
							? `totalEmissiveRadiance += diffuseColor.rgb * ${s.glow.toFixed(2)} * (.8 + .4 * vLuck);`
							: s.leafy
								? "totalEmissiveRadiance += diffuseColor.rgb * uBack;"
								: "",
					)
					// Leaves shouldn't go dark on their back faces
					.replace(
						"#include <normal_fragment_begin>",
						s.leafy
							? "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;"
							: "#include <normal_fragment_begin>",
					);
			},
			`flora-${kind}`,
		);
		const mesh = new THREE.Mesh(g, material);
		mesh.frustumCulled = false;
		mesh.receiveShadow = s.z[1] > 0;
		return mesh;
	}

	// ---------------------------------------------------------------- biomes

	get biome() {
		return this.to;
	}

	/** With `ahead`, the new country starts that far up the track. */
	setBiome(index: number, ahead?: number, dir = 1) {
		const next = BIOMES[index % BIOMES.length];
		this.from = ahead === undefined ? next : this.to;
		this.to = next;
		const u = this.uniforms;
		u.uBorder.value = ahead === undefined ? -1e6 : this.scroll + ahead * dir;
		u.uBorderDir.value = dir;
		const [a, b] = [this.from, this.to];
		u.uGroundA.value.copy(a.ground);
		u.uGroundA2.value.copy(a.ground2);
		u.uPathA.value.copy(a.path);
		u.uWaterA.value.copy(a.water);
		u.uLeafA.value.copy(a.leaf);
		u.uGroundB.value.copy(b.ground);
		u.uGroundB2.value.copy(b.ground2);
		u.uPathB.value.copy(b.path);
		u.uWaterB.value.copy(b.water);
		u.uLeafB.value.copy(b.leaf);
		u.uLava.value.set(a.lava, b.lava);
		for (const [kind, d] of this.floraDensity)
			d.value.set(a.flora[kind] ?? 0, b.flora[kind] ?? 0);
		if (ahead === undefined) {
			this.air.copy(next.air);
			this.airAmount = next.airAmount;
		}
	}

	// ----------------------------------------------------------------- frame

	update(dt: number, time: number, cycle: number, camera: THREE.Camera) {
		const u = this.uniforms;
		u.uScroll.value = this.scroll;
		u.uTime.value = time;

		this.air.lerp(this.to.air, ease(0.5, dt));
		this.airAmount = lerp(this.airAmount, this.to.airAmount, ease(0.5, dt));
		this.blendHour(cycle);
		const h = this.hour;
		const gloom = 1 - this.storm * 0.55;
		const red = this.dread * 0.6;
		for (const [target, source, amount] of [
			[u.uTop.value, h.top, 0.6],
			[u.uMid.value, h.mid, 0.9],
			[u.uLow.value, h.low, 1],
		] as const) {
			const bright = Math.max(source.r, source.g, source.b);
			tmp.copy(this.air).multiplyScalar(bright);
			target.copy(source).lerp(tmp, this.airAmount * amount);
			target.lerp(tmp.setRGB(bright * 0.75, bright * 0.1, bright * 0.04), red);
			target.multiplyScalar(gloom);
		}
		u.uSunColor.value.copy(h.sun);
		u.uStars.value = h.stars;

		// The sun crosses behind the valley; the moon takes the night shift
		const day = (cycle - 0.25) * Math.PI * 2;
		u.uSunDir.value
			.set(-Math.cos(day) * 0.42 + 0.12, Math.sin(day) * 0.62 + 0.075, -1)
			.normalize();
		u.uMoonDir.value
			.set(Math.cos(day) * 0.4 + 0.1, -Math.sin(day) * 0.42 + 0.02, -1)
			.normalize();

		this.fog.color.copy(u.uLow.value);
		this.key.color.copy(h.sun).lerp(tmp.setRGB(1, 0.25, 0.1), red);
		this.key.intensity = h.sunPower * (1 - this.storm * 0.35);
		this.fill.color.copy(h.skyFill).lerp(this.air, this.airAmount * 0.5);
		this.fill.groundColor.copy(h.groundFill);
		this.fill.intensity = h.fill * (1 - this.storm * 0.25);
		this.rim.color.copy(h.rim);
		this.rim.intensity = h.rimPower;
		this.rim.position.set(u.uSunDir.value.x * 10, 3.5, -10);
		u.uBack.value.copy(h.rim).multiplyScalar(h.rimPower * 0.02);

		this.root.worldToLocal(this.sky.position.copy(camera.position));

		const span = 300;
		this.ranges.forEach((m, i) => {
			m.position.x =
				((((i * span - this.scroll) % (span * 2)) + span * 3) % (span * 2)) -
				span;
			for (const child of m.children) {
				const puff = child as THREE.Sprite;
				if (puff.userData.age === undefined) continue;
				puff.userData.age = (puff.userData.age + dt * 0.035) % 1;
				const a = puff.userData.age;
				puff.position.set(
					puff.userData.home - a * 20 + Math.sin(a * 9) * 1.2,
					30 + a * 20,
					0,
				);
				puff.scale.setScalar(5 + a * 20);
				const mat = puff.material;
				mat.opacity = Math.sin(a * Math.PI) * 0.5;
				mat.color
					.copy(h.mid)
					.multiplyScalar(0.55)
					.lerp(tmp.setRGB(1.6, 0.5, 0.2), clamp(0.35 - a * 1.6));
			}
		});
	}

	private blendHour(cycle: number) {
		const p = (((cycle % 1) + 1) % 1) * HOURS.length;
		const i = Math.floor(p);
		const [a, b] = [HOURS[i], HOURS[(i + 1) % HOURS.length]];
		// Linger at each hour, then slide to the next
		const t = smooth(0.12, 0.88, p - i);
		const h = this.hour;
		for (const k of [
			"top",
			"mid",
			"low",
			"sun",
			"skyFill",
			"groundFill",
			"rim",
		] as const)
			h[k].copy(a[k]).lerp(b[k], t);
		for (const k of ["sunPower", "fill", "rimPower", "stars"] as const)
			h[k] = lerp(a[k], b[k], t);
	}
}

const tmp = new THREE.Color();

let radial: THREE.Texture | undefined;
export function radialTexture() {
	if (radial) return radial;
	const c = document.createElement("canvas");
	c.width = c.height = 128;
	const g = c.getContext("2d");
	if (g) {
		const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
		grad.addColorStop(0, "rgba(255,255,255,1)");
		grad.addColorStop(0.35, "rgba(255,255,255,.45)");
		grad.addColorStop(1, "rgba(255,255,255,0)");
		g.fillStyle = grad;
		g.fillRect(0, 0, 128, 128);
	}
	radial = new THREE.CanvasTexture(c);
	return radial;
}
