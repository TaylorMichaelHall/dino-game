import { Sound } from "./audio/Sound";
import { Records } from "./Records";
import { View } from "./render/View";
import { DINOS, type PickupKind, RULES } from "./sim/rules.ts";
import { type GameEvent, STEP, World } from "./sim/World.ts";
import { type Act, Ui } from "./ui/Ui";

const LAUNCH = 0.95;

/** Ties the rules, the picture, the sound and the menus together. */
class Game {
	private world = new World();
	private view = new View(document.getElementById("view") as HTMLCanvasElement);
	private ui = new Ui();
	private sound = new Sound();
	private records = new Records();
	private act: Act = "loading";
	private acc = 0;
	private last = 0;
	private launch = 0;
	private best = 0;
	private cheated = false;
	private endedAt = 0;
	private typed = "";

	async load() {
		const { ui, view, sound, records } = this;
		await view.load((p) => ui.progress(p));
		ui.setIcons(view.icons());
		ui.best(records.best);
		ui.setOnline(records.online);
		ui.switches(sound.music, sound.effects);
		view.onImpact = (s) => sound.impact(s);
		view.onThunder = () => sound.thunder();
		const motion = matchMedia("(prefers-reduced-motion: reduce)");
		view.calm = motion.matches;
		motion.addEventListener("change", () => {
			view.calm = motion.matches;
		});
		this.listen();
		this.home();
		requestAnimationFrame((t) => {
			this.last = t;
			this.frame(t);
		});
	}

	private listen() {
		const { ui, sound, records } = this;
		ui.on = {
			play: () => this.play(),
			again: () => this.play(),
			home: () => this.home(),
			pause: () => this.pause(),
			resume: () => this.resume(),
			music: () => this.toggle("music"),
			effects: () => this.toggle("effects"),
			click: () => sound.click(),
			tick: () => sound.tick(this.last / 40),
			board: async () => {
				ui.table(undefined);
				ui.table(await records.table());
			},
			forget: () => {
				records.forget();
				ui.best(0);
			},
			sign: async (initials, dino) => {
				const entries = await records.submit(initials, this.world.score, dino);
				ui.table(entries);
			},
			cheat: (what) => this.cheat(what),
		};

		addEventListener("resize", () => this.fit());
		// Browsers only allow sound after a tap or key
		for (const type of ["pointerdown", "keydown"])
			addEventListener(type, () => sound.wake(), { capture: true });
		addEventListener("pointerdown", (e) => {
			if (e.button || (e.target as Element).closest("button, a, input, dialog"))
				return;
			if (this.act === "play") this.world.jump();
		});
		addEventListener("contextmenu", (e) => {
			if (this.act === "play") e.preventDefault();
		});
		addEventListener("keydown", (e) => this.key(e));
		document.addEventListener("visibilitychange", () => {
			if (document.hidden) {
				this.pause();
				sound.sleep();
			} else sound.wake();
		});
	}

	private key(e: KeyboardEvent) {
		if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
		const { ui, act } = this;
		if (ui.busy || e.target instanceof HTMLInputElement) return;
		if (e.key.length === 1) {
			this.typed = (this.typed + e.key.toLowerCase()).slice(-5);
			if (this.typed === "debug") {
				this.typed = "";
				if (act === "play") this.pause();
				ui.open("debug");
				return;
			}
		}
		const go = e.code === "Space" || e.code === "ArrowUp" || e.code === "Enter";
		if (go && e.target instanceof HTMLButtonElement && act !== "play") return;
		if (go && e.target instanceof HTMLAnchorElement) return;
		if (go) {
			e.preventDefault();
			if (act === "play") this.world.jump();
			else if (act === "title") this.play();
			else if (act === "paused") this.resume();
			// Don't let the tap that lost the game start the next one
			else if (act === "over" && !ui.signing && this.last - this.endedAt > 900)
				this.play();
		} else if (e.code === "KeyP" || e.code === "Escape") {
			if (act === "play") this.pause();
			else if (act === "paused") this.resume();
		} else if (e.code === "KeyR" && act !== "title" && act !== "launch")
			this.home();
	}

	private toggle(which: "music" | "effects") {
		this.sound.toggle(which);
		this.ui.switches(this.sound.music, this.sound.effects);
	}

	private set(act: Act) {
		this.act = act;
		this.ui.act(act);
	}
	private fit() {
		this.view.resize();
		this.world.edge = this.view.edge;
	}

