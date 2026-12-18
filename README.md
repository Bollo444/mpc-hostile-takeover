# MPC: Hostile Takeover

A cartoon 3D multiplayer office-stealth game for the browser — built for **desktop and mobile in the same shared room**. Pick an operative with a grudge, print a contractor ID to get past the lobby turnstile, then hunt your assigned target across **three floors and the surrounding grounds** (or crack a cold case from clues hidden around the building and the back lot). Stay off security's detection meter, walk out the front doors to explore the plaza and rear service lane, and ride the lobby elevator out with the payout. The camera offers **four views** — Chase, Close, High and Top-Down — so you can pick what feels comfortable, the HUD cards collapse individually or all at once for more play space, touch controls are **multi-touch** (move with the joystick while tapping buttons), and getting caught means an escort minigame with Big Tony: hide your burner by pattern while he marches you to **Holding Cell B-2**, then outsmart his suspicion checks to escape — the duct always stays available.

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

The game is live at **[mpc-hostile-takeover.onrender.com](https://mpc-hostile-takeover.onrender.com/)**. The `main` branch is connected to a Render Blueprint service, so every push to `main` automatically builds and deploys the included `render.yaml`. Open that URL on your computer and send it (or the in-game **Copy link** invite URL with the room code) to your friend in another city; both enter the **same room code**. No port forwarding, Wi-Fi sharing, or local server needed — the browser automatically uses secure `wss://` on HTTPS.

To set up the same deployment on a fresh Render account:

1. Fork or push this project to your own GitHub repository.
2. Sign in at [dashboard.render.com](https://dashboard.render.com/) → **New** → **Blueprint** and pick that GitHub repo. Render reads `render.yaml` and creates a free Node web service with:
   - **Build command:** `npm ci --include=dev && npm run build` (installs Vite/TypeScript even when `NODE_ENV=production`)
   - **Start command:** `npm start`
   - **Health check:** `/healthz`
   - **Env:** `NODE_ENV=production`
3. Click **Apply** and wait for the build. Render gives you a public `https://...onrender.com` URL.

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
| `W A S D` / arrow keys | Move relative to the view — the third-person camera swings behind your travel direction; the movement basis stays locked for as long as you hold the key |
| `Shift` (hold) | Crouch: move quietly, shrink guard sight range, **vanish behind low cover** (desks, tables, sofas, plants) |
| `Space` (hold) | Sprint: faster, but guards hear you through walls within ~6m |
| `E` | Context action: print ID / scan turnstile / ride elevator / read clue / eliminate target / extract / crawl through the cell duct · also acts natural during a Big Tony stare-down |
| `F` | Lockup: grab Big Tony's key (also `E` / `1`) · cell: unlock the door with the stolen key (also `2`) |
| `Q` | Cell: call your fixer with a hidden burner (also `3`) |
| Arrow keys / `W A S D` during lockup | Enter the three-step burner phone hiding pattern |
| `1` `2` `3` | Jail route shortcuts: duct / stolen key / burner phone |
| `Space` / `Enter` / `E` / `F` / `1` during a stare-down | ACT NATURAL before Big Tony catches on |
| `I` | Open/close the Dossier (agent backstory + target file) |
| `C` | Cycle camera view: Chase → Close → High → Top-Down |
| `H` | Hide/show all side HUD panels for more play space (top strip + prompts stay) |
| `Esc` | Close the Dossier |
| Mouse wheel | Zoom the camera (0.83×–1.35×) |

**Phone / tablet (touch)**

- **Left thumb:** drag anywhere in the bottom-left joystick zone — the stick floats to your thumb. The camera pulls back automatically on tall portrait screens and follows behind your operative just like desktop.
- **True multi-touch:** keep the joystick held with one thumb while tapping `CROUCH`, `SPRINT`, the context `E` button, the Dossier, or jail pattern/prompt buttons with another finger — the joystick stays active the whole time.
- **Right thumb:** `CROUCH` and `SPRINT` toggles plus the big context button (`PRINT ID`, `SCAN ID`, `RIDE` elevators, `CLUE`, `HIT`, `EXTRACT`; it shows `LOCKED` at the elevator bank before you scan in). Burner hiding lives in the lockup panel with four arrow buttons; the HUD phone chip is status-only.
- **Camera & HUD buttons:** tap `📷` in the top strip to cycle camera views, tap the `▾` corner buttons on HUD cards to collapse just that card, or tap the top-strip HUD button to hide every side panel while keeping the top strip, prompts, and touch controls.
- Menus, agent picker, Dossier, result card, and the jail panel (including the arrow pad and **ACT NATURAL** prompt) are all touch-sized and responsive; the minimap stays visible in a compact corner card.
- **Desktop and mobile players use the same room code and the same server room/lobby.** There is no separate mobile mode or server.

### Camera views & collapsible HUD

Pick a camera before clocking in from the **CAMERA VIEW** row on the main menu, or cycle in-game with `C` / the `📷` button in the top strip. Your choice is saved in the browser.

- **CHASE** — classic behind-the-agent view at shoulder height (the default).
- **CLOSE** — tighter over-the-shoulder framing; makes your operative larger on screen.
- **HIGH** — raised, wider angle over desks and walls for spotting guards and targets sooner.
- **TOP-DOWN** — overhead tactical view of the room around you.

The camera still turns behind your operative, keeps movement camera-relative, and wheel zoom works in every view. The basement holding cell keeps its dedicated framing.

For more screen real estate, each HUD card (`objective`, `security`, `cash`, `minimap`) has a small `▾` toggle in its corner: collapsing a card turns it into a compact summary pill so key info stays visible. The top-strip **HIDE HUD** button (or `H`) hides the side stacks, minimap, feed, and desktop controls strip completely — the top strip, interact prompt, alerts, and touch controls remain so you can restore it with one tap or `H`. Panel and hide-HUD preferences are saved between sessions too.

### The contract loop

1. **Clock in & get badged.** You spawn in the south entry lobby. You cannot enter the office or use the elevators without an ID: stand at the **Badge Kiosk** (west side of the lobby) and press `E` / tap the context button to print a contractor ID, then walk to the **ID Checkpoint turnstile** and press `E` / tap it to scan in. The turnstile arms swing open and the access lamps turn green. Movement is clamped at the turnstile until you scan; once badged, the elevator bank on the lobby's west wall (`E`) takes you up to **Floor 2** or **Floor 3**.
2. **Read the objective card.** Your first contract is always a known target, marked by a red floor ring, bobbing arrow, label, and minimap ring. The card names the floor your target is on — follow it up the elevators or out into the grounds if needed. Later contracts can be **cold-case contracts** (`mystery`): the target is hidden until you find three clues.
3. **Cold-case clues.** Follow the three pulsing yellow **CLUE** beacons and minimap diamonds across the ground floor, the upper floors, and the outdoor grounds/back lot. Stand next to one on its floor and press `E` to read it — clues reveal the target's role, first name/zone, and finally their full name. The clue tracker on the objective card shows progress and the latest clue text.
4. **Get close and eliminate.** Press `E` within about 2m of your identified target while on the same floor. A guard who sees the hit (or hears it nearby) will react; if your target is on another floor, the game tells you where to go.
5. **Stay off the radar.** The **detection meter** shows how close security is to finding you (0–100%), with guard vision cones clipped by walls:
   - **yellow** = patrolling, **orange** = suspicious and walking over to look, **red** = chasing.
   Guards bark as they patrol, investigate, chase, catch, and give up — when a guard loses interest he mutters *"I'm seeing things again… must be the coffee."* and walks back to his route.
6. **Extract.** After eliminating your target, reach the glowing green extraction zone in the **Ground Floor lobby** (take an elevator down from the upper floors first) and press `E` to close the contract:
   - **$60,000** base retainer
   - **+$25,000** ghost bonus for never being spotted/chased during the contract
   - **+ up to $15,000** speed bonus for closing under 2½ minutes
7. **Next contract.** Hit `Next Contract` (or `Walk It Off`, then the button on the objective card). Eliminated targets are replaced by fresh "hires" once the unassigned pool runs dry.

### Caught? Welcome to Holding Cell B-2

If security reaches you during a chase, you lose your ghost bonus and the 3D view switches to a dedicated basement set (third-person camera behind your operative) with a barred cell, Big Tony's security nook, and a flickering cell lamp. Your contract stays active — you just have to get back onto the floor.

**The escort (lockup — 6.5s).** There is no pre-catch phone stashing anymore: you can only hide your burner while Big Tony is marching you down the stairs. During the 6.5s lockup countdown:

1. **Grab Big Tony's key early.** For the first 3.2s, press `F` (or `E` / `1` / the red **GRAB THE KEY** button). A stolen key survives booking and unlocks the **stolen key** route (1.2s) in the cell.
2. **Hide your burner with the three-step pattern.** A random sequence of three arrows is displayed in the lockup panel. Tap the matching arrow buttons (or press the matching arrow/WASD keys) in order before lockup ends. Complete it and the burner is hidden on your body, unlocking the **Call your fixer** route (3.6s) in the cell. One wrong arrow — or ignoring the pattern until booking — and Big Tony sees the fumble and confiscates the burner for this contract. A spent burner gets no pattern on later trips; a new contract gives you a fresh one.
3. **The duct is always there.** The cell has a glowing vent cover on the back wall. Press `E` / tap the duct button and crawl out (4.2s). It is never permanently locked out, no matter what happened during lockup.

**Big Tony is watching (suspicion + reaction checks).** In the cell, the **BIG TONY'S SUSPICION** meter fills while you work an escape: duct `9.5/s`, key `14/s`, phone `11/s`, and stealing his key starts you at 22% suspicion. When suspicion reaches 28% (after a short 1.1s cooldown), Tony stares at the cell for 2.4s: **ACT NATURAL** (`Space`/`Enter`/`E`/`F`/`1` or the big button on touch).

- **Act natural in time:** the check clears, suspicion drops by 24, and the escape resumes.
- **Miss the stare-down:** suspicion jumps by 34, your escape is interrupted, and Tony takes back his stolen key (if you were using the key) or confiscates the hidden burner (if you were on the phone). The duct stays retryable.
- **Hit 100% suspicion:** Tony tears the cell apart in a 2.4s shakedown, resets suspicion to 40%, takes the key, and cancels your current attempt. Wait for him to back off, then try again.
- The meter slowly cools down while you sit still, and **ACT NATURAL** prompts must be answered before the timer empties — keeping the escape interactive instead of a free timer.

Every escape route puts you back on the office floor near the lobby with a short grace period and your contract/target intact. Big Tony stays behind to sip his coffee.

### Tips

- Low cover stops movement but **not** standing sight. Standing at a desk in a guard's cone fills the meter; crouching there makes you fully hidden.
- Walls and tall cabinets (file shelves, server racks, lockers, vending machines) block sight for everyone.
- A guard's cone only looks forward. Slip behind them and walk (not sprint) away.
- Sprinting is useful for escaping a chase, but it is noisy. Crouching is silent.
- In the cell, watch the **BIG TONY'S SUSPICION** meter: start your escape when it's low and keep one finger/key ready to ACT NATURAL the moment he stares. Greedy long attempts at high suspicion trigger repeated checks and shakedowns.
- If Big Tony confiscates or you miss the key, the duct is still guaranteed — answer his checks and crawl out.
- The extraction elevator will always win over a turnstile interaction when you're cashing out.
- **Security routes:** Marge patrols the main corridor and north service corridor; Dwayne loops the cubicle pit and side rooms; Roz covers the boardroom and compliance wing; Big Tony patrols the security room; **Vera** patrols Floor 2; **Otis** patrols Floor 3; **Sarge** walks the exterior loop around the plaza, building perimeter, and back service lane. Guards only see, hear, and chase agents on their own floor/area.

## The building & grounds

Synergy Dynamics HQ now spans **three areas** with 19 coworkers, 7 guards, and 35 clue spots. The server tracks which area each agent, NPC, guard, and clue is in; the client builds a separate world for each floor and switches the renderer, minimap, labels, and markers when you travel.

- **Ground Floor & Grounds (`64 × 48` tiles, 128m × 96m)** — the enlarged office interior plus an outdoor ring you can walk around:
  - **Entry lobby** — spawn point, badge kiosk, turnstile checkpoint, reception, elevator bank up to Floors 2/3, and the green extraction zone.
  - **Interior** — expanded **Break Room**, **IT / server room**, **Executive suite**, **The Pit**, **Boardroom**, **Compliance**, **Records**, and **Security** (Big Tony, lockers, CCTV, vending).
  - **Front of the building** — walk out the open **front doors** onto the plaza: parking spots with cars, street, sidewalk, benches, picnic tables, pond with fountain, hedges, and the **Snack Attack food truck** with chef Marco Buns. **Sarge** patrols the outdoor loop.
  - **Back of the building** — follow the perimeter path around either side to the rear service lane: loading dock with pallets, crates, dumpsters, delivery trucks and vans, tool shed, back garden, and hedges. The **back staff door** is locked and decorative — use the front doors. Delivery driver Diesel Vane, facilities lead Hattie Overtime, and groundskeeper Fern Oasis work around the grounds.
  - Outdoor **trees** block sight when standing, **hedges** block movement and sight, the **pond** blocks movement, and picnic tables/benches count as low cover.
- **Floor 2 · Legal & Finance (`40 × 26` tiles)** — Legal Department, Finance, Compliance, Conference room, Bullpen, Marketing, Lounge, Archive, elevator foyer, and guard **Vera**. Coworkers Brenda Volt, Mona Clause, Sasha Sterling, and Juno Ledger work here.
- **Floor 3 · Executive & R&D (`40 × 26` tiles)** — R&D Lab, Executive suite, Sky Boardroom, Studio, Atrium, Sky Lounge, Vault, Break Room, elevator foyer, and guard **Otis**. Ivy Sterling, Orson Byte, and Gala Soiree work here.
- **Elevators** — two doors on every floor. On the ground floor they sit on the lobby's west wall (visible only to badged agents); upper floors have a foyer bank (one door down, one across to the other floor). Stand at a door and press `E` / tap `RIDE`: travel clears guard heat, gives a short grace period, and is refused while a guard is actively chasing you. Unbadged agents cannot use the elevators.
- **Basement holding area** — a separate cartoon diorama far below/away from the office building: cells with bars, a hinged door with padlock, cot, toilet, high barred window, duct and pipes, Big Tony's security desk with CRT/donuts/chair, and stairs signposted back to the office.

The basement is only rendered for the jailed player; other agents never see a jailed player's puppet or minimap dot. The scene is cel-shaded with four-band toon ramps, inverted-hull ink outlines, hard drop shadows (disabled automatically on touch/software rendering for performance), chunky decals, motivational posters, and synthesized WebAudio music/SFX (no external art or audio assets).

## Multiplayer and networking

- **Server authoritative**: `server/room.ts` runs a 30 Hz simulation and broadcasts targeted snapshots at 15 Hz. It owns movement, the ID gate, contracts, mystery clue generation, guard AI, detection, catches, jail timers/escape progress, the lockup phone-hiding pattern, Big Tony's suspicion checks/shakedowns, payouts, and target assignment.
- **Client prediction**: the client uses the same shared collision map (`shared/map.ts`, including the lobby gate clamp and `movePlayer`) and constants to move immediately on input, sends input at 20 Hz, and soft-reconciles against snapshots.
- **Desktop + mobile together**: both render paths talk to the same WebSocket room server. Touch detection only changes input and rendering quality/camera framing; game state is identical. Rooms are created on demand by code, capped at 8 agents, and deleted when empty.
- **Protocol**: small JSON messages over WebSocket (`shared/protocol.ts`). Player names, room codes, and agent ids are sanitized; input and message size limits are enforced server-side.
- **Security model for a party game**: the server validates actions (target ownership, ranges, clue pickup, check-in, jail routes, extraction zone) and ignores client positions. It does not prevent someone from writing a custom client that lies about its input.

## Project layout

```
index.html                page shell: canvas, HUD, menus, jail overlay, dossier, touch controls
shared/
  map.ts                  three area maps + travel points, collision, gate clamp, sight, raycast, A*
  contracts.ts            payouts, detection/speed tuning, jail timings, shared enums
  clues.ts                35 validated cross-area clue spots, deterministic clue picking, zone names
  protocol.ts             client/server message + area-aware snapshot types, sanitizers
  roster.ts               19 NPC targets (bio/sin + looks + routes), 7 guards, 6 playable agents
server/
  room.ts                 authoritative per-room simulation (ID gate, elevators, jail, clues, barks)
  app.ts                  HTTP + WebSocket hub, static serving, /healthz
  index.ts                CLI entrypoint (PORT, NODE_ENV=production)
src/
  main.ts                 network, prediction, input, touch joystick, HUD, menus, labels
  style.css               toon UI system, collapsible HUD, phone/landscape responsive rules, jail/dossier UI
  game/
    scene.ts              renderer, lights, per-area worlds, four camera presets, basement mode, low-power tier
    world.ts              builders for ground floor + exterior grounds and both upper floors
    basement.ts           Holding Cell B-2 diorama: bars, hinged door, vent/duct, security nook
    characters.ts         procedural rigs (agent-specific looks) for agents, NPCs, security
    vision.ts             wall-clipped vision-cone fan meshes
    fx.ts                 confetti, poof clouds, floating comic text
    minimap.ts            per-area 2D tactical minimap incl. elevators, clues, and jailed-agent filtering
    labels.ts             screen-projected DOM nameplates, clue/POI markers and barks
    audio.ts              synthesized SFX + sneaky office-heist music loop
    materials.ts          toon gradient ramp, material caches, outlines, canvas textures
tests/
  logic.test.ts           area maps, connectivity, travel, exterior routes, clues, payouts
  integration.test.ts     room sims incl. ID gate, elevators, floors, 3 jail routes, cold cases, WebSocket
  e2e.ts                  desktop + mobile Chromium smoke test of the built game
public/fonts/             bundled Lilita One + Nunito (OFL) for the toon UI
```

## Checks

```bash
npm test               # 24 unit + room simulation + WebSocket integration tests
npm run build          # strict TypeScript + Vite production build
npm run test:e2e       # needs a prior build and Chromium; uses playwright-core
```

`test:e2e` launches headless Chromium (`/usr/bin/chromium` by default; set `CHROMIUM_PATH` to override), loads the built client, verifies the WebGL menu, backstory picker and four camera options, joins as a desktop agent and a mobile-touch agent in the same room, checks the chase camera starts behind the agent and swings behind movement, cycles Close/High/Top-Down views on desktop and touch, collapses HUD cards and verifies hide-HUD mode leaves the top strip and controls usable, verifies the mobile HUD doesn't overlap and true multi-touch lets a second finger toggle `SPRINT` mid-joystick without stopping movement, drives both players through the badge kiosk and ID turnstile, verifies movement sync in both directions, rides the elevator up to Floor 2 and back, walks out the front doors onto the plaza, checks the back service lane renders, opens the Dossier on both viewports, forces a catch on both to exercise lockup key grab + ignored/correct phone patterns, Big Tony's suspicion checks with `ACT NATURAL`, the desktop key escape and mobile phone escape, checks the mobile jail panel fits the viewport, and fails on any console/page error. Headless software WebGL is slow, so the script reacts on server state for timed jail prompts and allows generous DOM timeouts.

## Known scope and next steps

This is a complete, polished vertical slice for a three-floor office, surrounding grounds and back lot, one basement cell, and one game mode — not a live-service product. Sensible next steps if the idea earns more investment:

- Additional buildings/rooftops and a map-voting lobby, plus persistent accounts, unlocks, and cosmetics.
- Progression, leaderboards, and daily contracts.
- More gadgets (distractions, disguises, smoke, hidden spots, a proper take-down animation).
- Smarter guard pathing and coordinated alerts between guards.
- Real-device performance and battery profiling on low-end phones; the office is intentionally dense with outlined meshes, so merging static furniture geometry and sharing outlines is the first performance pass if real phones struggle.
- Automated visual regression/screenshots on real GPUs; gameplay/layout is covered functionally, not pixel-tested.
- Matchmaking with public rooms, reconnect/resume inside an active contract, moderation/reporting, and rate limits if exposed to the open internet.
