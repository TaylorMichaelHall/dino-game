/** Instruments and the desk they play through. Works offline too. */
export class Synth {
	readonly music: GainNode;
	readonly sfx: GainNode;
	/** Closes when the game is paused, so the music sounds like next door. */
	readonly door: BiquadFilterNode;
	private room: ConvolverNode;
	private noise: AudioBuffer;

	constructor(readonly ctx: BaseAudioContext) {
		const { sampleRate } = ctx;
		const limiter = ctx.createDynamicsCompressor();
		limiter.threshold.value = -9;
		limiter.knee.value = 8;
		limiter.ratio.value = 8;
		limiter.attack.value = 0.004;
		limiter.release.value = 0.16;
		limiter.connect(ctx.destination);

		this.music = ctx.createGain();
		this.sfx = ctx.createGain();
		this.door = ctx.createBiquadFilter();
		this.door.frequency.value = 18000;
		this.music.connect(this.door).connect(limiter);
		this.sfx.connect(limiter);

		this.noise = ctx.createBuffer(1, sampleRate * 2, sampleRate);
		const n = this.noise.getChannelData(0);
		for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;

		// A canyon: a couple of early slaps, then a dark tail
		const tail = ctx.createBuffer(2, sampleRate * 1.9, sampleRate);
		for (let c = 0; c < 2; c++) {
			const d = tail.getChannelData(c);
			let low = 0;
			for (let i = 0; i < d.length; i++) {
				const t = i / sampleRate;
				low +=
					(Math.random() * 2 - 1 - low) * (0.55 - Math.min(0.42, t * 0.35));
				d[i] = low * Math.exp(-t * 3.4);
			}
			d[Math.floor(sampleRate * (0.031 + c * 0.007))] += 0.6;
			d[Math.floor(sampleRate * (0.067 + c * 0.011))] += 0.35;
		}
		this.room = ctx.createConvolver();
		this.room.buffer = tail;
		const wet = ctx.createGain();
		wet.gain.value = 0.42;
		this.room.connect(wet).connect(limiter);
	}

	/** An amplitude envelope wired to a bus, with some sent to the canyon. */
	private env(
		at: number,
		attack: number,
		hold: number,
		release: number,
		gain: number,
		out: AudioNode,
		wet = 0,
		pan = 0,
	) {
		const g = this.ctx.createGain();
		g.gain.setValueAtTime(0.0001, at);
		g.gain.linearRampToValueAtTime(gain, at + attack);
		g.gain.setValueAtTime(gain, at + attack + hold);
		g.gain.exponentialRampToValueAtTime(0.0001, at + attack + hold + release);
		let last: AudioNode = g;
		if (pan) {
			const p = this.ctx.createStereoPanner();
			p.pan.value = pan;
			g.connect(p);
			last = p;
		}
		last.connect(out);
		if (wet) {
			const s = this.ctx.createGain();
			s.gain.value = wet;
			last.connect(s).connect(this.room);
		}
		return { g, end: at + attack + hold + release + 0.05 };
	}

