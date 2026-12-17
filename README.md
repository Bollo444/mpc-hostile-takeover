# MPC: Hostile Takeover

A cartoon 3D multiplayer office-stealth game for the browser — built for **desktop and mobile in the same shared lobby**. Pick an operative with a grudge, print a contractor ID to get past the lobby turnstile, hunt your assigned target (or crack a cold case from clues), stay off security's detection meter, and ride the elevator out with the payout. Get caught and Big Tony throws you in **Holding Cell B-2** — where you always have a way out.

The office is a battlefield. Mind the carpet.

## Play it

```bash
npm install
npm run dev
```

Open **http://localhost:5188**. The Vite client proxies `/ws` to the game server on port 8799, so both processes start with one command. Open a second browser tab — or the same URL on a phone on your network — with the same room code to share the lobby (up to 8 agents). (Ports 5188 and 8799 are set in `vite.config.ts` / `server/index.ts`; change both if you need different ones, and `vite.config.ts` uses `strictPort` so it never silently drifts away from the proxy target.)

For a single-process production build:

```bash
npm run build
npm start          # http://localhost:8799 (PORT=xxxx to override)
```

`npm start` serves the built client and the WebSocket server from one Node process. It health-checks at `/healthz` and accepts WebSocket connections at `/ws`. For phones on your local network, open `http://<your-computer-ip>:5188` (dev) or `:8799` (prod).

### Host it online (play from anywhere)

