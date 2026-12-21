/**
 * Every number that affects how the game plays. These match the classic game
 * (test/parity.test.ts checks them against it), so scores stay comparable.
 * Distances are in "field pixels": the playfield is 800 x 600 with y down.
 */
export const RULES = {
	CANVAS_WIDTH: 800,
	CANVAS_HEIGHT: 600,

	GRAVITY: 1200,
	JUMP_STRENGTH: -400,
	MAX_FALL_SPEED: 600,
	BASE_SPEED: 250,
	SPEED_INC_PER_EVO: 60,

	EVO_THRESHOLD: 100,
	THEME_THRESHOLD: 300,
	MAX_HEARTS: 3,
	INVULNERABLE_DURATION: 1.0,
	HIT_FLASH_DURATION: 0.15,

	GAP_SIZE: 150,
	OBSTACLE_WIDTH: 60,
	OBSTACLE_MIN_HEIGHT: 50,
	OBSTACLE_DNA_PADDING: 20,
	SPAWN_INTERVAL: 2000,
	INITIAL_SPAWN_DELAY: -4500,

	COIN_RADIUS: 12,
	COIN_SPAWN_PROB: 0.015,
	COIN_SPAWN_PROB_MEGA: 0.08,
	COIN_DNA_PADDING: 15,
	COIN_BOUNCE_GRAVITY: 700,
	COIN_BOUNCE_SPEED: 560,
	MAGNET_SPEED: 600,

	BONE_BONUS: 50,
	BONE_SPEED_BOOST: 1.5,
	BONE_BOOST_DURATION: 5,
	BONE_SPAWN_MIN: 100,
	BONE_SPAWN_MAX: 250,
	DIAMOND_THRESHOLD: 500,
	MAGNET_THRESHOLD: 400,
	SUPER_TREX_DURATION: 20,
	MAGNET_DURATION: 15,
	POWERUP_RADIUS: 15,
	POWERUP_LARGE_RADIUS: 20,
	POWERUP_SPAWN_PADDING: 100,
	GRAVITY_FLIP_DURATION: 8,
	GRAVITY_FLIP_BONUS: 50,
	DIRECTION_FLIP_DURATION: 8,
	DIRECTION_FLIP_BONUS: 50,
	DIRECTION_FLIP_TRANSITION: 0.6,
	FLIP_THRESHOLD: 200,
	FLIP_SPAWN_MIN: 80,
	FLIP_SPAWN_MAX: 200,
	ELEMENTAL_SPAWN_MIN: 120,
	ELEMENTAL_SPAWN_MAX: 260,
	TOXIC_WASTE_DURATION: 12,
	TOXIC_WASTE_BONUS: 50,
	BURNING_DURATION: 12,
	BURNING_BONUS: 50,
	LIGHTNING_DURATION: 12,
	LIGHTNING_BONUS: 50,

	COMBO_TIMEOUT: 2.0,
	SUPER_SMASH_SCORE: 10,

	DINO_START_X: 50,
	DINO_HITBOX_FACTOR: 0.8,
	DINO_HISTORY_MAX: 15,

	CYCLE_DURATION: 60,

	METEOR_FIRST_TRIGGER: 250,
	METEOR_INTERVAL_MIN: 800,
	METEOR_INTERVAL_MAX: 1200,
	METEOR_EVENT_DURATION: 3.5,
	METEOR_DARKEN_TIME: 0.5,
	METEOR_ACTIVE_TIME: 2.2,
	METEOR_COUNT: 6,
	METEOR_SPAWN_INTERVAL: 0.35,
	BIG_ONE_CHANCE: 0.33,
	BIG_ONE_DELAY: 0.5,
	BIG_ONE_LOOM_TIME: 2.6,
	BIG_ONE_RADIUS: 62,
	BIG_ONE_GRAVITY: 900,
	BIG_ONE_BOUNCE_SPEED: 520,
	BIG_ONE_DRIFT_SPEED: 90,
	BIG_ONE_BOUNCES: 3,
	BIG_ONE_COINS_PER_BOUNCE: 9,
	BIG_ONE_COINS_FINAL: 16,

	CONSTELLATION_CHANCE: 0.25,
	CONSTELLATION_MIN_SCORE: 100,
	CONSTELLATION_BONUS: 100,
	CONSTELLATION_FORM_TIME: 2.4,
	CONSTELLATION_HOLD_TIME: 1,
	CONSTELLATION_DRIFT_SPEED: 150,
	CONSTELLATION_WIDTH: 230,
	CONSTELLATION_HEIGHT: 150,

	QUETZ_DURATION: 10,
	QUETZ_THRESHOLD: 400,
	QUETZ_SPAWN_INTERVAL: 300,
	QUETZ_STEER_SPEED: 400,
	QUETZ_LOOK_AHEAD: 300,
	QUETZ_COIN_WEIGHT: 1.0,
	QUETZ_AVOID_WEIGHT: 2.0,
	QUETZ_SAFE_MARGIN: 30,
	QUETZ_BOB_AMPLITUDE: 8,
	QUETZ_BOB_FREQUENCY: 3,
	QUETZ_ENTER_DURATION: 0.8,
	QUETZ_EXIT_DURATION: 0.8,
};

