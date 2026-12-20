# MPC: Hostile Takeover

A RimWorld-inspired top-down 2D multiplayer office-stealth game for the browser — built for **desktop and mobile in the same shared room**, with the original classic 3D office still selectable in Settings. The default presentation is a warm, muted colony-sim diorama: orthographic north-up Canvas2D tile world, procedural pawns and portraits, an **inspect pane**, **colonist bar**, **alerts**, **command bar**, and a reskinned rim-style HUD over the exact same multiplayer gameplay and server rules. Pick an operative with a grudge, choose from **five escalating missions**, print a contractor ID to get past the lobby turnstile (or find an unofficial way in — two loose windows and a service vent around the grounds), then hunt your assigned target across **five floors and the surrounding grounds** (or crack a cold case from clues hidden around the building and the back lot). Stay off security's detection meter, explore the higher-tech and penthouse floors, walk out the front doors to explore the plaza and rear service lane, and ride the lobby elevator out with the payout. In the default **Rim-style 2D** view you pan, zoom, tap or click pawns to inspect them, and watch guard vision cones sweep across the cached tile map; switch Settings → **View style** to **Classic 3D** for the original cel-shaded game with **four camera views** (Chase, Close, High, Top-Down) and free-orbit touch camera. HUD cards collapse individually or all at once for more play space (touch starts compact), and touch controls are **multi-touch** (move with the joystick while tapping buttons) with an optional left-handed layout.

Getting caught is now a full mission consequence. Early catches **restart the mission from the very beginning at the lobby, before you get an ID**, and every mission gives you a limited number of tries. On the last try security calls **911**, the mission fails, and Big Tony marches you to **Holding Cell B-2**. Hide your burner during lockup, then pick your way out: **steal Big Tony’s keys while he sleeps behind the bars** and unlock the cell, bribe him `$5,000` while he is awake, call a fixer with a hidden burner, or crawl the always-available duct — then take a new mission from the board.

The office is a battlefield. Mind the carpet.

> **Where the project stands:** see [`STATUS.md`](./STATUS.md) for the verified source of truth — current capabilities, check results, known limitations, and next steps.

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
| `W A S D` / arrow keys | Move relative to the view — screen-relative north-up in Rim 2D; camera-relative in Classic 3D (its orbit yaw holds while you move; enable Auto-follow in Settings to trail behind movement) |
| `Shift` (hold) | Crouch: move quietly, shrink guard sight range, **vanish behind low cover** (desks, tables, sofas, plants) |
| `Space` (hold) | Sprint: faster, but guards hear you through walls within ~6m |
| `E` | Context action: print ID / scan turnstile / climb a loose window / crawl the service vent / ride elevator / read clue / eliminate target / extract · cell: crawl through the duct (also `1`) · during a Big Tony stare-down: ACT NATURAL |
| `F` | Cell: steal Big Tony’s keys while he sleeps behind the bars (also `2`), or unlock the cell with the stolen key (also `2`) |
| `Q` | Cell: call your fixer with a hidden burner (also `3`) |
| `B` | Cell: bribe Big Tony `$5,000` while he is awake (also `4`) |
| Arrow keys / `W A S D` during lockup | Enter the three-step burner phone hiding pattern |
| `1` `2` `3` `4` | Jail route shortcuts: duct / steal or use keys / burner phone / bribe |
| `Space` / `Enter` / `E` / `F` / `1` during a stare-down | ACT NATURAL before Big Tony catches on |
| `M` | Open/close the Mission Board |
| `I` | Open/close the Dossier (agent backstory + target file) |
| `C` | Classic 3D: cycle camera view Chase → Close → High → Top-Down (Rim 2D stays fixed north-up) |
| `R` | Recenter on your operative (Rim 2D) / behind them with default pitch + zoom (Classic 3D) |
| `H` | Hide/show all side HUD panels for more play space (top strip + prompts stay) |
| `Esc` | Close the Mission Board, Dossier, or Settings |
| Mouse wheel | Zoom in/out (2D map zoom / 3D camera distance) |
| Click a pawn (Rim 2D) | Inspect that agent, staff member or guard |
| `⚙` / Settings | View style (Rim-style 2D / Classic 3D), look sensitivity, invert Y, auto-follow camera, left-handed controls, HUD size, graphics quality |

**Phone / tablet (touch)**

