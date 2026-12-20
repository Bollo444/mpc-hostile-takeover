import './style.css';
import * as THREE from 'three';
import {
  CHECKPOINT_RANGE,
  CLUE_RANGE,
  DETECTION,
  JAIL,
  formatMoney,
  type ContractState,
  type GuardState,
  type JailAction,
  type PhoneDir,
  type PhoneHideStatus,
} from '../shared/contracts';
import {
  AREA_IDS,
  BACK_DOOR,
  BREACH_ENTRIES,
  BREACH_RANGE,
  EXTRACT_CENTER,
  FRONT_DOOR,
  GATE_POS,
  KIOSK_POS,
  LOBBY_GATE_X_MAX,
  LOBBY_GATE_X_MIN,
  LOBBY_GATE_Z,
  areaDef,
  breachEntryNear,
  inExtractionZone,
  movePlayer,
  tileToWorld,
  travelPointNear,
  travelPointsIn,
  type AreaId,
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
import { CAMERA_MODES, GameView, type CameraModeId, type QualityMode } from './game/scene';
import { EdgeIndicators, type IndicatorItem } from './game/indicators';
import { VisionCone } from './game/vision';
import { RimWorld2DRenderer, type RimActor, type RimClue, type RimSceneState } from './game/rim2d';

// ------------------------------------------------------------------ DOM refs

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

const canvas = $<HTMLCanvasElement>('game-canvas');
const rimCanvas = $<HTMLCanvasElement>('rim-canvas');
const rimTooltip = $('rim-tooltip');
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
const objectiveMiniBadge = $('objective-mini-badge');
const objectiveMiniText = $('objective-mini-text');
const objectiveKicker = $('objective-kicker');
const missionChip = $('mission-chip');
const triesChip = $('tries-chip');
const missionBtn = $<HTMLButtonElement>('mission-btn');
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
const areaNameEl = $('area-name');
const copyInviteBtn = $<HTMLButtonElement>('copy-invite-btn');
const cameraCycleBtn = $<HTMLButtonElement>('camera-cycle-btn');
const cameraCycleLabel = $('camera-cycle-label');
const hudToggleBtn = $<HTMLButtonElement>('hud-toggle-btn');
const hudToggleText = $('hud-toggle-text');
const hudToggleIcon = $('hud-toggle-icon');
const cameraOptionsEl = $('camera-options');
const spottedBanner = $('spotted-banner');
const cashAmountEl = $('cash-amount');
const cashMiniText = $('cash-mini-text');
const cashSubEl = $('cash-sub');
const alertCard = $('alert-card');
const alertMiniText = $('alert-mini-text');
const alertLabel = $('alert-label');
const alertPct = $('alert-pct');
const alertFill = $('alert-fill');
const alertSub = $('alert-sub');
const minimapCanvas = $<HTMLCanvasElement>('minimap');
const interactHint = $('interact-hint');
const interactCloseBtn = $<HTMLButtonElement>('interact-close');
const interactText = $('interact-text');
const feedEl = $('feed');

const touchControls = $('touch-controls');
const joystickZone = $('joystick-zone');
const joystickBase = $('joystick-base');
const joystickKnob = $('joystick-knob');
const touchCrouchBtn = $<HTMLButtonElement>('touch-crouch-btn');
const touchSprintBtn = $<HTMLButtonElement>('touch-sprint-btn');
const touchActionBtn = $<HTMLButtonElement>('touch-action-btn');
const touchActionSub = $('touch-action-sub');
const touchLookZone = $('look-zone');
const touchRecenterBtn = $<HTMLButtonElement>('touch-recenter-btn');
const touchTutorial = $('touch-tutorial');
const touchTutorialClose = $<HTMLButtonElement>('touch-tutorial-close');
const edgeIndicatorsRoot = $('edge-indicators');
const settingsOverlay = $('settings-overlay');
const settingsBtn = $<HTMLButtonElement>('settings-btn');
const menuSettingsBtn = $<HTMLButtonElement>('menu-settings-btn');
const settingsCloseBtn = $<HTMLButtonElement>('settings-close-btn');
const setSensitivity = $<HTMLInputElement>('set-sensitivity');
const setSensitivityVal = $<HTMLOutputElement>('set-sensitivity-val');
const setInvert = $<HTMLInputElement>('set-invert');
const setFollow = $<HTMLInputElement>('set-follow');
const setLefty = $<HTMLInputElement>('set-lefty');
const setHudScale = $<HTMLSelectElement>('set-hudscale');
const setQuality = $<HTMLSelectElement>('set-quality');

const jailOverlay = $('jail-overlay');
const jailGuardLine = $('jail-guard-line');
const jailLockup = $('jail-lockup');
const jailLockupCount = $('jail-lockup-count');
const jailCell = $('jail-cell');
const jailCellSub = $('jail-cell-sub');
const jailDuctBtn = $<HTMLButtonElement>('jail-duct-btn');
const jailStealBtn = $<HTMLButtonElement>('jail-steal-btn');
const jailStealLabel = $('jail-steal-label');
const jailStealSub = $('jail-steal-sub');
const jailKeyBtn = $<HTMLButtonElement>('jail-key-btn');
const jailKeyLabel = $('jail-key-label');
const jailKeySub = $('jail-key-sub');
const jailBribeBtn = $<HTMLButtonElement>('jail-bribe-btn');
const jailBribeSub = $('jail-bribe-sub');
const jailGiveupBtn = $<HTMLButtonElement>('jail-giveup-btn');
const jailPhoneBtn = $<HTMLButtonElement>('jail-phone-btn');
const jailPhoneSub = $('jail-phone-sub');
const jailEscaping = $('jail-escaping');
const jailEscapeTitle = $('jail-escape-title');
const jailEscapeFill = $('jail-escape-fill');
const jailEscapeCount = $('jail-escape-count');
const jailEscapeText = $('jail-escape-text');
const jailBark = $('jail-bark');
const jailPhoneHide = $('jail-phone-hide');
const jailPhoneState = $('jail-phone-state');
const jailPattern = $('jail-pattern');
const jailPatternBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.jail-dir-btn'));
const tonyMeter = $('tony-meter');
const tonyMood = $('tony-mood');
const tonyPct = $('tony-pct');
const tonyFill = $('tony-fill');
const tonySub = $('tony-sub');
const jailCheck = $('jail-check');
const jailCheckIcon = $('jail-check-icon');
const jailCheckTitle = $('jail-check-title');
const jailCheckText = $('jail-check-text');
const jailCheckFill = $('jail-check-fill');
const jailCoolBtn = $<HTMLButtonElement>('jail-cool-btn');
const jailShakedown = $('jail-shakedown');
const jailShakedownCount = $('jail-shakedown-count');

const missionOverlay = $('mission-overlay');
const missionCloseBtn = $<HTMLButtonElement>('mission-close-btn');
const missionListEl = $('mission-list');

const dossierOverlay = $('dossier-overlay');
const dossierCloseBtn = $<HTMLButtonElement>('dossier-close-btn');
const dossierTitle = $('dossier-title');
const dossierAgentSwatch = $('dossier-agent-swatch');
const dossierAgentRole = $('dossier-agent-role');
const dossierAgentBackstory = $('dossier-agent-backstory');
const dossierAgentMotive = $('dossier-agent-motive');
const dossierTargetBody = $('dossier-target-body');

const resultOverlay = $('result-overlay');
const resultKicker = $('result-kicker');
const resultTitlePrefix = $('result-title-prefix');
const resultReason = $('result-reason');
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
const toastCloseBtn = $<HTMLButtonElement>('toast-close');
const muteFab = $<HTMLButtonElement>('mute-btn');
const panelToggleBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-panel-toggle]'));
const rimClock = $('rim-clock');
const rimColonistBar = $('rim-colonist-bar');
const rimCommandBar = $('rim-command-bar');
const rimAlertsCard = $('rim-alerts-card');
const rimAlertList = $('rim-alert-list');
const rimInspectCard = $('rim-inspect-card');
const rimPortrait = $<HTMLCanvasElement>('rim-portrait');
const rimInspectFaction = $('rim-inspect-faction');
const rimInspectName = $('rim-inspect-name');
const rimInspectRole = $('rim-inspect-role');
const rimInspectStatus = $('rim-inspect-status');
const rimInspectDetail = $('rim-inspect-detail');
const rimBar1Label = $('rim-bar1-label');
const rimBar1Fill = $('rim-bar1-fill');
const rimBar1Val = $('rim-bar1-val');
const rimBar2Label = $('rim-bar2-label');
const rimBar2Fill = $('rim-bar2-fill');
const rimBar2Val = $('rim-bar2-val');
const rimCmdMissions = $<HTMLButtonElement>('rim-cmd-missions');
const rimCmdDossier = $<HTMLButtonElement>('rim-cmd-dossier');
const rimCmdRecenter = $<HTMLButtonElement>('rim-cmd-recenter');
const rimCmdSettings = $<HTMLButtonElement>('rim-cmd-settings');
const setRenderer = $<HTMLSelectElement>('set-renderer');

// ------------------------------------------------------------------ engines

const view = new GameView(canvas);
const rim = new RimWorld2DRenderer(rimCanvas);
const labels = new LabelLayer(labelsRoot);
const minimap = new Minimap(minimapCanvas);
const audio = new AudioEngine();
const edgeIndicators = new EdgeIndicators(edgeIndicatorsRoot);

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
  area: AreaId;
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
  contractState: ContractState;
  selfMoving: boolean;
  animCrouch: boolean;
}

interface NpcView {
  def: NpcDef;
  area: AreaId;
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
  area: AreaId;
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
  area: AreaId;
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
let currentArea: AreaId = 'ground';
let resultOpen = false;
let resultFailed = false;
let openedResultSeq = 0;
let missionBoardOpen = false;
let dossierOpen = false;
let basementActive = false;
let basementFocus: { x: number; z: number; yaw: number } | null = null;
let hadLobbyAccess = false;
let clientTime = 0;
let playerSeed = 0;
let inputAcc = 0;
let menuHideTimer = 0;
let toastTimer = 0;
let hintDismissedSig = '';
let lastHintSig = '';
const dismissedCards = new Set<string>();
const HUD_AUTO_MINIMIZE_MS = 8500;
const HUD_AUTO_MINIMIZE_TOUCH_MS = 6500;
type HudAutoPanelId = 'objective' | 'alert' | 'cash' | 'minimap' | 'inspect' | 'rim-alerts';
const HUD_AUTO_CARDS: readonly HudAutoPanelId[] = ['objective', 'alert', 'cash', 'minimap', 'inspect', 'rim-alerts'];
const HUD_AUTO_CARD_IDS: Record<HudAutoPanelId, string> = {
  objective: 'objective-card',
  alert: 'alert-card',
  cash: 'cash-card',
  minimap: 'minimap-panel',
  inspect: 'rim-inspect-card',
  'rim-alerts': 'rim-alerts-card',
};
const HUD_AUTO_MINIMIZED = new Set<HudAutoPanelId>();
const HUD_AUTO_OPENED = new Set<HudAutoPanelId>();
let hudLastActivityAt = typeof performance !== 'undefined' ? performance.now() : 0;

function hudAutoPanelFromElement(el: Element | null): HudAutoPanelId | null {
  if (!el) return null;
  const toggle = el.closest<HTMLElement>('[data-panel-toggle]');
  if (toggle) {
    const id = toggle.dataset.panelToggle as HudAutoPanelId | undefined;
    if (id && HUD_AUTO_CARDS.includes(id)) return id;
  }
  const close = el.closest<HTMLButtonElement>('[data-card-close]');
  if (close) {
    const raw = close.dataset.cardClose ?? '';
    if (HUD_AUTO_CARDS.includes(raw as HudAutoPanelId)) return raw as HudAutoPanelId;
  }
  const card = el.closest<HTMLElement>('.hud-card');
  const cardId = card?.id;
  if (!cardId) return null;
  return HUD_AUTO_CARDS.find((panel) => HUD_AUTO_CARD_IDS[panel] === cardId) ?? null;
}

function markHudActivity(panel: HudAutoPanelId | null = null): void {
  hudLastActivityAt = performance.now();
  if (panel && !HUD_AUTO_MINIMIZED.has(panel)) HUD_AUTO_OPENED.add(panel);
}

let selectedAgentId = 'mango';
let lastBark: { text: string; guardId: string; until: number } | null = null;
let lastEscapeAction: JailAction | null = null;
let basementGuardYaw = 0;
const keys = new Set<string>();

type HudPanelId = 'objective' | 'alert' | 'cash' | 'minimap';
const HUD_PANELS: readonly HudPanelId[] = ['objective', 'alert', 'cash', 'minimap'];
const HUD_PANEL_CARDS: Record<HudPanelId, string> = {
  objective: 'objective-card',
  alert: 'alert-card',
  cash: 'cash-card',
  minimap: 'minimap-panel',
};
const panelCollapsed: Record<HudPanelId, boolean> = { objective: false, alert: false, cash: false, minimap: false };
let hudMinimal = false;
let cameraModeId: CameraModeId = 'chase';
const menuCameraBtns: HTMLButtonElement[] = [];
let selectedRimKey: string | null = null;
let hoverRimKey: string | null = null;
let rimPointerX = 0;
let rimPointerY = 0;

const ZERO_INPUT: ClientInput = { dx: 0, dz: 0, crouch: false, sprint: false };

/** Switch the 3D world + minimap to an area without teleporting the local agent. */
function setCurrentArea(area: AreaId, resetFollow = true): void {
  const changed = currentArea !== area;
  currentArea = area;
  view.setArea(area);
  setText(areaNameEl, areaDef(area).name.toUpperCase());
  if (changed && resetFollow) {
    moveBasis.active = false;
    keys.clear();
    const s = myId ? playerViews.get(myId) : null;
    view.resetFollow(isRimMode() ? Math.PI : (s?.tyaw ?? Math.PI));
  }
}

/** Movement is camera-relative, with the view yaw locked while a movement gesture is held. */
const moveBasis = { active: false, yaw: Math.PI, keySig: '' };

// ------------------------------------------------------------- touch state

const joy = { x: 0, y: 0 };
let joyPointer: number | null = null;
let joyCenter = { x: 0, y: 0 };
let touchCrouch = false;
let touchSprint = false;
let joyEngaged = false;
const lookPointers = new Map<number, { x: number; y: number }>();
let lookPrevDist = 0;
let lookStartAt = 0;
let lookStartX = 0;
let lookStartY = 0;
let lookMoved = 0;
let lastLookTapAt = -1e9;
let lastLookTapX = 0;
let lastLookTapY = 0;
let tutorialTimer = 0;
let minimapLastAt = 0;

/** Apply a deadzone + gentle response curve so thumb jitter near the stick centre does not twitch movement. */
function stickCurve(x: number, y: number): { x: number; y: number } {
  const len = Math.hypot(x, y);
  if (!joyEngaged && len < 0.13) return { x: 0, y: 0 };
  if (joyEngaged && len < 0.07) {
    joyEngaged = false;
    return { x: 0, y: 0 };
  }
  joyEngaged = true;
  const remapped = Math.min(1, Math.max(0, (len - 0.13) / 0.87));
  const curved = Math.pow(remapped, 1.22);
  if (len < 1e-5) return { x: 0, y: 0 };
  const scale = curved / len;
  return { x: x * scale, y: y * scale };
}

function movementInputHeld(): boolean {
  if (Math.hypot(joy.x, joy.y) > 0.1) return true;
  return (
    keys.has('KeyW') ||
    keys.has('ArrowUp') ||
    keys.has('KeyS') ||
    keys.has('ArrowDown') ||
    keys.has('KeyA') ||
    keys.has('ArrowLeft') ||
    keys.has('KeyD') ||
    keys.has('ArrowRight')
  );
}

/** Send a stop immediately on release so slow frames cannot leave the server applying stale movement input. */
function flushStopInput(): void {
  if (!joined || basementActive || resultOpen || dossierOpen || missionBoardOpen) return;
  if (movementInputHeld()) return;
  moveBasis.active = false;
  inputAcc = 0;
  sendMessage({ type: 'input', input: ZERO_INPUT });
}

function resetJoystick(): void {
  joyPointer = null;
  joy.x = 0;
  joy.y = 0;
  joyEngaged = false;
  moveBasis.active = false;
  joystickKnob.style.transform = 'translate(0px, 0px)';
  joystickBase.classList.remove('active');
  joystickBase.style.left = '';
  joystickBase.style.top = '';
  joystickBase.style.bottom = '';
  flushStopInput();
}

/** Immediate button activation on pointerdown, with a click fallback for keyboard activation. */
function bindPress(btn: HTMLButtonElement, handler: () => void): void {
  let lastPointerAt = -1e9;
  btn.addEventListener('pointerdown', (e) => {
    if (btn.disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    lastPointerAt = performance.now();
    handler();
  });
  btn.addEventListener('click', (e) => {
    if (btn.disabled) return;
    if (performance.now() - lastPointerAt < 800) {
      e.preventDefault();
      return;
    }
    lastPointerAt = -1e9;
    handler();
  });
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

function gameplayInputBlocked(): boolean {
  return !joined || basementActive || resultOpen || dossierOpen || missionBoardOpen || settingsOpen;
}

joystickZone.addEventListener('pointerdown', (e) => {
  if (gameplayInputBlocked()) return;
  if (joyPointer !== null) return; // keep the first finger steering; other fingers hit action buttons
  e.preventDefault();
  e.stopPropagation();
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
  sendLiveInput();
});

joystickZone.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joyPointer) return;
  e.preventDefault();
  updateJoystickFromPointer(e);
  sendLiveInput();
});

const endJoystick = (e: PointerEvent): void => {
  if (e.pointerId !== joyPointer) return;
  resetJoystick();
};
joystickZone.addEventListener('pointerup', endJoystick);
joystickZone.addEventListener('pointercancel', endJoystick);
joystickZone.addEventListener('lostpointercapture', endJoystick);

