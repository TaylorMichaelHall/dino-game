import "@fontsource/bowlby-one";
import "@fontsource/jersey-10";
import "@fontsource-variable/rubik";
import "./style.css";
import type { Entry } from "../Records";
import {
	COMBO_STAGES,
	DINOS,
	type PickupKind,
	RULES,
	type SuperKind,
} from "../sim/rules.ts";
import type { Timers, World } from "../sim/World.ts";

export type Icons = Record<string, string>;
export type Act = "loading" | "title" | "launch" | "play" | "paused" | "over";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => {
	const el = document.getElementById(id);
	if (!el) throw new Error(`#${id} is missing`);
	return el as T;
};
const make = (tag: string, cls = "", text = "") => {
	const el = document.createElement(tag);
	if (cls) el.className = cls;
	if (text) el.textContent = text;
	return el;
};
/** After a mouse click, give Space back to the game. Keyboard users keep focus. */
const release = (e: MouseEvent) => {
	if (e.detail) (e.currentTarget as HTMLElement).blur();
};
const picture = (src: string) => {
	const img = document.createElement("img");
	img.src = src;
	img.alt = "";
	return img;
};

const GUIDE: [string, string, string][] = [
	["COIN", "Coins", "One point each, more with a combo."],
	["BONE", "Bone", "Mega Speed: half as fast again, with coins everywhere."],
	["DIAMOND", "Diamond", "Become the Super T-Rex and smash through DNA."],
	["EMERALD", "Emerald", "Become the Super Spinosaurus. Same smashing."],
	["ROBOT", "Bolt", "Become a Robo Dino. Which one? Wait and see."],
	["MAGNET", "Magnet", "Pulls in every coin you can see."],
	["QUETZAL", "Feather", "A Quetzalcoatlus carries you. Sit back."],
	["GRAVITY_FLIP", "Upside-down smile", "You fall up. Jumping goes down."],
	["DIRECTION_FLIP", "Arrows", "The whole world turns around."],
	["TOXIC_WASTE", "Toxic barrel", "Bonus points, and you drip."],
	["BURNING", "Volcano", "Bonus points, and you’re on fire."],
	["LIGHTNING", "Lightning", "Bonus points, and a storm follows you."],
];

const TIMERS: Record<keyof Timers, [string, PickupKind, string, number]> = {
	speedBoost: ["Mega Speed", "BONE", "#ffd978", RULES.BONE_BOOST_DURATION],
	superMode: ["Super", "DIAMOND", "#8ea2ff", RULES.SUPER_TREX_DURATION],
	magnet: ["Magnet", "MAGNET", "#ff6257", RULES.MAGNET_DURATION],
	quetzRide: [
		"Quetz Ride",
		"QUETZAL",
		"#5db8ff",
		RULES.QUETZ_DURATION + RULES.QUETZ_ENTER_DURATION,
	],
	gravityFlip: [
		"Gravity Flip",
		"GRAVITY_FLIP",
		"#b56bff",
		RULES.GRAVITY_FLIP_DURATION,
	],
	directionFlip: [
		"Turnaround",
		"DIRECTION_FLIP",
		"#21f0ff",
		RULES.DIRECTION_FLIP_DURATION,
	],
	BURNING: ["Burning", "BURNING", "#ff7a1f", RULES.BURNING_DURATION],
	TOXIC_WASTE: ["Toxic", "TOXIC_WASTE", "#8dff1f", RULES.TOXIC_WASTE_DURATION],
	LIGHTNING: ["Lightning", "LIGHTNING", "#ffe93b", RULES.LIGHTNING_DURATION],
};
const SUPER_LOOK = (kind: SuperKind): [string, string] =>
	kind === "trex"
		? ["Super T-Rex", "#8ea2ff"]
		: kind === "spino"
			? ["Super Spino", "#2dd4a8"]
			: ["Robo Dino", "#7dd3fc"];

const CHEATS = [
	["BONE", "Mega Speed"],
	["DIAMOND", "Super T-Rex"],
	["EMERALD", "Super Spino"],
	["ROBOT", "Robo Dino"],
	["MAGNET", "Magnet"],
	["HEAL", "Full Heal"],
	["METEOR", "Meteor Shower"],
	["BIG_ONE", "Asteroid Piñata"],
	["CONSTELLATION", "Star Dino"],
	["QUETZAL", "Quetz Ride"],
	["GRAVITY_FLIP", "Gravity Flip"],
	["DIRECTION_FLIP", "Direction Flip"],
	["TOXIC_WASTE", "Toxic Waste"],
	["BURNING", "Burning"],
	["LIGHTNING", "Lightning"],
];

