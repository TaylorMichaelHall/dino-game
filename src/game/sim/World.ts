import {
	COMBO_STAGES,
	type ComboStage,
	DINOS,
	DNA_COLORS,
	ELEMENTALS,
	type Elemental,
	LETTERS,
	type PickupKind,
	RULES as R,
	ROBOTS,
	type SuperKind,
} from "./rules.ts";

export const STEP = 1 / 60;

/** Half the dino's 40px box: its centre, relative to (x, y). */
const HALF = 20;
const BODY_RADIUS = 20;
const GATE_RADIUS = BODY_RADIUS * 0.8;

export interface Gate {
	id: number;
	x: number;
	/** y of the bottom of the upper strand. */
	top: number;
	passed: boolean;
	color: number;
}
export interface Coin {
	id: number;
	x: number;
	y: number;
	vx: number;
	/** Only bouncing coins have one. */
	vy: number | null;
	collected: boolean;
}
export interface Pickup {
	id: number;
	kind: PickupKind;
	x: number;
	y: number;
	collected: boolean;
}
export interface BigOne {
	phase: "waiting" | "looming" | "bouncing";
	timer: number;
	x: number;
	y: number;
	vy: number;
	radius: number;
	bounces: number;
	squash: number;
}
export interface Constellation {
	phase: "forming" | "holding" | "drifting" | "collected";
	timer: number;
	x: number;
	y: number;
	alpha: number;
}

export type GameEvent =
	| { type: "jump"; x: number; y: number }
	| { type: "coin"; x: number; y: number }
	| { type: "gate" }
	| { type: "smash"; gate: Gate; top: boolean }
	| { type: "hit" }
	| { type: "gameover" }
	| { type: "heal" }
	| { type: "score"; gained: number; base: number; stage?: ComboStage }
	| { type: "combo" }
	| { type: "evolve"; level: number }
	| { type: "biome"; index: number }
	| { type: "pickup"; kind: PickupKind }
	| { type: "super"; kind: SuperKind }
	| { type: "superEnd"; kind: SuperKind }
	| { type: "quetz" }
	| { type: "quetzEnd" }
	| { type: "flip"; on: boolean }
	| { type: "message"; text: string }
	| { type: "shower" }
	| { type: "rumble" }
	| { type: "meteor" }
	| { type: "loom" }
	| { type: "reveal"; x: number; y: number }
	| { type: "bounce"; x: number; y: number; last: boolean }
	| { type: "stars" }
	| { type: "starsCaught"; x: number; y: number };

export type Timers = Record<
	| "speedBoost"
	| "superMode"
	| "magnet"
	| "quetzRide"
	| "gravityFlip"
	| "directionFlip"
	| Elemental,
	number
>;

export interface Stats {
	dinos: Record<string, number>;
	pickups: Record<PickupKind | "COIN", number>;
}

/** Drop items in place without allocating. */
function keep<T>(list: T[], test: (item: T) => boolean) {
	let n = 0;
	for (const item of list) if (test(item)) list[n++] = item;
	list.length = n;
}

/**
 * The whole game with no idea how it is drawn or heard. Call `step()` sixty
 * times a second; everything worth reacting to comes out through `emit`.
 */
export class World {
	emit: (event: GameEvent) => void = () => {};
	private random: () => number;

	/**
	 * Where new things appear. At least 800 like the classic, but further out
	 * on wide screens so nothing pops into view.
	 */
	edge = R.CANVAS_WIDTH;

	time = 0;
	/** Day/night position: 0 night, .25 dawn, .5 day, .75 dusk. */
	cycle = 0.72;
	private lastRolledNight = -1;

	score = 0;
	combo = 0;
	maxCombo = 0;
	comboTimer = 0;
	hearts = R.MAX_HEARTS;
	over = false;
	hitFlash = 0;
	stats: Stats = World.emptyStats();

	y = R.CANVAS_HEIGHT / 2;
	velocity = 0;
	level = 0;
	invulnerable = 0;
	superKind: SuperKind | null = null;
	private lastRobot: SuperKind | null = null;
	/** Recent heights, oldest first: where the follower runs in super mode. */
	history: number[] = [];

