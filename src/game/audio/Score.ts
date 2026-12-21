import type { Synth } from "./Synth";

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export interface Mood {
	scene: "title" | "play" | "over";
	/** 0..1, from how fast the run is going. */
	drive: number;
	/** Super mode: everything louder than everything else. */
	mighty: boolean;
	/** Mega Speed: double-time shakers. */
	rush: boolean;
	/** Something big is falling from the sky. */
	dread: boolean;
}

/** Two eight-bar tunes in D minor, as chord roots and triads. */
const CHORDS: Record<string, number[]> = {
	Dm: [38, 62, 65, 69],
	Bb: [34, 62, 65, 70],
	F: [41, 60, 65, 69],
	C: [36, 60, 64, 67],
	Gm: [43, 62, 67, 70],
	A: [33, 61, 64, 69],
	Eb: [39, 63, 67, 70],
};
const SONG = [
	["Dm", "Dm", "Bb", "C", "Dm", "F", "Bb", "A"],
	["Gm", "Dm", "Eb", "Bb", "Gm", "F", "A", "A"],
];
/** [step in eighths, midi, length in eighths] over eight bars. */
const TUNE: [number, number, number][][] = [
	[
		[0, 74, 3],
		[3, 77, 1],
		[4, 76, 2],
		[6, 74, 2],
		[8, 69, 5],
		[14, 72, 2],
		[16, 74, 3],
		[19, 77, 1],
		[20, 79, 2],
		[22, 77, 2],
		[24, 76, 6],
		[32, 81, 3],
		[35, 79, 1],
		[36, 77, 2],
		[38, 76, 2],
		[40, 77, 4],
		[44, 72, 3],
		[48, 74, 2],
		[50, 77, 2],
		[52, 74, 2],
		[54, 70, 2],
		[56, 73, 6],
	],
	[
		[0, 79, 2],
		[2, 82, 2],
		[4, 81, 1],
		[5, 79, 3],
		[8, 77, 2],
		[10, 74, 5],
		[16, 75, 2],
		[18, 79, 2],
		[20, 77, 1],
		[21, 75, 3],
		[24, 74, 6],
		[32, 79, 2],
		[34, 82, 2],
		[36, 86, 3],
		[39, 84, 1],
		[40, 81, 2],
		[42, 77, 5],
		[48, 76, 3],
		[51, 73, 1],
		[52, 76, 2],
		[54, 79, 2],
		[56, 81, 7],
	],
];
const ARP = [1, 2, 3, 2, 1, 3, 2, 3, 1, 2, 3, 2, 3, 1, 3, 2];
// Sixteenths: low drum, high drum
const LOW = [1, 0, 0, 0.5, 0, 0, 0.8, 0, 0.9, 0, 0, 0.6, 0, 0, 0.7, 0];
const HIGH = [0, 0, 0.4, 0, 0.9, 0, 0, 0.35, 0, 0.4, 0, 0, 0.9, 0, 0.5, 0.6];

/** Writes the music a little ahead of the clock, following the mood. */
export class Score {
	mood: Mood = {
		scene: "title",
		drive: 0,
		mighty: false,
		rush: false,
		dread: false,
	};
	private at = 0;
	private step = 0;

	constructor(private synth: Synth) {}

	restart(at: number, section = 0) {
		this.at = at;
		this.step = section * 128;
	}

	/** Compose everything that starts before `until`. */
	compose(until: number) {
		if (this.mood.scene === "over") return;
		// Coming back from a hidden tab: skip what was missed
		if (this.at < until - 1.5) this.at = until - 0.15;
		while (this.at < until) {
			this.sixteenth(this.at, this.step);
			const swing = this.step % 2 ? 0.94 : 1.06;
			this.at += (60 / this.tempo / 4) * swing;
			this.step++;
		}
	}

	get tempo() {
		const m = this.mood;
		return m.scene === "title" ? 108 : 118 + m.drive * 22 + (m.rush ? 8 : 0);
	}

	private sixteenth(at: number, n: number) {
		const s = this.synth;
		const m = this.mood;
		const play = m.scene === "play";
		const section = Math.floor(n / 128) % 2;
		const bar = Math.floor(n / 16) % 8;
		const i = n % 16;
		const [root, ...triad] = CHORDS[SONG[section][bar]];
		const beat = 60 / this.tempo;
		const loud = play ? 1 : 0.6;

		// Drums build through the first bars of a run
		if (LOW[i])
			s.drum(
				at,
				m.mighty ? 52 : 62,
				LOW[i] * 0.42 * loud * (m.mighty ? 1.25 : 1),
			);
		if (HIGH[i] && (play || i % 4 === 0))
			s.drum(
				at,
				i % 8 === 4 ? 165 : 125,
				HIGH[i] * 0.2 * loud,
				i % 8 === 4 ? 0.35 : -0.35,
			);
		if (play && (m.mighty || m.drive > 0.35) && i % 8 === 4)
			s.hiss({
				at,
				type: "highpass",
				freq: 1400,
				release: 0.16,
				gain: 0.13,
				wet: 0.3,
				out: s.music,
			});
		if (bar === 7 && i >= 12)
			s.drum(at, 110 + (i - 12) * 24, 0.24 * loud, (i - 13.5) * 0.3);

		// Seed-pod shaker
		if (i % 2 === 0 || m.rush || m.drive > 0.5)
			s.hiss({
				at,
				type: "highpass",
				freq: 6500,
				release: i % 4 === 2 ? 0.07 : 0.03,
				gain: (i % 4 === 2 ? 0.05 : 0.028) * loud,
				pan: 0.4,
				out: s.music,
			});

		if (m.dread) {
			// The tune loses its nerve
			if (i % 4 === 0)
				s.bass(at, hz(26 + (i % 8 ? 1 : 0)), beat * 0.9, 0.2, 0.5);
			return;
		}

		// Bass
		const walk = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 0];
		if (walk[i])
			s.bass(
				at,
				hz(root + (i === 10 ? 12 : i === 14 ? 7 : 0)),
				beat * (i === 0 ? 0.7 : 0.42),
				0.2 * (play ? 1 : 0.7),
				m.mighty ? 1 : m.drive * 0.6 + 0.2,
			);

		// Marimba pattern
		if (i % 2 === 0 || (play && m.drive > 0.25 && i % 4 !== 1)) {
			const note = triad[ARP[i] - 1] + (i % 8 === 6 ? 12 : 0);
			s.marimba(
				at,
				hz(note),
				(i % 4 === 0 ? 0.13 : 0.085) * (play ? 1 : 0.9),
				i % 4 < 2 ? -0.3 : 0.3,
			);
		}

		// Tune on flute, handed to the brass in super mode
		if (i % 2 === 0) {
			const eighth = bar * 8 + i / 2;
			const rests = play && Math.floor(n / 128) % 4 === 0;
			const note = TUNE[section].find(([t]) => t === eighth);
			if (note && !rests) {
				const [, pitch, length] = note;
				if (m.mighty) s.brass(at, hz(pitch - 12), length * beat * 0.5, 0.1);
				else s.flute(at, hz(pitch), length * beat * 0.5, 0.075);
			}
		}
		if (m.mighty && (i === 0 || i === 6 || i === 12))
			for (const t of triad) s.brass(at, hz(t - 12), beat * 0.5, 0.045);
		if (i === 0 && (!play || m.drive < 0.7))
			s.pad(
				at,
				triad.map((t) => hz(t - 12)),
				beat * 4,
				0.016,
			);
	}
}