// ---- right-side touch look: drag to orbit, pinch to zoom, double-tap to recenter.
touchLookZone.addEventListener('pointerdown', (e) => {
  if (gameplayInputBlocked()) return;
  e.preventDefault();
  e.stopPropagation();
  try {
    touchLookZone.setPointerCapture(e.pointerId);
  } catch {
    // pointer capture is best-effort
  }
  lookPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (lookPointers.size === 1) {
    lookStartAt = performance.now();
    lookStartX = e.clientX;
    lookStartY = e.clientY;
    lookMoved = 0;
  } else if (lookPointers.size === 2) {
    const [a, b] = [...lookPointers.values()];
    lookPrevDist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
  }
});

touchLookZone.addEventListener('pointermove', (e) => {
  const prev = lookPointers.get(e.pointerId);
  if (!prev) return;
  e.preventDefault();
  lookPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (lookPointers.size >= 2) {
    const [a, b] = [...lookPointers.values()];
    const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
    if (lookPrevDist > 2 && dist > 2) {
      view.zoomByScale(dist / lookPrevDist);
    }
    lookPrevDist = dist;
    lookMoved += 999;
    return;
  }
  const dx = e.clientX - prev.x;
  const dy = e.clientY - prev.y;
  lookMoved += Math.hypot(dx, dy);
  if (isRimMode()) rim.panBy(dx, dy);
  view.orbitBy(dx, dy);
});

const endLook = (e: PointerEvent): void => {
  const prev = lookPointers.get(e.pointerId);
  if (!prev) return;
  const wasSingle = lookPointers.size === 1;
  lookPointers.delete(e.pointerId);
  lookPrevDist = 0;
  if (!wasSingle) return;
  const now = performance.now();
  const isTap = now - lookStartAt < 300 && lookMoved < 12 && e.pointerType !== 'mouse';
  if (!isTap) return;
  if (now - lastLookTapAt < 380 && Math.hypot(e.clientX - lastLookTapX, e.clientY - lastLookTapY) < 60) {
    lastLookTapAt = -1e9;
    recenterCamera(true);
  } else {
    lastLookTapAt = now;
    lastLookTapX = e.clientX;
    lastLookTapY = e.clientY;
    if (isRimMode() && joined) {
      const hit = rim.pickActor(e.clientX, e.clientY);
      if (hit) selectRimActor(hit);
      else selectRimActor(myId ? `p:${myId}` : null);
    }
  }
};
touchLookZone.addEventListener('pointerup', endLook);
touchLookZone.addEventListener('pointercancel', endLook);
touchLookZone.addEventListener('lostpointercapture', endLook);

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
const tonyKeyRing = new THREE.Group();
{
  const keyMat = new THREE.MeshBasicMaterial({ color: '#ffcc33', toneMapped: false });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.024, 6, 14), keyMat);
  ring.position.set(0.38, 0.93, 0.15);
  ring.rotation.y = Math.PI / 2;
  tonyKeyRing.add(ring);
  for (let i = 0; i < 3; i++) {
    const key = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.17, 0.03), keyMat);
    key.position.set(0.385 + i * 0.012, 0.8, 0.1 + i * 0.055);
    key.rotation.z = (i - 1) * 0.14;
    tonyKeyRing.add(key);
  }
}
basementGuardRig.root.add(tonyKeyRing);
view.scene.add(basementGuardRig.root);
view.syncOutlines(basementGuardRig.root);

