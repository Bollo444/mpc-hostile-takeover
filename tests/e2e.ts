import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { createGameServer } from '../server/app';
import { ESCAPE_POINT, GATE_POS } from '../shared/map';
import { CHECKPOINT_RANGE } from '../shared/contracts';

interface DebugShape {
  joined: boolean;
  room: string;
  myId: string | null;
  myName: string | null;
  agentId: string | null;
  selectedAgentId: string;
  touch: boolean;
  self: { x: number; z: number; name: string; color: string; jailed: boolean; agentId: string } | null;
  players: Array<{ id: string; name: string; agentId: string; x: number; z: number; self: boolean; jailed: boolean }>;
  contract: {
    state: string;
    targetId: string | null;
    ghost: boolean;
    elapsedSeconds: number;
    mystery: boolean;
    cluesFound: number;
    cluesTotal: number;
  } | null;
  cash: number;
  heat: number;
  chased: boolean;
  hasId: boolean;
  lobbyAccess: boolean;
  phoneStashed: boolean;
  phoneUsed: boolean;
  stashMs: number;
  jail: { phase: string; action: string | null } | null;
  basement: boolean;
  lastBark: string | null;
  npcsAlive: number;
  guards: Array<{ id: string; state: string; x: number; z: number }>;
  render: { calls: number; triangles: number };
  menuHidden: boolean;
  resultOpen: boolean;
  dossierOpen: boolean;
  hudHidden: boolean;
  jailOpen: boolean;
  touchControlsHidden: boolean;
}

async function waitDebug(page: Page, predicate: (d: DebugShape) => boolean, timeoutMs = 5000): Promise<DebugShape> {
  const start = Date.now();
  let last: DebugShape | null = null;
  while (Date.now() - start < timeoutMs) {
    last = await page.evaluate(() => {
      const dbg = (window as unknown as { __MPC_DEBUG__?: () => DebugShape }).__MPC_DEBUG__;
      return dbg ? dbg() : null;
    });
    if (last && predicate(last)) return last;
    await page.waitForTimeout(50);
  }
  throw new Error(`Timed out waiting for client state. Last: ${JSON.stringify(last)}`);
}

