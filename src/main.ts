import './style.css';
import * as THREE from 'three';
import {
  CHECKPOINT_RANGE,
  CLUE_RANGE,
  DETECTION,
  JAIL,
  formatMoney,
  type GuardState,
  type JailAction,
} from '../shared/contracts';
import {
  GATE_POS,
  KIOSK_POS,
  LOBBY_GATE_Z,
  inExtractionZone,
  movePlayer,
  tileToWorld,
} from '../shared/map';
import type {
  ActionKind,
  ClientInput,
  ClientMessage,
  GameEvent,
  PlayerSnapshot,
  PrivateState,
  ServerMessage,
  StateMessage,
} from '../shared/protocol';
import { sanitizeName, sanitizeRoom } from '../shared/protocol';
import {
  AGENT_DEFS,
  GUARD_DEFS,
  NPC_DEFS,
  agentDefById,
  npcDefById,
  sanitizeAgentId,
  type GuardDef,
  type NpcDef,
} from '../shared/roster';
import { AudioEngine } from './game/audio';
import { createGuardRig, createNpcRig, createPlayerRig, type CharacterRig } from './game/characters';
import { escapeHtml, LabelLayer, type LabelSpec } from './game/labels';
import { Minimap } from './game/minimap';
import { GameView } from './game/scene';
import { VisionCone } from './game/vision';

// ------------------------------------------------------------------ DOM refs

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

const canvas = $<HTMLCanvasElement>('game-canvas');
const appEl = $('app');
const labelsRoot = $('labels');

const menuEl = $('menu');
const joinForm = $<HTMLFormElement>('join-form');
const nameInput = $<HTMLInputElement>('name-input');
const roomInput = $<HTMLInputElement>('room-input');
const newRoomBtn = $<HTMLButtonElement>('new-room-btn');
const menuError = $('menu-error');
const clockInBtn = $<HTMLButtonElement>('clock-in-btn');
const clockInLabel = $('clock-in-label');
const menuMuteBtn = $<HTMLButtonElement>('menu-mute-btn');
const agentGrid = $('agent-grid');
const agentStoryName = $('agent-story-name');
const agentStoryRole = $('agent-story-role');
const agentStoryBackstory = $('agent-story-backstory');
const agentStoryMotive = $('agent-story-motive');

const hudEl = $('hud');
const objectiveCard = $('objective-card');
const objectiveKicker = $('objective-kicker');
const targetBadge = $('target-badge');
const targetNameEl = $('target-name');
const targetRoleEl = $('target-role');
const clueTrack = $('clue-track');
const objectiveStatus = $('objective-status');
const phoneChip = $('phone-chip');
const phoneStatusEl = $('phone-status');
const phoneBtn = $<HTMLButtonElement>('phone-btn');
const dossierBtn = $<HTMLButtonElement>('dossier-btn');
const signNextBtn = $<HTMLButtonElement>('sign-next-btn');
const roomCodeEl = $('room-code');
const agentCountEl = $('agent-count');
const copyInviteBtn = $<HTMLButtonElement>('copy-invite-btn');
const spottedBanner = $('spotted-banner');
const cashAmountEl = $('cash-amount');
const cashSubEl = $('cash-sub');
const alertCard = $('alert-card');
const alertLabel = $('alert-label');
const alertPct = $('alert-pct');
const alertFill = $('alert-fill');
const alertSub = $('alert-sub');
const minimapCanvas = $<HTMLCanvasElement>('minimap');
const interactHint = $('interact-hint');
const interactText = $('interact-text');
const feedEl = $('feed');

const touchControls = $('touch-controls');
const joystickZone = $('joystick-zone');
const joystickBase = $('joystick-base');
const joystickKnob = $('joystick-knob');
const touchPhoneBtn = $<HTMLButtonElement>('touch-phone-btn');
const touchCrouchBtn = $<HTMLButtonElement>('touch-crouch-btn');
const touchSprintBtn = $<HTMLButtonElement>('touch-sprint-btn');
const touchActionBtn = $<HTMLButtonElement>('touch-action-btn');
const touchActionSub = $('touch-action-sub');

const jailOverlay = $('jail-overlay');
const jailGuardLine = $('jail-guard-line');
const jailLockup = $('jail-lockup');
const jailLockupCount = $('jail-lockup-count');
const jailKeyFill = $('jail-key-fill');
const jailGrabBtn = $<HTMLButtonElement>('jail-grab-btn');
const jailGrabLabel = $('jail-grab-label');
const jailGrabStatus = $('jail-grab-status');
const jailCell = $('jail-cell');
const jailCellSub = $('jail-cell-sub');
const jailDuctBtn = $<HTMLButtonElement>('jail-duct-btn');
const jailKeyBtn = $<HTMLButtonElement>('jail-key-btn');
const jailKeySub = $('jail-key-sub');
const jailPhoneBtn = $<HTMLButtonElement>('jail-phone-btn');
const jailPhoneSub = $('jail-phone-sub');
const jailEscaping = $('jail-escaping');
const jailEscapeTitle = $('jail-escape-title');
const jailEscapeFill = $('jail-escape-fill');
const jailEscapeCount = $('jail-escape-count');
const jailEscapeText = $('jail-escape-text');
const jailBark = $('jail-bark');

const dossierOverlay = $('dossier-overlay');
const dossierCloseBtn = $<HTMLButtonElement>('dossier-close-btn');
const dossierTitle = $('dossier-title');
const dossierAgentSwatch = $('dossier-agent-swatch');
const dossierAgentRole = $('dossier-agent-role');
const dossierAgentBackstory = $('dossier-agent-backstory');
const dossierAgentMotive = $('dossier-agent-motive');
const dossierTargetBody = $('dossier-target-body');

const resultOverlay = $('result-overlay');
const resultTarget = $('result-target');
const resultTotal = $('result-total');
const resultBase = $('result-base');
const resultGhost = $('result-ghost');
const resultSpeed = $('result-speed');
const resultTime = $('result-time');
const nextContractBtn = $<HTMLButtonElement>('next-contract-btn');
const walkBtn = $<HTMLButtonElement>('walk-btn');
const toastEl = $('toast');
const toastIcon = $('toast-icon');
const toastText = $('toast-text');
const muteFab = $<HTMLButtonElement>('mute-btn');

// ------------------------------------------------------------------ engines

const view = new GameView(canvas);
const labels = new LabelLayer(labelsRoot);
const minimap = new Minimap(minimapCanvas);
const audio = new AudioEngine();

const isTouch =
  (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
  ((navigator.maxTouchPoints ?? 0) > 0 && Math.min(window.innerWidth, window.innerHeight) < 900);
document.body.classList.toggle('touch', isTouch);

// ------------------------------------------------------------------ types

interface PlayerView {
  id: string;
  name: string;
  agentId: string;
  color: string;
  rig: CharacterRig;
  x: number;
  z: number;
  yaw: number;
  tx: number;
  tz: number;
  tyaw: number;
  crouch: boolean;
  sprint: boolean;
  netMoving: boolean;
  jailed: boolean;
  contractState: 'active' | 'exfil' | 'closed';
  selfMoving: boolean;
  animCrouch: boolean;
}

interface NpcView {
  def: NpcDef;
  rig: CharacterRig;
  home: { x: number; z: number };
  x: number;
  z: number;
  yaw: number;
  tx: number;
  tz: number;
  tyaw: number;
  alive: boolean;
  moving: boolean;
}

interface GuardView {
  def: GuardDef;
  rig: CharacterRig;
  cone: VisionCone;
  home: { x: number; z: number };
  homeYaw: number;
  bulky: boolean;
  x: number;
  z: number;
  yaw: number;
  tx: number;
  tz: number;
  tyaw: number;
  state: GuardState;
  moving: boolean;
}

interface ClueMarkerView {
  group: THREE.Group;
  crystal: THREE.Mesh;
  ring: THREE.Mesh;
  beam: THREE.Mesh;
  collected: boolean;
  x: number;
  z: number;
}

interface HintResult {
  text: string;
  cls: '' | 'extract' | 'danger' | 'clue';
  touchSub: string;
}

// ------------------------------------------------------------------ state

const playerViews = new Map<string, PlayerView>();
const npcViews = new Map<string, NpcView>();
const guardViews = new Map<string, GuardView>();
const clueMarkers = new Map<string, ClueMarkerView>();
const barkLabels = new Map<string, { text: string; until: number }>();

let socket: WebSocket | null = null;
let joined = false;
let connecting = false;
let myId: string | null = null;
let roomCode = 'SYNERGY';
let lastState: StateMessage | null = null;
let privateState: PrivateState | null = null;
let lastNoticeSeq = 0;
let lastResultSeq = 0;
let resultOpen = false;
let dossierOpen = false;
let basementActive = false;
let hadLobbyAccess = false;
let clientTime = 0;
let playerSeed = 0;
let inputAcc = 0;
let menuHideTimer = 0;
let toastTimer = 0;
let selectedAgentId = 'mango';
let lastBark: { text: string; guardId: string; until: number } | null = null;
let lastEscapeAction: JailAction | null = null;
const keys = new Set<string>();

const ZERO_INPUT: ClientInput = { dx: 0, dz: 0, crouch: false, sprint: false };

// ------------------------------------------------------------- touch state

const joy = { x: 0, y: 0 };
let joyPointer: number | null = null;
let joyCenter = { x: 0, y: 0 };
let touchCrouch = false;
let touchSprint = false;

function resetJoystick(): void {
  joyPointer = null;
  joy.x = 0;
  joy.y = 0;
  joystickKnob.style.transform = 'translate(0px, 0px)';
  joystickBase.classList.remove('active');
  joystickBase.style.left = '';
  joystickBase.style.top = '';
  joystickBase.style.bottom = '';
}

function syncTouchToggles(): void {
  touchCrouchBtn.classList.toggle('active', touchCrouch);
  touchCrouchBtn.setAttribute('aria-pressed', touchCrouch ? 'true' : 'false');
  touchSprintBtn.classList.toggle('active', touchSprint);
  touchSprintBtn.setAttribute('aria-pressed', touchSprint ? 'true' : 'false');
}

function updateJoystickFromPointer(e: PointerEvent): void {
  const maxR = (joystickBase.offsetWidth || 132) * 0.34;
  let dx = e.clientX - joyCenter.x;
  let dy = e.clientY - joyCenter.y;
  const len = Math.hypot(dx, dy);
  if (len > maxR) {
    dx = (dx / len) * maxR;
    dy = (dy / len) * maxR;
  }
  joy.x = dx / maxR;
  joy.y = dy / maxR;
  joystickKnob.style.transform = `translate(${(joy.x * maxR).toFixed(1)}px, ${(joy.y * maxR).toFixed(1)}px)`;
}

joystickZone.addEventListener('pointerdown', (e) => {
  if (!joined || basementActive || resultOpen || dossierOpen) return;
  e.preventDefault();
  joyPointer = e.pointerId;
  try {
    joystickZone.setPointerCapture(e.pointerId);
  } catch {
    // pointer capture is best-effort
  }
  const zr = joystickZone.getBoundingClientRect();
  const size = joystickBase.offsetWidth || 132;
  const half = size / 2;
  const bx = Math.min(Math.max(e.clientX - zr.left, half + 4), Math.max(half + 4, zr.width - half - 4));
  const by = Math.min(Math.max(e.clientY - zr.top, half + 4), Math.max(half + 4, zr.height - half - 4));
  joystickBase.style.left = `${(bx - half).toFixed(0)}px`;
  joystickBase.style.top = `${(by - half).toFixed(0)}px`;
  joystickBase.style.bottom = 'auto';
  joyCenter = { x: zr.left + bx, y: zr.top + by };
  joystickBase.classList.add('active');
  updateJoystickFromPointer(e);
});

joystickZone.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joyPointer) return;
  e.preventDefault();
  updateJoystickFromPointer(e);
});