	speed = R.BASE_SPEED;
	gateColor = 0;
	gates: Gate[] = [];
	coins: Coin[] = [];
	pickups: Pickup[] = [];
	private gateTimer = R.INITIAL_SPAWN_DELAY;
	private nextId = 1;

	timers: Timers = {
		speedBoost: 0,
		superMode: 0,
		magnet: 0,
		quetzRide: 0,
		gravityFlip: 0,
		directionFlip: 0,
		BURNING: 0,
		TOXIC_WASTE: 0,
		LIGHTNING: 0,
	};
	quetz: "idle" | "entering" | "riding" | "exiting" = "idle";
	private quetzTimer = 0;
	private bob = 0;

	private next: Record<
		"bone" | "super" | "magnet" | "quetz" | "flip" | "elemental" | "meteor",
		number
	>;

	/** Seconds into the current meteor shower, or null. */
	shower: number | null = null;
	private meteorTimer = 0;
	private meteorsSpawned = 0;
	private rumbled = false;
	bigOne: BigOne | null = null;
	stars: Constellation | null = null;

	constructor(random: () => number = Math.random) {
		this.random = random;
		this.next = {
			bone: this.nextBone(),
			super: Math.floor(random() * 50) + 1,
			magnet: Math.floor(random() * 50) + 25,
			quetz: R.QUETZ_THRESHOLD + Math.floor(random() * R.QUETZ_SPAWN_INTERVAL),
			flip: this.nextFlip(),
			elemental: this.nextElemental(),
			meteor: R.METEOR_FIRST_TRIGGER,
		};
	}

	static emptyStats(): Stats {
		return {
			dinos: Object.fromEntries(DINOS.map((d) => [d.id, 0])),
			pickups: {
				BONE: 0,
				DIAMOND: 0,
				EMERALD: 0,
				ROBOT: 0,
				MAGNET: 0,
				QUETZAL: 0,
				GRAVITY_FLIP: 0,
				DIRECTION_FLIP: 0,
				TOXIC_WASTE: 0,
				BURNING: 0,
				LIGHTNING: 0,
				COIN: 0,
			},
		};
	}

	/** Centre of the dino, which is what everything collides with. */
	get cx() {
		return R.DINO_START_X + HALF;
	}
	get cy() {
		return this.y + HALF;
	}
	get flipped() {
		return this.timers.gravityFlip > 0;
	}
	get riding() {
		return this.quetz === "entering" || this.quetz === "riding";
	}
	get scrollSpeed() {
		return this.speed * (this.timers.speedBoost > 0 ? R.BONE_SPEED_BOOST : 1);
	}
	get stage(): ComboStage | undefined {
		return COMBO_STAGES.findLast((s) => this.combo >= s.threshold);
	}
	get multiplier() {
		return this.stage?.multiplier ?? 1;
	}
	get elemental(): Elemental | null {
		return ELEMENTALS.find((e) => this.timers[e] > 0) ?? null;
	}

	// ------------------------------------------------------------- controls

	start() {
		this.jump();
		this.spawnLettering();
		this.stats.dinos[DINOS[this.level].id]++;
	}

	jump() {
		if (this.over || this.riding) return;
		this.velocity = this.flipped ? -R.JUMP_STRENGTH : R.JUMP_STRENGTH;
		this.emit({ type: "jump", x: this.cx, y: this.cy });
	}

	// ----------------------------------------------------------------- tick

	step() {
		if (this.over) return;
		const dt = STEP;
		this.time += dt;
		this.cycle += dt / R.CYCLE_DURATION;

		this.updateTimers(dt);
		const speed = this.scrollSpeed;
		this.updateDino(dt);
		this.updateGates(dt, speed);
		this.updatePickups(dt, speed);
		this.updateCoins(dt, speed);
		this.updateQuetz(dt);
		this.collide();
		this.passGates();
		this.updateShower(dt);
		this.updateStars(dt);
	}

