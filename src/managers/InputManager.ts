import { GAME_STATE } from "../config/Constants";
import type { IGame, IInputManager } from "../types";
import { storage } from "../utils/storage";

/**
 * InputManager
 * Handles keyboard, mouse, touch events and UI button bindings.
 */
export class InputManager implements IInputManager {
	game: IGame;
	debugSequence: string;

	constructor(game: IGame) {
		this.game = game;
		this.debugSequence = "";
		this.init();
	}

	init() {
		this.initInputListeners();
	}

	bindUIEvents() {
		const ui = this.game.ui.elements;

		document
			.getElementById("home-btn")
			?.addEventListener("click", () => this.game.resetGame());
		if (ui.leaderboardBtn)
			ui.leaderboardBtn.hidden = !this.game.leaderboard.isAvailable();
		ui.startBtn?.addEventListener("click", (e: MouseEvent) => {
			e.stopPropagation();
			if (this.game.state === GAME_STATE.START) this.game.startGame();
		});

		ui.restartBtn?.addEventListener("click", async (e: MouseEvent) => {
			e.stopPropagation();
			if (this.game.state !== GAME_STATE.GAME_OVER) return;
			// Submit initials if the input is showing
			if (this.game.ui.isInitialsInputVisible()) {
				const initials = this.game.ui.getInitials();
				if (initials.length === 3) {
					await this.game.submitLeaderboardScore(initials);
				}
			}
			this.game.resetGame();
		});

		ui.resetHighScoreBtn?.addEventListener("click", (e: MouseEvent) => {
			e.stopPropagation();
			if (confirm("Reset High Score?")) {
				this.game.scoring.highScore = 0;
				storage.removeItem("jurassicEscapeHighScore");
				this.game.updateUI();
			}
		});

		ui.resumeBtn?.addEventListener("click", (e: MouseEvent) => {
			e.stopPropagation();
			if (this.game.state === GAME_STATE.PAUSED) this.game.togglePause();
		});

		ui.musicToggle?.addEventListener("click", (e: MouseEvent) => {
			e.stopPropagation();
			this.game.toggleMusic();
		});

		ui.sfxToggle?.addEventListener("click", (e: MouseEvent) => {
			e.stopPropagation();
			this.game.toggleSfx();
		});

		ui.pauseBtn?.addEventListener("click", (e: MouseEvent) => {
			e.stopPropagation();
			if (this.game.state === GAME_STATE.PLAYING) this.game.togglePause();
		});

		ui.jumpBtn?.addEventListener("click", (e: MouseEvent) => {
			e.stopPropagation();
			this.game.handleInput();
		});
		ui.jumpBtn?.addEventListener("pointerdown", () => {
			ui.jumpBtn?.classList.add("is-pressed");
		});
		ui.jumpBtn?.addEventListener("pointerup", () => {
			ui.jumpBtn?.classList.remove("is-pressed");
		});
		ui.jumpBtn?.addEventListener("pointercancel", () => {
			ui.jumpBtn?.classList.remove("is-pressed");
		});
		ui.jumpBtn?.addEventListener("pointerleave", () => {
			ui.jumpBtn?.classList.remove("is-pressed");
		});

		ui.closeDebugBtn?.addEventListener("click", (e: MouseEvent) => {
			e.stopPropagation();
			this.game.toggleDebugMenu(false);
		});

		ui.helpBtn?.addEventListener("click", (e: MouseEvent) => {
			e.stopPropagation();
			this.game.ui.toggleHelp(true);
		});

		document.querySelectorAll(".debug-btn[data-powerup]").forEach((btn) => {
			btn.addEventListener("click", (e) => {
				e.stopPropagation();
				const powerup = (btn as HTMLElement).dataset.powerup;
				if (powerup) this.game.debugGivePowerup(powerup);
			});
		});

		// Leaderboard button
		ui.leaderboardBtn?.addEventListener("click", async (e: MouseEvent) => {
			e.stopPropagation();
			if (this.game.leaderboard.isAvailable()) {
				const entries = await this.game.leaderboard.fetchLeaderboard();
				this.game.ui.showLeaderboard(entries);
			}
		});
	}

	initInputListeners() {
		window.addEventListener("keydown", (e: KeyboardEvent) => {
			if (e.repeat && this.game.state === GAME_STATE.START) return;
			if (this.game.ui.isHelpOpen()) return;
			if (
				e.code === "Space" &&
				e.target instanceof HTMLButtonElement &&
				this.game.state !== GAME_STATE.PLAYING
			)
				return;
			// Don't handle game keys while entering initials or viewing leaderboard
			if (this.game.ui.isInitialsInputVisible()) return;
			if (this.game.ui.isLeaderboardOpen()) return;

			if (e.code === "Space") this.game.handleInput();
			if (e.key.toLowerCase() === "r") this.game.resetGame();
			if (e.key.toLowerCase() === "p") this.game.togglePause();

			// Debug sequence tracking
			this.debugSequence += e.key.toLowerCase();
			if (this.debugSequence.includes("debug")) {
				this.game.toggleDebugMenu();
				this.debugSequence = "";
			} else if (this.debugSequence.length > 10) {
				this.debugSequence = this.debugSequence.slice(-5);
			}
		});

		window.addEventListener("mousedown", (e: MouseEvent) => {
			if (this.game.state !== GAME_STATE.PLAYING) return;
			if ((e.target as HTMLElement).closest("button")) return;
			if ((e.target as HTMLElement).closest("input")) return;
			if (this.game.ui.isHelpOpen()) return;
			if (this.game.ui.isLeaderboardOpen()) return;
			if (this.game.ui.isInitialsInputVisible()) return;
			this.game.handleInput();
		});

		window.addEventListener(
			"touchstart",
			(e: TouchEvent) => {
				if (this.game.state !== GAME_STATE.PLAYING) return;
				const target = e.target as HTMLElement;
				if (this.game.ui.isHelpOpen()) return;
				if (this.game.ui.isLeaderboardOpen()) return;
				if (this.game.ui.isInitialsInputVisible()) return;
				if (target.closest("input")) return;
				if (target.closest("#game-container") && !target.closest("button")) {
					this.game.handleInput();
					if (this.game.state === GAME_STATE.PLAYING) e.preventDefault();
				}
			},
			{ passive: false },
		);

		document.addEventListener("visibilitychange", () => {
			if (document.hidden && this.game.state === GAME_STATE.PLAYING) {
				this.game.togglePause();
			}
		});
	}
}
