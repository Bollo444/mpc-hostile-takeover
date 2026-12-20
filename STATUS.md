# Project status — source of truth

> Canonical snapshot of where **MPC: Hostile Takeover** stands.
> If this file disagrees with code or tests, the code/tests win — update this file.
>
> **Last verified:** 2026-12-19 · **Base commit:** `f8e3b50` (`main`) + mobile/UX/performance pass in working tree · **Version:** 1.0.0

## TL;DR

- **Stage:** complete, playable browser-game vertical slice — not a live-service product.
- **Core loop works end to end:** pick an agent → mission → print ID & scan turnstile → hunt a target (or crack a cold case from clues) across five floors + grounds → eliminate → extract → get paid → pick the next mission. Getting caught burns a try; the last try triggers 911 and the Holding Cell B-2 breakout flow.
- **Checks are green as of the snapshot above:** 28/28 unit/integration tests, strict TypeScript + Vite production build, expanded desktop+mobile Chromium e2e PASS, production server `/healthz` and static client served, deployed Render health endpoint returns 200.
- **No known broken or blocked core features.** Everything remaining in [Next steps](#next-steps--open-work) is optional scope/hardening.

## Verification record

Re-run these from the repo root to refresh this snapshot:

| Check | Command | Last result |
| --- | --- | --- |
| Unit + room sim + WebSocket | `npm test` | **28 passed, 0 failed** (~1.3s) |
| Strict TS + production bundle | `npm run build` | **PASS** (`dist/` ~773 kB JS / ~65 kB CSS, ~209 kB / ~12.7 kB gzip) |
| Desktop + mobile browser smoke | `npm run test:e2e` (needs prior build + `/usr/bin/chromium`) | **PASS** — expanded coverage below, no console/page errors |
| Production server smoke | `NODE_ENV=production PORT=18799 npx tsx server/index.ts` then `curl /healthz` and `/` | `{"ok":true,"rooms":0,"players":0}`, `/` → `200 text/html` |
| Live deployment health | `curl https://mpc-hostile-takeover.onrender.com/healthz` | **200** (Render blueprint in `render.yaml`) |

The e2e run covers: WebGL menu, agent picker, four camera views, static-batching draw-call budget, collapsible HUD, joins as desktop + mobile-touch agents in one room, free-orbit camera (camera holds yaw while moving, wheel zoom + `R` recenter, touch orbit drag, pinch zoom, double-tap recenter), compact touch HUD defaults, Mission/Dossier reachability on collapsed objective, first-run touch tutorial, Settings modal (sensitivity, invert Y, left-handed layout, HUD size, low quality suppresses outlines) with persistence, off-screen indicators, joystick deadzone, true multi-touch second-finger SPRINT, movement sync both ways, badge kiosk + turnstile ID flow (client hint priority matches server), elevator rides to Floors 2/4/5 and back, front plaza + back service lane, Dossier, Mission Board with five missions and four locked on a fresh save, early-catch lobby/no-ID reset, and the full 911 flow (lockup phone-hide pattern, sleeping key steal, ACT NATURAL unlock, mobile phone escape, deferred failed-result overlay, mission board replay).

## What exists today (verified against source and tests)

**Content and world**
- **5 areas:** Ground Floor & Grounds (`64×48` tiles) plus Floors 2–5 (`40×26` each), all connected and walkability/pathfinding verified.
- **6 playable agents**, **23 NPC targets** (all with bios/sins/routes), **9 guards** (4 ground-floor + 1 per upper floor), **50 clue spots** (21 ground, 7/8/7/7 upper), **20 elevator travel points** (4 per area).
- **5 escalating missions** (`shared/missions.ts`): Badge Run (known target, 4 tries, ×1) → Paper Trail (cold case, 2 clues, 3 tries, ×1.25) → Boardroom Coup (3 clues, 3 tries, ×1.5) → Ghost Protocol (3 clues, 2 tries, ×2) → Skyfall (3 clues, 1 try, ×2.75). Guards get sharper sight/chase scaling per mission; sequential unlocks enforced server-side.
- **Payouts:** base `$60,000`, ghost bonus `$25,000`, speed bonus up to `$15,000` under 150s, all multiplied by mission scale; failed missions pay `$0` (`shared/contracts.ts`).

**Gameplay systems**
- **Contract loop:** badge kiosk → turnstile checkpoint (server clamps unbadged agents) → target/clue hunt → eliminate → lobby extraction → result → next mission.
- **Detection & guard AI:** wall-clipped vision cones, low-cover crouch stealth, sprint noise, patrol → suspicious → chase → catch, barks, chase blocks elevators.
- **Caught/tries/911/jail:** early catches restart the mission at the lobby with no ID and fresh target/clues; final try fails the mission and sends the player to Holding Cell B-2. Escape routes: sleeping key steal + unlock, `$5,000` bribe (awake only), hidden-burner fixer call, always-available duct, or give up. Lockup arrow-pattern hides the burner; Big Tony sleep cycle, suspicion meter, ACT NATURAL reaction checks, and shakedowns are all server-simulated and tested.
- **Multiplayer:** server-authoritative 30 Hz sim, 15 Hz targeted snapshots, rooms on demand, max 8 agents, shared rooms for desktop + mobile clients, sanitized names/room codes/agent ids, 16 KB WebSocket payload cap, client prediction with shared collision map.
- **Presentation:** cel-shaded Three.js diorama with five lazy-built worlds + basement diorama, four free-orbit camera presets (wall/ceiling collision, portrait FOV correction, wheel/pinch zoom, recenter), procedural character rigs, minimap, labels/barks, off-screen target/clue/guard/extract indicators, synthesized WebAudio music/SFX, responsive/collapsible HUD (touch starts compact; Mission/Dossier always reachable), first-run touch tutorial, and multi-touch phone controls (left joystick with deadzone/curve, right-side orbit drag, pinch zoom, double-tap/🎯 recenter, left-handed layout).
- **Settings & persistence:** in-game `⚙` / menu Settings modal for look sensitivity, invert Y, auto-follow camera, left-handed controls, HUD scale, and graphics quality (Auto/High/Low), persisted to `localStorage` alongside camera view, HUD panels, hide-HUD, and tutorial dismissal.
- **Performance pass:** static opaque geometry and outlines are merged per material (menu draw calls 4455 → 1424; in-game ~600–840 against ~275k triangles), worlds build lazily per area, minimap rendering is throttled/hidden-aware, outlines are suppressed in Low quality, and an auto FPS governor steps render resolution down before dropping outlines (headless software WebGL settles around 0.7–0.85 scale). Local prediction substeps real frame time so slow devices do not lag behind the 30 Hz server.

**Tooling and deployment**
- Scripts: `dev`, `build`, `start`, `test`, `test:e2e`.
- `render.yaml` deploys a single free Node web service (build `npm ci --include=dev && npm run build`, start `npm start`, health check `/healthz`).
- No external art/audio assets; fonts are bundled under `public/fonts/` (OFL).

## Known limitations and risks

These are intentional scope boundaries or unverified areas — none are current breakages:

- **Single process only.** Rooms live in server memory; multiple instances would split players, and a restart/deploy drops live rooms. Render free tier sleeps after ~15 min idle (30–60s cold start).
- **No persistence or matchmaking.** No accounts, progression, leaderboards, public room list, reconnect/resume, or moderation/reporting. Client-only `localStorage` remembers name/agent id; a refresh loses your in-game session.
- **Anti-cheat is party-game level.** Server owns positions and validates actions/ranges/zones, but a custom client can still lie about its input; no message-rate throttling beyond payload size and input clamping.
- **Browser coverage is one automated path.** E2E runs headless Chromium with software WebGL on desktop + emulated mobile viewport/touch; no automated visual regression, real-GPU, Safari/Firefox, or real-device performance/battery profiling. The rendering pass is verified functionally (batching stats, draw-call budget, outlines toggle, no WebGL errors), not visually against real phone GPUs; software WebGL headless can run at only a few FPS, which stretches e2e movement timings and exercises the prediction/governor fallbacks more than normal play.
- **Basement is single-player-context.** Only the jailed player renders it; other agents never see a jailed puppet or minimap dot.
- **Test gaps.** The 28 unit/integration tests are thorough on rules, maps, and room simulation, and e2e now covers the camera/HUD/settings/batching flows, but UI copy/layout beyond e2e assertions isn't pixel-checked. Accessibility (keyboard-only beyond gameplay keys, screen readers, color-blind cues) is not audited.
- **Client-side action hints are advisory.** `computeHint` mirrors server interact priority (clue/target before elevators and kiosk) and is covered through the kiosk flow, but custom clients could still ignore hints; the server remains authoritative.

## Next steps / open work

Optional, ordered by likely payoff (matches README "Known scope"):

1. Real-phone performance/battery profiling and real-GPU visual regression captures (batched geometry/outlines, lazy worlds, adaptive resolution/quality, and compact touch HUD are now implemented and smoke-tested under software WebGL).
2. Reconnect/resume for an active contract after refresh/disconnect; simple room list or invite improvements.
3. More content/variety: additional gadgets (distractions, disguises, smoke), take-down animation, smarter/coordinated guard alerting.
4. Meta systems if the game earns investment: persistent accounts, progression/unlocks/cosmetics, daily contracts, leaderboards, map voting.
5. Hardening if exposed publicly: rate limits, moderation, observability, automated screenshot diffs.

## Where the truth lives

| Question | Authoritative source |
| --- | --- |
| How to play / controls / feature guide | `README.md` |
| Current verified state & gaps | this file (`STATUS.md`) |
| Tunable rules, payouts, jail/detection timings | `shared/contracts.ts`, `shared/missions.ts` |
| Maps, collision, sight, pathfinding, travel points | `shared/map.ts` |
| Roster, guards, agents | `shared/roster.ts`, `shared/clues.ts`, `shared/protocol.ts` |
| Authoritative game logic | `server/room.ts`; transport/static hub in `server/app.ts` |
| Client UI / networking / 3D world | `src/main.ts`, `src/game/*` |
| Executable behavior contract | `tests/logic.test.ts`, `tests/integration.test.ts`, `tests/e2e.ts` |

## How to refresh this file

1. Run `npm ci`, `npm test`, `npm run build`, `npm run test:e2e`, and the production `/healthz` smoke above.
2. Update the header commit/date, verification table, counts (agents/NPCs/guards/clues/floors/missions), limitations, and next steps.
3. If a feature or rule changes, update `README.md` (player/feature docs) and `STATUS.md` (state) in the same change, and add or adjust a test so the claim stays executable.