const endJoystick = (e: PointerEvent): void => {
  if (e.pointerId !== joyPointer) return;
  resetJoystick();
};
joystickZone.addEventListener('pointerup', endJoystick);
joystickZone.addEventListener('pointercancel', endJoystick);
joystickZone.addEventListener('lostpointercapture', endJoystick);

// ----------------------------------------------------------- 3D world markers

const selfRingMat = new THREE.MeshBasicMaterial({
  color: '#ffcc33',
  transparent: true,
  opacity: 0.92,
  depthWrite: false,
  side: THREE.DoubleSide,
  toneMapped: false,
});
const selfRing = new THREE.Mesh(new THREE.RingGeometry(0.64, 0.82, 36), selfRingMat);
selfRing.rotation.x = -Math.PI / 2;
selfRing.position.y = 0.07;
selfRing.renderOrder = 5;
selfRing.visible = false;
view.scene.add(selfRing);

const targetRingMat = new THREE.MeshBasicMaterial({
  color: '#ff4058',
  transparent: true,
  opacity: 0.9,
  depthWrite: false,
  side: THREE.DoubleSide,
  toneMapped: false,
});
const targetRing = new THREE.Mesh(new THREE.RingGeometry(0.84, 1.06, 36), targetRingMat);
targetRing.rotation.x = -Math.PI / 2;
targetRing.position.y = 0.068;
targetRing.renderOrder = 6;
targetRing.visible = false;
view.scene.add(targetRing);

const targetArrow = new THREE.Mesh(
  new THREE.ConeGeometry(0.27, 0.56, 4),
  new THREE.MeshBasicMaterial({ color: '#ff4058', toneMapped: false }),
);
targetArrow.rotation.x = Math.PI;
targetArrow.visible = false;
view.scene.add(targetArrow);

const basementGuardRig = createGuardRig('tony', 3);
basementGuardRig.root.visible = false;
view.scene.add(basementGuardRig.root);