/** Everything drawn in HTML. Reads the world, reports clicks. */
export class Ui {
	private icons: Icons = {};
	private score = $("score");
	private hearts = $("hearts");
	private combo = $("combo");
	private shoutEl = $("shout");
	private floats = $("floats");
	private timers = new Map<keyof Timers, HTMLElement>();
	private strandFill!: SVGRectElement;
	private seen = { score: -1, hearts: -1, combo: -1, level: -1, best: -1 };
	private mascot = 0;
	private counting = 0;

	on: Record<
		| "play"
		| "again"
		| "home"
		| "pause"
		| "resume"
		| "music"
		| "effects"
		| "board"
		| "forget"
		| "click"
		| "tick",
		() => void
	> & {
		sign: (initials: string, dino: string) => void;
		cheat: (what: string) => void;
	} = {} as never;

	constructor() {
		for (const [id, action] of [
			["play", "play"],
			["again", "again"],
			["home", "home"],
			["leave", "home"],
			["pause", "pause"],
			["resume", "resume"],
			["music", "music"],
			["effects", "effects"],
			["board", "board"],
		] as const)
			$(id).addEventListener("click", (e) => {
				release(e);
				this.on[action]();
				this.on.click();
			});
		$("how").addEventListener("click", (e) => {
			release(e);
			this.on.click();
			this.open("help");
		});
		$("forget").addEventListener("click", () => {
			if (confirm("Reset your best score?")) this.on.forget();
		});
		for (const d of document.querySelectorAll("dialog"))
			d.addEventListener("click", (e) => {
				if (e.target === d || (e.target as Element).closest(".close"))
					d.close();
			});

		let taps = 0;
		$("ian").addEventListener("click", (e) => {
			release(e);
			if (++taps % 10) return;
			const on = document.body.classList.toggle("premium");
			this.shout(`Premium mode ${on ? "activated" : "deactivated"}`);
			this.float(
				innerWidth / 2,
				innerHeight * 0.2,
				`PREMIUM MODE ${on ? "ON" : "OFF"}`,
				"#ffd23f",
			);
		});

		this.hearts.innerHTML =
			`<svg viewBox="0 0 24 22" aria-hidden="true"><path d="M12 21C-6 9 3-3 12 4.5 21-3 30 9 12 21z"/></svg>`.repeat(
				RULES.MAX_HEARTS,
			);
		this.drawStrand();

		for (const s of COMBO_STAGES) {
			const li = make(
				"li",
				"",
				`${s.threshold} in a row: ${s.name} ×${s.multiplier}`,
			);
			li.style.color = s.color;
			$("tiers").append(li);
		}

		const form = $<HTMLFormElement>("sign");
		const boxes = [...form.querySelectorAll("input")];
		boxes.forEach((box, i) => {
			box.addEventListener("input", () => {
				box.value = box.value.replace(/[^a-z0-9]/gi, "").toUpperCase();
				if (box.value) boxes[i + 1]?.focus();
			});
			box.addEventListener("focus", () => box.select());
			box.addEventListener("keydown", (e) => {
				if (e.key === "Backspace" && !box.value) boxes[i - 1]?.focus();
			});
		});
		form.addEventListener("submit", (e) => {
			e.preventDefault();
			const initials = boxes.map((b) => b.value).join("");
			const empty = boxes.find((b) => !b.value);
			if (empty) empty.focus();
			else {
				form.hidden = true;
				this.on.sign(initials, DINOS[this.mascot].id);
			}
		});
		$("mascot").addEventListener("click", () => {
			this.mascot = (this.mascot + 1) % DINOS.length;
			this.showMascot();
		});
	}

	private showMascot() {
		const img = $("mascot").querySelector("img");
		if (img) img.src = this.icons[DINOS[this.mascot].id];
	}

	/** Two sine waves and some rungs, once dark and once lit. */
	private drawStrand() {
		const wave = (phase: number) =>
			Array.from({ length: 81 }, (_, i) => {
				const y = 15 + Math.sin((i / 80) * Math.PI * 8 + phase) * 11;
				return `${i ? "L" : "M"}${i * 3} ${y.toFixed(1)}`;
			}).join("");
		let rungs = "";
		for (let x = 7.5; x < 240; x += 7.5) {
			const y = Math.sin((x / 240) * Math.PI * 8) * 11;
			if (Math.abs(y) > 3) rungs += `M${x} ${15 - y}V${15 + y}`;
		}
		const paths = `<path class="r" d="${rungs}"/><path class="a" d="${wave(0)}"/><path class="b" d="${wave(Math.PI)}"/>`;
		const svg = $("strand");
		svg.innerHTML = `<clipPath id="grown"><rect y="-5" width="0" height="40"/></clipPath><g class="off">${paths}</g><g class="on" clip-path="url(#grown)">${paths}</g>`;
		this.strandFill = svg.querySelector("rect") as unknown as SVGRectElement;
	}