	private updateTimers(dt: number) {
		const t = this.timers;
		const expired: (keyof Timers)[] = [];
		for (const key of Object.keys(t) as (keyof Timers)[]) {
			if (t[key] <= 0) continue;
			t[key] -= dt;
			if (t[key] <= 0) {
				t[key] = 0;
				expired.push(key);
			}
		}
		if (this.hitFlash > 0) this.hitFlash -= dt;

		let comboExpired = false;
		if (this.comboTimer > 0) {
			this.comboTimer -= dt;
			comboExpired = this.comboTimer <= 0;
		}

		if (expired.includes("superMode")) this.endSuper();
		if (expired.includes("quetzRide")) this.endQuetz();
		if (expired.includes("gravityFlip")) {
			this.velocity = 100;
			this.addScore(R.GRAVITY_FLIP_BONUS);
		}
		if (expired.includes("directionFlip")) {
			this.emit({ type: "flip", on: false });
			this.addScore(R.DIRECTION_FLIP_BONUS);
		}
		if (comboExpired) this.resetCombo();
	}

	private updateDino(dt: number) {
		if (this.riding) {
			this.velocity = 0;
		} else {
			if (this.flipped)
				this.velocity = Math.max(
					this.velocity - R.GRAVITY * dt,
					-R.MAX_FALL_SPEED,
				);
			else
				this.velocity = Math.min(
					this.velocity + R.GRAVITY * dt,
					R.MAX_FALL_SPEED,
				);
			this.y += this.velocity * dt;
			const floor = R.CANVAS_HEIGHT - HALF * 2 * R.DINO_HITBOX_FACTOR;
			if (this.y > floor) {
				this.y = floor;
				this.velocity = 0;
			}
			if (this.y < 0) {
				this.y = 0;
				this.velocity = 0;
			}
		}
		if (this.invulnerable > 0 && !this.superKind && !this.riding)
			this.invulnerable -= dt;
		if (this.superKind) {
			this.history.push(this.y);
			if (this.history.length > R.DINO_HISTORY_MAX) this.history.shift();
		} else this.history.length = 0;
	}

	// ---------------------------------------------------------------- gates

	private updateGates(dt: number, speed: number) {
		this.gateTimer += dt * 1000;
		if (this.gateTimer > R.SPAWN_INTERVAL) {
			this.gateTimer = 0;
			const min = R.OBSTACLE_MIN_HEIGHT;
			const max = R.CANVAS_HEIGHT - R.GAP_SIZE - min;
			const gate: Gate = {
				id: this.nextId++,
				x: this.edge,
				top: this.random() * (max - min) + min,
				passed: false,
				color: this.gateColor,
			};
			this.gates.push(gate);
			keep(
				this.coins,
				(c) => !touches(gate, c.x, c.y, R.COIN_RADIUS, R.COIN_DNA_PADDING),
			);
		}
		for (const g of this.gates) g.x -= speed * dt;
		// Kept a little longer than the classic did, so wide screens see it leave
		keep(this.gates, (g) => g.x + R.OBSTACLE_WIDTH > -600);
	}

	private passGates() {
		for (const g of this.gates)
			if (!g.passed && g.x + R.OBSTACLE_WIDTH < R.DINO_START_X) {
				g.passed = true;
				this.addScore(R.SUPER_SMASH_SCORE);
				this.emit({ type: "gate" });
			}
	}

	// ---------------------------------------------------------------- coins

	private addCoin(x: number, y: number, vx = 0, vy: number | null = null) {
		this.coins.push({ id: this.nextId++, x, y, vx, vy, collected: false });
	}

	private spawnLettering() {
		const pitch = 40;
		let x = this.edge + 100;
		for (const word of ["GO", "IAN"]) {
			for (const letter of word) {
				LETTERS[letter].forEach((row, r) => {
					[...row].forEach((c, i) => {
						if (c === "#")
							this.addCoin(
								x + i * pitch,
								R.CANVAS_HEIGHT / 2 - 140 + r * pitch,
							);
					});
				});
				x += 5 * pitch + 80;
			}
			x += 150;
		}
	}