To play with someone in another city, deploy the included `render.yaml` blueprint to [Render](https://render.com/):

1. Put the project on GitHub (this folder is not a git repo yet):

   ```bash
   cd ~/Projects/mpc-hostile-takeover
   git init
   git add .
   git commit -m "MPC: Hostile Takeover"
   git branch -M main
   # Create an empty repo at https://github.com/new, then:
   git remote add origin https://github.com/<your-username>/mpc-hostile-takeover.git
   git push -u origin main
   ```

2. Sign in at [dashboard.render.com](https://dashboard.render.com/) → **New** → **Blueprint** and pick that GitHub repo. Render reads `render.yaml` and creates a free Node web service with:
   - **Build command:** `npm ci --include=dev && npm run build` (installs Vite/TypeScript even when `NODE_ENV=production`)
   - **Start command:** `npm start`
   - **Health check:** `/healthz`
   - **Env:** `NODE_ENV=production`

3. Click **Apply** and wait for the build. Render gives you a public `https://...onrender.com` URL. Open it on your computer and send that URL (or the in-game **Copy link** invite URL with the room code) to your friend in another city; both enter the **same room code**. No port forwarding, Wi-Fi sharing, or local server needed — the browser automatically uses secure `wss://` on HTTPS.

Notes:

- **Keep it to one instance.** Rooms live in server memory, so every player must hit the same process. Do not enable horizontal scaling / multiple instances.
- **Render free tier sleeps** after ~15 minutes with no traffic; the first player to open the link may wait 30–60 seconds while the service wakes up. An active game keeps it awake. If you want always-on, switch the plan in Render or deploy on any Node host that allows long-lived WebSocket connections.
- **Manual setup (without `render.yaml`):** create a Render **Web Service** from the repo, Runtime **Node**, Build `npm ci --include=dev && npm run build`, Start `npm start`, Environment Variable `NODE_ENV=production`, Health Check Path `/healthz`. Any HTTPS reverse proxy or VPS running `npm start` with WebSocket upgrades on `/ws` works the same way.

## How to play

### Pick your MPC

The menu has six playable operatives, each with a distinct look, a backstory, and a motive for walking into Synergy Dynamics:

- **Mango Vega** — The Fallen HR Rep
- **Wrench Okafor** — IT Ghost
- **Peaches Duval** — Sales Turncoat
- **Vesper Quinn** — Backstabbing Lawyer
- **Biscuit Nash** — Union Fixer
- **Nova Petrov** — Burnout Auditor

Their story is on the menu and in your in-game **Dossier** (`I` or the 📁 button), alongside the target's file — including the target's bio and **the sin** that put them on the list.

### Controls

**Desktop**

| Input | Action |
| --- | --- |
| `W A S D` / arrow keys | Move (camera-relative: W is north) |
| `Shift` (hold) | Crouch: move quietly, shrink guard sight range, **vanish behind low cover** (desks, tables, sofas, plants) |
| `Space` (hold) | Sprint: faster, but guards hear you through walls within ~6m |
| `E` | Context action: print ID / scan turnstile / read clue / eliminate target / extract / crawl through the cell duct |
| `Q` | Hide the burner phone on your body (outside jail) · call your fixer in the cell |
| `F` | Grab Big Tony's key during lockup · unlock the cell door with the stolen key |
| `I` | Open/close the Dossier (agent backstory + target file) |
| `1` `2` `3` | Keyboard alternatives for jail choices (duct / key / phone) |
| `Esc` | Close the Dossier |
| Mouse wheel | Zoom the camera (0.82×–1.34×) |

**Phone / tablet (touch)**

- **Left thumb:** drag anywhere in the bottom-left joystick zone — the stick floats to your thumb. The camera pulls back automatically on tall portrait screens.
- **Right thumb:** `CROUCH` and `SPRINT` toggle buttons, `📱 PHONE` to hide/call, and the big context `E` button (`PRINT ID`, `SCAN ID`, `CLUE`, `HIT`, `EXTRACT`).
- Menus, agent picker, Dossier, result card, and the jail panel are all touch-sized and responsive; the minimap stays visible in a compact corner card.
- **Desktop and mobile players use the same room code and the same server room/lobby.** There is no separate mobile mode or server.

### The contract loop

1. **Clock in & get badged.** You spawn in the south entry lobby. You cannot enter the office without an ID: stand at the **Badge Kiosk** (west side of the lobby) and press `E` / tap the context button to print a contractor ID, then walk to the **ID Checkpoint turnstile** and press `E` / tap it to scan in. The turnstile arms swing open and the access lamps turn green. The floor is clamped at the turnstile until you scan.
2. **Read the objective card.** Your first contract is always a known target, marked by a red floor ring, bobbing arrow, label, and minimap ring. Later contracts can be **cold-case contracts** (`mystery`): the target is hidden until you find three clues.
3. **Cold-case clues.** Follow the three pulsing yellow **CLUE** beacons and minimap diamonds. Stand next to one and press `E` to read it — clues reveal the target's role, first name/zone, and finally their full name. The clue tracker on the objective card shows progress and the latest clue text.
4. **Get close and eliminate.** Press `E` within about 2m of your identified target. A guard who sees the hit (or hears it nearby) will react.
5. **Stay off the radar.** The **detection meter** shows how close security is to finding you (0–100%), with guard vision cones clipped by walls:
   - **yellow** = patrolling, **orange** = suspicious and walking over to look, **red** = chasing.
   Guards bark as they patrol, investigate, chase, catch, and give up — when a guard loses interest he mutters *"I'm seeing things again… must be the coffee."* and walks back to his route.
6. **Extract.** After eliminating your target, reach the glowing green elevator zone in the lobby and press `E` to close the contract:
   - **$60,000** base retainer
   - **+$25,000** ghost bonus for never being spotted/chased during the contract
   - **+ up to $15,000** speed bonus for closing under 2½ minutes
7. **Next contract.** Hit `Next Contract` (or `Walk It Off`, then the button on the objective card). Eliminated targets are replaced by fresh "hires" once the unassigned pool runs dry.

### Caught? Welcome to Holding Cell B-2

If security reaches you during a chase, you lose your ghost bonus, the guard hauls you down to the basement holding area, and the 3D view switches to a dedicated basement set with a barred cell, Big Tony's security nook, and a flickering cell lamp. Your contract stays active — you just have to get back onto the floor. There are three escape routes:

1. **Steal Big Tony's key during lockup.** For the first 2.6 seconds of the 3-second lockup countdown, press `F` (or mash `E` / the red **GRAB THE KEY** button). If you get it, the cell panel unlocks the **stolen key** route (1.2s to unlock the door).
2. **Hide a burner phone before you're caught.** Outside jail, press `Q` / tap `📱 PHONE` and stand still for 1.4 seconds to stash a burner phone. If you're caught, the cell panel unlocks **Call your fixer** (3.6s) — one use per contract. Moving cancels the stash; a new contract gives you a fresh burner.
3. **Always available: the duct.** The cell has a glowing vent cover on the back wall. Press `E` / tap the duct button and crawl out (4.2s). Every cell has this guaranteed way out, no matter what happened before the catch.

All escape channels are server-timed and can't be interrupted by guards once started. Escaping puts you back on the office floor near the lobby with a short grace period and your contract/target intact. Big Tony stays behind to sip his coffee.

### Tips

- Low cover stops movement but **not** standing sight. Standing at a desk in a guard's cone fills the meter; crouching there makes you fully hidden.
- Walls and tall cabinets (file shelves, server racks, lockers, vending machines) block sight for everyone.
- A guard's cone only looks forward. Slip behind them and walk (not sprint) away.
- Sprinting is useful for escaping a chase, but it is noisy. Crouching is silent.
- The extraction elevator will always win over a turnstile interaction when you're cashing out.
- Security routes: Marge works the north corridor, IT room, and executive suite; Dwayne loops the cubicle pit; Roz covers the boardroom and east corridor; Big Tony guards the security room and lobby edge.

## The office & basement

One hand-built 32 × 22 tile floor (64m × 44m) at Synergy Dynamics HQ:

- **Entry lobby** — spawn point, badge kiosk, turnstile checkpoint, round rug, reception, and the extraction portal.
- **The Pit** — open-plan cubicle farm with pod rows to weave through and crouch behind.
- **Boardroom** — long table, twelve chairs, laptops, and plants.
- **Executive suite** — corner office desk, bookcase, sofa, and two executives who are popular targets.
- **Break room** — kitchen counter, coffee machine, donuts, tables, and sofas.
- **IT / server room** — glowing server racks, consoles, and the IT support target.
- **Records** — wooden shelves full of binders, good for breaking sight lines.
- **Security room** — lockers, CCTV console, vending machine, and Big Tony.
- **Basement holding area** — a separate cartoon diorama far below/away from the office building: cells with bars, a hinged door with padlock, cot, toilet, high barred window, duct and pipes, Big Tony's security desk with CRT/donuts/chair, and stairs signposted back to the office.

The basement is only rendered for the jailed player; other agents never see a jailed player's puppet or minimap dot. The scene is cel-shaded with four-band toon ramps, inverted-hull ink outlines, hard drop shadows (disabled automatically on touch/software rendering for performance), chunky decals, motivational posters, and synthesized WebAudio music/SFX (no external art or audio assets).

## Multiplayer and networking

- **Server authoritative**: `server/room.ts` runs a 30 Hz simulation and broadcasts targeted snapshots at 15 Hz. It owns movement, the ID gate, contracts, mystery clue generation, guard AI, detection, catches, jail timers/escape progress, phone stashing, payouts, and target assignment.
- **Client prediction**: the client uses the same shared collision map (`shared/map.ts`, including the lobby gate clamp and `movePlayer`) and constants to move immediately on input, sends input at 20 Hz, and soft-reconciles against snapshots.
- **Desktop + mobile together**: both render paths talk to the same WebSocket room server. Touch detection only changes input and rendering quality/camera framing; game state is identical. Rooms are created on demand by code, capped at 8 agents, and deleted when empty.
- **Protocol**: small JSON messages over WebSocket (`shared/protocol.ts`). Player names, room codes, and agent ids are sanitized; input and message size limits are enforced server-side.
- **Security model for a party game**: the server validates actions (target ownership, ranges, clue pickup, check-in, jail routes, extraction zone) and ignores client positions. It does not prevent someone from writing a custom client that lies about its input.

## Project layout

```
index.html                page shell: canvas, HUD, menus, jail overlay, dossier, touch controls
shared/
  map.ts                  ASCII floor plan, collision, gate clamp, line of sight, raycast, A*
  contracts.ts            payouts, detection/speed tuning, jail timings, shared enums
  clues.ts                14 validated clue spots, deterministic clue picking, zone names
  protocol.ts             client/server message + snapshot types, sanitizers
  roster.ts               12 NPC targets (bio/sin + looks + routes), 4 guards, 6 playable agents
server/
  room.ts                 authoritative per-room simulation (ID gate, jail, clues, barks)
  app.ts                  HTTP + WebSocket hub, static serving, /healthz
  index.ts                CLI entrypoint (PORT, NODE_ENV=production)
src/
  main.ts                 network, prediction, input, touch joystick, HUD, menus, labels
  style.css               toon UI system, phone/landscape responsive rules, jail/dossier UI
  game/
    scene.ts              renderer, lights, office/basement camera modes, low-power tier
    world.ts              office builder incl. badge kiosk and animated ID turnstile
    basement.ts           Holding Cell B-2 diorama: bars, hinged door, vent/duct, security nook
    characters.ts         procedural rigs (agent-specific looks) for agents, NPCs, security
    vision.ts             wall-clipped vision-cone fan meshes
    fx.ts                 confetti, poof clouds, floating comic text
    minimap.ts            2D tactical minimap incl. clues and jailed-agent filtering
    labels.ts             screen-projected DOM nameplates, clue/POI markers and barks
    audio.ts              synthesized SFX + sneaky office-heist music loop
    materials.ts          toon gradient ramp, material caches, outlines, canvas textures
tests/
  logic.test.ts           map, routes, sight, collision, gate/clues/agents data, payouts
  integration.test.ts     room sims incl. ID gate, 3 jail routes, cold cases, WebSocket
  e2e.ts                  desktop + mobile Chromium smoke test of the built game
public/fonts/             bundled Lilita One + Nunito (OFL) for the toon UI
```

## Checks

```bash
npm test               # 19 unit + room simulation + WebSocket integration tests
npm run build          # strict TypeScript + Vite production build
npm run test:e2e       # needs a prior build and Chromium; uses playwright-core
```

`test:e2e` launches headless Chromium (`/usr/bin/chromium` by default; set `CHROMIUM_PATH` to override), loads the built client, verifies the WebGL menu and backstory picker, joins as a desktop agent and a mobile-touch agent in the same room, checks the mobile HUD doesn't overlap and the touch controls appear, drives both players through the badge kiosk and ID turnstile (keyboard on desktop, joystick + touch buttons on mobile), verifies movement sync in both directions, taps the mobile phone-stash button, opens the Dossier on both viewports, forces a catch on both to exercise the basement lockup → key unlock and lockup → phone-call escape flows, checks the mobile jail panel fits the viewport, and fails on any console/page error. Headless software WebGL is slow, so the script allows generous timeouts and uses ~1.7k draw calls by disabling shadows when a software rasterizer is detected.

## Known scope and next steps

This is a complete, polished vertical slice for one office floor, one basement cell, and one game mode — not a live-service product. Sensible next steps if the idea earns more investment:

- More floors/maps and a map-voting lobby, plus persistent accounts, unlocks, and cosmetics.
- Progression, leaderboards, and daily contracts.
- More gadgets (distractions, disguises, smoke, hidden spots, a proper take-down animation).
- Smarter guard pathing and coordinated alerts between guards.
- Real-device performance and battery profiling on low-end phones; the office is intentionally dense with outlined meshes, so merging static furniture geometry and sharing outlines is the first performance pass if real phones struggle.
- Automated visual regression/screenshots on real GPUs; gameplay/layout is covered functionally, not pixel-tested.
- Matchmaking with public rooms, reconnect/resume inside an active contract, moderation/reporting, and rate limits if exposed to the open internet.
