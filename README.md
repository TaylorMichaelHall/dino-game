# Ian’s Jurassic Escape


Browser-based arcade game. Side project with my kid. He picks the features, I write the code.

Play it here: https://taylormichaelhall.com/dino


![The title screen: a Super T-Rex chasing a raptor at sunset](docs/title.jpg)

![Flying through a gate in the Glowcap Swamp](docs/play.jpg)

The original 2D game is still here, behind the **Classic** button on the title screen:

<img width="934" height="930" alt="Screenshot_20260424_213553" src="https://github.com/user-attachments/assets/d7126c9f-1b34-4f99-83e1-e4d0c3cd4948" />

<img width="407" height="829" alt="Screenshot_20260424_213632" src="https://github.com/user-attachments/assets/5abe669b-2f9f-43e4-a21e-335f7ce28a13" />

---

## Gameplay

Dodge DNA obstacles, evolve through different dinosaurs as you score, collect power-ups. Keyboard, mouse, and touch all work.

- Multiple dino evolutions per run
- Power-ups and temporary “super” modes
- Local high scores in the browser
- Global leaderboard (top 20)

---

## Tech

TypeScript, Three.js and the Web Audio API. Built with Vite, linted with Biome.

- `src/game/sim` holds the rules: a fixed 60 Hz simulation that knows nothing about drawing or sound. All the balance numbers are in `rules.ts`.
- `src/game/render` draws it. Scenery scrolls in shaders, and the animals are posed in code.
- `src/game/audio` synthesizes the music live. The 3D game plays the effects in `src/audio/effects` through Web Audio. Classic synthesizes its original effects live.
- `src/game/ui` is the HTML interface.
- `src/classic` and `classic.html` are the original canvas game, unchanged apart from a link to the new one. Each has its own best score and leaderboard.
- `tools/models` sculpts the dinosaurs. `npm run models` rebuilds everything in `public/models`.

`npm test` plays the new rules and the classic game side by side, with the same luck and the same button presses, and checks that they match on every frame.

---

## Running locally

```
npm install
npm run dev
```

`npm run build` outputs a static site to `dist/`.

The leaderboard is optional — without `VITE_LEADERBOARD_URL` set, the game works fully offline with local high scores only.

---

## Leaderboard Infrastructure

The global leaderboard runs on AWS (all within always-free tiers):

- **DynamoDB table** `game-leaderboard` — composite key `gameId` (HASH) + `playerId` (RANGE), provisioned 1 RCU / 1 WCU. Shared across games; this Lambda uses `jurassic_escape` for the classic and `jurassic_escape_3d` for the new version. Clients pick with `game` (query string on GET, body on POST), and leaving it out means the classic.
- **Lambda function** `dino-leaderboard` — Node.js 24.x, handler `leaderboard.handler`, source in `lambda/leaderboard.mjs`
- **Lambda Function URL** — auth type NONE, CORS configured for the game's domain

The deploy workflow (`.github/workflows/deploy.yml`) updates the Lambda code on each push to `main`. The `VITE_LEADERBOARD_URL` GitHub secret is passed to the Vite build so the client knows the API endpoint.