- **Left thumb (movement):** drag anywhere in the left joystick zone — the stick floats to your thumb. Input has a small deadzone and response curve so tiny jitter does not twitch movement, and stick direction always matches the current camera view. Turn on **Left-handed controls** in Settings to mirror the layout.
- **Right thumb (camera/map):** in Rim 2D drag the right side to pan the map, pinch with two fingers to zoom, tap a pawn to inspect, and double-tap the right side or tap 🎯 to recenter. In Classic 3D drag to orbit around your operative, pinch to zoom, and double-tap/🎯 to recenter behind them. Movement always matches what you see.
- **True multi-touch:** keep the joystick held with one thumb while orbiting or tapping `CROUCH`, `SPRINT`, the context `E` button, the Dossier, or jail pattern/prompt buttons with another finger — the joystick stays active the whole time.
- **Action buttons:** `CROUCH`, `SPRINT`, `🎯` recenter, and the big context button (`PRINT ID`, `SCAN ID`, `WINDOW`, `VENT`, `RIDE` elevators, `CLUE`, `HIT`, `EXTRACT`; it shows `LOCKED` at the elevator bank before you scan in). Burner hiding lives in the lockup panel with four arrow buttons; the HUD phone chip is status-only. In the cell, touch buttons cover stealing keys while Big Tony sleeps, unlocking with the key, bribe, fixer call, duct, ACT NATURAL, and give up.
- **Camera & HUD buttons:** in Classic 3D tap `📷` in the top strip to cycle camera views; tap `▾` on HUD cards to expand/collapse that card, or tap the top-strip HUD button to hide every side panel while keeping the top strip, prompts, and touch controls. Touch layouts start with the objective/security/cash cards collapsed to summary pills and the minimap visible; off-screen arrows point to the target, clues, idle/patrol guards, and extraction.
- **First-run touch tutorial** explains movement + camera/map controls and can be dismissed; `⚙` opens Settings (view style, sensitivity, invert Y, auto-follow, left-handed layout, HUD size, graphics quality).
- Menus, agent picker, Mission Board, Dossier, result card, and the jail panel (including the arrow pad, sleep mood, and **ACT NATURAL** prompt) are all touch-sized and responsive; the minimap stays visible in a compact corner card.
- **Desktop and mobile players use the same room code and the same server room/lobby.** There is no separate mobile mode or server.

### Rim-style presentation (default) & Classic 3D

The game keeps its exact multiplayer office-stealth rules, networking, maps, missions, detection and jail flow — only the presentation layer changed. **Rim-style 2D** is the default for new and existing players; Settings → **View style** switches between **Rim-style 2D** and **Classic 3D**, and the choice is saved in the browser.

**What the Rim-style 2D view gives you**

- **Top-down north-up tile diorama:** the full ground floor + grounds, Floors 2–5, and Holding Cell B-2 are drawn procedurally in Canvas2D with a warm muted RimWorld-like palette (grass, pavement, plank/carpet floors, block walls, desks, tables, sofas, cabinets, trees, hedges, pond, parked cars, badge kiosk, turnstiles, loose windows, the north service vent, elevator doors and extraction pad). No external art assets are used.
- **Procedural pawns:** every agent, staff NPC and guard uses their roster outfit, shirt, accent, pants, skin, hair and glasses (guards get caps and badges; Big Tony is bulkier with his cell guard mood), with walking bob, crouch/sprint poses, held items and thought/status bubbles. Guard sight cones glow amber when suspicious and red in a chase; clues pulse gold; eliminate/caught/contract events pop rings, puffs and floating text.
- **Inspect pane:** click/tap any pawn (or pick from the colonist bar) to see a procedural portrait, faction/role/status, a contextual detail line, and two bars (e.g. detection + contract, or alert + distance). Your own agent is selected by default.
- **Colonist bar:** agents on your current floor appear across the top on desktop with procedural portrait buttons; selecting another co-op agent updates the inspect pane.
- **Alerts:** a desktop alert list surfaces the current priority — print ID / scan turnstile / grounds breach, guard chasing or suspicious, extraction ready, target on this floor or another floor, unread clues, 911/closed contract — with an “all quiet” fallback.
- **Command bar & clock:** desktop bottom buttons for Missions (`M`), Dossier (`I`), Recenter (`R`) and Settings; a workday clock appears in the top strip. The existing HUD cards, minimap, labels, barks, off-screen arrows, feed, toasts, menus and overlays are reskinned to match the dark slate/brown, thin-bordered rim look.
- **Camera:** fixed north-up; the camera follows your agent smoothly. `W A S D` / arrows are screen-relative (up is north). Mouse wheel or pinch zooms. On touch, drag the right side to pan the map (it decays back to your agent once you move), pinch to zoom, tap a pawn to inspect, and double-tap right side or tap 🎯 to recenter. Desktop `R` recenters and resets zoom.
- **Paused/tab-hidden safety:** static tiles and props are rendered once per area into an offscreen cache and cropped/blitted per frame; dynamic pawns, cones, clues, markers and effects draw on top (culled to the viewport, with a CSS vignette instead of per-frame canvas gradients and a 1× canvas backing store on high-DPI phones). The inactive 3D world/rig updates are skipped in Rim mode so gameplay/latency stays identical to Classic 3D. Movement input is streamed at 20 Hz independently of the render loop and sent immediately on key/touch direction changes, so slow frames never freeze or delay movement until release.
- **Dismissible, compact notifications & stats:** toast notices, the context prompt, feed updates and the player stat cards (objective, security, inspect, alerts) each have a corner **×** to dismiss them; the top-strip HUD button (`H`) restores dismissed cards or hides all panels. On phones cards are smaller and semi-transparent, empty card areas pass touch events through, and the touch-control layer sits so the joystick/pan zones stay usable even when cards, labels or notices are on screen.
- **Idle auto-minimize:** after 8.5 s without input (6.5 s on touch), side cards, the minimap, inspect/alerts panes, feed items, the context prompt and toast notices fold into slim semi-transparent strips to clear the play area. Tap a minimized card strip, press its expand control, or use the HUD toggle (`H`) to reopen and re-read; the HUD folds itself away again after the next idle pause. Opening menus, settings, the dossier or the mission board pauses auto-minimize.