export interface ComboStage {
	threshold: number;
	multiplier: number;
	name: string;
	color: string;
}
export const COMBO_STAGES: ComboStage[] = [
	{ threshold: 5, multiplier: 1.5, name: "Nice!", color: "#4ade80" },
	{ threshold: 10, multiplier: 2, name: "Great!", color: "#fb923c" },
	{ threshold: 20, multiplier: 3, name: "Amazing!", color: "#f87171" },
	{ threshold: 50, multiplier: 5, name: "Pre-historic!", color: "#ec4899" },
];

export const DNA_COLORS = ["#f472b6", "#c084fc", "#818cf8", "#2dd4bf"];

/** `width` is how long the animal is on the field, in field pixels. */
export interface Species {
	id: string;
	name: string;
	model: string;
	width: number;
}
export const DINOS: Species[] = [
	{ id: "raptor", name: "Raptor", model: "raptor", width: 126 },
	{ id: "ptero", name: "Pterodactyl", model: "ptero", width: 130 },
	{ id: "trex", name: "T-Rex", model: "trex", width: 155 },
	{ id: "spino", name: "Spinosaurus", model: "spino", width: 180 },
	{ id: "mosa", name: "Mosasaurus", model: "mosa", width: 200 },
	{ id: "allo", name: "Allosaurus", model: "allo", width: 190 },
];

export type SuperKind =
	| "trex"
	| "spino"
	| "roboAllo"
	| "roboBrachio"
	| "roboTriceratops";
export const SUPERS: Record<SuperKind, Species> = {
	trex: {
		id: "superTrex",
		name: "Super T-Rex",
		model: "superTrex",
		width: 210,
	},
	spino: {
		id: "superSpino",
		name: "Super Spinosaurus",
		model: "superSpino",
		width: 240,
	},
	roboAllo: {
		id: "roboAllo",
		name: "Robo Allosaurus",
		model: "roboAllo",
		width: 230,
	},
	roboBrachio: {
		id: "roboBrachio",
		name: "Robo Brachiosaurus",
		model: "roboBrachio",
		width: 240,
	},
	roboTriceratops: {
		id: "roboTriceratops",
		name: "Robo Triceratops",
		model: "roboTriceratops",
		width: 230,
	},
};
export const ROBOTS: SuperKind[] = [
	"roboAllo",
	"roboBrachio",
	"roboTriceratops",
];

export type Elemental = "BURNING" | "TOXIC_WASTE" | "LIGHTNING";
/** In order of which look wins when several are active. */
export const ELEMENTALS: Elemental[] = ["BURNING", "TOXIC_WASTE", "LIGHTNING"];

export type PickupKind =
	| "BONE"
	| "DIAMOND"
	| "EMERALD"
	| "ROBOT"
	| "MAGNET"
	| "QUETZAL"
	| "GRAVITY_FLIP"
	| "DIRECTION_FLIP"
	| Elemental;

/** Coin lettering for the opening "GO IAN". */
export const LETTERS: Record<string, string[]> = {
	G: [".####", "#....", "#....", "#.###", "#...#", "#...#", ".####"],
	O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
	I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
	A: ["..#..", ".#.#.", "#...#", "#####", "#...#", "#...#", "#...#"],
	N: ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
};