	private spawnCoinLine() {
		const mega = this.timers.speedBoost > 0;
		let furthest = 0;
		for (const c of this.coins) furthest = Math.max(furthest, c.x);
		if (furthest > this.edge - (mega ? 50 : 150)) return;

		const rnd = this.random;
		const count = Math.floor(rnd() * (mega ? 8 : 6)) + (mega ? 8 : 5);
		const y0 = rnd() * (R.CANVAS_HEIGHT - 200) + 100;
		const amplitude = mega ? 50 + rnd() * 60 : 30 + rnd() * 40;
		const frequency = mega ? 0.08 + rnd() * 0.04 : 0.05 + rnd() * 0.05;
		for (let i = 0; i < count; i++) {
			const x = this.edge + 100 + i * 30;
			const y = y0 + Math.sin(i * frequency * 10) * amplitude;
			if (!this.blocked(x, y, R.COIN_RADIUS, R.COIN_DNA_PADDING))
				this.addCoin(x, y);
		}
	}

	private updateCoins(dt: number, speed: number) {
		const magnet = this.timers.magnet > 0;
		for (const c of this.coins) {
			// Coins already behind the dino are gone for good, magnet or not
			if (magnet && c.x > -50) {
				const dx = this.cx - c.x;
				const dy = this.cy - c.y;
				const d = Math.hypot(dx, dy);
				if (d > 0) {
					c.x += (dx / d) * R.MAGNET_SPEED * dt;
					c.y += (dy / d) * R.MAGNET_SPEED * dt;
				}
				continue;
			}
			c.x -= speed * dt;
			if (c.vy === null) continue;
			const floor = R.CANVAS_HEIGHT - 24;
			c.vy += R.COIN_BOUNCE_GRAVITY * dt;
			c.y += c.vy * dt;
			if (c.y > floor && c.vy > 0) {
				c.y = floor;
				// Keep hopping instead of settling out of reach
				c.vy = -Math.max(
					c.vy * 0.8,
					R.COIN_BOUNCE_SPEED * (0.7 + this.random() * 0.5),
				);
			}
			c.x += c.vx * dt;
			c.vx *= Math.max(0, 1 - 1.5 * dt);
		}
		keep(this.coins, (c) => !c.collected && c.x > -600);
		const chance =
			this.timers.speedBoost > 0 ? R.COIN_SPAWN_PROB_MEGA : R.COIN_SPAWN_PROB;
		if (this.random() < chance) this.spawnCoinLine();
	}

	private blocked(x: number, y: number, radius: number, padding: number) {
		return this.gates.some((g) => touches(g, x, y, radius, padding));
	}

	// -------------------------------------------------------------- pickups

	private nextBone() {
		return (
			this.score +
			R.BONE_SPAWN_MIN +
			Math.floor(this.random() * (R.BONE_SPAWN_MAX - R.BONE_SPAWN_MIN + 1))
		);
	}
	private nextFlip() {
		return (
			Math.max(this.score, R.FLIP_THRESHOLD) +
			R.FLIP_SPAWN_MIN +
			Math.floor(this.random() * (R.FLIP_SPAWN_MAX - R.FLIP_SPAWN_MIN))
		);
	}
	private nextElemental() {
		return (
			this.score +
			R.ELEMENTAL_SPAWN_MIN +
			Math.floor(
				this.random() * (R.ELEMENTAL_SPAWN_MAX - R.ELEMENTAL_SPAWN_MIN),
			)
		);
	}
	private pick<T>(list: readonly T[]) {
		return list[Math.floor(this.random() * list.length)];
	}

	private spawnPickups() {
		const { score, next, timers: t } = this;
		if (score >= next.bone) {
			this.spawnPickup("BONE");
			next.bone = this.nextBone();
		}
		if (score >= next.super) {
			this.spawnPickup(this.pick(["DIAMOND", "EMERALD", "ROBOT"] as const));
			next.super += R.DIAMOND_THRESHOLD;
		}
		if (score >= next.magnet) {
			this.spawnPickup("MAGNET");
			next.magnet += R.MAGNET_THRESHOLD;
		}
		if (
			score >= next.quetz &&
			t.superMode <= 0 &&
			t.quetzRide <= 0 &&
			t.gravityFlip <= 0
		) {
			this.spawnPickup("QUETZAL");
			next.quetz = score + R.QUETZ_SPAWN_INTERVAL;
		}
		if (score >= next.flip) {
			this.spawnPickup(this.random() < 0.5 ? "GRAVITY_FLIP" : "DIRECTION_FLIP");
			next.flip = this.nextFlip();
		}
		if (score >= next.elemental) {
			this.spawnPickup(this.pick(ELEMENTALS));
			next.elemental = this.nextElemental();
		}
	}