Classic 3D remains fully available from Settings → View style and is still covered by the same e2e suite (camera views, free-orbit/zoom, batching stats, outlines quality).

### Camera views & collapsible HUD

In **Classic 3D**, pick a camera before clocking in from the **CAMERA VIEW** row on the main menu, or cycle in-game with `C` / the `📷` button in the top strip. Your choice is saved in the browser. (In **Rim-style 2D** the view is always top-down north-up; switch View style in Settings to use these presets.)

- **CHASE** — classic behind-the-agent view at shoulder height (the default).
- **CLOSE** — tighter over-the-shoulder framing; makes your operative larger on screen.
- **HIGH** — raised, wider angle over desks and walls for spotting guards and targets sooner.
- **TOP-DOWN** — overhead tactical view of the room around you.

The camera is a free-orbit follow rig: its yaw stays where you put it while you move, and movement is always camera-relative. Touch players orbit by dragging the right side and zoom by pinching; desktop players zoom with the mouse wheel and can recenter with `R`. Portrait phones keep a usable horizontal field of view (instead of a very narrow vertical-FOV view), and the camera pulls in when walls or tall props would block the view. `⚙` Settings exposes view style (Rim-style 2D / Classic 3D), look sensitivity, invert Y, optional slow auto-follow, left-handed touch layout, HUD size, and graphics quality (Auto adapts resolution/outlines to frame rate; Low drops ink outlines and renders at a lower resolution scale). The basement holding cell keeps its dedicated framing.

For more screen real estate, each HUD card (`objective`, `security`, `cash`, `minimap`) has a small `▾` toggle in its corner: collapsing a card turns it into a compact summary pill so key info stays visible. On touch devices the objective, security, and cash cards start collapsed and the minimap stays visible. The top-strip **HIDE HUD** button (or `H`) hides the side stacks, minimap, feed, and desktop controls strip completely — the top strip, interact prompt, alerts, off-screen indicators, and touch controls remain so you can restore it with one tap or `H`. Panel and hide-HUD preferences are saved between sessions too, and Settings → HUD size scales the HUD cards.

### Five missions on the board

Open the **Mission Board** with `M`, the 🎯 **MISSIONS** button in the top strip, the button on the objective card, or the button on a mission result. Each mission unlocks by closing the previous one; completed missions stay replayable. Picking a mission restarts you at the **ground-floor lobby with no ID** and fresh tries. Check the board in-game for the full briefs; the ladder is:

| # | Mission | Difficulty | Floor | Target | Tries | Payout scale |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **Badge Run** | EASY | Ground | Known target | 4 | ×1 |
| 2 | **Paper Trail** | STANDARD | Floor 2 | Cold case · 2 clues | 3 | ×1.25 |
| 3 | **Boardroom Coup** | HARD | Floor 3 | Cold case · 3 clues | 3 | ×1.5 |
| 4 | **Ghost Protocol** | VERY HARD | Floor 4 | Cold case · 3 clues | 2 | ×2 |
| 5 | **Skyfall** | NIGHTMARE | Floor 5 | Cold case · 3 clues | 1 | ×2.75 |

The payout scale multiplies the base retainer, ghost bonus, and speed bonus. Guards also get sharper each mission: sight range scales from 0.82× on Badge Run up to 1.35× on Skyfall, and chase speed from 0.9× to 1.2×. Target selection prefers the mission’s home floor and falls back to the full roster if that floor is exhausted. Failing a mission keeps your cash, clears the contract, and lets you pick another mission (or replay the failed one) from the board.

### The contract loop

1. **Clock in & get badged — or find a breach.** You spawn in the south entry lobby. The intended route needs an ID: stand at the **Badge Kiosk** (west side of the lobby) and press `E` / tap the context button to print a contractor ID, then walk to the **ID Checkpoint turnstile** and press `E` / tap it to scan in. The turnstile arms swing open and the access lamps turn green. Movement is clamped at the turnstile until you scan; once badged, the four elevator doors on the lobby's west wall (`E`) take you up to **Floors 2, 3, 4, and 5**. **Unofficial entries:** walk the grounds around either side of the building to find two **Loose Windows** (west gym wall and east loading-bay wall) or crawl the **Service Vent** in the north service lane. Stand at the marked fixture and press `E` / tap the context button: a loose window drops you inside the ground floor without a badge (elevators stay locked without one), and the vent drops you on a random safe interior floor and lets you use the service elevators to get back down (one crawl per mission attempt; it jams after). Breaches are refused while security is chasing you.
2. **Read the objective card.** **Badge Run** (the first mission) is a known target, marked by a red floor ring, bobbing arrow, label, and minimap ring. Later missions are **cold-case missions** (`mystery`): Paper Trail hides the target behind 2 clues; Boardroom Coup, Ghost Protocol, and Skyfall hide it behind 3 clues. The card names the mission, tries left, and target floor — follow the elevators or go out into the grounds if needed.
3. **Cold-case clues.** Follow the pulsing yellow **CLUE** beacons and minimap diamonds across the ground floor, upper floors, and outdoor grounds/back lot. Stand next to one on its floor and press `E` to read it — clues reveal the target's role, first name/zone, and finally their full name. The clue tracker on the objective card shows progress and the latest clue text.
4. **Get close and eliminate.** Press `E` within about 2m of your identified target while on the same floor. A guard who sees the hit (or hears it nearby) will react; if your target is on another floor, the game tells you where to go.
5. **Stay off the radar.** The **detection meter** shows how close security is to finding you (0–100%), with guard vision cones clipped by walls:
   - **yellow** = patrolling, **orange** = suspicious and walking over to look, **red** = chasing.
   Guards bark as they patrol, investigate, chase, catch, and give up — when a guard loses interest he mutters *"I'm seeing things again… must be the coffee."* and walks back to his route. Higher missions make guards see farther and chase faster.
6. **Extract.** After eliminating your target, reach the glowing green extraction zone in the **Ground Floor lobby** (take an elevator down from the upper floors first) and press `E` to close the contract. Payouts are multiplied by the mission’s payout scale:
   - **$60,000 × scale** base retainer
   - **+$25,000 × scale** ghost bonus for never being spotted/chased during the contract
   - **+ up to $15,000 × scale** speed bonus for closing under 2½ minutes
   - A failed mission pays **$0**.
7. **Next mission.** Hit the **Mission Board** button on a result card (or press `M` at any time) and choose an unlocked mission or replay a completed/current one. Each pick restarts at the ground-floor lobby with no ID and fresh tries. Eliminated targets are revived/released or replaced by fresh "hires" so every mission has a valid mark.

### Caught? Tries, 911, and Holding Cell B-2

Every mission has a fixed number of tries: **4** on Badge Run, **3** on Paper Trail and Boardroom Coup, **2** on Ghost Protocol, and **1** on Skyfall. Each guard catch uses one try.

**Early catches (tries left):** the mission restarts **from the very beginning** — back at the ground-floor lobby spawn, with **no ID**, no lobby access, a fresh target and clues, a reset timer, and spawn grace. You keep the same mission and your cash; the mission attempt counter goes up. This repeats until the last try.