	setIcons(icons: Icons) {
		this.icons = icons;
		for (const [kind, name, text] of GUIDE) {
			const li = make("li");
			li.append(
				picture(icons[kind]),
				make("b", "", name),
				make("span", "", text),
			);
			$("guide").append(li);
		}
		const cheats = $("cheats");
		for (const [what, name] of [
			...DINOS.map((d) => [d.id, d.name]),
			...CHEATS,
		]) {
			const b = make("button", "", name);
			b.addEventListener("click", () => {
				this.on.cheat(what);
				$<HTMLDialogElement>("debug").close();
			});
			cheats.append(b);
		}
	}

	progress(p: number) {
		const bar = $("loading").querySelector("b");
		if (bar) bar.style.width = `${p * 100}%`;
	}
	act(act: Act) {
		document.body.dataset.act = act;
	}
	get busy() {
		return !!document.querySelector("dialog[open]");
	}
	open(id: "help" | "table" | "debug") {
		const d = $<HTMLDialogElement>(id);
		d.showModal();
		d.scrollTop = 0;
	}
	switches(music: boolean, effects: boolean) {
		for (const [id, on] of [
			["music", music],
			["effects", effects],
		] as const) {
			$(id).classList.toggle("off", !on);
			$(id).setAttribute("aria-pressed", String(on));
		}
	}
	setOnline(online: boolean) {
		$("board").hidden = !online;
	}
	best(n: number) {
		for (const el of document.querySelectorAll("[data-best]"))
			el.textContent = n.toLocaleString();
	}

	// -------------------------------------------------------------------- hud

	/** Start of a run. */
	clear() {
		for (const el of this.timers.values()) el.remove();
		this.timers.clear();
		this.floats.replaceChildren();
		this.shoutEl.classList.remove("go");
		$("fresh").hidden = true;
		this.seen = { score: -1, hearts: -1, combo: -1, level: -1, best: -1 };
	}

	update(w: World, best: number) {
		const s = this.seen;
		if (w.score !== s.score) {
			s.score = w.score;
			this.score.textContent = String(w.score);
			this.strandFill.setAttribute(
				"width",
				String(((w.score % 100) / 100) * 240),
			);
			this.best(Math.max(best, w.score));
			$("fresh").hidden = !(best > 0 && w.score > best);
		}
		if (w.hearts !== s.hearts) {
			[...this.hearts.children].forEach((h, i) => {
				h.classList.toggle("gone", i >= w.hearts);
				if (s.hearts >= 0) {
					h.classList.remove("beat");
					void (h as HTMLElement).getBoundingClientRect();
					h.classList.add("beat");
				}
			});
			this.hearts.setAttribute("aria-label", `${w.hearts} hearts`);
			s.hearts = w.hearts;
		}
		if (w.level !== s.level) {
			s.level = w.level;
			$<HTMLImageElement>("now").src = this.icons[DINOS[w.level].id];
			$<HTMLImageElement>("next").src =
				this.icons[DINOS[(w.level + 1) % DINOS.length].id];
		}
		if (w.combo !== s.combo) {
			const up = w.combo > s.combo;
			s.combo = w.combo;
			this.combo.classList.toggle("on", w.combo > 1);
			if (w.combo > 1) {
				const [count, name, times] = this.combo.children;
				count.textContent = String(w.combo);
				name.textContent = w.stage?.name ?? "Combo";
				times.textContent = w.multiplier > 1 ? `×${w.multiplier} points` : "";
				this.combo.style.setProperty("--c", w.stage?.color ?? "var(--bone)");
				if (up) {
					this.combo.classList.remove("kick");
					void this.combo.offsetWidth;
					this.combo.classList.add("kick");
				}
			}
		}
		if (w.combo > 1)
			this.combo.style.setProperty(
				"--left",
				(w.comboTimer / RULES.COMBO_TIMEOUT).toFixed(3),
			);
		this.updateTimers(w);
	}

	private updateTimers(w: World) {
		let changed = false;
		for (const key of Object.keys(TIMERS) as (keyof Timers)[]) {
			const left = w.timers[key];
			let el = this.timers.get(key);
			if (left <= 0) {
				if (el) {
					el.remove();
					this.timers.delete(key);
				}
				continue;
			}
			const [name, icon, color, total] = TIMERS[key];
			if (!el) {
				el = make("div", "timer");
				const ring = make("i");
				ring.append(picture(this.icons[icon]));
				el.append(ring, make("span", "", name));
				el.style.setProperty("--c", color);
				this.timers.set(key, el);
				changed = true;
			}
			if (
				key === "superMode" &&
				w.superKind &&
				el.dataset.kind !== w.superKind
			) {
				el.dataset.kind = w.superKind;
				const [label, tint] = SUPER_LOOK(w.superKind);
				const img = el.querySelector("img");
				if (img) img.src = this.icons[w.superKind];
				if (el.lastElementChild) el.lastElementChild.textContent = label;
				el.style.setProperty("--c", tint);
			}
			el.style.setProperty("--left", Math.min(1, left / total).toFixed(3));
			el.classList.toggle("low", left < 2);
		}
		if (changed)
			$("timers").append(
				...[...this.timers]
					.sort(([a], [b]) => w.timers[a] - w.timers[b])
					.map(([, el]) => el),
			);
	}

