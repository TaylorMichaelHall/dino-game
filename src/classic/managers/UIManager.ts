import { CONFIG } from "../config/Constants";
import { DINOS } from "../config/DinoConfig";
import { ELEMENTAL_KEYS, ELEMENTALS } from "../config/ElementalConfig";
import type {
	ActivePowerupTimer,
	ComboStage,
	DinoConfig,
	IGame,
	LeaderboardEntry,
	UIElements,
} from "../types";
import { spritePath } from "../utils/helpers";

const IAN_SECRET_UNLOCK_TAPS = 10;

// The timer bar eases between updates (see .powerup-timer-fill), so it only
// needs a new target once it has moved this far.
const TIMER_FILL_STEP = 0.01;

interface PowerupTimerView {
	item: HTMLElement;
	fill: HTMLElement;
	seconds: HTMLElement;
	shownProgress: number;
	shownSeconds: string;
	shownColor: string;
}

/**
 * UIManager
 * Handles all DOM transformations and UI-related state updates.
 */
export class UIManager {
	game: IGame;
	container: HTMLElement;
	elements: UIElements;
	initialCharInputs: NodeListOf<HTMLInputElement> | undefined;
	dinoPickerIndex = 0;
	lastBorderTime: number = 0;
	ianSecretCount = 0;
	private powerupTimerViews = new Map<string, PowerupTimerView>();
	private powerupTimerOrder = "";
	private evolution = document.querySelector<HTMLProgressElement>(
		"#evolution-progress",
	);

	constructor(game: IGame) {
		this.game = game;
		const container = document.getElementById("game-container");
		if (!container) throw new Error("Game container not found");
		this.container = container;

		// Helper to get element by ID and group them
		const get = (id: string) => document.getElementById(id);

		this.elements = {
			start: get("start-screen"),
			gameOver: get("game-over-screen"),
			hud: get("hud"),
			score: get("score"),
			finalScore: get("final-score"),
			highScore: get("high-score"),
			startHighScore: get("start-high-score"),
			gameplayHighScore: get("gameplay-high-score"),
			highScoreBadge: get("high-score-new-tag"),
			hearts: get("hearts"),
			overlay: get("message-overlay"),
			overlayText: get("message-text"),
			pause: get("pause-screen"),
			startBtn: get("start-btn"),
			resumeBtn: get("resume-btn"),
			powerupTimer: get("powerup-timer"),
			musicToggle: get("music-toggle"),
			sfxToggle: get("sfx-toggle"),
			pauseBtn: get("pause-btn"),
			jumpBtn: get("jump-btn"),
			restartBtn: get("restart-btn"),
			resetHighScoreBtn: get("reset-high-score-btn"),
			debugMenu: get("debug-menu"),
			debugDinoList: get("debug-dino-list"),
			closeDebugBtn: get("close-debug-btn"),
			gameStatsList: get("game-stats-list"),
			comboContainer: get("combo-container"),
			comboText: get("combo-text"),
			comboLabel: get("combo-label"),
			helpBtn: get("help-btn"),
			helpScreen: get("help-screen"),
			closeHelpBtnTop: get("close-help-btn-top"),
			helpContent: document.querySelector(".help-content") as HTMLElement,
			gameOverStats: get("game-over-stats"),
			gameOverActions: get("game-over-actions"),
			leaderboardScreen: get("leaderboard-screen"),
			leaderboardList: get("leaderboard-list"),
			closeLeaderboardBtn: get("close-leaderboard-btn"),
			initialsInput: get("initials-input"),
			dinoPicker: get("dino-picker"),
			dinoPickerImg: document.getElementById(
				"dino-picker-img",
			) as HTMLImageElement | null,
			leaderboardBtn: get("leaderboard-btn"),
			ianSecret: get("ian-secret"),
			gameWrapper: get("game-wrapper"),
		};

		this.initialCharInputs = this.elements.initialsInput?.querySelectorAll(
			".initial-char",
		) as NodeListOf<HTMLInputElement> | undefined;

		this.bindMobileEvents();
		this.bindSecretEvents();
	}

	private bindSecretEvents() {
		this.elements.ianSecret?.addEventListener("click", () => {
			this.ianSecretCount++;
			if (this.ianSecretCount >= IAN_SECRET_UNLOCK_TAPS) {
				this.game.togglePremium();
				this.ianSecretCount = 0;
			}
		});
	}