**Last try (911):** security calls 911, the mission is marked **failed**, the target is released, and any payout is $0. The 3D view switches to the dedicated basement set for the trip to **Holding Cell B-2** (third-person camera behind your operative; barred cell, Big Tony’s security nook, flickering cell lamp). The failed-result overlay waits until you leave the cell; after that you take a new mission from the board. Your cash carries over, and the failed mission does not come back after a jailbreak.

**The escort (lockup — 5.2s).** Big Tony’s keys stay on his belt until you are behind bars, so there is no lockup key grab. You can only hide your burner while he marches you down the stairs:

- **Hide your burner with the three-step pattern.** A random sequence of three arrows is displayed in the lockup panel. Tap the matching arrow buttons (or press the matching arrow/WASD keys) in order before lockup ends. Complete it and the burner is hidden on your body, unlocking the **Call your fixer** route in the cell. One wrong arrow — or ignoring the pattern until booking — and Big Tony sees the fumble and confiscates the burner for this mission. A spent or confiscated burner gets no pattern on later trips; taking a new mission gives you a fresh one.

**Picking your way out of the cell:**

- **Steal Big Tony’s keys while he sleeps behind the bars** (`F` / `2` or the cell button; 1.6s). Big Tony cycles between **awake for 5.2s and asleep for 5.4s** at his desk; the cell HUD shows his mood, a sleep countdown, and whether the steal is available. You can only start the steal while he is asleep. If he wakes mid-reach, the attempt cancels and suspicion rises by 26. A completed steal puts the key ring in your hand and raises suspicion by 22. Then **unlock the cell** (`F` / `2` or the button; 1.2s) — the jingling keys draw a reaction check. If Big Tony catches you with the key, he snatches it back; wait for another nap or use another route.
- **Bribe Big Tony** (`B` / `4` or the button; costs `$5,000`; 1.5s). Only works while he is **awake** and you have the cash; he can’t take a bribe while asleep, and the cash is only deducted when the bribe completes. If he dozes off mid-bribe, the attempt cancels with no charge.
- **Call your fixer** (`Q` / `3` or the button; 3.6s). Requires a burner hidden during lockup. One use per mission; a spent burner cannot be hidden again until you take a new mission.
- **Crawl through the duct** (`E` / `1` / `Space` or the button; 4.2s). Always available and retryable, no matter what happened during lockup or earlier attempts.
- **Give up & take the charge** ends jail immediately and leaves the mission failed with no payout, so you can go straight back to the mission board.

No escape route restores the failed contract. Escaping puts you back near the lobby with a short grace period, opens the failed-result overlay, and leaves Big Tony behind to sip his coffee while you pick the next mission.

**Big Tony is watching (suspicion + reaction checks).** In the cell, the **BIG TONY’S SUSPICION** meter fills while an escape channel is running: duct `9.5/s`, key `14/s`, phone `11/s` (stealing and bribing add no per-second suspicion once started). When suspicion reaches 28% (after a short 1.1s cooldown), Tony stares at the cell for 2.4s and wakes up if he was asleep: **ACT NATURAL** (`Space`/`Enter`/`E`/`F`/`1` or the big button on touch).

- **Act natural in time:** the check clears, suspicion drops by 24, and the escape resumes.
- **Miss the stare-down:** suspicion jumps by 34, your escape is interrupted, and Tony takes back your stolen key (if you were using the key) or confiscates the hidden burner (if you were on the phone). The duct stays retryable.
- **Hit 100% suspicion:** Tony tears the cell apart in a 2.4s shakedown, resets suspicion to 40%, takes the key, and cancels your current attempt. Wait for him to back off, then try again.
- The meter slowly cools down while you sit still, and **ACT NATURAL** prompts must be answered before the timer empties — keeping the escape interactive instead of a free timer.

### Tips