function collectErrors(page: Page, label: string, sink: string[]): void {
  page.on('pageerror', (err) => sink.push(`[${label}] pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') sink.push(`[${label}] console.error: ${msg.text()}`);
  });
}

async function join(
  page: Page,
  name: string,
  room: string,
  agentId?: string,
): Promise<void> {
  // Software WebGL (headless CI) can be slow while another page is rendering, so give navigation generous time.
  await page.goto(`${baseUrl}/?room=${encodeURIComponent(room)}`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await page.waitForSelector('#clock-in-btn:not([disabled])', { timeout: 45_000 });
  await page.waitForFunction(() => typeof (window as unknown as { __MPC_DEBUG__?: unknown }).__MPC_DEBUG__ === 'function', null, { timeout: 30_000 });
  if (agentId) await page.click(`.agent-btn[data-agent-id="${agentId}"]`);
  await page.fill('#name-input', name);
  await page.fill('#room-input', room);
  await page.click('#clock-in-btn');
}

/** Resolve once the in-page hold watcher releases input because its movement predicate matched. */
async function waitHold(page: Page, timeoutMs: number): Promise<DebugShape> {
  await page.waitForFunction(
    () => (window as unknown as { __e2eHold?: { done?: boolean } }).__e2eHold?.done === true,
    null,
    { timeout: timeoutMs + 2500 },
  );
  const state = await page.evaluate(() => {
    const w = window as unknown as {
      __e2eHold?: { result: DebugShape | null; error: string | null };
    };
    const hold = w.__e2eHold;
    w.__e2eHold = undefined;
    return { result: hold?.result ?? null, error: hold?.error ?? null };
  });
  if (state.error) throw new Error(`${state.error}. Last: ${JSON.stringify(state.result)}`);
  assert.ok(state.result, 'movement watcher returned a client state');
  return state.result;
}

/**
 * Hold a key until the predicate matches. The watcher runs inside the page and lets go of the key in the
 * same tick the condition becomes true, so slow headless frames cannot add input-release drift.
 */
async function holdKeyUntil(
  page: Page,
  key: string,
  predicate: (d: DebugShape) => boolean,
  timeoutMs = 5000,
): Promise<DebugShape> {
  await page.bringToFront();
  const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key;
  await page.keyboard.down(key);
  try {
    await page.evaluate(
      ({ predSrc, timeoutMs: limit, code: keyCode, keyName }) => {
        const w = window as unknown as {
          __MPC_DEBUG__?: () => DebugShape;
          __e2eHold?: { done: boolean; result: DebugShape | null; error: string | null };
          dispatchEvent: (event: Event) => boolean;
        };
        const pred = (0, eval)(`(${predSrc})`) as (d: DebugShape) => boolean;
        const started = performance.now();
        w.__e2eHold = { done: false, result: null, error: null };
        const timer = setInterval(() => {
          const state = w.__e2eHold;
          if (!state || state.done) {
            clearInterval(timer);
            return;
          }
          let d: DebugShape | null = null;
          try {
            d = w.__MPC_DEBUG__ ? w.__MPC_DEBUG__() : null;
            if (d && pred(d)) {
              state.result = d;
              state.done = true;
              w.dispatchEvent(new KeyboardEvent('keyup', { key: keyName, code: keyCode, bubbles: true }));
              clearInterval(timer);
              return;
            }
          } catch (err) {
            state.error = `Predicate error: ${String(err)}`;
            state.result = d;
            state.done = true;
            w.dispatchEvent(new KeyboardEvent('keyup', { key: keyName, code: keyCode, bubbles: true }));
            clearInterval(timer);
            return;
          }
          if (performance.now() - started > limit) {
            state.error = `Timed out waiting for held key "${keyName}"`;
            state.result = d;
            state.done = true;
            w.dispatchEvent(new KeyboardEvent('keyup', { key: keyName, code: keyCode, bubbles: true }));
            clearInterval(timer);
          }
        }, 20);
      },
      { predSrc: predicate.toString(), timeoutMs, code, keyName: key },
    );
    return await waitHold(page, timeoutMs);
  } finally {
    await page.keyboard.up(key);
    await page.evaluate(() => {
      (window as unknown as { __e2eHold?: unknown }).__e2eHold = undefined;
    }).catch(() => {});
  }
}

/** Drag the floating touch joystick until the predicate matches, then release it in-page. */
async function holdJoystickUntil(
  page: Page,
  dx: number,
  dy: number,
  predicate: (d: DebugShape) => boolean,
  timeoutMs = 8000,
): Promise<DebugShape> {
  const box = await page.locator('#joystick-base').boundingBox();
  assert.ok(box && box.width > 40, 'joystick base is rendered');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  try {
    await page.evaluate(
      ({ cx, cy, dx, dy, predSrc, timeoutMs: limit }) => {
        const w = window as unknown as {
          __MPC_DEBUG__?: () => DebugShape;
          __e2eHold?: { done: boolean; result: DebugShape | null; error: string | null };
        };
        const zone = document.getElementById('joystick-zone')!;
        const pred = (0, eval)(`(${predSrc})`) as (d: DebugShape) => boolean;
        zone.dispatchEvent(
          new PointerEvent('pointerdown', {
            pointerId: 77,
            pointerType: 'touch',
            isPrimary: true,
            bubbles: true,
            cancelable: true,
            clientX: cx,
            clientY: cy,
            buttons: 1,
          }),
        );
        zone.dispatchEvent(
          new PointerEvent('pointermove', {
            pointerId: 77,
            pointerType: 'touch',
            isPrimary: true,
            bubbles: true,
            cancelable: true,
            clientX: cx + dx * 44,
            clientY: cy + dy * 44,
            buttons: 1,
          }),
        );
        const started = performance.now();
        w.__e2eHold = { done: false, result: null, error: null };
        const timer = setInterval(() => {
          const state = w.__e2eHold;
          if (!state || state.done) {
            clearInterval(timer);
            return;
          }
          let d: DebugShape | null = null;
          try {
            d = w.__MPC_DEBUG__ ? w.__MPC_DEBUG__() : null;
            if (d && pred(d)) {
              state.result = d;
              state.done = true;
              zone.dispatchEvent(
                new PointerEvent('pointerup', {
                  pointerId: 77,
                  pointerType: 'touch',
                  isPrimary: true,
                  bubbles: true,
                  cancelable: true,
                  clientX: cx,
                  clientY: cy,
                  buttons: 0,
                }),
              );
              clearInterval(timer);
              return;
            }
          } catch (err) {
            state.error = `Predicate error: ${String(err)}`;
            state.result = d;
            state.done = true;
            zone.dispatchEvent(
              new PointerEvent('pointerup', {
                pointerId: 77,
                pointerType: 'touch',
                isPrimary: true,
                bubbles: true,
                cancelable: true,
                clientX: cx,
                clientY: cy,
                buttons: 0,
              }),
            );
            clearInterval(timer);
            return;
          }
          if (performance.now() - started > limit) {
            state.error = 'Timed out waiting for joystick movement';
            state.result = d;
            state.done = true;
            zone.dispatchEvent(
              new PointerEvent('pointerup', {
                pointerId: 77,
                pointerType: 'touch',
                isPrimary: true,
                bubbles: true,
                cancelable: true,
                clientX: cx,
                clientY: cy,
                buttons: 0,
              }),
            );
            clearInterval(timer);
          }
        }, 20);
      },
      { cx, cy, dx, dy, predSrc: predicate.toString(), timeoutMs },
    );
    return await waitHold(page, timeoutMs);
  } finally {
    await page.evaluate(
      ({ cx, cy }) => {
        const zone = document.getElementById('joystick-zone');
        zone?.dispatchEvent(
          new PointerEvent('pointerup', {
            pointerId: 77,
            pointerType: 'touch',
            isPrimary: true,
            bubbles: true,
            cancelable: true,
            clientX: cx,
            clientY: cy,
            buttons: 0,
          }),
        );
        (window as unknown as { __e2eHold?: unknown }).__e2eHold = undefined;
      },
      { cx, cy },
    ).catch(() => {});
  }
}

let baseUrl = '';
let closeBrowser: (() => Promise<void>) | null = null;

async function run(): Promise<void> {
  if (!fs.existsSync(path.resolve('dist', 'index.html'))) {
    throw new Error('dist/index.html is missing. Run "npm run build" before the browser smoke test.');
  }

  const server = await createGameServer({
    port: 0,
    host: '127.0.0.1',
    serveStatic: true,
    distDir: path.resolve('dist'),
    quiet: true,
  });
  baseUrl = `http://127.0.0.1:${server.port}`;

  const chromiumPath = process.env.CHROMIUM_PATH ?? '/usr/bin/chromium';
  if (!fs.existsSync(chromiumPath)) throw new Error(`Chromium not found at ${chromiumPath}. Set CHROMIUM_PATH.`);

  const browser: Browser = await chromium.launch({
    executablePath: chromiumPath,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  closeBrowser = () => browser.close();

  const contexts: BrowserContext[] = [];
  try {
    const errors: string[] = [];

    // ------------------------------------------------------------ Alice (desktop)
    const aliceCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    contexts.push(aliceCtx);
    const alice = await aliceCtx.newPage();
    collectErrors(alice, 'alice', errors);

    await alice.goto(`${baseUrl}/?room=E2E-LAB`, { waitUntil: 'domcontentloaded' });
    await alice.waitForSelector('#clock-in-btn:not([disabled])', { timeout: 10_000 });
    await alice.waitForFunction(() => typeof (window as unknown as { __MPC_DEBUG__?: unknown }).__MPC_DEBUG__ === 'function', null, { timeout: 10_000 });
    await alice.waitForTimeout(600);

    const menu = await waitDebug(alice, (d) => d.render.triangles > 1000 && d.render.calls > 10, 6000);
    assert.equal(menu.joined, false, 'menu starts unjoined');
    assert.equal(menu.touch, false, 'desktop context is not touch mode');
    assert.equal(menu.hudHidden, true, 'HUD hidden behind the menu');
    assert.ok(await alice.isVisible('#menu'), 'menu is visible on load');
    assert.equal(await alice.locator('.agent-btn').count(), 6, 'six playable MPCs with backstories');
    assert.ok(((await alice.textContent('#agent-story-backstory')) ?? '').length > 30, 'agent backstory is shown');
    assert.ok(((await alice.textContent('#agent-story-motive')) ?? '').length > 20, 'agent motive is shown');
    await alice.click('.agent-btn[data-agent-id="wrench"]');
    assert.equal((await alice.textContent('#agent-story-name')) ?? '', 'Wrench Okafor');
    assert.match((await alice.textContent('#agent-story-motive')) ?? '', /admin account/i);
    const webgl = await alice.evaluate(() => {
      const c = document.getElementById('game-canvas') as HTMLCanvasElement;
      return { w: c.width, h: c.height, gl: !!c.getContext('webgl2') || !!c.getContext('webgl') };
    });
    assert.ok(webgl.gl && webgl.w > 0 && webgl.h > 0, 'WebGL canvas is active and sized');
    console.log(`[e2e] menu rendered: ${menu.render.calls} draw calls, ${menu.render.triangles} triangles, canvas ${webgl.w}x${webgl.h}`);

    // ----------------------------------------------------------------- join
    await alice.fill('#name-input', 'Alice');
    await alice.fill('#room-input', 'e2e-lab');
    assert.equal(await alice.inputValue('#room-input'), 'E2E-LAB', 'room code is uppercased in the field');
    await alice.click('#clock-in-btn');
    const aJoined = await waitDebug(
      alice,
      (d) => d.joined && d.menuHidden && !d.hudHidden && d.contract?.state === 'active' && !!d.contract.targetId && !!d.self,
      8000,
    );
    assert.equal(aJoined.room, 'E2E-LAB');
    assert.equal(aJoined.myName, 'Alice');
    assert.equal(aJoined.agentId, 'wrench', 'chosen operative reaches the server');
    assert.equal(aJoined.touchControlsHidden, true, 'no touch controls on desktop');
    assert.equal(aJoined.hasId, false);
    assert.equal(aJoined.lobbyAccess, false);
    assert.equal(aJoined.basement, false);
    assert.equal(aJoined.players.length, 1);
    assert.equal(aJoined.npcsAlive, 12);
    assert.equal(aJoined.guards.length, 4);
    assert.equal(await alice.textContent('#room-code'), 'E2E-LAB');
    assert.equal(await alice.textContent('#cash-amount'), '$0');
    assert.equal(await alice.isVisible('#alert-card'), true);
    assert.equal(await alice.isVisible('#minimap'), true);
    assert.ok(await alice.isVisible('#phone-chip'), 'desktop sees the phone chip');
    await alice.waitForFunction(
      () => /badge|ID/i.test(document.getElementById('objective-status')?.textContent ?? ''),
      null,
      { timeout: 4000 },
    );
    assert.match((await alice.textContent('#objective-status')) ?? '', /badge|ID/i, 'lobby check-in objective is shown first');
    await alice.waitForFunction(
      () => {
        const el = document.getElementById('target-name');
        return !!el && el.textContent !== '—' && (el.textContent?.length ?? 0) > 0;
      },
      null,
      { timeout: 4000 },
    );
    const targetName = ((await alice.textContent('#target-name')) ?? '').trim();
    assert.ok(targetName.length > 0 && targetName !== '—', 'objective card shows the actual target name');
    assert.ok(await alice.evaluate(() => document.querySelectorAll('#labels .label').length > 0), 'world labels are projected');
    console.log(`[e2e] Alice clocked in as wrench: target "${targetName}"`);

    // -------------------------------------------------- desktop ID checkpoint
    // Spawn tile is beside the badge kiosk, so E prints the ID.
    await alice.bringToFront();
    await alice.keyboard.press('e');
    const aId = await waitDebug(alice, (d) => d.hasId, 4000);
    assert.equal(aId.lobbyAccess, false);
    assert.match((await alice.textContent('#toast-text')) ?? '', /ID printed/i);
    await alice.waitForFunction(
      () => /turnstile/i.test(document.getElementById('objective-status')?.textContent ?? ''),
      null,
      { timeout: 4000 },
    );
    assert.match((await alice.textContent('#objective-status')) ?? '', /turnstile/i, 'objective updates to scan the badge');

    const aEast = await holdKeyUntil(alice, 'd', (d) => !!d.self && d.self.x > 28.9, 5000);
    assert.ok(aEast.self!.x > 28.9, `Alice walks east toward the turnstile lane: x=${aEast.self!.x}`);
    // Let the last queued input settle before walking into the barrier.
    await alice.waitForTimeout(500);
    const aAtGate = await holdKeyUntil(alice, 'w', (d) => !!d.self && d.self.z <= 38.5, 3000);
    assert.ok(aAtGate.self!.z >= 38.4, `unbadged Alice is stopped by the turnstile barrier: z=${aAtGate.self!.z}`);
    assert.equal(aAtGate.lobbyAccess, false);
    // If a slow headless frame left Alice outside the reader's reach, walk back toward the gate x.
    if (Math.hypot(aAtGate.self!.x - GATE_POS.x, aAtGate.self!.z - GATE_POS.z) > CHECKPOINT_RANGE - 0.15) {
      const pos = await waitDebug(alice, (d) => !!d.self, 1200);
      if (pos.self!.x > GATE_POS.x) {
        await holdKeyUntil(alice, 'a', (d) => !!d.self && d.self.x < 29.3, 3000);
      } else {
        await holdKeyUntil(alice, 'd', (d) => !!d.self && d.self.x > 28.1, 3000);
      }
      await alice.waitForTimeout(350);
    }
    const aGatePos = await waitDebug(alice, (d) => !!d.self, 1200);
    assert.ok(
      Math.hypot(aGatePos.self!.x - GATE_POS.x, aGatePos.self!.z - GATE_POS.z) <= CHECKPOINT_RANGE,
      `Alice is within reach of the badge reader: (${aGatePos.self!.x}, ${aGatePos.self!.z})`,
    );
    await alice.keyboard.press('e');
    const aScanned = await waitDebug(alice, (d) => d.lobbyAccess, 4000);
    assert.equal(aScanned.hasId, true);
    assert.match((await alice.textContent('#toast-text')) ?? '', /Badge accepted/i);
    // Line up with the open lane center (clear of both lobby tables), then walk straight north.
    for (let i = 0; i < 5; i++) {
      await alice.waitForTimeout(250);
      const pos = await waitDebug(alice, (d) => !!d.self, 1200);
      const x = pos.self!.x;
      if (x >= 28.9 && x <= 30.2) break;
      if (x > 30.2) await holdKeyUntil(alice, 'a', (d) => !!d.self && d.self.x < 30.0, 2500);
      else await holdKeyUntil(alice, 'd', (d) => !!d.self && d.self.x > 29.0, 2500);
    }
    await alice.waitForTimeout(300);
    const aLanePos = await waitDebug(alice, (d) => !!d.self, 1200);
    assert.ok(
      aLanePos.self!.x > 28.7 && aLanePos.self!.x < 30.7,
      `Alice is lined up inside the open gate lane: x=${aLanePos.self!.x}`,
    );
    const aEntered = await holdKeyUntil(alice, 'w', (d) => !!d.self && d.self.z < 37.1, 3000);
    assert.ok(aEntered.self!.z < 37.1, `badged Alice walks into the office: z=${aEntered.self!.z}`);
    console.log(`[e2e] desktop ID flow: printed at kiosk, scanned at turnstile, entered office at (${aEntered.self!.x}, ${aEntered.self!.z})`);

    // ------------------------------------------------------- Bob (mobile touch)
    const bobCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    contexts.push(bobCtx);
    const bob = await bobCtx.newPage();
    collectErrors(bob, 'bob', errors);
    await join(bob, 'Bob', 'E2E-LAB', 'peaches');
    const bJoined = await waitDebug(
      bob,
      (d) =>
        d.joined &&
        d.menuHidden &&
        !!d.self &&
        d.players.length === 2 &&
        d.contract?.state === 'active' &&
        !!d.contract.targetId &&
        !d.touchControlsHidden,
      12_000,
    );
    assert.equal(bJoined.myName, 'Bob');
    assert.equal(bJoined.touch, true, 'mobile context is detected as touch');
    assert.equal(bJoined.agentId, 'peaches', 'mobile player picked Peaches');
    assert.equal(bJoined.touchControlsHidden, false, 'touch controls are visible on mobile');
    assert.equal(await bob.isVisible('#touch-controls'), true);
    assert.equal(await bob.isVisible('#joystick-base'), true);
    assert.equal(await bob.isVisible('#touch-action-btn'), true);
    assert.equal(await bob.isVisible('#minimap'), true, 'minimap stays available on mobile');
    const mobileLayout = await bob.evaluate(() => {
      const left = document.getElementById('left-stack')!.getBoundingClientRect();
      const right = document.getElementById('right-stack')!.getBoundingClientRect();
      const top = document.getElementById('topbar')!.getBoundingClientRect();
      const w = window.innerWidth;
      return { leftRight: left.right, rightLeft: right.left, topLeft: top.left, topRight: top.right, w };
    });
    assert.ok(mobileLayout.leftRight <= mobileLayout.rightLeft, `mobile HUD columns do not overlap: ${JSON.stringify(mobileLayout)}`);
    assert.ok(mobileLayout.topLeft >= 0 && mobileLayout.topRight <= mobileLayout.w, 'mobile topbar fits the viewport');

    const aWithBob = await waitDebug(alice, (d) => d.players.length === 2, 8000);
    assert.deepEqual(aWithBob.players.map((p) => p.name).sort(), ['Alice', 'Bob']);
    assert.deepEqual(bJoined.players.map((p) => p.name).sort(), ['Alice', 'Bob']);
    assert.deepEqual(bJoined.players.map((p) => p.agentId).sort(), ['peaches', 'wrench']);
    assert.notEqual(aWithBob.myId, bJoined.myId);
    assert.ok(aWithBob.contract?.targetId && bJoined.contract?.targetId);
    assert.notEqual(aWithBob.contract.targetId, bJoined.contract.targetId, 'each agent gets a unique target');
    assert.ok(Math.hypot(aWithBob.self!.x - bJoined.self!.x, aWithBob.self!.z - bJoined.self!.z) > 0.5, 'agents spawn apart in the shared lobby');
    console.log(`[e2e] Bob joined on mobile touch as peaches; shared room has ${aWithBob.players.length} agents`);

    // ------------------------------------------- Bob mobile joystick + ID flow
    const bobStart = bJoined.self!;
    // Bob may spawn at either free lobby tile. Move him across the lobby with the joystick,
    // whichever side he starts on, and check that Alice sees it.
    if (bobStart.x < 28) {
      const east = await holdJoystickUntil(bob, 1, 0, (d) => !!d.self && d.self.x > 28.5, 7000);
      await bob.waitForTimeout(450);
      assert.ok(east.self!.x > bobStart.x + 4, `joystick drives Bob east: ${bobStart.x} -> ${east.self!.x}`);
    } else {
      const west = await holdJoystickUntil(bob, -1, 0, (d) => !!d.self && d.self.x < 26.5, 8000);
      await bob.waitForTimeout(450);
      assert.ok(west.self!.x < bobStart.x - 4, `joystick drives Bob west: ${bobStart.x} -> ${west.self!.x}`);
    }
    const bobMoved = await waitDebug(bob, (d) => !!d.self, 1500);
    const bobFinalX = bobMoved.self!.x;
    assert.ok(Math.abs(bobFinalX - bobStart.x) > 4, `touch joystick moved Bob: ${bobStart.x} -> ${bobFinalX}`);
    const aliceSeesBobMove = await waitDebug(
      alice,
      (d) => {
        const b = d.players.find((p) => p.name === 'Bob');
        return !!b && Math.abs(b.x - bobFinalX) < 1.6 && Math.abs(b.x - bobStart.x) > 3.5;
      },
      5000,
    );
    const bobOnAlice = aliceSeesBobMove.players.find((p) => p.name === 'Bob')!;
    assert.ok(Math.abs(bobOnAlice.x - bobFinalX) < 1.6, `desktop sees mobile movement: desktop x=${bobOnAlice.x}, mobile x=${bobFinalX}`);
    console.log(`[e2e] mobile joystick moved Bob ${bobStart.x} -> ${bobFinalX}; Alice sees x=${bobOnAlice.x}`);

    // Bring Bob back beside the badge kiosk if he is out east in the lobby.
    if (bobFinalX > 26.0) {
      await holdJoystickUntil(bob, -1, 0, (d) => !!d.self && d.self.x < 24.9, 6000);
      await bob.waitForTimeout(500);
    }
    const bAtKiosk = await waitDebug(bob, (d) => !!d.self, 1500);
    assert.ok(bAtKiosk.self!.x > 22.2 && bAtKiosk.self!.x < 26.8, `Bob settles beside the badge kiosk: x=${bAtKiosk.self!.x}`);

    // Tap ACT to print the ID.
    await bob.waitForSelector('#touch-action-btn:not([disabled])', { timeout: 6000 });
    assert.match((await bob.textContent('#touch-action-sub')) ?? '', /PRINT ID/i, 'touch action button reflects the kiosk action');
    await bob.tap('#touch-action-btn');
    const bId = await waitDebug(bob, (d) => d.hasId, 4000);
    assert.equal(bId.lobbyAccess, false);
    assert.equal(bId.basement, false);

    // Move east into the lane, bump the barrier, then tap SCAN ID.
    await holdJoystickUntil(bob, 1, 0, (d) => !!d.self && d.self.x > 28.7, 6000);
    await bob.waitForTimeout(500);
    const bBarrier = await holdJoystickUntil(bob, 0, -1, (d) => !!d.self && d.self.z <= 38.5, 4000);
    assert.ok(bBarrier.self!.z >= 38.4, `mobile agent is stopped by the turnstile barrier: z=${bBarrier.self!.z}`);
    assert.equal(bBarrier.lobbyAccess, false);
    if (Math.hypot(bBarrier.self!.x - GATE_POS.x, bBarrier.self!.z - GATE_POS.z) > CHECKPOINT_RANGE - 0.15) {
      const pos = await waitDebug(bob, (d) => !!d.self, 1200);
      if (pos.self!.x > GATE_POS.x) {
        await holdJoystickUntil(bob, -1, 0, (d) => !!d.self && d.self.x < 29.3, 3000);
      } else {
        await holdJoystickUntil(bob, 1, 0, (d) => !!d.self && d.self.x > 28.1, 3000);
      }
      await bob.waitForTimeout(350);
    }
    await bob.waitForFunction(() => document.getElementById('touch-action-sub')?.textContent?.includes('SCAN ID'), null, { timeout: 5000 });
    await bob.tap('#touch-action-btn');
    const bScan = await waitDebug(bob, (d) => d.lobbyAccess, 4000);
    assert.equal(bScan.hasId, true);
    // Line Bob up with the open lane center, then walk straight north with the joystick.
    for (let i = 0; i < 5; i++) {
      await bob.waitForTimeout(250);
      const pos = await waitDebug(bob, (d) => !!d.self, 1200);
      const x = pos.self!.x;
      if (x >= 28.9 && x <= 30.2) break;
      if (x > 30.2) await holdJoystickUntil(bob, -1, 0, (d) => !!d.self && d.self.x < 30.0, 3000);
      else await holdJoystickUntil(bob, 1, 0, (d) => !!d.self && d.self.x > 29.0, 3000);
    }
    await bob.waitForTimeout(300);
    const bLanePos = await waitDebug(bob, (d) => !!d.self, 1200);
    assert.ok(
      bLanePos.self!.x > 28.7 && bLanePos.self!.x < 30.7,
      `mobile agent is lined up inside the open gate lane: x=${bLanePos.self!.x}`,
    );
    const bEntered = await holdJoystickUntil(bob, 0, -1, (d) => !!d.self && d.self.z < 37.2, 4000);
    assert.ok(bEntered.self!.z < 37.2, `mobile agent walks through the open turnstile: z=${bEntered.self!.z}`);
    console.log(`[e2e] mobile ID flow: kiosk tap, lane walk, barrier scan; Bob entered office at (${bEntered.self!.x}, ${bEntered.self!.z})`);

    // -------------------------------------------------- mobile phone stash
    await bob.tap('#touch-phone-btn');
    await waitDebug(bob, (d) => d.stashMs > 0, 2500);
    const bStashed = await waitDebug(bob, (d) => d.phoneStashed, 4000);
    assert.equal(bStashed.phoneUsed, false);
    await bob.waitForFunction(
      () => /HIDDEN/i.test(document.getElementById('touch-phone-btn')?.textContent ?? ''),
      null,
      { timeout: 3000 },
    );
    assert.equal(await bob.isDisabled('#touch-phone-btn'), true, 'phone button disables once the burner is hidden');
    assert.match((await bob.textContent('#touch-phone-btn')) ?? '', /HIDDEN/i);
    console.log('[e2e] Bob hid the burner phone using the touch button');

    // ---------------------------------------------- Alice keyboard move sync
    const aNow = await waitDebug(alice, (d) => !!d.self, 3000);
    await alice.evaluate((z) => {
      (window as unknown as { __e2eBaseZ?: number }).__e2eBaseZ = z;
    }, aNow.self!.z);
    const aMoved = await holdKeyUntil(
      alice,
      'w',
      (d) => !!d.self && d.self.z < (globalThis as unknown as { __e2eBaseZ?: number }).__e2eBaseZ! - 0.7,
      3000,
    );
    assert.ok(aMoved.self!.z < aNow.self!.z - 0.7, `Alice moves north on W: ${aNow.self!.z} -> ${aMoved.self!.z}`);
    const bobSeesAlice = await waitDebug(
      bob,
      (d) => {
        const a = d.players.find((p) => p.name === 'Alice');
        return !!a && a.z < aNow.self!.z - 0.4;
      },
      4000,
    );
    const aliceOnBob = bobSeesAlice.players.find((p) => p.name === 'Alice')!;
    assert.ok(Math.abs(aliceOnBob.x - aMoved.self!.x) < 1.4, 'mobile sees desktop agent at roughly the same x');
    assert.ok(Math.abs(aliceOnBob.z - aMoved.self!.z) < 1.4, 'mobile sees desktop agent at roughly the same z');
    console.log(`[e2e] desktop movement synced to mobile: Alice z ${aNow.self!.z} -> ${aMoved.self!.z}, Bob sees z=${aliceOnBob.z}`);

    // ------------------------------------------------- desktop E interaction
    await alice.bringToFront();
    await alice.keyboard.press('e');
    await alice.waitForSelector('#toast:not(.hidden)', { timeout: 3000 });
    const toast = ((await alice.textContent('#toast-text')) ?? '').trim();
    assert.ok(toast.length > 0, 'pressing E produces server feedback in the toast');
    console.log(`[e2e] desktop E feedback: "${toast}"`);

    // -------------------------------------------------------- dossier modal
    await alice.keyboard.press('i');
    const aDossier = await waitDebug(alice, (d) => d.dossierOpen, 2500);
    assert.equal(aDossier.dossierOpen, true);
    assert.equal(await alice.isVisible('#dossier-overlay'), true);
    assert.equal((await alice.textContent('#dossier-title')) ?? '', 'Wrench Okafor');
    assert.match((await alice.textContent('#dossier-agent-backstory')) ?? '', /sysadmin/i);
    assert.ok(((await alice.textContent('#dossier-target-body')) ?? '').length > 40, 'dossier shows the target file');
    await alice.keyboard.press('Escape');
    await waitDebug(alice, (d) => !d.dossierOpen, 2500);

    await bob.bringToFront();
    await bob.tap('#dossier-btn');
    const bDossier = await waitDebug(bob, (d) => d.dossierOpen, 2500);
    assert.equal(bDossier.dossierOpen, true);
    assert.equal((await bob.textContent('#dossier-title')) ?? '', 'Peaches Duval');
    assert.match((await bob.textContent('#dossier-agent-backstory')) ?? '', /closer/i);
    const dossierBox = await bob.locator('.dossier-card').boundingBox();
    assert.ok(dossierBox && dossierBox.width <= 390 && dossierBox.height <= 844, 'mobile dossier fits the phone viewport');
    await bob.tap('#dossier-close-btn');
    await waitDebug(bob, (d) => !d.dossierOpen, 2500);
    console.log('[e2e] dossier modal works on desktop and mobile');

    // ------------------------------------------ jail + basement escape flows
    type TestRoom = {
      players: Map<string, { name: string }>;
      guards: Map<string, unknown>;
      catchPlayer: (p: unknown, g: unknown) => void;
    };
    const room = server.rooms.get('E2E-LAB') as unknown as TestRoom;
    assert.ok(room, 'shared room exists on the server');
    const playerByName = (name: string) => [...room.players.values()].find((p) => p.name === name)!;

    // Alice: caught -> lockup -> steal key -> cell -> key unlock.
    await alice.bringToFront();
    room.catchPlayer(playerByName('Alice'), room.guards.get('dwayne'));
    const aLockup = await waitDebug(alice, (d) => d.jail?.phase === 'lockup' && d.basement && d.jailOpen, 5000);
    assert.equal(aLockup.hudHidden, true, 'office HUD hides while in the basement cell');
    assert.equal(aLockup.self?.jailed, true);
    assert.equal(await alice.isVisible('#jail-overlay'), true);
    assert.equal(await alice.isVisible('#jail-lockup'), true);
    await alice.click('#jail-grab-btn');
    const aKey = await waitDebug(alice, (d) => d.jail?.phase === 'lockup' && (d.jail as unknown as { hasKey: boolean }).hasKey === true, 2500);
    assert.equal(aKey.basement, true);
    await alice.waitForSelector('#jail-grab-btn:disabled', { timeout: 3000 });
    assert.equal(await alice.isDisabled('#jail-grab-btn'), true, 'grab button disables after lifting the key');
    const aCell = await waitDebug(alice, (d) => d.jail?.phase === 'cell', 5000);
    assert.equal(aCell.jail?.action, null);
    await alice.waitForSelector('#jail-cell:not(.hidden)', { timeout: 5000 });
    await alice.waitForSelector('#jail-key-btn:not([disabled])', { timeout: 5000 });
    assert.equal(await alice.isVisible('#jail-cell'), true);
    assert.equal(await alice.isDisabled('#jail-key-btn'), false, 'stolen key route is available');
    assert.equal(await alice.isDisabled('#jail-phone-btn'), true, 'phone route is locked without a hidden burner');
    await alice.click('#jail-key-btn');
    const aEscaping = await waitDebug(alice, (d) => d.jail?.phase === 'cell' && d.jail?.action === 'key', 2500);
    assert.equal(aEscaping.basement, true);
    await alice.waitForSelector('#jail-escaping:not(.hidden)', { timeout: 3000 });
    assert.equal(await alice.isVisible('#jail-escaping'), true);
    const aOut = await waitDebug(alice, (d) => d.jail?.phase === 'none' && !d.basement && !d.jailOpen, 5000);
    assert.ok(Math.hypot(aOut.self!.x - ESCAPE_POINT.x, aOut.self!.z - ESCAPE_POINT.z) < 0.6, 'key escape returns Alice to the office floor');
    assert.equal(aOut.hudHidden, false, 'office HUD returns after escaping');
    await alice.waitForSelector('#jail-overlay.hidden', { state: 'attached', timeout: 3000 });
    assert.equal(await alice.isVisible('#jail-overlay'), false);
    console.log(`[e2e] desktop jail flow: lockup grab key -> cell -> key unlock -> escaped to (${aOut.self!.x}, ${aOut.self!.z})`);

    // Bob (mobile): caught -> no key -> call fixer with the phone he hid.
    await bob.bringToFront();
    room.catchPlayer(playerByName('Bob'), room.guards.get('tony'));
    const bLockup = await waitDebug(bob, (d) => d.jail?.phase === 'lockup' && d.basement && d.jailOpen, 5000);
    assert.equal(bLockup.touchControlsHidden, true, 'touch controls hide while jailed');
    await bob.waitForSelector('#jail-overlay:not(.hidden)', { timeout: 3000 });
    assert.equal(await bob.isVisible('#jail-overlay'), true);
    assert.ok((bLockup.lastBark ?? '').length > 0, 'Big Tony barks on the way down');
    const jailBox = await bob.locator('.jail-panel').boundingBox();
    assert.ok(jailBox && jailBox.x >= 0 && jailBox.x + jailBox.width <= 390 && jailBox.y + jailBox.height <= 844, `mobile jail panel fits the viewport: ${JSON.stringify(jailBox)}`);
    const bCell = await waitDebug(bob, (d) => d.jail?.phase === 'cell', 5000);
    assert.equal(bCell.jail?.action, null);
    await bob.waitForSelector('#jail-cell:not(.hidden)', { timeout: 5000 });
    await bob.waitForSelector('#jail-phone-btn:not([disabled])', { timeout: 5000 });
    assert.equal(await bob.isDisabled('#jail-duct-btn'), false, 'duct is always available');
    assert.equal(await bob.isDisabled('#jail-key-btn'), true, 'no key since Bob did not grab during lockup');
    assert.equal(await bob.isDisabled('#jail-phone-btn'), false, 'hidden burner unlocks the phone escape');
    await bob.tap('#jail-phone-btn');
    const bEscaping = await waitDebug(bob, (d) => d.jail?.phase === 'cell' && d.jail?.action === 'phone', 2500);
    assert.equal(bEscaping.basement, true);
    await bob.waitForSelector('#jail-escaping:not(.hidden)', { timeout: 3000 });
    const bOut = await waitDebug(bob, (d) => d.jail?.phase === 'none' && !d.basement && !d.jailOpen && d.phoneUsed, 6000);
    assert.equal(bOut.phoneStashed, false, 'burner is consumed by the fixer call');
    assert.ok(Math.hypot(bOut.self!.x - ESCAPE_POINT.x, bOut.self!.z - ESCAPE_POINT.z) < 0.6, 'phone escape returns Bob to the office floor');
    await bob.waitForSelector('#jail-overlay.hidden', { state: 'attached', timeout: 3000 });
    assert.equal(await bob.isVisible('#jail-overlay'), false);
    await waitDebug(bob, (d) => !d.touchControlsHidden, 4000);
    console.log(`[e2e] mobile jail flow: lockup -> cell -> hidden phone call -> escaped to (${bOut.self!.x}, ${bOut.self!.z})`);

    // --------------------------------------------- shared room leave + health
    await bobCtx.close();
    contexts.splice(contexts.indexOf(bobCtx), 1);
    const aAfterLeave = await waitDebug(alice, (d) => d.players.length === 1, 5000);
    assert.deepEqual(aAfterLeave.players.map((p) => p.name), ['Alice']);

    await aliceCtx.close();
    contexts.splice(contexts.indexOf(aliceCtx), 1);
    await new Promise((resolve) => setTimeout(resolve, 250));
    const health = (await (await fetch(`${baseUrl}/healthz`)).json()) as { ok: boolean; rooms: number; players: number };
    assert.equal(health.ok, true);
    assert.equal(health.players, 0);
    assert.equal(health.rooms, 0);

    assert.deepEqual(errors, [], `browser errors:\n${errors.join('\n')}`);
    console.log('[e2e] PASS — desktop + mobile shared lobby, ID gate, touch controls, phone stash, dossier, no console errors');
  } finally {
    for (const ctx of contexts) {
      try {
        await ctx.close();
      } catch {
        // already closed
      }
    }
    await closeBrowser?.();
    closeBrowser = null;
    await server.close();
  }
}

run().catch((err) => {
  console.error('[e2e] FAIL:', err);
  process.exitCode = 1;
});