	private bindMobileEvents() {
		const { closeHelpBtnTop, closeLeaderboardBtn, leaderboardScreen } =
			this.elements;

		if (closeHelpBtnTop) {
			closeHelpBtnTop.onclick = () => this.toggleHelp(false);
		}

		if (closeLeaderboardBtn) {
			closeLeaderboardBtn.onclick = () => this.toggleLeaderboard(false);
		}

		// Close leaderboard on backdrop click
		if (leaderboardScreen) {
			leaderboardScreen.onclick = (e) => {
				if (e.target === leaderboardScreen) this.toggleLeaderboard(false);
			};
		}

		// Dino picker: cycle through dinos on tap
		this.elements.dinoPicker?.addEventListener("click", (e) => {
			e.stopPropagation();
			this.dinoPickerIndex = (this.dinoPickerIndex + 1) % DINOS.length;
			this.updateDinoPickerImg();
		});

		// Auto-advance initials inputs
		this.initialCharInputs?.forEach((input, index) => {
			input.addEventListener("input", () => {
				input.value = input.value.toUpperCase().replace(/[^A-Z]/g, "");
				if (
					input.value &&
					this.initialCharInputs &&
					index < this.initialCharInputs.length - 1
				) {
					this.initialCharInputs[index + 1].focus();
				}
			});
			input.addEventListener("keydown", (e) => {
				if (
					e.key === "Backspace" &&
					!input.value &&
					index > 0 &&
					this.initialCharInputs
				) {
					this.initialCharInputs[index - 1].focus();
				}
			});
		});
	}

	setScreen(state: string) {
		this.elements.gameWrapper?.setAttribute("data-state", state);
		const { start, gameOver, hud, pause, gameStatsList } = this.elements;
		start?.classList.toggle("hidden", state !== "START");
		gameOver?.classList.toggle("hidden", state !== "GAME_OVER");
		hud?.classList.toggle("hidden", state !== "PLAYING");
		pause?.classList.toggle("hidden", state !== "PAUSED");

		// Reset game over pages to initial state
		this.elements.gameOverStats?.classList.remove("hidden");
		this.elements.gameOverActions?.classList.add("hidden");

		if (state === "GAME_OVER") {
			this.showStatsAnimation(this.game.stats, this.game.scoring.maxCombo);
		} else {
			if (gameStatsList) {
				gameStatsList.classList.add("hidden");
				gameStatsList.innerHTML = "";
			}
			this.showInitialsInput(false);
			this.initialCharInputs?.forEach((i) => {
				i.value = "";
			});
		}

		// Ensure combo container is hidden when not playing
		this.elements.comboContainer?.classList.toggle(
			"hidden",
			state !== "PLAYING" || this.game.scoring.combo < 2,
		);
	}

	updateBorderEffect(hitFlash: boolean, color: string) {
		const currentColor = hitFlash ? "#ffffff" : color;
		const flicker = 8 + Math.random() * 8;

		this.container.style.setProperty("--glow-color", currentColor);
		this.container.style.setProperty("--glow-blur", `${flicker}px`);
		this.container.style.setProperty("--border-core", "#ffffff");
	}

	toggleDebugMenu(show: boolean) {
		this.elements.debugMenu?.classList.toggle("hidden", !show);
	}

	toggleHelp(show: boolean) {
		this.elements.helpScreen?.classList.toggle("hidden", !show);
		if (this.elements.start) {
			this.elements.start.style.pointerEvents = show ? "none" : "auto";
		}
	}

	isHelpOpen(): boolean {
		return !this.elements.helpScreen?.classList.contains("hidden");
	}

	populateDebugDinoList(
		dinos: DinoConfig[],
		currentLevel: number,
		onSelect: (index: number) => void,
	) {
		if (!this.elements.debugDinoList) return;
		this.elements.debugDinoList.innerHTML = "";
		dinos.forEach((dino, index) => {
			const btn = document.createElement("button");
			btn.className = `debug-btn ${index === currentLevel ? "active" : ""}`;
			btn.innerText = dino.name;
			btn.onclick = () => onSelect(index);
			this.elements.debugDinoList?.appendChild(btn);
		});
	}

