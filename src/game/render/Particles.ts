import * as THREE from "three";

export enum Kind {
	Glow = 0,
	Streak = 1,
	Smoke = 2,
	Shard = 3,
	Ring = 4,
	Star = 5,
	Confetti = 6,
}

export interface Spark {
	kind: Kind;
	x: number;
	y: number;
	z?: number;
	vx?: number;
	vy?: number;
	vz?: number;
	life: number;
	size: number;
	/** Size at the end of its life, relative to the start. */
	grow?: number;
	/** Length along the direction of travel, relative to size. */
	stretch?: number;
	color: THREE.Color;
	alpha?: number;
	/** 1 adds light, 0 covers what's behind. */
	add?: number;
	gravity?: number;
	drag?: number;
	/** Moves with the scenery. */
	drift?: boolean;
	/** Fixed direction for things that don't move, like lightning. */
	dir?: [number, number, number];
}

const MAX = 2600;
const STRIDE = 16;

/** One draw call for every spark, puff, ring and scrap of confetti. */
export class Particles {
	readonly mesh: THREE.Mesh;
	private live: (Required<Omit<Spark, "dir">> & {
		age: number;
		seed: number;
		dir: [number, number, number] | null;
	})[] = [];
	private data = new Float32Array(MAX * STRIDE);
	private buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE);
	private geometry = new THREE.InstancedBufferGeometry();

	constructor() {
		const g = this.geometry;
		g.setAttribute(
			"position",
			new THREE.Float32BufferAttribute(
				[-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0],
				3,
			),
		);
		g.setIndex([0, 1, 2, 0, 2, 3]);
		this.buffer.setUsage(THREE.DynamicDrawUsage);
		const at = (name: string, size: number, offset: number) =>
			g.setAttribute(
				name,
				new THREE.InterleavedBufferAttribute(this.buffer, size, offset),
			);
		at("aPos", 3, 0);
		at("aSize", 1, 3);
		at("aDir", 3, 4);
		at("aStretch", 1, 7);
		at("aColor", 4, 8);
		at("aInfo", 4, 12); // kind, additive, age 0..1, seed
		const material = new THREE.ShaderMaterial({
			transparent: true,
			depthWrite: false,
			blending: THREE.CustomBlending,
			blendSrc: THREE.OneFactor,
			blendDst: THREE.OneMinusSrcAlphaFactor,
			vertexShader: /* glsl */ `
				attribute vec3 aPos, aDir; attribute float aSize, aStretch; attribute vec4 aColor, aInfo;
				varying vec2 vUv; varying vec4 vColor, vInfo;
				void main(){
					vUv = position.xy + .5; vColor = aColor; vInfo = aInfo;
					vec4 mv = viewMatrix * vec4(aPos, 1.);
					vec2 along = vec2(1., 0.);
					float l = length(aDir);
					if (l > .0001) {
						vec2 d = (viewMatrix * vec4(aDir, 0.)).xy;
						along = d / max(length(d), .0001);
					} else {
						float a = aInfo.w * 6.283 + (aInfo.x > 2.5 && aInfo.x < 3.5 || aInfo.x > 5.5 ? aInfo.z * 14. * (aInfo.w - .5) : aInfo.z * (aInfo.w - .5) * 1.5);
						if (aInfo.x > 3.5 && aInfo.x < 5.5) a = 0.;
						along = vec2(cos(a), sin(a));
					}
					vec2 across = vec2(-along.y, along.x);
					vec2 size = vec2(aSize * aStretch, aSize);
					if (aInfo.x > 5.5) size.y *= .35 + .65 * abs(sin(aInfo.z * 22. + aInfo.w * 40.));
					mv.xy += along * position.x * size.x + across * position.y * size.y;
					gl_Position = projectionMatrix * mv;
				}`,
			fragmentShader: /* glsl */ `
				varying vec2 vUv; varying vec4 vColor, vInfo;
				float h(vec2 p){ return fract(sin(dot(p, vec2(12.98, 78.23))) * 43758.5); }
				float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
					return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
				void main(){
					vec2 p = vUv * 2. - 1.;
					float r = length(p), a = 0.;
					vec3 c = vColor.rgb;
					float k = vInfo.x;
					if (k < .5) { a = pow(max(1. - r, 0.), 2.); c = mix(c, vec3(max(max(c.r, c.g), c.b)), smoothstep(.45, 0., r) * .6); }
					else if (k < 1.5) { a = smoothstep(1., 0., abs(p.y)) * smoothstep(1., .2, abs(p.x)); a *= a; c = mix(c, vec3(max(max(c.r, c.g), c.b)), a * .7); }
					else if (k < 2.5) { a = smoothstep(1., .1, r + (n(p * 2.2 + vInfo.w * 40.) - .5) * .9); c *= .75 + .5 * vUv.y; }
					else if (k < 3.5) { a = step(abs(p.x) + abs(p.y) * 1.8, .9); c *= .7 + .6 * vUv.x; }
					else if (k < 4.5) { a = smoothstep(.12, .0, abs(r - .86)) + smoothstep(.86, .3, abs(r - .86) * 3.) * .0 + smoothstep(.0, .86, r) * step(r, .86) * .16; }
					else if (k < 5.5) { a = smoothstep(.34, 0., abs(p.x * p.y) * 14. + r * .34) * smoothstep(1., .5, r); c = mix(c, vec3(1.5), smoothstep(.3, 0., r)); }
					else { a = 1.; c *= .8 + .35 * vUv.x; }
					a *= vColor.a;
					if (a < .004) discard;
					gl_FragColor = vec4(c * a, a * (1. - vInfo.y));
				}`,
		});
		this.mesh = new THREE.Mesh(g, material);
		this.mesh.frustumCulled = false;
		this.mesh.renderOrder = 20;
	}

	get count() {
		return this.live.length;
	}

	emit(s: Spark) {
		if (this.live.length >= MAX) return;
		this.live.push({
			z: 0,
			vx: 0,
			vy: 0,
			vz: 0,
			grow: 0.2,
			stretch: 1,
			alpha: 1,
			add: 1,
			gravity: 0,
			drag: 0,
			drift: false,
			...s,
			dir: s.dir ?? null,
			age: 0,
			seed: Math.random(),
		});
	}

	/** Scatter `count` sparks outwards from a point. */
	burst(
		count: number,
		speed: number,
		s: Spark,
		{ aim = 0, spread = Math.PI * 2, depth = 0.6 } = {},
	) {
		for (let i = 0; i < count; i++) {
			const a = aim + (Math.random() - 0.5) * spread;
			const v = speed * (0.35 + Math.random() * 0.65);
			this.emit({
				...s,
				vx: (s.vx ?? 0) + Math.cos(a) * v,
				vy: (s.vy ?? 0) + Math.sin(a) * v,
				vz: (s.vz ?? 0) + (Math.random() - 0.5) * v * depth,
				life: s.life * (0.6 + Math.random() * 0.4),
				size: s.size * (0.6 + Math.random() * 0.7),
			});
		}
	}

	clear() {
		this.live.length = 0;
	}

	/** `drift` is how far the scenery moved this frame. */
	update(dt: number, drift: number) {
		const d = this.data;
		let n = 0;
		for (const p of this.live) {
			p.age += dt;
			if (p.age >= p.life) continue;
			this.live[n] = p;
			const o = n * STRIDE;
			n++;
			const slow = Math.exp(-p.drag * dt);
			p.vx *= slow;
			p.vy = p.vy * slow - p.gravity * dt;
			p.vz *= slow;
			p.x += p.vx * dt - (p.drift ? drift : 0);
			p.y += p.vy * dt;
			p.z += p.vz * dt;
			const t = p.age / p.life;
			const stretched = p.stretch !== 1;
			d[o] = p.x;
			d[o + 1] = p.y;
			d[o + 2] = p.z;
			d[o + 3] = p.size * (1 + (p.grow - 1) * t);
			d[o + 4] = p.dir ? p.dir[0] : stretched ? p.vx : 0;
			d[o + 5] = p.dir ? p.dir[1] : stretched ? p.vy : 0;
			d[o + 6] = p.dir ? p.dir[2] : stretched ? p.vz : 0;
			d[o + 7] = p.stretch;
			d[o + 8] = p.color.r;
			d[o + 9] = p.color.g;
			d[o + 10] = p.color.b;
			const fade =
				p.kind === Kind.Smoke
					? Math.sin(Math.PI * Math.min(1, t + 0.12))
					: 1 - t * t;
			d[o + 11] = p.alpha * Math.max(0, fade);
			d[o + 12] = p.kind;
			d[o + 13] = p.add;
			d[o + 14] = t;
			d[o + 15] = p.seed;
		}
		this.live.length = n;
		this.geometry.instanceCount = n;
		this.mesh.visible = n > 0;
		this.buffer.clearUpdateRanges();
		this.buffer.addUpdateRange(0, n * STRIDE);
		this.buffer.needsUpdate = true;
	}
}