- Low cover stops movement but **not** standing sight. Standing at a desk in a guard's cone fills the meter; crouching there makes you fully hidden.
- Walls and tall cabinets (file shelves, server racks, lockers, vending machines) block sight for everyone.
- A guard's cone only looks forward. Slip behind them and walk (not sprint) away.
- Sprinting is useful for escaping a chase, but it is noisy. Crouching is silent.
- Each catch before the last one sends you back to the lobby without an ID, so budget time for the walk back through the kiosk and turnstile — or reach a loose window or the service vent from the grounds. On Skyfall there is only one try — one mistake is 911.
- In the cell, watch Big Tony’s mood and sleep countdown: start the key steal early in his nap, then unlock immediately because the key ring leaves you at 22% suspicion. If he wakes mid-steal, the attempt cancels — wait for the next nap.
- If Big Tony confiscates the burner or takes the key back, the duct is still guaranteed — answer his checks and crawl out. A `$5,000` bribe works only while he is awake.
- Replaying an earlier mission keeps its lower payout but is a safer way to practice; pushing up the ladder raises payout scale and guard sharpness while cutting tries.
- The extraction elevator will always win over a turnstile interaction when you're cashing out.
- **Security routes:** Marge patrols the main corridor and north service corridor; Dwayne loops the cubicle pit and side rooms; Roz covers the boardroom and compliance wing; Big Tony patrols the security room; **Vera** patrols Floor 2; **Otis** patrols Floor 3; **Holt** patrols Floor 4; **Nyx** patrols Floor 5; **Sarge** walks the exterior loop around the plaza, building perimeter, and back service lane. Guards only see, hear, and chase agents on their own floor/area.

## The building & grounds

Synergy Dynamics HQ now spans **five floors plus the surrounding grounds** with 23 coworkers, 9 guards, and 50 clue spots. The server tracks which area each agent, NPC, guard, and clue is in; the client builds a separate world for each floor and switches the renderer, minimap, labels, and markers when you travel.

- **Ground Floor & Grounds (`64 × 48` tiles, 128m × 96m)** — the enlarged office interior plus an outdoor ring you can walk around:
  - **Entry lobby** — spawn point, badge kiosk, turnstile checkpoint, reception, elevator bank up to Floors 2/3/4/5, and the green extraction zone.
  - **Interior** — expanded **Break Room**, **IT / server room**, **Executive suite**, **The Pit**, **Boardroom**, **Compliance**, **Records**, and **Security** (Big Tony, lockers, CCTV, vending).
  - **Front of the building** — walk out the open **front doors** onto the plaza: parking spots with cars, street, sidewalk, benches, picnic tables, pond with fountain, hedges, and the **Snack Attack food truck** with chef Marco Buns. **Sarge** patrols the outdoor loop.
  - **Back of the building** — follow the perimeter path around either side to the rear service lane: loading dock with pallets, crates, dumpsters, delivery trucks and vans, tool shed, back garden, and hedges. The **back staff door** is locked and decorative — use the front doors or an unofficial entry. Delivery driver Diesel Vane, facilities lead Hattie Overtime, and groundskeeper Fern Oasis work around the grounds.
  - **Unofficial entries (breach routes)** — two **Loose Windows** leak through the west gym wall (approach from the west side path) and the east loading-bay wall (approach from the east side path), dropping you onto the ground floor interior without printing an ID. The **Service Vent** on the north service lane wall drops you at a safe spot on a random floor, unlocks elevator rides for that attempt so you can get back down, and jams after one crawl per mission attempt; it's also marked on the minimap and edge indicators alongside the windows. All breach interactions use the standard context prompt (`CLIMB IN` / `CRAWL IN`) and emit a feed event. Breaches do not grant lobby/elevator access, clear when a mission restarts or a catch resets you to the lobby, and are refused while a guard is actively chasing you.
  - Outdoor **trees** block sight when standing, **hedges** block movement and sight, the **pond** blocks movement, and picnic tables/benches count as low cover.
