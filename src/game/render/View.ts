import * as THREE from "three";
import {
	DINOS,
	DNA_COLORS,
	type PickupKind,
	RULES,
	SUPERS,
	type SuperKind,
} from "../sim/rules.ts";
import type { GameEvent, World } from "../sim/World.ts";
import { Creature, loadModels } from "./Creature";
import { Gates } from "./Gates";
import { Coins, PICKUP_COLOR, Pickups, pickupModel } from "./Loot";
import { Kind, Particles } from "./Particles";
import { Post } from "./Post";
import { Spectacle } from "./Spectacle";
import { Stage } from "./Stage";
import { clamp, ease, fieldX, lerp, smooth, TRACK, wx, wy } from "./space";

export type Act = "title" | "launch" | "play" | "over";

const HOME = wx(RULES.DINO_START_X + 20);
const size = (width: number) => (width * RULES.DINO_HITBOX_FACTOR * 1.35) / 100;
const hot = (c: string, gain = 1.6) => new THREE.Color(c).multiplyScalar(gain);

const GOLD = hot("#ffc531", 1.7);
const WHITE = new THREE.Color(1.8, 1.8, 1.8);
const LIME = hot("#8dff1f", 1.2);
const FLAME = [hot("#ff9a2b", 1.8), hot("#ff5410", 1.6), hot("#ffd34a", 1.6)];
const ZAP = new THREE.Color(2.2, 2.3, 3.4);
const DUST = new THREE.Color();
const LOOT = Object.fromEntries(
	Object.entries(PICKUP_COLOR).map(([k, c]) => [k, hot(c)]),
) as Record<PickupKind, THREE.Color>;
const GATE = DNA_COLORS.map((c) => hot(c, 1.8));

interface Shot {
	at: THREE.Vector3;
	look: THREE.Vector3;
	fov: number;
}
const shot = (): Shot => ({
	at: new THREE.Vector3(),
	look: new THREE.Vector3(),
	fov: 32,
});

/** Draws a World. Never changes it. */
export class View {
	readonly renderer: THREE.WebGLRenderer;
	private scene = new THREE.Scene();
	private camera = new THREE.PerspectiveCamera(32, 1, 0.1, 900);
	private stage: Stage;
	private post: Post;
	private gates = new Gates();
	private coins = new Coins();
	private pickups = new Pickups();
	readonly particles = new Particles();
	private spectacle: Spectacle;
	private dinos: Creature[] = [];
	private supers = new Map<SuperKind, Creature>();
	private quetz!: Creature;
	private rex!: Creature;

	act: Act = "title";
	private actTime = 0;
	private time = 0;
	private from = shot();
	private to = shot();
	private now = shot();
	private swoop = 1;
	private swoopTime = 1;

	/** 0 watching from the right of the track, 1 from the left. */
	private side = 0;
	private roll = 0;
	private spin = 0;
	private shake = 0;
	private flash = 0;
	private hurt = 0;
	private rush = 0;
	private speed = 0;
	private lastY = 0;
	private leaving: { creature: Creature; t: number } | null = null;
	private quetzAt = 0;
	private swap = 0;
	private zap = 0;
	private fallen = { y: 0, v: 0, spin: 0 };
	private motes = 0;
	private step = 0;

	private width = 1;
	private height = 1;
	private quality = 1;
	private slow = 0;
	calm = false;
	onImpact: (strength: number) => void = () => {};
	onThunder: () => void = () => {};

	constructor(readonly canvas: HTMLCanvasElement) {
		this.renderer = new THREE.WebGLRenderer({
			canvas,
			antialias: false,
			alpha: true,
			powerPreference: "high-performance",
		});
		this.renderer.shadowMap.enabled = true;
		this.renderer.shadowMap.type = THREE.PCFShadowMap;
		this.stage = new Stage(this.scene, this.renderer);
		this.spectacle = new Spectacle(this.particles, this.stage.root);
		this.spectacle.onImpact = (s) => {
			this.jolt(s);
			this.onImpact(s);
		};
		this.scene.add(
			this.gates.root,
			this.coins.mesh,
			this.pickups.root,
			this.spectacle.root,
			this.particles.mesh,
		);
		this.post = new Post(this.renderer, this.scene, this.camera);
	}

	async load(progress: (done: number) => void) {
		await loadModels((p) => progress(p * 0.7));
		for (const d of DINOS)
			this.dinos.push(new Creature(d.model, size(d.width)));
		for (const [kind, s] of Object.entries(SUPERS))
			this.supers.set(kind as SuperKind, new Creature(s.model, size(s.width)));
		this.quetz = new Creature("quetz", 3.4);
		this.rex = new Creature("superTrex", 5.4);
		const all = [...this.dinos, ...this.supers.values(), this.quetz, this.rex];
		for (const c of all) this.scene.add(c.root);
		this.spectacle.populate();
		// Draw everything once behind the loading screen, so nothing hitches later
		this.resize();
		const hidden: THREE.Object3D[] = [];
		this.scene.traverse((o) => {
			// three only honours envMapIntensity on a material's own map
			const m = (o as THREE.Mesh).material;
			for (const one of Array.isArray(m) ? m : [m])
				if (
					one instanceof THREE.MeshStandardMaterial &&
					one.envMapIntensity !== 1
				)
					one.envMap = this.scene.environment;
			if (!o.visible) {
				hidden.push(o);
				o.visible = true;
			}
		});
		progress(0.8);
		await this.renderer.compileAsync(this.scene, this.camera);
		progress(0.95);
		this.post.render(0);
		for (const o of hidden) o.visible = false;
		for (const c of all) c.root.visible = false;
		progress(1);
	}