function createClueMarker(x: number, z: number): ClueMarkerView {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  const mat = new THREE.MeshBasicMaterial({ color: '#ffcc33', toneMapped: false });
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), mat);
  crystal.position.y = 1.35;
  const core = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.13, 0),
    new THREE.MeshBasicMaterial({ color: '#fff6e3', toneMapped: false }),
  );
  crystal.add(core);
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.18, 1.2, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color: '#ffcc33',
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  beam.position.y = 0.65;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.74, 32),
    new THREE.MeshBasicMaterial({
      color: '#ffcc33',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.07;
  ring.renderOrder = 4;
  group.add(crystal, beam, ring);
  group.visible = false;
  view.scene.add(group);
  return { group, crystal, ring, beam, collected: false, x, z };
}

function clearClueMarkers(): void {
  for (const m of clueMarkers.values()) view.scene.remove(m.group);
  clueMarkers.clear();
}

function syncClueMarkers(contract: PrivateState['contract'] | null): void {
  const active = !!contract && contract.state === 'active' && contract.clues.length > 0;
  const seen = new Set<string>();
  if (active && contract) {
    for (const c of contract.clues) {
      seen.add(c.id);
      let m = clueMarkers.get(c.id);
      if (!m) {
        m = createClueMarker(c.x, c.z);
        clueMarkers.set(c.id, m);
      }
      m.collected = c.collected;
    }
  }
  for (const [id, m] of [...clueMarkers]) {
    if (!seen.has(id)) {
      view.scene.remove(m.group);
      clueMarkers.delete(id);
    }
  }
}

// ----------------------------------------------------------- initial cast

function initAttractCast(): void {
  for (const def of NPC_DEFS) {
    const home = tileToWorld(def.route[0]![0], def.route[0]![1]);
    const rig = createNpcRig(def);
    rig.root.position.set(home.x, 0, home.z);
    view.scene.add(rig.root);
    npcViews.set(def.id, {
      def,
      rig,
      home,
      x: home.x,
      z: home.z,
      yaw: 0,
      tx: home.x,
      tz: home.z,
      tyaw: 0,
      alive: true,
      moving: false,
    });
  }
  GUARD_DEFS.forEach((def, index) => {
    const home = tileToWorld(def.route[0]![0], def.route[0]![1]);
    const next = tileToWorld(def.route[1]![0], def.route[1]![1]);
    const homeYaw = Math.atan2(next.x - home.x, next.z - home.z);
    const rig = createGuardRig(def.id, index);
    rig.root.position.set(home.x, 0, home.z);
    rig.root.rotation.y = homeYaw;
    view.scene.add(rig.root);
    const cone = new VisionCone(view.scene);
    cone.update(home.x, home.z, homeYaw, 'patrol', 1);
    guardViews.set(def.id, {
      def,
      rig,
      cone,
      home,
      homeYaw,
      bulky: def.id === 'dwayne' || def.id === 'tony',
      x: home.x,
      z: home.z,
      yaw: homeYaw,
      tx: home.x,
      tz: home.z,
      tyaw: homeYaw,
      state: 'patrol',
      moving: false,
    });
  });
}

function resetAttractCast(): void {
  for (const n of npcViews.values()) {
    n.alive = true;
    n.x = n.home.x;
    n.z = n.home.z;
    n.tx = n.home.x;
    n.tz = n.home.z;
    n.yaw = 0;
    n.tyaw = 0;
    n.moving = false;
    n.rig.root.visible = true;
    n.rig.root.position.set(n.x, 0, n.z);
    n.rig.root.rotation.y = 0;
  }
  for (const g of guardViews.values()) {
    g.x = g.home.x;
    g.z = g.home.z;
    g.tx = g.home.x;
    g.tz = g.home.z;
    g.yaw = g.homeYaw;
    g.tyaw = g.homeYaw;
    g.state = 'patrol';
    g.moving = false;
    g.rig.root.position.set(g.x, 0, g.z);
    g.rig.root.rotation.y = g.yaw;
    g.rig.root.visible = true;
    g.cone.mesh.visible = true;
    g.cone.update(g.x, g.z, g.yaw, g.state, 1);
  }
  basementGuardRig.root.visible = false;
  for (const pv of playerViews.values()) view.scene.remove(pv.rig.root);
  playerViews.clear();
  clearClueMarkers();
}

initAttractCast();

// ------------------------------------------------------------- networking

function sendMessage(message: ClientMessage): void {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function sendAction(kind: ActionKind): void {
  audio.unlock();
  sendMessage({ type: 'action', kind });
}

function ensurePlayerView(snap: PlayerSnapshot): PlayerView {
  let pv = playerViews.get(snap.id);
  if (!pv) {
    const rig = createPlayerRig(snap.color, playerSeed++, snap.agentId);
    rig.root.position.set(snap.x, 0, snap.z);
    rig.root.rotation.y = snap.yaw;
    view.scene.add(rig.root);
    pv = {
      id: snap.id,
      name: snap.name,
      agentId: snap.agentId,
      color: snap.color,
      rig,
      x: snap.x,
      z: snap.z,
      yaw: snap.yaw,
      tx: snap.x,
      tz: snap.z,
      tyaw: snap.yaw,
      crouch: snap.crouch,
      sprint: snap.sprint,
      netMoving: snap.moving,
      jailed: snap.jailed,
      contractState: snap.contractState,
      selfMoving: false,
      animCrouch: false,
    };
    playerViews.set(snap.id, pv);
  }
  pv.name = snap.name;
  pv.color = snap.color;
  pv.tx = snap.x;
  pv.tz = snap.z;
  pv.tyaw = snap.yaw;
  pv.crouch = snap.crouch;
  pv.sprint = snap.sprint;
  pv.netMoving = snap.moving;
  pv.jailed = snap.jailed;
  pv.contractState = snap.contractState;
  return pv;
}

function removePlayerView(id: string): void {
  const pv = playerViews.get(id);
  if (!pv) return;
  view.scene.remove(pv.rig.root);
  playerViews.delete(id);
}

/** Switch the renderer between the office floor and the basement holding set. */
function setBasementVisual(active: boolean): void {
  basementActive = active;
  view.setBasementMode(active);
  appEl.classList.toggle('jailed', active);
  if (active) {
    resetJoystick();
    keys.clear();
    touchCrouch = false;
    touchSprint = false;
    syncTouchToggles();
    closeDossier();
  } else {
    view.basement.setDoorOpenness(0);
    const s = myId ? playerViews.get(myId) : null;
    if (s) {
      s.rig.root.scale.setScalar(0.88);
      s.rig.root.visible = true;
    }
  }
}

function toastIconFor(text: string): string {
  if (/ID printed|badge|turnstile/i.test(text)) return '🪪';
  if (/clue|target identified/i.test(text)) return '🔎';
  if (/burner|phone|fixer/i.test(text)) return '📱';
  if (/key|lifted|swat|lockup/i.test(text)) return '🗝️';
  if (/holding cell|locked in|cell door|duct|cell/i.test(text)) return '🚓';
  if (/contract closed|contract for/i.test(text)) return '💰';
  return '📋';
}

function applyWelcome(msg: Extract<ServerMessage, { type: 'welcome' }>): void {
  joined = true;
  connecting = false;
  myId = msg.id;
  roomCode = msg.room;
  lastState = null;
  privateState = null;
  lastNoticeSeq = 0;
  lastResultSeq = 0;
  resultOpen = false;
  dossierOpen = false;
  inputAcc = 0;
  hadLobbyAccess = false;
  lastBark = null;
  lastEscapeAction = null;
  barkLabels.clear();
  selectedAgentId = msg.agentId;
  renderAgentSelection();

  for (const pv of playerViews.values()) view.scene.remove(pv.rig.root);
  playerViews.clear();
  clearClueMarkers();
  setBasementVisual(false);

  for (const snap of msg.players) {
    const pv = ensurePlayerView(snap);
    if (snap.id === msg.id) {
      pv.x = msg.spawn.x;
      pv.z = msg.spawn.z;
      pv.yaw = 0;
      pv.tx = msg.spawn.x;
      pv.tz = msg.spawn.z;
      pv.tyaw = 0;
      pv.rig.root.position.set(msg.spawn.x, 0, msg.spawn.z);
      pv.rig.root.rotation.y = 0;
      pv.rig.root.scale.setScalar(0.88);
    }
  }
  if (!playerViews.has(msg.id)) {
    const pv = ensurePlayerView({
      id: msg.id,
      name: msg.name,
      agentId: msg.agentId,
      color: msg.color,
      x: msg.spawn.x,
      z: msg.spawn.z,
      yaw: 0,
      crouch: false,
      sprint: false,
      moving: false,
      jailed: false,
      contractState: 'active',
    });
    pv.x = msg.spawn.x;
    pv.z = msg.spawn.z;
  }

  roomCodeEl.textContent = msg.room;
  agentCountEl.textContent = String(msg.players.length);
  resultOverlay.classList.add('hidden');
  jailOverlay.classList.add('hidden');
  dossierOverlay.classList.add('hidden');
  touchControls.classList.add('hidden');
  feedEl.innerHTML = '';
  toastEl.classList.add('hidden');
  appEl.classList.remove('danger', 'suspicious', 'jailed');
  spottedBanner.classList.add('hidden');
  labelsRoot.innerHTML = '';

  menuEl.classList.add('closing');
  window.clearTimeout(menuHideTimer);
  menuHideTimer = window.setTimeout(() => {
    menuEl.classList.add('hidden');
    menuEl.classList.remove('closing');
  }, 340);
  hudEl.classList.remove('hidden');
  muteFab.classList.remove('hidden');
  view.setMenuMode(false);
  audio.startMusic();
  audio.play('join');
  clockInBtn.blur();
  keys.clear();
  resetJoystick();
  touchCrouch = false;
  touchSprint = false;
  syncTouchToggles();
  updateMuteUi();
}

function applyState(msg: StateMessage): void {
  lastState = msg;
  const seenPlayers = new Set<string>();
  for (const snap of msg.players) {
    seenPlayers.add(snap.id);
    ensurePlayerView(snap);
  }
  for (const id of [...playerViews.keys()]) {
    if (!seenPlayers.has(id)) removePlayerView(id);
  }

  const me = myId ? playerViews.get(myId) : undefined;
  const you = msg.you;
  const jailedNow = you.jail.phase !== 'none';
  if (me) {
    const err = Math.hypot(me.x - me.tx, me.z - me.tz);
    if (err > 1.2 || jailedNow) {
      me.x = me.tx;
      me.z = me.tz;
      me.yaw = me.tyaw;
    }
  }

  for (const snap of msg.npcs) {
    const n = npcViews.get(snap.id);
    if (!n) continue;
    const wasAlive = n.alive;
    n.alive = snap.alive;
    n.moving = snap.alive ? snap.moving : false;
    n.tx = snap.x;
    n.tz = snap.z;
    n.tyaw = snap.yaw;
    if (snap.alive && !wasAlive) {
      n.x = snap.x;
      n.z = snap.z;
      n.yaw = snap.yaw;
    }
  }

  for (const snap of msg.guards) {
    const g = guardViews.get(snap.id);
    if (!g) continue;
    g.tx = snap.x;
    g.tz = snap.z;
    g.tyaw = snap.yaw;
    g.state = snap.state;
  }

  agentCountEl.textContent = String(msg.players.length);
  privateState = you;
  if (jailedNow !== basementActive) setBasementVisual(jailedNow);
  if (you.lobbyAccess && !hadLobbyAccess) view.world.openGate(3.8);
  hadLobbyAccess = you.lobbyAccess;
  syncClueMarkers(you.contract);

  if (you.notice && you.noticeSeq > lastNoticeSeq) {
    lastNoticeSeq = you.noticeSeq;
    const notice = you.notice;
    showToast(notice, toastIconFor(notice), notice.length > 80 ? 5200 : 3800);
    if (/Contractor ID printed/i.test(notice)) audio.play('print');
    else if (/Badge accepted/i.test(notice)) audio.play('scan');
    else if (/turnstile needs an ID|No clue within reach|Too far|No key\.|spent|swatted/i.test(notice)) audio.play('deny');
    else if (/Clue \d|Target identified/i.test(notice)) audio.play('clue');
    else if (/stash cancelled/i.test(notice)) audio.play('deny');
    else if (/Hiding burner|Burner phone stashed|burner is already/i.test(notice)) audio.play('stash');
    else if (/Key lifted/i.test(notice)) audio.play('unlock');
    else audio.play('notice');
  }
  if (you.result && you.result.seq > lastResultSeq) {
    lastResultSeq = you.result.seq;
    openResult(you.result);
  } else if (!you.result && resultOpen) {
    closeResult();
  }
}

function handleEvent(ev: GameEvent): void {
  if (ev.type !== 'event') return;
  switch (ev.kind) {
    case 'eliminate': {
      const def = npcDefById(ev.npcId);
      const name = def?.name ?? 'A coworker';
      const mine = ev.byId === myId;
      view.fx.eliminate(ev.x, ev.z, mine);
      if (mine) {
        audio.play('eliminate');
        view.addShake(0.24);
      }
      pushFeed('💼', `<b>${escapeHtml(ev.byName)}</b> took <b>${escapeHtml(name)}</b> off the org chart.`, mine ? 'target' : '');
      break;
    }
    case 'alarm': {
      const mine = ev.playerId === myId;
      if (mine) {
        audio.play('alarm');
        view.addShake(0.4);
        keys.clear();
        resetJoystick();
        pushFeed('🚨', 'Security spotted <b>YOU</b>. Break line of sight!', 'alarm');
      } else {
        pushFeed('👀', `Security is onto <b>${escapeHtml(ev.name)}</b>.`, 'alarm');
      }
      break;
    }
    case 'catch': {
      const mine = ev.playerId === myId;
      view.fx.caught(ev.x, ev.z);
      if (mine) {
        audio.play('caught');
        view.addShake(0.46);
        keys.clear();
        resetJoystick();
        pushFeed('🚓', 'Security hauled <b>you</b> to Holding Cell B-2!', 'alarm');
      } else {
        pushFeed('🚓', `Security hauled <b>${escapeHtml(ev.name)}</b> down to the basement.`, 'alarm');
      }
      break;
    }
    case 'escape': {
      const mine = ev.playerId === myId;
      const methodName = ev.method === 'duct' ? 'duct' : ev.method === 'key' ? 'stolen key' : 'burner phone';
      if (mine) {
        audio.play('escape');
        lastEscapeAction = null;
        pushFeed('🪤', `You broke out through the <b>${methodName}</b>. Back to work.`, 'success');
      } else {
        audio.play('notice');
        pushFeed('🪤', `<b>${escapeHtml(ev.name)}</b> broke out of Holding Cell B-2 (${methodName}).`, 'leave');
      }
      break;
    }
    case 'bark': {
      const until = clientTime + 5.2;
      barkLabels.set(ev.guardId, { text: ev.text, until });
      lastBark = { text: ev.text, guardId: ev.guardId, until };
      const self = myId ? playerViews.get(myId) : null;
      const g = guardViews.get(ev.guardId);
      if (basementActive || (self && g && Math.hypot(self.x - g.x, self.z - g.z) < 14)) audio.play('bark');
      break;
    }
    case 'contract': {
      const mine = ev.playerId === myId;
      const pv = playerViews.get(ev.playerId);
      const x = pv?.x ?? 31;
      const z = pv?.z ?? 35;
      view.fx.contract(x, z, formatMoney(ev.payout.total));
      pushFeed('💰', `<b>${escapeHtml(ev.name)}</b> closed a <b>${formatMoney(ev.payout.total)}</b> contract on ${escapeHtml(ev.targetName)}.`, 'success');
      if (!mine) {
        audio.play('notice');
        view.addShake(0.08);
      }
      break;
    }
    case 'join': {
      if (ev.playerId === myId) break;
      audio.play('join');
      pushFeed('👋', `<b>${escapeHtml(ev.name)}</b> clocked in.`, '');
      break;
    }
    case 'leave': {
      if (ev.playerId === myId) break;
      removePlayerView(ev.playerId);
      audio.play('leave');
      pushFeed('🚪', `<b>${escapeHtml(ev.name)}</b> clocked out.`, 'leave');
      break;
    }
    default:
      break;
  }
}

function handleMessage(message: ServerMessage): void {
  switch (message.type) {
    case 'welcome':
      applyWelcome(message);
      break;
    case 'state':
      applyState(message);
      break;
    case 'event':
      handleEvent(message);
      break;
    case 'error':
      if (!joined) {
        connecting = false;
        showMenuError(message.message);
        if (socket) {
          socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
          socket.close();
          socket = null;
        }
        setConnectingUi(false);
      } else {
        showToast(message.message, '⚠️');
      }
      break;
    default:
      break;
  }
}

function connect(name: string, room: string, agentId: string): void {
  if (socket) {
    socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
    socket.close();
    socket = null;
  }
  joined = false;
  myId = null;
  privateState = null;
  lastState = null;
  setConnectingUi(true);
  clearMenuError();

  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const url = `${scheme}://${location.host}/ws`;
  let ws: WebSocket;
  try {
    ws = new WebSocket(url);
  } catch {
    setConnectingUi(false);
    showMenuError('Could not open a connection to the office server.');
    return;
  }
  socket = ws;

  ws.onopen = () => {
    if (socket !== ws) return;
    const joinMsg: ClientMessage = { type: 'join', name, room, agentId };
    ws.send(JSON.stringify(joinMsg));
  };
  ws.onmessage = (event) => {
    if (socket !== ws) return;
    let parsed: ServerMessage;
    try {
      parsed = JSON.parse(String(event.data)) as ServerMessage;
    } catch {
      return;
    }
    handleMessage(parsed);
  };
  ws.onclose = () => {
    if (socket !== ws) return;
    socket = null;
    if (!joined) {
      connecting = false;
      setConnectingUi(false);
      showMenuError('Could not reach the office server. Make sure it is running, then try again.');
    } else {
      leaveToMenu('Connection lost. Clock back in to rejoin the office.');
    }
  };
  ws.onerror = () => {
    // onclose handles cleanup and messaging.
  };
}

function leaveToMenu(reason: string): void {
  if (socket) {
    socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
    socket.close();
    socket = null;
  }
  joined = false;
  connecting = false;
  myId = null;
  resultOpen = false;
  dossierOpen = false;
  lastState = null;
  privateState = null;
  lastBark = null;
  lastEscapeAction = null;
  barkLabels.clear();
  keys.clear();
  resetJoystick();
  touchCrouch = false;
  touchSprint = false;
  syncTouchToggles();
  window.clearTimeout(menuHideTimer);
  setBasementVisual(false);
  menuEl.classList.remove('hidden', 'closing');
  hudEl.classList.add('hidden');
  muteFab.classList.add('hidden');
  resultOverlay.classList.add('hidden');
  dossierOverlay.classList.add('hidden');
  jailOverlay.classList.add('hidden');
  touchControls.classList.add('hidden');
  toastEl.classList.add('hidden');
  spottedBanner.classList.add('hidden');
  appEl.classList.remove('danger', 'suspicious', 'jailed');
  labelsRoot.innerHTML = '';
  selfRing.visible = false;
  targetRing.visible = false;
  targetArrow.visible = false;
  feedEl.innerHTML = '';
  resetAttractCast();
  view.setMenuMode(true);
  audio.stopMusic();
  setConnectingUi(false);
  if (reason) showMenuError(reason);
}

// ------------------------------------------------------------ menu / UI utils

function setText(el: HTMLElement, value: string): void {
  if (el.textContent !== value) el.textContent = value;
}

function setHtml(el: HTMLElement, value: string): void {
  if (el.dataset.v !== value) {
    el.innerHTML = value;
    el.dataset.v = value;
  }
}

function showMenuError(text: string): void {
  menuError.textContent = text;
  menuError.classList.remove('hidden');
}

function clearMenuError(): void {
  menuError.classList.add('hidden');
  menuError.textContent = '';
}

function setConnectingUi(value: boolean): void {
  connecting = value;
  clockInBtn.disabled = value;
  clockInLabel.textContent = value ? 'CLOCKING IN…' : 'CLOCK IN';
}

function showToast(text: string, icon = '📋', ms = 3800): void {
  window.clearTimeout(toastTimer);
  toastIcon.textContent = icon;
  toastText.textContent = text;
  toastEl.classList.remove('hidden');
  toastEl.style.animation = 'none';
  void toastEl.offsetWidth;
  toastEl.style.animation = '';
  toastTimer = window.setTimeout(() => toastEl.classList.add('hidden'), ms);
}

function pushFeed(icon: string, html: string, cls: string): void {
  const item = document.createElement('div');
  item.className = `feed-item ${cls}`.trim();
  item.innerHTML = `<span class="feed-ico">${icon}</span><span>${html}</span>`;
  feedEl.appendChild(item);
  while (feedEl.children.length > 4) feedEl.firstElementChild?.remove();
  window.setTimeout(() => {
    item.style.transition = 'opacity .35s ease, transform .35s ease';
    item.style.opacity = '0';
    item.style.transform = 'translateX(-10px)';
    window.setTimeout(() => item.remove(), 380);
  }, 6500);
}

function updateMuteUi(): void {
  const muted = audio.isMuted;
  menuMuteBtn.textContent = muted ? 'SOUND: OFF' : 'SOUND: ON';
  muteFab.textContent = muted ? '✕' : '♪';
  muteFab.classList.toggle('muted', muted);
  muteFab.title = muted ? 'Unmute sound' : 'Mute sound';
}

function randomName(): string {
  const names = ['Mango', 'Pickles', 'Nova', 'Biscuit', 'Goose', 'Pepper', 'Waffle', 'Socks', 'Fable', 'Sprout', 'Noodle', 'Zesty'];
  return `${names[Math.floor(Math.random() * names.length)]} ${Math.floor(10 + Math.random() * 89)}`;
}

function randomRoomCode(): string {
  const words = ['SYNERGY', 'PIVOT', 'Q4', 'SYNERGY-HQ', 'OFFSITE', 'HUDDLE', 'SYN-ERGY', 'TOWN-HALL'];
  return `${words[Math.floor(Math.random() * words.length)]}-${Math.floor(100 + Math.random() * 900)}`;
}

function copyInvite(): void {
  const url = `${location.origin}${location.pathname}?room=${encodeURIComponent(roomCode)}`;
  const done = () => showToast(`Invite link copied for room ${roomCode}.`, '🔗');
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(url).then(done, () => showToast(`Share this room code: ${roomCode}`, '🔗'));
  } else {
    showToast(`Share this room code: ${roomCode}`, '🔗');
  }
}

// ------------------------------------------------------------ agent select

function buildAgentGrid(): void {
  agentGrid.innerHTML = '';
  for (const agent of AGENT_DEFS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'agent-btn';
    btn.dataset.agentId = agent.id;
    btn.setAttribute('role', 'radio');
    btn.innerHTML = `<span class="agent-dot" style="background:${agent.color}"></span><span class="agent-name">${escapeHtml(agent.name)}<span class="agent-role">${escapeHtml(agent.role)}</span></span>`;
    btn.addEventListener('click', () => {
      selectedAgentId = agent.id;
      audio.unlock();
      audio.play('click');
      try {
        localStorage.setItem('mpc-agent-id', selectedAgentId);
      } catch {
        // ignore storage failures
      }
      renderAgentSelection();
    });
    agentGrid.appendChild(btn);
  }
  renderAgentSelection();
}

function renderAgentSelection(): void {
  const agent = agentDefById(selectedAgentId) ?? AGENT_DEFS[0]!;
  for (const btn of agentGrid.querySelectorAll<HTMLButtonElement>('.agent-btn')) {
    const on = btn.dataset.agentId === agent.id;
    btn.classList.toggle('selected', on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  }
  setText(agentStoryName, agent.name);
  setText(agentStoryRole, agent.role);
  setText(agentStoryBackstory, agent.backstory);
  setText(agentStoryMotive, agent.motive);
}

// -------------------------------------------------------------- dossier

function updateDossierContent(): void {
  const you = privateState;
  const agent = agentDefById(you?.agentId ?? selectedAgentId) ?? AGENT_DEFS[0]!;
  dossierTitle.textContent = agent.name;
  dossierAgentSwatch.style.background = agent.color;
  dossierAgentRole.textContent = agent.role;
  dossierAgentBackstory.textContent = agent.backstory;
  dossierAgentMotive.textContent = agent.motive;

  const c = you?.contract;
  if (!c) {
    dossierTargetBody.innerHTML = '<div class="dossier-mystery">No active contract. Clock in and the client will send over a file.</div>';
    return;
  }
  const targetDef = c.targetId ? npcDefById(c.targetId) : undefined;
  if (c.state === 'active' && c.mystery && !c.targetId) {
    dossierTargetBody.innerHTML = `<div class="dossier-mystery"><b>Target unidentified (${c.cluesFound}/${c.cluesTotal} clues).</b><br />This is a cold-case contract. Follow the yellow <b>?</b> markers around the office and press <b>E</b> (or tap <b>ACT</b>) to read each clue. The target’s name unlocks after clue ${c.cluesTotal}.</div>`;
    return;
  }
  if (targetDef) {
    const status =
      c.state === 'exfil'
        ? '<div class="objective-status">Target is off the org chart. Reach the green elevator in the lobby and press <b>E</b> to cash out.</div>'
        : c.state === 'closed'
          ? '<div class="objective-status">Contract closed. Sign the next one from the objective card.</div>'
          : '';
    dossierTargetBody.innerHTML = `<div class="dossier-head"><span class="target-badge">${c.targetId ? 'TARGET' : 'TARGET'}</span><div><h2>${escapeHtml(targetDef.name)}</h2><span>${escapeHtml(targetDef.role)}</span></div></div><p class="dossier-text">${escapeHtml(targetDef.bio)}</p><p class="dossier-motive"><b>THE SIN · WHY THEY'RE ON THE LIST</b><span>${escapeHtml(targetDef.sin)}</span></p>${status}`;
    return;
  }
  if (c.state === 'closed') {
    dossierTargetBody.innerHTML = '<div class="dossier-mystery">Contract closed. Sign your next contract to get a fresh target file.</div>';
  } else {
    dossierTargetBody.innerHTML = '<div class="dossier-mystery">Target file unavailable. Finish your current contract or sign a new one.</div>';
  }
}

function openDossier(): void {
  if (!joined || !privateState || resultOpen || basementActive) return;
  dossierOpen = true;
  keys.clear();
  resetJoystick();
  updateDossierContent();
  dossierOverlay.classList.remove('hidden');
}

function closeDossier(): void {
  if (!dossierOpen) {
    dossierOverlay.classList.add('hidden');
    return;
  }
  dossierOpen = false;
  dossierOverlay.classList.add('hidden');
  audio.play('click');
}

function toggleDossier(): void {
  if (dossierOpen) closeDossier();
  else {
    audio.play('click');
    openDossier();
  }
}

// ------------------------------------------------------------ result overlays

function openResult(result: NonNullable<PrivateState['result']>): void {
  resultOpen = true;
  keys.clear();
  resetJoystick();
  touchCrouch = false;
  touchSprint = false;
  syncTouchToggles();
  closeDossier();
  resultTarget.textContent = result.targetName;
  resultTotal.textContent = formatMoney(result.total);
  resultBase.textContent = formatMoney(result.base);
  resultGhost.textContent = result.ghost > 0 ? formatMoney(result.ghost) : 'Missed';
  resultSpeed.textContent = formatMoney(result.speed);
  resultTime.textContent = `${result.timeSeconds.toFixed(1)}s`;
  resultOverlay.classList.remove('hidden');
  audio.play('success');
  view.addShake(0.15);
  window.setTimeout(() => nextContractBtn.focus({ preventScroll: true }), 70);
}

function closeResult(): void {
  resultOpen = false;
  resultOverlay.classList.add('hidden');
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  keys.clear();
}

function requestNextContract(): void {
  audio.unlock();
  audio.play('click');
  sendMessage({ type: 'next_contract' });
  closeResult();
}

// ------------------------------------------------------------------ inputs

function clearKeys(): void {
  keys.clear();
}

function readInput(): ClientInput {
  let dx = 0;
  let dz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) dz -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) dz += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;
  dx += joy.x;
  dz += joy.y;
  const len = Math.hypot(dx, dz);
  if (len > 1) {
    dx /= len;
    dz /= len;
  }
  const crouch = keys.has('ShiftLeft') || keys.has('ShiftRight') || touchCrouch;
  const sprint = (keys.has('Space') && !crouch) || (touchSprint && !crouch);
  return { dx, dz, crouch, sprint };
}