- **Floor 2 · Legal & Finance (`40 × 26` tiles)** — Legal Department, Finance, Compliance, Conference room, Bullpen, Marketing, Lounge, Archive, elevator foyer, and guard **Vera**. Coworkers Brenda Volt, Mona Clause, Sasha Sterling, and Juno Ledger work here.
- **Floor 3 · Executive & R&D (`40 × 26` tiles)** — R&D Lab, Executive suite, Sky Boardroom, Studio, Atrium, Sky Lounge, Vault, Break Room, elevator foyer, and guard **Otis**. Ivy Sterling, Orson Byte, and Gala Soiree work here.
- **Floor 4 · Cyber & Robotics (`40 × 26` tiles)** — Data Center, Robotics Lab, Forensics Lab, VR Testing Range, Control Room, Evidence Locker, Night-Shift Canteen, elevator foyer, and guard **Holt**. Echo Tanaka and Pixel Osei work here. Extra set dressing includes hologram emitters on the lab tables, glowing cyber floor strips, overhead cable conduits, foyer wall displays, and server-rack detail.
- **Floor 5 · Sky Vault (`40 × 26` tiles)** — Chairman’s Suite, Sky Boardroom, Sky Vault, Sky Lounge, Observatory, Security Ops, Executive Archive, Sky Kitchen, elevator foyer, and guard **Nyx**. Celeste Vault and Baron Sterling work here. It is dressed as a penthouse: velvet stanchions and ropes, a chandelier, a gold vault door, champagne buckets on the tables, and skyline-facing lounge pieces.
- **Elevators** — 20 travel points across the five floors (four per floor). On the ground floor the doors sit on the lobby's west wall (visible only to badged agents); upper floors have a foyer bank with doors to the other floors and back to the lobby. Stand at a door and press `E` / tap `RIDE`: travel clears guard heat, gives a short grace period, and is refused while a guard is actively chasing you. Unbadged agents cannot use the elevators.
- **Floor detail pass** — every floor now has its own rugs and decals, motivational posters, wall clocks, fire extinguishers, hanging corridor lamps, floor signs, cabinet toppers, and table props (binders and desk fans on Floors 2–3, hologram emitters on Floor 4, champagne buckets on Floor 5).
- **Basement holding area** — a separate cartoon diorama far below/away from the office building: cells with bars, a hinged door with padlock, cot, toilet, high barred window, duct and pipes, Big Tony's security desk with CRT/donuts/chair, and stairs signposted back to the office.

The basement is only rendered for the jailed player; other agents never see a jailed player's puppet or minimap dot. The scene is cel-shaded with four-band toon ramps, inverted-hull ink outlines, hard drop shadows (disabled automatically on touch/software rendering for performance), chunky decals, motivational posters, and synthesized WebAudio music/SFX (no external art or audio assets). Static furniture and architectural meshes are merged per material (including their ink outlines), worlds are built lazily per floor, and an adaptive quality governor lowers render resolution and then suppresses outlines if frame rate stays low; Settings can also force High or Low quality.

## Multiplayer and networking

- **Server authoritative**: `server/room.ts` runs a 30 Hz simulation and broadcasts targeted snapshots at 15 Hz. It owns movement, the ID gate, mission progression and sequential unlocks, per-mission tries and catch resets, 911 failure, contracts, mystery clue generation, guard AI (with mission sight/chase scaling), detection, catches, jail timers/escape progress, Big Tony’s sleep cycle and key steal, lockup phone-hiding pattern, bribe, duct and fixer routes, suspicion checks/shakedowns, scaled payouts, and target assignment.
- **Client prediction**: the client uses the same shared collision map (`shared/map.ts`, including the lobby gate clamp and `movePlayer`) and constants to move immediately on input, sends input at 20 Hz, covers real wall-clock frame time in collision substeps on slow devices, and soft-reconciles against snapshots with a teleport threshold for genuine respawns/area changes.
- **Desktop + mobile together**: both render paths talk to the same WebSocket room server. Touch detection only changes input and rendering quality/camera framing; game state is identical. Rooms are created on demand by code, capped at 8 agents, and deleted when empty.
- **Protocol**: small JSON messages over WebSocket (`shared/protocol.ts`). Player names, room codes, and agent ids are sanitized; input and message size limits are enforced server-side.
- **Security model for a party game**: the server validates actions (target ownership, ranges, clue pickup, check-in, jail routes, extraction zone) and ignores client positions. It does not prevent someone from writing a custom client that lies about its input.

## Project layout

