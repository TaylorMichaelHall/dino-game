const clips = [
	"jump",
	"coin",
	"click",
	"roar",
	"impact",
	"hit",
	"smash",
	"spark",
	"power",
	"quetz",
	"meteor",
	"rumble",
	"thunder",
	"bounce",
	"robot",
	"bubble",
	"fire",
	"flip",
	"heal",
] as const;
type Clip = (typeof clips)[number];

// Decode alongside the models so even the first gesture can play immediately.
// Offline decoding needs no playback permission. The samples are mono.

const buffers = new Map<Clip, AudioBuffer>();
async function load(name: Clip, decoder: BaseAudioContext) {
	try {
		const response = await fetch(
			new URL(`./effects/${name}.mp3`, import.meta.url),
		);
		if (!response.ok) throw new Error(response.statusText);
		buffers.set(
			name,
			await decoder.decodeAudioData(await response.arrayBuffer()),
		);
	} catch (error) {
		console.warn("Unable to load effect", name, error);
	}
}
const loading = new Map<Clip, Promise<void>>();
function preload(decoder: BaseAudioContext) {
	for (const name of clips) loading.set(name, load(name, decoder));
}
if (typeof OfflineAudioContext !== "undefined")
	preload(new OfflineAudioContext(1, 1, 32000));

export class Effects {
	private last = new Map<Clip, number>();
	constructor(
		private ctx: AudioContext,
		private output: GainNode,
	) {
		if (!loading.size) preload(ctx);
	}

	async play(name: Clip, volume = 1, rate = 1, delay = 0, pan = 0) {
		const at = this.ctx.currentTime + delay;
		// A magnet can collect a whole cluster in one frame.
		if (Math.abs(at - (this.last.get(name) ?? -1)) < 0.028) return;
		this.last.set(name, at);
		// Allow a first tap during decode, but never replay a backlog after a slow load.
		if (!buffers.has(name)) await loading.get(name);
		const buffer = buffers.get(name);
		if (!buffer || this.ctx.currentTime - at > 0.1) return;
		const source = this.ctx.createBufferSource();
		source.buffer = buffer;
		source.playbackRate.value = rate;
		const level = this.ctx.createGain();
		level.gain.value = volume;
		source.connect(level);
		if (pan) {
			const position = this.ctx.createStereoPanner();
			position.pan.value = pan;
			level.connect(position).connect(this.output);
		} else level.connect(this.output);
		source.start(at);
	}

	gameOver() {
		this.play("roar", 0.8, 0.82, 0.16);
		this.play("impact", 0.8, 0.74, 0.85);
	}
	jump() {
		this.play("jump", 0.85, 0.94 + Math.random() * 0.14);
	}
	smash() {
		this.play("impact", 0.65, 1.2);
		this.play("smash", 0.9, 0.9 + Math.random() * 0.25);
	}
	meteor() {
		this.play(
			"meteor",
			0.65,
			0.9 + Math.random() * 0.25,
			0,
			Math.random() - 0.5,
		);
	}
}