const MOVE_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space',
]);

window.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

  if (event.code === 'Escape' && dossierOpen) {
    event.preventDefault();
    closeDossier();
    return;
  }
  if (event.code === 'KeyI' && !event.repeat) {
    if (joined && !resultOpen && !basementActive) {
      event.preventDefault();
      audio.unlock();
      toggleDossier();
    }
    return;
  }
  if (!joined || dossierOpen || resultOpen) return;

  const jail = privateState?.jail;
  if (jail && jail.phase !== 'none') {
    if (event.repeat) return;
    const code = event.code;
    if (jail.phase === 'lockup') {
      if (code === 'KeyE' || code === 'KeyF' || code === 'Digit1') {
        event.preventDefault();
        if (jail.canGrabKey) {
          audio.unlock();
          audio.play('click');
          sendMessage({ type: 'action', kind: 'grab_key' });
        }
      }
      return;
    }
    if (jail.phase === 'cell') {
      if (jail.action) return;
      let kind: ActionKind | null = null;
      if (code === 'KeyE' || code === 'Digit1' || code === 'Space') kind = 'escape_duct';
      else if ((code === 'KeyF' || code === 'Digit2') && jail.canUseKey) kind = 'escape_key';
      else if ((code === 'KeyQ' || code === 'Digit3') && jail.canUsePhone) kind = 'escape_phone';
      if (kind) {
        event.preventDefault();
        audio.unlock();
        audio.play('click');
        sendMessage({ type: 'action', kind });
      }
      return;
    }
    return;
  }

  if (MOVE_KEYS.has(event.code)) {
    event.preventDefault();
    keys.add(event.code);
    return;
  }
  if (event.code === 'KeyE' && !event.repeat) {
    event.preventDefault();
    audio.unlock();
    audio.play('click');
    sendMessage({ type: 'action', kind: 'interact' });
    return;
  }
  if (event.code === 'KeyQ' && !event.repeat) {
    event.preventDefault();
    audio.unlock();
    audio.play('click');
    sendMessage({ type: 'action', kind: 'stash_phone' });
  }
});

