import type { ITitleManager } from "../types";
import { storage } from "../utils/storage";
import { context2D, landscape } from "./TitleLandscape";

const SEEN = "jurassicEscapeIntroSeen";
const DURATION = 4.2;
const clamp = (n: number) => Math.min(1, Math.max(0, n));

function element<T extends HTMLElement>(selector: string) {
	const node = document.querySelector<T>(selector);
	if (!node) throw new Error(`Missing title element ${selector}`);
	return node;
}
export class TitleManager implements ITitleManager {
	private canvas = element<HTMLCanvasElement>("#landscape");
	private ctx = context2D(this.canvas);
	private rex = element<HTMLImageElement>("#rex");
	private wrapper = element("#game-wrapper");
	private skip = element("#skip");
	private reduced = matchMedia("(prefers-reduced-motion: reduce)");
	private scene?: ReturnType<typeof landscape>;
	private time = DURATION;
	private dirty = true;
	private sun = 0;
	private ground = 0;
	private foot = 0;
	private size = 0;

	get playing() {
		return this.time < DURATION;
	}

	constructor() {
		this.skip
			.addEventListener("click", () => this.finish());
		document
			.getElementById("replay")
			?.addEventListener("click", () => this.begin());
		window.addEventListener(
			"keydown",
			(e) => {
				if (!this.playing) return;
				e.stopImmediatePropagation();
				if (["Escape", "Enter", "Space"].includes(e.code)) {
					e.preventDefault();
					this.finish();
				}
			},
			true,
		);
		window.addEventListener("resize", () => {
			this.scene = undefined;
		});
		if (!storage.getItem(SEEN) && !this.reduced.matches) this.begin();
		else this.skip.hidden = true;
	}
	private begin() {
		this.time = 0;
		this.wrapper.inert = true;
		document.body.classList.add("intro");
		this.skip.hidden = false;
		this.skip.focus({ preventScroll: true });
	}
	private finish() {
		this.time = DURATION;
		this.dirty = true;
		storage.setItem(SEEN, "1");
		this.wrapper.inert = false;
		this.skip.hidden = true;
		document.body.classList.remove("intro");
		this.skip.blur();
	}
	update(dt: number) {
		if (this.playing && this.time + dt >= DURATION) this.finish();
		else if (this.playing || !this.reduced.matches) this.time += dt;
	}
	private resize() {
		const ratio = window.innerWidth / window.innerHeight;
		const portrait = ratio < 1;
		const h = portrait ? Math.round(220 / ratio) : 270;
		const w = Math.round(h * ratio);
		this.canvas.width = w;
		this.canvas.height = h;
		this.dirty = true;
		this.size = Math.round(
			portrait ? Math.min(w * 0.87, h * 0.45) : Math.min(w * 0.53, 232),
		);
		this.ground = Math.round(h * (portrait ? 0.655 : 0.79));
		this.foot = Math.round(w * (portrait ? 0.62 : 0.76));
		this.sun = Math.round(w * (portrait ? 0.4 : 0.64));
		this.scene = landscape(w, h, this.sun, this.ground, this.foot);
		this.ctx.imageSmoothingEnabled = false;
	}
	draw() {
		if (!this.scene) this.resize();
		if (!this.scene || (!this.dirty && !this.playing && this.reduced.matches))
			return;
		this.dirty = false;
		const { width: w, height: h } = this.canvas;
		const c = this.ctx,
			t = this.time;
		const pull = 1 - clamp((t - 1.45) / 2.45);
		const zoom = pull * pull * (3 - 2 * pull);
		const impact = Math.max(0, 1 - Math.abs(t - 1.65) * 3);
		c.save();
		c.translate(this.sun, h * 0.4);
		c.scale(1 + zoom * 0.85, 1 + zoom * 0.85);
		c.translate(-this.sun, -h * 0.4);
		c.drawImage(this.scene.sky, 0, 0);
		if (t < 1.68) {
			const p = clamp((t - 0.22) / 1.44);
			for (let i = 70; i >= 0; i--) {
				const x = this.sun + (1 - p) * Math.min(h * 0.32, w * 0.29) + i * 0.8;
				const y = h * (0.16 + p * 0.37) - i;
				c.globalAlpha = 1 - i / 71;
				c.fillStyle = i < 5 ? "#fffde4" : i < 23 ? "#ffda56" : "#ff7742";
				const s = Math.ceil((1 - i / 71) * 6);
				c.fillRect(Math.round(x), Math.round(y), s, s);
			}
			c.globalAlpha = 1;
		}
		// Distant flock with staggered wing beats.
		for (let i = 0; i < 5; i++) {
			const x = Math.round(
				((w * 2.56 + i * 13 - ((t * 6) % (w + 80))) % (w + 80)) - 40,
			);
			const y = Math.round(h * 0.21 + Math.sin(i * 4 + t * 0.8) * 7);
			c.fillStyle = "#39203f";
			for (let j = -5; j <= 5; j++)
				c.fillRect(
					x + j,
					y + Math.round(Math.sin(t * 5 + i) * Math.abs(j) * 0.59),
					1,
					Math.abs(j) < 2 ? 2 : 1,
				);
		}
		c.restore();
		c.save();
		c.translate(this.foot, this.ground);
		c.scale(1 + zoom * 1.6, 1 + zoom * 1.6);
		c.translate(-this.foot, -this.ground + zoom * h * 0.38);
		c.drawImage(this.scene.jungle, 0, 0);
		if (this.rex.naturalWidth) {
			const height = Math.round(
				(this.size * this.rex.naturalHeight) / this.rex.naturalWidth,
			);
			c.translate(
				this.foot +
					Math.round(
						0.64 * this.size + (1 - clamp((t - 2.45) / 1.35)) ** 2 * w,
					),
				this.ground +
					3 -
					Math.sin(Math.PI * clamp((t - 2.45) / 1.35)) * h * 0.12,
			);
			c.scale(-1, 1);
			c.rotate(-0.09 * Math.sin(Math.PI * clamp((t - 2.8) / 1.2)));
			c.drawImage(this.rex, 0, -height, this.size, height);
		}
		c.restore();
		// Kick up a small cloud of backlit dust on landing.
		if (t > 3.8 && t < DURATION) {
			const age = (t - 3.8) / 0.4;
			c.globalAlpha = 1 - age;
			for (let i = 0; i < 34; i++) {
				c.fillStyle = i % 2 ? "#ffb45c" : "#ce6852";
				c.fillRect(
					Math.round(this.foot + (i - 17) * (1 + age * 3)),
					Math.round(this.ground - Math.sin(age * Math.PI) * (4 + (i % 11))),
					3,
					2,
				);
			}
		}
		for (let i = 0; i < 52; i++) {
			c.fillStyle = i % 3 ? "#ffae53" : "#fff1a1";
			c.globalAlpha = 0.5 + 0.45 * Math.sin(i + 3 * t);
			c.fillRect(
				Math.round((i * 127 + t * 8) % w),
				Math.round(h - ((i * 53 + t * (6 + (i % 10))) % (h * 0.62))),
				i % 4 ? 1 : 2,
				1,
			);
		}
		c.globalAlpha = 1;
		if (this.playing) {
			c.fillStyle = `rgba(18,10,48,${0.83 * (1 - clamp(t / 1.6))})`;
			c.fillRect(0, 0, w, h);
			c.fillStyle = `rgba(255,234,161,${impact * 0.88})`;
			c.fillRect(0, 0, w, h);
		}
	}
}
