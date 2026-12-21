import * as THREE from "three";

const C = (hex: string) => new THREE.Color(hex);

export type FloraKind =
	| "grass"
	| "fern"
	| "palm"
	| "conifer"
	| "rock"
	| "snag"
	| "mushroom"
	| "crystal"
	| "reed"
	| "ribs";

/** One stretch of country. A new one rolls in every 300 points. */
export interface Biome {
	name: string;
	ground: THREE.Color;
	ground2: THREE.Color;
	path: THREE.Color;
	water: THREE.Color;
	leaf: THREE.Color;
	/** Pulls the sky and haze towards a colour. */
	air: THREE.Color;
	airAmount: number;
	/** How much of the water is lava, and the ground cracked. */
	lava: number;
	flora: Partial<Record<FloraKind, number>>;
}

export const BIOMES: Biome[] = [
	{
		name: "Fern Valley",
		ground: C("#3f6426"),
		ground2: C("#7a9440"),
		path: C("#8d6d46"),
		water: C("#1f6472"),
		leaf: C("#ffffff"),
		air: C("#ffffff"),
		airAmount: 0,
		lava: 0,
		flora: { grass: 1, fern: 1, palm: 0.6, conifer: 0.8, rock: 0.5, reed: 0.6 },
	},
	{
		name: "Coral Coast",
		ground: C("#c9ac74"),
		ground2: C("#8fa552"),
		path: C("#dcc492"),
		water: C("#17a3a6"),
		leaf: C("#f3ffcf"),
		air: C("#9fe6ff"),
		airAmount: 0.16,
		lava: 0,
		flora: { grass: 0.35, fern: 0.25, palm: 1, rock: 0.6, reed: 1, ribs: 0.4 },
	},
	{
		name: "Ember Fields",
		ground: C("#2a2024"),
		ground2: C("#4d332e"),
		path: C("#594540"),
		water: C("#ff4a12"),
		leaf: C("#8a5a3c"),
		air: C("#ff5a2c"),
		airAmount: 0.42,
		lava: 1,
		flora: { grass: 0.12, snag: 1, rock: 1, conifer: 0.12, ribs: 0.8 },
	},
	{
		name: "Glowcap Swamp",
		ground: C("#1f4437"),
		ground2: C("#3d6f49"),
		path: C("#4c4b36"),
		water: C("#1c6350"),
		leaf: C("#8fdcb4"),
		air: C("#3fd6a8"),
		airAmount: 0.3,
		lava: 0,
		flora: {
			grass: 0.9,
			fern: 0.8,
			conifer: 1,
			mushroom: 1,
			reed: 1,
			snag: 0.25,
		},
	},
	{
		name: "Crystal Wastes",
		ground: C("#4f4866"),
		ground2: C("#7d7296"),
		path: C("#8d84a4"),
		water: C("#4c3fc0"),
		leaf: C("#b9a6e6"),
		air: C("#9a78ff"),
		airAmount: 0.34,
		lava: 0,
		flora: { grass: 0.2, crystal: 1, rock: 0.9, snag: 0.5, ribs: 1 },
	},
];

/** Sky and light at one time of day. */
export interface Hour {
	top: THREE.Color;
	mid: THREE.Color;
	low: THREE.Color;
	sun: THREE.Color;
	sunPower: number;
	skyFill: THREE.Color;
	groundFill: THREE.Color;
	fill: number;
	rim: THREE.Color;
	rimPower: number;
	stars: number;
}

/** Night, dawn, day, dusk: a quarter of the cycle each. */
export const HOURS: Hour[] = [
	{
		top: C("#050a24"),
		mid: C("#13255e"),
		low: C("#3b5296"),
		sun: C("#a9c4ff"),
		sunPower: 1.7,
		skyFill: C("#5f7fd0"),
		groundFill: C("#27304c"),
		fill: 1.25,
		rim: C("#8fb2ff"),
		rimPower: 2.4,
		stars: 1,
	},
	{
		top: C("#35529e"),
		mid: C("#d58aa2"),
		low: C("#ffc48e"),
		sun: C("#ffcfa4"),
		sunPower: 2.7,
		skyFill: C("#c7a3c4"),
		groundFill: C("#6a5348"),
		fill: 1.3,
		rim: C("#ff9f7a"),
		rimPower: 2.6,
		stars: 0.12,
	},
	{
		top: C("#1767bd"),
		mid: C("#62b0e6"),
		low: C("#a9d6ea"),
		sun: C("#fff1d2"),
		sunPower: 3,
		skyFill: C("#a9d6ff"),
		groundFill: C("#77784f"),
		fill: 1.2,
		rim: C("#fff6dc"),
		rimPower: 1.4,
		stars: 0,
	},
	{
		top: C("#241f5c"),
		mid: C("#bd4a78"),
		low: C("#ff9444"),
		sun: C("#ffb072"),
		sunPower: 2.8,
		skyFill: C("#b182b4"),
		groundFill: C("#64423a"),
		fill: 1.25,
		rim: C("#ff7a3a"),
		rimPower: 3.6,
		stars: 0.14,
	},
];
