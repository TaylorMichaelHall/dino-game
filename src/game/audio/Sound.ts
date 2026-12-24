import { Effects } from "../../audio/Effects";
import type { GameEvent, World } from "../sim/World.ts";
import { storage } from "../storage";
import { Score } from "./Score";
import { Synth } from "./Synth";

const KEY = "jurassicEscapeSound";

/** Every noise the game makes. Silent until the first tap, as browsers insist. */
export class Sound {
	private ctx: AudioContext | null = null;
	private synth: Synth | null = null;
	private score: Score | null = null;
	music: boolean;
	effects: boolean;
	private fx: Effects | null = null;
	private lastCoin = 0;
	private coinRun = 0;

	constructor() {
		const saved = storage.get(KEY) ?? "11";
		this.music = saved[0] === "1";
		this.effects = saved[1] === "1";
	}

	/** Call from a user gesture. */
	wake() {
		if (!this.ctx) {
			this.ctx = new AudioContext({ latencyHint: "interactive" });
			this.synth = new Synth(this.ctx);
			this.fx = new Effects(this.ctx, this.synth.sfx);
			this.score = new Score(this.synth);
			this.apply();
			this.score.restart(this.ctx.currentTime + 0.08);
		}
		if (this.ctx.state === "suspended" && !document.hidden) this.ctx.resume();
	}
	sleep() {
		this.ctx?.suspend();
	}

	toggle(which: "music" | "effects") {
		this[which] = !this[which];
		storage.set(KEY, `${+this.music}${+this.effects}`);
		this.apply();
	}
	private apply() {
		if (!this.synth || !this.ctx) return;
		const t = this.ctx.currentTime;
		this.synth.music.gain.setTargetAtTime(this.music ? 0.5 : 0, t, 0.05);
		this.synth.sfx.gain.setTargetAtTime(this.effects ? 1 : 0, t, 0.03);
	}

	scene(scene: "title" | "play" | "over") {
		if (!this.score || !this.ctx) return;
		const was = this.score.mood.scene;
		this.score.mood.scene = scene;
		if (scene === "play" || was === "over")
			this.score.restart(this.ctx.currentTime + 0.05);
	}

	update(w: World, paused: boolean) {
		if (!this.ctx || !this.score || !this.synth) return;
		const m = this.score.mood;
		m.drive = Math.min(1, (w.speed - 250) / 420);
		m.mighty = m.scene === "play" && w.superKind !== null;
		m.rush = m.scene === "play" && w.timers.speedBoost > 0;
		m.dread = w.bigOne?.phase === "looming";
		this.synth.door.frequency.setTargetAtTime(
			paused ? 380 : 18000,
			this.ctx.currentTime,
			0.08,
		);
		if (this.ctx.state === "running" && this.music)
			this.score.compose(this.ctx.currentTime + 0.16);
	}

	click() {
		this.fx?.play("click", 0.75);
	}
	roar(size = 1) {
		this.fx?.play("roar", 1, 1 / Math.sqrt(size));
	}
	impact(size: number) {
		this.fx?.play("impact", size, 1.2 - size * 0.25);
	}
	thunder() {
		this.fx?.play("thunder", 0.8);
	}

	handle(e: GameEvent, w: World) {
		const fx = this.fx;
		if (!fx || !this.ctx || !this.effects) return;
		switch (e.type) {
			case "jump":
				fx.jump();
				break;
			case "coin": {
				const now = this.ctx.currentTime;
				this.coinRun =
					now - this.lastCoin < 0.7 ? Math.min(this.coinRun + 1, 14) : 0;
				this.lastCoin = now;
				fx.play("coin", 0.75, 0.86 + this.coinRun * 0.055);
				break;
			}
			case "gate":
				fx.play("power", 0.45, 1.65);
				break;
			case "smash":
				fx.smash();
				break;
			case "hit":
				fx.play("impact", 0.7, 1.45);
				fx.play("hit", 1, 1, 0.025);
				break;
			case "gameover":
				fx.gameOver();
				break;
			case "heal":
				fx.play("heal");
				break;
			case "combo":
				if ([5, 10, 20, 50].includes(w.combo)) fx.play("spark", 0.65, 1.35);
				break;
			case "evolve":
				fx.play("power");
				if (w.level) fx.play("roar", 0.75, 1.32, 0.18);
				break;
			case "pickup":
				// Super forms, direction changes and Quetz rides emit their own events.
				switch (e.kind) {
					case "BONE":
						fx.play("flip", 1, 1.4);
						fx.play("power", 0.8, 1.1);
						break;
					case "MAGNET":
						fx.play("robot", 0.65, 1.6);
						fx.play("coin", 0.85, 0.85, 0.15);
						break;
					case "TOXIC_WASTE":
						fx.play("bubble");
						break;
					case "BURNING":
						fx.play("fire");
						break;
					case "LIGHTNING":
						this.thunder();
						break;
					case "GRAVITY_FLIP":
						fx.play("flip", 1, 0.72);
						fx.play("bounce", 0.6, 1.25);
						break;
				}
				break;
			case "super":
				if (e.kind.startsWith("robo")) {
					fx.play("robot");
					fx.play("roar", 0.65, 0.96, 0.27);
				} else this.roar(e.kind === "trex" ? 1.25 : 1);
				this.impact(0.8);
				break;
			case "superEnd":
				fx.play("flip", 0.8, 0.8);
				fx.play("power", 0.6, 0.65);
				break;
			case "quetz":
				fx.play("quetz");
				break;
			case "flip":
				fx.play("flip", 1, e.on ? 1 : 0.85);
				break;
			case "rumble":
				fx.play("rumble");
				break;
			case "meteor":
				fx.meteor();
				break;
			case "loom":
				fx.play("meteor", 0.95, 0.47);
				break;
			case "reveal":
				this.impact(0.65);
				fx.play("spark", 1, 0.92);
				break;
			case "bounce":
				fx.play("bounce", 0.85, e.last ? 1.25 : 1);
				if (e.last) {
					this.impact(0.6);
					fx.play("spark", 0.9, 1.25, 0.08);
				}
				break;
			case "stars":
				fx.play("spark", 0.65);
				break;
			case "starsCaught":
				fx.play("heal");
				fx.play("spark", 1, 1.2, 0.1);
				break;
		}
	}

	tick(i: number) {
		this.fx?.play("click", 0.32, 1.25 + (i % 24) * 0.035);
	}
}
