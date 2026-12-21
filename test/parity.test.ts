/**
 * Plays the classic game and the new one side by side, on identical luck and
 * identical inputs, and insists they agree on every single frame.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { build } from "vite";
import { COMBO_STAGES, DINOS, DNA_COLORS, RULES } from "../src/game/sim/rules.ts";
import { STEP, World } from "../src/game/sim/World.ts";

// biome-ignore lint/suspicious/noExplicitAny: the classic runs on a fake DOM
type Any = any;
let classic: Any;
let dir: string;
const realRandom = Math.random;

/** Stands in for any DOM object: every property and call gives another one. */
function anything(): Any {
	const props = new Map<PropertyKey, unknown>();
	// biome-ignore lint/complexity/useArrowFunction: must work with `new`
	const fake: Any = new Proxy(function () {} as Any, {
		get: (target, key) => {
			if (key === Symbol.toPrimitive) return () => 0;
			if (key === Symbol.iterator) return () => [][Symbol.iterator]();
			if (key === "then") return undefined;
			if (key === "length" || key === "prototype")
				return key === "length" ? 0 : target.prototype;
			return props.has(key) ? props.get(key) : fake;
		},
		set: (_, key, value) => {
			props.set(key, value);
			return true;
		},
		apply: () => fake,
		construct: () => fake,
	});
	return fake;
}

before(async () => {
	dir = mkdtempSync(join(tmpdir(), "classic-"));
	await build({
		configFile: false,
		logLevel: "error",
		publicDir: false,
		build: {
			outDir: dir,
			minify: false,
			lib: {
				entry: {
					game: "src/classic/core/Game.ts",
					config: "src/classic/config/Constants.ts",
					dinos: "src/classic/config/DinoConfig.ts",
				},
				formats: ["es"],
			},
		},
	});
	const store = new Map();
	Object.assign(globalThis, {
		window: anything(),
		document: anything(),
		Image: anything(),
		Path2D: anything(),
		matchMedia: () => ({ matches: true }),
		requestAnimationFrame: () => 0,
		localStorage: {
			getItem: (k: string) => store.get(k) ?? null,
			setItem: (k: string, v: string) => store.set(k, v),
			removeItem: (k: string) => store.delete(k),
		},
	});
	(globalThis as Any).document.fonts = undefined;
	const load = (f: string) => import(join(dir, `${f}.js`));
	classic = {
		...(await load("game")),
		...(await load("config")),
		...(await load("dinos")),
	};
});
after(() => {
	Math.random = realRandom;
	rmSync(dir, { recursive: true, force: true });
});

test("the balance numbers are the classic's", () => {
	for (const [key, value] of Object.entries(RULES))
		assert.equal(value, classic.CONFIG[key], key);
	assert.deepEqual(
		COMBO_STAGES.map(({ threshold, multiplier, name }) => ({
			threshold,
			multiplier,
			name,
		})),
		classic.CONFIG.COMBO_STAGES.map(
			({ threshold, multiplier, name }: Any) => ({
				threshold,
				multiplier,
				name,
			}),
		),
	);
	assert.deepEqual(DNA_COLORS, classic.CONFIG.DNA_COLORS);
	assert.deepEqual(
		DINOS.map(({ id, name, width }) => ({ id, name, width })),
		classic.DINOS.map(({ id, name, width }: Any) => ({ id, name, width })),
	);
});

const SECONDS = 180;
for (let seed = 1; seed <= 24; seed++)
	test(`plays frame for frame like the classic (luck #${seed})`, () => {
		// Same value for every roll within a frame, so it doesn't matter that the
		// classic also spends rolls on particles.
		let luck = 0;
		const roll = (frame: number) => {
			const s = Math.sin(frame * 12.9898 + seed * 78.233) * 43758.5453;
			luck = s - Math.floor(s);
		};
		roll(0);
		Math.random = () => luck;
		const world = new World(() => luck);
		const game = new classic.Game(anything());
		game.musicEnabled = false; // its scheduler waits on a real audio clock
		game.startGame();
		world.start();

		const seen = new Set<string>();
		world.emit = (e) => seen.add(e.type === "pickup" ? e.kind : e.type);
		for (let frame = 1; frame < SECONDS * 60; frame++) {
			roll(frame);
			// A decent but imperfect player, topped up so the run goes on
			const ahead = world.gates.find((g) => g.x + 60 > 50);
			const aim = ahead ? ahead.top + 95 : 300;
			const flip = world.flipped;
			const press = flip ? world.cy < aim - 40 : world.cy > aim;
			if (press && frame % 7 === 0) {
				world.jump();
				game.handleInput();
			}
			if (frame % 900 === 0) {
				world.hearts = 3;
				game.hearts = 3;
			}
			world.step();
			game.time = world.cycle * 60_000;
			game.update(STEP);

			const at = `frame ${frame}`;
			const near = (a: number, b: number, what: string) =>
				assert.ok(Math.abs(a - b) < 1e-6, `${what} at ${at}: ${a} vs ${b}`);
			assert.equal(world.score, game.scoring.score, `score at ${at}`);
			assert.equal(world.combo, game.scoring.combo, `combo at ${at}`);
			assert.equal(world.hearts, game.hearts, `hearts at ${at}`);
			assert.equal(world.level, game.dino.level, `dino at ${at}`);
			assert.equal(world.superKind, game.dino.superType, `super at ${at}`);
			near(world.y, game.dino.y, "height");
			near(world.speed, game.obstacles.speed, "speed");
			const gates = world.gates.filter((g) => g.x + 60 > -100);
			assert.equal(gates.length, game.obstacles.obstacles.length, `gates ${at}`);
			gates.forEach((g, i) => {
				near(g.x, game.obstacles.obstacles[i].x, "gate x");
				near(g.top, game.obstacles.obstacles[i].topHeight, "gate top");
			});
			assert.equal(
				world.coins.filter((c) => c.x > -50).length,
				game.coins.coins.filter((c: Any) => c.x > -50).length,
				`coins at ${at}`,
			);
			if (world.over) break;
		}
		assert.deepEqual(world.stats.pickups, game.stats.powerups);
		assert.deepEqual(world.stats.dinos, game.stats.dinos);
		console.log(
			`#${seed}: ${world.time.toFixed(0)}s, score ${world.score}, saw ${[...seen].filter((s) => /^[A-Z]|bounce|stars|smash|hit$/.test(s)).join(" ")}`,
		);
	});