window.addEventListener('keyup', (event) => {
  keys.delete(event.code);
});

window.addEventListener('blur', () => {
  clearKeys();
  resetJoystick();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearKeys();
    resetJoystick();
  }
});

window.addEventListener('wheel', (event) => {
  if (!joined) return;
  event.preventDefault();
  view.zoomBy(event.deltaY > 0 ? 0.065 : -0.065);
}, { passive: false });

window.addEventListener('resize', () => view.resize());

// ----------------------------------------------------------------- UI events

joinForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (connecting || joined) return;
  audio.unlock();
  audio.play('click');
  const name = sanitizeName(nameInput.value.trim() || randomName());
  const room = sanitizeRoom(roomInput.value.trim() || 'SYNERGY');
  const agentId = sanitizeAgentId(selectedAgentId);
  nameInput.value = name;
  roomInput.value = room;
  try {
    localStorage.setItem('mpc-agent-name', name);
    localStorage.setItem('mpc-agent-id', agentId);
  } catch {
    // ignore storage failures
  }
  try {
    const url = new URL(location.href);
    url.searchParams.set('room', room);
    history.replaceState(null, '', url);
  } catch {
    // ignore history failures
  }
  connect(name, room, agentId);
});

roomInput.addEventListener('input', () => {
  roomInput.value = roomInput.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
});

newRoomBtn.addEventListener('click', () => {
  audio.unlock();
  audio.play('click');
  roomInput.value = randomRoomCode();
  roomInput.focus();
  roomInput.select();
});

menuMuteBtn.addEventListener('click', () => {
  audio.unlock();
  audio.toggleMuted();
  updateMuteUi();
  audio.play('click');
});

muteFab.addEventListener('click', () => {
  audio.unlock();
  audio.toggleMuted();
  updateMuteUi();
  audio.play('click');
});

copyInviteBtn.addEventListener('click', () => {
  audio.unlock();
  audio.play('click');
  copyInvite();
});

signNextBtn.addEventListener('click', requestNextContract);
nextContractBtn.addEventListener('click', requestNextContract);
walkBtn.addEventListener('click', () => {
  audio.unlock();
  audio.play('click');
  closeResult();
});

// Dossier modal
dossierBtn.addEventListener('click', () => {
  audio.unlock();
  toggleDossier();
});
dossierCloseBtn.addEventListener('click', () => {
  closeDossier();
});
dossierOverlay.addEventListener('click', (event) => {
  if (event.target === dossierOverlay) closeDossier();
});

// Phone chip
phoneBtn.addEventListener('click', () => {
  if (!joined || basementActive || resultOpen || dossierOpen) return;
  audio.unlock();
  audio.play('click');
  sendAction('stash_phone');
});

// Jail buttons
jailGrabBtn.addEventListener('click', () => {
  audio.unlock();
  audio.play('click');
  sendAction('grab_key');
});
jailDuctBtn.addEventListener('click', () => {
  audio.unlock();
  audio.play('click');
  sendAction('escape_duct');
});
jailKeyBtn.addEventListener('click', () => {
  audio.unlock();
  audio.play('click');
  sendAction('escape_key');
});
jailPhoneBtn.addEventListener('click', () => {
  audio.unlock();
  audio.play('click');
  sendAction('escape_phone');
});

// Touch buttons
touchCrouchBtn.addEventListener('click', () => {
  touchCrouch = !touchCrouch;
  if (touchCrouch) touchSprint = false;
  syncTouchToggles();
  audio.unlock();
  audio.play('click');
});
touchSprintBtn.addEventListener('click', () => {
  touchSprint = !touchSprint;
  if (touchSprint) touchCrouch = false;
  syncTouchToggles();
  audio.unlock();
  audio.play('click');
});
touchPhoneBtn.addEventListener('click', () => {
  if (touchPhoneBtn.disabled) return;
  audio.unlock();
  audio.play('click');
  sendAction('stash_phone');
});
touchActionBtn.addEventListener('click', () => {
  if (touchActionBtn.disabled) return;
  audio.unlock();
  audio.play('click');
  sendAction('interact');
});

window.addEventListener('pointerdown', () => audio.unlock(), { once: true });

// -------------------------------------------------------------- UI bootstrap

{
  let storedName = '';
  let storedAgent = '';
  try {
    storedName = localStorage.getItem('mpc-agent-name') ?? '';
    storedAgent = localStorage.getItem('mpc-agent-id') ?? '';
  } catch {
    storedName = '';
    storedAgent = '';
  }
  selectedAgentId = sanitizeAgentId(storedAgent);
  nameInput.value = storedName || randomName();
  const queryRoom = new URLSearchParams(location.search).get('room');
  if (queryRoom) roomInput.value = sanitizeRoom(queryRoom);
  buildAgentGrid();
  setConnectingUi(false);
  updateMuteUi();
  syncTouchToggles();
}

// ------------------------------------------------------------ frame updates

function lerpAngle(a: number, b: number, t: number): number {
  const tau = Math.PI * 2;
  const d = ((((b - a + Math.PI) % tau) + tau) % tau) - Math.PI;
  return a + d * t;
}