	private spawnPickup(kind: PickupKind) {
		const pad = R.POWERUP_SPAWN_PADDING;
		this.pickups.push({
			id: this.nextId++,
			kind,
			x: this.edge + 50,
			y: this.random() * (R.CANVAS_HEIGHT - pad * 2) + pad,
			collected: false,
		});
	}

	private updatePickups(dt: number, speed: number) {
		for (const p of this.pickups) p.x -= speed * dt;
		keep(
			this.pickups,
			(p) =>
				!p.collected &&
				p.x > -600 &&
				!this.blocked(p.x, p.y, R.POWERUP_RADIUS, R.OBSTACLE_DNA_PADDING),
		);
	}

	collect(kind: PickupKind) {
		this.stats.pickups[kind]++;
		this.emit({ type: "pickup", kind });
		const t = this.timers;
		switch (kind) {
			case "BONE":
				t.speedBoost = R.BONE_BOOST_DURATION;
				this.addScore(R.BONE_BONUS);
				this.say("MEGA SPEED");
				break;
			case "DIAMOND":
				this.startSuper("trex");
				break;
			case "EMERALD":
				this.startSuper("spino");
				break;
			case "ROBOT": {
				const avoid = this.superKind?.startsWith("robo")
					? this.superKind
					: this.lastRobot;
				this.lastRobot = this.pick(ROBOTS.filter((r) => r !== avoid));
				this.startSuper(this.lastRobot);
				break;
			}
			case "MAGNET":
				t.magnet = R.MAGNET_DURATION;
				this.say("COIN MAGNET");
				break;
			case "QUETZAL":
				t.quetzRide = R.QUETZ_DURATION + R.QUETZ_ENTER_DURATION;
				this.quetz = "entering";
				this.quetzTimer = 0;
				this.bob = 0;
				this.emit({ type: "quetz" });
				this.say("QUETZ RIDE");
				break;
			case "GRAVITY_FLIP":
				t.gravityFlip = R.GRAVITY_FLIP_DURATION;
				this.velocity = -100;
				this.say("GRAVITY FLIP");
				break;
			case "DIRECTION_FLIP":
				t.directionFlip = R.DIRECTION_FLIP_DURATION;
				this.emit({ type: "flip", on: true });
				this.say("DIRECTION FLIP");
				break;
			case "TOXIC_WASTE":
				t.TOXIC_WASTE = R.TOXIC_WASTE_DURATION;
				this.addScore(R.TOXIC_WASTE_BONUS);
				this.say("TOXIC WASTE");
				break;
			case "BURNING":
				t.BURNING = R.BURNING_DURATION;
				this.addScore(R.BURNING_BONUS);
				this.say("BURNING");
				break;
			case "LIGHTNING":
				t.LIGHTNING = R.LIGHTNING_DURATION;
				this.addScore(R.LIGHTNING_BONUS);
				this.say("LIGHTNING");
				break;
		}
	}

	startSuper(kind: SuperKind) {
		this.timers.superMode = R.SUPER_TREX_DURATION;
		this.superKind = kind;
		this.invulnerable = 0;
		this.emit({ type: "super", kind });
	}

	private endSuper() {
		if (!this.superKind) return;
		// The normal dino takes over from where it was trailing behind
		this.y = this.history[0] ?? this.y;
		this.history.length = 0;
		const kind = this.superKind;
		this.superKind = null;
		this.emit({ type: "superEnd", kind });
	}

	// ----------------------------------------------------------- collisions