	updateHUD(score: number, hearts: number, highScore: number) {
		if (this.evolution) {
			this.evolution.max = CONFIG.EVO_THRESHOLD;
			this.evolution.value = score % CONFIG.EVO_THRESHOLD;
			this.evolution.title = `${CONFIG.EVO_THRESHOLD - this.evolution.value} points to evolve`;
		}
		if (this.elements.hearts)
			this.elements.hearts.innerText = "♥".repeat(hearts);
		if (this.elements.score) {
			this.elements.score.innerText = score.toString();
			// Pop effect
			this.elements.score.classList.remove("score-pop");
			void this.elements.score.offsetWidth; // Trigger reflow
			this.elements.score.classList.add("score-pop");
		}

		const isNewHigh = score > highScore;
		const displayedHighScore = isNewHigh ? score : highScore;

		if (this.elements.gameplayHighScore)
			this.elements.gameplayHighScore.innerText = displayedHighScore.toString();
		if (this.elements.highScore)
			this.elements.highScore.innerText = highScore.toString();
		if (this.elements.startHighScore)
			this.elements.startHighScore.innerText = highScore.toString();
		if (this.elements.finalScore)
			this.elements.finalScore.innerText = score.toString();

		if (this.elements.highScoreBadge) {
			this.elements.highScoreBadge.classList.toggle(
				"hidden",
				!isNewHigh || score === 0,
			);
		}
	}

	updatePowerupTimers(timers: ActivePowerupTimer[]) {
		const stack = this.elements.powerupTimer;
		if (!stack) return;

		// Called every frame: only touch layout when the set or order changes.
		const order = timers.map((timer) => timer.id).join(",");
		if (order !== this.powerupTimerOrder) {
			this.powerupTimerOrder = order;
			this.arrangePowerupTimers(stack, timers);
		}

		for (const timer of timers) {
			const view = this.powerupTimerViews.get(timer.id);
			if (!view) continue;

			const progress =
				timer.duration > 0
					? Math.max(0, Math.min(1, timer.timeLeft / timer.duration))
					: 0;
			if (Math.abs(progress - view.shownProgress) >= TIMER_FILL_STEP) {
				view.shownProgress = progress;
				view.fill.style.transform = `scaleX(${progress})`;
			}

			const seconds = Math.ceil(timer.timeLeft).toString();
			if (view.shownSeconds !== seconds) {
				view.shownSeconds = seconds;
				view.seconds.textContent = seconds;
			}
			if (view.shownColor !== timer.color) {
				view.shownColor = timer.color;
				view.item.style.setProperty("--timer-color", timer.color);
			}
			if (view.item.title !== timer.label) view.item.title = timer.label;
		}
	}