function updateGame(dt: number): void {
  // Attract-mode / interpolated world actors
  const aNpc = 1 - Math.exp(-dt * 11);
  for (const n of npcViews.values()) {
    if (!n.alive) {
      n.rig.root.visible = false;
      continue;
    }
    n.x += (n.tx - n.x) * aNpc;
    n.z += (n.tz - n.z) * aNpc;
    n.yaw = lerpAngle(n.yaw, n.tyaw, aNpc);
    n.rig.root.position.set(n.x, 0, n.z);
    n.rig.root.rotation.y = n.yaw;
    n.rig.update(dt, { moving: joined && n.moving, time: clientTime });
  }

  const aGuard = 1 - Math.exp(-dt * 12);
  for (const g of guardViews.values()) {
    const bx = g.x;
    const bz = g.z;
    g.x += (g.tx - g.x) * aGuard;
    g.z += (g.tz - g.z) * aGuard;
    g.yaw = lerpAngle(g.yaw, g.tyaw, aGuard);
    const speed = Math.hypot(g.x - bx, g.z - bz) / Math.max(dt, 1e-4);
    g.moving = joined && speed > 0.55;
    g.rig.root.position.set(g.x, 0, g.z);
    g.rig.root.rotation.y = g.yaw;
    g.rig.update(dt, { moving: g.moving, sprint: g.state === 'chase', time: clientTime });
    g.cone.update(g.x, g.z, g.yaw, g.state, dt);
  }

  const self = myId ? playerViews.get(myId) ?? null : null;
  const jail = privateState?.jail ?? null;
  const jailed = !!jail && jail.phase !== 'none';
  const active = joined && !!self && !resultOpen && !jailed && !dossierOpen;
  let input: ClientInput = ZERO_INPUT;
  if (active) input = readInput();

  // remote players
  const aRemote = 1 - Math.exp(-dt * 14);
  for (const pv of playerViews.values()) {
    if (pv.id === myId) continue;
    pv.x += (pv.tx - pv.x) * aRemote;
    pv.z += (pv.tz - pv.z) * aRemote;
    pv.yaw = lerpAngle(pv.yaw, pv.tyaw, aRemote);
    pv.rig.root.position.set(pv.x, 0, pv.z);
    pv.rig.root.rotation.y = pv.yaw;
    pv.rig.update(dt, { moving: pv.netMoving, sprint: pv.sprint, crouch: pv.crouch, time: clientTime });
  }

  // local player: immediate client-side prediction with the shared collision grid
  if (self) {
    self.animCrouch = false;
    self.selfMoving = false;
    if (active) {
      self.animCrouch = input.crouch;
      const len = Math.hypot(input.dx, input.dz);
      if (len > 0.08) {
        const speed = input.crouch ? DETECTION.playerCrouchSpeed : input.sprint ? DETECTION.playerSprintSpeed : DETECTION.playerWalkSpeed;
        const bx = self.x;
        const bz = self.z;
        movePlayer(self, input.dx * speed * dt, input.dz * speed * dt, DETECTION.playerRadius, !!privateState?.lobbyAccess);
        self.selfMoving = Math.hypot(self.x - bx, self.z - bz) > 0.004;
        self.yaw = Math.atan2(input.dx, input.dz);
      }
      const err = Math.hypot(self.x - self.tx, self.z - self.tz);
      if (err > 1.1) {
        self.x = self.tx;
        self.z = self.tz;
        self.yaw = self.tyaw;
      } else if (!self.selfMoving && err > 0.05) {
        const k = Math.min(1, dt * 11);
        self.x += (self.tx - self.x) * k;
        self.z += (self.tz - self.z) * k;
      }
    } else if (!jailed) {
      // Reading a result / dossier: stay glued to the server position.
      const k = Math.min(1, dt * 18);
      self.x += (self.tx - self.x) * k;
      self.z += (self.tz - self.z) * k;
      self.yaw = lerpAngle(self.yaw, self.tyaw, k);
    }

    if (basementActive) {
      const pose = view.basement.playerPose(jail?.action ?? null, jail?.actionProgress ?? 0);
      self.rig.root.position.set(pose.x, 0, pose.z);
      self.rig.root.rotation.y = pose.yaw;
      self.rig.root.scale.setScalar(pose.scale);
      self.rig.update(dt, { moving: false, time: clientTime });
    } else {
      self.rig.root.position.set(self.x, 0, self.z);
      self.rig.root.rotation.y = self.yaw;
      self.rig.root.scale.setScalar(0.88);
      self.rig.update(dt, {
        moving: active && self.selfMoving,
        sprint: active && input.sprint,
        crouch: active && input.crouch,
        time: clientTime,
      });
    }
  }

  // Office vs basement visibility
  if (basementActive) {
    for (const n of npcViews.values()) n.rig.root.visible = false;
    for (const g of guardViews.values()) {
      g.rig.root.visible = false;
      g.cone.mesh.visible = false;
    }
    for (const pv of playerViews.values()) {
      if (pv.id !== myId) pv.rig.root.visible = false;
    }
    if (self) self.rig.root.visible = true;
    const ga = view.basement.guardAnchor;
    basementGuardRig.root.visible = true;
    basementGuardRig.root.position.set(ga.x, 0, ga.z);
    basementGuardRig.root.rotation.y = ga.yaw;
    basementGuardRig.update(dt, { moving: false, time: clientTime });
    const doorOpen = jail && (jail.action === 'key' || jail.action === 'phone') ? jail.actionProgress : 0;
    view.basement.setDoorOpenness(doorOpen);
  } else {
    for (const n of npcViews.values()) n.rig.root.visible = n.alive;
    for (const g of guardViews.values()) {
      g.rig.root.visible = true;
      g.cone.mesh.visible = true;
    }
    for (const pv of playerViews.values()) {
      pv.rig.root.visible = pv.id === myId ? true : !pv.jailed;
    }
    basementGuardRig.root.visible = false;
  }

  // send input state at 20 Hz
  inputAcc += dt;
  if (inputAcc >= 0.05) {
    inputAcc = 0;
    if (joined) sendMessage({ type: 'input', input: active ? input : ZERO_INPUT });
  }

  // world markers
  const showSelf = joined && !!self && !view.menuMode && !basementActive;
  selfRing.visible = showSelf;
  if (self && showSelf) {
    selfRing.position.set(self.x, 0.07, self.z);
    const s = 1 + Math.sin(clientTime * 4.5) * 0.045;
    selfRing.scale.set(s, s, 1);
    selfRingMat.opacity = jailed ? 0.35 : 0.9;
  }

  const activeTargetId = privateState?.contract.state === 'active' ? privateState.contract.targetId : null;
  const tv = activeTargetId ? npcViews.get(activeTargetId) : undefined;
  const showTarget = joined && !!tv && tv.alive && privateState?.contract.state === 'active' && !basementActive;
  targetRing.visible = showTarget;
  targetArrow.visible = showTarget;
  if (showTarget && tv) {
    targetRing.position.set(tv.x, 0.068, tv.z);
    const s = 1 + Math.sin(clientTime * 5) * 0.07;
    targetRing.scale.set(s, s, 1);
    targetRingMat.opacity = 0.68 + 0.25 * (0.5 + 0.5 * Math.sin(clientTime * 6));
    targetArrow.position.set(tv.x, 2.74 + Math.sin(clientTime * 2.9) * 0.12, tv.z);
    targetArrow.rotation.y += dt * 2.2;
  }

  // clue beacons (office only, active mystery contracts)
  const clueActive =
    joined && !basementActive && !view.menuMode && privateState?.contract.state === 'active';
  for (const m of clueMarkers.values()) {
    m.group.visible = clueActive && !m.collected;
    if (!m.group.visible) continue;
    m.crystal.rotation.y += dt * 2.3;
    m.crystal.position.y = 1.35 + Math.sin(clientTime * 2.7 + m.x) * 0.09;
    const s = 1 + Math.sin(clientTime * 4.5 + m.z) * 0.08;
    m.ring.scale.set(s, s, 1);
    m.beam.rotation.y -= dt * 1.1;
  }
}

// ------------------------------------------------------------- HUD + labels

function computeHint(me: PlayerView, you: PrivateState): HintResult | null {
  if (resultOpen || dossierOpen || view.menuMode) return null;
  const c = you.contract;
  if (!you.lobbyAccess && c.state !== 'exfil') {
    const dKiosk = Math.hypot(me.x - KIOSK_POS.x, me.z - KIOSK_POS.z);
    const dGate = Math.hypot(me.x - GATE_POS.x, me.z - GATE_POS.z);
    if (dKiosk <= CHECKPOINT_RANGE) {
      return you.hasId
        ? { text: 'Badge ready — scan it at the turnstile', cls: '', touchSub: 'SCAN ID' }
        : { text: 'Print contractor ID', cls: 'extract', touchSub: 'PRINT ID' };
    }
    if (dGate <= CHECKPOINT_RANGE) {
      return you.hasId
        ? { text: 'Scan badge at turnstile', cls: 'extract', touchSub: 'SCAN ID' }
        : { text: 'Turnstile needs an ID — visit the badge kiosk', cls: '', touchSub: 'NEED ID' };
    }
  }
  if (c.state === 'active') {
    if (c.mystery && !c.targetId) {
      let nearest: { room: string; d: number } | null = null;
      for (const clue of c.clues) {
        if (clue.collected) continue;
        const d = Math.hypot(clue.x - me.x, clue.z - me.z);
        if (d <= CLUE_RANGE && (!nearest || d < nearest.d)) nearest = { room: clue.room, d };
      }
      if (nearest) return { text: `Read clue in ${nearest.room}`, cls: 'clue', touchSub: 'CLUE' };
      return null;
    }
    const targetDef = c.targetId ? npcDefById(c.targetId) : undefined;
    if (targetDef) {
      const tv = npcViews.get(targetDef.id);
      if (tv && tv.alive && Math.hypot(me.x - tv.x, me.z - tv.z) <= 2.2) {
        return { text: `Eliminate ${targetDef.name}`, cls: 'danger', touchSub: 'HIT' };
      }
    }
    return null;
  }
  if (c.state === 'exfil' && inExtractionZone(me.x, me.z)) {
    return { text: 'Extract & close the contract', cls: 'extract', touchSub: 'EXTRACT' };
  }
  return null;
}