	shout(text: string) {
		this.shoutEl.textContent = text;
		this.shoutEl.classList.remove("go");
		void this.shoutEl.offsetWidth;
		this.shoutEl.classList.add("go");
	}
	float(x: number, y: number, text: string, color: string) {
		if (this.floats.childElementCount > 14)
			this.floats.firstElementChild?.remove();
		const el = make("div", "float", text);
		el.style.cssText = `left:${x}px;top:${y}px;color:${color}`;
		el.addEventListener("animationend", () => el.remove());
		this.floats.append(el);
	}

	// -------------------------------------------------------------- game over

	gameOver(w: World, best: number, fresh: boolean, counted: boolean) {
		$("sign").hidden = true;
		const verdict = $("verdict");
		verdict.classList.toggle("new", fresh);
		verdict.textContent = !counted
			? "Debug run, so this one doesn’t count"
			: fresh
				? "New best!"
				: `Best ${best.toLocaleString()}`;
		const stats = $("stats");
		stats.replaceChildren();
		const items: [string, number, string][] = [
			...DINOS.map(
				(d) => [d.id, w.stats.dinos[d.id], d.name] as [string, number, string],
			),
			...GUIDE.map(
				([k, name]) =>
					[k, w.stats.pickups[k as PickupKind | "COIN"], name] as [
						string,
						number,
						string,
					],
			),
		];
		let i = 0;
		for (const [icon, n, name] of items) {
			if (!n) continue;
			const li = make("li");
			li.title = name;
			const img = picture(this.icons[icon]);
			img.alt = name;
			li.append(img, make("span", "", `×${n}`));
			li.style.animationDelay = `${0.9 + i++ * 0.07}s`;
			stats.append(li);
		}
		if (w.maxCombo > 1) {
			const li = make("li", "", `Longest combo ${w.maxCombo}`);
			li.style.animationDelay = `${0.9 + i * 0.07}s`;
			stats.append(li);
		}
		// Count the score up
		const final = $("final");
		const run = ++this.counting;
		const from = performance.now() + 350;
		let last = -1;
		const count = (now: number) => {
			if (run !== this.counting) return;
			const t = Math.min(
				1,
				Math.max(0, (now - from) / Math.min(1400, 300 + w.score * 6)),
			);
			const n = Math.round(w.score * (1 - (1 - t) ** 3));
			if (n !== last) {
				final.textContent = n.toLocaleString();
				if (Math.floor(n / 7) !== Math.floor(last / 7)) this.on.tick();
				last = n;
			}
			if (t < 1) requestAnimationFrame(count);
		};
		requestAnimationFrame(count);
	}

	askInitials(saved: string, dino: string) {
		const form = $<HTMLFormElement>("sign");
		form.hidden = false;
		const boxes = [...form.querySelectorAll("input")];
		boxes.forEach((b, i) => {
			b.value = saved[i] ?? "";
		});
		this.mascot = Math.max(
			0,
			DINOS.findIndex((d) => d.id === dino),
		);
		this.showMascot();
		if (matchMedia("(pointer: fine)").matches) boxes[0].focus();
	}
	get signing() {
		return !$("sign").hidden;
	}

	/** `null` while it can't be reached, `undefined` while it's loading. */
	table(entries: Entry[] | null | undefined) {
		const list = $("places");
		list.replaceChildren();
		if (!entries?.length) {
			list.append(
				make(
					"li",
					"empty",
					entries === undefined
						? "Fetching scores…"
						: entries
							? "Nobody yet. Be the first!"
							: "The leaderboard can’t be reached right now. Try again in a bit.",
				),
			);
		} else
			entries.forEach((e, i) => {
				const li = make("li", e.glow ? "glow" : "");
				li.append(
					make("span", "", String(i + 1)),
					e.dino && this.icons[e.dino]
						? picture(this.icons[e.dino])
						: make("span"),
					make("b", "", e.initials),
					make("span", "", e.score.toLocaleString()),
				);
				list.append(li);
			});
		if (!$<HTMLDialogElement>("table").open) this.open("table");
	}
}