	private arrangePowerupTimers(
		stack: HTMLElement,
		timers: ActivePowerupTimer[],
	) {
		stack.classList.toggle("hidden", timers.length === 0);

		const previousPositions = new Map<string, DOMRect>();
		const activeIds = new Set(timers.map((timer) => timer.id));
		for (const [id, view] of this.powerupTimerViews) {
			if (activeIds.has(id)) {
				previousPositions.set(id, view.item.getBoundingClientRect());
			} else {
				view.item.remove();
				this.powerupTimerViews.delete(id);
			}
		}

		for (const timer of timers) {
			let view = this.powerupTimerViews.get(timer.id);
			if (!view) {
				view = this.createPowerupTimerView(timer);
				this.powerupTimerViews.set(timer.id, view);
			}
			stack.appendChild(view.item);
		}

		for (const [id, previous] of previousPositions) {
			const item = this.powerupTimerViews.get(id)?.item;
			if (!item) continue;

			const current = item.getBoundingClientRect();
			const deltaY = previous.top - current.top;
			if (Math.abs(deltaY) < 1) continue;

			item.animate(
				[
					{ transform: `translateY(${deltaY}px)` },
					{ transform: "translateY(0)" },
				],
				{ duration: 240, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
			);
		}
	}

	private createPowerupTimerView(timer: ActivePowerupTimer): PowerupTimerView {
		const item = document.createElement("div");
		item.className = "powerup-timer-item";
		item.dataset.timerId = timer.id;

		const icon = document.createElement("span");
		icon.className = "powerup-timer-icon";
		icon.textContent = timer.icon;

		const track = document.createElement("span");
		track.className = "powerup-timer-track";

		const fill = document.createElement("span");
		fill.className = "powerup-timer-fill";
		track.appendChild(fill);

		const seconds = document.createElement("span");
		seconds.className = "powerup-timer-seconds";

		item.append(icon, track, seconds);
		return {
			item,
			fill,
			seconds,
			// Out of range so the first update always sets the bar (NaN never would).
			shownProgress: -1,
			shownSeconds: "",
			shownColor: "",
		};
	}

	updateCombo(combo: number, stage?: ComboStage, multiplier?: number) {
		const { comboContainer, comboText, comboLabel } = this.elements;

		if (combo > 1) {
			comboContainer?.classList.remove("hidden");
			const multText = multiplier && multiplier > 1 ? ` (${multiplier}x)` : "";
			if (comboText) {
				comboText.innerText = combo + multText;

				// Pop effect
				comboText.classList.remove("combo-pop");
				void comboText.offsetWidth; // Trigger reflow
				comboText.classList.add("combo-pop");

				// Stage styling
				if (comboContainer) {
					// Remove any existing stage classes
					CONFIG.COMBO_STAGES.forEach((s) => {
						comboContainer.classList.remove(s.class);
					});
					if (stage) {
						comboContainer.classList.add(stage.class);
						if (comboLabel) comboLabel.innerText = stage.name;
					} else {
						if (comboLabel) comboLabel.innerText = "Combo";
					}
				}
			}
		} else {
			if (comboContainer) comboContainer.classList.add("hidden");
			if (comboText) comboText.innerText = "0";
			if (comboLabel) comboLabel.innerText = "Combo";
		}
	}

	updateAudioButtons(musicEnabled: boolean, sfxEnabled: boolean) {
		if (this.elements.musicToggle) {
			this.elements.musicToggle.title = `Music: ${musicEnabled ? "On" : "Off"}`;
			this.elements.musicToggle.setAttribute(
				"aria-pressed",
				String(musicEnabled),
			);
			this.elements.musicToggle.classList.toggle("off", !musicEnabled);
		}
		if (this.elements.sfxToggle) {
			this.elements.sfxToggle.title = `SFX: ${sfxEnabled ? "On" : "Off"}`;
			this.elements.sfxToggle.setAttribute("aria-pressed", String(sfxEnabled));
			this.elements.sfxToggle.classList.toggle("off", !sfxEnabled);
		}
	}

	showMessage(text: string) {
		if (this.elements.overlayText) this.elements.overlayText.innerText = text;
		if (this.elements.overlay) {
			this.elements.overlay.classList.remove("hidden");

			// Trigger reflow for animation reset
			this.elements.overlay.style.animation = "none";
			this.elements.overlay.offsetHeight;
			this.elements.overlay.style.animation = "";
		}
	}

	setTheme(themeIndex: number) {
		CONFIG.THEMES.forEach((theme) => {
			this.container.classList.remove(theme);
		});
		const theme = CONFIG.THEMES[themeIndex];
		if (theme) this.container.classList.add(theme);
	}

	showGameOverActions() {
		this.elements.gameOverStats?.classList.add("hidden");
		this.elements.gameOverActions?.classList.remove("hidden");
		if (!this.elements.initialsInput?.classList.contains("hidden")) {
			setTimeout(() => this.initialCharInputs?.[0]?.focus(), 100);
		}
	}

	private updateDinoPickerImg() {
		if (this.elements.dinoPickerImg) {
			this.elements.dinoPickerImg.src = spritePath(
				DINOS[this.dinoPickerIndex].sprite,
			);
		}
	}

	getSelectedDino(): string {
		return DINOS[this.dinoPickerIndex].id;
	}

	showInitialsInput(show: boolean) {
		this.elements.initialsInput?.classList.toggle("hidden", !show);
		if (this.elements.restartBtn) {
			this.elements.restartBtn.textContent = show ? "Submit" : "Try Again";
		}
		if (show) {
			const saved = this.game.leaderboard.getSavedInitials();
			this.initialCharInputs?.forEach((input, i) => {
				input.value = saved[i] || "";
			});
			// Set dino picker to saved dino
			const savedDino = this.game.leaderboard.getSavedDino();
			this.dinoPickerIndex = Math.max(
				0,
				DINOS.findIndex((d) => d.id === savedDino),
			);
			this.updateDinoPickerImg();
		}
	}

	isInitialsInputVisible(): boolean {
		return !this.elements.initialsInput?.classList.contains("hidden");
	}

	getInitials(): string {
		if (!this.initialCharInputs) return "";
		return Array.from(this.initialCharInputs)
			.map((i) => i.value.toUpperCase())
			.join("");
	}

	showLeaderboard(entries: LeaderboardEntry[]) {
		const list = this.elements.leaderboardList;
		if (!list) return;
		list.innerHTML = "";

		if (entries.length === 0) {
			const empty = document.createElement("p");
			empty.className = "leaderboard-empty";
			empty.textContent = "No scores yet. Be the first!";
			list.appendChild(empty);
		} else {
			for (let i = 0; i < entries.length; i++) {
				const entry = entries[i];
				const row = document.createElement("div");
				row.className = "leaderboard-row";
				if (i < 3) row.classList.add(`leaderboard-rank-${i + 1}`);
				if (entry.glow) row.classList.add("leaderboard-glow");

				const rank = document.createElement("span");
				rank.className = "leaderboard-rank";
				rank.textContent = `${i + 1}`;
				row.appendChild(rank);

				if (entry.dino) {
					const dinoConfig = DINOS.find((d) => d.id === entry.dino);
					if (dinoConfig) {
						const dinoImg = document.createElement("img");
						dinoImg.className = "leaderboard-dino";
						dinoImg.src = spritePath(dinoConfig.sprite);
						row.appendChild(dinoImg);
					}
				}

				const initials = document.createElement("span");
				initials.className = "leaderboard-initials";
				initials.textContent = entry.initials;

				const score = document.createElement("span");
				score.className = "leaderboard-score";
				score.textContent = entry.score.toString();

				row.appendChild(initials);
				row.appendChild(score);
				list.appendChild(row);
			}
		}

		this.toggleLeaderboard(true);
	}

	toggleLeaderboard(show: boolean) {
		this.elements.leaderboardScreen?.classList.toggle("hidden", !show);
	}

	isLeaderboardOpen(): boolean {
		return !this.elements.leaderboardScreen?.classList.contains("hidden");
	}

	clearBorderEffect() {
		this.container.style.removeProperty("--glow-color");
		this.container.style.removeProperty("--glow-blur");
		this.container.style.removeProperty("--border-core");
	}

	async showStatsAnimation(
		stats: { dinos: Record<string, number>; powerups: Record<string, number> },
		maxCombo: number,
	) {
		const list = this.elements.gameStatsList;
		if (!list) return;
		list.innerHTML = "";
		list.classList.remove("hidden");
		interface StatItem {
			name: string;
			count: number;
			sprite?: string;
			icon?: string;
			isImg?: boolean;
		}
		const items: StatItem[] = [];

		DINOS.forEach((dino) => {
			const count = stats.dinos[dino.id] || 0;
			if (count > 0) {
				items.push({
					name: dino.name,
					count: count,
					sprite: dino.sprite,
				});
			}
		});

		if (stats.powerups.BONE && stats.powerups.BONE > 0) {
			items.push({ name: "Bones", count: stats.powerups.BONE, icon: "🦴" });
		}
		if (stats.powerups.DIAMOND && stats.powerups.DIAMOND > 0) {
			items.push({
				name: "Diamonds",
				count: stats.powerups.DIAMOND,
				icon: "💎",
			});
		}
		if (stats.powerups.EMERALD && stats.powerups.EMERALD > 0) {
			items.push({
				name: "Emeralds",
				count: stats.powerups.EMERALD,
				icon: "emerald.webp",
				isImg: true,
			});
		}
		if (stats.powerups.ROBOT && stats.powerups.ROBOT > 0) {
			items.push({
				name: "Robo Dinos",
				count: stats.powerups.ROBOT,
				icon: "🔩",
			});
		}
		if (stats.powerups.MAGNET && stats.powerups.MAGNET > 0) {
			items.push({
				name: "Magnets",
				count: stats.powerups.MAGNET,
				icon: "🧲",
			});
		}
		if (stats.powerups.QUETZAL && stats.powerups.QUETZAL > 0) {
			items.push({
				name: "Quetz Rides",
				count: stats.powerups.QUETZAL,
				icon: "feather.webp",
				isImg: true,
			});
		}
		if (stats.powerups.GRAVITY_FLIP && stats.powerups.GRAVITY_FLIP > 0) {
			items.push({
				name: "Gravity Flips",
				count: stats.powerups.GRAVITY_FLIP,
				icon: "🙃",
			});
		}
		if (stats.powerups.DIRECTION_FLIP && stats.powerups.DIRECTION_FLIP > 0) {
			items.push({
				name: "Direction Flips",
				count: stats.powerups.DIRECTION_FLIP,
				icon: "🔄",
			});
		}
		for (const key of ELEMENTAL_KEYS) {
			const count = stats.powerups[key];
			if (count && count > 0) {
				const e = ELEMENTALS[key];
				items.push({ name: e.statsLabel, count, icon: e.statsIcon });
			}
		}
		if (stats.powerups.COIN && stats.powerups.COIN > 0) {
			items.push({
				name: "Coins",
				count: stats.powerups.COIN,
				icon: "coin.webp",
				isImg: true,
			});
		}

		// Max Combo (Flame) - Show last
		if (maxCombo > 1) {
			items.push({ name: "Max Combo", count: maxCombo, icon: "🔥" });
		}

		for (const item of items) {
			await this.animateStatItem(item);
		}

		// Append → as the last item in the stats row
		const nextBtn = document.createElement("button");
		nextBtn.className = "stat-item stat-next-btn";
		nextBtn.type = "button";
		nextBtn.innerHTML =
			'<span class="stat-next-text">Continue</span><span class="stat-next-arrow">&rarr;</span>';
		nextBtn.onclick = () => this.showGameOverActions();
		list.appendChild(nextBtn);
		nextBtn.scrollIntoView({
			behavior: "smooth",
			block: "nearest",
			inline: "center",
		});
	}

	async animateStatItem(item: {
		name: string;
		count: number;
		sprite?: string;
		icon?: string;
		isImg?: boolean;
	}) {
		const list = this.elements.gameStatsList;
		if (!list) return;
		const itemEl = document.createElement("div");
		itemEl.className = "stat-item";

		const iconWrap = document.createElement("div");
		iconWrap.className = "stat-info";

		if (item.sprite) {
			const img = document.createElement("img");
			img.src = spritePath(item.sprite);
			img.className = "stat-img";
			img.alt = item.name;
			iconWrap.appendChild(img);
		} else if (item.isImg && item.icon) {
			const img = document.createElement("img");
			img.src = spritePath(item.icon);
			img.className = "stat-img";
			img.alt = item.name;
			iconWrap.appendChild(img);
		} else {
			const icon = document.createElement("span");
			icon.className = "stat-icon";
			icon.textContent = item.icon || "";
			iconWrap.appendChild(icon);
		}

		const countEl = document.createElement("span");
		countEl.className = "stat-count";
		countEl.textContent = "0";

		const labelEl = document.createElement("span");
		labelEl.className = "stat-label";
		labelEl.textContent = item.name;

		itemEl.appendChild(iconWrap);
		itemEl.appendChild(countEl);
		itemEl.appendChild(labelEl);
		list.appendChild(itemEl);
		itemEl.scrollIntoView({
			behavior: "smooth",
			block: "nearest",
			inline: "center",
		});

		const targetCount = item.count;
		let currentCount = 0;

		// Dynamic speed based on target count
		let delay = 60;
		let step = 1;

		if (targetCount > 30) delay = 30;
		if (targetCount > 100) {
			delay = 15;
			step = Math.ceil(targetCount / 60); // Aim for ~60 visual steps
		}

		// Sound and count up
		while (currentCount < targetCount) {
			currentCount = Math.min(targetCount, currentCount + step);
			countEl.innerText = currentCount.toString();
			this.game.audio.playPoint();

			// Small pop on each tick
			itemEl.style.transform = "scale(1.08)";
			setTimeout(() => {
				itemEl.style.transform = "scale(1)";
			}, 30);

			await new Promise((r) => setTimeout(r, delay));
		}

		itemEl.classList.add("stat-complete");
		await new Promise((r) => setTimeout(r, 150));
	}

	togglePremium() {
		const wrapper = this.elements.gameWrapper;
		if (!wrapper) return;
		const active = !wrapper.classList.contains("premium-mode");
		wrapper.classList.toggle("premium-mode", active);
		this.showMessage(`PREMIUM MODE ${active ? "ACTIVATED" : "DEACTIVATED"}`);
	}
}