function updateLabels(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const specs: LabelSpec[] = [];
  for (const [id, b] of [...barkLabels]) {
    if (clientTime > b.until + 0.6) barkLabels.delete(id);
  }
  if (joined && !basementActive) {
    const self = myId ? playerViews.get(myId) : undefined;
    const c = privateState?.contract;
    for (const pv of playerViews.values()) {
      if (pv.jailed) continue;
      const isSelf = pv.id === myId;
      const crouched = isSelf ? pv.animCrouch : pv.crouch;
      const nameHtml = isSelf ? '<b>YOU</b>' : escapeHtml(pv.name);
      specs.push({
        key: `p:${pv.id}`,
        html: `<span class="swatch" style="background:${pv.color}"></span>${nameHtml}`,
        className: `player${isSelf ? ' self' : ''}${!isSelf && pv.contractState === 'closed' ? ' off' : ''}`,
        x: pv.x,
        y: crouched ? 2.12 : 2.36,
        z: pv.z,
      });
    }

    if (c && c.state === 'active') {
      for (const clue of c.clues) {
        if (clue.collected) continue;
        specs.push({
          key: `clue:${clue.id}`,
          html: `<span class="tag">CLUE</span>${escapeHtml(clue.label)}`,
          className: 'clue',
          x: clue.x,
          y: 1.95,
          z: clue.z,
        });
      }
    }

    if (privateState && !privateState.lobbyAccess && c && c.state === 'active') {
      specs.push({
        key: 'poi:kiosk',
        html: privateState.hasId ? '🪪 BADGE KIOSK · ID PRINTED' : '🪪 BADGE KIOSK · PRINT ID',
        className: 'poi kiosk',
        x: KIOSK_POS.x,
        y: 2.35,
        z: KIOSK_POS.z,
      });
      specs.push({
        key: 'poi:gate',
        html: privateState.hasId ? '🚧 TURNSTILE · SCAN ID' : '🚧 TURNSTILE · NEED ID',
        className: 'poi gate',
        x: 32,
        y: 2.25,
        z: LOBBY_GATE_Z + 0.15,
      });
    }

    const targetId = c && c.state === 'active' ? c.targetId : null;
    for (const n of npcViews.values()) {
      if (!n.alive) continue;
      const isTarget = n.def.id === targetId;
      const dist = self ? Math.hypot(self.x - n.x, self.z - n.z) : 999;
      specs.push({
        key: `n:${n.def.id}`,
        html: isTarget ? `<span class="tag">TARGET</span>${escapeHtml(n.def.name)}` : escapeHtml(n.def.name),
        className: `npc${isTarget ? ' target' : ''}`,
        x: n.x,
        y: 2.42,
        z: n.z,
        hidden: !isTarget && dist > 11.5,
        dim: !isTarget,
      });
    }
    for (const g of guardViews.values()) {
      const label = g.state === 'chase' ? 'SECURITY · CHASING' : g.state === 'suspicious' ? 'SECURITY · LOOKING' : 'SECURITY';
      specs.push({
        key: `g:${g.def.id}`,
        html: label,
        className: `guard ${g.state}`,
        x: g.x,
        y: g.bulky ? 2.74 : 2.62,
        z: g.z,
      });
      const bark = barkLabels.get(g.def.id);
      if (bark && clientTime < bark.until) {
        specs.push({
          key: `bark:${g.def.id}`,
          html: `<b>${escapeHtml(g.def.name)}:</b> ${escapeHtml(bark.text)}`,
          className: 'bark',
          x: g.x,
          y: g.bulky ? 3.35 : 3.2,
          z: g.z,
        });
      }
    }
  }

  labels.update(view.camera, specs, w, h);
}

function updateJailUi(jail: PrivateState['jail']): void {
  const active = jail.phase !== 'none';
  jailOverlay.classList.toggle('hidden', !active);
  if (!active) {
    lastEscapeAction = null;
    return;
  }
  const freshBark = lastBark && clientTime < lastBark.until ? lastBark.text : null;
  const escaping = jail.phase === 'cell' && jail.action !== null;
  const defaultLine =
    jail.phase === 'lockup'
      ? 'Big Tony: “Keep walkin’, pal. Cell B-2 has your name on it.”'
      : escaping
        ? 'Big Tony: “Take your time. I’m right here.”'
        : 'Big Tony: “Enjoy the basement. I’ll be at my desk.”';
  setText(jailGuardLine, freshBark ? `Big Tony: “${freshBark}”` : defaultLine);

  jailLockup.classList.toggle('hidden', jail.phase !== 'lockup');
  jailCell.classList.toggle('hidden', jail.phase !== 'cell' || escaping);
  jailEscaping.classList.toggle('hidden', !escaping);

  if (jail.phase === 'lockup') {
    setText(jailLockupCount, (jail.lockupMs / 1000).toFixed(1));
    const pct = Math.max(0, Math.min(1, jail.keyWindowMs / JAIL.keyWindowMs)) * 100;
    jailKeyFill.style.width = `${pct.toFixed(1)}%`;
    const grabbed = jail.hasKey;
    jailGrabBtn.disabled = !jail.canGrabKey;
    jailGrabBtn.classList.toggle('grabbed', grabbed);
    setText(
      jailGrabLabel,
      grabbed ? 'KEY LIFTED ✓' : jail.keyTried ? 'KEY MISSED' : 'GRAB THE KEY',
    );
    setText(
      jailGrabStatus,
      grabbed
        ? 'Nice hands! Use it on the cell door once you’re locked in.'
        : jail.canGrabKey
          ? 'Now! Swipe the key clipped to Big Tony’s belt.'
          : jail.keyTried
            ? 'Too slow — he swatted your hand away. Find another way out.'
            : 'Key is clipped to his belt…',
    );
  }

  if (jail.phase === 'cell' && !escaping) {
    setText(
      jailCellSub,
      jail.hasKey
        ? 'You’re holding Big Tony’s key. Unlock the door and get back to work.'
        : jail.canUsePhone
          ? 'Your burner is hidden on you — call for backup, or take the duct.'
          : 'Every cell has a weak spot. The duct always works.',
    );
    jailDuctBtn.disabled = false;
    jailKeyBtn.disabled = !jail.canUseKey;
    jailPhoneBtn.disabled = !jail.canUsePhone;
    setText(
      jailKeySub,
      jail.canUseKey ? 'Stolen key ready · quick & quiet · 1.2s' : jail.keyTried ? 'No key — you missed the grab' : 'No key',
    );
    setText(jailPhoneSub, jail.canUsePhone ? 'Hidden burner ready · call your fixer · 3.6s' : 'No burner hidden before lockup');
  }

  if (escaping && jail.action) {
    if (jail.action !== lastEscapeAction) {
      lastEscapeAction = jail.action;
      audio.play(jail.action === 'phone' ? 'phone' : jail.action === 'key' ? 'unlock' : 'crawl');
    }
    const info: Record<JailAction, { title: string; text: string; idleBark: string }> = {
      duct: {
        title: 'CRAWLING THROUGH THE DUCT…',
        text: 'Keep quiet — Big Tony is sipping coffee.',
        idleBark: 'Big Tony: *sips coffee loudly* “Must be hearing things.”',
      },
      key: {
        title: 'UNLOCKING THE CELL DOOR…',
        text: 'The stolen key fits. Almost out.',
        idleBark: 'Big Tony: “Huh? What was that rattle?”',
      },
      phone: {
        title: 'CALLING YOUR FIXER…',
        text: '“Yeah boss, I’m in the basement. Come get me.”',
        idleBark: 'Big Tony: “Who keeps calling this cell?”',
      },
    };
    const meta = info[jail.action];
    setText(jailEscapeTitle, meta.title);
    setText(jailEscapeText, meta.text);
    jailEscapeFill.style.width = `${Math.round(jail.actionProgress * 100)}%`;
    setText(jailEscapeCount, `${(jail.actionMs / 1000).toFixed(1)}s`);
    setText(jailBark, freshBark ? `Big Tony: “${freshBark}”` : meta.idleBark);
  }
}