	private collide() {
		const { cx, cy } = this;
		for (const p of this.pickups) {
			const r = p.kind === "BONE" ? R.POWERUP_RADIUS : R.POWERUP_LARGE_RADIUS;
			if (Math.hypot(cx - p.x, cy - p.y) < BODY_RADIUS + r) {
				p.collected = true;
				this.collect(p.kind);
				break;
			}
		}

		for (const c of this.coins)
			if (Math.hypot(cx - c.x, cy - c.y) < BODY_RADIUS + R.COIN_RADIUS) {
				c.collected = true;
				this.stats.pickups.COIN++;
				this.addScore(1);
				this.emit({ type: "coin", x: c.x, y: c.y });
				break;
			}

		const hits = this.gates.filter((g) => this.hitsGate(g));
		if (hits.length === 0) return;
		if (this.superKind) {
			for (const gate of hits) {
				this.gates.splice(this.gates.indexOf(gate), 1);
				this.combo = 0;
				this.hitFlash = R.HIT_FLASH_DURATION;
				this.emit({ type: "smash", gate, top: cy - GATE_RADIUS < gate.top });
				this.addScore(R.SUPER_SMASH_SCORE);
			}
		} else if (this.invulnerable <= 0 && this.quetz === "idle") this.hurt();
	}

	private hitsGate(g: Gate) {
		const { cx, cy } = this;
		return (
			cx + GATE_RADIUS > g.x &&
			cx - GATE_RADIUS < g.x + R.OBSTACLE_WIDTH &&
			(cy - GATE_RADIUS < g.top || cy + GATE_RADIUS > g.top + R.GAP_SIZE)
		);
	}

	private hurt() {
		this.hearts--;
		this.resetCombo();
		this.invulnerable = R.INVULNERABLE_DURATION;
		this.hitFlash = R.HIT_FLASH_DURATION;
		this.emit({ type: "hit" });
		if (this.hearts <= 0) {
			this.over = true;
			this.emit({ type: "gameover" });
		}
	}

	// -------------------------------------------------------------- scoring

	private resetCombo() {
		this.combo = 0;
		this.emit({ type: "combo" });
	}

	addScore(base: number) {
		this.combo++;
		this.maxCombo = Math.max(this.maxCombo, this.combo);
		this.comboTimer = R.COMBO_TIMEOUT;
		const stage = this.stage;
		const gained = Math.ceil(base * this.multiplier);
		const before = this.score;
		this.score += gained;
		const crossed = (every: number) =>
			Math.floor(this.score / every) - Math.floor(before / every);

		this.emit({ type: "combo" });
		this.spawnPickups();
		for (let i = crossed(R.EVO_THRESHOLD); i > 0; i--) this.evolve();
		if (crossed(R.THEME_THRESHOLD) > 0)
			this.emit({
				type: "biome",
				index: Math.floor(this.score / R.THEME_THRESHOLD) % 5,
			});
		this.emit({ type: "score", gained, base, stage });
	}

	private evolve() {
		this.level = (this.level + 1) % DINOS.length;
		this.gateColor = (this.gateColor + 1) % DNA_COLORS.length;
		this.speed += R.SPEED_INC_PER_EVO;
		this.stats.dinos[DINOS[this.level].id]++;
		this.emit({ type: "evolve", level: this.level });
		this.say(`${DINOS[this.level].name}!`);
		this.heal();
	}

	heal() {
		if (this.hearts >= R.MAX_HEARTS) return;
		this.hearts = R.MAX_HEARTS;
		this.emit({ type: "heal" });
	}

	private say(text: string) {
		this.emit({ type: "message", text });
	}

	// ----------------------------------------------------------- quetz ride

	private updateQuetz(dt: number) {
		if (this.quetz === "idle") return;
		this.quetzTimer += dt;
		if (this.quetz === "entering") {
			if (this.quetzTimer >= R.QUETZ_ENTER_DURATION) this.quetz = "riding";
		} else if (this.quetz === "exiting") {
			if (this.quetzTimer >= R.QUETZ_EXIT_DURATION) this.quetz = "idle";
		} else {
			const delta = this.autopilot() - this.y;
			this.y +=
				Math.sign(delta) * Math.min(Math.abs(delta), R.QUETZ_STEER_SPEED * dt);
			this.bob += dt;
			this.y +=
				Math.sin(this.bob * R.QUETZ_BOB_FREQUENCY * Math.PI * 2) *
				R.QUETZ_BOB_AMPLITUDE *
				R.QUETZ_BOB_FREQUENCY *
				dt;
			this.y = clampFlight(this.y);
		}
	}

	private endQuetz() {
		if (!this.riding) return;
		this.quetz = "exiting";
		this.quetzTimer = 0;
		// A moment of safety to take back the reins
		this.invulnerable = R.INVULNERABLE_DURATION;
		this.emit({ type: "quetzEnd" });
	}

