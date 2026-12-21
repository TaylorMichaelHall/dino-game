import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

/** Bloom, then one pass for lens effects, tone mapping and grading. */
export class Post {
	private composer: EffectComposer;
	private bloom: UnrealBloomPass;
	private final: ShaderPass;
	readonly look: Record<
		"uFlash" | "uHurt" | "uRush" | "uGrey" | "uFringe" | "uDim",
		{ value: number }
	>;
	readonly focus: { value: THREE.Vector2 };
	readonly flashColor: { value: THREE.Color };

	constructor(
		private renderer: THREE.WebGLRenderer,
		scene: THREE.Scene,
		camera: THREE.Camera,
	) {
		const target = new THREE.WebGLRenderTarget(4, 4, {
			type: THREE.HalfFloatType,
			samples: 4,
		});
		this.composer = new EffectComposer(renderer, target);
		this.composer.addPass(new RenderPass(scene, camera));
		this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.26, 0.5, 1.05);
		this.composer.addPass(this.bloom);
		this.final = new ShaderPass({
			uniforms: {
				tDiffuse: { value: null },
				uFlash: { value: 0 },
				uHurt: { value: 0 },
				uRush: { value: 0 },
				uGrey: { value: 0 },
				uFringe: { value: 0 },
				uDim: { value: 0 },
				uFocus: { value: new THREE.Vector2(0.3, 0.5) },
				uFlashColor: { value: new THREE.Color("#fff") },
				uAspect: { value: 1 },
				uTime: { value: 0 },
			},
			vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
			fragmentShader: /* glsl */ `
				uniform sampler2D tDiffuse; uniform float uFlash, uHurt, uRush, uGrey, uFringe, uDim, uAspect, uTime;
				uniform vec2 uFocus; uniform vec3 uFlashColor; varying vec2 vUv;
				vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
				void main(){
					vec2 away = vUv - uFocus;
					vec3 c;
					if (uRush > .01) {
						c = vec3(0.);
						float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
						float reach = uRush * .05 * smoothstep(.12, .8, length(away * vec2(uAspect * .6, 1.)));
						for (int i = 0; i < 8; i++) c += texture2D(tDiffuse, vUv - away * reach * (float(i) + jitter) / 8.).rgb;
						c /= 8.;
					} else c = texture2D(tDiffuse, vUv).rgb;
					if (uFringe > .001 && uRush < .01) {
						vec2 o = away * uFringe * .035;
						c.r = texture2D(tDiffuse, vUv + o).r; c.b = texture2D(tDiffuse, vUv - o).b;
					}
					c *= 1.04;
					c = aces(c * .92);
					// A touch of warmth in the lights, teal in the shadows
					float l = dot(c, vec3(.2126, .7152, .0722));
					c = mix(c, c * mix(vec3(.93, 1.01, 1.06), vec3(1.035, 1., .955), smoothstep(.1, .8, l)), .8);
					c = mix(vec3(l), c, 1.1);
					c = mix(c, c * c * (3. - 2. * c), .22);
					c = mix(c, vec3(l) * vec3(1.02, .96, .88) * .82, uGrey);
					vec2 v = (vUv - .5) * vec2(1.05, 1.1);
					float edge = dot(v, v);
					c *= 1. - smoothstep(.12, .75, edge) * .5;
					c = mix(c, vec3(.75, .04, .03), uHurt * smoothstep(.05, .5, edge) * .85);
					c = mix(c, uFlashColor, uFlash);
					c *= 1. - uDim;
					c = mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c));
					c += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 200.;
					gl_FragColor = vec4(c, 1.);
				}`,
		});
		this.composer.addPass(this.final);
		const u = this.final.uniforms;
		this.look = u as unknown as Post["look"];
		this.focus = u.uFocus as { value: THREE.Vector2 };
		this.flashColor = u.uFlashColor as { value: THREE.Color };
	}

	resize(w: number, h: number, ratio: number) {
		this.renderer.setPixelRatio(ratio);
		this.renderer.setSize(w, h, false);
		this.composer.setPixelRatio(ratio);
		this.composer.setSize(w, h);
		// Bloom is a blur; half resolution looks the same for a quarter of the work
		this.bloom.setSize((w * ratio) / 2, (h * ratio) / 2);
		this.final.uniforms.uAspect.value = w / h;
	}

	render(time: number) {
		this.final.uniforms.uTime.value = time % 10;
		this.composer.render();
	}
}