function updateHud(): void {
  if (!joined || !privateState || !lastState) return;
  const me = myId ? playerViews.get(myId) ?? null : null;
  const you = privateState;
  const c = you.contract;
  const jail = you.jail;
  const jailed = jail.phase !== 'none';
  const targetDef = c.targetId ? npcDefById(c.targetId) : undefined;
  const mysteryPending = c.state === 'active' && c.mystery && !c.targetId;
  appEl.classList.toggle('jailed', jailed);
  updateJailUi(jail);

  // ---- objective card
  let cardClass = '';
  let kicker = 'ACTIVE CONTRACT';
  let badge = 'TARGET';
  let name = targetDef?.name ?? 'No target';
  let role = targetDef?.role ?? 'Awaiting assignment';
  let status = 'Get close and press <kbd>E</kbd> to eliminate.';
  if (!you.lobbyAccess && c.state !== 'exfil' && c.state !== 'closed') {
    kicker = 'LOBBY CHECK-IN';
    if (you.hasId) {
      cardClass = 'id-ready';
      badge = 'SCAN';
      status = 'Badge printed! Head to the <b>turnstile</b> and press <kbd>E</kbd> to scan in.';
    } else {
      cardClass = 'checkin';
      badge = 'ID';
      status = 'No badge, no entry. Print a contractor ID at the <b>badge kiosk</b> in the lobby — stand next to it and press <kbd>E</kbd>.';
    }
    if (mysteryPending) {
      name = 'Unknown Target';
      role = 'Cold-case contract';
    } else if (!targetDef) {
      name = 'Awaiting target';
      role = 'Contract pending';
    }
  } else if (mysteryPending) {
    cardClass = 'mystery';
    kicker = 'COLD-CASE CONTRACT';
    badge = 'CLUES';
    name = 'Unknown Target';
    role = 'Identify from 3 clues';
    status = `Find the <b>yellow clues</b> around the office (${c.cluesFound}/${c.cluesTotal}). Press <kbd>E</kbd> beside a marker to read it and narrow the target down.`;
  } else if (c.state === 'exfil') {
    cardClass = 'exfil';
    kicker = 'EXTRACT NOW';
    badge = 'EXIT';
    status = 'Ride the green elevator in the lobby and press <kbd>E</kbd> to cash out.';
  } else if (c.state === 'closed') {
    cardClass = 'closed';
    kicker = 'OFF THE CLOCK';
    badge = 'DONE';
    name = 'Contract closed';
    role = 'Next assignment waiting';
    status = 'Hit <b>Sign Next Contract</b> to get back on the floor.';
  } else if (targetDef) {
    status = `Get close to <b>${escapeHtml(targetDef.name)}</b> and press <kbd>E</kbd> to eliminate. Crouch behind desks to stay hidden.`;
  } else {
    status = 'Your target is unavailable. Finish up and sign another contract.';
  }
  if (objectiveCard.dataset.cls !== cardClass) {
    objectiveCard.className = `hud-card ${cardClass}`.trim();
    objectiveCard.dataset.cls = cardClass;
  }
  setText(objectiveKicker, kicker);
  setText(targetBadge, badge);
  setText(targetNameEl, name);
  setText(targetRoleEl, role);
  setHtml(objectiveStatus, status);
  signNextBtn.classList.toggle('hidden', c.state !== 'closed');

  // ---- clue tracker (mystery contracts)
  const showClueTrack = c.mystery && c.state === 'active';
  clueTrack.classList.toggle('hidden', !showClueTrack);
  if (showClueTrack) {
    const dots = Array.from({ length: c.cluesTotal }, (_, i) => `<span class="clue-dot${i < c.cluesFound ? ' found' : ''}"></span>`).join('');
    const foundTexts = c.clues.filter((cl) => cl.collected && cl.text).map((cl) => cl.text as string);
    const lastFound = foundTexts[foundTexts.length - 1];
    const title = c.targetId ? 'TARGET IDENTIFIED' : `CLUES ${c.cluesFound}/${c.cluesTotal}`;
    const body = lastFound
      ? escapeHtml(lastFound)
      : c.targetId
        ? 'Dossier unlocked. Finish the job.'
        : 'No clues read yet. Follow the yellow ? markers.';
    setHtml(clueTrack, `<div class="clue-dots">${dots}<span>${title}</span></div><span class="clue-found-text">${body}</span>`);
  }

  // ---- cash
  setText(cashAmountEl, formatMoney(you.cash));
  let cashSub = 'Clock in. Cash out.';
  if (c.state === 'active') cashSub = c.ghost ? 'Ghost bonus intact: +$25,000' : 'Ghost bonus lost — stay unseen next time';
  else if (c.state === 'exfil') cashSub = c.ghost ? 'Ghost bonus intact. Get out clean.' : 'Ghost bonus lost. Just get out.';
  else if (c.state === 'closed') cashSub = 'Contract closed. Next one is waiting.';
  setText(cashSubEl, cashSub);

  // ---- phone chip
  const hiding = you.stashMs > 0;
  const stashed = you.phoneStashed && !you.phoneUsed;
  const spent = you.phoneUsed;
  phoneChip.classList.toggle('hiding', hiding);
  phoneChip.classList.toggle('stashed', stashed);
  phoneChip.classList.toggle('used', spent && !hiding);
  let pStatus = 'No burner hidden yet — tuck one away before security grabs you.';
  let pBtn = 'HIDE PHONE <kbd>Q</kbd>';
  let pDisabled = false;
  if (hiding) {
    pStatus = `Hiding burner phone… stand still (${(you.stashMs / 1000).toFixed(1)}s)`;
    pBtn = 'HIDING…';
    pDisabled = true;
  } else if (stashed) {
    pStatus = 'Burner hidden on you. If you get caught, use it in the cell to call for backup.';
    pBtn = 'HIDDEN ✓';
    pDisabled = true;
  } else if (spent) {
    pStatus = 'Burner spent. You’ll get a fresh one on your next contract.';
    pBtn = 'SPENT';
    pDisabled = true;
  } else if (c.state === 'closed') {
    pStatus = 'Sign a contract to get a fresh burner.';
    pBtn = 'NO CONTRACT';
    pDisabled = true;
  }
  setText(phoneStatusEl, pStatus);
  setHtml(phoneBtn, pBtn);
  phoneBtn.disabled = pDisabled;

  // ---- detection / life meter
  const chased = you.chased && !jailed;
  const heat = you.heat;
  const grace = you.graceMs > 0 && !jailed;
  let alertState: 'calm' | 'safe' | 'suspicious' | 'danger' = 'calm';
  let aLabel = 'UNDER THE RADAR';
  let aSub = 'How close security is to finding you. Crouch behind desks to hide.';
  let aPctNum = Math.round(Math.max(0, Math.min(1, heat)) * 100);
  if (grace) {
    alertState = 'safe';
    aLabel = 'LAYING LOW';
    aSub = 'Fresh off the elevator. Security takes a second to notice you.';
    aPctNum = 0;
  } else if (jailed) {
    alertState = 'safe';
    aLabel = 'OFF THE FLOOR';
    aSub = 'Down in Holding Cell B-2. Break out and get back to work.';
    aPctNum = 0;
  } else if (chased) {
    alertState = 'danger';
    aLabel = 'SPOTTED — RUN!';
    aSub = 'Break line of sight and crouch behind cover. Lose him and he’ll mutter “I’m seeing things” and walk off.';
    aPctNum = 100;
  } else if (heat >= DETECTION.suspiciousThreshold) {
    alertState = 'suspicious';
    aLabel = 'SUSPICIOUS';
    aSub = heat > 0.7 ? 'Security is almost onto you. Get out of the cone!' : 'A guard is getting curious. Slip out of the cone before the meter fills.';
  } else {
    alertState = heat < 0.04 ? 'safe' : 'calm';
    aLabel = 'UNDER THE RADAR';
    aSub = heat > 0.04 ? 'Someone is half-noticing you. Crouch behind cover.' : 'How close security is to finding you. Crouch behind desks to hide.';
  }
  setText(alertLabel, aLabel);
  setText(alertPct, `${aPctNum}%`);
  setText(alertSub, aSub);
  const fillWidth = `${Math.round(Math.max(0, Math.min(1, aPctNum / 100)) * 100)}%`;
  if (alertFill.style.width !== fillWidth) alertFill.style.width = fillWidth;
  for (const cls of ['safe', 'suspicious', 'danger'] as const) alertCard.classList.toggle(cls, alertState === cls);

  const showBanner = chased && !jailed;
  spottedBanner.classList.toggle('hidden', !showBanner);
  appEl.classList.toggle('danger', chased && !jailed);
  appEl.classList.toggle('suspicious', !jailed && !chased && heat >= DETECTION.suspiciousThreshold);

  // ---- interact hint + touch action button
  const hint = jailed || !me ? null : computeHint(me, you);
  interactHint.classList.toggle('hidden', !hint);
  for (const cls of ['extract', 'danger', 'clue'] as const) interactHint.classList.toggle(cls, hint?.cls === cls);
  if (hint) setText(interactText, hint.text);
  touchActionBtn.disabled = !hint;
  touchActionBtn.classList.toggle('inactive', !hint);
  setText(touchActionSub, hint ? hint.touchSub : jailed ? 'JAILED' : 'INTERACT');

  // ---- touch controls visibility + phone button state
  const showTouch = isTouch && joined && !jailed && !resultOpen && !dossierOpen && !view.menuMode;
  if (!showTouch && joyPointer !== null) resetJoystick();
  touchControls.classList.toggle('hidden', !showTouch);
  let tPhoneLabel = 'PHONE';
  let tPhoneDisabled = true;
  if (showTouch) {
    if (you.stashMs > 0) tPhoneLabel = 'HIDING';
    else if (stashed) tPhoneLabel = 'HIDDEN';
    else if (spent) tPhoneLabel = 'SPENT';
    else if (c.state !== 'closed') {
      tPhoneLabel = 'PHONE';
      tPhoneDisabled = false;
    }
  }
  touchPhoneBtn.disabled = tPhoneDisabled;
  setHtml(touchPhoneBtn, `📱<small>${tPhoneLabel}</small>`);

  // ---- dossier
  if (dossierOpen) updateDossierContent();

  // ---- minimap
  minimap.render({
    players: [...playerViews.values()].map((pv) => ({
      x: pv.x,
      z: pv.z,
      yaw: pv.yaw,
      color: pv.color,
      self: pv.id === myId,
      jailed: pv.jailed,
    })),
    npcs: [...npcViews.values()].map((n) => ({ id: n.def.id, x: n.x, z: n.z, alive: n.alive })),
    guards: [...guardViews.values()].map((g) => ({ x: g.x, z: g.z, yaw: g.yaw, state: g.state })),
    targetId: c.state === 'active' ? c.targetId : null,
    clues: c.state === 'active' ? c.clues.map((cl) => ({ x: cl.x, z: cl.z, collected: cl.collected })) : [],
    time: clientTime,
  });
}

// ------------------------------------------------------------------ main loop

let lastFrame = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  clientTime += dt;

  updateGame(dt);
  const self = myId ? playerViews.get(myId) ?? null : null;
  view.update(dt, joined && self && !basementActive ? { x: self.x, z: self.z } : null);
  updateLabels();
  updateHud();

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// --------------------------------------------------------------- debug hook

// Debug hook for automated smoke tests and curious players; safe to read-only inspect.
(window as unknown as { __MPC_DEBUG__?: () => unknown }).__MPC_DEBUG__ = () => ({
  joined,
  room: roomCode,
  myId,
  myName: myId ? playerViews.get(myId)?.name ?? null : null,
  agentId: privateState?.agentId ?? null,
  selectedAgentId,
  touch: isTouch,
  self: myId
    ? (() => {
        const s = playerViews.get(myId);
        return s
          ? { x: +s.x.toFixed(2), z: +s.z.toFixed(2), name: s.name, color: s.color, jailed: s.jailed, agentId: s.agentId }
          : null;
      })()
    : null,
  players: [...playerViews.values()].map((p) => ({
    id: p.id,
    name: p.name,
    agentId: p.agentId,
    x: +p.x.toFixed(2),
    z: +p.z.toFixed(2),
    self: p.id === myId,
    jailed: p.jailed,
  })),
  contract: privateState?.contract ?? null,
  cash: privateState?.cash ?? 0,
  heat: privateState?.heat ?? 0,
  chased: privateState?.chased ?? false,
  hasId: privateState?.hasId ?? false,
  lobbyAccess: privateState?.lobbyAccess ?? false,
  phoneStashed: privateState?.phoneStashed ?? false,
  phoneUsed: privateState?.phoneUsed ?? false,
  stashMs: privateState?.stashMs ?? 0,
  jail: privateState?.jail ?? null,
  basement: basementActive,
  lastBark: lastBark?.text ?? null,
  npcsAlive: [...npcViews.values()].filter((n) => n.alive).length,
  guards: [...guardViews.values()].map((g) => ({ id: g.def.id, state: g.state, x: +g.x.toFixed(1), z: +g.z.toFixed(1) })),
  render: { calls: view.renderer.info.render.calls, triangles: view.renderer.info.render.triangles },
  menuHidden: menuEl.classList.contains('hidden'),
  resultOpen,
  dossierOpen,
  hudHidden: hudEl.classList.contains('hidden') || appEl.classList.contains('jailed'),
  jailOpen: !jailOverlay.classList.contains('hidden'),
  touchControlsHidden: touchControls.classList.contains('hidden'),
});