	/** Steers through gaps and towards coins, weighing whatever is closest. */
	private autopilot() {
		const ahead = R.QUETZ_LOOK_AHEAD;
		let total = 0;
		let sum = 0;
		let imminent: Gate | null = null;
		for (const g of this.gates) {
			const d = g.x + R.OBSTACLE_WIDTH / 2 - this.cx;
			if (d < -R.OBSTACLE_WIDTH || d > ahead) continue;
			const urgency = Math.max(0, 1 - d / ahead);
			const w = R.QUETZ_AVOID_WEIGHT * urgency * urgency;
			sum += (g.top + R.GAP_SIZE / 2) * w;
			total += w;
			if (d < 100) imminent ??= g;
		}
		for (const c of this.coins) {
			if (c.collected) continue;
			const d = c.x - this.cx;
			if (d < -20 || d > ahead) continue;
			const w = R.QUETZ_COIN_WEIGHT * (1 - d / ahead);
			sum += c.y * w;
			total += w;
		}
		let target = total > 0 ? sum / total : R.CANVAS_HEIGHT / 2;
		if (imminent)
			target = Math.max(
				imminent.top + R.QUETZ_SAFE_MARGIN,
				Math.min(imminent.top + R.GAP_SIZE - R.QUETZ_SAFE_MARGIN, target),
			);
		return clampFlight(target);
	}

	// -------------------------------------------------------- meteor shower

	triggerShower(forceBigOne = false) {
		if (this.shower !== null) return;
		if (!this.bigOne && (forceBigOne || this.random() < R.BIG_ONE_CHANCE))
			this.bigOne = {
				phase: "waiting",
				timer: 0,
				x: 0,
				y: 0,
				vy: 0,
				radius: 0,
				bounces: R.BIG_ONE_BOUNCES,
				squash: 0,
			};
		this.shower = 0;
		this.meteorTimer = 0;
		this.meteorsSpawned = 0;
		this.rumbled = false;
		this.emit({ type: "shower" });
	}

	private updateShower(dt: number) {
		if (this.shower === null && this.score >= this.next.meteor) {
			this.triggerShower();
			this.next.meteor =
				this.score +
				R.METEOR_INTERVAL_MIN +
				Math.floor(
					this.random() * (R.METEOR_INTERVAL_MAX - R.METEOR_INTERVAL_MIN),
				);
		}
		this.updateBigOne(dt);
		if (this.shower === null) return;
		this.shower += dt;
		const end = R.METEOR_DARKEN_TIME + R.METEOR_ACTIVE_TIME;
		if (this.shower >= R.METEOR_DARKEN_TIME && this.shower < end) {
			if (!this.rumbled) {
				this.rumbled = true;
				this.emit({ type: "rumble" });
			}
			this.meteorTimer += dt;
			if (
				this.meteorTimer >= R.METEOR_SPAWN_INTERVAL &&
				this.meteorsSpawned < R.METEOR_COUNT
			) {
				this.meteorTimer -= R.METEOR_SPAWN_INTERVAL;
				this.meteorsSpawned++;
				this.emit({ type: "meteor" });
			}
		}
		if (this.shower >= R.METEOR_EVENT_DURATION) this.shower = null;
	}

