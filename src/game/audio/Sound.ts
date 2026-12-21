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
		this.synth.sfx.gain.setTargetAtTime(this.effects ? 2.2 : 0, t, 0.03);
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

	private now() {
		return (this.ctx?.currentTime ?? 0) + 0.005;
	}

	click() {
		if (!this.synth) return;
		const at = this.now();
		this.synth.tone({
			at,
			freq: 520,
			to: 760,
			release: 0.09,
			gain: 0.14,
			type: "triangle",
		});
		this.synth.hiss({ at, freq: 2400, release: 0.03, gain: 0.1 });
	}
	roar(size = 1) {
		if (!this.synth) return;
		const s = this.synth;
		const at = this.now();
		const f = 92 / size;
		for (const [ratio, gain] of [
			[1, 0.26],
			[1.49, 0.15],
			[2.03, 0.08],
		])
			s.tone({
				at,
				freq: f * ratio * 1.5,
				to: f * ratio * 0.62,
				type: "sawtooth",
				detune: 26,
				vibrato: 90,
				attack: 0.09,
				hold: 0.3 * size,
				release: 0.55 * size,
				gain,
				cutoff: 1500,
				cutoffTo: 260,
				wet: 0.7,
			});
		s.hiss({
			at,
			freq: 700,
			to: 210,
			q: 1.3,
			attack: 0.08,
			hold: 0.25 * size,
			release: 0.5 * size,
			gain: 0.4,
			wet: 0.6,
		});
	}
	impact(size: number) {
		if (!this.synth) return;
		const at = this.now();
		this.synth.tone({
			at,
			freq: 120,
			to: 32,
			release: 0.6,
			gain: 0.5 * size,
			wet: 0.4,
		});
		this.synth.hiss({
			at,
			type: "lowpass",
			freq: 1500,
			to: 120,
			release: 0.7,
			gain: 0.5 * size,
			wet: 0.5,
		});
	}
	thunder() {
		if (!this.synth) return;
		const at = this.now();
		this.synth.hiss({
			at,
			type: "highpass",
			freq: 2600,
			release: 0.09,
			gain: 0.26,
		});
		this.synth.hiss({
			at: at + 0.03,
			type: "lowpass",
			freq: 700,
			to: 90,
			release: 0.8,
			gain: 0.3,
			wet: 0.6,
		});
	}
	private notes(
		freqs: number[],
		gap: number,
		gain: number,
		type: OscillatorType = "triangle",
		release = 0.24,
	) {
		const at = this.now();
		freqs.forEach((freq, i) => {
			this.synth?.tone({
				at: at + i * gap,
				freq,
				type,
				release,
				gain,
				wet: 0.35,
			});
		});
	}

	handle(e: GameEvent, w: World) {
		const s = this.synth;
		if (!s) return;
		const at = this.now();
		switch (e.type) {
			case "jump":
				// A leathery flap
				s.hiss({
					at,
					freq: 420,
					to: 1300,
					q: 0.9,
					attack: 0.012,
					release: 0.11,
					gain: 0.42,
				});
				s.tone({
					at,
					freq: 170,
					to: 330,
					release: 0.11,
					gain: 0.13,
					type: "triangle",
				});
				break;
			case "coin": {
				// Climbs a scale while they keep coming
				this.coinRun = at - this.lastCoin < 0.7 ? this.coinRun + 1 : 0;
				this.lastCoin = at;
				const scale = [0, 3, 5, 7, 10];
				const k = Math.min(this.coinRun, 14);
				const f = 587 * 2 ** ((scale[k % 5] + 12 * Math.floor(k / 5)) / 12);
				s.tone({
					at,
					freq: f,
					release: 0.07,
					gain: 0.1,
					type: "square",
					cutoff: 5000,
				});
				s.tone({
					at: at + 0.055,
					freq: f * 1.498,
					release: 0.24,
					gain: 0.12,
					type: "triangle",
					wet: 0.25,
				});
				break;
			}
			case "gate":
				s.tone({ at, freq: 440, to: 880, release: 0.13, gain: 0.09, wet: 0.3 });
				break;
			case "smash":
				this.impact(0.75);
				for (let i = 0; i < 6; i++)
					s.tone({
						at: at + i * 0.022,
						freq: 1400 + Math.random() * 2600,
						release: 0.18,
						gain: 0.05,
						wet: 0.5,
						pan: Math.random() - 0.5,
					});
				s.hiss({
					at,
					type: "highpass",
					freq: 3000,
					release: 0.25,
					gain: 0.22,
					wet: 0.3,
				});
				break;
			case "hit":
				s.tone({
					at,
					freq: 300,
					to: 70,
					type: "sawtooth",
					release: 0.32,
					gain: 0.3,
					cutoff: 1800,
					cutoffTo: 200,
				});
				s.hiss({ at, freq: 900, to: 200, release: 0.24, gain: 0.45 });
				this.impact(0.5);
				break;
			case "gameover":
				this.roar(0.8);
				[62, 58, 55, 50].forEach((n, i) => {
					s.brass(
						at + 0.25 + i * 0.3,
						440 * 2 ** ((n - 69) / 12),
						i === 3 ? 1.5 : 0.35,
						0.2,
					);
				});
				s.tone({
					at: at + 1.15,
					freq: 73,
					to: 36,
					release: 1.4,
					gain: 0.45,
					wet: 0.5,
				});
				break;
			case "heal":
				this.notes([523, 659, 784, 1047], 0.06, 0.12, "sine");
				break;
			case "combo":
				if (w.combo && [5, 10, 20, 50].includes(w.combo))
					this.notes([587, 880, 1175], 0.05, 0.13);
				break;
			case "evolve":
				this.notes([294, 440, 587, 740, 880, 1175], 0.055, 0.15);
				s.hiss({
					at,
					freq: 400,
					to: 5000,
					q: 2,
					attack: 0.3,
					release: 0.3,
					gain: 0.16,
					wet: 0.5,
				});
				if (w.level) this.roar(0.62);
				break;
			case "pickup":
				this.notes([440, 660, 880], 0.045, 0.14, "square", 0.12);
				if (e.kind === "BONE")
					s.hiss({
						at,
						freq: 300,
						to: 6000,
						q: 1.6,
						attack: 0.35,
						release: 0.3,
						gain: 0.3,
					});
				if (e.kind === "MAGNET")
					s.tone({
						at,
						freq: 130,
						to: 520,
						type: "sawtooth",
						release: 0.5,
						gain: 0.1,
						vibrato: 60,
						cutoff: 1400,
					});
				if (e.kind === "TOXIC_WASTE")
					for (let i = 0; i < 5; i++)
						s.tone({
							at: at + 0.1 + i * 0.08,
							freq: 180 + Math.random() * 160,
							to: 520,
							release: 0.08,
							gain: 0.13,
						});
				if (e.kind === "BURNING")
					s.hiss({
						at,
						type: "lowpass",
						freq: 300,
						to: 2600,
						attack: 0.15,
						release: 0.7,
						gain: 0.4,
					});
				if (e.kind === "LIGHTNING") this.thunder();
				break;
			case "super":
				this.roar(e.kind === "trex" ? 1.25 : 1);
				this.impact(0.8);
				if (e.kind.startsWith("robo"))
					for (let i = 0; i < 4; i++)
						s.tone({
							at: at + i * 0.09,
							freq: 110 * (i + 1),
							type: "square",
							release: 0.12,
							gain: 0.1,
							cutoff: 1600,
						});
				break;
			case "superEnd":
				this.notes([880, 660, 440, 294], 0.07, 0.11);
				break;
			case "quetz":
				s.tone({
					at,
					freq: 900,
					to: 1500,
					type: "sawtooth",
					vibrato: 70,
					attack: 0.05,
					hold: 0.12,
					release: 0.3,
					gain: 0.12,
					cutoff: 3200,
					wet: 0.7,
				});
				break;
			case "flip":
				s.hiss({
					at,
					freq: 300,
					to: 3000,
					q: 2,
					attack: 0.25,
					release: 0.3,
					gain: 0.3,
				});
				break;
			case "rumble":
				s.hiss({
					at,
					type: "lowpass",
					freq: 130,
					attack: 0.5,
					hold: 1.2,
					release: 1.2,
					gain: 0.8,
					wet: 0.3,
				});
				break;
			case "meteor":
				s.hiss({
					at,
					freq: 2400,
					to: 300,
					q: 1.4,
					attack: 0.2,
					release: 0.6,
					gain: 0.2,
					wet: 0.4,
					pan: Math.random() - 0.3,
				});
				break;
			case "loom":
				s.tone({
					at,
					freq: 1900,
					to: 160,
					attack: 0.4,
					hold: 1.6,
					release: 0.6,
					gain: 0.11,
					vibrato: 14,
					wet: 0.4,
				});
				break;
			case "reveal":
				this.impact(0.6);
				this.notes([523, 659, 784, 1047, 1319], 0.07, 0.16, "square", 0.16);
				break;
			case "bounce":
				s.tone({ at, freq: 130, to: 420, release: 0.26, gain: 0.3 });
				if (e.last) {
					this.impact(0.6);
					this.notes([784, 988, 1175, 1568], 0.05, 0.13);
				}
				break;
			case "stars":
				this.notes([1175, 1480, 1760, 2349], 0.09, 0.07, "sine", 0.6);
				break;
			case "starsCaught":
				this.notes([587, 880, 1175, 1480, 1760, 2349], 0.055, 0.1, "sine", 0.6);
				break;
		}
	}

	/** One tick of a number counting up. */
	tick(i: number) {
		this.synth?.tone({
			at: this.now(),
			freq: 440 + (i % 24) * 30,
			release: 0.05,
			gain: 0.07,
			type: "triangle",
		});
	}
}
