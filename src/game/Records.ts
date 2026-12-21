import { storage } from "./storage";

const GAME = "jurassic_escape_3d";
const BEST = "jurassicEscape3dHighScore";
const CLASSIC_BEST = "jurassicEscapeHighScore";
const PLAYER = "jurassicEscapePlayerId";
const INITIALS = "jurassicEscapeInitials";
const DINO = "jurassicEscapeDino";
const PLACES = 20;

export interface Entry {
	initials: string;
	score: number;
	dino?: string;
	glow?: boolean;
}

/** Best score and leaderboard. The classic game keeps its own of each. */
export class Records {
	private url: string | undefined = import.meta.env.VITE_LEADERBOARD_URL;
	private entries: Entry[] = [];
	private loaded = false;
	private player: string;

	constructor() {
		let id = storage.get(PLAYER);
		if (!id) {
			// The classic drops scores from before its leaderboard existed when it
			// makes the player's id. We might get there first, so do the same.
			storage.remove(CLASSIC_BEST);
			id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
			storage.set(PLAYER, id);
		}
		this.player = id;
	}

	private memory = 0;
	get best() {
		return Math.max(
			this.memory,
			Number.parseInt(storage.get(BEST) ?? "0", 10) || 0,
		);
	}
	/** Returns whether it was a new best. */
	record(score: number) {
		if (score <= this.best) return false;
		this.memory = score;
		storage.set(BEST, String(score));
		return true;
	}
	forget() {
		this.memory = 0;
		storage.remove(BEST);
	}

	get initials() {
		return storage.get(INITIALS) ?? "";
	}
	get dino() {
		return storage.get(DINO) ?? "raptor";
	}

	get online() {
		return !!this.url;
	}
	private async request(body?: object) {
		if (!this.url) return false;
		try {
			const res = await fetch(body ? this.url : `${this.url}?game=${GAME}`, {
				signal: AbortSignal.timeout(5000),
				...(body && {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ ...body, game: GAME }),
				}),
			});
			if (!res.ok) return false;
			const data = await res.json();
			if (Array.isArray(data.entries)) {
				this.entries = data.entries;
				this.loaded = true;
			}
			return true;
		} catch {
			return false;
		}
	}
	/** The table, or null if it couldn't be reached. */
	async table() {
		const ok = await this.request();
		return ok || this.loaded ? this.entries : null;
	}
	countPlay() {
		return this.request({ playerId: this.player });
	}
	qualifies(score: number) {
		if (score <= 0) return false;
		return (
			this.entries.length < PLACES || score > (this.entries.at(-1)?.score ?? 0)
		);
	}
	async submit(initials: string, score: number, dino: string) {
		storage.set(INITIALS, initials);
		storage.set(DINO, dino);
		return (await this.request({
			initials,
			score,
			dino,
			playerId: this.player,
		}))
			? this.entries
			: null;
	}
}
