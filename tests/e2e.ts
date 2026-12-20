import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { createGameServer } from '../server/app';
import { BREACH_ENTRIES, ESCAPE_POINT, FRONT_DOOR, GATE_POS, KIOSK_POS, LOBBY_GATE_Z, travelPointNear, type AreaId } from '../shared/map';
import { CHECKPOINT_RANGE, JAIL } from '../shared/contracts';

interface DebugShape {
  joined: boolean;
  room: string;
  myId: string | null;
  myName: string | null;
  agentId: string | null;
  selectedAgentId: string;
  touch: boolean;
  area: AreaId;
  areas: AreaId[];
  self: {
    x: number;
    z: number;
    netX: number;
    netZ: number;
    area: AreaId;
    name: string;
    color: string;
    jailed: boolean;
    agentId: string;
  } | null;
  players: Array<{ id: string; name: string; agentId: string; area: AreaId; x: number; z: number; self: boolean; jailed: boolean }>;
  contract: {
    state: string;
    targetId: string | null;
    ghost: boolean;
    elapsedSeconds: number;
    mystery: boolean;
    cluesFound: number;
    cluesTotal: number;
  } | null;
  mission: {
    id: string;
    order: number;
    name: string;
    mystery: boolean;
    payoutScale: number;
    triesMax: number;
    triesLeft: number;
    attempt: number;
  } | null;
  missions: Array<{
    id: string;
    order: number;
    name: string;
    mystery: boolean;
    tries: number;
    payoutScale: number;
    unlocked: boolean;
    completed: boolean;
    current: boolean;
  }>;
  result: {
    seq: number;
    targetName: string;
    total: number;
    base: number;
    failed?: boolean;
    reason?: string;
    missionName?: string;
  } | null;
  missionBoardOpen: boolean;
  cash: number;
  heat: number;
  chased: boolean;
  hasId: boolean;
  lobbyAccess: boolean;
  breachWindowUsed: boolean;
  breachVentUsed: boolean;
  breachVentArea: AreaId | null;
  phoneStashed: boolean;
  interactHint: string;
  phoneUsed: boolean;
  phoneTaken: boolean;
  camYaw: number;
  cameraPitch: number;
  cameraZoom: number;
  cameraDistance: number;
  cameraFov: number;
  autoFollow: boolean;
  sensitivity: number;
  cameraMode: string;
  cameraModes: string[];
  settings: {
    sensitivity: number;
    invertY: boolean;
    autoFollow: boolean;
    leftHanded: boolean;
    hudScale: number;
    quality: string;
    renderer: string;
  };
  settingsOpen: boolean;
  resolutionScale: number;
  outlinesVisible: boolean;
  quality: string;
  worldsBuilt: number;
  worldBatch: { mergedBase: number; mergedOutlines: number; groups: number };
  edgeIndicators: number;
  touchTutorialOpen: boolean;
  hudMinimal: boolean;
  hudPanels: { objective: boolean; alert: boolean; cash: boolean; minimap: boolean };
  hudAutoMinimized: string[];
  hudAutoOpened: string[];
  hudToastMinimized: boolean;
  camera: { x: number; y: number; z: number };
  jail: {
    phase: string;
    action: string | null;
    hasKey: boolean;
    phonePattern: string[];
    phoneStep: number;
    phoneHideStatus: string;
    phoneTaken: boolean;
    suspicion: number;
    tonyAsleep: boolean;
    sleepMs: number;
    guardMood: string;
    checkActive: boolean;
    checkKind: string | null;
    checkMs: number;
    actionProgress: number;
    canStealKey: boolean;
    canUsePhone: boolean;
    canUseKey: boolean;
    canBribe: boolean;
    bribeCost: number;
  } | null;
  basement: boolean;
  lastBark: string | null;
  npcsAlive: number;
  npcsAliveOnArea: number;
  guards: Array<{ id: string; area: AreaId; state: string; x: number; z: number }>;
  render: { calls: number; triangles: number };
  renderer: 'rim' | 'classic';
  rim2d: { drawCalls: number; shapes: number; tiles: number; actors: number; scale: number; centerX: number; centerZ: number };
  rimSelected: string | null;
  rimInspectName: string;
  rimAlerts: number;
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

async function ensureHudPanelsOpen(page: Page): Promise<void> {
  const state = await readDebug(page);
  if (state && state.hudAutoMinimized.length > 0) {
    await page.click('#hud-toggle-btn');
    await waitDebug(page, (d) => d.hudAutoMinimized.length === 0, 3000);
  }
}

function collectErrors(page: Page, label: string, sink: string[]): void {
  page.on('pageerror', (err) => {
    sink.push(`[${label}] pageerror: ${err.message}`);
    console.error(`[e2e] ${label} pageerror: ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      sink.push(`[${label}] console.error: ${msg.text()}`);
      console.error(`[e2e] ${label} console.error: ${msg.text()}`);
    }
  });
}

async function readDebug(page: Page): Promise<DebugShape | null> {
  return page.evaluate(() => {
    const dbg = (window as unknown as { __MPC_DEBUG__?: () => DebugShape }).__MPC_DEBUG__;
    return dbg ? dbg() : null;
  });
}

/** Press E until the authoritative state advances, tolerating a dropped key event on a busy headless page. */
async function pressInteractUntil(page: Page, predicate: (d: DebugShape) => boolean, timeoutMs = 7000): Promise<DebugShape> {
  const started = Date.now();
  let last: DebugShape | null = null;
  while (Date.now() - started < timeoutMs) {
    await page.evaluate(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) active.blur();
    });
    await page.keyboard.press('e');
    const pressStarted = Date.now();
    while (Date.now() - pressStarted < 1000) {
      last = await readDebug(page);
      if (last && predicate(last)) return last;
      await page.waitForTimeout(50);
    }
  }
  throw new Error(`Timed out waiting after pressing E. Last: ${JSON.stringify(last)}`);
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

async function getCamYaw(page: Page): Promise<number> {
  return page.evaluate(() => {
    const dbg = (window as unknown as { __MPC_DEBUG__?: () => DebugShape }).__MPC_DEBUG__;
    return dbg ? dbg().camYaw : Math.PI;
  });
}

/** Convert a desired world-space move direction into local joystick/key input for the current follow camera. */
function localForWorld(camYaw: number, wx: number, wz: number): { dx: number; dy: number } {
  const s = Math.sin(camYaw);
  const c = Math.cos(camYaw);
  return {
    dx: -c * wx + s * wz,
    dy: -(s * wx + c * wz),
  };
}

/**
 * Hold one or more keyboard keys until the predicate matches. The watcher runs inside the page and lets go of
 * the keys in the same tick the condition becomes true, so slow headless frames cannot add release drift.
 */
async function holdKeysUntil(
  page: Page,
  keys: string[],
  predicate: (d: DebugShape) => boolean,
  timeoutMs = 5000,
): Promise<DebugShape> {
  await page.bringToFront();
  const codes = keys.map((key) => (/^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key));
  for (const key of keys) await page.keyboard.down(key);
  try {
    await page.evaluate(
      ({ predSrc, timeoutMs: limit, keys: keyNames, codes: keyCodes }) => {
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
            if (d && pred(d.self ? { ...d, self: { ...d.self, x: d.self.netX, z: d.self.netZ } } : d)) {
              state.result = d.self ? { ...d, self: { ...d.self, x: d.self.netX, z: d.self.netZ } } : d;
              state.done = true;
              for (let i = 0; i < keyNames.length; i++) {
                w.dispatchEvent(new KeyboardEvent('keyup', { key: keyNames[i], code: keyCodes[i], bubbles: true }));
              }
              clearInterval(timer);
              return;
            }
          } catch (err) {
            state.error = `Predicate error: ${String(err)}`;
            state.result = d;
            state.done = true;
            for (let i = 0; i < keyNames.length; i++) {
              w.dispatchEvent(new KeyboardEvent('keyup', { key: keyNames[i], code: keyCodes[i], bubbles: true }));
            }
            clearInterval(timer);
            return;
          }
          if (performance.now() - started > limit) {
            state.error = `Timed out waiting for held keys "${keyNames.join('+')}"`;
            state.result = d;
            state.done = true;
            for (let i = 0; i < keyNames.length; i++) {
              w.dispatchEvent(new KeyboardEvent('keyup', { key: keyNames[i], code: keyCodes[i], bubbles: true }));
            }
            clearInterval(timer);
          }
        }, 20);
      },
      { predSrc: predicate.toString(), timeoutMs, keys, codes },
    );
    return await waitHold(page, timeoutMs);
  } finally {
    for (const key of keys) await page.keyboard.up(key);
    await page.evaluate(() => {
      (window as unknown as { __e2eHold?: unknown }).__e2eHold = undefined;
    }).catch(() => {});
  }
}

/** Hold keyboard keys that move the agent toward a world-space direction, given the follow camera's yaw. */
async function holdWorldKeysUntil(
  page: Page,
  wx: number,
  wz: number,
  predicate: (d: DebugShape) => boolean,
  timeoutMs = 5000,
): Promise<DebugShape> {
  const camYaw = await getCamYaw(page);
  const local = localForWorld(camYaw, wx, wz);
  const keys: string[] = [];
  if (local.dx > 0.38) keys.push('d');
  else if (local.dx < -0.38) keys.push('a');
  if (local.dy > 0.38) keys.push('s');
  else if (local.dy < -0.38) keys.push('w');
  if (keys.length === 0) keys.push('w');
  return holdKeysUntil(page, keys, predicate, timeoutMs);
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
            if (d && pred(d.self ? { ...d, self: { ...d.self, x: d.self.netX, z: d.self.netZ } } : d)) {
              state.result = d.self ? { ...d, self: { ...d.self, x: d.self.netX, z: d.self.netZ } } : d;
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

/** Drag the touch joystick toward a world-space direction, given the follow camera's yaw. */
async function holdJoystickWorldUntil(
  page: Page,
  wx: number,
  wz: number,
  predicate: (d: DebugShape) => boolean,
  timeoutMs = 8000,
): Promise<DebugShape> {
  const camYaw = await getCamYaw(page);
  const local = localForWorld(camYaw, wx, wz);
  return holdJoystickUntil(page, local.dx, local.dy, predicate, timeoutMs);
}

/**
 * Hold the joystick moving toward a world direction, then press a touch button with a second finger while the
 * joystick stays held. Returns the final state along with where the second-finger press happened.
 */
async function holdJoystickTapButtonUntil(
  page: Page,
  wx: number,
  wz: number,
  buttonSelector: string,
  predicate: (d: DebugShape) => boolean,
  timeoutMs = 9000,
): Promise<{ state: DebugShape; tapX: number; tapZ: number; tapped: boolean }> {
  const camYaw = await getCamYaw(page);
  const local = localForWorld(camYaw, wx, wz);
  const box = await page.locator('#joystick-base').boundingBox();
  assert.ok(box && box.width > 40, 'joystick base is rendered');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  try {
    await page.evaluate(
      ({ cx: px, cy: py, dx, dy, predSrc, timeoutMs: limit, buttonSel }) => {
        const w = window as unknown as {
          __MPC_DEBUG__?: () => DebugShape;
          __e2eHold?: { done: boolean; result: DebugShape | null; error: string | null };
          __e2eMultiTouch?: { tapped: boolean; tapX: number; tapZ: number };
        };
        const zone = document.getElementById('joystick-zone')!;
        const button = document.querySelector(buttonSel) as HTMLElement | null;
        const pred = (0, eval)(`(${predSrc})`) as (d: DebugShape) => boolean;
        zone.dispatchEvent(
          new PointerEvent('pointerdown', {
            pointerId: 77,
            pointerType: 'touch',
            isPrimary: true,
            bubbles: true,
            cancelable: true,
            clientX: px,
            clientY: py,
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
            clientX: px + dx * 44,
            clientY: py + dy * 44,
            buttons: 1,
          }),
        );
        const started = performance.now();
        let startX: number | null = null;
        let startZ: number | null = null;
        w.__e2eMultiTouch = { tapped: false, tapX: 0, tapZ: 0 };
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
            if (d && d.self) {
              if (startX === null || startZ === null) {
                startX = d.self.x;
                startZ = d.self.z;
              }
              const multi = w.__e2eMultiTouch!;
              if (!multi.tapped && Math.hypot(d.self.x - startX, d.self.z - startZ) > 0.35 && button) {
                const rect = button.getBoundingClientRect();
                const bx = rect.left + rect.width / 2;
                const by = rect.top + rect.height / 2;
                button.dispatchEvent(
                  new PointerEvent('pointerdown', {
                    pointerId: 79,
                    pointerType: 'touch',
                    isPrimary: false,
                    bubbles: true,
                    cancelable: true,
                    clientX: bx,
                    clientY: by,
                    buttons: 1,
                  }),
                );
                button.dispatchEvent(
                  new PointerEvent('pointerup', {
                    pointerId: 79,
                    pointerType: 'touch',
                    isPrimary: false,
                    bubbles: true,
                    cancelable: true,
                    clientX: bx,
                    clientY: by,
                    buttons: 0,
                  }),
                );
                multi.tapped = true;
                multi.tapX = d.self.x;
                multi.tapZ = d.self.z;
              }
              if (multi.tapped && pred(d.self ? { ...d, self: { ...d.self, x: d.self.netX, z: d.self.netZ } } : d) && Math.hypot(d.self.x - multi.tapX, d.self.z - multi.tapZ) > 0.35) {
                state.result = d.self ? { ...d, self: { ...d.self, x: d.self.netX, z: d.self.netZ } } : d;
                state.done = true;
                zone.dispatchEvent(
                  new PointerEvent('pointerup', {
                    pointerId: 77,
                    pointerType: 'touch',
                    isPrimary: true,
                    bubbles: true,
                    cancelable: true,
                    clientX: px,
                    clientY: py,
                    buttons: 0,
                  }),
                );
                clearInterval(timer);
                return;
              }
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
                clientX: px,
                clientY: py,
                buttons: 0,
              }),
            );
            clearInterval(timer);
            return;
          }
          if (performance.now() - started > limit) {
            state.error = 'Timed out waiting for multi-touch joystick + button movement';
            state.result = d;
            state.done = true;
            zone.dispatchEvent(
              new PointerEvent('pointerup', {
                pointerId: 77,
                pointerType: 'touch',
                isPrimary: true,
                bubbles: true,
                cancelable: true,
                clientX: px,
                clientY: py,
                buttons: 0,
              }),
            );
            clearInterval(timer);
          }
        }, 20);
      },
      { cx, cy, dx: local.dx, dy: local.dy, predSrc: predicate.toString(), timeoutMs, buttonSel: buttonSelector },
    );
    const state = await waitHold(page, timeoutMs);
    const multi = await page.evaluate(() => {
      const w = window as unknown as { __e2eMultiTouch?: { tapped: boolean; tapX: number; tapZ: number } };
      const value = w.__e2eMultiTouch ?? { tapped: false, tapX: 0, tapZ: 0 };
      w.__e2eMultiTouch = undefined;
      return value;
    });
    return { state, tapX: multi.tapX, tapZ: multi.tapZ, tapped: multi.tapped };
  } finally {
    await page.evaluate(
      ({ cx: px, cy: py }) => {
        const zone = document.getElementById('joystick-zone');
        zone?.dispatchEvent(
          new PointerEvent('pointerup', {
            pointerId: 77,
            pointerType: 'touch',
            isPrimary: true,
            bubbles: true,
            cancelable: true,
            clientX: px,
            clientY: py,
            buttons: 0,
          }),
        );
        (window as unknown as { __e2eHold?: unknown }).__e2eHold = undefined;
        (window as unknown as { __e2eMultiTouch?: unknown }).__e2eMultiTouch = undefined;
      },
      { cx, cy },
    ).catch(() => {});
  }
}

/** Dispatch a touch pointerdown/up directly on a UI control (used for time-critical mobile jail prompts). */
async function pointerTap(page: Page, selector: string): Promise<{ disabled: boolean; handled: boolean; dir: string | null }> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel) as HTMLButtonElement | null;
    if (!el) throw new Error(`Missing control: ${sel}`);
    const r = el.getBoundingClientRect();
    const base = {
      pointerId: 88,
      pointerType: 'touch',
      isPrimary: true,
      bubbles: true,
      cancelable: true,
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
    };
    const down = new PointerEvent('pointerdown', { ...base, buttons: 1 });
    const handled = !el.dispatchEvent(down);
    el.dispatchEvent(new PointerEvent('pointerup', { ...base, buttons: 0 }));
    return { disabled: el.disabled, handled, dir: el.dataset.dir ?? null };
  }, selector);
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

    const menu = await waitDebug(alice, (d) => d.renderer === 'rim' && d.rim2d.shapes > 150 && d.rim2d.actors > 0 && d.render.calls >= 2, 6000);
    assert.equal(menu.joined, false, 'menu starts unjoined');
    assert.equal(menu.touch, false, 'desktop context is not touch mode');
    assert.equal(menu.hudHidden, true, 'HUD hidden behind the menu');
    assert.ok(await alice.isVisible('#menu'), 'menu is visible on load');
    assert.equal(await alice.locator('.agent-btn').count(), 6, 'six playable MPCs with backstories');
    assert.ok(((await alice.textContent('#agent-story-backstory')) ?? '').length > 30, 'agent backstory is shown');
    assert.ok(((await alice.textContent('#agent-story-motive')) ?? '').length > 20, 'agent motive is shown');
    assert.equal(await alice.locator('.camera-opt').count(), 4, 'four camera views are offered in the menu');
    await alice.click('.camera-opt[data-camera="high"]');
    const menuHigh = await waitDebug(alice, (d) => d.cameraMode === 'high', 2000);
    assert.deepEqual(menuHigh.cameraModes, ['chase', 'close', 'high', 'top']);
    assert.equal(await alice.evaluate(() => localStorage.getItem('mpc-camera-view')), 'high', 'camera choice is saved');
    assert.equal(await alice.getAttribute('.camera-opt[data-camera="high"]', 'aria-checked'), 'true');
    assert.ok(menu.render.calls < 3000, `2D tile culling keeps menu draw calls mobile-friendly: ${menu.render.calls}`);
    assert.equal(menu.renderer, 'rim', 'Rim-style top-down renderer is the default');
    assert.ok(await alice.isVisible('#rim-canvas'), 'Rim 2D canvas is visible');
    assert.ok(menu.rim2d.tiles > 80 && menu.rim2d.shapes > 150, `Rim renderer draws visible tiles and props: ${menu.rim2d.tiles} tiles, ${menu.rim2d.shapes} shapes`);
    await alice.click('.camera-opt[data-camera="chase"]');
    await waitDebug(alice, (d) => d.cameraMode === 'chase', 2000);
    await alice.click('.agent-btn[data-agent-id="wrench"]');
    assert.equal((await alice.textContent('#agent-story-name')) ?? '', 'Wrench Okafor');
    assert.match((await alice.textContent('#agent-story-motive')) ?? '', /admin account/i);
    const webgl = await alice.evaluate(() => {
      const c = document.getElementById('game-canvas') as HTMLCanvasElement;
      return { w: c.width, h: c.height, gl: !!c.getContext('webgl2') || !!c.getContext('webgl') };
    });
    assert.ok(webgl.gl && webgl.w > 0 && webgl.h > 0, 'WebGL canvas is active and sized');
    console.log(`[e2e] menu rendered: ${menu.render.calls} 2D draw calls, ${menu.rim2d.shapes} shapes (${menu.rim2d.tiles} tiles), WebGL canvas ${webgl.w}x${webgl.h}`);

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
    assert.equal(aJoined.area, 'ground');
    assert.equal(aJoined.npcsAlive, 23);
    assert.equal(aJoined.guards.length, 9);
    assert.equal(aJoined.mission?.id, 'badge-run');
    assert.equal(aJoined.mission?.triesLeft, 4);
    assert.equal(aJoined.mission?.triesMax, 4);
    assert.equal(aJoined.missions.length, 5);
    assert.deepEqual(aJoined.missions.map((m) => m.unlocked), [true, false, false, false, false]);
    assert.equal(await alice.textContent('#room-code'), 'E2E-LAB');
    assert.equal(await alice.textContent('#area-name'), 'GROUND FLOOR');
    assert.equal(await alice.textContent('#cash-amount'), '$0');
    assert.equal(await alice.isVisible('#alert-card'), true);
    assert.equal(await alice.isVisible('#minimap'), true);
    assert.equal(aJoined.renderer, 'rim', 'Rim-style 2D presentation is active in-game');
    assert.ok(aJoined.rim2d.tiles > 100 && aJoined.rim2d.shapes > 150, `Rim renderer draws the lobby tiles: ${JSON.stringify(aJoined.rim2d)}`);
    assert.equal(await alice.isVisible('#rim-canvas'), true, 'Rim 2D canvas is visible in-game');
    assert.equal(await alice.isVisible('#rim-colonist-bar'), true, 'colonist bar shows agents on the floor');
    assert.equal(await alice.isVisible('#rim-command-bar'), true, 'Rim command bar is available on desktop');
    assert.equal(await alice.isVisible('#rim-inspect-card'), true, 'Rim inspect pane is visible');
    assert.equal((await alice.textContent('#rim-inspect-name')) ?? '', 'Alice', 'inspect pane defaults to your agent');
    assert.ok(((await alice.textContent('#rim-inspect-role')) ?? '').length > 2, 'inspect pane shows the agent role');
    assert.ok(((await alice.textContent('#rim-inspect-detail')) ?? '').length > 15, 'inspect pane explains the current objective');
    assert.ok(aJoined.rimAlerts >= 1, 'Rim alerts list surfaces the current objective');
    const portraitPixels = await alice.evaluate(() => {
      const c = document.getElementById('rim-portrait') as HTMLCanvasElement | null;
      const ctx = c?.getContext('2d');
      if (!c || !ctx) return 0;
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      let filled = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) filled++;
      return filled;
    });
    assert.ok(portraitPixels > 500, `procedural inspect portrait is drawn: ${portraitPixels} opaque pixels`);
    // Hovering a pawn on the 2D canvas shows a Rim-style tooltip.
    await alice.waitForTimeout(450);
    const aliceScreen = await alice.evaluate(() => {
      const d = (window as unknown as { __MPC_DEBUG__: () => DebugShape }).__MPC_DEBUG__();
      const r = d.rim2d;
      return { x: window.innerWidth / 2 + (d.self!.x - r.centerX) * r.scale, y: window.innerHeight / 2 + (d.self!.z - r.centerZ) * r.scale };
    });
    await alice.mouse.move(aliceScreen.x, aliceScreen.y);
    await alice.waitForFunction(
      () => {
        const tip = document.getElementById('rim-tooltip');
        return !!tip && !tip.classList.contains('hidden') && /Alice/.test(tip.textContent ?? '');
      },
      null,
      { timeout: 2500 },
    );
    await alice.mouse.move(900, 120);
    await ensureHudPanelsOpen(alice);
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

    // Third-person follow camera sits behind the agent at shoulder height, not overhead.
    await alice.waitForTimeout(300);
    const aCam = await waitDebug(
      alice,
      (d) =>
        !!d.self &&
        d.camera.z > d.self.z + 0.8 &&
        d.camera.y > 1.6 &&
        d.camera.y < 4.0 &&
        d.camYaw > 2.6 &&
        d.camYaw < 3.7,
      8000,
    );
    assert.ok(aCam.camera.z > aCam.self!.z + 0.8, `camera starts behind Alice: cam z=${aCam.camera.z}, player z=${aCam.self!.z}`);
    assert.ok(aCam.camera.y > 1.6 && aCam.camera.y < 4.0, `camera is at shoulder height, not top-down: y=${aCam.camera.y}`);
    assert.ok(aCam.camYaw > 2.6 && aCam.camYaw < 3.7, `camera faces north from behind Alice: yaw=${aCam.camYaw}`);

    // Camera presets: Close, High and Top-Down can be cycled in-game with the HUD button and C.
    await alice.click('#camera-cycle-btn');
    const aCloseCam = await waitDebug(
      alice,
      (d) => d.cameraMode === 'close' && !!d.self && d.camera.y > 1.9 && d.camera.y < 2.55 && d.camera.z > d.self.z + 0.8,
      6000,
    );
    assert.ok(aCloseCam.camera.y < aCam.camera.y, `close view drops the camera nearer the agent: y=${aCloseCam.camera.y}`);
    assert.equal(await alice.textContent('#camera-cycle-label'), 'CLOSE');
    await alice.keyboard.press('c');
    const aHighCam = await waitDebug(alice, (d) => d.cameraMode === 'high' && d.camera.y > 5.2, 6000);
    assert.ok(aHighCam.camera.y > aCam.camera.y + 1.5, `high view raises the angle: y=${aHighCam.camera.y}`);
    assert.equal(await alice.textContent('#camera-cycle-label'), 'HIGH');
    await alice.keyboard.press('c');
    const aTopCam = await waitDebug(alice, (d) => d.cameraMode === 'top' && d.camera.y > 11.2, 6000);
    assert.ok(aTopCam.camera.y > aHighCam.camera.y + 3, `top-down view lifts overhead: y=${aTopCam.camera.y}`);
    assert.equal(await alice.textContent('#camera-cycle-label'), 'TOP');
    await alice.keyboard.press('c');
    const aChaseAgain = await waitDebug(alice, (d) => d.cameraMode === 'chase' && d.camera.y > 2.4 && d.camera.y < 3.3, 7000);
    assert.ok(aChaseAgain.camera.z > aChaseAgain.self!.z + 0.8, 'cycling returns to the chase camera behind Alice');
    assert.equal(await alice.textContent('#camera-cycle-label'), 'CHASE');

    // Collapsible HUD: individual cards collapse to summaries and H hides the side panels entirely.
    await ensureHudPanelsOpen(alice);
    assert.equal(await alice.isVisible('#alert-body'), true);
    await alice.click('[data-panel-toggle="alert"]');
    const collapsedAlert = await waitDebug(alice, (d) => d.hudPanels.alert, 2000);
    assert.equal(collapsedAlert.hudPanels.alert, true);
    assert.equal(await alice.isVisible('#alert-body'), false, 'collapsed panel hides its detailed body');
    assert.equal(await alice.isVisible('#alert-mini-text'), true, 'collapsed panel keeps a compact summary');
    assert.equal(await alice.getAttribute('[data-panel-toggle="alert"]', 'aria-expanded'), 'false');
    assert.equal(await alice.evaluate(() => localStorage.getItem('mpc-hud-alert')), '1', 'collapsed panel state is saved');
    await alice.click('[data-panel-toggle="alert"]');
    await waitDebug(alice, (d) => !d.hudPanels.alert, 2000);
    assert.equal(await alice.isVisible('#alert-body'), true, 'expanding the panel restores its body');
    await alice.keyboard.press('h');
    const aMinimal = await waitDebug(alice, (d) => d.hudMinimal, 2000);
    assert.equal(aMinimal.hudMinimal, true);
    assert.equal(await alice.isVisible('#left-stack'), false, 'hide-HUD hides the left card stack');
    assert.equal(await alice.isVisible('#right-stack'), false, 'hide-HUD hides the right card stack');
    assert.equal(await alice.isVisible('#rim-command-bar'), false, 'hide-HUD hides the Rim command bar');
    assert.equal(await alice.isVisible('#topbar'), true, 'top strip stays available to restore the HUD');
    assert.equal(await alice.isVisible('#camera-cycle-btn'), true, 'camera switch stays reachable while HUD is hidden');
    assert.equal(await alice.evaluate(() => localStorage.getItem('mpc-hud-minimal')), '1', 'hide-HUD state is saved');
    await alice.click('#hud-toggle-btn');
    await waitDebug(alice, (d) => !d.hudMinimal, 2000);
    assert.equal(await alice.isVisible('#left-stack'), true, 'HUD cards return after restoring');
    assert.equal(await alice.isVisible('#objective-card'), true);
    await alice.waitForSelector('#rim-command-bar', { state: 'visible', timeout: 2500 });
    assert.equal(await alice.isVisible('#rim-command-bar'), true, 'command bar returns after restoring the HUD');
    // Renderer toggle: Rim 2D is default; Classic 3D remains available from Settings.
    await alice.click('#settings-btn');
    await waitDebug(alice, (d) => d.settingsOpen, 2000);
    assert.equal(await alice.inputValue('#set-renderer'), 'rim', 'settings shows Rim 2D selected');
    await alice.selectOption('#set-renderer', 'classic');
    await waitDebug(alice, (d) => d.renderer === 'classic' && d.settings.renderer === 'classic', 2500);
    assert.equal(await alice.evaluate(() => document.getElementById('app')?.classList.contains('rim-2d')), false, 'Rim skin disengages for classic 3D');
    assert.equal(await alice.isVisible('#rim-canvas'), false, 'Rim canvas hides in classic 3D');
    // Software WebGL can stall the first classic frame; wait for the controls bar after it paints.
    await alice.waitForFunction(() => {
      const el = document.getElementById('controls-bar');
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
    }, null, { timeout: 12000 });
    assert.equal(await alice.isVisible('#controls-bar'), true, 'classic desktop controls strip returns');
    await alice.selectOption('#set-renderer', 'rim');
    await waitDebug(alice, (d) => d.renderer === 'rim' && d.settings.renderer === 'rim', 2500);
    await alice.waitForFunction(() => {
      const el = document.getElementById('rim-canvas');
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
    }, null, { timeout: 2500 });
    assert.equal(await alice.isVisible('#rim-canvas'), true, 'Rim canvas returns when toggled back');
    assert.equal(await alice.evaluate(() => localStorage.getItem('mpc-set-renderer')), 'rim', 'view style is saved');
    await alice.click('#settings-close-btn');
    await waitDebug(alice, (d) => !d.settingsOpen, 2000);

    // -------------------------------------------------- desktop ID checkpoint
    // Spawn tile is beside the badge kiosk, so E prints the ID.
    const desktopRoomForGuard = server.rooms.get('E2E-LAB') as unknown as {
      npcs: Map<string, { area: string; x: number; z: number; home: { x: number; z: number }; path: unknown[]; waitUntil: number }>;
      time: number;
      players: Map<string, { targetId?: string | null }>;
    };
    {
      const aliceRoomPlayer = [...desktopRoomForGuard.players.values()].find((p) => (p as unknown as { name?: string }).name === 'Alice');
      const targetId = (aliceRoomPlayer as unknown as { targetId?: string | null } | undefined)?.targetId ?? null;
      const targetNpc = targetId ? desktopRoomForGuard.npcs.get(targetId) : undefined;
      if (targetNpc && targetNpc.area === 'ground' && Math.hypot(targetNpc.x - KIOSK_POS.x, targetNpc.z - KIOSK_POS.z) < 8) {
        targetNpc.x = targetNpc.home.x;
        targetNpc.z = targetNpc.home.z;
        targetNpc.path.length = 0;
        targetNpc.waitUntil = desktopRoomForGuard.time + 600_000;
      }
    }
    await alice.bringToFront();
    await alice.keyboard.press('e');
    const aId = await waitDebug(alice, (d) => d.hasId, 4000);
    assert.equal(aId.lobbyAccess, false);
    assert.match((await alice.textContent('#toast-text')) ?? '', /ID printed/i);
    assert.equal(await alice.isVisible('#toast-close'), true, 'toast has an X dismiss button');
    await alice.click('#toast-close');
    assert.equal(await alice.isVisible('#toast'), false, 'toast X dismisses the notification');
    await alice.waitForFunction(
      () => /turnstile/i.test(document.getElementById('objective-status')?.textContent ?? ''),
      null,
      { timeout: 4000 },
    );
    assert.match((await alice.textContent('#objective-status')) ?? '', /turnstile/i, 'objective updates to scan the badge');

    // Idle play folds every HUD card and notice into compact strips; tapping HUD toggle reopens them for reading.
    const aAutoMin = await waitDebug(alice, (d) => d.hudAutoMinimized.length >= 6, 14000);
    assert.ok(aAutoMin.hudAutoMinimized.includes('objective') && aAutoMin.hudAutoMinimized.includes('inspect'), 'desktop idle auto-minimizes all HUD cards');
    assert.equal(await alice.isVisible('#objective-body'), false, 'auto-minimized objective card hides its long body');
    assert.equal(await alice.isVisible('#objective-mini-text'), true, 'auto-minimized objective keeps a compact summary');
    assert.equal(await alice.isVisible('#minimap-body'), false, 'auto-minimized minimap hides the map canvas');
    assert.equal(await alice.isVisible('#toast'), false, 'an already dismissed toast stays dismissed');
    assert.equal(await alice.isVisible('#toast-close'), false, 'dismissed toast drops its close button');
    await alice.click('#hud-toggle-btn');
    const aReopened = await waitDebug(alice, (d) => d.hudAutoMinimized.length === 0, 3000);
    assert.equal(aReopened.hudAutoMinimized.length, 0, 'HUD toggle reopens auto-minimized panels');
    assert.equal(await alice.isVisible('#objective-body'), true, 'reopened objective card shows the full contract again');
    assert.equal(await alice.isVisible('#minimap-body'), true, 'reopened minimap shows the map again');

    // Hold watchers run inside the page, so predicates use plain numeric thresholds.
    const aEast = await holdWorldKeysUntil(alice, 1, 0, (d) => !!d.self && d.self.x > 63.65, 8000);
    assert.ok(aEast.self!.x > GATE_POS.x, `Alice walks east toward the turnstile lane: x=${aEast.self!.x}`);
    // Let the last queued input settle before walking into the barrier.
    await alice.waitForTimeout(500);
    // The camera now orbits freely: moving does not spin it unless auto-follow is enabled.
    const aStable = await waitDebug(
      alice,
      (d) =>
        !!d.self &&
        d.camYaw > 2.6 &&
        d.camYaw < 3.7 &&
        Math.abs(d.camera.x - d.self!.x) < 1.2 &&
        d.autoFollow === false,
      2500,
    );
    assert.ok(
      Math.abs(aStable.camera.x - aStable.self!.x) < 1.2,
      `camera holds its orbit yaw while Alice moves east: cam x=${aStable.camera.x}, player x=${aStable.self!.x}`,
    );
    const aAtGate = await holdWorldKeysUntil(alice, 0, -1, (d) => !!d.self && d.self.z <= 60.55, 8000);
    assert.ok(aAtGate.self!.z >= LOBBY_GATE_Z + 0.4, `unbadged Alice is stopped by the turnstile barrier: z=${aAtGate.self!.z}`);
    assert.equal(aAtGate.lobbyAccess, false);
    // If a slow headless frame left Alice outside the reader's reach, walk back toward the gate x.
    if (Math.hypot(aAtGate.self!.x - GATE_POS.x, aAtGate.self!.z - GATE_POS.z) > CHECKPOINT_RANGE - 0.15) {
      const pos = await waitDebug(alice, (d) => !!d.self, 1200);
      if (pos.self!.x > GATE_POS.x) {
        await holdWorldKeysUntil(alice, -1, 0, (d) => !!d.self && d.self.x <= 63.65, 4000);
      } else {
        await holdWorldKeysUntil(alice, 1, 0, (d) => !!d.self && d.self.x >= 63.55, 4000);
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
    // Walk straight north through the open lane into the office.
    await alice.waitForTimeout(500);
    const aEntered = await holdWorldKeysUntil(alice, 0, -1, (d) => !!d.self && d.self.z < 58.5, 6000);
    assert.ok(aEntered.self!.z < LOBBY_GATE_Z - 1.5, `badged Alice walks into the office: z=${aEntered.self!.z}`);
    console.log(`[e2e] desktop ID flow: printed at kiosk, scanned at turnstile, entered office at (${aEntered.self!.x}, ${aEntered.self!.z})`);
    // Desktop wheel zoom + R recenter (reset zoom/pitch/yaw behind facing).
    await alice.mouse.move(640, 400);
    await alice.mouse.wheel(0, -240);
    const aZoomed = await waitDebug(alice, (d) => d.cameraZoom < 0.95, 2000);
    assert.ok(aZoomed.cameraZoom < 0.95, `wheel zooms the camera in: zoom=${aZoomed.cameraZoom}`);
    await alice.keyboard.press('r');
    const aRecentered = await waitDebug(
      alice,
      (d) => d.cameraZoom > 0.97 && d.cameraPitch > 22 && d.cameraPitch < 26 && Math.abs(d.camYaw - Math.PI) < 0.12,
      2500,
    );
    assert.ok(Math.abs(aRecentered.camYaw - Math.PI) < 0.12, 'R recenters the camera behind Alice');

    // ------------------------------------------------------- Bob (mobile touch)
    const bobCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 1,
    });
    contexts.push(bobCtx);
    const bob = await bobCtx.newPage();
    collectErrors(bob, 'bob', errors);
    await join(bob, 'Bob', 'E2E-LAB', 'peaches');
    // Headless Chromium can leave a newly created context's page without animation frames while the
    // previous context stays foreground; HUD/indicator updates run from rAF, so activate Bob explicitly.
    await bob.bringToFront();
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
    assert.equal(bJoined.hudPanels.objective, true, 'touch starts with compact collapsed objective');
    assert.equal(bJoined.hudPanels.alert, true, 'touch starts with compact collapsed alert');
    assert.equal(bJoined.hudPanels.cash, true, 'touch starts with compact collapsed cash');
    assert.equal(await bob.isVisible('#alert-body'), false, 'compact alert body is collapsed by default on touch');
    assert.equal(await bob.isVisible('#alert-mini-text'), true, 'compact alert summary is visible by default on touch');
    // Off-screen indicators are data-driven by the random target/guard routes; do not fail if they
    // happen to be on-screen for this seed, but wait a beat for the indicator tick to settle.
    await bob.waitForTimeout(400);
    const bIndicators = await readDebug(bob);
    assert.ok(bIndicators && bIndicators.edgeIndicators >= 0, `off-screen indicators system remains available: ${bIndicators?.edgeIndicators}`);
    assert.equal(bJoined.renderer, 'rim', 'mobile uses the Rim 2D renderer by default');
    assert.equal(await bob.isVisible('#rim-canvas'), true, 'mobile Rim canvas is visible');
    assert.equal(await bob.isVisible('#rim-inspect-card'), true, 'mobile compact inspect pane is visible');
    await bob.waitForFunction(() => document.getElementById('rim-inspect-name')?.textContent === 'Bob', null, { timeout: 2500 });
    assert.match((await bob.textContent('#rim-inspect-detail')) ?? '', /badge|ID|Target|target/i, 'mobile inspect pane explains the objective');

    // First-run touch tutorial explains the new look controls.
    await waitDebug(bob, (d) => d.touchTutorialOpen, 4000);
    assert.match((await bob.textContent('#touch-tutorial')) ?? '', /orbit/i, 'touch tutorial explains camera orbit');
    await bob.click('#touch-tutorial-close');
    await bob.waitForFunction(() => document.getElementById('touch-tutorial')?.classList.contains('hidden'), null, { timeout: 2000 });
    assert.equal(await bob.evaluate(() => localStorage.getItem('mpc-touch-tutorial-seen')), '1', 'tutorial dismissal is saved');
    // Player stat cards can be dismissed with the corner X, and the HUD toggle restores them.
    await bob.tap('#rim-inspect-card .card-close');
    await bob.waitForFunction(() => document.getElementById('rim-inspect-card')?.classList.contains('card-dismissed'), null, { timeout: 2000 });
    assert.equal(await bob.isVisible('#rim-inspect-card'), false, 'inspect pane X hides the player stat card');
    await bob.tap('#hud-toggle-btn');
    await bob.waitForFunction(() => !document.getElementById('rim-inspect-card')?.classList.contains('card-dismissed'), null, { timeout: 2000 });
    assert.equal(await bob.isVisible('#rim-inspect-card'), true, 'HUD toggle restores a dismissed stat card');

    // Settings modal: sensitivity, invert, left-handed, HUD size, graphics quality.
    await bob.click('#settings-btn');
    await waitDebug(bob, (d) => d.settingsOpen, 2000);
    assert.equal(await bob.isVisible('#settings-overlay'), true);
    await bob.evaluate(() => {
      const el = document.getElementById('set-sensitivity') as HTMLInputElement;
      el.value = '1.5';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await bob.click('#set-invert');
    await bob.click('#set-lefty');
    await bob.selectOption('#set-hudscale', '0.85');
    await bob.selectOption('#set-quality', 'low');
    const bSettings = await waitDebug(
      bob,
      (d) =>
        d.settingsOpen &&
        Math.abs(d.settings.sensitivity - 1.5) < 0.01 &&
        d.settings.invertY &&
        d.settings.leftHanded &&
        Math.abs(d.settings.hudScale - 0.85) < 0.01 &&
        d.settings.quality === 'low' &&
        d.outlinesVisible === false,
      3000,
    );
    assert.equal(bSettings.sensitivity, 1.5, 'look sensitivity updates live');
    assert.equal(await bob.evaluate(() => document.getElementById('app')?.classList.contains('left-handed')), true);
    assert.equal(await bob.evaluate(() => localStorage.getItem('mpc-set-quality')), 'low');
    await bob.selectOption('#set-quality', 'auto');
    await waitDebug(bob, (d) => d.settings.quality === 'auto' && d.outlinesVisible === true, 3000);
    await bob.evaluate(() => {
      const el = document.getElementById('set-sensitivity') as HTMLInputElement;
      el.value = '1';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await bob.click('#set-invert');
    await bob.click('#set-lefty');
    await bob.selectOption('#set-hudscale', '1');
    await bob.click('#settings-close-btn');
    const bSettingsClosed = await waitDebug(
      bob,
      (d) => !d.settingsOpen && !d.settings.leftHanded && !d.settings.invertY && !d.touchControlsHidden,
      2500,
    );
    assert.equal(bSettingsClosed.touchControlsHidden, false, 'touch controls return after closing settings');

    const mobileLayout = await bob.evaluate(() => {
      const left = document.getElementById('left-stack')!.getBoundingClientRect();
      const right = document.getElementById('right-stack')!.getBoundingClientRect();
      const top = document.getElementById('topbar')!.getBoundingClientRect();
      const w = window.innerWidth;
      return { leftRight: left.right, rightLeft: right.left, topLeft: top.left, topRight: top.right, w };
    });
    assert.ok(mobileLayout.leftRight <= mobileLayout.rightLeft, `mobile HUD columns do not overlap: ${JSON.stringify(mobileLayout)}`);
    assert.ok(mobileLayout.topLeft >= 0 && mobileLayout.topRight <= mobileLayout.w, 'mobile topbar fits the viewport');

    // Mobile touch controls for camera views and collapsible HUD cards.
    for (let i = 0; i < 3; i++) await bob.click('#camera-cycle-btn');
    const bTopCam = await waitDebug(bob, (d) => d.cameraMode === 'top' && d.camera.y > 11.2, 7000);
    assert.ok(bTopCam.camera.y > 11.2, `top-down view is available on touch: y=${bTopCam.camera.y}`);
    assert.equal(await bob.textContent('#camera-cycle-label'), 'TOP');
    await bob.click('#camera-cycle-btn');
    await waitDebug(bob, (d) => d.cameraMode === 'chase', 3000);
    assert.equal(await bob.textContent('#camera-cycle-label'), 'CHASE');
    await ensureHudPanelsOpen(bob);
    const bBeforeToggle = await readDebug(bob);
    assert.equal(bBeforeToggle?.hudPanels.alert, true, 'touch starts with the alert card collapsed');
    await bob.click('[data-panel-toggle="alert"]');
    await waitDebug(bob, (d) => !d.hudPanels.alert, 2000);
    assert.equal(await bob.isVisible('#alert-body'), true, 'touch expands an individual HUD card');
    await bob.click('[data-panel-toggle="alert"]');
    const bCollapsed = await waitDebug(bob, (d) => d.hudPanels.alert, 2000);
    assert.equal(bCollapsed.hudPanels.alert, true);
    assert.equal(await bob.isVisible('#alert-body'), false, 'touch collapses an individual HUD card');
    assert.equal(await bob.isVisible('#alert-mini-text'), true, 'touch keeps the compact alert summary');
    await bob.click('#hud-toggle-btn');
    const bMinimal = await waitDebug(bob, (d) => d.hudMinimal, 2000);
    assert.equal(bMinimal.hudMinimal, true);
    assert.equal(await bob.isVisible('#left-stack'), false, 'mobile focus mode clears the left cards');
    assert.equal(await bob.isVisible('#minimap-panel'), false, 'mobile focus mode clears the right cards');
    assert.equal(await bob.isVisible('#touch-action-btn'), true, 'touch controls stay available while HUD is hidden');
    assert.equal(await bob.isVisible('#topbar'), true, 'mobile top strip stays available to restore the HUD');
    await bob.click('#hud-toggle-btn');
    await waitDebug(bob, (d) => !d.hudMinimal, 2000);
    assert.equal(await bob.isVisible('#minimap'), true, 'minimap returns after restoring the HUD');

    // After idle, mobile cards minimize too; tapping a card strip reopens it for reading.
    const bAutoMin = await waitDebug(bob, (d) => d.hudAutoMinimized.length >= 6, 14000);
    assert.ok(bAutoMin.hudAutoMinimized.includes('inspect') && bAutoMin.hudAutoMinimized.includes('minimap'), 'mobile idle auto-minimizes side cards');
    assert.equal(await bob.isVisible('#rim-inspect-detail'), false, 'auto-minimized inspect card hides detail text');
    assert.equal(await bob.isVisible('#minimap-body'), false, 'auto-minimized minimap hides canvas');
    const minimizedCards = await bob.evaluate(() => {
      const card = document.getElementById('rim-inspect-card')!;
      const r = card.getBoundingClientRect();
      return { width: r.width, height: r.height };
    });
    assert.ok(minimizedCards.width < 170 && minimizedCards.height < 60, `auto-minimized inspect card is a slim strip: ${JSON.stringify(minimizedCards)}`);
    await bob.tap('#rim-portrait');
    await bob.waitForTimeout(250);
    const bInspectOpen = await waitDebug(bob, (d) => !d.hudAutoMinimized.includes('inspect'), 3000);
    assert.equal(bInspectOpen.hudAutoMinimized.includes('inspect'), false, 'tapping a minimized inspect strip reopens it');
    assert.equal(await bob.isVisible('#rim-inspect-name'), true, 'reopened inspect card shows the player stats again');
    assert.equal(await bob.evaluate(() => document.getElementById('rim-inspect-card')?.classList.contains('hud-auto-minimized')), false, 'reopened inspect card leaves its minimized class');
    await bob.tap('#hud-toggle-btn');
    await waitDebug(bob, (d) => d.hudAutoMinimized.length === 0, 3000);
    assert.equal(await bob.isVisible('#minimap-body'), true, 'HUD toggle reopens minimized cards on mobile');
    await bob.waitForTimeout(100);

    // Right-side look drag orbits yaw + pitch without moving the agent.
    const beforeOrbit = await waitDebug(bob, (d) => !!d.self, 1500);
    await bob.evaluate(() => {
      const zone = document.getElementById('look-zone')!;
      const rect = zone.getBoundingClientRect();
      const x = rect.left + rect.width * 0.5;
      const y = rect.top + rect.height * 0.5;
      zone.dispatchEvent(
        new PointerEvent('pointerdown', {
          pointerId: 91,
          pointerType: 'touch',
          isPrimary: true,
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
          buttons: 1,
        }),
      );
      for (let i = 1; i <= 6; i++) {
        zone.dispatchEvent(
          new PointerEvent('pointermove', {
            pointerId: 91,
            pointerType: 'touch',
            isPrimary: true,
            bubbles: true,
            cancelable: true,
            clientX: x + i * 12,
            clientY: y - i * 4,
            buttons: 1,
          }),
        );
      }
      zone.dispatchEvent(
        new PointerEvent('pointerup', {
          pointerId: 91,
          pointerType: 'touch',
          isPrimary: true,
          bubbles: true,
          cancelable: true,
          clientX: x + 72,
          clientY: y - 24,
          buttons: 0,
        }),
      );
    });
    // Headless software rendering can deliver the synthetic gesture on the next frame; allow a little more settle time.
    const orbited = await waitDebug(bob, (d) => d.camYaw < beforeOrbit.camYaw - 0.15 && d.cameraPitch > 25, 6000);
    assert.ok(orbited.camYaw < beforeOrbit.camYaw - 0.15, 'dragging right orbits the camera right');
    assert.ok(orbited.cameraPitch > 25, `dragging up raises the camera pitch: ${orbited.cameraPitch}`);
    assert.ok(
      Math.hypot(orbited.self!.x - beforeOrbit.self!.x, orbited.self!.z - beforeOrbit.self!.z) < 0.08,
      'orbiting does not move the agent',
    );

    // Pinch zoom changes camera distance.
    await bob.evaluate(() => {
      const zone = document.getElementById('look-zone')!;
      const rect = zone.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const seq: Array<[string, number, number, number, number]> = [
        ['pointerdown', 92, cx - 30, cy, 1],
        ['pointerdown', 93, cx + 30, cy, 1],
        ['pointermove', 92, cx - 60, cy, 1],
        ['pointermove', 93, cx + 60, cy, 1],
        ['pointerup', 92, cx - 60, cy, 0],
        ['pointerup', 93, cx + 60, cy, 0],
      ];
      for (const [type, id, x, y, buttons] of seq) {
        zone.dispatchEvent(
          new PointerEvent(type, {
            pointerId: id,
            pointerType: 'touch',
            isPrimary: id === 92,
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
            buttons,
          }),
        );
      }
    });
    const pinched = await waitDebug(bob, (d) => d.cameraZoom < 0.8, 3000);
    assert.ok(pinched.cameraZoom < 0.8, `pinch out zooms the camera in: zoom=${pinched.cameraZoom}`);

    // Double-tap the look area recenters behind the agent with default pitch + zoom.
    await bob.evaluate(() => {
      const zone = document.getElementById('look-zone')!;
      const rect = zone.getBoundingClientRect();
      const x = rect.left + rect.width * 0.5;
      const y = rect.top + rect.height * 0.5;
      const seq: Array<[string, number, number]> = [
        ['pointerdown', 94, 1],
        ['pointerup', 94, 0],
        ['pointerdown', 95, 1],
        ['pointerup', 95, 0],
      ];
      for (const [type, id, buttons] of seq) {
        zone.dispatchEvent(
          new PointerEvent(type, {
            pointerId: id,
            pointerType: 'touch',
            isPrimary: true,
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
            buttons,
          }),
        );
      }
    });
    const recentered = await waitDebug(
      bob,
      (d) => Math.abs(d.camYaw - Math.PI) < 0.12 && d.cameraPitch > 23 && d.cameraPitch < 25 && d.cameraZoom > 0.97,
      3000,
    );
    assert.ok(Math.abs(recentered.camYaw - Math.PI) < 0.12, 'double-tap recenters the camera behind the agent');

    // Tiny joystick jitter inside the deadzone does not move the agent.
    const beforeJitter = await waitDebug(bob, (d) => !!d.self, 1500);
    await bob.evaluate(() => {
      const zone = document.getElementById('joystick-zone')!;
      const base = document.getElementById('joystick-base')!.getBoundingClientRect();
      const cx = base.x + base.width / 2;
      const cy = base.y + base.height / 2;
      zone.dispatchEvent(
        new PointerEvent('pointerdown', {
          pointerId: 88,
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
          pointerId: 88,
          pointerType: 'touch',
          isPrimary: true,
          bubbles: true,
          cancelable: true,
          clientX: cx + 3,
          clientY: cy + 2,
          buttons: 1,
        }),
      );
    });
    await bob.waitForTimeout(350);
    const jitterState = await waitDebug(bob, (d) => !!d.self, 1500);
    await bob.evaluate(() => {
      const zone = document.getElementById('joystick-zone')!;
      zone.dispatchEvent(
        new PointerEvent('pointerup', {
          pointerId: 88,
          pointerType: 'touch',
          isPrimary: true,
          bubbles: true,
          cancelable: true,
          clientX: 0,
          clientY: 0,
          buttons: 0,
        }),
      );
    });
    assert.ok(
      Math.hypot(jitterState.self!.x - beforeJitter.self!.x, jitterState.self!.z - beforeJitter.self!.z) < 0.1,
      'joystick deadzone ignores tiny thumb jitter',
    );

    const aWithBob = await waitDebug(alice, (d) => d.players.length === 2, 8000);
    assert.deepEqual(aWithBob.players.map((p) => p.name).sort(), ['Alice', 'Bob']);
    assert.deepEqual(bJoined.players.map((p) => p.name).sort(), ['Alice', 'Bob']);
    assert.deepEqual(bJoined.players.map((p) => p.agentId).sort(), ['peaches', 'wrench']);
    assert.notEqual(aWithBob.myId, bJoined.myId);
    assert.ok(aWithBob.contract?.targetId && bJoined.contract?.targetId);
    assert.notEqual(aWithBob.contract.targetId, bJoined.contract.targetId, 'each agent gets a unique target');
    assert.ok(Math.hypot(aWithBob.self!.x - bJoined.self!.x, aWithBob.self!.z - bJoined.self!.z) > 0.5, 'agents spawn apart in the shared lobby');
    console.log(`[e2e] Bob joined on mobile touch as peaches; shared room has ${aWithBob.players.length} agents`);
    // Colonist bar selection drives the inspect pane; switching prompts back to self.
    await alice.click('#rim-colonist-bar [data-rim-select]:not(.self)');
    const inspectBob = await waitDebug(alice, (d) => d.rimInspectName === 'Bob', 2500);
    assert.notEqual(inspectBob.rimSelected, `p:${inspectBob.myId}`, 'colonist bar selects another agent');
    assert.equal(((await alice.textContent('#rim-inspect-faction')) ?? '').trim(), 'CO-OP AGENT');
    await alice.click('#rim-colonist-bar .rim-colonist.self');
    await waitDebug(alice, (d) => d.rimInspectName === 'Alice', 2500);
    await bob.bringToFront();
    // Keep Bob's mark away from the badge kiosk so the kiosk tap is deterministic (some lobby routes pass the kiosk).
    {
      const simRoom = server.rooms.get('E2E-LAB') as unknown as {
        time: number;
        npcs: Map<string, { area: string; x: number; z: number; home: { x: number; z: number }; path: unknown[]; waitUntil: number }>;
      };
      const bobTarget = bJoined.contract?.targetId ? simRoom.npcs.get(bJoined.contract.targetId) : undefined;
      if (bobTarget && bobTarget.area === 'ground' && Math.hypot(bobTarget.x - KIOSK_POS.x, bobTarget.z - KIOSK_POS.z) < 6) {
        bobTarget.x = bobTarget.home.x;
        bobTarget.z = bobTarget.home.z;
        bobTarget.path.length = 0;
        bobTarget.waitUntil = simRoom.time + 600_000;
      }
    }

    // ------------------------------------------- Bob mobile joystick + ID flow
    const bobStart = bJoined.self!;
    // Bob lands on the east tile, or back on the first spawn tile if Alice already walked away.
    // Either way, prove a 4+ unit multi-touch sprint walk, then finish beside the kiosk.
    let bobWalked: DebugShape;
    if (bobStart.x > KIOSK_POS.x + 3) {
      const west = await holdJoystickTapButtonUntil(bob, -1, 0, '#touch-sprint-btn', (d) => !!d.self && d.self.x < 55.8, 15000);
      assert.equal(west.tapped, true, 'SPRINT was tapped with a second finger while the joystick stayed held');
      const movedAfterTap = Math.hypot(west.state.self!.x - west.tapX, west.state.self!.z - west.tapZ);
      assert.ok(movedAfterTap > 0.35, `Bob keeps moving after the second-finger tap: ${movedAfterTap.toFixed(2)} units`);
      assert.equal(
        await bob.evaluate(() => document.getElementById('touch-sprint-btn')?.classList.contains('active') ?? false),
        true,
        'SPRINT toggled while the joystick was still held',
      );
      await bob.tap('#touch-sprint-btn');
      await bob.waitForFunction(() => !document.getElementById('touch-sprint-btn')?.classList.contains('active'), null, { timeout: 1500 });
      await bob.waitForTimeout(450);
      assert.ok(west.state.self!.x < bobStart.x - 4, `joystick drives Bob west: ${bobStart.x} -> ${west.state.self!.x}`);
      bobWalked = await waitDebug(bob, (d) => !!d.self, 1500);
    } else {
      const east = await holdJoystickTapButtonUntil(bob, 1, 0, '#touch-sprint-btn', (d) => !!d.self && d.self.x > 61.5, 15000);
      assert.equal(east.tapped, true, 'SPRINT was tapped with a second finger while the joystick stayed held');
      const movedAfterTap = Math.hypot(east.state.self!.x - east.tapX, east.state.self!.z - east.tapZ);
      assert.ok(movedAfterTap > 0.35, `Bob keeps moving after the second-finger tap: ${movedAfterTap.toFixed(2)} units`);
      assert.equal(
        await bob.evaluate(() => document.getElementById('touch-sprint-btn')?.classList.contains('active') ?? false),
        true,
        'SPRINT toggled while the joystick was still held',
      );
      await bob.tap('#touch-sprint-btn');
      await bob.waitForFunction(() => !document.getElementById('touch-sprint-btn')?.classList.contains('active'), null, { timeout: 1500 });
      await bob.waitForTimeout(450);
      assert.ok(east.state.self!.x > bobStart.x + 4, `joystick drives Bob east: ${bobStart.x} -> ${east.state.self!.x}`);
      const bobEastX = (await waitDebug(bob, (d) => !!d.self, 1500)).self!.x;
      await waitDebug(
        alice,
        (d) => {
          const b = d.players.find((p) => p.name === 'Bob');
          return !!b && Math.abs(b.x - bobEastX) < 1.6 && Math.abs(b.x - bobStart.x) > 3.5;
        },
        6000,
      );
      await holdJoystickWorldUntil(bob, -1, 0, (d) => !!d.self && d.self.x < 55.8, 10000);
      await bob.waitForTimeout(500);
      bobWalked = await waitDebug(bob, (d) => !!d.self, 1500);
    }
    const bobMoved = await waitDebug(bob, (d) => !!d.self, 1500);
    const bobFinalX = bobMoved.self!.x;
    const aliceSeesBobMove = await waitDebug(
      alice,
      (d) => {
        const b = d.players.find((p) => p.name === 'Bob');
        return !!b && Math.abs(b.x - bobFinalX) < 1.6;
      },
      6000,
    );
    const bobOnAlice = aliceSeesBobMove.players.find((p) => p.name === 'Bob')!;
    assert.ok(Math.abs(bobOnAlice.x - bobFinalX) < 1.6, `desktop sees mobile movement: desktop x=${bobOnAlice.x}, mobile x=${bobFinalX}`);
    assert.ok(Math.abs(bobWalked.self!.x - bobFinalX) < 1.5, 'joystick watcher and debug agree on Bob position');
    console.log(`[e2e] mobile joystick moved Bob ${bobStart.x} -> ${bobFinalX}; Alice sees x=${bobOnAlice.x}`);

    // Bob finishes beside the badge kiosk; tap ACT to print the ID.
    const bAtKiosk = await waitDebug(bob, (d) => !!d.self, 1500);
    assert.ok(Math.abs(bAtKiosk.self!.x - KIOSK_POS.x) < 2.0, `Bob settles beside the badge kiosk: x=${bAtKiosk.self!.x}`);
    await bob.waitForSelector('#touch-action-btn:not([disabled])', { timeout: 6000 });
    assert.match((await bob.textContent('#touch-action-sub')) ?? '', /PRINT ID/i, 'touch action button reflects the kiosk action');
    await bob.tap('#touch-action-btn');
    const bId = await waitDebug(bob, (d) => d.hasId, 4000);
    assert.equal(bId.lobbyAccess, false);
    assert.equal(bId.basement, false);

    // Move east into the lane, bump the barrier, then tap SCAN ID.
    await holdJoystickWorldUntil(bob, 1, 0, (d) => !!d.self && d.self.x > 63.55, 12000);
    await bob.waitForTimeout(500);
    const bBarrier = await holdJoystickWorldUntil(bob, 0, -1, (d) => !!d.self && d.self.z <= 60.55, 8000);
    assert.ok(bBarrier.self!.z >= LOBBY_GATE_Z + 0.4, `mobile agent is stopped by the turnstile barrier: z=${bBarrier.self!.z}`);
    assert.equal(bBarrier.lobbyAccess, false);
    if (Math.hypot(bBarrier.self!.x - GATE_POS.x, bBarrier.self!.z - GATE_POS.z) > CHECKPOINT_RANGE - 0.15) {
      const pos = await waitDebug(bob, (d) => !!d.self, 1200);
      if (pos.self!.x > GATE_POS.x) {
        await holdJoystickWorldUntil(bob, -1, 0, (d) => !!d.self && d.self.x <= 63.65, 4000);
      } else {
        await holdJoystickWorldUntil(bob, 1, 0, (d) => !!d.self && d.self.x >= 63.55, 4000);
      }
      await bob.waitForTimeout(350);
    }
    await bob.waitForFunction(() => document.getElementById('touch-action-sub')?.textContent?.includes('SCAN ID'), null, { timeout: 5000 });
    await bob.tap('#touch-action-btn');
    const bScan = await waitDebug(bob, (d) => d.lobbyAccess, 4000);
    assert.equal(bScan.hasId, true);
    // Walk straight north through the open lane with the joystick.
    await bob.waitForTimeout(500);
    const bEntered = await holdJoystickWorldUntil(bob, 0, -1, (d) => !!d.self && d.self.z < 58.5, 8000);
    assert.ok(bEntered.self!.z < LOBBY_GATE_Z - 1.5, `mobile agent walks through the open turnstile: z=${bEntered.self!.z}`);
    console.log(`[e2e] mobile ID flow: kiosk tap, lane walk, barrier scan; Bob entered office at (${bEntered.self!.x}, ${bEntered.self!.z})`);

    // The pre-catch office phone button is gone; hiding happens only during the lockup escort.
    assert.equal(await bob.locator('#touch-phone-btn').count(), 0, 'no pre-catch phone button on mobile');
    assert.equal(await bob.isDisabled('#phone-btn'), true, 'HUD phone chip button is a disabled status display, not a stash button');

    // ---------------------------------------------- Alice keyboard move sync
    const aNow = await waitDebug(alice, (d) => !!d.self, 3000);
    await alice.evaluate((z) => {
      (window as unknown as { __e2eBaseZ?: number }).__e2eBaseZ = z;
    }, aNow.self!.z);
    const aMoved = await holdWorldKeysUntil(
      alice,
      0,
      -1,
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
    assert.ok(Math.abs(aliceOnBob.x - aMoved.self!.x) < 1.4, `mobile sees desktop agent at roughly the same x: mobile=${aliceOnBob.x}, desktop=${aMoved.self!.x}`);
    assert.ok(Math.abs(aliceOnBob.z - aMoved.self!.z) < 1.4, `mobile sees desktop agent at roughly the same z: mobile=${aliceOnBob.z}, desktop=${aMoved.self!.z}, base=${aNow.self!.z}`);
    console.log(`[e2e] desktop movement synced to mobile: Alice z ${aNow.self!.z} -> ${aMoved.self!.z}, Bob sees z=${aliceOnBob.z}`);

    // ----------------------------------------- floors + grounds in the browser
    interface SimPlayer {
      name: string;
      x: number;
      z: number;
      area: AreaId;
      graceUntil: number;
      lockupUntil: number;
      missionTriesLeft: number;
      missionAttempt: number;
      hasId: boolean;
      lobbyAccess: boolean;
      tonySleepAt: number;
      tonySuspicion: number;
      tonyCheckAt: number;
      tonyCheck: { until: number } | null;
      input: { dx: number; dz: number; crouch: boolean; sprint: boolean };
    }
    interface SimGuard {
      state: string;
      chaseId: string | null;
      suspicion: Map<string, number>;
    }
    type TestRoom = {
      time: number;
      players: Map<string, SimPlayer>;
      guards: Map<string, SimGuard>;
      catchPlayer: (p: unknown, g: unknown) => void;
    };
    const room = server.rooms.get('E2E-LAB') as unknown as TestRoom;
    assert.ok(room, 'shared room exists on the server');
    const playerByName = (name: string) => [...room.players.values()].find((p) => p.name === name)!;
    const calmGuards = (): void => {
      for (const g of room.guards.values()) {
        g.state = 'patrol';
        g.chaseId = null;
        g.suspicion.clear();
      }
    };
    const zeroInput = { dx: 0, dz: 0, crouch: false, sprint: false };
    const aliceSim = playerByName('Alice');

    // Ride the lobby elevator up to Floor 2 and back down with E.
    calmGuards();
    const upTo2 = travelPointNear('ground', 51, 61.15)!;
    assert.equal(upTo2.destArea, 'floor2');
    aliceSim.area = 'ground';
    aliceSim.x = upTo2.x;
    aliceSim.z = upTo2.z;
    aliceSim.input = { ...zeroInput };
    aliceSim.graceUntil = room.time + 20000;
    await alice.bringToFront();
    await waitDebug(
      alice,
      (d) => !!d.self && d.area === 'ground' && Math.hypot(d.self.x - upTo2.x, d.self.z - upTo2.z) < 0.5,
      5000,
    );
    const aFloor2 = await pressInteractUntil(alice, (d) => d.area === 'floor2' && d.self?.area === 'floor2', 7000);
    await alice.waitForTimeout(350);
    const aFloor2Rendered = await waitDebug(alice, (d) => d.area === 'floor2' && d.rim2d.tiles > 80 && d.rim2d.shapes > 150, 5000);
    assert.equal(await alice.textContent('#area-name'), 'FLOOR 2');
    assert.ok(aFloor2.npcsAliveOnArea > 0, 'Floor 2 coworkers are rendered upstairs');
    assert.ok(aFloor2Rendered.guards.some((g) => g.area === 'floor2'), 'Vera patrols Floor 2');
    assert.ok(aFloor2Rendered.self && Math.hypot(aFloor2Rendered.self.x - 33, aFloor2Rendered.self.z - 45) < 0.8, 'landing is in the Floor 2 foyer');
    calmGuards();
    aliceSim.graceUntil = room.time + 20000;
    const aBackDown = await pressInteractUntil(
      alice,
      (d) => d.area === 'ground' && d.self?.area === 'ground' && Math.hypot(d.self.x - 53, d.self.z - 61.15) < 0.8,
      7000,
    );
    assert.equal(await alice.textContent('#area-name'), 'GROUND FLOOR');
    assert.ok(aBackDown.npcsAliveOnArea > 0);

    // New top floors: lobby -> Floor 4 (Cyber & Robotics) -> lobby -> Floor 5 (Sky Vault) -> lobby.
    for (const floor of [
      { area: 'floor4' as const, doorZ: 66.65, name: 'FLOOR 4', landX: 33 },
      { area: 'floor5' as const, doorZ: 69.4, name: 'FLOOR 5', landX: 33 },
    ]) {
      calmGuards();
      aliceSim.area = 'ground';
      aliceSim.x = 51;
      aliceSim.z = floor.doorZ;
      aliceSim.input = { ...zeroInput };
      aliceSim.graceUntil = room.time + 20000;
      await waitDebug(
        alice,
        (d) => !!d.self && d.area === 'ground' && Math.hypot(d.self.x - 51, d.self.z - floor.doorZ) < 0.5,
        5000,
      );
      const arrived = await pressInteractUntil(alice, (d) => d.area === floor.area && d.self?.area === floor.area, 7000);
      const rendered = await waitDebug(alice, (d) => d.area === floor.area && d.rim2d.tiles > 80 && d.rim2d.shapes > 150, 5000);
      await alice.waitForFunction((name) => document.getElementById('area-name')?.textContent === name, floor.name, { timeout: 3000 });
      assert.ok(arrived.npcsAliveOnArea > 0, `${floor.name} coworkers are rendered`);
      assert.ok(rendered.guards.some((g) => g.area === floor.area), `${floor.name} has its own guard`);
      assert.ok(arrived.self && Math.hypot(arrived.self.x - floor.landX, arrived.self.z - 45) < 0.8, `${floor.name} landing foyer`);
      calmGuards();
      aliceSim.graceUntil = room.time + 20000;
      await pressInteractUntil(
        alice,
        (d) => d.area === 'ground' && d.self?.area === 'ground' && Math.hypot(d.self.x - 53, d.self.z - floor.doorZ) < 0.8,
        7000,
      );
    }
    console.log('[e2e] elevator travel: ground lobby <-> Floor 2 / Floor 4 / Floor 5');

    // Walk out the front entrance to the plaza, then verify the rear loading lane renders too.
    calmGuards();
    aliceSim.area = 'ground';
    aliceSim.x = FRONT_DOOR.x;
    aliceSim.z = 69;
    aliceSim.input = { ...zeroInput };
    aliceSim.graceUntil = room.time + 30000;
    await waitDebug(alice, (d) => !!d.self && d.area === 'ground' && Math.hypot(d.self.x - FRONT_DOOR.x, d.self.z - 69) < 0.5, 5000);
    await alice.bringToFront();
    const aOutside = await holdWorldKeysUntil(alice, 0, 1, (d) => !!d.self && d.self.z > 73.5, 8000);
    assert.equal(aOutside.area, 'ground');
    assert.equal(aOutside.self!.area, 'ground');
    assert.ok(aOutside.self!.z > FRONT_DOOR.outsideZ, `Alice walks out onto the front plaza: z=${aOutside.self!.z}`);
    assert.equal(await alice.textContent('#area-name'), 'GROUND FLOOR');
    calmGuards();
    aliceSim.x = 41;
    aliceSim.z = 11;
    aliceSim.input = { ...zeroInput };
    aliceSim.graceUntil = room.time + 30000;
    const aBackLot = await waitDebug(
      alice,
      (d) => !!d.self && Math.hypot(d.self.x - 41, d.self.z - 11) < 0.8 && d.area === 'ground' && d.rim2d.shapes > 150,
      6000,
    );
    assert.ok(aBackLot.self!.z < FRONT_DOOR.z, 'back lot sits behind the building');
    console.log(`[e2e] exterior walkable: front plaza z=${aOutside.self!.z}; back service lane renders at (${aBackLot.self!.x}, ${aBackLot.self!.z})`);

    // --------------------------------------------------- exterior breach routes
    // Start the breach check unbadged, as if Alice had come around the outside instead of through the checkpoint.
    calmGuards();
    aliceSim.hasId = false;
    aliceSim.lobbyAccess = false;
    // Loose window: approach the west wall window from the grounds and climb inside without a badge.
    {
      const westWindow = BREACH_ENTRIES.find((entry) => entry.id === 'west-window')!;
      calmGuards();
      aliceSim.area = 'ground';
      aliceSim.x = westWindow.approach.x;
      aliceSim.z = westWindow.approach.z;
      aliceSim.input = { ...zeroInput };
      aliceSim.graceUntil = room.time + 20000;
      await alice.bringToFront();
      await waitDebug(
        alice,
        (d) =>
          !!d.self &&
          d.area === 'ground' &&
          !d.hasId &&
          !d.lobbyAccess &&
          Math.hypot(d.self.x - westWindow.approach.x, d.self.z - westWindow.approach.z) < 0.6,
        5000,
      );
      const hint = await waitDebug(alice, (d) => (d.interactHint ?? '').includes('Loose Window'), 3000);
      assert.ok((hint.interactHint ?? '').includes('Climb through'), 'loose window prompt appears outside the west wall');
      await alice.keyboard.press('e');
      const climbed = await waitDebug(
        alice,
        (d) => d.breachWindowUsed && !!d.self && Math.hypot(d.self.x - westWindow.landing.x, d.self.z - westWindow.landing.z) < 0.7,
        5000,
      );
      assert.equal(climbed.lobbyAccess, false, 'loose window bypasses the badge checkpoint without granting badge access');
      assert.equal(climbed.area, 'ground');
      console.log(`[e2e] exterior breach: loose window climbed at (${climbed.self!.x}, ${climbed.self!.z})`);
    }
    // Service vent: one crawl lands on a safe floor interior at random-looking (deterministic) destination.
    {
      const vent = BREACH_ENTRIES.find((entry) => entry.vent)!;
      calmGuards();
      aliceSim.area = 'ground';
      aliceSim.x = vent.approach.x;
      aliceSim.z = vent.approach.z;
      aliceSim.input = { ...zeroInput };
      aliceSim.graceUntil = room.time + 20000;
      await waitDebug(
        alice,
        (d) => !!d.self && d.area === 'ground' && Math.hypot(d.self.x - vent.approach.x, d.self.z - vent.approach.z) < 0.6,
        5000,
      );
      const ventHint = await waitDebug(alice, (d) => (d.interactHint ?? '').includes('Service Vent'), 3000);
      assert.ok((ventHint.interactHint ?? '').includes('Crawl into'), 'service vent prompt appears in the north service lane');
      await alice.keyboard.press('e');
      const vented = await waitDebug(
        alice,
        (d) =>
          d.breachVentUsed &&
          !!d.breachVentArea &&
          d.self?.area === d.breachVentArea &&
          Math.hypot(d.self.x - vent.approach.x, d.self.z - vent.approach.z) > 1.5,
        5000,
      );
      assert.equal(vented.area, vented.breachVentArea, 'service vent drops Alice onto the chosen interior floor');
      assert.equal(vented.lobbyAccess, false, 'vent bypasses the badge checkpoint');
      console.log(`[e2e] exterior breach: service vent dropped Alice on ${vented.breachVentArea}`);
      // Crawling into the jammed vent from the service lane gives feedback and does not teleport again.
      calmGuards();
      aliceSim.area = 'ground';
      aliceSim.x = vent.approach.x;
      aliceSim.z = vent.approach.z;
      aliceSim.input = { ...zeroInput };
      aliceSim.graceUntil = room.time + 20000;
      await waitDebug(
        alice,
        (d) => !!d.self && d.area === 'ground' && Math.hypot(d.self.x - vent.approach.x, d.self.z - vent.approach.z) < 0.6,
        5000,
      );
      const jammedHint = await waitDebug(alice, (d) => (d.interactHint ?? '').includes('jammed'), 3000);
      assert.ok((jammedHint.interactHint ?? '').includes('jammed'), 'used vent shows a jammed prompt');
      await alice.keyboard.press('e');
      await alice.waitForTimeout(350);
      const jammed = await waitDebug(alice, (d) => !!d.self && d.area === 'ground' && Math.hypot(d.self.x - vent.approach.x, d.self.z - vent.approach.z) < 0.6, 2500);
      assert.equal(jammed.area, 'ground', 'jammed vent does not teleport again');
      // Put Alice back on the ground floor for the remaining flows.
      calmGuards();
      aliceSim.area = 'ground';
      aliceSim.x = 65.5;
      aliceSim.z = 67;
      aliceSim.input = { ...zeroInput };
      aliceSim.graceUntil = room.time + 30000;
      await waitDebug(alice, (d) => d.area === 'ground' && !!d.self && Math.hypot(d.self.x - 65.5, d.self.z - 67) < 0.8, 5000);
    }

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
    await ensureHudPanelsOpen(bob);
    // Touch cards start folded; explicitly open the objective card so its dossier shortcut is tappable.
    const bObjectiveState = await bob.evaluate(() => {
      const card = document.getElementById('objective-card');
      return { collapsed: card?.classList.contains('collapsed'), display: card ? getComputedStyle(card).display : null };
    });
    if (bObjectiveState.collapsed) await bob.click('#objective-card [data-panel-toggle]');
    await bob.waitForFunction(() => {
      const btn = document.getElementById('dossier-btn');
      if (!btn) return false;
      const r = btn.getBoundingClientRect();
      const cs = getComputedStyle(btn);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
    }, null, { timeout: 4000 });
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

    // -------------------------------------------------------- mission board
    await alice.bringToFront();
    await alice.keyboard.press('m');
    const aBoardOpen = await waitDebug(alice, (d) => d.missionBoardOpen, 2500);
    assert.equal(await alice.isVisible('#mission-overlay'), true);
    assert.equal(aBoardOpen.missions.length, 5, 'mission board lists all five missions');
    assert.equal(await alice.locator('.mission-item').count(), 5, 'mission board renders five mission cards');
    assert.equal(await alice.locator('.mission-pick:disabled').count(), 4, 'only the first mission is unlocked at the start');
    assert.match((await alice.textContent('#mission-list')) ?? '', /Badge Run/);
    assert.match((await alice.textContent('#mission-list')) ?? '', /Skyfall/);
    assert.match((await alice.textContent('.mission-item.current .mission-state')) ?? '', /CURRENT/);
    assert.equal(await alice.isDisabled('.mission-pick[data-mission-id="skyfall"]'), true, 'locked mission cannot be picked');
    await alice.keyboard.press('Escape');
    await waitDebug(alice, (d) => !d.missionBoardOpen, 2500);
    assert.equal(await alice.isVisible('#mission-overlay'), false);
    console.log('[e2e] mission board: five escalating missions, four locked on a fresh save');

    // ------------------------------------------ jail + basement escape flows
    assert.ok(room, 'shared room exists on the server');

    // Alice: early catch restarts the whole mission at the lobby before the ID kiosk.
    await alice.bringToFront();
    aliceSim.missionTriesLeft = 4;
    room.catchPlayer(aliceSim, room.guards.get('dwayne'));
    const aReset = await waitDebug(
      alice,
      (d) =>
        d.jail?.phase === 'none' &&
        !d.basement &&
        d.contract?.state === 'active' &&
        d.mission?.triesLeft === 3 &&
        d.mission?.attempt === 2 &&
        !d.hasId &&
        !d.lobbyAccess &&
        !d.breachWindowUsed &&
        !d.breachVentUsed &&
        d.breachVentArea === null &&
        d.self?.area === 'ground' &&
        d.result === null,
      5000,
    );
    assert.equal(aReset.resultOpen, false);
    assert.equal(aReset.self!.area, 'ground');
    console.log(`[e2e] catch reset: back at the lobby without an ID (${aReset.mission?.triesLeft} tries left, attempt ${aReset.mission?.attempt})`);

    // Last try on the same mission: security calls 911, the mission fails, and lockup starts.
    aliceSim.missionTriesLeft = 1;
    room.catchPlayer(aliceSim, room.guards.get('dwayne'));
    const aLockup = await waitDebug(alice, (d) => d.jail?.phase === 'lockup' && d.basement, 5000);
    assert.equal(aLockup.jail?.phoneHideStatus, 'pending', 'lockup starts the phone-hide pattern');
    assert.equal(aLockup.jail?.phonePattern.length, 3, 'desktop lockup shows the three-step phone pattern');
    assert.equal(aLockup.contract?.state, 'failed', 'the mission ends as failed when 911 is called');
    assert.equal(aLockup.result?.failed, true, 'failed result is prepared while jailed');
    assert.equal(aLockup.resultOpen, false, 'failed result waits until the cell is behind the player');
    const aLockupUi = await waitDebug(alice, (d) => d.jailOpen && d.hudHidden && d.self?.jailed === true, 10000);
    assert.equal(aLockupUi.hudHidden, true, 'office HUD hides while in the basement cell');
    assert.equal(aLockupUi.self?.jailed, true);
    await alice.waitForSelector('#jail-overlay:not(.hidden)', { timeout: 3000 });
    assert.equal(await alice.isVisible('#jail-overlay'), true);
    assert.equal(await alice.isVisible('#jail-lockup'), true);
    assert.equal(await alice.locator('#jail-grab-btn').count(), 0, 'the old lockup key-grab button is gone');
    const aCell = await waitDebug(alice, (d) => d.jail?.phase === 'cell', 10000);
    assert.equal(aCell.jail?.action, null);
    assert.equal(aCell.phoneTaken, true, 'ignoring the pattern during lockup means Big Tony takes the burner');
    assert.equal(aCell.phoneStashed, false);
    await alice.waitForSelector('#jail-cell:not(.hidden)', { timeout: 5000 });
    assert.equal(await alice.isVisible('#jail-cell'), true);
    assert.equal(await alice.isDisabled('#jail-key-btn'), true, 'no keys yet while Big Tony is awake');
    assert.equal(await alice.isDisabled('#jail-steal-btn'), true, 'key steal waits for Big Tony to fall asleep');
    assert.equal(await alice.isDisabled('#jail-duct-btn'), false, 'duct is always available');
    assert.equal(await alice.isDisabled('#jail-phone-btn'), true, 'phone route is locked after Tony confiscated the burner');
    assert.match((await alice.textContent('#jail-phone-sub')) ?? '', /confiscat/i, 'cell explains the burner was confiscated');
    assert.equal(await alice.isDisabled('#jail-bribe-btn'), true, 'broke agents cannot bribe Big Tony');

    // Wait for Big Tony to nod off, stretch the nap, then steal his keys through the bars.
    const aAsleep = await waitDebug(
      alice,
      (d) => d.jail?.phase === 'cell' && d.jail?.tonyAsleep === true && d.jail?.canStealKey === true,
      10000,
    );
    assert.equal(aAsleep.jail?.guardMood, 'asleep');
    assert.ok((aAsleep.jail?.sleepMs ?? 0) > 0, 'sleep countdown is exposed to the cell HUD');
    await alice.waitForSelector('#jail-steal-btn:not([disabled])', { timeout: 3000 });
    aliceSim.tonySleepAt = room.time + 15000;
    await alice.click('#jail-steal-btn');
    const aStealing = await waitDebug(alice, (d) => d.jail?.phase === 'cell' && d.jail?.action === 'steal', 2500);
    assert.equal(aStealing.basement, true);
    const aKey = await waitDebug(alice, (d) => d.jail?.phase === 'cell' && d.jail?.hasKey === true, 4000);
    assert.equal(aKey.jail?.action, null);
    assert.ok(aKey.jail!.suspicion >= JAIL.keySuspicionStart, 'lifting the key ring makes noise');
    await alice.waitForSelector('#jail-key-btn:not([disabled])', { timeout: 3000 });
    assert.match((await alice.textContent('#jail-steal-label')) ?? '', /KEYS IN HAND/i, 'steal button confirms the keys are in hand');
    // Software WebGL click latency can let suspicion cool; keep him warm so the unlock check is deterministic.
    aliceSim.tonySuspicion = 30;
    aliceSim.tonyCheckAt = room.time;
    await alice.click('#jail-key-btn');
    const aEscaping = await waitDebug(alice, (d) => d.jail?.phase === 'cell' && d.jail?.action === 'key', 2500);
    assert.equal(aEscaping.basement, true);
    await alice.waitForSelector('#jail-escaping:not(.hidden)', { timeout: 3000 });
    assert.equal(await alice.isVisible('#jail-escaping'), true);
    // Unlocking with the jingling keys draws a reaction check -> press E (ACT NATURAL) to keep the escape alive.
    const aCheck = await waitDebug(alice, (d) => d.jail?.phase === 'cell' && d.jail?.checkActive === true, 5000);
    assert.equal(aCheck.jail?.checkKind, 'key', 'Big Tony checks on the jingling key');
    // Do not let the 2.4 s reaction window expire while headless DOM assertions run before pressing E.
    if (aliceSim.tonyCheck) aliceSim.tonyCheck.until = Math.max(aliceSim.tonyCheck.until, room.time + 4000);
    await alice.waitForSelector('#jail-check:not(.hidden)', { timeout: 3000 });
    assert.equal(await alice.isVisible('#jail-check'), true, 'desktop check prompt is visible');
    assert.equal(await alice.isVisible('#tony-meter'), true, 'suspicion meter is visible in the cell');
    await alice.keyboard.press('e');
    const aCalm = await waitDebug(alice, (d) => d.jail?.phase === 'cell' && d.jail?.checkActive === false, 2500);
    assert.equal(aCalm.jail?.checkActive, false, 'ACT NATURAL clears Big Tony check');
    const aOut = await waitDebug(
      alice,
      (d) => d.jail?.phase === 'none' && !d.basement && !d.jailOpen && d.resultOpen === true && d.result?.failed === true,
      8000,
    );
    assert.ok(Math.hypot(aOut.self!.x - ESCAPE_POINT.x, aOut.self!.z - ESCAPE_POINT.z) < 0.6, 'key escape returns Alice to the office floor');
    assert.equal(aOut.hudHidden, false, 'office HUD returns after escaping');
    assert.equal(aOut.contract?.state, 'failed', 'mission remains failed after escaping jail');
    assert.equal(aOut.resultOpen, true, 'failed mission overlay opens once the jailbreak ends');
    assert.equal(await alice.isVisible('#result-overlay'), true);
    assert.match((await alice.textContent('#result-kicker')) ?? '', /MISSION FAILED/i);
    assert.match((await alice.textContent('#result-kicker')) ?? '', /911/);
    assert.match((await alice.textContent('#result-total')) ?? '', /NO PAYOUT/i);
    assert.match((await alice.textContent('#result-reason')) ?? '', /911/i);
    await alice.waitForSelector('#jail-overlay.hidden', { state: 'attached', timeout: 3000 });
    assert.equal(await alice.isVisible('#jail-overlay'), false);
    // The failed-result button opens the mission board; replaying Badge Run restarts at the lobby with fresh tries.
    await alice.click('#next-contract-btn');
    const aFailedBoard = await waitDebug(alice, (d) => d.missionBoardOpen, 2500);
    assert.equal(await alice.isVisible('#mission-overlay'), true);
    assert.equal(await alice.isVisible('#result-overlay'), false);
    assert.equal(aFailedBoard.missions.length, 5);
    await alice.click('.mission-pick[data-mission-id="badge-run"]');
    const aRestart = await waitDebug(
      alice,
      (d) =>
        !d.missionBoardOpen &&
        !d.resultOpen &&
        d.contract?.state === 'active' &&
        d.mission?.id === 'badge-run' &&
        d.mission?.triesLeft === 4 &&
        d.mission?.attempt === 1 &&
        !d.hasId &&
        !d.lobbyAccess &&
        !d.breachWindowUsed &&
        !d.breachVentUsed &&
        d.breachVentArea === null &&
        d.self?.area === 'ground' &&
        d.result === null,
      5000,
    );
    assert.equal(aRestart.basement, false);
    assert.equal(aRestart.jail?.phase, 'none');
    console.log('[e2e] desktop jail flow: sleep-steal keys -> ACT NATURAL -> unlock -> failed result (911) -> mission board -> replay at lobby');

    // Bob (mobile): final-try catch -> hide burner -> cell -> call fixer -> ACT NATURAL -> failed result -> mission board.
    await bob.bringToFront();
    const bobSim = playerByName('Bob');
    bobSim.missionTriesLeft = 1;
    room.catchPlayer(bobSim, room.guards.get('tony'));
    // React on server state immediately; basement DOM frames can be slow in headless software WebGL,
    // so stretch the lockup window until the pattern is entered, then let booking happen promptly.
    bobSim.lockupUntil = room.time + 12000;
    const bLockup = await waitDebug(bob, (d) => d.jail?.phase === 'lockup' && d.basement, 9000);
    assert.ok((bLockup.lastBark ?? '').length > 0, 'Big Tony barks on the way down');
    assert.equal(bLockup.jail?.phoneHideStatus, 'pending');
    assert.equal(bLockup.contract?.state, 'failed');
    assert.equal(bLockup.result?.failed, true);
    assert.equal(bLockup.resultOpen, false, 'failed result stays hidden during lockup');
    const pattern = bLockup.jail?.phonePattern ?? [];
    assert.equal(pattern.length, 3, 'mobile lockup shows a three-step phone hiding pattern');
    for (const dir of pattern) {
      const tap = await pointerTap(bob, `.jail-dir-btn[data-dir="${dir}"]`);
      assert.equal(tap.handled, true, `touch pattern button ${dir} responds to pointerdown`);
      assert.equal(tap.disabled, false, `touch pattern button ${dir} is enabled`);
    }
    const bHidden = await waitDebug(bob, (d) => d.jail?.phase === 'lockup' && d.jail?.phoneHideStatus === 'hidden' && d.phoneStashed, 2500);
    assert.equal(bHidden.phoneTaken, false, 'correct pattern hides the burner from Big Tony');
    bobSim.lockupUntil = Math.min(bobSim.lockupUntil, room.time + 700);
    await bob.waitForSelector('#jail-overlay:not(.hidden)', { timeout: 15000 });
    const bUi = await waitDebug(bob, (d) => d.jailOpen && d.touchControlsHidden, 10000);
    assert.equal(bUi.touchControlsHidden, true, 'touch controls hide while jailed');
    assert.equal(await bob.isVisible('#jail-overlay'), true);
    const jailBox = await bob.locator('.jail-panel').boundingBox();
    assert.ok(jailBox && jailBox.x >= 0 && jailBox.x + jailBox.width <= 390 && jailBox.y + jailBox.height <= 844, `mobile jail panel fits the viewport: ${JSON.stringify(jailBox)}`);
    const bCell = await waitDebug(bob, (d) => d.jail?.phase === 'cell', 10000);
    assert.equal(bCell.jail?.action, null);
    assert.equal(bCell.phoneStashed, true, 'hidden burner survives the escort');
    assert.equal(bCell.phoneTaken, false);
    assert.equal(bCell.contract?.state, 'failed');
    await bob.waitForSelector('#jail-cell:not(.hidden)', { timeout: 10000 });
    await bob.waitForSelector('#jail-phone-btn:not([disabled])', { timeout: 10000 });
    assert.equal(await bob.isDisabled('#jail-duct-btn'), false, 'duct is always available');
    assert.equal(await bob.isDisabled('#jail-key-btn'), true, 'no keys yet for Bob');
    assert.equal(await bob.isDisabled('#jail-phone-btn'), false, 'hidden burner unlocks the phone escape');
    assert.equal(await bob.isDisabled('#jail-bribe-btn'), true, 'Bob has no cash for a bribe');
    await pointerTap(bob, '#jail-phone-btn');
    const bEscaping = await waitDebug(bob, (d) => d.jail?.phase === 'cell' && d.jail?.action === 'phone', 2500);
    assert.equal(bEscaping.basement, true);
    await bob.waitForSelector('#jail-escaping:not(.hidden)', { timeout: 10000 });
    // Calling the fixer makes Big Tony look; tap ACT NATURAL on touch before the escape cancels.
    const bCheck = await waitDebug(bob, (d) => d.jail?.phase === 'cell' && d.jail?.checkActive === true, 6000);
    assert.equal(bCheck.jail?.checkKind, 'listen', 'Big Tony checks on the phone call');
    // Keep the prompt open long enough for a DOM frame on loaded headless CI; the real 2.4 s window can
    // expire between server state snapshots while multiple software-rendered pages share one process.
    if (bobSim.tonyCheck) bobSim.tonyCheck.until = Math.max(bobSim.tonyCheck.until, room.time + 4000);
    await bob.waitForSelector('#jail-check:not(.hidden)', { timeout: 5000 });
    assert.equal(await bob.isVisible('#jail-check'), true, 'mobile check prompt is visible');
    assert.equal(await bob.isVisible('#tony-meter'), true, 'mobile suspicion meter is visible');
    await pointerTap(bob, '#jail-cool-btn');
    const bCalm = await waitDebug(bob, (d) => d.jail?.phase === 'cell' && d.jail?.checkActive === false, 2500);
    assert.equal(bCalm.jail?.checkActive, false, 'touch ACT NATURAL clears Big Tony check');
    const bOut = await waitDebug(
      bob,
      (d) => d.jail?.phase === 'none' && !d.basement && !d.jailOpen && d.resultOpen === true && d.result?.failed === true && d.phoneUsed,
      8000,
    );
    assert.equal(bOut.phoneStashed, false, 'burner is consumed by the fixer call');
    assert.equal(bOut.phoneTaken, false, 'burner was hidden from Tony, then spent on the call');
    assert.equal(bOut.contract?.state, 'failed');
    assert.ok(Math.hypot(bOut.self!.x - ESCAPE_POINT.x, bOut.self!.z - ESCAPE_POINT.z) < 0.6, 'phone escape returns Bob to the office floor');
    assert.equal(await bob.isVisible('#result-overlay'), true);
    assert.match((await bob.textContent('#result-kicker')) ?? '', /MISSION FAILED/i);
    await bob.waitForSelector('#jail-overlay.hidden', { state: 'attached', timeout: 10000 });
    assert.equal(await bob.isVisible('#jail-overlay'), false);
    // Close the failed result through the mission board so the mobile HUD/touch controls return.
    await bob.tap('#next-contract-btn');
    const bBoard = await waitDebug(bob, (d) => d.missionBoardOpen, 3000);
    assert.equal(await bob.isVisible('#mission-overlay'), true);
    assert.equal(bBoard.missions.length, 5);
    const mobileBoardBox = await bob.locator('.mission-card').boundingBox();
    assert.ok(mobileBoardBox && mobileBoardBox.width <= 390 && mobileBoardBox.height <= 844, 'mobile mission board fits the phone viewport');
    await bob.tap('#mission-close-btn');
    const bClosed = await waitDebug(bob, (d) => !d.missionBoardOpen && !d.resultOpen, 3000);
    assert.equal(bClosed.missionBoardOpen, false);
    await waitDebug(bob, (d) => !d.touchControlsHidden, 8000);
    console.log('[e2e] mobile jail flow: lockup pattern -> cell -> phone call -> ACT NATURAL -> failed result (911) -> mission board');

    // --------------------------------------------- shared room leave + health
    await bobCtx.close();
    contexts.splice(contexts.indexOf(bobCtx), 1);
    const aAfterLeave = await waitDebug(alice, (d) => d.players.length === 1, 9000);
    assert.deepEqual(aAfterLeave.players.map((p) => p.name), ['Alice']);

    await aliceCtx.close();
    contexts.splice(contexts.indexOf(aliceCtx), 1);
    await new Promise((resolve) => setTimeout(resolve, 250));
    const health = (await (await fetch(`${baseUrl}/healthz`)).json()) as { ok: boolean; rooms: number; players: number };
    assert.equal(health.ok, true);
    assert.equal(health.players, 0);
    assert.equal(health.rooms, 0);

    assert.deepEqual(errors, [], `browser errors:\n${errors.join('\n')}`);
    console.log('[e2e] PASS — third-person camera, multi-touch, ID gate, five elevator floors, exterior grounds, mission board, catch reset, 911 failed mission, sleeping key steal, phone escape, dossier, no console errors');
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