	/** Portraits of every dino and pickup for the interface. */
	icons() {
		const icons: Record<string, string> = {};
		const canvas = document.createElement("canvas");
		const px = 160;
		canvas.width = canvas.height = px;
		const pen = canvas.getContext("2d");
		if (!pen) return icons;
		const scene = new THREE.Scene();
		scene.environment = this.scene.environment;
		scene.environmentIntensity = 0.5;
		const sun = new THREE.DirectionalLight("#fff2dd", 3);
		sun.position.set(-1, 2, 2.4);
		const rim = new THREE.DirectionalLight("#ff9ad0", 2.4);
		rim.position.set(1, 1, -2);
		scene.add(sun, rim);
		const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -20, 20);
		const r = this.renderer;
		r.setPixelRatio(1);
		r.setSize(px, px, false);
		r.setClearColor(0, 0);
		r.toneMapping = THREE.ACESFilmicToneMapping;
		const snap = (
			name: string,
			subject: THREE.Object3D,
			extent: number,
			yaw: number,
		) => {
			subject.rotation.y = yaw;
			scene.add(subject);
			subject.updateMatrixWorld(true);
			const box = new THREE.Box3().setFromObject(subject, true);
			const mid = box.getCenter(new THREE.Vector3());
			const s = box.getSize(new THREE.Vector3());
			const half = Math.max(extent, (Math.max(s.x, s.y) / 2) * 1.04);
			camera.position.copy(mid);
			camera.left = camera.bottom = -half;
			camera.right = camera.top = half;
			camera.updateProjectionMatrix();
			r.render(scene, camera);
			pen.clearRect(0, 0, px, px);
			pen.drawImage(r.domElement, 0, 0);
			icons[name] = canvas.toDataURL();
			subject.removeFromParent();
		};
		const pose = { ground: 1, speed: 3, fall: 0 };
		for (const [id, model] of [
			...DINOS.map((d) => [d.id, d.model]),
			...Object.entries(SUPERS).map(([k, s]) => [k, s.model]),
		]) {
			const c = new Creature(model, 2, false);
			for (let i = 0; i < 12; i++) c.update(0.03, pose);
			snap(id, c.root, 0, -0.45);
			c.dispose();
		}
		for (const kind of Object.keys(PICKUP_COLOR) as PickupKind[])
			snap(kind, pickupModel(kind), 0, kind === "DIRECTION_FLIP" ? 0 : -0.35);
		snap(
			"COIN",
			new THREE.Mesh(this.coins.mesh.geometry, this.coins.mesh.material),
			0,
			-0.35,
		);
		r.toneMapping = THREE.NoToneMapping;
		this.resize();
		return icons;
	}

	// ---------------------------------------------------------------- framing

	resize() {
		this.width = this.canvas.clientWidth || innerWidth;
		this.height = this.canvas.clientHeight || innerHeight;
		const most = Math.sqrt(5.2e6 / (this.width * this.height));
		const ratio = Math.min(devicePixelRatio, 2, most) * this.quality;
		this.post.resize(this.width, this.height, ratio);
		this.camera.aspect = this.width / this.height;
		this.frameShot(this.to, this.act === "title");
	}

	/** Half the width of the action plane on screen, in world units. */
	private halfWidth() {
		const a = this.width / this.height;
		return Math.max(3.72 * a, 3.15);
	}
	private centreX() {
		const half = this.halfWidth();
		const share = lerp(0.18, 0.23, smooth(0.8, 1.6, this.width / this.height));
		return Math.min(HOME + (1 - share * 2) * half, 11.4 - half);
	}
	/** Field x just past the right of the screen, where new things can appear. */
	get edge() {
		return Math.max(
			RULES.CANVAS_WIDTH,
			fieldX(this.centreX() + this.halfWidth()) + 70,
		);
	}

	private frameShot(s: Shot, title: boolean) {
		const a = this.width / this.height;
		if (title) {
			// Low and in front, looking back at the chase
			s.fov = a > 1 ? 34 : 45;
			if (a > 1) {
				s.at.set(1.4, 0.5, 5.2);
				s.look.set(-4.4 + a * 0.75, 1.3, -0.8);
			} else {
				s.at.set(2.5, 0.7, 5.3);
				s.look.set(-3.7, 1.25, 0);
			}
			return;
		}
		s.fov = lerp(44, 32, smooth(0.7, 1.5, a));
		const half = this.halfWidth();
		const distance = half / a / Math.tan((s.fov * Math.PI) / 360);
		const y = lerp(2.55, 2.72, smooth(0.6, 1.4, a));
		s.look.set(this.centreX(), y, 0);
		s.at.set(this.centreX() - 0.75, y + 0.55, distance);
	}

	/** Cut or glide to another scene, or let a glide in progress finish. */
	show(scene: Act, seconds: number | "glide" = 0) {
		const was = this.act;
		this.act = scene;
		this.actTime = 0;
		if (scene === "over") this.fallen = { y: this.lastY, v: 3.4, spin: 0 };
		if (seconds === "glide") return;
		this.from = {
			at: this.now.at.clone(),
			look: this.now.look.clone(),
			fov: this.now.fov,
		};
		this.frameShot(this.to, scene === "title");
		this.swoop = seconds ? 0 : 1;
		this.swoopTime = seconds || 1;
		if (scene === "title") {
			this.stage.setBiome(0);
			this.particles.clear();
			this.rex.roar(0);
		}
		if (scene === "launch" && was === "title") this.rex.roar(1.3);
	}

	/** Forget the last run. */
	reset() {
		this.particles.clear();
		this.spectacle.reset();
		this.stage.setBiome(0);
		this.leaving = null;
		this.side =
			this.roll =
			this.spin =
			this.rush =
			this.quetzAt =
			this.swap =
				0;
		this.shake = this.flash = this.hurt = 0;
		this.lastY = TRACK + 0.6;
	}

	/** Where something on the field is on screen, in CSS pixels. */
	project(x: number, y: number) {
		const v = tmp.set(wx(x), wy(y), 0).project(this.camera);
		return {
			x: ((v.x + 1) / 2) * this.width,
			y: ((1 - v.y) / 2) * this.height,
		};
	}

	jolt(strength: number) {
		if (!this.calm) this.shake = Math.max(this.shake, strength);
	}
	private pop(strength: number, color = "#ffffff") {
		if (this.calm) return;
		this.flash = strength;
		this.post.flashColor.value.set(color);
	}

	// ----------------------------------------------------------------- events

	handle(e: GameEvent, w: World) {
		const p = this.particles;
		const x = HOME;
		const y = wy(w.cy);
		const hero = this.hero(w);
		switch (e.type) {
			case "jump":
				hero.jump();
				// Already on the way up: show off
				if (this.spin <= 0 && this.rising > 1.4) this.spin = 1;
				p.burst(
					5,
					1.6,
					{
						kind: Kind.Smoke,
						x: x - 0.1,
						y: y - 0.25,
						vy: -1.2,
						life: 0.5,
						size: 0.28,
						grow: 1.9,
						color: DUST.setRGB(0.9, 0.92, 1),
						add: 0.4,
						alpha: 0.3,
						drag: 3,
					},
					{ aim: -Math.PI / 2, spread: 1.8 },
				);
				break;
			case "coin":
				hero.bite();
				p.burst(7, 3, {
					kind: Kind.Star,
					x: wx(e.x),
					y: wy(e.y),
					life: 0.45,
					size: 0.22,
					color: GOLD,
					drag: 3,
				});
				p.emit({
					kind: Kind.Ring,
					x: wx(e.x),
					y: wy(e.y),
					life: 0.28,
					size: 0.25,
					grow: 3,
					color: GOLD,
					alpha: 0.5,
				});
				break;
			case "smash": {
				const c = GATE[e.gate.color];
				const gx = wx(e.gate.x + 30);
				const mouth = e.top ? wy(e.gate.top) : wy(e.gate.top + RULES.GAP_SIZE);
				for (let i = 0; i < 26; i++) {
					const along = mouth + (e.top ? 1 : -1) * Math.random() * 2.4;
					p.burst(2, 6, {
						kind: i % 3 ? Kind.Shard : Kind.Glow,
						x: gx,
						y: along,
						vx: 5,
						vy: 1,
						life: 1.1,
						size: i % 3 ? 0.17 : 0.3,
						grow: 0.4,
						color: c,
						add: i % 3 ? 0.4 : 1,
						gravity: 9,
						drag: 0.6,
					});
				}
				p.burst(16, 9, {
					kind: Kind.Streak,
					x: gx,
					y,
					vx: 3,
					life: 0.5,
					size: 0.07,
					stretch: 7,
					color: WHITE,
					drag: 1.5,
				});
				p.emit({
					kind: Kind.Ring,
					x: gx,
					y,
					life: 0.45,
					size: 0.8,
					grow: 6,
					color: c,
					alpha: 0.5,
				});
				hero.bite();
				this.jolt(0.45);
				break;
			}
			case "hit":
				this.jolt(1);
				this.hurt = 1;
				this.pop(0.35);
				hero.roar(0.35);
				p.burst(22, 6, {
					kind: Kind.Streak,
					x,
					y,
					life: 0.6,
					size: 0.07,
					stretch: 6,
					color: GATE[w.gateColor],
					gravity: 7,
					drag: 1,
				});
				break;
			case "heal":
				p.burst(12, 2, {
					kind: Kind.Star,
					x,
					y,
					vy: 1,
					life: 0.9,
					size: 0.26,
					color: hot("#ff7aa8"),
					drag: 2,
				});
				break;
			case "evolve":
				this.swap = 1;
				this.pop(0.16, "#eafff2");
				this.burstRing(x, y, hot("#7dffb0"));
				break;
			case "biome":
				this.stage.setBiome(
					e.index,
					34,
					Math.cos(this.side * Math.PI) >= 0 ? 1 : -1,
				);
				break;
			case "pickup": {
				const c = LOOT[e.kind];
				p.burst(20, 5, {
					kind: Kind.Glow,
					x,
					y,
					life: 0.6,
					size: 0.24,
					color: c,
					drag: 2.4,
				});
				p.burst(10, 4, {
					kind: Kind.Star,
					x,
					y,
					life: 0.8,
					size: 0.32,
					color: WHITE,
					drag: 2.4,
				});
				p.emit({
					kind: Kind.Ring,
					x,
					y,
					life: 0.5,
					size: 0.6,
					grow: 6,
					color: c,
					alpha: 0.5,
				});
				hero.bite();
				if (e.kind === "BONE") this.pop(0.16, "#ffe6a8");
				break;
			}
			case "super":
				this.swap = 1;
				this.pop(0.28);
				this.jolt(0.7);
				this.leaving = null;
				this.burstRing(
					x,
					y,
					LOOT[
						e.kind === "trex"
							? "DIAMOND"
							: e.kind === "spino"
								? "EMERALD"
								: "ROBOT"
					],
				);
				this.supers.get(e.kind)?.roar(1.1);
				break;
			case "superEnd": {
				const creature = this.supers.get(e.kind);
				if (creature) this.leaving = { creature, t: 0 };
				break;
			}
			case "quetz":
				this.pop(0.2, "#bfe4ff");
				break;
			case "flip":
				this.pop(0.3, "#b8fbff");
				break;
			case "rumble":
				this.jolt(0.5);
				break;
			case "meteor":
				this.spectacle.meteor(wx(w.edge) - 1);
				break;
			case "reveal":
				this.pop(0.4);
				this.jolt(1);
				this.spectacle.blast(wx(e.x), wy(e.y), 0, 1.2);
				this.spectacle.party(wx(e.x), wy(e.y), 90);
				break;
			case "bounce":
				this.jolt(e.last ? 0.9 : 0.4);
				this.spectacle.party(wx(e.x), wy(e.y), e.last ? 130 : 30);
				if (e.last) this.pop(0.35, "#fff3c4");
				break;
			case "starsCaught":
				this.pop(0.4, "#c9ecff");
				p.burst(50, 7, {
					kind: Kind.Star,
					x: wx(e.x),
					y: wy(e.y),
					life: 1.4,
					size: 0.4,
					color: hot("#bfe9ff", 1.8),
					drag: 1.6,
				});
				break;
		}
	}

	private burstRing(x: number, y: number, c: THREE.Color) {
		const p = this.particles;
		for (const [s, l] of [
			[0.7, 0.55],
			[0.4, 0.8],
		])
			p.emit({
				kind: Kind.Ring,
				x,
				y,
				life: l,
				size: s,
				grow: 9,
				color: c,
				alpha: 0.5,
			});
		p.emit({
			kind: Kind.Glow,
			x,
			y,
			life: 0.35,
			size: 3,
			color: c,
			grow: 1.3,
			alpha: 0.35,
		});
		p.burst(34, 7, {
			kind: Kind.Streak,
			x,
			y,
			life: 0.7,
			size: 0.07,
			stretch: 7,
			color: c,
			drag: 2,
		});
		p.burst(18, 4, {
			kind: Kind.Star,
			x,
			y,
			life: 1.1,
			size: 0.36,
			color: WHITE,
			drag: 1.5,
		});
	}

	private hero(w: World) {
		return (w.superKind && this.supers.get(w.superKind)) || this.dinos[w.level];
	}

	// ------------------------------------------------------------------ frame

	private rising = 0;

	/** `acc` is the time since the world's last tick. */
	draw(w: World, dt: number, acc: number, paused: boolean) {
		const still = paused ? 0 : dt;
		this.time += still;
		this.actTime += dt;
		const playing = this.act === "play";
		if (paused || !playing) acc = 0;

		const goal = playing ? w.scrollSpeed / 100 : this.act === "over" ? 0 : 4.4;
		this.speed = paused
			? this.speed
			: lerp(this.speed, goal, ease(playing ? 9 : 2.2, dt));
		const scrolled = playing
			? (w.scrollSpeed / 100) * still
			: this.speed * still;

		// Turning round means walking the camera behind the dino to the other side
		const turn = still / RULES.DIRECTION_FLIP_TRANSITION;
		this.side = clamp(
			this.side + (playing && w.timers.directionFlip > 0 ? turn : -turn),
		);
		const angle = smooth(0, 1, this.side) * Math.PI;
		const facing = Math.cos(angle);
		this.stage.scroll += scrolled * facing;
		this.stage.root.rotation.y = -angle;

		this.stage.storm = lerp(
			this.stage.storm,
			w.shower !== null || (w.bigOne && w.bigOne.phase !== "bouncing") ? 1 : 0,
			ease(3, still),
		);
		this.stage.dread = lerp(
			this.stage.dread,
			w.bigOne?.phase === "looming" ? 1 : 0,
			ease(w.bigOne ? 1.6 : 5, still),
		);

		this.moveCamera(dt, angle);
		const { key } = this.stage;
		const focus = this.act === "title" ? -4 : this.centreX();
		key.target.position.set(focus, 1.5, 0);
		tmp.set(-6.5, 12, 7.5).applyAxisAngle(UP, -angle);
		key.position.copy(key.target.position).add(tmp);

		const travel = (w.scrollSpeed / 100) * acc;
		this.gates.update(
			w.gates,
			travel,
			this.time,
			playing ? Math.max(0, w.hitFlash / RULES.HIT_FLASH_DURATION) : 0,
		);
		this.coins.update(w.coins, travel, this.time);
		this.pickups.update(w.pickups, travel, this.time, (x, y, kind) => {
			if (still && Math.random() < 0.3)
				this.particles.emit({
					kind: Kind.Star,
					x: x + (Math.random() - 0.5) * 0.7,
					y: y + (Math.random() - 0.5) * 0.7,
					vx: -scrolled / Math.max(still, 0.001) + 1,
					vy: 0.3,
					life: 0.7,
					size: 0.2,
					color: LOOT[kind],
				});
		});

		this.moveCast(w, still, acc);
		if (still) {
			this.weather(w, still, angle);
			this.spectacle.update(
				still,
				this.time,
				w,
				acc,
				scrolled * facing,
				facing >= 0 ? 1 : -1,
				this.pixelScale,
				this.stage.scroll,
			);
			this.particles.update(still, scrolled);
		}
		this.stage.update(still, this.time, w.cycle, this.camera);
		this.lens(w, dt, playing);
		this.post.render(this.time);
		this.adapt(dt, paused);
	}

	/** Pixels per world unit, one unit from the camera. */
	private get pixelScale() {
		return (
			this.renderer.domElement.height /
			2 /
			Math.tan((this.camera.fov * Math.PI) / 360)
		);
	}

	private moveCamera(dt: number, angle: number) {
		this.swoop = Math.min(1, this.swoop + dt / this.swoopTime);
		const t = smooth(0, 1, this.swoop);
		const n = this.now;
		n.at.lerpVectors(this.from.at, this.to.at, t);
		n.look.lerpVectors(this.from.look, this.to.look, t);
		n.fov = lerp(this.from.fov, this.to.fov, t);
		const cam = this.camera;
		cam.fov = n.fov;
		cam.position.copy(n.at);
		tmp.copy(n.look);
		if (this.act === "title") {
			cam.position.x += Math.sin(this.time * 0.31) * 0.22;
			cam.position.y += Math.sin(this.time * 0.43) * 0.08;
		}
		if (angle) {
			// Orbit about the middle of the screen, dipping in behind the dino
			const swing = Math.sin(angle);
			const d = tmp2.copy(cam.position).sub(n.look);
			d.applyAxisAngle(UP, -angle);
			d.multiplyScalar(1 - swing * 0.22);
			cam.position.copy(n.look).add(d);
			cam.position.y += swing * 1.5;
		}
		if (this.act === "over") {
			const lean = smooth(0, 1.6, this.actTime) * 0.12;
			cam.position.lerp(tmp2.set(HOME + 0.6, 0.6, 0), lean);
		}
		this.shake *= Math.exp(-4.5 * dt);
		if (this.shake > 0.004) {
			const s = this.shake * 0.16;
			const t = this.time * 31;
			cam.position.x += Math.sin(t) * s;
			cam.position.y += Math.sin(t * 1.31 + 2) * s;
			tmp.x += Math.sin(t * 0.9 + 1) * s * 0.7;
			tmp.y += Math.sin(t * 1.17) * s * 0.7;
		}
		cam.lookAt(tmp);
		cam.updateProjectionMatrix();
		cam.updateMatrixWorld();
	}

	private moveCast(w: World, dt: number, acc: number) {
		const title = this.act === "title" || this.act === "launch";
		const dino = this.dinos[w.level];
		const hero = title ? this.dinos[0] : this.hero(w);
		for (const c of this.dinos) c.root.visible = false;
		for (const c of this.supers.values()) c.root.visible = false;
		hero.root.visible = true;

		this.chase(dt, title);

		let y = wy(w.cy + (w.riding ? 0 : w.velocity * acc));
		const floor = TRACK + hero.standing;
		if (title) y = floor;
		else if (this.act === "over") {
			const f = this.fallen;
			f.v -= 13 * dt;
			f.y += f.v * dt;
			if (f.y < floor * 0.55) {
				if (f.v < -2) {
					this.jolt(0.4);
					this.puff(HOME, 7);
				}
				f.y = floor * 0.55;
				f.v *= -0.32;
			}
			f.spin = lerp(f.spin, 1, ease(3, dt));
			y = f.y;
		}
		// The rules let the dino sink a little below the track at the very bottom
		let height = Math.max(y, this.act === "over" ? -9 : floor);
		// Leave the ground gracefully when a run begins
		if (this.act === "play")
			height = lerp(floor, height, smooth(0, 0.35, this.actTime));
		if (dt > 0) {
			const v = (height - this.lastY) / dt;
			this.rising = lerp(this.rising, v, ease(30, dt));
			this.lastY = height;
		}
		const ground = clamp(1 - (height - floor) * 5);
		const upside = playingUpside(w, this.act);
		const fall = clamp((w.velocity * (upside ? -1 : 1)) / 450, -1, 1);
		const root = hero.root;
		root.position.set(HOME, height, 0);

		this.roll = lerp(this.roll, upside ? 1 : 0, ease(9, dt));
		this.spin = Math.max(0, this.spin - dt / 0.52);
		const tilt =
			this.act === "over"
				? 0
				: clamp(-w.velocity * 0.0011, -0.6, 0.45) * (1 - ground);
		const flip = smooth(0, 1, 1 - this.spin);
		root.rotation.set(
			this.roll * Math.PI,
			title ? 0 : -0.16 * Math.cos(this.side * Math.PI),
			tilt + (this.spin > 0 ? flip * Math.PI * 2 * (upside ? -1 : 1) : 0),
			"ZYX",
		);
		if (this.act === "over")
			root.rotation.set(
				-this.fallen.spin * 1.35,
				-0.3,
				this.fallen.spin * 0.12,
				"ZYX",
			);

		this.swap = Math.max(0, this.swap - dt / 0.5);
		root.scale.setScalar(
			1 + Math.sin(this.swap * Math.PI * 3) * this.swap * 0.35,
		);
		hero.flash =
			this.swap * 0.6 + (this.act === "play" ? Math.max(0, w.hitFlash) * 6 : 0);
		hero.fade =
			this.act === "play" &&
			w.invulnerable > 0 &&
			!w.superKind &&
			Math.sin(this.time * 26) > 0
				? 0.35
				: 1;
		const element = this.act === "play" ? w.elemental : null;
		hero.setElement(element, dt);
		const speed = this.act === "over" ? 0 : this.speed;
		hero.update(dt, {
			ground,
			speed: this.act === "over" ? 0.001 : speed,
			fall,
		});

		// In super mode the everyday dino tags along
		if (w.superKind && !title) {
			const f = this.dinos[w.level];
			const at = Math.max(wy((w.history[0] ?? w.y) + 20), TRACK + f.standing);
			const back = Math.max(
				HOME - 1.25,
				this.centreX() - this.halfWidth() + 0.75,
			);
			f.root.visible = true;
			f.root.position.set(back, at, 0.62 * Math.cos(this.side * Math.PI));
			f.root.rotation.set(this.roll * Math.PI, -0.16, tilt * 0.8, "ZYX");
			f.root.scale.setScalar(0.92);
			f.fade = 1;
			f.flash = 0;
			f.setElement(null, dt);
			f.update(dt, {
				ground: clamp(1 - (at - TRACK - f.standing) * 5),
				speed,
				fall,
			});
		}
		if (dino !== hero && !w.superKind) dino.root.visible = false;

		// A spent super bounds off ahead
		if (this.leaving) {
			const l = this.leaving;
			l.t += dt / 1.3;
			const c = l.creature;
			c.root.visible = l.t < 1 && this.act === "play";
			c.root.position.set(
				HOME + l.t * l.t * 16,
				Math.max(TRACK + c.standing, lerp(height, 7, l.t * 1.1)),
				-1.2 * Math.cos(this.side * Math.PI),
			);
			c.root.rotation.set(0, 0, 0.35);
			c.root.scale.setScalar(1);
			c.flash = 0;
			c.update(dt, { ground: 0, speed: 8, fall: -0.6 });
			if (l.t >= 1) this.leaving = null;
		}

		// Quetz swoops in from behind, and leaves over the top
		const riding = this.act === "play" && w.riding;
		this.quetzAt = riding
			? Math.min(1, this.quetzAt + dt / 0.8)
			: this.quetzAt > 0
				? this.quetzAt + dt / 0.9
				: 0;
		if (this.quetzAt > 2) this.quetzAt = 0;
		const q = this.quetz.root;
		q.visible = this.quetzAt > 0 && !title;
		if (q.visible) {
			const a = this.quetzAt;
			const away = Math.max(0, a - 1);
			const come = 1 - smooth(0, 1, a);
			q.position.set(
				HOME - come * 7 + away * away * 13 + 0.05,
				height + 0.42 + come * 3.4 + away * away * 6,
				-0.12,
			);
			q.rotation.set(0, -0.12, -come * 0.5 + away * 0.6);
			this.quetz.update(dt, { ground: 0.7, speed: 5, fall: -0.2 });
		}
	}

	/** The Super T-Rex on the title screen, always one step behind. */
	private chase(dt: number, title: boolean) {
		const r = this.rex;
		const gone = this.act === "launch" ? this.actTime : 0;
		r.root.visible = title || (this.act === "play" && this.actTime < 1);
		if (!r.root.visible) return;
		const lunge = Math.sin(this.time * 0.55) * 0.28;
		const back = this.act === "play" ? 9 : gone * gone * 5;
		r.root.position.set(
			HOME - 3.55 + lunge - back - (this.act === "play" ? this.actTime * 9 : 0),
			TRACK + r.standing,
			-0.75,
		);
		r.root.rotation.y = -0.06;
		if (this.act === "title" && this.time % 6.5 < dt) r.roar(1.2);
		r.update(dt, { ground: 1, speed: 4, fall: 0 });
	}

	private puff(x: number, n: number, y = TRACK + 0.06) {
		const c = this.stage.uniforms.uPathA.value;
		this.particles.burst(
			n,
			1.4,
			{
				kind: Kind.Smoke,
				x,
				y,
				z: 0.05,
				vy: 0.5,
				life: 0.7,
				size: 0.26,
				grow: 2.6,
				color: new THREE.Color().copy(c).lerp(WHITE, 0.12),
				add: 0,
				alpha: 0.4,
				drag: 2.5,
				drift: true,
			},
			{ aim: Math.PI / 2, spread: 2.6 },
		);
	}

	private weather(w: World, dt: number, angle: number) {
		const p = this.particles;
		const title = this.act === "title" || this.act === "launch";
		const y = this.lastY;
		const hero = title ? this.dinos[0] : this.hero(w);
		// Dust at the heels
		if (this.act !== "over" && y - TRACK - hero.standing < 0.12) {
			this.step += dt * 11;
			if (this.step > 1) {
				this.step = 0;
				this.puff(HOME - 0.1, 2);
			}
		}
		if (title && Math.random() < dt * 14) this.puff(HOME - 3.6, 3);

		// Things in the air, thicker at night and over the lava
		const biome = this.stage.biome;
		this.motes += dt * (title ? 9 : 7);
		const night = this.stage.uniforms.uStars.value;
		while (this.motes > 1) {
			this.motes--;
			const ember = biome.lava > 0.5;
			const c = ember
				? FLAME[1]
				: night > 0.4
					? hot("#d8ff7a", 1.5)
					: hot("#fff2c4", 0.8);
			const z = 2.5 - Math.random() * 9;
			p.emit({
				kind: Kind.Glow,
				x: this.centreX() + (Math.random() * 1.9 - 0.4) * this.halfWidth(),
				y: TRACK + Math.random() * 5,
				z: z * Math.cos(angle),
				vx: (Math.random() - 0.5) * 0.5,
				vy: ember ? 0.7 + Math.random() : (Math.random() - 0.5) * 0.3,
				life: 3.5 + Math.random() * 2,
				size: 0.05 + Math.random() * 0.07,
				grow: 0.7,
				color: c,
				alpha: 0.8,
				drift: true,
			});
		}
		if (this.act !== "play") return;

		// Mega Speed: the air tears past
		const boost = w.timers.speedBoost > 0;
		if (boost)
			for (let i = 0; i < 3; i++)
				p.emit({
					kind: Kind.Streak,
					x: this.centreX() + this.halfWidth() * (0.4 + Math.random()),
					y: TRACK + Math.random() * 7,
					z: (1.5 - Math.random() * 5) * Math.cos(angle),
					vx: -26 - Math.random() * 12,
					life: 0.6,
					size: 0.035,
					stretch: 46,
					grow: 1,
					color: WHITE,
					alpha: 0.35,
				});
		if (boost && Math.random() < 0.7)
			p.emit({
				kind: Kind.Glow,
				x: HOME - 0.4,
				y: y + (Math.random() - 0.5) * 0.4,
				vx: -5,
				life: 0.4,
				size: 0.5,
				color: GOLD,
				alpha: 0.4,
			});

		if (w.timers.magnet > 0 && Math.random() < dt * 5)
			p.emit({
				kind: Kind.Ring,
				x: HOME,
				y,
				life: 0.6,
				size: 3.4,
				grow: 0.12,
				color: LOOT.MAGNET,
				alpha: 0.35,
			});

		const reach = hero.length * 0.42;
		const spot = () =>
			[
				HOME + (Math.random() - 0.5) * reach * 2,
				y + (Math.random() - 0.4) * hero.standing,
			] as const;
		if (w.timers.BURNING > 0)
			for (let i = 0; i < 3; i++) {
				const [px, py] = spot();
				p.emit({
					kind: i ? Kind.Glow : Kind.Streak,
					x: px,
					y: py,
					z: 0.1,
					vx: -2.4 - Math.random() * 2,
					vy: 1.3 + Math.random() * 1.6,
					life: 0.55,
					size: i ? 0.42 : 0.05,
					stretch: i ? 1 : 4,
					grow: 0.15,
					color: FLAME[i],
					alpha: i ? 0.42 : 1,
				});
			}
		if (w.timers.TOXIC_WASTE > 0) {
			const [px, py] = spot();
			if (Math.random() < 0.6)
				p.emit({
					kind: Kind.Glow,
					x: px,
					y: py - 0.15,
					z: 0.1,
					vx: -1,
					vy: -0.4,
					gravity: 6,
					life: 0.8,
					size: 0.16,
					grow: 0.7,
					color: LIME,
					drift: false,
				});
			if (Math.random() < 0.35)
				p.emit({
					kind: Kind.Smoke,
					x: px,
					y: py,
					vx: -2,
					vy: 0.7,
					life: 1.1,
					size: 0.4,
					grow: 2.4,
					color: LIME,
					add: 0.6,
					alpha: 0.24,
				});
		}
		if (w.timers.LIGHTNING > 0) {
			this.zap -= dt;
			if (this.zap <= 0) {
				this.zap = 0.7 + Math.random() * 0.9;
				this.bolt(HOME + (Math.random() - 0.5) * 0.4, y);
				this.onThunder();
			}
			if (Math.random() < 0.5) {
				const [px, py] = spot();
				const a = Math.random() * 6.3;
				p.emit({
					kind: Kind.Streak,
					x: px,
					y: py,
					z: 0.2,
					life: 0.09,
					size: 0.05,
					stretch: 7,
					grow: 1,
					dir: [Math.cos(a), Math.sin(a), 0],
					color: ZAP,
				});
			}
		}
	}

	/** A jagged strike from the clouds down to (x, y). */
	private bolt(x: number, y: number) {
		const p = this.particles;
		const strike = (
			x0: number,
			y0: number,
			x1: number,
			y1: number,
			width: number,
			n: number,
		) => {
			let [ax, ay] = [x0, y0];
			for (let i = 1; i <= n; i++) {
				const t = i / n;
				const wobble = i === n ? 0 : 0.55;
				const bx = lerp(x0, x1, t) + (Math.random() - 0.5) * wobble;
				const by = lerp(y0, y1, t);
				const [dx, dy] = [bx - ax, by - ay];
				const len = Math.hypot(dx, dy);
				for (const [w, c, a] of [
					[width, ZAP, 1],
					[width * 6, LOOT.LIGHTNING, 0.22],
				] as const)
					p.emit({
						kind: Kind.Streak,
						x: (ax + bx) / 2,
						y: (ay + by) / 2,
						z: -0.15,
						life: 0.22,
						size: w,
						stretch: (len * 1.6) / w,
						grow: 1,
						dir: [dx / len, dy / len, 0],
						color: c,
						alpha: a,
					});
				if (width > 0.08 && Math.random() < 0.25)
					strike(
						bx,
						by,
						bx + (Math.random() - 0.5) * 2.4,
						by - 1.2,
						width * 0.5,
						4,
					);
				[ax, ay] = [bx, by];
			}
		};
		strike(x + (Math.random() - 0.3) * 3, 8, x, y, 0.1, 9);
		p.burst(12, 5, {
			kind: Kind.Streak,
			x,
			y,
			life: 0.35,
			size: 0.05,
			stretch: 6,
			color: ZAP,
			gravity: 6,
		});
		this.pop(0.13, "#fff9d0");
		this.jolt(0.18);
	}

	private lens(w: World, dt: number, playing: boolean) {
		const l = this.post.look;
		const boost = playing && w.timers.speedBoost > 0 ? 1 : 0;
		this.rush = lerp(this.rush, boost, ease(6, dt));
		this.flash = Math.max(0, this.flash - dt * 2.6);
		this.hurt = Math.max(0, this.hurt - dt * 1.6);
		l.uFlash.value = this.flash;
		l.uHurt.value = this.hurt;
		l.uRush.value = this.calm ? 0 : this.rush;
		l.uFringe.value = this.calm
			? 0
			: this.hurt * 0.5 + this.rush * 0.05 + this.shake * 0.12;
		l.uGrey.value = lerp(
			l.uGrey.value,
			this.act === "over" ? 0.72 : 0,
			ease(3, dt),
		);
		tmp.set(HOME, this.lastY, 0).project(this.camera);
		this.post.focus.value.set((tmp.x + 1) / 2, (tmp.y + 1) / 2);
	}

	/** Give up some resolution rather than smoothness. */
	private adapt(dt: number, paused: boolean) {
		if (paused || document.hidden) return;
		this.slow = lerp(this.slow, dt > 1 / 48 ? 1 : 0, 0.02);
		if (this.slow > 0.7 && this.quality > 0.5) {
			this.quality -= 0.15;
			this.slow = 0;
			this.resize();
		}
	}
}

const playingUpside = (w: World, s: Act) =>
	s === "play" && w.flipped && !w.riding;
const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