function createClueMarker(x: number, z: number, area: AreaId): ClueMarkerView {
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
  return { group, crystal, ring, beam, collected: false, area, x, z };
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
        m = createClueMarker(c.x, c.z, c.area);
        clueMarkers.set(c.id, m);
      }
      m.area = c.area;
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
    view.syncOutlines(rig.root);
    npcViews.set(def.id, {
      def,
      area: def.area,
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
    view.syncOutlines(rig.root);
    const cone = new VisionCone(view.scene);
    cone.update(home.x, home.z, homeYaw, 'patrol', 1);
    guardViews.set(def.id, {
      def,
      area: def.area,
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
    n.rig.root.visible = n.area === currentArea;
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
    g.rig.root.visible = g.area === currentArea;
    g.cone.mesh.visible = g.area === currentArea;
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

function sendAction(kind: ActionKind, direction?: PhoneDir): void {
  audio.unlock();
  if (direction) sendMessage({ type: 'action', kind, direction });
  else sendMessage({ type: 'action', kind });
}

function ensurePlayerView(snap: PlayerSnapshot): PlayerView {
  let pv = playerViews.get(snap.id);
  if (!pv) {
    const rig = createPlayerRig(snap.color, playerSeed++, snap.agentId);
    rig.root.position.set(snap.x, 0, snap.z);
    rig.root.rotation.y = snap.yaw;
    view.scene.add(rig.root);
    view.syncOutlines(rig.root);
    pv = {
      id: snap.id,
      name: snap.name,
      agentId: snap.agentId,
      color: snap.color,
      area: snap.area,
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
  pv.area = snap.area;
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
    lookPointers.clear();
    lookPrevDist = 0;
    keys.clear();
    touchCrouch = false;
    touchSprint = false;
    syncTouchToggles();
    closeDossier();
    basementGuardYaw = view.basement.guardAnchor.yaw - 0.95;
    moveBasis.active = false;
    view.resetFollow(0);
  } else {
    view.basement.setDoorOpenness(0);
    basementFocus = null;
    const s = myId ? playerViews.get(myId) : null;
    if (s) {
      s.rig.root.scale.setScalar(0.88);
      s.rig.root.visible = true;
    }
    view.resetFollow(isRimMode() ? Math.PI : (s ? s.tyaw : Math.PI));
  }
}

function toastIconFor(text: string): string {
  if (/ID printed|badge|turnstile/i.test(text)) return '🪪';
  if (/clue|target identified/i.test(text)) return '🔎';
  if (/burner|phone|fixer/i.test(text)) return '📱';
  if (/key|lifted|swat|lockup/i.test(text)) return '🗝️';
  if (/holding cell|locked in|cell door|duct|cell/i.test(text)) return '🚓';
  if (/contract closed|contract for/i.test(text)) return '💰';
  if (/loose window|service vent|wriggled|crawled/i.test(text)) return '🪟';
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
  openedResultSeq = 0;
  resultOpen = false;
  resultFailed = false;
  missionBoardOpen = false;
  missionListEl.dataset.sig = '';
  resultOverlay.classList.remove('failed');
  dossierOpen = false;
  inputAcc = 0;
  hadLobbyAccess = false;
  lastBark = null;
  lastEscapeAction = null;
  barkLabels.clear();
  selectedAgentId = msg.agentId;
  dismissedCards.clear();
  HUD_AUTO_MINIMIZED.clear();
  HUD_AUTO_OPENED.clear();
  applyAllHudAutoUi();
  syncCardDismissals();
  hintDismissedSig = '';
  lastHintSig = '';
  markHudActivity();
  selectedRimKey = `p:${msg.id}`;
  hoverRimKey = null;
  rim.recenter();
  renderAgentSelection();

  for (const pv of playerViews.values()) view.scene.remove(pv.rig.root);
  playerViews.clear();
  clearClueMarkers();
  setBasementVisual(false);
  setCurrentArea(msg.spawn.area, false);

  for (const snap of msg.players) {
    const pv = ensurePlayerView(snap);
    if (snap.id === msg.id) {
      pv.area = msg.spawn.area;
      pv.x = msg.spawn.x;
      pv.z = msg.spawn.z;
      pv.yaw = Math.PI;
      pv.tx = msg.spawn.x;
      pv.tz = msg.spawn.z;
      pv.tyaw = Math.PI;
      pv.rig.root.position.set(msg.spawn.x, 0, msg.spawn.z);
      pv.rig.root.rotation.y = Math.PI;
      pv.rig.root.scale.setScalar(0.88);
    }
  }
  if (!playerViews.has(msg.id)) {
    const pv = ensurePlayerView({
      id: msg.id,
      name: msg.name,
      agentId: msg.agentId,
      color: msg.color,
      area: msg.spawn.area,
      x: msg.spawn.x,
      z: msg.spawn.z,
      yaw: Math.PI,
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
  missionOverlay.classList.add('hidden');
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
  view.resetFollow(Math.PI);
  moveBasis.active = false;
  audio.startMusic();
  audio.play('join');
  clockInBtn.blur();
  keys.clear();
  resetJoystick();
  lookPointers.clear();
  lookPrevDist = 0;
  touchCrouch = false;
  touchSprint = false;
  syncTouchToggles();
  updateMuteUi();
  view.syncOutlines();
  touchTutorial.classList.add('hidden');
  window.setTimeout(() => {
    if (joined) maybeShowTouchTutorial();
  }, 750);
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
  const areaChanged = you.area !== currentArea;
  if (areaChanged) {
    setCurrentArea(you.area, false);
    keys.clear();
    resetJoystick();
    if (me) {
      me.x = me.tx;
      me.z = me.tz;
      me.yaw = me.tyaw;
    }
    view.resetFollow(isRimMode() ? Math.PI : (me?.tyaw ?? Math.PI));
  }
  if (me) {
    const err = Math.hypot(me.x - me.tx, me.z - me.tz);
    if (err > 3.5 || jailedNow || areaChanged) {
      me.x = me.tx;
      me.z = me.tz;
      me.yaw = me.tyaw;
    }
  }

  for (const snap of msg.npcs) {
    const n = npcViews.get(snap.id);
    if (!n) continue;
    const wasAlive = n.alive;
    n.area = snap.area;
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
    g.area = snap.area;
    g.tx = snap.x;
    g.tz = snap.z;
    g.tyaw = snap.yaw;
    g.state = snap.state;
  }

  agentCountEl.textContent = String(msg.players.length);
  privateState = you;
  if (missionBoardOpen) renderMissionBoard();
  if (jailedNow !== basementActive) setBasementVisual(jailedNow);
  if (you.lobbyAccess && !hadLobbyAccess && currentArea === 'ground') view.world.openGate(3.8);
  hadLobbyAccess = you.lobbyAccess;
  syncClueMarkers(you.contract);

  if (you.notice && you.noticeSeq > lastNoticeSeq) {
    lastNoticeSeq = you.noticeSeq;
    const notice = you.notice;
    showToast(notice, toastIconFor(notice), notice.length > 80 ? 5200 : 3800);
    if (/Contractor ID printed/i.test(notice)) audio.play('print');
    else if (/Badge accepted/i.test(notice)) audio.play('scan');
    else if (/Wrong move|confiscat|Too slow|swatted|no key|spent|caught you|heard the racket|made you back off|shook down|staring right at you|tearing the cell apart|act natural first/i.test(notice)) audio.play('deny');
    else if (/Clue \d|Target identified/i.test(notice)) audio.play('clue');
    else if (/Burner tucked|tucked away/i.test(notice)) audio.play('stash');
    else if (/Key lifted/i.test(notice)) audio.play('unlock');
    else if (/play it cool/i.test(notice)) audio.play('click');
    else audio.play('notice');
  }
  if (you.result && you.result.seq > lastResultSeq) {
    lastResultSeq = you.result.seq;
    // A failed mission stays behind the jailbreak overlay; show it once the cell is behind you.
    if (!(you.result.failed && jailedNow)) openResult(you.result);
  } else if (!you.result && resultOpen) {
    closeResult();
  } else if (you.result && you.result.failed && !jailedNow && !resultOpen && you.result.seq > openedResultSeq) {
    openResult(you.result);
  }
}

function handleEvent(ev: GameEvent): void {
  if (ev.type !== 'event') return;
  switch (ev.kind) {
    case 'eliminate': {
      const def = npcDefById(ev.npcId);
      const name = def?.name ?? 'A coworker';
      const mine = ev.byId === myId;
      if (ev.area === currentArea) {
        view.fx.eliminate(ev.x, ev.z, mine);
        rim.effectEliminate(ev.x, ev.z, mine);
      }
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
      if (ev.area === currentArea) {
        view.fx.caught(ev.x, ev.z);
        rim.effectCaught(ev.x, ev.z);
      }
      if (mine) {
        audio.play('caught');
        view.addShake(ev.mode === 'arrested' ? 0.55 : 0.3);
        keys.clear();
        resetJoystick();
        if (ev.mode === 'arrested') {
          pushFeed('🚨', 'Last try used — security called <b>911</b>! Break out of Holding Cell B-2 to escape.', 'alarm');
        } else {
          const triesWord = ev.triesLeft === 1 ? 'try' : 'tries';
          pushFeed('🚓', `Caught! Restarted at the lobby with no ID — <b>${ev.triesLeft} ${triesWord}</b> left before 911.`, 'alarm');
        }
      } else if (ev.mode === 'arrested') {
        pushFeed('🚨', `Security called 911 on <b>${escapeHtml(ev.name)}</b> — their mission is blown.`, 'alarm');
      } else {
        const triesWord = ev.triesLeft === 1 ? 'try' : 'tries';
        pushFeed('🚓', `<b>${escapeHtml(ev.name)}</b> got caught and restarted at the lobby (${ev.triesLeft} ${triesWord} left).`, 'alarm');
      }
      break;
    }
    case 'escape': {
      const mine = ev.playerId === myId;
      const methodName =
        ev.method === 'duct'
          ? 'duct'
          : ev.method === 'key'
            ? 'stolen keys'
            : ev.method === 'bribe'
              ? 'Big Tony bribe'
              : 'burner phone';
      if (mine) {
        audio.play('escape');
        lastEscapeAction = null;
        moveBasis.active = false;
        pushFeed('🪤', `You broke out using the <b>${methodName}</b>. Pick a new mission from the board.`, 'success');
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
      if (basementActive || (self && g && self.area === g.area && Math.hypot(self.x - g.x, self.z - g.z) < 14)) audio.play('bark');
      break;
    }
    case 'contract': {
      const mine = ev.playerId === myId;
      const pv = playerViews.get(ev.playerId);
      const x = pv?.x ?? EXTRACT_CENTER.x;
      const z = pv?.z ?? EXTRACT_CENTER.z;
      if (!pv || pv.area === currentArea) {
        view.fx.contract(x, z, formatMoney(ev.payout.total));
        rim.effectContract(x, z, formatMoney(ev.payout.total));
      }
      pushFeed('💰', `<b>${escapeHtml(ev.name)}</b> closed a <b>${formatMoney(ev.payout.total)}</b> contract on ${escapeHtml(ev.targetName)}.`, 'success');
      if (!mine) {
        audio.play('notice');
        view.addShake(0.08);
      }
      break;
    }
    case 'breach': {
      const mine = ev.playerId === myId;
      pushFeed('🪟', `<b>${escapeHtml(ev.name)}</b> slipped in through the <b>${escapeHtml(ev.label)}</b> (${ev.method === 'vent' ? 'service vent' : 'loose window'}).`, mine ? 'success' : '');
      if (!mine) audio.play('notice');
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
  selectedRimKey = null;
  hoverRimKey = null;
  dismissedCards.clear();
  HUD_AUTO_MINIMIZED.clear();
  HUD_AUTO_OPENED.clear();
  applyAllHudAutoUi();
  syncCardDismissals();
  hintDismissedSig = '';
  lastHintSig = '';
  rimTooltip.classList.add('hidden');
  rim.recenter();
  resultOpen = false;
  resultFailed = false;
  openedResultSeq = 0;
  missionBoardOpen = false;
  dossierOpen = false;
  lastState = null;
  privateState = null;
  lastBark = null;
  lastEscapeAction = null;
  barkLabels.clear();
  keys.clear();
  resetJoystick();
  lookPointers.clear();
  lookPrevDist = 0;
  touchCrouch = false;
  touchSprint = false;
  syncTouchToggles();
  hideTouchTutorial(false);
  closeSettings();
  edgeIndicators.clear();
  window.clearTimeout(menuHideTimer);
  setBasementVisual(false);
  menuEl.classList.remove('hidden', 'closing');
  hudEl.classList.add('hidden');
  muteFab.classList.add('hidden');
  resultOverlay.classList.add('hidden');
  resultOverlay.classList.remove('failed');
  missionOverlay.classList.add('hidden');
  missionListEl.dataset.sig = '';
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
  setCurrentArea('ground', false);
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

function dismissToast(): void {
  window.clearTimeout(toastTimer);
  toastEl.style.animation = '';
  toastEl.classList.add('toast-minimized');
  toastEl.classList.add('hidden');
}

function showToast(text: string, icon = '📋', _ms = 3800): void {
  // Notifications stay available to re-read and minimize automatically after the HUD idle pause.
  window.clearTimeout(toastTimer);
  toastIcon.textContent = icon;
  toastText.textContent = text;
  toastEl.classList.remove('hidden', 'toast-minimized');
  toastEl.style.animation = 'none';
  void toastEl.offsetWidth;
  toastEl.style.animation = '';
  markHudActivity();
}

function expireToast(): void {
  if (toastEl.classList.contains('hidden') || toastEl.classList.contains('toast-minimized')) return;
  toastEl.classList.add('toast-minimized');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.add('hidden'), 340);
}

function pushFeed(icon: string, html: string, cls: string): void {
  const item = document.createElement('div');
  item.className = `feed-item ${cls}`.trim();
  item.innerHTML = `<span class="feed-ico">${icon}</span><span>${html}</span><button class="feed-close" type="button" aria-label="Dismiss update" title="Dismiss update">×</button>`;
  item.querySelector<HTMLButtonElement>('.feed-close')?.addEventListener('click', () => item.remove());
  feedEl.appendChild(item);
  while (feedEl.children.length > 4) feedEl.firstElementChild?.remove();
  markHudActivity();
}

function updateMuteUi(): void {
  const muted = audio.isMuted;
  menuMuteBtn.textContent = muted ? 'SOUND: OFF' : 'SOUND: ON';
  muteFab.textContent = muted ? '✕' : '♪';
  muteFab.classList.toggle('muted', muted);
  muteFab.title = muted ? 'Unmute sound' : 'Mute sound';
}

// ------------------------------------------------------- camera + HUD prefs

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore storage failures
  }
}

// --------------------------------------------------------------- settings

type RendererMode = 'rim' | 'classic';

interface GameSettings {
  sensitivity: number;
  invertY: boolean;
  autoFollow: boolean;
  leftHanded: boolean;
  hudScale: number;
  quality: QualityMode;
  renderer: RendererMode;
}

function clampNumber(value: number, lo: number, hi: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(lo, Math.min(hi, value));
}

function loadSettings(): GameSettings {
  const rawQuality = readStored('mpc-set-quality');
  const quality: QualityMode = rawQuality === 'high' || rawQuality === 'low' || rawQuality === 'auto' ? rawQuality : 'auto';
  const renderer: RendererMode = readStored('mpc-set-renderer') === 'classic' ? 'classic' : 'rim';
  return {
    sensitivity: clampNumber(Number.parseFloat(readStored('mpc-set-sensitivity') ?? '1'), 0.4, 2, 1),
    invertY: readStored('mpc-set-invert') === '1',
    autoFollow: readStored('mpc-set-follow') === '1',
    leftHanded: readStored('mpc-set-lefty') === '1',
    hudScale: clampNumber(Number.parseFloat(readStored('mpc-set-hudscale') ?? '1'), 0.85, 1.15, 1),
    quality,
    renderer,
  };
}

const settings: GameSettings = loadSettings();
let settingsOpen = false;

function syncSettingsUi(): void {
  setSensitivity.value = settings.sensitivity.toFixed(2);
  setSensitivityVal.textContent = `${settings.sensitivity.toFixed(2)}×`;
  setInvert.checked = settings.invertY;
  setFollow.checked = settings.autoFollow;
  setLefty.checked = settings.leftHanded;
  setHudScale.value = String(settings.hudScale);
  setQuality.value = settings.quality;
  setRenderer.value = settings.renderer;
}

function isRimMode(): boolean {
  return settings.renderer !== 'classic';
}

function syncRendererUi(): void {
  const rimOn = isRimMode();
  appEl.classList.toggle('rim-2d', rimOn);
  rimCanvas.classList.toggle('hidden', !rimOn);
  view.setRenderEnabled(!rimOn);
  rimTooltip.classList.add('hidden');
  hoverRimKey = null;
  if (rimOn) rim.resize();
}

function applySettings(): void {
  view.setLookSensitivity(settings.sensitivity);
  view.setInvertY(settings.invertY);
  view.setAutoFollow(settings.autoFollow);
  appEl.classList.toggle('left-handed', settings.leftHanded);
  appEl.style.setProperty('--hud-zoom', String(settings.hudScale));
  view.setQualityMode(settings.quality);
  syncRendererUi();
  resetFpsGovernor();
  syncSettingsUi();
}

function openSettings(): void {
  if (settingsOpen) return;
  settingsOpen = true;
  keys.clear();
  resetJoystick();
  lookPointers.clear();
  settingsOverlay.classList.remove('hidden');
  syncSettingsUi();
  audio.unlock();
  audio.play('click');
}

function closeSettings(): void {
  if (!settingsOpen) return;
  settingsOpen = false;
  settingsOverlay.classList.add('hidden');
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

function recenterCamera(announce = false): void {
  const self = myId ? playerViews.get(myId) : null;
  view.recenter(isRimMode() ? Math.PI : (self?.yaw ?? view.cameraYaw));
  rim.recenter();
  if (announce) showToast(isRimMode() ? 'Camera recentered on your agent.' : 'Camera recentered behind you.', '🎯', 1400);
}

function hideTouchTutorial(persist = true): void {
  touchTutorial.classList.add('hidden');
  window.clearTimeout(tutorialTimer);
  if (persist) writeStored('mpc-touch-tutorial-seen', '1');
}

function maybeShowTouchTutorial(): void {
  if (!isTouch || settingsOpen) return;
  if (readStored('mpc-touch-tutorial-seen') === '1') return;
  touchTutorial.classList.remove('hidden');
  window.clearTimeout(tutorialTimer);
  tutorialTimer = window.setTimeout(() => hideTouchTutorial(true), 9000);
}


function setCameraMode(id: CameraModeId, persist = true, announce = false): void {
  const def = CAMERA_MODES.find((mode) => mode.id === id);
  if (!def) return;
  cameraModeId = def.id;
  view.setCameraMode(def.id);
  setText(cameraCycleLabel, def.shortLabel);
  cameraCycleBtn.title = `Camera view: ${def.label} (C)`;
  cameraCycleBtn.setAttribute('aria-label', `Camera view: ${def.label}. Switch camera view`);
  for (const btn of menuCameraBtns) {
    const on = btn.dataset.camera === def.id;
    btn.classList.toggle('selected', on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  }
  if (persist) writeStored('mpc-camera-view', def.id);
  if (announce && joined) showToast(`Camera view: ${def.label} — ${def.hint}.`, '📷', 1900);
}

function cycleCameraMode(): void {
  const index = CAMERA_MODES.findIndex((mode) => mode.id === cameraModeId);
  const next = CAMERA_MODES[(index + 1) % CAMERA_MODES.length]!;
  setCameraMode(next.id, true, true);
}

function buildCameraOptions(): void {
  cameraOptionsEl.innerHTML = '';
  menuCameraBtns.length = 0;
  for (const mode of CAMERA_MODES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'camera-opt';
    btn.dataset.camera = mode.id;
    btn.setAttribute('role', 'radio');
    btn.innerHTML = `<b>${mode.label}</b><small>${mode.hint}</small>`;
    btn.addEventListener('click', () => {
      audio.unlock();
      audio.play('click');
      setCameraMode(mode.id, true, false);
    });
    cameraOptionsEl.appendChild(btn);
    menuCameraBtns.push(btn);
  }
  setCameraMode(cameraModeId, false, false);
}

function applyPanelUi(id: HudPanelId): void {
  const card = $(HUD_PANEL_CARDS[id]);
  const collapsed = panelCollapsed[id];
  card.classList.toggle('collapsed', collapsed);
  const btn = panelToggleBtns.find((item) => item.dataset.panelToggle === id);
  if (!btn) return;
  btn.textContent = collapsed ? '▸' : '▾';
  btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  const name = id === 'alert' ? 'security' : id === 'minimap' ? 'minimap' : id;
  const label = `${collapsed ? 'Expand' : 'Collapse'} ${name} panel`;
  btn.setAttribute('aria-label', label);
  btn.title = label;
}

function setPanelCollapsed(id: HudPanelId, collapsed: boolean, remember = true): void {
  panelCollapsed[id] = collapsed;
  if (remember) writeStored(`mpc-hud-${id}`, collapsed ? '1' : '0');
  applyPanelUi(id);
  if (!collapsed) {
    HUD_AUTO_MINIMIZED.delete(id);
    HUD_AUTO_OPENED.add(id);
    markHudActivity(id);
  }
}

function applyHudMinimalUi(): void {
  appEl.classList.toggle('hud-minimal', hudMinimal);
  hudToggleBtn.setAttribute('aria-pressed', hudMinimal ? 'true' : 'false');
  const autoMinimized = !hudMinimal && HUD_AUTO_MINIMIZED.size > 0;
  setText(hudToggleText, hudMinimal ? 'SHOW HUD' : autoMinimized ? 'SHOW HUD' : 'HIDE HUD');
  hudToggleIcon.textContent = hudMinimal || autoMinimized ? '▴' : '▾';
  const title = hudMinimal
    ? 'Show HUD panels (H)'
    : autoMinimized
      ? 'Reopen minimized HUD panels (H)'
      : 'Collapse HUD panels (H)';
  hudToggleBtn.title = title;
  hudToggleBtn.setAttribute('aria-label', title);
}

function applyAllHudAutoUi(): void {
  for (const panel of HUD_AUTO_CARDS) {
    const card = $(HUD_AUTO_CARD_IDS[panel]);
    const minimized = HUD_AUTO_MINIMIZED.has(panel);
    const opened = HUD_AUTO_OPENED.has(panel);
    card.classList.toggle('hud-auto-minimized', minimized);
    card.classList.toggle('hud-auto-opened', opened);
    if (minimized) card.dataset.autoMinimized = 'true';
    else delete card.dataset.autoMinimized;
    if (opened) card.dataset.autoOpened = 'true';
    else delete card.dataset.autoOpened;
  }
  appEl.classList.toggle('hud-auto-minimized', HUD_AUTO_MINIMIZED.size > 0);
}

function minimizeHudPanels(): void {
  for (const panel of HUD_AUTO_CARDS) {
    if (dismissedCards.has(panel)) continue;
    HUD_AUTO_MINIMIZED.add(panel);
    HUD_AUTO_OPENED.delete(panel);
  }
  for (const id of HUD_PANELS) {
    if (HUD_AUTO_MINIMIZED.has(id) || dismissedCards.has(id)) setPanelCollapsed(id, true, false);
  }
  expireToast();
  for (const item of Array.from(feedEl.querySelectorAll<HTMLElement>('.feed-item'))) item.classList.add('feed-minimized');
  interactHint.classList.add('hint-minimized');
  appEl.classList.add('hud-auto-minimized');
  applyAllHudAutoUi();
  applyHudMinimalUi();
}

function autoMinimizeTick(now: number): void {
  if (!joined || hudMinimal || settingsOpen || resultOpen || dossierOpen || missionBoardOpen || basementActive || view.menuMode) {
    hudLastActivityAt = now;
    return;
  }
  const idleLimit = isTouch ? HUD_AUTO_MINIMIZE_TOUCH_MS : HUD_AUTO_MINIMIZE_MS;
  if (now - hudLastActivityAt < idleLimit) return;
  const hasOpenPanels = HUD_AUTO_CARDS.some((panel) => !dismissedCards.has(panel) && !HUD_AUTO_MINIMIZED.has(panel));
  const hasToast = !toastEl.classList.contains('hidden') && !toastEl.classList.contains('toast-minimized');
  const hasFeed = Array.from(feedEl.querySelectorAll<HTMLElement>('.feed-item')).some((item) => !item.classList.contains('feed-minimized'));
  const hasHint = !interactHint.classList.contains('hidden') && !interactHint.classList.contains('hint-minimized');
  if (!hasOpenPanels && !hasToast && !hasFeed && !hasHint) return;
  minimizeHudPanels();
  hudLastActivityAt = now;
}

function reopenHudPanel(panel: HudAutoPanelId): void {
  HUD_AUTO_MINIMIZED.delete(panel);
  HUD_AUTO_OPENED.add(panel);
  if (panel === 'objective' || panel === 'alert' || panel === 'cash' || panel === 'minimap') {
    setPanelCollapsed(panel, false, false);
  }
  if (panel === 'inspect' || panel === 'rim-alerts') {
    const card = $(HUD_AUTO_CARD_IDS[panel]);
    card.classList.remove('hidden');
  }
  if (panel === 'rim-alerts') {
    for (const item of Array.from(feedEl.querySelectorAll<HTMLElement>('.feed-item'))) item.classList.remove('feed-minimized');
  }
  interactHint.classList.remove('hint-minimized');
  if (toastEl.classList.contains('toast-minimized')) {
    window.clearTimeout(toastTimer);
    toastEl.classList.remove('hidden', 'toast-minimized');
  }
  applyAllHudAutoUi();
  applyHudMinimalUi();
  markHudActivity(panel);
}

function reopenAllHudPanels(showToastNotice = false): void {
  HUD_AUTO_MINIMIZED.clear();
  for (const panel of HUD_AUTO_CARDS) {
    if (!dismissedCards.has(panel)) HUD_AUTO_OPENED.add(panel);
    if (panel === 'objective' || panel === 'alert' || panel === 'cash' || panel === 'minimap') {
      setPanelCollapsed(panel, dismissedCards.has(panel), false);
    }
  }
  for (const item of Array.from(feedEl.querySelectorAll<HTMLElement>('.feed-item'))) item.classList.remove('feed-minimized');
  interactHint.classList.remove('hint-minimized');
  if (toastEl.classList.contains('toast-minimized')) {
    window.clearTimeout(toastTimer);
    toastEl.classList.remove('hidden', 'toast-minimized');
  }
  applyAllHudAutoUi();
  applyHudMinimalUi();
  markHudActivity();
  if (showToastNotice) showToast('HUD panels reopened — press H or tap ▾ to minimize them.', '🖥️', 1700);
}

function syncCardDismissals(): void {
  for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-card-close]')) {
    const card = btn.closest<HTMLElement>('.hud-card');
    const key = btn.dataset.cardClose;
    if (card && key) card.classList.toggle('card-dismissed', dismissedCards.has(key));
  }
  appEl.classList.toggle('has-dismissed-cards', dismissedCards.size > 0);
  if (!hudMinimal) {
    const any = dismissedCards.size > 0 || HUD_AUTO_MINIMIZED.size > 0;
    setText(hudToggleText, any ? 'SHOW HUD' : 'HIDE HUD');
    const title = dismissedCards.size > 0
      ? 'Restore hidden HUD panels (H)'
      : HUD_AUTO_MINIMIZED.size > 0
        ? 'Reopen minimized HUD panels (H)'
        : 'Collapse HUD panels (H)';
    hudToggleBtn.title = title;
    hudToggleBtn.setAttribute('aria-label', title);
  }
}

function dismissCard(key: string): void {
  if (!key) return;
  dismissedCards.add(key);
  if (HUD_AUTO_CARDS.includes(key as HudAutoPanelId)) {
    HUD_AUTO_MINIMIZED.delete(key as HudAutoPanelId);
    applyAllHudAutoUi();
    applyHudMinimalUi();
  }
  syncCardDismissals();
  if (dismissedCards.size > 0) markHudActivity();
}

function restoreDismissedCards(): boolean {
  if (dismissedCards.size === 0) return false;
  dismissedCards.clear();
  syncCardDismissals();
  return true;
}

function setHudMinimal(value: boolean): void {
  hudMinimal = value;
  writeStored('mpc-hud-minimal', value ? '1' : '0');
  if (!value) {
    HUD_AUTO_MINIMIZED.clear();
    for (const panel of HUD_AUTO_CARDS) {
      if (!dismissedCards.has(panel)) HUD_AUTO_OPENED.add(panel);
      const stored = readStored(`mpc-hud-${panel}`);
      if (panel === 'objective' || panel === 'alert' || panel === 'cash' || panel === 'minimap') {
        setPanelCollapsed(panel, isTouch ? false : stored === '1', false);
      }
    }
    for (const item of Array.from(feedEl.querySelectorAll<HTMLElement>('.feed-item'))) item.classList.remove('feed-minimized');
    interactHint.classList.remove('hint-minimized');
    if (toastEl.classList.contains('toast-minimized')) {
      window.clearTimeout(toastTimer);
      toastEl.classList.remove('hidden', 'toast-minimized');
    }
    applyAllHudAutoUi();
    markHudActivity();
  }
  applyHudMinimalUi();
  syncCardDismissals();
}

function toggleHudMinimal(): void {
  if (hudMinimal) {
    setHudMinimal(false);
    restoreDismissedCards();
    audio.unlock();
    audio.play('click');
    showToast('HUD restored.', '🖥️', 1700);
    return;
  }
  if (HUD_AUTO_MINIMIZED.size > 0) {
    // A minimized strip advertises SHOW HUD: first press reopens the cards for reading.
    reopenAllHudPanels(true);
    audio.unlock();
    audio.play('click');
    return;
  }
  if (dismissedCards.size > 0) {
    restoreDismissedCards();
    audio.unlock();
    audio.play('click');
    showToast('HUD panels restored.', '🖥️', 1500);
    return;
  }
  setHudMinimal(true);
  audio.unlock();
  audio.play('click');
  showToast('HUD hidden — press H or tap ▴ to bring it back.', '👁️', 1700);
}

function initHudPrefs(): void {
  for (const id of HUD_PANELS) {
    const stored = readStored(`mpc-hud-${id}`);
    // First-run touch layout starts compact so the 3D view has room; the minimap stays visible.
    panelCollapsed[id] = stored === null ? isTouch && id !== 'minimap' : stored === '1';
    applyPanelUi(id);
  }
  hudMinimal = readStored('mpc-hud-minimal') === '1';
  applyAllHudAutoUi();
  applyHudMinimalUi();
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

// ------------------------------------------------------------ mission board

function renderMissionBoard(): void {
  const you = privateState;
  if (!you) return;
  const sig = `v1|${you.missions.map((m) => `${m.id}:${m.unlocked ? 1 : 0}:${m.completed ? 1 : 0}:${m.current ? 1 : 0}`).join('|')}`;
  if (missionListEl.dataset.sig === sig) return;
  missionListEl.dataset.sig = sig;
  missionListEl.innerHTML = you.missions
    .map((m) => {
      const state = m.current ? 'CURRENT' : m.completed ? 'COMPLETED' : m.unlocked ? 'UNLOCKED' : 'LOCKED';
      const triesWord = m.tries === 1 ? 'try' : 'tries';
      const targetMeta = m.mystery ? `${m.clueCount} clues · unknown target` : 'known target';
      const btnLabel = m.current ? 'RESTART MISSION' : 'ACCEPT MISSION';
      return `<article class="mission-item diff-${m.difficulty}${m.unlocked ? '' : ' locked'}${m.current ? ' current' : ''}${m.completed ? ' completed' : ''}">
        <div class="mission-item-head">
          <span class="mission-order">${String(m.order).padStart(2, '0')}</span>
          <div class="mission-item-title"><b>${escapeHtml(m.name)}</b><small>${escapeHtml(m.codename)}</small></div>
          <span class="mission-diff">${escapeHtml(m.difficultyLabel)}</span>
        </div>
        <p class="mission-brief">${escapeHtml(m.brief)}</p>
        <div class="mission-meta">
          <span>🏢 ${escapeHtml(areaDef(m.targetArea).fullName)}</span>
          <span>🎯 ${escapeHtml(targetMeta)}</span>
          <span>🎲 ${m.tries} ${triesWord}</span>
          <span>💰 ×${m.payoutScale}</span>
          <span class="mission-state">${m.current ? 'CURRENT' : m.completed ? 'COMPLETED ✓' : m.unlocked ? 'UNLOCKED' : 'LOCKED 🔒'}</span>
        </div>
        <button class="mission-pick" type="button" data-mission-id="${escapeHtml(m.id)}" ${m.unlocked ? '' : 'disabled'}>
          ${m.unlocked ? btnLabel : `LOCKED — CLEAR PREVIOUS MISSION`}
        </button>
      </article>`;
    })
    .join('');
}

function openMissionBoard(): void {
  if (!joined || !privateState || basementActive) return;
  audio.unlock();
  audio.play('click');
  keys.clear();
  resetJoystick();
  closeDossier();
  if (resultOpen) closeResult();
  missionBoardOpen = true;
  renderMissionBoard();
  missionOverlay.classList.remove('hidden');
}

function closeMissionBoard(): void {
  if (!missionBoardOpen) {
    missionOverlay.classList.add('hidden');
    return;
  }
  missionBoardOpen = false;
  missionOverlay.classList.add('hidden');
  audio.play('click');
  keys.clear();
}

function requestMission(missionId: string): void {
  audio.unlock();
  sendMessage({ type: 'select_mission', missionId });
  closeMissionBoard();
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
    dossierTargetBody.innerHTML = `<div class="dossier-mystery"><b>Target unidentified (${c.cluesFound}/${c.cluesTotal} clues).</b><br />This is a cold-case contract. Follow the yellow <b>?</b> markers around the office, the upper floors, and the grounds, then press <b>E</b> (or tap <b>ACT</b>) to read each clue. The target’s name unlocks after clue ${c.cluesTotal}.</div>`;
    return;
  }
  if (targetDef) {
    const status =
      c.state === 'exfil'
        ? '<div class="objective-status">Target is off the org chart. Reach the green extraction elevator in the Ground Floor lobby and press <b>E</b> to cash out.</div>'
        : c.state === 'closed'
          ? '<div class="objective-status">Contract closed. Open the Mission Board to pick your next mission.</div>'
          : c.state === 'failed'
            ? '<div class="objective-status">Mission failed — security called 911. Open the Mission Board to pick another mission.</div>'
            : '';
    dossierTargetBody.innerHTML = `<div class="dossier-head"><span class="target-badge">${c.targetId ? 'TARGET' : 'TARGET'}</span><div><h2>${escapeHtml(targetDef.name)}</h2><span>${escapeHtml(targetDef.role)}</span></div></div><p class="dossier-text">${escapeHtml(targetDef.bio)}</p><p class="dossier-motive"><b>THE SIN · WHY THEY'RE ON THE LIST</b><span>${escapeHtml(targetDef.sin)}</span></p>${status}`;
    return;
  }
  if (c.state === 'closed' || c.state === 'failed') {
    dossierTargetBody.innerHTML = '<div class="dossier-mystery">No live contract. Open the Mission Board to choose your next mission and get a fresh target file.</div>';
  } else {
    dossierTargetBody.innerHTML = '<div class="dossier-mystery">Target file unavailable. Open the Mission Board to choose a mission.</div>';
  }
}

function openDossier(): void {
  if (!joined || !privateState || resultOpen || basementActive || missionBoardOpen) return;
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
  openedResultSeq = result.seq;
  resultOpen = true;
  resultFailed = !!result.failed;
  keys.clear();
  resetJoystick();
  touchCrouch = false;
  touchSprint = false;
  syncTouchToggles();
  closeDossier();
  resultOverlay.classList.toggle('failed', resultFailed);
  resultOverlay.querySelector('.result-card')?.classList.toggle('failed', resultFailed);
  resultKicker.textContent = resultFailed
    ? 'MISSION FAILED · 911 CALLED'
    : `CONTRACT CLOSED${result.missionName ? ` · ${result.missionName.toUpperCase()}` : ''}`;
  resultTitlePrefix.textContent = resultFailed ? 'Burned: ' : 'Target: ';
  resultTarget.textContent = result.targetName;
  resultReason.textContent = resultFailed
    ? `${result.reason ?? 'Security called 911. The mission is blown.'}${result.missionName ? ` Mission: ${result.missionName}.` : ''}`
    : '';
  resultReason.classList.toggle('hidden', !resultFailed);
  resultTotal.textContent = resultFailed ? 'NO PAYOUT' : formatMoney(result.total);
  resultBase.textContent = formatMoney(result.base);
  resultGhost.textContent = result.ghost > 0 ? formatMoney(result.ghost) : resultFailed ? '—' : 'Missed';
  resultSpeed.textContent = formatMoney(result.speed);
  resultTime.textContent = `${result.timeSeconds.toFixed(1)}s`;
  setHtml(nextContractBtn, `MISSION BOARD <span class="btn-arrow">→</span>`);
  resultOverlay.classList.remove('hidden');
  if (resultFailed) audio.play('deny');
  else {
    audio.play('success');
    view.addShake(0.15);
  }
  window.setTimeout(() => nextContractBtn.focus({ preventScroll: true }), 70);
}

function closeResult(): void {
  resultOpen = false;
  resultFailed = false;
  resultOverlay.classList.add('hidden');
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  keys.clear();
}

// ------------------------------------------------------------------ inputs

function clearKeys(): void {
  keys.clear();
}

const DIRECTION_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'] as const;
const PHONE_KEY_DIRS: Record<string, PhoneDir> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};

function readInput(): ClientInput {
  let rawDx = 0;
  let rawDz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) rawDz -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) rawDz += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) rawDx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) rawDx += 1;
  const stick = stickCurve(joy.x, joy.y);
  rawDx += stick.x;
  rawDz += stick.y;
  const len = Math.hypot(rawDx, rawDz);
  const crouch = keys.has('ShiftLeft') || keys.has('ShiftRight') || touchCrouch;
  const sprint = (keys.has('Space') && !crouch) || (touchSprint && !crouch);
  if (len <= 0.08) {
    moveBasis.active = false;
    return { dx: 0, dz: 0, crouch, sprint };
  }
  if (len > 1) {
    rawDx /= len;
    rawDz /= len;
  }
  // Always camera-relative against the *current* view yaw. The camera only moves when the
  // player explicitly orbits/zooms/recenters (or opts into auto-follow), so stick direction
  // stays stable and matches what is on screen.
  const yaw = isRimMode() ? Math.PI : view.cameraYaw;
  moveBasis.active = true;
  moveBasis.yaw = yaw;
  moveBasis.keySig = DIRECTION_KEYS.filter((code) => keys.has(code)).join(',');
  const forward = -rawDz;
  const right = rawDx;
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  return {
    dx: s * forward - c * right,
    dz: c * forward + s * right,
    crouch,
    sprint,
  };
}

let lastImmediateInputAt = 0;
/** Send the current input immediately/at 20 Hz independently of the render loop so mobile stalls
 *  never freeze server-side movement or delay a direction change until pointer-up. */
function sendLiveInput(force = false): void {
  if (!joined) return;
  const now = performance.now();
  if (!force && now - lastImmediateInputAt < 16) return;
  lastImmediateInputAt = now;
  const jail = privateState?.jail;
  const jailed = !!jail && jail.phase !== 'none';
  const allowed = joined && !resultOpen && !jailed && !dossierOpen && !missionBoardOpen && !settingsOpen;
  if (!allowed) moveBasis.active = false;
  sendMessage({ type: 'input', input: allowed ? readInput() : ZERO_INPUT });
}
window.setInterval(() => sendLiveInput(true), 50);

const MOVE_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space',
]);

window.addEventListener('keydown', (event) => {
  if (settingsOpen) {
    if (event.code === 'Escape') {
      event.preventDefault();
      closeSettings();
    }
    return;
  }
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

  if (event.code === 'Escape' && missionBoardOpen) {
    event.preventDefault();
    closeMissionBoard();
    return;
  }
  if (event.code === 'Escape' && dossierOpen) {
    event.preventDefault();
    closeDossier();
    return;
  }
  if (event.code === 'KeyM' && !event.repeat) {
    if (joined && !resultOpen && !basementActive && !dossierOpen) {
      event.preventDefault();
      if (missionBoardOpen) closeMissionBoard();
      else openMissionBoard();
    }
    return;
  }
  if (event.code === 'KeyI' && !event.repeat) {
    if (joined && !resultOpen && !basementActive && !missionBoardOpen) {
      event.preventDefault();
      audio.unlock();
      toggleDossier();
    }
    return;
  }
  if (event.code === 'KeyH' && !event.repeat) {
    if (joined && !dossierOpen && !resultOpen && !missionBoardOpen && !basementActive) {
      event.preventDefault();
      toggleHudMinimal();
    }
    return;
  }
  if (event.code === 'KeyC' && !event.repeat) {
    if (joined && !dossierOpen && !resultOpen && !missionBoardOpen && !basementActive) {
      event.preventDefault();
      audio.unlock();
      audio.play('click');
      cycleCameraMode();
    }
    return;
  }
  if (event.code === 'KeyR' && !event.repeat) {
    if (joined && !dossierOpen && !resultOpen && !missionBoardOpen && !basementActive) {
      event.preventDefault();
      audio.unlock();
      audio.play('click');
      recenterCamera(true);
    }
    return;
  }
  if (!joined || dossierOpen || resultOpen || missionBoardOpen) return;

  const jail = privateState?.jail;
  if (jail && jail.phase !== 'none') {
    if (event.repeat) return;
    const code = event.code;
    if (jail.phase === 'lockup') {
      const dir = PHONE_KEY_DIRS[code];
      if (dir && jail.phoneHideStatus === 'pending') {
        event.preventDefault();
        audio.unlock();
        audio.play('click');
        sendAction('phone_step', dir);
      }
      return;
    }
    if (jail.phase === 'cell') {
      if (jail.checkActive) {
        if (code === 'Space' || code === 'Enter' || code === 'KeyE' || code === 'KeyF' || code === 'Digit1') {
          event.preventDefault();
          audio.unlock();
          audio.play('click');
          sendAction('act_natural');
        }
        return;
      }
      if (jail.action) return;
      let kind: ActionKind | null = null;
      if (code === 'KeyE' || code === 'Digit1' || code === 'Space') kind = 'escape_duct';
      else if (code === 'KeyF' || code === 'Digit2') {
        if (jail.canStealKey || (jail.hasKey && jail.canUseKey)) kind = jail.hasKey ? 'escape_key' : 'jail_key';
      } else if ((code === 'KeyQ' || code === 'Digit3') && jail.canUsePhone) kind = 'escape_phone';
      else if ((code === 'KeyB' || code === 'Digit4') && jail.canBribe) kind = 'escape_bribe';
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
    sendLiveInput();
    return;
  }
  if (event.code === 'KeyE' && !event.repeat) {
    event.preventDefault();
    audio.unlock();
    audio.play('click');
    sendMessage({ type: 'action', kind: 'interact' });
  }
});

window.addEventListener('keyup', (event) => {
  keys.delete(event.code);
  flushStopInput();
});

window.addEventListener('blur', () => {
  clearKeys();
  resetJoystick();
  lookPointers.clear();
  lookPrevDist = 0;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearKeys();
    resetJoystick();
    lookPointers.clear();
    lookPrevDist = 0;
  }
});

window.addEventListener('wheel', (event) => {
  if (!joined || settingsOpen || dossierOpen || resultOpen || missionBoardOpen) return;
  event.preventDefault();
  view.zoomBy(event.deltaY > 0 ? 0.065 : -0.065);
}, { passive: false });

window.addEventListener('resize', () => {
  view.resize();
  rim.resize();
});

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

cameraCycleBtn.addEventListener('click', () => {
  audio.unlock();
  audio.play('click');
  cycleCameraMode();
});

hudToggleBtn.addEventListener('click', () => {
  toggleHudMinimal();
});

// Any deliberate pointer or key activity keeps the HUD open; idle time folds it into compact strips.
document.addEventListener('pointerdown', (event) => {
  const target = event.target as Element | null;
  const panel = hudAutoPanelFromElement(target);
  if (!panel) {
    markHudActivity();
    return;
  }
  if (target?.closest('.card-close')) {
    if (HUD_AUTO_MINIMIZED.has(panel)) reopenHudPanel(panel);
    return;
  }
  markHudActivity(panel);
}, true);
window.addEventListener('pointermove', (event) => {
  if (event.pointerType === 'touch') return;
  // Pointer movement over the scene should count as active play, but avoid making every animation tick noisy.
  if (event.buttons) markHudActivity();
}, { passive: true });
window.addEventListener('keydown', (event) => {
  if (event.code === 'Shift' || event.code === 'Control' || event.code === 'Alt' || event.code === 'Meta') return;
  markHudActivity();
}, { passive: true });
window.addEventListener('wheel', () => markHudActivity(), { passive: true });
window.addEventListener('focusin', (event) => {
  const panel = hudAutoPanelFromElement(event.target as Element | null);
  if (panel) markHudActivity(panel);
}, true);

// Settings + touch tutorial controls
settingsBtn.addEventListener('click', openSettings);
menuSettingsBtn.addEventListener('click', openSettings);
settingsCloseBtn.addEventListener('click', closeSettings);
settingsOverlay.addEventListener('click', (event) => {
  if (event.target === settingsOverlay) closeSettings();
});
setSensitivity.addEventListener('input', () => {
  settings.sensitivity = clampNumber(Number.parseFloat(setSensitivity.value), 0.4, 2, 1);
  view.setLookSensitivity(settings.sensitivity);
  setSensitivityVal.textContent = `${settings.sensitivity.toFixed(2)}×`;
  writeStored('mpc-set-sensitivity', settings.sensitivity.toFixed(2));
});
setInvert.addEventListener('change', () => {
  settings.invertY = setInvert.checked;
  view.setInvertY(settings.invertY);
  writeStored('mpc-set-invert', settings.invertY ? '1' : '0');
});
setFollow.addEventListener('change', () => {
  settings.autoFollow = setFollow.checked;
  view.setAutoFollow(settings.autoFollow);
  writeStored('mpc-set-follow', settings.autoFollow ? '1' : '0');
});
setLefty.addEventListener('change', () => {
  settings.leftHanded = setLefty.checked;
  appEl.classList.toggle('left-handed', settings.leftHanded);
  writeStored('mpc-set-lefty', settings.leftHanded ? '1' : '0');
});
setHudScale.addEventListener('change', () => {
  settings.hudScale = clampNumber(Number.parseFloat(setHudScale.value), 0.85, 1.15, 1);
  appEl.style.setProperty('--hud-zoom', String(settings.hudScale));
  writeStored('mpc-set-hudscale', String(settings.hudScale));
});
setRenderer.addEventListener('change', () => {
  settings.renderer = setRenderer.value === 'classic' ? 'classic' : 'rim';
  writeStored('mpc-set-renderer', settings.renderer);
  syncRendererUi();
  resetFpsGovernor();
  audio.unlock();
  audio.play('click');
});
setQuality.addEventListener('change', () => {
  const next = setQuality.value;
  settings.quality = next === 'high' || next === 'low' ? next : 'auto';
  view.setQualityMode(settings.quality);
  resetFpsGovernor();
  writeStored('mpc-set-quality', settings.quality);
});

bindPress(touchRecenterBtn, () => {
  audio.unlock();
  audio.play('click');
  recenterCamera(true);
});
bindPress(touchTutorialClose, () => {
  audio.unlock();
  audio.play('click');
  hideTouchTutorial(true);
});

for (const btn of panelToggleBtns) {
  btn.addEventListener('click', () => {
    const id = btn.dataset.panelToggle as HudPanelId | undefined;
    if (!id || !HUD_PANELS.includes(id)) return;
    audio.unlock();
    audio.play('click');
    if (HUD_AUTO_MINIMIZED.has(id)) {
      reopenHudPanel(id);
      return;
    }
    const next = !panelCollapsed[id];
    setPanelCollapsed(id, next, true);
    if (!next) {
      markHudActivity(id);
    } else {
      // An explicit fold leaves the other panels alone; idle activity still resets the timer.
      markHudActivity();
    }
  });
}

signNextBtn.addEventListener('click', openMissionBoard);
nextContractBtn.addEventListener('click', openMissionBoard);
walkBtn.addEventListener('click', () => {
  audio.unlock();
  audio.play('click');
  closeResult();
});
missionBtn.addEventListener('click', openMissionBoard);
missionCloseBtn.addEventListener('click', closeMissionBoard);
missionOverlay.addEventListener('click', (event) => {
  if (event.target === missionOverlay) closeMissionBoard();
});
missionListEl.addEventListener('click', (event) => {
  const target = event.target as HTMLElement | null;
  const btn = target?.closest<HTMLButtonElement>('button[data-mission-id]');
  if (!btn || btn.disabled) return;
  const missionId = btn.dataset.missionId;
  if (missionId) requestMission(missionId);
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

// Jail buttons — immediate pointerdown so multi-touch and timed reactions feel snappy.
bindPress(jailStealBtn, () => {
  audio.unlock();
  audio.play('click');
  sendAction('jail_key');
});
bindPress(jailBribeBtn, () => {
  audio.unlock();
  audio.play('click');
  sendAction('escape_bribe');
});
bindPress(jailGiveupBtn, () => {
  audio.unlock();
  audio.play('click');
  sendAction('give_up');
});
for (const btn of jailPatternBtns) {
  bindPress(btn, () => {
    const dir = btn.dataset.dir as PhoneDir | undefined;
    if (!dir) return;
    audio.unlock();
    audio.play('click');
    sendAction('phone_step', dir);
  });
}
bindPress(jailCoolBtn, () => {
  audio.unlock();
  audio.play('click');
  sendAction('act_natural');
});
bindPress(jailDuctBtn, () => {
  audio.unlock();
  audio.play('click');
  sendAction('escape_duct');
});
bindPress(jailKeyBtn, () => {
  audio.unlock();
  audio.play('click');
  sendAction('escape_key');
});
bindPress(jailPhoneBtn, () => {
  audio.unlock();
  audio.play('click');
  sendAction('escape_phone');
});

// Touch buttons — pointerdown handlers keep the joystick pointer alive for true multi-touch.
bindPress(touchCrouchBtn, () => {
  touchCrouch = !touchCrouch;
  if (touchCrouch) touchSprint = false;
  syncTouchToggles();
  audio.unlock();
  audio.play('click');
});
bindPress(touchSprintBtn, () => {
  touchSprint = !touchSprint;
  if (touchSprint) touchCrouch = false;
  syncTouchToggles();
  audio.unlock();
  audio.play('click');
});
bindPress(touchActionBtn, () => {
  audio.unlock();
  audio.play('click');
  sendAction('interact');
});

window.addEventListener('pointerdown', () => audio.unlock(), { once: true });
document.addEventListener('touchstart', () => markHudActivity(), { passive: true });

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
  const storedCamera = readStored('mpc-camera-view');
  if (CAMERA_MODES.some((mode) => mode.id === storedCamera)) cameraModeId = storedCamera as CameraModeId;
  buildCameraOptions();
  initHudPrefs();
  buildAgentGrid();
  setConnectingUi(false);
  updateMuteUi();
  syncTouchToggles();
  applySettings();
}

// ------------------------------------------------------------ frame updates

function lerpAngle(a: number, b: number, t: number): number {
  const tau = Math.PI * 2;
  const d = ((((b - a + Math.PI) % tau) + tau) % tau) - Math.PI;
  return a + d * t;
}

function updateGame(dt: number, rawDt: number = dt): void {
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
    if (!isRimMode()) n.rig.update(dt, { moving: joined && n.moving, time: clientTime });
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
    if (!isRimMode()) {
      g.rig.update(dt, { moving: g.moving, sprint: g.state === 'chase', time: clientTime });
      g.cone.update(g.x, g.z, g.yaw, g.state, dt);
    }
  }

  const self = myId ? playerViews.get(myId) ?? null : null;
  const jail = privateState?.jail ?? null;
  const jailed = !!jail && jail.phase !== 'none';
  const active = joined && !!self && !resultOpen && !jailed && !dossierOpen && !missionBoardOpen && !settingsOpen;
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
    if (!isRimMode()) pv.rig.update(dt, { moving: pv.netMoving, sprint: pv.sprint, crouch: pv.crouch, time: clientTime });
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
        // Substep collision movement across the full real frame interval (max 0.05s per step).
        let remaining = rawDt;
        while (remaining > 1e-4) {
          const step = Math.min(0.05, remaining);
          movePlayer(self, input.dx * speed * step, input.dz * speed * step, DETECTION.playerRadius, !!privateState?.lobbyAccess, currentArea);
          remaining -= step;
        }
        self.selfMoving = Math.hypot(self.x - bx, self.z - bz) > 0.004;
        self.yaw = Math.atan2(input.dx, input.dz);
      }
      const err = Math.hypot(self.x - self.tx, self.z - self.tz);
      if (err > 3.5) {
        // Genuine teleport (respawn / jail swap) rather than normal latency drift.
        self.x = self.tx;
        self.z = self.tz;
        self.yaw = self.tyaw;
      } else if (err > 0.04) {
        // Gently bleed off prediction drift instead of snapping and rubber-banding.
        const k = Math.min(1, dt * (self.selfMoving ? 6 : 12));
        self.x += (self.tx - self.x) * k;
        self.z += (self.tz - self.z) * k;
        if (!self.selfMoving) self.yaw = lerpAngle(self.yaw, self.tyaw, k);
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
      basementFocus = { x: pose.x, z: pose.z, yaw: pose.yaw };
      self.rig.root.position.set(pose.x, 0, pose.z);
      self.rig.root.rotation.y = pose.yaw;
      self.rig.root.scale.setScalar(pose.scale);
      if (!isRimMode()) self.rig.update(dt, { moving: false, time: clientTime });
    } else {
      basementFocus = null;
      self.rig.root.position.set(self.x, 0, self.z);
      self.rig.root.rotation.y = self.yaw;
      self.rig.root.scale.setScalar(0.88);
      if (!isRimMode()) {
        self.rig.update(dt, {
          moving: active && self.selfMoving,
          sprint: active && input.sprint,
          crouch: active && input.crouch,
          time: clientTime,
        });
      }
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
    const mood = jail?.guardMood ?? 'calm';
    const playerPose = self?.rig.root.position;
    const lookX = playerPose ? playerPose.x : ga.x + Math.sin(ga.yaw);
    const lookZ = playerPose ? playerPose.z : ga.z + Math.cos(ga.yaw);
    // Calm/asleep: turned toward his donuts. Suspicious/watching: turns and leans toward the cell.
    const targetYaw =
      mood === 'calm' || mood === 'asleep'
        ? ga.yaw - 0.95
        : mood === 'suspicious'
          ? ga.yaw - 0.22
          : Math.atan2(lookX - ga.x, lookZ - ga.z);
    basementGuardYaw = lerpAngle(basementGuardYaw, targetYaw, 1 - Math.exp(-dt * 5.5));
    const lean = mood === 'watching' ? 0.42 : mood === 'shakedown' ? 0.68 : mood === 'suspicious' ? 0.18 : mood === 'asleep' ? 0.26 : 0;
    const gx = ga.x + Math.sin(ga.yaw) * lean;
    const gz = ga.z + Math.cos(ga.yaw) * lean;
    const bounce =
      mood === 'watching' || mood === 'shakedown'
        ? Math.abs(Math.sin(clientTime * 8)) * 0.06
        : mood === 'asleep'
          ? Math.sin(clientTime * 1.5) * 0.025
          : 0;
    basementGuardRig.root.visible = true;
    basementGuardRig.root.position.set(gx, Math.max(0, bounce), gz);
    basementGuardRig.root.rotation.y = basementGuardYaw;
    if (!isRimMode()) basementGuardRig.update(dt, { moving: false, sprint: mood === 'watching' || mood === 'shakedown', time: clientTime });
    tonyKeyRing.visible = !!jail && jail.phase === 'cell' && !jail.hasKey && mood !== 'shakedown';
    const doorOpen =
      jail && (jail.action === 'key' || jail.action === 'phone' || jail.action === 'bribe') ? jail.actionProgress : 0;
    view.basement.setDoorOpenness(doorOpen);
  } else {
    for (const n of npcViews.values()) n.rig.root.visible = n.alive && n.area === currentArea;
    for (const g of guardViews.values()) {
      const visible = g.area === currentArea;
      g.rig.root.visible = visible;
      g.cone.mesh.visible = visible;
    }
    for (const pv of playerViews.values()) {
      pv.rig.root.visible = pv.area === currentArea && (pv.id === myId || !pv.jailed);
    }
    basementGuardRig.root.visible = false;
  }

  // world markers
  const showSelf = joined && !!self && !view.menuMode && !basementActive && self.area === currentArea;
  selfRing.visible = showSelf;
  if (self && showSelf) {
    selfRing.position.set(self.x, 0.07, self.z);
    const s = 1 + Math.sin(clientTime * 4.5) * 0.045;
    selfRing.scale.set(s, s, 1);
    selfRingMat.opacity = jailed ? 0.35 : 0.9;
  }

  const activeTargetId = privateState?.contract.state === 'active' ? privateState.contract.targetId : null;
  const tv = activeTargetId ? npcViews.get(activeTargetId) : undefined;
  const showTarget =
    joined && !!tv && tv.alive && tv.area === currentArea && privateState?.contract.state === 'active' && !basementActive;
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
    m.group.visible = clueActive && !m.collected && m.area === currentArea;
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
  if (resultOpen || dossierOpen || missionBoardOpen || view.menuMode) return null;
  const c = you.contract;
  const area = you.area;
  if (c.state === 'exfil' && area === 'ground' && inExtractionZone(me.x, me.z)) {
    return { text: 'Extract & close the contract', cls: 'extract', touchSub: 'EXTRACT' };
  }
  // Clue/target within reach beats elevators and lobby fixtures — same priority as the server's interact handler.
  if (c.state === 'active') {
    if (c.mystery && !c.targetId) {
      let nearest: { room: string; d: number } | null = null;
      for (const clue of c.clues) {
        if (clue.collected || clue.area !== area) continue;
        const d = Math.hypot(clue.x - me.x, clue.z - me.z);
        if (d <= CLUE_RANGE && (!nearest || d < nearest.d)) nearest = { room: clue.room, d };
      }
      if (nearest) return { text: `Read clue in ${nearest.room}`, cls: 'clue', touchSub: 'CLUE' };
    } else {
      const targetDef = c.targetId ? npcDefById(c.targetId) : undefined;
      if (targetDef && targetDef.area === area) {
        const tv = npcViews.get(targetDef.id);
        if (tv && tv.alive && Math.hypot(me.x - tv.x, me.z - tv.z) <= 2.2) {
          return { text: `Eliminate ${targetDef.name}`, cls: 'danger', touchSub: 'HIT' };
        }
      }
    }
  }
  if (area === 'ground' && c.state === 'active') {
    const breach = breachEntryNear(area, me.x, me.z, BREACH_RANGE);
    if (breach) {
      if (you.chased) return { text: 'No time to climb in — lose security first!', cls: 'danger', touchSub: 'CHASED' };
      if (breach.vent) {
        if (you.breachVentUsed) {
          return { text: 'Service vent is jammed — try the loose windows or badge kiosk', cls: '', touchSub: 'JAMMED' };
        }
        return { text: `Crawl into ${breach.label}`, cls: '', touchSub: 'VENT' };
      }
      return { text: `Climb through ${breach.label}`, cls: '', touchSub: 'WINDOW' };
    }
  }
  const tp = travelPointNear(area, me.x, me.z);
  if (tp) {
    if (area === 'ground' && !you.lobbyAccess && !you.breachVentUsed) {
      return {
        text: you.hasId ? 'Elevators locked — scan in at the turnstile' : 'Elevators locked — print a badge at the kiosk',
        cls: '',
        touchSub: 'LOCKED',
      };
    }
    if (you.chased) {
      return { text: 'No time for the elevator — lose security first!', cls: 'danger', touchSub: 'CHASED' };
    }
    return { text: `Elevator to ${areaDef(tp.destArea).shortName}`, cls: 'extract', touchSub: 'RIDE' };
  }
  if (area === 'ground' && !you.lobbyAccess && c.state !== 'exfil' && c.state !== 'closed' && c.state !== 'failed') {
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
  return null;
}

function updateLabels(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const specs: LabelSpec[] = [];
  const npcRevealDist = isTouch ? 8.5 : 11.5;
  const elevatorRevealDist = isTouch ? 14 : 18;
  const doorRevealDist = isTouch ? 16 : 22;
  const self = myId ? playerViews.get(myId) : undefined;
  for (const [id, b] of [...barkLabels]) {
    if (clientTime > b.until + 0.6) barkLabels.delete(id);
  }
  if (joined && !basementActive) {
    const c = privateState?.contract;
    for (const pv of playerViews.values()) {
      if (pv.jailed || pv.area !== currentArea) continue;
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
        if (clue.collected || clue.area !== currentArea) continue;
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

    if (currentArea === 'ground' && privateState && !privateState.lobbyAccess && c && c.state === 'active') {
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
        x: (LOBBY_GATE_X_MIN + LOBBY_GATE_X_MAX) / 2,
        y: 2.25,
        z: LOBBY_GATE_Z + 0.15,
      });
    }

    if (self) {
      for (const tp of travelPointsIn(currentArea)) {
        const dist = Math.hypot(self.x - tp.x, self.z - tp.z);
        specs.push({
          key: `poi:elevator:${tp.id}`,
          html: `🚪 ELEVATOR · ${tp.destLabel}`,
          className: 'poi elevator',
          x: tp.x,
          y: 2.55,
          z: tp.z,
          hidden: dist > elevatorRevealDist,
          dim: true,
        });
      }
      if (currentArea === 'ground') {
        const frontDist = Math.hypot(self.x - FRONT_DOOR.x, self.z - FRONT_DOOR.outsideZ);
        specs.push({
          key: 'poi:front',
          html: '🚪 FRONT EXIT · GROUNDS',
          className: 'poi exit',
          x: FRONT_DOOR.x,
          y: 3.35,
          z: FRONT_DOOR.outsideZ,
          hidden: frontDist > doorRevealDist,
          dim: true,
        });
        const backDist = Math.hypot(self.x - BACK_DOOR.x, self.z - BACK_DOOR.z);
        specs.push({
          key: 'poi:back',
          html: '🔒 STAFF DOOR · LOCKED',
          className: 'poi exit',
          x: BACK_DOOR.x,
          y: 2.95,
          z: BACK_DOOR.z - 0.7,
          hidden: backDist > doorRevealDist,
          dim: true,
        });
        for (const entry of BREACH_ENTRIES) {
          const bDist = Math.hypot(self.x - entry.approach.x, self.z - entry.approach.z);
          if (entry.vent && privateState?.breachVentUsed) continue;
          specs.push({
            key: `poi:breach:${entry.id}`,
            html: entry.vent ? `🪟 ${entry.label.replace('Service Vent', 'SERVICE VENT').toUpperCase()} · CRAWL IN` : `🪟 ${entry.label.toUpperCase()} · CLIMB IN`,
            className: 'poi breach',
            x: entry.approach.x,
            y: 2.55,
            z: entry.approach.z,
            hidden: bDist > doorRevealDist,
            dim: true,
          });
        }
      }
    }

    const targetId = c && c.state === 'active' ? c.targetId : null;
    for (const n of npcViews.values()) {
      if (!n.alive || n.area !== currentArea) continue;
      const isTarget = n.def.id === targetId;
      const dist = self ? Math.hypot(self.x - n.x, self.z - n.z) : 999;
      specs.push({
        key: `n:${n.def.id}`,
        html: isTarget ? `<span class="tag">TARGET</span>${escapeHtml(n.def.name)}` : escapeHtml(n.def.name),
        className: `npc${isTarget ? ' target' : ''}`,
        x: n.x,
        y: 2.42,
        z: n.z,
        hidden: !isTarget && dist > npcRevealDist,
        dim: !isTarget,
      });
    }
    for (const g of guardViews.values()) {
      if (g.area !== currentArea) continue;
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
  } else if (joined && basementActive) {
    const mood = privateState?.jail.guardMood ?? 'calm';
    const label =
      mood === 'watching'
        ? 'BIG TONY · WATCHING YOU'
        : mood === 'shakedown'
          ? 'BIG TONY · SHAKEDOWN'
          : mood === 'suspicious'
            ? 'BIG TONY · SUSPICIOUS'
            : mood === 'asleep'
              ? 'BIG TONY · ASLEEP 💤'
              : 'BIG TONY';
    const gp = basementGuardRig.root.position;
    specs.push({
      key: 'tony',
      html: label,
      className: `guard ${mood === 'watching' || mood === 'shakedown' ? 'chase' : mood === 'suspicious' ? 'suspicious' : mood === 'asleep' ? 'asleep' : 'patrol'}`,
      x: gp.x,
      y: 2.76,
      z: gp.z,
    });
  }

  if (isRimMode()) labels.updateProjected((x, y, z) => rim.projectPoint(x, y, z), specs, w, h);
  else labels.update(view.camera, specs, w, h);
}

function updateEdgeIndicators(): void {
  if (
    !joined ||
    !privateState ||
    basementActive ||
    view.menuMode ||
    settingsOpen ||
    resultOpen ||
    missionBoardOpen ||
    dossierOpen
  ) {
    edgeIndicators.clear();
    return;
  }
  const self = myId ? playerViews.get(myId) : null;
  if (!self) {
    edgeIndicators.clear();
    return;
  }
  const c = privateState.contract;
  const items: IndicatorItem[] = [];
  if (c.state === 'active') {
    const tv = c.targetId ? npcViews.get(c.targetId) : undefined;
    if (tv && tv.alive && tv.area === currentArea) {
      items.push({
        key: 'target',
        kind: 'target',
        x: tv.x,
        y: 1.9,
        z: tv.z,
        label: `TARGET · ${Math.round(Math.hypot(self.x - tv.x, self.z - tv.z))}m`,
      });
    }
    let nearestClue: { x: number; z: number; dist: number } | null = null;
    for (const clue of c.clues) {
      if (clue.collected || clue.area !== currentArea) continue;
      const d = Math.hypot(self.x - clue.x, self.z - clue.z);
      if (!nearestClue || d < nearestClue.dist) nearestClue = { x: clue.x, z: clue.z, dist: d };
    }
    if (nearestClue) {
      items.push({
        key: 'clue',
        kind: 'clue',
        x: nearestClue.x,
        y: 1.8,
        z: nearestClue.z,
        label: `CLUE · ${Math.round(nearestClue.dist)}m`,
      });
    }
    if (currentArea === 'ground' && !privateState.lobbyAccess) {
      for (const entry of BREACH_ENTRIES) {
        if (entry.vent && privateState.breachVentUsed) continue;
        items.push({
          key: `breach:${entry.id}`,
          kind: 'clue',
          x: entry.approach.x,
          y: 1.6,
          z: entry.approach.z,
          label: entry.vent ? 'VENT' : 'WINDOW',
        });
      }
      if (!privateState.hasId) {
        items.push({ key: 'kiosk', kind: 'clue', x: KIOSK_POS.x, y: 1.7, z: KIOSK_POS.z, label: 'PRINT ID' });
      } else {
        items.push({
          key: 'gate',
          kind: 'extract',
          x: (LOBBY_GATE_X_MIN + LOBBY_GATE_X_MAX) / 2,
          y: 1.6,
          z: LOBBY_GATE_Z,
          label: 'SCAN ID',
        });
      }
    }
  } else if (c.state === 'exfil' && currentArea === 'ground') {
    items.push({ key: 'extract', kind: 'extract', x: EXTRACT_CENTER.x, y: 1.7, z: EXTRACT_CENTER.z, label: 'EXTRACT' });
  }
  const guardReveal = isTouch ? 22 : 30;
  for (const g of guardViews.values()) {
    if (g.area !== currentArea) continue;
    const dist = Math.hypot(self.x - g.x, self.z - g.z);
    if (g.state === 'patrol' && dist > guardReveal) continue;
    items.push({
      key: `guard:${g.def.id}`,
      kind: 'guard',
      x: g.x,
      y: 1.7,
      z: g.z,
      label: g.state === 'chase' ? 'CHASE' : g.state === 'suspicious' ? 'LOOKING' : 'SECURITY',
      state: g.state,
    });
  }
  const compact = window.innerHeight < 560;
  const pad = isTouch
    ? compact
      ? { top: 58, right: 26, bottom: 150, left: 26 }
      : { top: 96, right: 28, bottom: 168, left: 28 }
    : { top: 70, right: 40, bottom: 60, left: 40 };
  if (isRimMode()) edgeIndicators.updateProjected((x, z) => rim.projectRaw(x, z), items, window.innerWidth, window.innerHeight, pad);
  else edgeIndicators.update(view.camera, items, window.innerWidth, window.innerHeight, pad);
}

const PHONE_DIR_ICON: Record<PhoneDir, string> = { up: '↑', down: '↓', left: '←', right: '→' };

function checkMeta(kind: PrivateState['jail']['checkKind']): { title: string; icon: string; text: string } {
  switch (kind) {
    case 'rattle':
      return {
        title: 'HE HEARD THE VENT RATTLE!',
        icon: '👀',
        text: 'Tap ACT NATURAL fast — or he makes you back away from the duct.',
      };
    case 'key':
      return {
        title: 'HE HEARD HIS KEY JINGLE!',
        icon: '🗝️',
        text: 'Tap ACT NATURAL fast — or he snatches the key back.',
      };
    case 'listen':
      return {
        title: 'HE HEARD YOU ON THE PHONE!',
        icon: '📱',
        text: 'Tap ACT NATURAL fast — or he confiscates the burner.',
      };
    default:
      return {
        title: 'BIG TONY IS LOOKING AT YOU!',
        icon: '👀',
        text: 'Tap ACT NATURAL before he catches on — or he stops your escape.',
      };
  }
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
  const checkActive = jail.phase === 'cell' && jail.checkActive;
  const shakedown = jail.phase === 'cell' && jail.shakedownMs > 0 && !checkActive;
  const mood = jail.guardMood;
  let defaultLine: string;
  if (jail.phase === 'lockup') {
    defaultLine = 'Big Tony: “Keep walkin’, pal. Cell B-2 has your name on it.”';
  } else if (checkActive) {
    defaultLine = 'Big Tony: “What are you doing in there?”';
  } else if (shakedown) {
    defaultLine = 'Big Tony: “I know something’s going on in there!”';
  } else if (mood === 'suspicious') {
    defaultLine = 'Big Tony: “You’re awfully quiet in there…”';
  } else if (mood === 'asleep') {
    defaultLine = escaping
      ? 'Big Tony: *snoring softly* “Zzz… donuts…”'
      : 'Big Tony: *slumped at his desk, snoring* “Zzz… five more minutes…”';
  } else if (escaping) {
    defaultLine = 'Big Tony: “Take your time. I’m right here.”';
  } else {
    defaultLine = 'Big Tony: “Enjoy the basement. I’ll be at my desk.”';
  }
  setText(jailGuardLine, freshBark ? `Big Tony: “${freshBark}”` : defaultLine);

  jailLockup.classList.toggle('hidden', jail.phase !== 'lockup');
  jailCell.classList.toggle('hidden', jail.phase !== 'cell' || escaping || checkActive || shakedown);
  jailEscaping.classList.toggle('hidden', !escaping);
  tonyMeter.classList.toggle('hidden', jail.phase !== 'cell');
  jailCheck.classList.toggle('hidden', !checkActive);
  jailShakedown.classList.toggle('hidden', !shakedown);

  if (jail.phase === 'cell') {
    setText(tonyPct, `${jail.suspicion}%`);
    tonyFill.style.width = `${Math.max(0, Math.min(100, jail.suspicion))}%`;
    tonyMeter.classList.toggle('watching', mood === 'watching');
    tonyMeter.classList.toggle('shakedown', mood === 'shakedown');
    tonyMeter.classList.toggle('asleep', mood === 'asleep');
    tonyMood.className = `tony-mood ${mood}`;
    setText(
      tonyMood,
      mood === 'watching'
        ? 'WATCHING YOU!'
        : mood === 'shakedown'
          ? 'SHAKEDOWN!'
          : mood === 'suspicious'
            ? 'SIDE-EYE'
            : mood === 'asleep'
              ? 'ASLEEP 💤'
              : 'CALM',
    );
    const wakeSecs = (jail.sleepMs / 1000).toFixed(1);
    const moodSub =
      mood === 'watching'
        ? 'He’s staring right at you — answer him fast!'
        : mood === 'shakedown'
          ? 'He’s tearing the cell apart. Sit tight until he backs off.'
          : mood === 'suspicious'
            ? 'He’s getting suspicious — keep it quiet and watch for a reaction prompt.'
            : mood === 'asleep'
              ? jail.hasKey
                ? `He’s out cold — unlock the cell now! (${wakeSecs}s until he stirs)`
                : `He’s out cold! Steal the keys from his belt through the bars. (${wakeSecs}s)`
              : `He’s half-watching the cell. He nods off soon — or start an escape and act natural. (${wakeSecs}s)`;
    setText(tonySub, moodSub);
    if (checkActive) {
      const meta = checkMeta(jail.checkKind);
      setText(jailCheckTitle, meta.title);
      setText(jailCheckText, meta.text);
      setText(jailCheckIcon, meta.icon);
      const pct = Math.max(0, Math.min(1, jail.checkMs / JAIL.guardCheckWindowMs)) * 100;
      jailCheckFill.style.width = `${pct.toFixed(1)}%`;
      jailCoolBtn.disabled = false;
    }
    if (shakedown) setText(jailShakedownCount, `${(jail.shakedownMs / 1000).toFixed(1)}s`);
  }

  if (jail.phase === 'lockup') {
    setText(jailLockupCount, (jail.lockupMs / 1000).toFixed(1));
    const status = jail.phoneHideStatus;
    jailPhoneHide.classList.toggle('is-hidden', status === 'hidden');
    jailPhoneHide.classList.toggle('is-seen', status === 'seen');
    setText(
      jailPhoneState,
      status === 'hidden' ? 'HIDDEN ✓' : status === 'seen' ? 'CONFISCATED' : status === 'none' ? 'NO BURNER' : 'ON YOU',
    );
    const sig = `${jail.phonePattern.join(',')}|${jail.phoneStep}|${status}`;
    if (jailPattern.dataset.sig !== sig) {
      jailPattern.dataset.sig = sig;
      if (jail.phonePattern.length === 0) {
        jailPattern.innerHTML =
          status === 'none' ? '<span class="jail-pattern-empty">No burner left this trip.</span>' : '';
      } else {
        jailPattern.innerHTML = jail.phonePattern
          .map((dir, i) => {
            const cls =
              status === 'seen' && i === jail.phoneStep
                ? 'failed'
                : i < jail.phoneStep
                  ? 'done'
                  : i === jail.phoneStep && status === 'pending'
                    ? 'current'
                    : '';
            return `<span class="pattern-arrow ${cls}">${PHONE_DIR_ICON[dir]}</span>`;
          })
          .join('');
      }
    }
    const padActive = status === 'pending';
    for (const btn of jailPatternBtns) btn.disabled = !padActive;
  }

  if (jail.phase === 'cell' && !escaping) {
    let sub = 'Big Tony has the keys. Wait for him to nod off and steal them through the bars, or pick another way out.';
    if (checkActive) sub = 'Big Tony is staring right at you — act natural first!';
    else if (shakedown) sub = 'Big Tony is shaking down the cell — sit tight until he backs off.';
    else if (jail.hasKey) sub = 'You have Big Tony’s keys — unlock fast and act natural if he hears the jingle.';
    else if (jail.tonyAsleep) sub = 'Big Tony is asleep behind the bars! Steal his keys first, then unlock the cell — or take another route.';
    else if (jail.canUsePhone || jail.canBribe) sub = 'Big Tony is awake. Bribe him, call your fixer, crawl the duct — or wait for him to nod off and take his keys.';
    else if (jail.phoneTaken) sub = 'He took your burner. The duct always works — or wait for him to fall asleep and steal his keys.';
    setText(jailCellSub, sub);
    const cash = privateState?.cash ?? 0;
    jailDuctBtn.disabled = checkActive || shakedown;
    jailStealBtn.disabled = !jail.canStealKey;
    if (jail.hasKey) {
      setText(jailStealLabel, 'KEYS IN HAND ✓');
      setText(jailStealSub, 'Use the cell door unlock below');
    } else {
      setText(jailStealLabel, 'STEAL KEYS FROM BIG TONY');
      setText(
        jailStealSub,
        jail.tonyAsleep
          ? checkActive || shakedown
            ? 'Not now — wait for your chance'
            : 'He’s asleep! Reach through the bars · 1.6s'
          : 'Big Tony is awake — wait for him to nod off',
      );
    }
    jailKeyBtn.disabled = !jail.canUseKey;
    setText(jailKeyLabel, jail.hasKey ? 'UNLOCK WITH STOLEN KEY' : 'UNLOCK WITH STOLEN KEY');
    setText(jailKeySub, jail.hasKey ? 'Unlock the cell door · risky · 1.2s' : 'Steal the keys while Big Tony sleeps');
    jailBribeBtn.disabled = !jail.canBribe;
    setText(
      jailBribeSub,
      jail.tonyAsleep
        ? 'Big Tony is asleep — he can’t take a bribe'
        : checkActive || shakedown
          ? 'Wait until he’s paying attention again'
          : cash < jail.bribeCost
            ? `Needs ${formatMoney(jail.bribeCost)} — you have ${formatMoney(cash)}`
            : `Pay ${formatMoney(jail.bribeCost)} · he looks the other way · 1.5s`,
    );
    jailPhoneBtn.disabled = !jail.canUsePhone;
    setText(
      jailPhoneSub,
      jail.canUsePhone
        ? 'Hidden burner ready · call your fixer · 3.6s'
        : jail.phoneTaken
          ? 'Confiscated by Big Tony'
          : jail.phoneHideStatus === 'seen'
            ? 'You failed to hide it'
            : 'No burner hidden before lockup',
    );
    jailGiveupBtn.disabled = false;
  }

  if (escaping && jail.action) {
    if (jail.action !== lastEscapeAction) {
      lastEscapeAction = jail.action;
      audio.play(
        jail.action === 'phone'
          ? 'phone'
          : jail.action === 'key'
            ? 'unlock'
            : jail.action === 'steal'
              ? 'click'
              : jail.action === 'bribe'
                ? 'unlock'
                : 'crawl',
      );
    }
    const info: Record<JailAction, { title: string; text: string; idleBark: string }> = {
      duct: {
        title: 'CRAWLING THROUGH THE DUCT…',
        text: 'Keep quiet — Big Tony is listening for rattles.',
        idleBark: 'Big Tony: *sips coffee loudly* “Must be hearing things.”',
      },
      key: {
        title: 'UNLOCKING THE CELL DOOR…',
        text: 'Easy with that key — one jingle and he’s on you.',
        idleBark: 'Big Tony: “Huh? What was that rattle?”',
      },
      phone: {
        title: 'CALLING YOUR FIXER…',
        text: 'Keep your voice down — Big Tony is at his desk.',
        idleBark: 'Big Tony: “Who keeps calling this cell?”',
      },
      steal: {
        title: 'STEALING BIG TONY’S KEYS…',
        text: 'Reach through the bars — if he wakes up, he’ll slap your hand away.',
        idleBark: 'Big Tony: *snoring* “Zzz… donuts…”',
      },
      bribe: {
        title: 'SLIPPING BIG TONY $5,000…',
        text: 'He’s weighing the cash against his pension…',
        idleBark: 'Big Tony: *fans the bills* “Hmm… haven’t seen anything.”',
      },
    };
    const meta = info[jail.action];
    setText(jailEscapeTitle, meta.title);
    setText(jailEscapeText, meta.text);
    jailEscapeFill.style.width = `${Math.round(jail.actionProgress * 100)}%`;
    setText(jailEscapeCount, `${(jail.actionMs / 1000).toFixed(1)}s`);
    setText(jailBark, freshBark ? `Big Tony: “${freshBark}”` : checkActive ? 'Tap ACT NATURAL now — the escape is paused!' : meta.idleBark);
  }
}


// ------------------------------------------------------------------ Rim 2D UI

function selectRimActor(key: string | null): void {
  if (key === selectedRimKey) return;
  selectedRimKey = key;
  audio.unlock();
  audio.play('click');
}

function buildRimScene(): RimSceneState {
  const targetId = privateState?.contract.state === 'active' ? privateState.contract.targetId : null;
  const actors: RimActor[] = [];
  let clues: RimClue[] = [];
  if (basementActive) {
    const self = myId ? playerViews.get(myId) : null;
    if (self && basementFocus) {
      actors.push({
        key: `p:${self.id}`,
        kind: 'player',
        id: self.id,
        name: self.name,
        x: basementFocus.x,
        z: basementFocus.z,
        yaw: basementFocus.yaw,
        area: currentArea,
        moving: false,
        crouch: true,
        isSelf: true,
        agentId: self.agentId,
        color: self.color,
      });
    }
    const gp = basementGuardRig.root.position;
    const mood = privateState?.jail.guardMood ?? 'calm';
    actors.push({
      key: 'g:tony',
      kind: 'guard',
      id: 'tony',
      name: 'Big Tony',
      x: gp.x,
      z: gp.z,
      yaw: basementGuardYaw,
      area: currentArea,
      moving: false,
      state: mood === 'watching' || mood === 'shakedown' ? 'chase' : mood === 'suspicious' ? 'suspicious' : 'patrol',
      bulky: true,
      mood,
    });
  } else {
    for (const pv of playerViews.values()) {
      if (pv.area !== currentArea || pv.jailed) continue;
      const isSelf = pv.id === myId;
      actors.push({
        key: `p:${pv.id}`,
        kind: 'player',
        id: pv.id,
        name: pv.name,
        x: pv.x,
        z: pv.z,
        yaw: pv.yaw,
        area: pv.area,
        moving: isSelf ? pv.selfMoving : pv.netMoving,
        crouch: isSelf ? pv.animCrouch : pv.crouch,
        sprint: isSelf ? keys.has('Space') && !pv.animCrouch : pv.sprint,
        isSelf,
        agentId: pv.agentId,
        color: pv.color,
      });
    }
    for (const n of npcViews.values()) {
      if (!n.alive || n.area !== currentArea) continue;
      actors.push({
        key: `n:${n.def.id}`,
        kind: 'npc',
        id: n.def.id,
        name: n.def.name,
        x: n.x,
        z: n.z,
        yaw: n.yaw,
        area: n.area,
        moving: joined && n.moving,
        isTarget: n.def.id === targetId,
      });
    }
    for (const g of guardViews.values()) {
      if (g.area !== currentArea) continue;
      actors.push({
        key: `g:${g.def.id}`,
        kind: 'guard',
        id: g.def.id,
        name: g.def.name,
        x: g.x,
        z: g.z,
        yaw: g.yaw,
        area: g.area,
        moving: g.moving,
        state: g.state,
        bulky: g.bulky,
      });
    }
    const c = privateState?.contract;
    if (c && c.state === 'active') {
      clues = c.clues
        .filter((cl) => cl.area === currentArea)
        .map((cl) => ({ id: cl.id, x: cl.x, z: cl.z, label: cl.label, collected: cl.collected }));
    }
  }
  return {
    area: currentArea,
    menu: view.menuMode,
    basement: basementActive,
    selfId: myId,
    selectedKey: selectedRimKey,
    hoverKey: hoverRimKey,
    targetId,
    contractState: privateState?.contract.state ?? 'closed',
    hasId: !!privateState?.hasId,
    lobbyAccess: !!privateState?.lobbyAccess,
    clues,
    actors,
    cameraZoom: view.cameraZoom,
    basementFocus: basementActive && basementFocus ? { x: basementFocus.x, z: basementFocus.z } : null,
    jailMood: privateState?.jail.guardMood,
    time: clientTime,
    dt: 0,
  };
}

interface RimInspectInfo {
  faction: string;
  name: string;
  role: string;
  status: string;
  tone: 'calm' | 'warn' | 'danger' | 'good';
  detail: string;
  bar1Label: string;
  bar1Pct: number;
  bar1Val: string;
  bar2Label: string;
  bar2Pct: number;
  bar2Val: string;
}

function rimContractPct(state: string): { pct: number; label: string } {
  if (state === 'exfil') return { pct: 82, label: 'EXFIL' };
  if (state === 'closed') return { pct: 100, label: 'CLOSED' };
  if (state === 'failed') return { pct: 8, label: 'FAILED' };
  return { pct: 42, label: 'ACTIVE' };
}

function rimInspectInfoFor(actor: RimActor, scene: RimSceneState): RimInspectInfo {
  const self = scene.actors.find((a) => a.isSelf);
  const dist = self ? Math.hypot(actor.x - self.x, actor.z - self.z) : 0;
  const c = privateState?.contract;
  const targetDef = c?.targetId ? npcDefById(c.targetId) : undefined;

  if (actor.kind === 'guard') {
    const gdef = GUARD_DEFS.find((g) => g.id === actor.id);
    if (scene.basement || actor.mood) {
      const mood = actor.mood ?? 'calm';
      const jail = privateState?.jail;
      const status =
        mood === 'watching'
          ? 'WATCHING YOU'
          : mood === 'shakedown'
            ? 'SHAKEDOWN'
            : mood === 'suspicious'
              ? 'SUSPICIOUS'
              : mood === 'asleep'
                ? 'ASLEEP'
                : 'CALM';
      const detail =
        mood === 'watching'
          ? 'Big Tony is staring right at the cell. Act natural when he checks in — or wait for him to settle.'
          : mood === 'shakedown'
            ? 'Big Tony is tearing the cell apart. Sit tight and don’t give anything away.'
            : mood === 'suspicious'
              ? 'Big Tony is getting curious. Keep your escape quiet or distract him.'
              : mood === 'asleep'
                ? 'Big Tony is asleep. His keys are within reach while he snores.'
                : 'Big Tony is half-watching the cell and working through his donuts.';
      const pct = Math.round(clampNumber(jail?.suspicion ?? 0, 0, 100, 0));
      return {
        faction: 'SECURITY · HOLDING CELL B-2',
        name: actor.name,
        role: 'Cell guard · Synergy Security',
        status,
        tone: mood === 'watching' || mood === 'shakedown' ? 'danger' : mood === 'suspicious' ? 'warn' : 'calm',
        detail,
        bar1Label: 'SUSPICION',
        bar1Pct: pct,
        bar1Val: `${pct}%`,
        bar2Label: 'ESCAPE',
        bar2Pct: jail ? Math.round(clampNumber(jail.actionProgress, 0, 1, 0) * 100) : 0,
        bar2Val: jail?.action ? jail.action.toUpperCase() : '—',
      };
    }
    const state = actor.state ?? 'patrol';
    const status = state === 'chase' ? 'CHASING' : state === 'suspicious' ? 'SUSPICIOUS' : 'PATROLLING';
    return {
      faction: 'SYNERGY SECURITY',
      name: actor.name,
      role: gdef ? `Security officer · ${areaDef(actor.area).shortName}` : 'Security officer',
      status,
      tone: state === 'chase' ? 'danger' : state === 'suspicious' ? 'warn' : 'calm',
      detail:
        state === 'chase'
          ? 'Sight cone is red-hot. Break line of sight behind a wall or desk, crouch, and wait for the chase to drop.'
          : state === 'suspicious'
            ? 'Security is getting curious. Slip out of the amber cone before the meter fills.'
            : 'Patrol sight cone. Crouching scales down how quickly you are noticed — walls and tall desks block sight entirely.',
      bar1Label: 'ALERT',
      bar1Pct: state === 'chase' ? 100 : state === 'suspicious' ? 55 : 6,
      bar1Val: status,
      bar2Label: 'DISTANCE',
      bar2Pct: Math.round(Math.max(0, Math.min(1, 1 - dist / 24)) * 100),
      bar2Val: `${Math.round(dist)}m`,
    };
  }

  if (actor.kind === 'npc') {
    const def = npcDefById(actor.id);
    const role = def?.role ?? actor.name;
    if (actor.isTarget) {
      return {
        faction: 'TARGET · SYNERGY STAFF',
        name: actor.name,
        role: role,
        status: 'MARKED FOR REMOVAL',
        tone: 'danger',
        detail: def?.sin ? `The sin: ${def.sin}` : def?.bio ?? 'The contract target. Get close and eliminate.',
        bar1Label: 'DISTANCE',
        bar1Pct: Math.round(Math.max(0, Math.min(1, 1 - dist / 20)) * 100),
        bar1Val: `${Math.round(dist)}m`,
        bar2Label: 'CONTRACT',
        bar2Pct: c ? rimContractPct(c.state).pct : 0,
        bar2Val: c ? rimContractPct(c.state).label : '—',
      };
    }
    return {
      faction: 'SYNERGY STAFF',
      name: actor.name,
      role,
      status: actor.moving ? 'ON THE MOVE' : 'AT THEIR DESK',
      tone: 'calm',
      detail: def?.bio ?? 'A Synergy Dynamics employee going about their day. Stay out of the guards’ sight cones.',
      bar1Label: 'DISTANCE',
      bar1Pct: Math.round(Math.max(0, Math.min(1, 1 - dist / 20)) * 100),
      bar1Val: `${Math.round(dist)}m`,
      bar2Label: 'ROLE',
      bar2Pct: 35,
      bar2Val: 'CIVILIAN',
    };
  }

  const agent = agentDefById(actor.agentId ?? privateState?.agentId ?? selectedAgentId);
  const role = agent?.role ?? 'Operative';
  const isSelf = !!actor.isSelf;
  const status = actor.crouch ? 'CROUCHING' : actor.sprint ? 'SPRINTING' : actor.moving ? 'MOVING' : 'IDLE';
  const heat = Math.round(clampNumber(privateState?.heat ?? 0, 0, 1, 0) * 100);
  let detail = agent?.backstory ?? 'A rogue Synergy operative.';
  let stateLabel = c ? rimContractPct(c.state).label : 'IDLE';
  let statePct = c ? rimContractPct(c.state).pct : 0;
  if (isSelf && c) {
    if (!privateState?.lobbyAccess && currentArea === 'ground' && c.state !== 'exfil' && c.state !== 'closed' && c.state !== 'failed') {
      detail = privateState?.hasId
        ? 'Badge printed. Head to the lobby turnstile and scan your ID to get through security.'
        : 'No contractor badge. Print one at the badge kiosk in the lobby — or find a loose window or the service vent around the grounds.';
    } else if (c.state === 'active' && c.mystery && !c.targetId) {
      detail = `Cold-case contract: read yellow clues to identify the target (${c.cluesFound}/${c.cluesTotal} found).`;
    } else if (c.state === 'active' && targetDef) {
      detail =
        targetDef.area === currentArea
          ? `Target on this floor: ${targetDef.name} (${targetDef.role}). Get close and press E to eliminate.`
          : `Target ${targetDef.name} is on ${areaDef(targetDef.area).shortName}. Take an elevator from the lobby.`;
    } else if (c.state === 'exfil') {
      detail = 'Target is off the org chart. Reach the green extraction elevator in the Ground Floor lobby and cash out.';
    } else if (c.state === 'failed') {
      detail = 'Mission failed — security called 911. Open the Mission Board and pick a new contract.';
    } else if (c.state === 'closed') {
      detail = 'Contract closed. Open the Mission Board to pick your next mission.';
    }
    if (c.mystery && c.state === 'active') {
      stateLabel = `${c.cluesFound}/${c.cluesTotal} CLUES`;
      statePct = Math.round((c.cluesFound / Math.max(1, c.cluesTotal)) * 100);
    }
  } else if (!isSelf) {
    detail = `Co-op agent · ${actor.moving ? 'moving through the office' : 'holding position'}. ${dist.toFixed(0)}m away.`;
    stateLabel = 'CO-OP';
    statePct = 100;
  }
  const jailed = !!privateState && privateState.jail.phase !== 'none' && isSelf;
  return {
    faction: isSelf ? 'YOUR AGENT' : 'CO-OP AGENT',
    name: isSelf ? actor.name : actor.name,
    role,
    status: jailed ? 'LOCKED UP' : status,
    tone: jailed ? 'danger' : actor.crouch ? 'good' : status === 'SPRINTING' || status === 'MOVING' ? 'warn' : 'calm',
    detail,
    bar1Label: isSelf ? 'DETECTION' : 'STATUS',
    bar1Pct: isSelf ? heat : actor.moving ? 80 : 35,
    bar1Val: isSelf ? `${heat}%` : actor.moving ? 'ON FOOT' : 'READY',
    bar2Label: isSelf ? 'CONTRACT' : 'TEAM',
    bar2Pct: isSelf ? statePct : 100,
    bar2Val: isSelf ? stateLabel : 'CO-OP',
  };
}

function updateRimUi(scene: RimSceneState): void {
  const active = joined && !!privateState && !view.menuMode;
  const jailed = !!privateState && privateState.jail.phase !== 'none';
  const hideChrome = !active || jailed || resultOpen || dossierOpen || missionBoardOpen || hudMinimal;
  rimColonistBar.classList.toggle('hidden', hideChrome);
  rimCommandBar.classList.toggle('hidden', hideChrome);
  rimAlertsCard.classList.toggle('hidden', !active || jailed);
  rimInspectCard.classList.toggle('hidden', !active || jailed);
  if (!active) return;

  // clock
  const mins = Math.floor(9 * 60 + (clientTime * 1.5) % (9 * 60));
  const clockText = `DAY 1 · ${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
  setText(rimClock, clockText);

  // colonist bar (players on the current floor)
  const roster = scene.actors.filter((a) => a.kind === 'player');
  const rosterSig = roster
    .map((a) => `${a.key}:${a.name}:${a.color ?? ''}:${a.key === (selectedRimKey ?? '') ? 1 : 0}:${a.isSelf ? 1 : 0}`)
    .join('|');
  if (rimColonistBar.dataset.sig !== rosterSig) {
    rimColonistBar.dataset.sig = rosterSig;
    rimColonistBar.innerHTML = roster
      .map((a) => {
        const selected = a.key === selectedRimKey;
        return `<button type="button" role="listitem" class="rim-colonist${a.isSelf ? ' self' : ''}${selected ? ' selected' : ''}" data-rim-select="${escapeHtml(a.key)}" title="Inspect ${escapeHtml(a.name)}" style="--agent-color:${a.color ?? '#d6b26e'}">
          <canvas width="64" height="64" data-portrait-key="${escapeHtml(a.key)}"></canvas>
          <span>${a.isSelf ? 'You' : escapeHtml(a.name)}</span>
        </button>`;
      })
      .join('');
    for (const cv of rimColonistBar.querySelectorAll<HTMLCanvasElement>('canvas[data-portrait-key]')) {
      const actor = roster.find((a) => a.key === cv.dataset.portraitKey);
      if (actor) rim.renderPortrait(cv, actor);
    }
  }

  // inspect pane
  const selfActor = roster.find((a) => a.isSelf) ?? null;
  const inspectorActor = scene.actors.find((a) => a.key === selectedRimKey) ?? selfActor ?? scene.actors[0] ?? null;
  if (inspectorActor) {
    const info = rimInspectInfoFor(inspectorActor, scene);
    if (rimPortrait.dataset.key !== `${inspectorActor.key}:${inspectorActor.color ?? ''}`) {
      rimPortrait.dataset.key = `${inspectorActor.key}:${inspectorActor.color ?? ''}`;
      rim.renderPortrait(rimPortrait, inspectorActor);
    }
    setText(rimInspectFaction, info.faction);
    setText(rimInspectName, info.name);
    setText(rimInspectRole, info.role);
    setText(rimInspectStatus, info.status);
    rimInspectStatus.className = `rim-status-pill ${info.tone}`;
    setText(rimInspectDetail, info.detail);
    setText(rimBar1Label, info.bar1Label);
    setText(rimBar2Label, info.bar2Label);
    setText(rimBar1Val, info.bar1Val);
    setText(rimBar2Val, info.bar2Val);
    const w1 = `${Math.round(Math.max(0, Math.min(1, info.bar1Pct / 100)) * 100)}%`;
    const w2 = `${Math.round(Math.max(0, Math.min(1, info.bar2Pct / 100)) * 100)}%`;
    if (rimBar1Fill.style.width !== w1) rimBar1Fill.style.width = w1;
    if (rimBar2Fill.style.width !== w2) rimBar2Fill.style.width = w2;
  }

  // alerts
  const alerts: { icon: string; text: string; tone: string }[] = [];
  const c = privateState?.contract;
  if (c) {
    if (currentArea === 'ground' && !privateState?.lobbyAccess && c.state === 'active') {
      alerts.push(
        privateState?.hasId
          ? { icon: '🚧', text: 'Scan badge at lobby turnstile', tone: 'warn' }
          : { icon: '🪪', text: 'Print contractor ID at badge kiosk', tone: 'warn' },
      );
      if (!privateState?.breachVentUsed) alerts.push({ icon: '🪟', text: 'Grounds breach: service vent or loose windows', tone: 'warn' });
    }
    if (privateState?.chased) alerts.push({ icon: '🚨', text: 'Security is chasing you — break line of sight', tone: 'danger' });
    else if ((privateState?.heat ?? 0) >= DETECTION.suspiciousThreshold) {
      alerts.push({ icon: '👁', text: 'Security suspicious — get out of the cone', tone: 'warn' });
    }
    if (c.state === 'exfil') alerts.push({ icon: '🏃', text: 'Extraction ready — lobby elevator', tone: 'good' });
    if (c.state === 'failed') alerts.push({ icon: '📞', text: '911 called — pick a new mission', tone: 'danger' });
    if (c.state === 'closed') alerts.push({ icon: '✅', text: 'Contract closed — pick a mission', tone: 'good' });
    if (c.state === 'active') {
      if (c.mystery && !c.targetId) {
        const here = c.clues.filter((cl) => !cl.collected && cl.area === currentArea).length;
        alerts.push({ icon: '🔎', text: `Read clues to identify target (${c.cluesFound}/${c.cluesTotal})${here ? ` · ${here} on this floor` : ''}`, tone: 'warn' });
      }
      const targetDef = c.targetId ? npcDefById(c.targetId) : undefined;
      if (targetDef) {
        alerts.push(
          targetDef.area === currentArea
            ? { icon: '🎯', text: `Target on this floor: ${targetDef.name}`, tone: 'danger' }
            : { icon: '🎯', text: `Target on ${areaDef(targetDef.area).shortName}: ${targetDef.name}`, tone: 'warn' },
        );
      }
    }
    if (alerts.length === 0) alerts.push({ icon: '◌', text: 'All quiet in the office', tone: 'calm' });
  }
  const alertSig = alerts.slice(0, 4).map((a) => `${a.icon}|${a.text}|${a.tone}`).join('||');
  if (rimAlertList.dataset.sig !== alertSig) {
    rimAlertList.dataset.sig = alertSig;
    rimAlertList.innerHTML = alerts
      .slice(0, 4)
      .map((a) => `<div class="rim-alert ${a.tone}"><span class="rim-alert-ico">${a.icon}</span><span>${escapeHtml(a.text)}</span></div>`)
      .join('');
  }
}

function updateRimTooltip(scene: RimSceneState): void {
  if (!isRimMode() || !joined || isTouch || view.menuMode || settingsOpen || resultOpen || dossierOpen || missionBoardOpen || !hoverRimKey) {
    if (!rimTooltip.classList.contains('hidden')) rimTooltip.classList.add('hidden');
    return;
  }
  const actor = scene.actors.find((a) => a.key === hoverRimKey);
  if (!actor) {
    rimTooltip.classList.add('hidden');
    return;
  }
  const info = rimInspectInfoFor(actor, scene);
  const html = `<b>${escapeHtml(info.name)}</b><span>${escapeHtml(info.role)}</span><em class="${info.tone}">${escapeHtml(info.status)}</em>`;
  if (rimTooltip.dataset.html !== html) {
    rimTooltip.dataset.html = html;
    rimTooltip.innerHTML = html;
  }
  rimTooltip.classList.remove('hidden');
  const x = Math.min(window.innerWidth - 190, rimPointerX + 18);
  const y = Math.max(8, Math.min(window.innerHeight - 80, rimPointerY + 18));
  rimTooltip.style.transform = `translate3d(${Math.max(8, x)}px, ${y}px, 0)`;
}

rimCanvas.addEventListener('mousemove', (e) => {
  if (!isRimMode() || !joined) return;
  rimPointerX = e.clientX;
  rimPointerY = e.clientY;
  hoverRimKey = rim.pickActor(e.clientX, e.clientY);
  if (!hoverRimKey) rimTooltip.classList.add('hidden');
});
rimCanvas.addEventListener('mouseleave', () => {
  hoverRimKey = null;
  rimTooltip.classList.add('hidden');
});
rimCanvas.addEventListener('click', (e) => {
  if (!isRimMode() || !joined || settingsOpen || resultOpen || dossierOpen || missionBoardOpen) return;
  const hit = rim.pickActor(e.clientX, e.clientY);
  selectRimActor(hit ?? (myId ? `p:${myId}` : null));
});

rimColonistBar.addEventListener('click', (e) => {
  const target = e.target as HTMLElement | null;
  const btn = target?.closest<HTMLButtonElement>('[data-rim-select]');
  if (!btn) return;
  const key = btn.dataset.rimSelect;
  if (key) selectRimActor(key);
});

rimCmdMissions.addEventListener('click', () => {
  audio.unlock();
  audio.play('click');
  openMissionBoard();
});
rimCmdDossier.addEventListener('click', () => {
  audio.unlock();
  audio.play('click');
  toggleDossier();
});
rimCmdRecenter.addEventListener('click', () => {
  audio.unlock();
  audio.play('click');
  recenterCamera(true);
});
rimCmdSettings.addEventListener('click', () => {
  audio.unlock();
  audio.play('click');
  openSettings();
});
const rimAlertsCardEl = $('rim-alerts-card');
for (const [card, panel] of [[rimInspectCard, 'inspect'], [rimAlertsCardEl, 'rim-alerts']] as const) {
  const onCardActivate = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('button')) return;
    if (HUD_AUTO_MINIMIZED.has(panel)) reopenHudPanel(panel);
    else markHudActivity(panel);
  };
  card.addEventListener('click', onCardActivate);
  card.querySelector('.rim-inspect-head')?.addEventListener('click', onCardActivate);
  rimAlertsCardEl.querySelector('.rim-card-head')?.addEventListener('click', onCardActivate);
}
toastCloseBtn.addEventListener('click', (event) => {
  event.preventDefault();
  event.stopPropagation();
  dismissToast();
});
toastEl.addEventListener('click', (event) => {
  if ((event.target as HTMLElement | null)?.closest('.toast-close')) return;
  if (toastEl.classList.contains('toast-minimized')) {
    window.clearTimeout(toastTimer);
    toastEl.classList.remove('hidden', 'toast-minimized');
    markHudActivity();
  }
});
interactCloseBtn.addEventListener('click', (event) => {
  event.preventDefault();
  event.stopPropagation();
  hintDismissedSig = lastHintSig;
  interactHint.classList.remove('hint-minimized');
  interactHint.classList.add('hidden');
});
document.getElementById('hud')?.addEventListener('click', (event) => {
  const target = event.target as HTMLElement | null;
  const closeBtn = target?.closest<HTMLButtonElement>('[data-card-close]');
  if (!closeBtn) return;
  event.preventDefault();
  event.stopPropagation();
  const key = closeBtn.dataset.cardClose ?? '';
  if (HUD_AUTO_CARDS.includes(key as HudAutoPanelId)) dismissCard(key);
  audio.unlock();
  audio.play('click');
});

function updateHud(): void {
  autoMinimizeTick(performance.now());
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

  // ---- mission chips
  const mission = you.mission;
  setText(missionChip, `${mission.name.toUpperCase()} · ${mission.difficultyLabel}`);
  const triesWord = mission.triesLeft === 1 ? 'TRY' : 'TRIES';
  setText(triesChip, `${mission.triesLeft}/${mission.triesMax} ${triesWord} LEFT`);
  triesChip.classList.toggle('last', mission.triesLeft <= 1);
  triesChip.dataset.difficulty = String(mission.difficulty);
  missionBtn.disabled = jailed;

  // ---- objective card
  let cardClass = '';
  let kicker = 'ACTIVE CONTRACT';
  let badge = 'TARGET';
  let name = targetDef?.name ?? 'No target';
  let role = targetDef?.role ?? 'Awaiting assignment';
  let status = 'Get close and press <kbd>E</kbd> to eliminate.';
  if (!you.lobbyAccess && c.state !== 'exfil' && c.state !== 'closed' && c.state !== 'failed') {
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
    role = `Identify from ${c.cluesTotal} clues`;
    status = `Find the <b>yellow clues</b> around the office, upper floors, and grounds (${c.cluesFound}/${c.cluesTotal}). Press <kbd>E</kbd> beside a marker to read it and narrow the target down.`;
  } else if (c.state === 'exfil') {
    cardClass = 'exfil';
    kicker = 'EXTRACT NOW';
    badge = 'EXIT';
    const extractWhere = currentArea === 'ground' ? 'the green extraction elevator in the lobby' : 'an elevator down to the Ground Floor lobby';
    status = `Take ${extractWhere} and press <kbd>E</kbd> to cash out.`;
  } else if (c.state === 'failed') {
    cardClass = 'failed';
    kicker = 'MISSION FAILED · 911 CALLED';
    badge = 'FAILED';
    name = 'Contract blown';
    role = `${mission.name} · ${mission.difficultyLabel}`;
    status = 'Security called <b>911</b> on your last try. Open the <b>Mission Board</b> with <kbd>M</kbd> or tap <b>MISSIONS</b> and pick a new mission.';
  } else if (c.state === 'closed') {
    cardClass = 'closed';
    kicker = 'MISSION COMPLETE';
    badge = 'DONE';
    name = 'Contract closed';
    role = `${mission.name} · ${mission.difficultyLabel}`;
    status = 'Open the <b>Mission Board</b> to pick your next mission — or replay this one for a cleaner payout.';
  } else if (targetDef) {
    status =
      targetDef.area !== currentArea
        ? `Target is on <b>${areaDef(targetDef.area).shortName}</b>. Ride an elevator from the lobby, then get close and press <kbd>E</kbd> to eliminate.`
        : `Get close to <b>${escapeHtml(targetDef.name)}</b> and press <kbd>E</kbd> to eliminate. Crouch behind desks to stay hidden.`;
  } else {
    status = 'Your target is unavailable. Finish up and sign another contract.';
  }
  if (objectiveCard.dataset.cls !== cardClass) {
    objectiveCard.classList.remove('checkin', 'id-ready', 'exfil', 'closed', 'mystery', 'failed');
    if (cardClass) objectiveCard.classList.add(cardClass);
    objectiveCard.dataset.cls = cardClass;
  }
  setText(objectiveKicker, kicker);
  setText(targetBadge, badge);
  setText(targetNameEl, name);
  setText(objectiveMiniBadge, badge);
  setText(objectiveMiniText, `${name} · ${kicker}`);
  setText(targetRoleEl, targetDef ? `${targetDef.role} · ${areaDef(targetDef.area).shortName}` : role);
  setHtml(objectiveStatus, status);
  signNextBtn.classList.toggle('hidden', c.state !== 'closed' && c.state !== 'failed');
  setText(signNextBtn, c.state === 'failed' ? 'CHOOSE NEW MISSION' : 'MISSION BOARD');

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
  setText(cashMiniText, `SESSION HAUL · ${formatMoney(you.cash)}`);
  let cashSub = 'Clock in. Cash out.';
  if (c.state === 'active') cashSub = c.ghost ? 'Ghost bonus intact: +$25,000' : 'Ghost bonus lost — stay unseen next time';
  else if (c.state === 'exfil') cashSub = c.ghost ? 'Ghost bonus intact. Get out clean.' : 'Ghost bonus lost. Just get out.';
  else if (c.state === 'closed') cashSub = 'Contract closed. Pick your next mission from the board.';
  else if (c.state === 'failed') cashSub = 'Mission failed — no payout. Pick a new mission.';
  setText(cashSubEl, cashSub);

  // ---- phone chip
  const stashed = you.phoneStashed && !you.phoneUsed && !you.phoneTaken;
  const spent = you.phoneUsed;
  const taken = you.phoneTaken && !you.phoneUsed;
  phoneChip.classList.remove('hiding');
  phoneChip.classList.toggle('stashed', stashed);
  phoneChip.classList.toggle('used', spent);
  phoneChip.classList.toggle('taken', taken);
  let pStatus = 'Burner ready. If security catches you, hide it with the pattern during lockup.';
  let pBtn = 'ON YOU';
  if (spent) {
    pStatus = 'Burner spent. You’ll get a fresh one on your next contract.';
    pBtn = 'SPENT';
  } else if (taken) {
    pStatus = 'Big Tony confiscated this burner. The duct always works.';
    pBtn = 'TAKEN';
  } else if (stashed) {
    pStatus = 'Burner hidden on you. Use it in the cell to call for backup.';
    pBtn = 'HIDDEN ✓';
  } else if (c.state === 'closed' || c.state === 'failed') {
    pStatus = 'Pick a new mission from the board to get a fresh burner.';
    pBtn = 'NO CONTRACT';
  }
  setText(phoneStatusEl, pStatus);
  setHtml(phoneBtn, pBtn);
  phoneBtn.disabled = true;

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
    aSub = 'Down in Holding Cell B-2. The mission is blown — break out, then pick a new one.';
    aPctNum = 0;
  } else if (c.state === 'failed') {
    alertState = 'safe';
    aLabel = 'OFF THE CLOCK';
    aSub = 'Mission failed when security called 911. Pick a new mission from the Mission Board.';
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
  setText(alertMiniText, `${aLabel} · ${aPctNum}%`);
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
  const hintSig = hint ? `${hint.cls ?? ''}|${hint.text}` : '';
  if (hintSig !== lastHintSig) {
    lastHintSig = hintSig;
    hintDismissedSig = '';
  }
  const showHint = !!hint && hintSig !== hintDismissedSig;
  interactHint.classList.toggle('hidden', !showHint);
  for (const cls of ['extract', 'danger', 'clue'] as const) interactHint.classList.toggle(cls, hint?.cls === cls);
  if (hint) setText(interactText, hint.text);
  touchActionBtn.disabled = !hint;
  touchActionBtn.classList.toggle('inactive', !hint);
  setText(touchActionSub, hint ? hint.touchSub : jailed ? 'JAILED' : 'INTERACT');

  // ---- touch controls visibility (phone hiding now lives inside the lockup panel)
  const showTouch = isTouch && joined && !jailed && !resultOpen && !dossierOpen && !missionBoardOpen && !settingsOpen && !view.menuMode;
  if (!showTouch && joyPointer !== null) resetJoystick();
  touchControls.classList.toggle('hidden', !showTouch);

  // ---- dossier
  if (dossierOpen) updateDossierContent();

  // ---- minimap (throttled, and skipped while hidden/collapsed)
  const showMinimap = !hudMinimal && !panelCollapsed.minimap && !jailed;
  const nowMs = performance.now();
  const minimapGap = isTouch ? 85 : 32;
  if (showMinimap && nowMs - minimapLastAt >= minimapGap) {
    minimapLastAt = nowMs;
    minimap.render({
    area: currentArea,
    players: [...playerViews.values()]
      .filter((pv) => pv.area === currentArea)
      .map((pv) => ({
        x: pv.x,
        z: pv.z,
        yaw: pv.yaw,
        color: pv.color,
        self: pv.id === myId,
        jailed: pv.jailed,
      })),
    npcs: [...npcViews.values()]
      .filter((n) => n.area === currentArea)
      .map((n) => ({ id: n.def.id, x: n.x, z: n.z, alive: n.alive })),
    guards: [...guardViews.values()]
      .filter((g) => g.area === currentArea)
      .map((g) => ({ x: g.x, z: g.z, yaw: g.yaw, state: g.state })),
    targetId: c.state === 'active' ? c.targetId : null,
    clues:
      c.state === 'active'
        ? c.clues.filter((cl) => cl.area === currentArea).map((cl) => ({ x: cl.x, z: cl.z, collected: cl.collected }))
        : [],
    time: clientTime,
    });
  }
}

// ------------------------------------------------------------------ main loop

let governorTime = 0;
let governorFrames = 0;
let governorLow = 0;
let governorHigh = 0;
let governorCooldown = 0.8;

function resetFpsGovernor(): void {
  governorTime = 0;
  governorFrames = 0;
  governorLow = 0;
  governorHigh = 0;
  governorCooldown = 0.8;
}

/** Adaptive resolution / outline fallback for the auto quality tier. */
function updateFpsGovernor(dt: number): void {
  if (settings.quality !== 'auto') return;
  governorTime += dt;
  governorFrames += 1;
  governorCooldown = Math.max(0, governorCooldown - dt);
  if (governorTime < 1.25) return;
  const fps = governorFrames / governorTime;
  governorTime = 0;
  governorFrames = 0;
  if (fps < 27) {
    governorHigh = 0;
    governorLow += 1;
    if (governorCooldown > 0) return;
    const scale = view.resolutionScaleFactor;
    if (scale > 0.57) {
      view.setResolutionScale(Math.max(0.55, scale - 0.15));
      governorCooldown = 0.7;
    } else if (governorLow >= 2 && view.outlinesVisible) {
      view.setOutlinesSuppressed(true);
      governorCooldown = 1.5;
    }
  } else if (fps > 54) {
    governorLow = 0;
    governorHigh += 1;
    if (governorCooldown > 0 || governorHigh < 3) return;
    const scale = view.resolutionScaleFactor;
    if (scale < 0.99) {
      view.setResolutionScale(Math.min(1, scale + 0.1));
      governorCooldown = 1;
    }
    governorHigh = 0;
  } else {
    governorLow = 0;
    governorHigh = 0;
  }
}

let lastFrame = performance.now();
let labelAcc = 1;
let edgeAcc = 1;
let hudAcc = 1;
function frame(now: number): void {
  // Keep render/animation dt bounded, but let local prediction cover real wall-clock time on slow
  // frames so the client does not fall behind the 30 Hz server and then visibly snap on release.
  const rawDt = Math.min(1, Math.max(0, (now - lastFrame) / 1000));
  const dt = Math.min(0.05, rawDt);
  lastFrame = now;
  clientTime += dt;

  updateGame(dt, rawDt);
  const self = myId ? playerViews.get(myId) ?? null : null;
  const activeForFollow =
    joined && !!self && !basementActive && !resultOpen && !dossierOpen && !missionBoardOpen && !settingsOpen && self.selfMoving;
  // Adaptive quality governor (auto mode only)
  updateFpsGovernor(dt);
  const rimScene = isRimMode() ? buildRimScene() : null;
  if (rimScene) rim.render(dt, rimScene);
  view.update(
    dt,
    joined && self ? { x: self.x, z: self.z, yaw: self.yaw, moving: activeForFollow } : null,
    basementActive && self ? basementFocus : null,
  );
  // DOM labels/HUD are expensive on phones; canvas pawns stay 60 fps while DOM overlays
  // refresh at a lower cadence (still far above what the eye needs for text/pins).
  labelAcc += rawDt;
  if (labelAcc >= 0.04) {
    labelAcc = 0;
    updateLabels();
  }
  edgeAcc += rawDt;
  if (edgeAcc >= 0.06) {
    edgeAcc = 0;
    updateEdgeIndicators();
  }
  hudAcc += rawDt;
  if (hudAcc >= 0.08) {
    hudAcc = 0;
    if (rimScene) {
      updateRimUi(rimScene);
      updateRimTooltip(rimScene);
    }
    updateHud();
  }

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
  area: currentArea,
  areas: [...AREA_IDS],
  self: myId
    ? (() => {
        const s = playerViews.get(myId);
        return s
          ? {
              x: +s.x.toFixed(2),
              z: +s.z.toFixed(2),
              netX: +s.tx.toFixed(2),
              netZ: +s.tz.toFixed(2),
              area: s.area,
              name: s.name,
              color: s.color,
              jailed: s.jailed,
              agentId: s.agentId,
            }
          : null;
      })()
    : null,
  players: [...playerViews.values()].map((p) => ({
    id: p.id,
    name: p.name,
    agentId: p.agentId,
    area: p.area,
    x: +p.x.toFixed(2),
    z: +p.z.toFixed(2),
    self: p.id === myId,
    jailed: p.jailed,
  })),
  contract: privateState?.contract ?? null,
  mission: privateState?.mission ?? null,
  missions: privateState?.missions ?? [],
  result: privateState?.result ?? null,
  missionBoardOpen,
  cash: privateState?.cash ?? 0,
  heat: privateState?.heat ?? 0,
  chased: privateState?.chased ?? false,
  hasId: privateState?.hasId ?? false,
  lobbyAccess: privateState?.lobbyAccess ?? false,
  breachWindowUsed: privateState?.breachWindowUsed ?? false,
  breachVentUsed: privateState?.breachVentUsed ?? false,
  breachVentArea: privateState?.breachVentArea ?? null,
  phoneStashed: privateState?.phoneStashed ?? false,
  phoneUsed: privateState?.phoneUsed ?? false,
  phoneTaken: privateState?.phoneTaken ?? false,
  camYaw: +view.cameraYaw.toFixed(3),
  cameraPitch: +((view.cameraPitch * 180) / Math.PI).toFixed(2),
  cameraZoom: +view.cameraZoom.toFixed(3),
  cameraDistance: +view.cameraDistance.toFixed(2),
  cameraFov: +view.fieldOfView.toFixed(1),
  autoFollow: view.autoFollowEnabled,
  sensitivity: view.sensitivity,
  cameraMode: cameraModeId,
  cameraModes: CAMERA_MODES.map((mode) => mode.id),
  settings: { ...settings },
  settingsOpen,
  resolutionScale: +view.resolutionScaleFactor.toFixed(2),
  outlinesVisible: view.outlinesVisible,
  quality: view.quality,
  worldsBuilt: view.worldCount,
  worldBatch: view.world.batchStats,
  edgeIndicators: edgeIndicators.indicatorCount,
  touchTutorialOpen: !touchTutorial.classList.contains('hidden'),
  hudMinimal,
  hudPanels: { ...panelCollapsed },
  hudAutoMinimized: [...HUD_AUTO_MINIMIZED],
  hudAutoOpened: [...HUD_AUTO_OPENED],
  hudToastMinimized: toastEl.classList.contains('toast-minimized') || toastEl.classList.contains('hidden'),
  camera: {
    x: +view.camera.position.x.toFixed(2),
    y: +view.camera.position.y.toFixed(2),
    z: +view.camera.position.z.toFixed(2),
  },
  jail: privateState?.jail ?? null,
  basement: basementActive,
  lastBark: lastBark?.text ?? null,
  npcsAlive: [...npcViews.values()].filter((n) => n.alive).length,
  npcsAliveOnArea: [...npcViews.values()].filter((n) => n.alive && n.area === currentArea).length,
  guards: [...guardViews.values()].map((g) => ({
    id: g.def.id,
    area: g.area,
    state: g.state,
    x: +g.x.toFixed(1),
    z: +g.z.toFixed(1),
  })),
  renderer: settings.renderer,
  rim2d: { ...rim.stats },
  rimSelected: selectedRimKey,
  rimInspectName: rimInspectName.textContent,
  rimAlerts: rimAlertList.children.length,
  interactHint: interactHint.classList.contains('hidden') ? '' : interactText.textContent ?? '',
  render: isRimMode()
    ? { calls: rim.stats.drawCalls, triangles: rim.stats.shapes }
    : { calls: view.renderer.info.render.calls, triangles: view.renderer.info.render.triangles },
  menuHidden: menuEl.classList.contains('hidden'),
  resultOpen,
  dossierOpen,
  hudHidden: hudEl.classList.contains('hidden') || appEl.classList.contains('jailed'),
  jailOpen: !jailOverlay.classList.contains('hidden'),
  touchControlsHidden: touchControls.classList.contains('hidden'),
});