	tone(o: {
		at: number;
		freq: number;
		to?: number;
		type?: OscillatorType;
		attack?: number;
		hold?: number;
		release?: number;
		gain: number;
		cutoff?: number;
		cutoffTo?: number;
		detune?: number;
		vibrato?: number;
		wet?: number;
		pan?: number;
		out?: AudioNode;
	}) {
		const { ctx } = this;
		const { attack = 0.004, hold = 0, release = 0.2, at } = o;
		const { g, end } = this.env(
			at,
			attack,
			hold,
			release,
			o.gain,
			o.out ?? this.sfx,
			o.wet,
			o.pan,
		);
		let into: AudioNode = g;
		if (o.cutoff) {
			const f = ctx.createBiquadFilter();
			f.frequency.setValueAtTime(o.cutoff, at);
			f.frequency.exponentialRampToValueAtTime(o.cutoffTo ?? o.cutoff, end);
			f.Q.value = 1.2;
			f.connect(g);
			into = f;
		}
		for (const d of o.detune ? [-o.detune, o.detune] : [0]) {
			const osc = ctx.createOscillator();
			osc.type = o.type ?? "sine";
			osc.detune.value = d;
			osc.frequency.setValueAtTime(o.freq, at);
			if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, end - 0.05);
			if (o.vibrato) {
				const v = ctx.createOscillator();
				const depth = ctx.createGain();
				v.frequency.value = 5.4;
				depth.gain.setValueAtTime(0, at);
				depth.gain.linearRampToValueAtTime(o.vibrato, at + 0.25);
				v.connect(depth).connect(osc.detune);
				v.start(at);
				v.stop(end);
			}
			osc.connect(into);
			osc.start(at);
			osc.stop(end);
		}
	}

	hiss(o: {
		at: number;
		type?: BiquadFilterType;
		freq: number;
		to?: number;
		q?: number;
		attack?: number;
		hold?: number;
		release?: number;
		gain: number;
		wet?: number;
		pan?: number;
		out?: AudioNode;
	}) {
		const { ctx } = this;
		const { attack = 0.002, hold = 0, release = 0.1, at } = o;
		const { g, end } = this.env(
			at,
			attack,
			hold,
			release,
			o.gain,
			o.out ?? this.sfx,
			o.wet,
			o.pan,
		);
		const f = ctx.createBiquadFilter();
		f.type = o.type ?? "bandpass";
		f.frequency.setValueAtTime(o.freq, at);
		if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, end);
		f.Q.value = o.q ?? 0.8;
		const s = ctx.createBufferSource();
		s.buffer = this.noise;
		s.loop = true;
		s.connect(f).connect(g);
		s.start(at, Math.random() * 1.5);
		s.stop(end);
	}

	/** Big skin drum. */
	drum(at: number, freq: number, gain: number, pan = 0) {
		const out = this.music;
		this.tone({
			at,
			freq: freq * 1.9,
			to: freq,
			release: 0.34,
			gain,
			wet: 0.3,
			pan,
			out,
		});
		this.hiss({
			at,
			type: "lowpass",
			freq: 900,
			to: 200,
			release: 0.07,
			gain: gain * 0.5,
			pan,
			out,
		});
	}
	marimba(at: number, freq: number, gain: number, pan = 0) {
		const out = this.music;
		this.tone({ at, freq, release: 0.42, gain, wet: 0.35, pan, out });
		this.tone({
			at,
			freq: freq * 3.93,
			release: 0.08,
			gain: gain * 0.35,
			pan,
			out,
		});
	}
	/** Breathy bone flute. */
	flute(at: number, freq: number, length: number, gain: number) {
		const out = this.music;
		this.tone({
			at,
			freq,
			type: "triangle",
			attack: 0.05,
			hold: Math.max(0, length - 0.14),
			release: 0.2,
			gain,
			vibrato: 16,
			wet: 0.7,
			pan: 0.18,
			out,
		});
		this.hiss({
			at,
			freq: freq * 2,
			q: 6,
			attack: 0.03,
			hold: length * 0.5,
			release: 0.15,
			gain: gain * 0.3,
			wet: 0.5,
			pan: 0.18,
			out,
		});
	}
	brass(at: number, freq: number, length: number, gain: number) {
		this.tone({
			at,
			freq,
			type: "sawtooth",
			detune: 7,
			attack: 0.03,
			hold: length * 0.6,
			release: length * 0.5,
			gain,
			cutoff: 1900,
			cutoffTo: 420,
			wet: 0.4,
			pan: -0.15,
			out: this.music,
		});
	}
	bass(at: number, freq: number, length: number, gain: number, bite: number) {
		const out = this.music;
		this.tone({
			at,
			freq,
			type: "sawtooth",
			hold: length * 0.4,
			release: length * 0.6,
			gain,
			cutoff: 260 + bite * 900,
			cutoffTo: 120,
			out,
		});
		this.tone({
			at,
			freq,
			hold: length * 0.4,
			release: length * 0.6,
			gain: gain * 0.9,
			out,
		});
	}
	pad(at: number, freqs: number[], length: number, gain: number) {
		for (const f of freqs)
			this.tone({
				at,
				freq: f,
				type: "sawtooth",
				detune: 9,
				attack: length * 0.3,
				hold: length * 0.4,
				release: length * 0.5,
				gain,
				cutoff: 700,
				cutoffTo: 500,
				wet: 0.5,
				out: this.music,
			});
	}
}