	// ------------------------------------------------------------------- acts

	private fresh() {
		this.world = new World();
		this.world.edge = this.view.edge;
		this.world.emit = (e) => this.react(e);
		this.acc = 0;
		this.cheated = false;
		this.best = this.records.best;
		this.view.reset();
		this.ui.clear();
	}

	private home() {
		this.fresh();
		this.ui.best(this.best);
		this.view.show("title");
		this.sound.scene("title");
		this.set("title");
	}

	private play() {
		if (this.act === "title") {
			// Swoop round from the chase, then off we go
			this.launch = LAUNCH;
			this.view.show("launch", 1.5);
			this.sound.roar(1.3);
			this.set("launch");
		} else {
			this.fresh();
			this.view.show("play");
			this.begin();
		}
	}
	private begin() {
		this.set("play");
		this.sound.scene("play");
		this.world.start();
	}

	private pause() {
		if (this.act === "play") this.set("paused");
	}
	private resume() {
		if (this.act !== "paused") return;
		this.set("play");
		this.acc = 0;
	}

	private async over() {
		const { world, records, ui } = this;
		this.endedAt = this.last;
		this.view.show("over", "glide");
		this.sound.scene("over");
		this.set("over");
		const counted = !this.cheated;
		const fresh = counted && records.record(world.score);
		ui.best(records.best);
		ui.gameOver(world, records.best, fresh, counted);
		if (!counted || !records.online) return;
		records.countPlay();
		if (!fresh) return;
		await records.table();
		if (
			this.world === world &&
			this.act === "over" &&
			records.qualifies(world.score)
		)
			ui.askInitials(records.initials, records.dino);
	}

	private react(e: GameEvent) {
		const { view, ui, world } = this;
		view.handle(e, world);
		this.sound.handle(e, world);
		const at = (dy = 0) => view.project(world.cx + 60, world.cy - 40 + dy);
		switch (e.type) {
			case "score": {
				const { x, y } = at();
				ui.float(
					x + Math.random() * 36,
					y - Math.random() * 26,
					`+${e.gained}`,
					e.stage?.color ?? "#fff1d0",
				);
				break;
			}
			case "heal": {
				const { x, y } = at(-50);
				ui.float(x, y, "Healed!", "#ff7aa0");
				break;
			}
			case "message":
				ui.shout(e.text);
				break;
			case "gameover":
				this.over();
				break;
		}
	}

	private cheat(what: string) {
		const w = this.world;
		if (this.act === "title") this.play();
		else if (this.act === "over") return;
		if (this.launch > 0) {
			this.launch = 0;
			this.view.show("play", "glide");
			this.begin();
		}
		this.resume();
		this.cheated = true;
		const dino = DINOS.findIndex((d) => d.id === what);
		if (dino >= 0) {
			w.level = dino;
			this.view.handle({ type: "evolve", level: dino }, w);
		} else if (what === "HEAL") {
			w.hearts = 1;
			w.heal();
		} else if (what === "METEOR") w.triggerShower();
		else if (what === "BIG_ONE") w.triggerShower(true);
		else if (what === "CONSTELLATION") w.triggerStars();
		else w.collect(what as PickupKind);
	}

	// ------------------------------------------------------------------ frame

	private frame = (now: number) => {
		requestAnimationFrame(this.frame);
		const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
		this.last = now;
		const { world, ui } = this;
		if (this.act === "launch") {
			this.launch -= dt;
			if (this.launch <= 0) {
				this.view.show("play", "glide");
				this.begin();
			}
		}
		if (this.act === "play") {
			this.acc += dt;
			while (this.acc >= STEP && this.act === "play") {
				world.step();
				this.acc -= STEP;
			}
		}
		const paused = this.act === "paused" || (ui.busy && this.act !== "title");
		this.view.draw(world, dt, this.acc, paused);
		if (this.act === "play") ui.update(world, this.best);
		this.sound.update(world, paused);
	};

	/** For poking at from the console and from tests. */
	get inside() {
		return { world: this.world, view: this.view, act: this.act };
	}
}

const game = new Game();
if (import.meta.env.DEV) Object.assign(window, { game, RULES });
game.load().catch((error) => {
	console.error(error);
	const p = document.querySelector("#loading p");
	if (p)
		p.innerHTML =
			'This device can’t run the new game.<br><a href="./classic.html">Play the classic instead</a>';
});