```
index.html                page shell: canvas, HUD, menus, jail overlay, dossier, touch controls
shared/
  map.ts                  five floor/grounds maps + 20 travel points, collision, gate clamp, sight, raycast, A*
  missions.ts             the five escalating mission definitions, order, lookup, and next-mission helpers
  contracts.ts            payouts, detection/speed tuning, mission/jail timings, shared enums
  clues.ts                50 validated cross-area clue spots, deterministic clue picking, zone names
  protocol.ts             client/server message + area-aware snapshot types, missions, jail, sanitizers
  roster.ts               23 NPC targets (bio/sin + looks + routes), 9 guards, 6 playable agents
server/
  room.ts                 authoritative per-room simulation (ID gate, elevators, jail, clues, barks)
  app.ts                  HTTP + WebSocket hub, static serving, /healthz
  index.ts                CLI entrypoint (PORT, NODE_ENV=production)
src/
  main.ts                 network, prediction, input, touch joystick + orbit camera, HUD, settings, menus, labels
  style.css               toon UI system, collapsible HUD, phone/landscape responsive rules, jail/dossier UI
  game/
    scene.ts              renderer, lights, lazy per-area worlds, free-orbit camera rig, quality tiers, basement mode
    indicators.ts         off-screen edge arrows for target, clues, guards, and extraction
    world.ts              builders for ground floor + exterior grounds and all four upper floors
    basement.ts           Holding Cell B-2 diorama: bars, hinged door, vent/duct, security nook
    characters.ts         procedural rigs (agent-specific looks) for agents, NPCs, security
    vision.ts             wall-clipped vision-cone fan meshes
    fx.ts                 confetti, poof clouds, floating comic text
    minimap.ts            per-area 2D tactical minimap incl. elevators, clues, and jailed-agent filtering
    labels.ts             screen-projected DOM nameplates, clue/POI markers and barks
    audio.ts              synthesized SFX + sneaky office-heist music loop
    materials.ts          toon gradient ramp, material caches, outlines, canvas textures
tests/
  logic.test.ts           five-floor maps, connectivity, 20 travel points, exterior routes, clues, mission ladder, payouts
  integration.test.ts     room sims incl. ID gate, elevators, floors, catch reset/911, mission board/unlocks, sleeping key steal, bribe, phone/duct jail routes, cold cases, WebSocket
  e2e.ts                  desktop + mobile Chromium smoke test of the built game
public/fonts/             bundled Lilita One + Nunito (OFL) for the toon UI
```

## Checks

```bash
npm test               # 28 unit + room simulation + WebSocket integration tests
npm run build          # strict TypeScript + Vite production build
npm run test:e2e       # needs a prior build and Chromium; uses playwright-core
```

`test:e2e` launches headless Chromium (`/usr/bin/chromium` by default; set `CHROMIUM_PATH` to override), loads the built client, verifies the WebGL menu, backstory picker and four camera options, checks static batching keeps menu draw calls in a mobile-friendly budget, joins as a desktop agent and a mobile-touch agent in the same room, checks the chase camera starts behind the agent, holds its orbit yaw while moving, zooms with the wheel, and recenters with `R`, cycles Close/High/Top-Down views on desktop and touch, collapses/expands HUD cards and verifies hide-HUD mode leaves the top strip and controls usable, verifies the mobile HUD starts compact without overlap, the first-run touch tutorial, the Settings modal (sensitivity, invert, left-handed, HUD size, low quality outlines), right-side orbit drag, pinch zoom, double-tap recenter, joystick deadzone, off-screen indicators, and true multi-touch lets a second finger toggle `SPRINT` mid-joystick without stopping movement, drives both players through the badge kiosk and ID turnstile, verifies movement sync in both directions, rides the elevator to Floors 2, 4, and 5 and back, climbs a loose window and crawls the service vent to verify breach entry, walks out the front doors onto the plaza, checks the back service lane renders, opens the Dossier on both viewports, opens the Mission Board (`M`) and verifies five missions with four locked at the start, forces an early catch to verify the lobby/no-ID reset, then forces a last-try catch to verify 911 failure, lockup phone hiding, Big Tony falling asleep, stealing keys through the bars, the key-unlock `ACT NATURAL` check, the mobile phone escape, the deferred failed-result overlay, the mission board replay, and the mobile layout; it fails on any console/page error. Headless software WebGL is slow, so timed jail steps stretch server windows where needed and react on server state.

## Known scope and next steps

This is a complete, polished vertical slice for a five-floor office, surrounding grounds and back lot, one basement cell, five missions, and one game mode — not a live-service product. Sensible next steps if the idea earns more investment:

- Additional buildings/rooftops and a map-voting lobby, plus persistent accounts, unlocks, and cosmetics.
- Progression, leaderboards, and daily contracts.
- More gadgets (distractions, disguises, smoke, hidden spots, a proper take-down animation).
- Smarter guard pathing and coordinated alerts between guards.
- Real-device performance and battery profiling on low-end phones (static geometry/outlines are already batched, worlds load lazily, and adaptive resolution/outline quality is in place, but it has only been exercised under headless software WebGL).
- Automated visual regression/screenshots on real GPUs; gameplay/layout is covered functionally, not pixel-tested.
- Matchmaking with public rooms, reconnect/resume inside an active contract, moderation/reporting, and rate limits if exposed to the open internet.