	/** Looks like the end of the world; turns out to be a piñata. */
	private updateBigOne(dt: number) {
		const big = this.bigOne;
		if (!big) return;
		big.timer += dt;
		if (big.phase === "waiting") {
			if (big.timer < R.METEOR_DARKEN_TIME + R.BIG_ONE_DELAY) return;
			big.phase = "looming";
			big.timer = 0;
			this.emit({ type: "loom" });
			this.say("UH OH...");
		}
		if (big.phase === "looming") {
			const p = Math.min(1, big.timer / R.BIG_ONE_LOOM_TIME);
			const eased = p * p;
			big.x = R.CANVAS_WIDTH * (0.82 - 0.16 * eased);
			big.y = 30 + 210 * eased;
			big.radius = 6 + (R.BIG_ONE_RADIUS * 1.6 - 6) * eased;
			if (p < 1) return;
			big.phase = "bouncing";
			big.timer = 0;
			this.emit({ type: "reveal", x: big.x, y: big.y });
			this.say("JUST KIDDING!");
			return;
		}
		big.squash = Math.max(0, big.squash - dt * 5);
		big.radius += (R.BIG_ONE_RADIUS - big.radius) * Math.min(1, dt * 12);
		big.vy += R.BIG_ONE_GRAVITY * dt;
		big.y += big.vy * dt;
		big.x -= R.BIG_ONE_DRIFT_SPEED * dt;
		const floor = R.CANVAS_HEIGHT - 20 - big.radius;
		if (big.y < floor || big.vy <= 0) return;
		big.y = floor;
		big.vy = -R.BIG_ONE_BOUNCE_SPEED;
		big.squash = 1;
		big.bounces--;
		const last = big.bounces <= 0;
		const coins = last ? R.BIG_ONE_COINS_FINAL : R.BIG_ONE_COINS_PER_BOUNCE;
		for (let i = 0; i < coins; i++)
			this.addCoin(
				big.x,
				big.y - big.radius * 0.5,
				-60 + this.random() * 330,
				-(250 + this.random() * 330),
			);
		this.emit({ type: "bounce", x: big.x, y: big.y, last });
		if (last) this.bigOne = null;
	}

	// ------------------------------------------------------- constellation

	triggerStars() {
		if (this.stars) return;
		this.stars = {
			phase: "forming",
			timer: 0,
			x: R.CANVAS_WIDTH * 0.68,
			y: 110 + this.random() * 130,
			alpha: 0,
		};
	}

	private updateStars(dt: number) {
		const s = this.stars;
		if (!s) {
			// One roll each nightfall, so it finishes before dawn
			const night = Math.floor(this.cycle);
			const at = this.cycle - night;
			if (
				this.shower === null &&
				this.score >= R.CONSTELLATION_MIN_SCORE &&
				at >= 0.88 &&
				at <= 0.94 &&
				night !== this.lastRolledNight
			) {
				this.lastRolledNight = night;
				if (this.random() < R.CONSTELLATION_CHANCE) this.triggerStars();
			}
			return;
		}
		s.timer += dt;
		if (s.phase === "forming") {
			s.alpha = Math.min(1, s.timer / 0.8);
			if (s.timer >= R.CONSTELLATION_FORM_TIME) {
				s.phase = "holding";
				s.timer = 0;
				this.emit({ type: "stars" });
				this.say("CATCH THE STAR DINO!");
			}
		} else if (s.phase === "holding") {
			if (s.timer >= R.CONSTELLATION_HOLD_TIME) {
				s.phase = "drifting";
				s.timer = 0;
			}
		} else if (s.phase === "drifting") {
			s.x -= R.CONSTELLATION_DRIFT_SPEED * dt;
			const half = R.CONSTELLATION_WIDTH / 2;
			s.alpha = Math.max(0, Math.min(1, (s.x + half) / half));
			if (
				Math.abs(this.cx - s.x) < R.CONSTELLATION_WIDTH * 0.4 &&
				Math.abs(this.cy - s.y) < R.CONSTELLATION_HEIGHT / 2 + BODY_RADIUS
			) {
				s.phase = "collected";
				s.timer = 0;
				this.emit({ type: "starsCaught", x: s.x, y: s.y });
				this.addScore(R.CONSTELLATION_BONUS);
				this.say("STAR DINO!");
			} else if (s.x <= -half) this.stars = null;
		} else {
			s.alpha = Math.max(0, 1 - s.timer / 0.7);
			if (s.timer >= 0.7) this.stars = null;
		}
	}
}

/** Would a circle touch (or crowd) either strand of a gate? */
function touches(
	g: { x: number; top: number },
	x: number,
	y: number,
	radius: number,
	padding: number,
) {
	return (
		x + radius > g.x - padding &&
		x - radius < g.x + R.OBSTACLE_WIDTH + padding &&
		(y - radius < g.top + padding || y + radius > g.top + R.GAP_SIZE - padding)
	);
}

const clampFlight = (y: number) =>
	Math.max(HALF * 2, Math.min(R.CANVAS_HEIGHT - HALF * 2, y));
