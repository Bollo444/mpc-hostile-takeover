/**
 * RimWorld-inspired 2D top-down presentation layer.
 *
 * The game rules, networking, maps and collision stay exactly as they are; this renderer draws the
 * existing tile maps, roster, guards, clues and effects as a hand-drawn 2D colony-sim diorama.
 */
import {
  BACK_DOOR,
  BREACH_ENTRIES,
  EXTRACT_CENTER,
  FRONT_DOOR,
  GATE_POS,
  KIOSK_POS,
  LOBBY_GATE_X_MAX,
  LOBBY_GATE_X_MIN,
  LOBBY_GATE_Z,
  TILE,
  areaDef,
  charAt,
  isExteriorCell,
  travelPointsIn,
  zoneAtTile,
  type AreaId,
} from '../../shared/map';
import type { ContractState, GuardState } from '../../shared/contracts';
import {
  agentDefById,
  GUARD_DEFS,
  npcDefById,
  type AgentDef,
  type GuardDef,
  type HairStyle,
  type NpcDef,
  type Outfit,
} from '../../shared/roster';
import { BASEMENT } from './basement';

export interface RimActor {
  key: string;
  kind: 'player' | 'npc' | 'guard';
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  area: AreaId;
  moving: boolean;
  crouch?: boolean;
  sprint?: boolean;
  isSelf?: boolean;
  isTarget?: boolean;
  state?: GuardState | string;
  agentId?: string;
  color?: string;
  bulky?: boolean;
  alive?: boolean;
  mood?: string;
}

export interface RimClue {
  id: string;
  x: number;
  z: number;
  label?: string;
  collected?: boolean;
}

export interface RimSceneState {
  area: AreaId;
  menu: boolean;
  basement: boolean;
  selfId: string | null;
  selectedKey: string | null;
  hoverKey: string | null;
  targetId: string | null;
  contractState: ContractState | string;
  hasId: boolean;
  lobbyAccess: boolean;
  clues: RimClue[];
  actors: RimActor[];
  cameraZoom: number;
  basementFocus: { x: number; z: number } | null;
  jailMood?: string;
  time: number;
  dt: number;
}

export interface RimStats {
  drawCalls: number;
  shapes: number;
  tiles: number;
  actors: number;
  scale: number;
  centerX: number;
  centerZ: number;
}

interface RimLook {
  shirt: string;
  accent: string;
  pants: string;
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  glasses: boolean;
  beard?: boolean;
  outfit: Outfit;
  guard: boolean;
  scale: number;
  faction: 'agent' | 'staff' | 'security';
}

interface RimEffect {
  kind: 'ring' | 'text' | 'poof';
  x: number;
  z: number;
  color: string;
  text?: string;
  age: number;
  dur: number;
  maxR: number;
}

const INK = '#211b17';
const PAPER = '#d9cfb7';
const PAPER_DARK = '#b6a98d';
const WALL = '#554c43';
const WALL_TOP = '#6d6257';
const WALL_DEEP = '#3c352f';

const FLOOR: Record<string, string> = {
  break: '#bda984',
  break3: '#c2ad89',
  server: '#8b9992',
  rnd: '#97a39d',
  exec: '#b6a58f',
  exec3: '#bfae94',
  'north-corridor': '#a9a08f',
  corridor: '#afa694',
  hallway: '#a7a197',
  pit: '#c5b38c',
  bullpen: '#c2af89',
  boardroom: '#b3a48d',
  skyboard: '#ad9d88',
  compliance: '#af9e8c',
  finance: '#a7a28e',
  legal: '#b6a78b',
  conference: '#a7a28b',
  marketing: '#b8a394',
  lounge: '#b2a389',
  studio: '#a8a597',
  atrium: '#9faa90',
  skylounge: '#b4a78f',
  foyer: '#c2b28f',
  archive: '#a79880',
  vault: '#a3947b',
  records: '#b09f83',
  lobby: '#c8b48c',
  security: '#8f9898',
  parking: '#6b6966',
  street: '#525357',
  plaza: '#b7a587',
  sidewalk: '#a49e92',
  loading: '#8c8981',
  garden: '#718252',
  grounds: '#718252',
  backalley: '#74726c',
  sidepath: '#99907d',
};

const SKINS = ['#f2c9a5', '#dcae83', '#c38d60', '#9d6a43', '#7a4e32', '#f5d6b8', '#b67f57', '#e8b992'];
const HAIRS = ['#2b211a', '#453324', '#6a4b2d', '#a07744', '#c9a56a', '#1b1b1f', '#8a837b', '#5a2d20'];
const CAR_COLORS = ['#8d5a4e', '#5b7184', '#6d7c58', '#a28b5b', '#7d657d', '#8a8d8f', '#566a66', '#9a6d4f'];

function hash2(col: number, row: number, seed = 0): number {
  const v = Math.sin(col * 127.1 + row * 311.7 + seed * 74.7) * 43758.5453;
  return v - Math.floor(v);
}
function hashStr(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}
function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
function hexToRgb(hex: string): [number, number, number] {
  const raw = hex.replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((x) => x + x).join('') : raw;
  const n = Number.parseInt(full, 16);
  if (!Number.isFinite(n)) return [128, 128, 128];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shade(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = (c: number) =>
    Math.max(0, Math.min(255, Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount))));
  return `rgb(${f(r)}, ${f(g)}, ${f(b)})`;
}
function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}
function fillStroke(ctx: CanvasRenderingContext2D, fill: string, stroke = INK, lw = 0.09): void {
  ctx.fillStyle = fill;
  ctx.fill();
  if (lw > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

/** Procedural top-down renderer: terrain, props, pawns, cones, clues, effects and basement. */
export class RimWorld2DRenderer {
  private ctx: CanvasRenderingContext2D;
  private cacheCanvas: HTMLCanvasElement | null = null;
  private cacheCtx: CanvasRenderingContext2D | null = null;
  private cacheArea: AreaId | null = null;
  private cacheScale = 0;
  private dpr = 1;
  private vw = 1;
  private vh = 1;
  private centerX = 64;
  private centerZ = 48;
  private focusX = 64;
  private focusZ = 48;
  private panX = 0;
  private panZ = 0;
  private scale = 28;
  private initialised = false;
  private clock = 0;
  private lastActors: RimActor[] = [];
  private lastArea: AreaId = 'ground';
  private lastBasement = false;
  private effects: RimEffect[] = [];
  private statsValue: RimStats = { drawCalls: 0, shapes: 0, tiles: 0, actors: 0, scale: 28, centerX: 64, centerZ: 48 };

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('2D canvas context unavailable');
    this.ctx = ctx;
    this.resize();
  }

  get stats(): RimStats {
    return this.statsValue;
  }

  resize(): void {
    this.vw = Math.max(1, window.innerWidth);
    this.vh = Math.max(1, window.innerHeight);
    // Retro colony-sim art reads fine at CSS resolution; capping DPR keeps 2D canvas work
    // small on high-density phones so input/prediction frames stay responsive.
    this.dpr = 1;
    this.canvas.width = Math.max(1, Math.round(this.vw * this.dpr));
    this.canvas.height = Math.max(1, Math.round(this.vh * this.dpr));
  }

  /** Pan the 2D camera by screen pixels (RimWorld-style drag/pan). */
  panBy(dxPixels: number, dyPixels: number): void {
    if (this.lastArea && !this.lastBasement) {
      this.panX = clamp(this.panX - dxPixels / this.scale, -22, 22);
      this.panZ = clamp(this.panZ - dyPixels / this.scale, -16, 16);
    }
  }

  recenter(): void {
    this.panX = 0;
    this.panZ = 0;
  }

  /** Screen-space projection for DOM labels (y is treated as height above the floor). */
  projectPoint(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    const raw = this.projectRaw(x, z);
    const py = raw.y - y * this.scale * 0.52;
    const visible = raw.x > -60 && raw.x < this.vw + 60 && py > -60 && py < this.vh + 80;
    return { x: raw.x, y: py, visible };
  }

  projectRaw(x: number, z: number): { x: number; y: number } {
    return {
      x: this.vw / 2 + (x - this.centerX) * this.scale,
      y: this.vh / 2 + (z - this.centerZ) * this.scale,
    };
  }

  pickActor(clientX: number, clientY: number): string | null {
    const wx = this.centerX + (clientX - this.vw / 2) / this.scale;
    const wz = this.centerZ + (clientY - this.vh / 2) / this.scale;
    let best: RimActor | null = null;
    let bestD = 1.45;
    for (const actor of this.lastActors) {
      if (actor.alive === false) continue;
      const d = Math.hypot(actor.x - wx, actor.z - wz);
      if (d < bestD) {
        bestD = d;
        best = actor;
      }
    }
    return best?.key ?? null;
  }

  actorByKey(key: string | null): RimActor | null {
    if (!key) return null;
    return this.lastActors.find((a) => a.key === key) ?? null;
  }

  // ------------------------------------------------------------------ effects

  effectEliminate(x: number, z: number, mine: boolean): void {
    this.effects.push({ kind: 'ring', x, z, color: '#cf5b48', age: 0, dur: 0.85, maxR: 1.9 });
    this.effects.push({ kind: 'poof', x, z, color: '#d8cfb8', age: 0, dur: 0.6, maxR: 1.2 });
    this.effects.push({ kind: 'text', x, z, color: '#f0d8a8', text: mine ? 'TARGET DOWN' : 'DOWN', age: 0, dur: 1.3, maxR: 0 });
  }

  effectCaught(x: number, z: number): void {
    this.effects.push({ kind: 'ring', x, z, color: '#d6a64a', age: 0, dur: 0.75, maxR: 1.7 });
    this.effects.push({ kind: 'text', x, z, color: '#f0c16c', text: 'CAUGHT!', age: 0, dur: 1.2, maxR: 0 });
  }

  effectContract(x: number, z: number, text: string): void {
    this.effects.push({ kind: 'ring', x, z, color: '#e2bd62', age: 0, dur: 1.1, maxR: 2.3 });
    this.effects.push({ kind: 'text', x, z, color: '#f4d98f', text, age: 0, dur: 1.7, maxR: 0 });
  }

  // ---------------------------------------------------------------- main loop

  render(dt: number, state: RimSceneState): void {
    this.clock += dt;
    if (!this.initialised || this.canvas.width !== Math.round(this.vw * this.dpr) || this.canvas.height !== Math.round(this.vh * this.dpr)) {
      this.resize();
      this.initialised = true;
    }
    if (this.vw !== window.innerWidth || this.vh !== window.innerHeight) this.resize();

    this.lastActors = state.actors;
    this.lastArea = state.area;
    this.lastBasement = state.basement;
    this.updateCamera(dt, state);
    this.updateEffects(dt);

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#171412';
    ctx.fillRect(0, 0, this.vw, this.vh);

    this.statsValue = {
      drawCalls: 0,
      shapes: 0,
      tiles: 0,
      actors: 0,
      scale: +this.scale.toFixed(2),
      centerX: +this.centerX.toFixed(2),
      centerZ: +this.centerZ.toFixed(2),
    };

    ctx.save();
    ctx.translate(this.vw / 2, this.vh / 2);
    ctx.scale(this.scale, this.scale);
    ctx.translate(-this.centerX, -this.centerZ);

    if (state.basement) {
      this.drawBasement(state);
      this.drawActors(state);
    } else {
      this.drawOffice(state);
      this.drawClues(state);
      this.drawCones(state);
      this.drawActors(state);
    }
    this.drawEffects();
    ctx.restore();
  }

  private inView(x: number, z: number, margin = 0): boolean {
    const halfW = this.vw / (2 * this.scale) + margin;
    const halfH = this.vh / (2 * this.scale) + margin;
    return x > this.centerX - halfW && x < this.centerX + halfW && z > this.centerZ - halfH && z < this.centerZ + halfH;
  }

  private updateCamera(dt: number, state: RimSceneState): void {
    const w = this.vw;
    const h = this.vh;
    const self = state.actors.find((a) => a.isSelf) ?? null;
    let base = 0;
    if (state.basement) {
      base = Math.min(w / 20, h / 14);
    } else if (w < 640) {
      base = Math.min(w / 25, h / 35);
    } else {
      base = Math.min(w / 42, h / 27);
    }
    const zoom = clamp(state.cameraZoom || 1, 0.45, 1.8);
    const targetScale = (base / zoom) * (state.menu ? 1.02 : 1);
    if (!this.initialised) {
      this.scale = targetScale;
      this.initialised = true;
    } else {
      this.scale += (targetScale - this.scale) * (1 - Math.exp(-dt * 10));
    }

    if (state.menu) {
      const t = this.clock;
      this.focusX = 64 + Math.sin(t * 0.075) * 9.5;
      this.focusZ = 48 + Math.cos(t * 0.055) * 6.5;
      this.panX = 0;
      this.panZ = 0;
      const k = 1 - Math.exp(-dt * 2.2);
      this.centerX += (this.focusX - this.centerX) * k;
      this.centerZ += (this.focusZ - this.centerZ) * k;
      return;
    }

    if (state.basement) {
      const bf = state.basementFocus ?? { x: BASEMENT.x + BASEMENT.focusX, z: BASEMENT.z + BASEMENT.focusZ };
      this.panX = 0;
      this.panZ = 0;
      const k = 1 - Math.exp(-dt * 6);
      this.focusX += (bf.x - this.focusX) * k;
      this.focusZ += (bf.z - this.focusZ) * k;
      this.centerX = this.focusX;
      this.centerZ = this.focusZ;
      return;
    }

    const tx = self ? self.x : 64;
    const tz = self ? self.z : 48;
    if (!self) {
      const k = 1 - Math.exp(-dt * 2.5);
      this.focusX += (tx - this.focusX) * k;
      this.focusZ += (tz - this.focusZ) * k;
    } else {
      const k = 1 - Math.exp(-dt * 16);
      this.focusX += (tx - this.focusX) * k;
      this.focusZ += (tz - this.focusZ) * k;
    }
    // Panning around to inspect the office decays back to the agent once they move.
    if (self?.moving) {
      const decay = Math.exp(-dt * 4.5);
      this.panX *= decay;
      this.panZ *= decay;
    }
    const targetX = this.focusX + this.panX;
    const targetZ = this.focusZ + this.panZ;
    const k = 1 - Math.exp(-dt * 15);
    this.centerX += (targetX - this.centerX) * k;
    this.centerZ += (targetZ - this.centerZ) * k;

    const def = areaDef(state.area);
    const worldW = def.cols * TILE;
    const worldH = def.rowsCount * TILE;
    this.centerX = clamp(this.centerX, -4, worldW + 4);
    this.centerZ = clamp(this.centerZ, -4, worldH + 4);
  }

  private updateEffects(dt: number): void {
    for (const e of this.effects) e.age += dt;
    this.effects = this.effects.filter((e) => e.age < e.dur);
  }

  // ------------------------------------------------------------ office terrain

  private visibleBounds(area: AreaId, margin = 2): { c0: number; c1: number; r0: number; r1: number; def: ReturnType<typeof areaDef> } {
    const def = areaDef(area);
    const halfW = this.vw / (2 * this.scale);
    const halfH = this.vh / (2 * this.scale);
    const c0 = clamp(Math.floor((this.centerX - halfW) / TILE) - margin, 0, def.cols - 1);
    const c1 = clamp(Math.ceil((this.centerX + halfW) / TILE) + margin, 0, def.cols - 1);
    const r0 = clamp(Math.floor((this.centerZ - halfH) / TILE) - margin, 0, def.rowsCount - 1);
    const r1 = clamp(Math.ceil((this.centerZ + halfH) / TILE) + margin, 0, def.rowsCount - 1);
    return { c0, c1, r0, r1, def };
  }

  /** Rebuild the cached static tile + prop layer for an area (world-unit rendered offscreen). */
  private ensureStaticCache(area: AreaId): void {
    const def = areaDef(area);
    const w = this.vw;
    const h = this.vh;
    const base = w < 640 ? Math.min(w / 25, h / 35) : Math.min(w / 42, h / 27);
    const cs = clamp(Math.round(base * 0.78), 13, 22);
    if (this.cacheCanvas && this.cacheArea === area && this.cacheScale === cs) return;
    const margin = 2;
    const worldW = def.cols * TILE + margin * 2;
    const worldH = def.rowsCount * TILE + margin * 2;
    if (!this.cacheCanvas) {
      this.cacheCanvas = document.createElement('canvas');
      this.cacheCtx = this.cacheCanvas.getContext('2d');
    }
    if (!this.cacheCtx || !this.cacheCanvas) return;
    this.cacheCanvas.width = Math.max(1, Math.round(worldW * cs));
    this.cacheCanvas.height = Math.max(1, Math.round(worldH * cs));
    const cacheCtx = this.cacheCtx;
    const prevCtx = this.ctx;
    const prevStats = this.statsValue;
    const dummy: RimStats = { drawCalls: 0, shapes: 0, tiles: 0, actors: 0, scale: 0, centerX: 0, centerZ: 0 };
    this.statsValue = dummy;
    this.ctx = cacheCtx;
    cacheCtx.setTransform(1, 0, 0, 1, 0, 0);
    cacheCtx.clearRect(0, 0, this.cacheCanvas.width, this.cacheCanvas.height);
    cacheCtx.setTransform(cs, 0, 0, cs, margin * cs, margin * cs);
    // pass 1: floor
    for (let row = 0; row < def.rowsCount; row++) {
      for (let col = 0; col < def.cols; col++) {
        const ch = charAt(col, row, area);
        if (ch === '#') continue;
        this.drawFloor(col, row, ch, area);
      }
    }
    // pass 2: walls
    for (let row = 0; row < def.rowsCount; row++) {
      for (let col = 0; col < def.cols; col++) {
        if (charAt(col, row, area) === '#') this.drawWall(col, row, area, def.rowsCount - 1 === row);
      }
    }
    // pass 3: props and furniture
    for (let row = 0; row < def.rowsCount; row++) {
      for (let col = 0; col < def.cols; col++) {
        const ch = charAt(col, row, area);
        if (ch === '#' || ch === '.' || ch === ',' || ch === ':' || ch === 'X' || ch === '~') continue;
        this.drawProp(col, row, ch, area);
      }
    }
    cacheCtx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx = prevCtx;
    this.statsValue = prevStats;
    this.cacheArea = area;
    this.cacheScale = cs;
  }

  private drawOffice(state: RimSceneState): void {
    const ctx = this.ctx;
    const area = state.area;
    const def = areaDef(area);
    const outsideMap = def.outdoor;

    // dark outer ground outside the map so edges feel like a diorama
    if (outsideMap) {
      ctx.fillStyle = '#252a27';
      ctx.fillRect(this.centerX - 240, this.centerZ - 240, 480, 480);
    }

    this.ensureStaticCache(area);
    {
      const b = this.visibleBounds(area, 0);
      const visibleTiles = (b.c1 - b.c0 + 1) * (b.r1 - b.r0 + 1);
      this.statsValue.tiles += visibleTiles;
      this.statsValue.shapes += visibleTiles;
      this.statsValue.drawCalls += 1;
    }
    if (this.cacheCanvas) {
      const margin = 2;
      const halfW = this.vw / (2 * this.scale) + 0.5;
      const halfH = this.vh / (2 * this.scale) + 0.5;
      const left = Math.max(-margin, this.centerX - halfW);
      const right = Math.min(def.cols * TILE + margin, this.centerX + halfW);
      const top = Math.max(-margin, this.centerZ - halfH);
      const bottom = Math.min(def.rowsCount * TILE + margin, this.centerZ + halfH);
      if (right > left && bottom > top) {
        const cs = this.cacheScale;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(
          this.cacheCanvas,
          (left + margin) * cs,
          (top + margin) * cs,
          (right - left) * cs,
          (bottom - top) * cs,
          left,
          top,
          right - left,
          bottom - top,
        );
      }
    }
    // landmarks stay dynamic so gates, kiosks and extraction pulse react to state
    this.drawLandmarks(state);
    // subtle floor border/trim
    ctx.strokeStyle = 'rgba(20, 15, 11, 0.75)';
    ctx.lineWidth = 0.35;
    ctx.strokeRect(0.1, 0.1, def.cols * TILE - 0.2, def.rowsCount * TILE - 0.2);
  }

  private drawFloor(col: number, row: number, ch: string, area: AreaId): void {
    const ctx = this.ctx;
    const x = col * TILE;
    const z = row * TILE;
    const def = areaDef(area);
    const outside = def.outdoor && isExteriorCell(area, col, row);
    const zone = zoneAtTile(area, col, row);
    const hash = hash2(col, row);
    this.statsValue.tiles += 1;
    this.statsValue.shapes += 1;

    if (ch === '~') {
      ctx.fillStyle = '#4f7e8e';
      ctx.fillRect(x, z, TILE, TILE);
      ctx.fillStyle = 'rgba(190, 228, 224, 0.28)';
      const wave = 0.35 + hash * 0.9;
      ctx.fillRect(x + wave, z + 0.45 + hash * 0.5, 0.8, 0.07);
      ctx.fillRect(x + wave * 0.4, z + 1.15, 0.6, 0.06);
      ctx.strokeStyle = 'rgba(28, 48, 54, 0.55)';
      ctx.lineWidth = 0.08;
      ctx.strokeRect(x + 0.04, z + 0.04, TILE - 0.08, TILE - 0.08);
      return;
    }

    if (ch === 'X' && area === 'ground') {
      ctx.fillStyle = '#5f7a5e';
      ctx.fillRect(x, z, TILE, TILE);
      ctx.fillStyle = 'rgba(224, 198, 116, 0.28)';
      ctx.fillRect(x + 0.2, z + 0.2, TILE - 0.4, TILE - 0.4);
      ctx.strokeStyle = 'rgba(235, 206, 124, 0.55)';
      ctx.lineWidth = 0.08;
      ctx.strokeRect(x + 0.28, z + 0.28, TILE - 0.56, TILE - 0.56);
      return;
    }

    let color = FLOOR[zone] ?? (outside ? '#728353' : '#b4a88f');
    // gentle per-tile variation and seam pattern
    if (outside) {
      if (zone === 'street') {
        ctx.fillStyle = color;
        ctx.fillRect(x, z, TILE, TILE);
        ctx.fillStyle = 'rgba(255,255,255,0.025)';
        ctx.fillRect(x, z + hash * TILE, TILE, 0.04);
        if (row === 46) {
          ctx.fillStyle = 'rgba(222, 196, 106, 0.55)';
          ctx.fillRect(x, z + 0.94, TILE, 0.12);
        }
      } else if (zone === 'sidewalk') {
        color = hash > 0.5 ? '#a7a195' : '#9f998d';
        ctx.fillStyle = color;
        ctx.fillRect(x, z, TILE, TILE);
        ctx.strokeStyle = 'rgba(50, 45, 38, 0.16)';
        ctx.lineWidth = 0.05;
        ctx.beginPath();
        ctx.moveTo(x, z + TILE / 2);
        ctx.lineTo(x + TILE, z + TILE / 2);
        ctx.moveTo(x + TILE / 2, z);
        ctx.lineTo(x + TILE / 2, z + TILE);
        ctx.stroke();
      } else if (zone === 'parking') {
        ctx.fillStyle = color;
        ctx.fillRect(x, z, TILE, TILE);
        ctx.strokeStyle = 'rgba(225, 214, 190, 0.22)';
        ctx.lineWidth = 0.06;
        if (col % 2 === 0) {
          ctx.beginPath();
          ctx.moveTo(x + 0.06, z);
          ctx.lineTo(x + 0.06, z + TILE);
          ctx.stroke();
        }
      } else if (zone === 'plaza') {
        color = (col + row) % 2 === 0 ? '#bba98b' : '#b3a184';
        ctx.fillStyle = color;
        ctx.fillRect(x, z, TILE, TILE);
        ctx.strokeStyle = 'rgba(52, 43, 32, 0.12)';
        ctx.lineWidth = 0.045;
        ctx.strokeRect(x + 0.02, z + 0.02, TILE - 0.04, TILE - 0.04);
      } else if (zone === 'loading' || zone === 'backalley') {
        ctx.fillStyle = color;
        ctx.fillRect(x, z, TILE, TILE);
        ctx.strokeStyle = 'rgba(35, 31, 27, 0.18)';
        ctx.lineWidth = 0.05;
        ctx.beginPath();
        ctx.moveTo(x, z + 1);
        ctx.lineTo(x + TILE, z + 1);
        ctx.stroke();
      } else {
        // grass / garden / grounds
        const greens = ['#718252', '#6b7d4d', '#788a58', '#6d7f4f'];
        ctx.fillStyle = greens[Math.floor(hash * greens.length)] ?? '#718252';
        ctx.fillRect(x, z, TILE, TILE);
        ctx.strokeStyle = 'rgba(42, 58, 30, 0.35)';
        ctx.lineWidth = 0.055;
        for (let i = 0; i < 2; i++) {
          const gx = x + 0.3 + hash2(col, row, i + 3) * 1.4;
          const gz = z + 0.35 + hash2(col, row, i + 9) * 1.3;
          ctx.beginPath();
          ctx.moveTo(gx, gz + 0.18);
          ctx.lineTo(gx - 0.08, gz);
          ctx.moveTo(gx, gz + 0.18);
          ctx.lineTo(gx + 0.09, gz + 0.02);
          ctx.stroke();
        }
      }
      return;
    }

    // interior floors: base color + subtle plank/carpet texture
    ctx.fillStyle = color;
    ctx.fillRect(x, z, TILE, TILE);
    const tint = hash > 0.5 ? 0.025 : -0.025;
    ctx.fillStyle = tint > 0 ? 'rgba(255, 244, 214, 0.035)' : 'rgba(30, 22, 14, 0.035)';
    ctx.fillRect(x, z, TILE, TILE);
    if (zone === 'server' || zone === 'rnd' || zone === 'security') {
      ctx.strokeStyle = 'rgba(28, 35, 38, 0.16)';
      ctx.lineWidth = 0.045;
      ctx.strokeRect(x + 0.12, z + 0.12, TILE - 0.24, TILE - 0.24);
    } else {
      ctx.strokeStyle = 'rgba(54, 42, 28, 0.10)';
      ctx.lineWidth = 0.045;
      ctx.beginPath();
      ctx.moveTo(x, z + TILE / 2);
      ctx.lineTo(x + TILE, z + TILE / 2);
      ctx.moveTo(x + TILE / 2, z);
      ctx.lineTo(x + TILE / 2, z + TILE);
      ctx.stroke();
    }
    // zone boundary trim
    const zoneRight = col + 1 < areaDef(area).cols ? zoneAtTile(area, col + 1, row) : zone;
    const zoneDown = row + 1 < areaDef(area).rowsCount ? zoneAtTile(area, col, row + 1) : zone;
    if (zoneRight !== zone) {
      ctx.fillStyle = 'rgba(52, 40, 27, 0.22)';
      ctx.fillRect(x + TILE - 0.06, z, 0.06, TILE);
    }
    if (zoneDown !== zone) {
      ctx.fillStyle = 'rgba(52, 40, 27, 0.22)';
      ctx.fillRect(x, z + TILE - 0.06, TILE, 0.06);
    }
  }

  private drawWall(col: number, row: number, area: AreaId, southEdge: boolean): void {
    const ctx = this.ctx;
    const x = col * TILE;
    const z = row * TILE;
    const hash = hash2(col, row, 2);
    this.statsValue.shapes += 1;
    this.statsValue.drawCalls += 1;
    const outside = areaDef(area).outdoor && isExteriorCell(area, col, row);
    ctx.fillStyle = outside ? '#59554d' : WALL;
    ctx.fillRect(x, z, TILE, TILE);
    // top/left light edge and bottom/right underside shadow
    ctx.fillStyle = outside ? '#746e62' : WALL_TOP;
    ctx.fillRect(x, z, TILE, 0.24);
    ctx.fillRect(x, z, 0.18, TILE);
    ctx.fillStyle = outside ? '#3f3c36' : WALL_DEEP;
    ctx.fillRect(x, z + TILE - (southEdge ? 0.16 : 0.3), TILE, southEdge ? 0.16 : 0.3);
    ctx.fillRect(x + TILE - 0.18, z, 0.18, TILE);
    if (!southEdge) {
      ctx.fillStyle = 'rgba(20, 15, 11, 0.28)';
      ctx.fillRect(x + TILE, z + TILE * 0.55, TILE * 0.18, TILE * 0.55);
    }
    // block seam / stone variation
    if (hash > 0.62) {
      ctx.strokeStyle = 'rgba(25, 19, 14, 0.25)';
      ctx.lineWidth = 0.045;
      ctx.beginPath();
      ctx.moveTo(x + 0.15, z + TILE * 0.56);
      ctx.lineTo(x + TILE - 0.15, z + TILE * 0.56);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(24, 18, 13, 0.7)';
    ctx.lineWidth = 0.07;
    ctx.strokeRect(x + 0.035, z + 0.035, TILE - 0.07, TILE - 0.07);
  }

  private drawProp(col: number, row: number, ch: string, area: AreaId): void {
    const ctx = this.ctx;
    const x = col * TILE;
    const z = row * TILE;
    const cx = x + TILE / 2;
    const cz = z + TILE / 2;
    const def = areaDef(area);
    const outside = def.outdoor && isExteriorCell(area, col, row);
    const zone = zoneAtTile(area, col, row);
    const h1 = hash2(col, row, 5);
    const h2 = hash2(col, row, 11);
    this.statsValue.shapes += 1;
    this.statsValue.drawCalls += 1;

    // soft contact shadow shared by all props
    ctx.fillStyle = 'rgba(15, 11, 8, 0.24)';
    ctx.beginPath();
    ctx.ellipse(cx + 0.14, cz + 0.28, 0.78, 0.48, 0, 0, Math.PI * 2);
    ctx.fill();

    if (ch === 'p') {
      if (outside) {
        // big tree canopy with layered foliage
        const r = 1.15 + h1 * 0.35;
        ctx.fillStyle = 'rgba(17, 22, 12, 0.3)';
        ctx.beginPath();
        ctx.ellipse(cx + 0.35, cz + 0.45, r, r * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#4e3925';
        ctx.beginPath();
        ctx.arc(cx, cz + 0.15, 0.22, 0, Math.PI * 2);
        ctx.fill();
        const greens = ['#4d6b38', '#5b7b42', '#678a4a', '#426032'];
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2 + h1 * 3;
          const rx = cx + Math.cos(a) * r * 0.38;
          const rz = cz + Math.sin(a) * r * 0.3;
          ctx.fillStyle = greens[i % greens.length]!;
          ctx.beginPath();
          ctx.arc(rx, rz, r * (0.52 + (i % 2) * 0.1), 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(24, 36, 16, 0.55)';
          ctx.lineWidth = 0.06;
          ctx.stroke();
        }
        ctx.fillStyle = '#7d9c57';
        ctx.beginPath();
        ctx.arc(cx - 0.28, cz - 0.38, r * 0.34, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // potted office plant
        ctx.fillStyle = '#8e5a3e';
        rr(ctx, cx - 0.32, cz - 0.05, 0.64, 0.56, 0.1);
        fillStroke(ctx, '#8e5a3e', INK, 0.07);
        ctx.fillStyle = '#4f6f3f';
        for (let i = 0; i < 4; i++) {
          const a = -Math.PI / 2 + (i - 1.5) * 0.55;
          ctx.beginPath();
          ctx.ellipse(cx + Math.cos(a) * 0.34, cz - 0.24 + Math.sin(a) * 0.24, 0.16, 0.4, a + Math.PI / 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#31492a';
          ctx.lineWidth = 0.045;
          ctx.stroke();
        }
      }
      return;
    }

    if (ch === 'h') {
      // hedge block
      ctx.fillStyle = '#3f592f';
      rr(ctx, x + 0.12, z + 0.18, TILE - 0.24, TILE - 0.35, 0.28);
      ctx.fill();
      ctx.strokeStyle = '#26381d';
      ctx.lineWidth = 0.09;
      ctx.stroke();
      ctx.fillStyle = '#577744';
      for (let i = 0; i < 4; i++) {
        const bx = x + 0.4 + hash2(col, row, i + 21) * 1.2;
        const bz = z + 0.45 + hash2(col, row, i + 31) * 1.05;
        ctx.beginPath();
        ctx.arc(bx, bz, 0.27, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#6e8f53';
      ctx.beginPath();
      ctx.arc(x + 0.65, z + 0.6, 0.16, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    if (ch === 'c') {
      if (outside) {
        if (zone === 'loading' || zone === 'backalley' || zone === 'sidepath') {
          // dumpster / shipping crate / delivery crates
          const blue = h1 > 0.45;
          ctx.fillStyle = blue ? '#475f6a' : '#6a5a45';
          rr(ctx, x + 0.22, z + 0.22, TILE - 0.44, TILE - 0.48, 0.12);
          fillStroke(ctx, blue ? '#4f6c78' : '#77644c', INK, 0.08);
          ctx.fillStyle = 'rgba(255,255,255,0.12)';
          ctx.fillRect(x + 0.34, z + 0.34, TILE - 0.68, 0.2);
          ctx.strokeStyle = 'rgba(20,15,10,0.4)';
          ctx.lineWidth = 0.06;
          ctx.beginPath();
          ctx.moveTo(x + 0.36, z + 1.16);
          ctx.lineTo(x + TILE - 0.36, z + 1.16);
          ctx.stroke();
        } else {
          // outdoor container / truck trailer corner
          ctx.fillStyle = '#7d745e';
          rr(ctx, x + 0.14, z + 0.18, TILE - 0.28, TILE - 0.34, 0.14);
          fillStroke(ctx, '#8f856d', INK, 0.08);
          ctx.strokeStyle = 'rgba(30,24,18,0.3)';
          ctx.lineWidth = 0.05;
          for (let i = 1; i < 3; i++) {
            ctx.beginPath();
            ctx.moveTo(x + 0.3, z + 0.18 + (i * (TILE - 0.34)) / 3);
            ctx.lineTo(x + TILE - 0.3, z + 0.18 + (i * (TILE - 0.34)) / 3);
            ctx.stroke();
          }
        }
      } else if (zone === 'server' || zone === 'rnd') {
        // server rack
        ctx.fillStyle = '#343e42';
        rr(ctx, x + 0.26, z + 0.18, TILE - 0.52, TILE - 0.36, 0.1);
        fillStroke(ctx, '#3c474b', INK, 0.08);
        ctx.fillStyle = 'rgba(141, 201, 180, 0.8)';
        for (let i = 0; i < 4; i++) ctx.fillRect(x + 0.42, z + 0.38 + i * 0.34, 0.12 + ((i + col) % 2) * 0.1, 0.08);
        ctx.fillStyle = 'rgba(214, 178, 96, 0.8)';
        ctx.fillRect(x + 1.28, z + 0.38, 0.08, 0.08);
      } else {
        // filing cabinet / wardrobe / storage
        const wood = zone === 'exec' || zone === 'exec3' || zone === 'legal' || zone === 'finance' || zone === 'archive' || zone === 'records' || zone === 'vault';
        ctx.fillStyle = wood ? '#796248' : '#8a877b';
        rr(ctx, x + 0.26, z + 0.2, TILE - 0.52, TILE - 0.4, 0.09);
        fillStroke(ctx, wood ? h1 > 0.5 ? '#7c654a' : '#6e5a43' : '#918e82', INK, 0.08);
        ctx.strokeStyle = 'rgba(28,21,15,0.4)';
        ctx.lineWidth = 0.055;
        ctx.beginPath();
        ctx.moveTo(x + 0.3, z + 1);
        ctx.lineTo(x + TILE - 0.3, z + 1);
        ctx.stroke();
        ctx.fillStyle = '#c9b37a';
        ctx.fillRect(x + 0.92, z + 0.82, 0.16, 0.07);
        ctx.fillRect(x + 0.92, z + 1.18, 0.16, 0.07);
      }
      return;
    }

    if (ch === 'd') {
      if (outside) {
        // parked car
        const carColor = CAR_COLORS[Math.floor(h1 * CAR_COLORS.length)] ?? '#7d657d';
        ctx.fillStyle = 'rgba(12, 10, 8, 0.32)';
        rr(ctx, x + 0.3, z + 0.38, TILE - 0.42, TILE - 0.2, 0.35);
        ctx.fill();
        rr(ctx, x + 0.26, z + 0.18, TILE - 0.52, TILE - 0.36, 0.36);
        fillStroke(ctx, carColor, INK, 0.09);
        // windshield & roof
        rr(ctx, x + 0.46, z + 0.46, TILE - 0.92, 0.42, 0.12);
        fillStroke(ctx, shade(carColor, -0.45), INK, 0.05);
        ctx.fillStyle = 'rgba(182, 211, 214, 0.35)';
        ctx.fillRect(x + 0.54, z + 0.54, TILE - 1.08, 0.12);
        rr(ctx, x + 0.44, z + 1.08, TILE - 0.88, 0.42, 0.12);
        fillStroke(ctx, shade(carColor, -0.38), INK, 0.05);
        ctx.fillStyle = '#d9c27a';
        ctx.fillRect(x + 0.38, z + 0.96, 0.12, 0.14);
        ctx.fillRect(x + TILE - 0.5, z + 0.96, 0.12, 0.14);
      } else {
        // office desk with monitor and papers
        const wood = zone === 'exec' || zone === 'exec3' || zone === 'boardroom' || zone === 'skyboard' || zone === 'legal' || zone === 'finance';
        const deskColor = wood ? '#7f5d3f' : h1 > 0.5 ? '#8f714a' : '#876a45';
        rr(ctx, x + 0.2, z + 0.35, TILE - 0.4, TILE - 0.72, 0.14);
        fillStroke(ctx, deskColor, INK, 0.085);
        ctx.fillStyle = 'rgba(255, 232, 185, 0.16)';
        ctx.fillRect(x + 0.3, z + 0.44, TILE - 0.6, 0.14);
        // monitor + papers
        if (h2 > 0.25) {
          rr(ctx, x + 0.55, z + 0.58, 0.62, 0.38, 0.07);
          fillStroke(ctx, '#343b3d', INK, 0.06);
          ctx.fillStyle = h2 > 0.7 ? '#8ec2b3' : '#d3b974';
          ctx.fillRect(x + 0.63, z + 0.65, 0.46, 0.18);
        }
        ctx.fillStyle = '#e3d8bd';
        ctx.save();
        ctx.translate(x + 1.28, z + 0.86);
        ctx.rotate((h1 - 0.5) * 0.5);
        ctx.fillRect(-0.2, -0.16, 0.4, 0.32);
        ctx.restore();
      }
      return;
    }

    if (ch === 't') {
      if (outside) {
        // picnic table
        rr(ctx, x + 0.12, z + 0.52, TILE - 0.24, TILE - 1.04, 0.14);
        fillStroke(ctx, '#8d6b47', INK, 0.085);
        ctx.fillStyle = '#a37f55';
        ctx.fillRect(x + 0.26, z + 0.62, TILE - 0.52, 0.16);
        for (const dz of [0.18, 1.56]) {
          rr(ctx, x + 0.24, z + dz, TILE - 0.48, 0.26, 0.1);
          fillStroke(ctx, '#755739', INK, 0.06);
        }
      } else {
        rr(ctx, x + 0.22, z + 0.36, TILE - 0.44, TILE - 0.72, 0.16);
        fillStroke(ctx, zone === 'exec3' || zone === 'boardroom' || zone === 'skyboard' ? '#6f513b' : '#927250', INK, 0.085);
        ctx.fillStyle = 'rgba(255, 232, 185, 0.16)';
        rr(ctx, x + 0.34, z + 0.46, TILE - 0.68, TILE - 0.92, 0.1);
        ctx.fill();
        if (h2 > 0.4) {
          ctx.fillStyle = '#d8cbb0';
          ctx.beginPath();
          ctx.arc(x + 0.78 + h1 * 0.4, z + 0.92, 0.16, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = INK;
          ctx.lineWidth = 0.05;
          ctx.stroke();
        }
        if (h1 > 0.55) {
          ctx.fillStyle = '#739387';
          rr(ctx, x + 1.16, z + 0.82, 0.3, 0.5, 0.06);
          fillStroke(ctx, '#739387', INK, 0.05);
        }
      }
      return;
    }

    if (ch === 's') {
      if (outside) {
        // park bench
        rr(ctx, x + 0.18, z + 0.55, TILE - 0.36, 0.36, 0.08);
        fillStroke(ctx, '#846342', INK, 0.075);
        rr(ctx, x + 0.18, z + 0.95, TILE - 0.36, 0.36, 0.08);
        fillStroke(ctx, '#745638', INK, 0.075);
      } else {
        const couch = zone === 'exec' || zone === 'exec3' || zone === 'lounge' || zone === 'skylounge' || zone === 'break' || zone === 'break3'
          ? h1 > 0.5 ? '#7d5a51' : '#596a6c'
          : '#8a6a4c';
        rr(ctx, x + 0.18, z + 0.34, TILE - 0.36, TILE - 0.68, 0.22);
        fillStroke(ctx, couch, INK, 0.085);
        ctx.fillStyle = shade(couch, 0.16);
        rr(ctx, x + 0.32, z + 0.46, (TILE - 0.64) / 2 - 0.04, TILE - 0.92, 0.12);
        ctx.fill();
        rr(ctx, x + TILE / 2 + 0.02, z + 0.46, (TILE - 0.64) / 2 - 0.04, TILE - 0.92, 0.12);
        ctx.fill();
        ctx.strokeStyle = 'rgba(28,21,15,0.35)';
        ctx.lineWidth = 0.05;
        ctx.beginPath();
        ctx.moveTo(x + TILE / 2, z + 0.48);
        ctx.lineTo(x + TILE / 2, z + TILE - 0.48);
        ctx.stroke();
      }
    }
  }

  private drawLandmarks(state: RimSceneState): void {
    const ctx = this.ctx;
    const area = state.area;
    if (area === 'ground') {
      // Extraction zone border pulse
      ctx.save();
      ctx.strokeStyle = `rgba(226, 197, 116, ${0.55 + Math.sin(this.clock * 3) * 0.2})`;
      ctx.lineWidth = 0.12;
      rr(
        ctx,
        EXTRACT_CENTER.x - 3.05,
        EXTRACT_CENTER.z - 1.8,
        6.1,
        3.6,
        0.25,
      );
      ctx.stroke();
      ctx.restore();

      // Badge kiosk
      const kx = KIOSK_POS.x;
      const kz = KIOSK_POS.z;
      ctx.fillStyle = 'rgba(12, 9, 6, 0.3)';
      ctx.beginPath();
      ctx.ellipse(kx + 0.15, kz + 0.35, 0.8, 0.46, 0, 0, Math.PI * 2);
      ctx.fill();
      rr(ctx, kx - 0.48, kz - 0.82, 0.96, 1.42, 0.14);
      fillStroke(ctx, '#6b6559', INK, 0.1);
      rr(ctx, kx - 0.32, kz - 0.66, 0.64, 0.46, 0.08);
      fillStroke(ctx, '#3a4445', INK, 0.07);
      ctx.fillStyle = state.hasId ? '#8ebc8a' : '#d6ad5a';
      ctx.fillRect(kx - 0.22, kz - 0.56, 0.44, 0.12);
      ctx.fillStyle = state.hasId ? '#8ebc8a' : '#e5c779';
      ctx.beginPath();
      ctx.arc(kx, kz - 0.02, 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d5c8ad';
      rr(ctx, kx - 0.24, kz + 0.18, 0.48, 0.18, 0.04);
      ctx.fill();

      // Lobby turnstiles / badge reader
      const z = LOBBY_GATE_Z;
      const x0 = LOBBY_GATE_X_MIN + 1;
      const x1 = LOBBY_GATE_X_MAX - 1;
      ctx.strokeStyle = state.lobbyAccess ? 'rgba(146, 190, 137, 0.85)' : 'rgba(201, 89, 69, 0.75)';
      ctx.lineWidth = 0.11;
      ctx.beginPath();
      ctx.moveTo(x0, z);
      ctx.lineTo(x1, z);
      ctx.stroke();
      for (let px = x0; px <= x1 + 0.1; px += 4) {
        rr(ctx, px - 0.22, z - 0.25, 0.44, 0.5, 0.08);
        fillStroke(ctx, '#77756f', INK, 0.06);
        ctx.fillStyle = state.lobbyAccess ? '#9fc692' : '#d0a659';
        ctx.beginPath();
        ctx.arc(px, z - 0.05, 0.09, 0, Math.PI * 2);
        ctx.fill();
      }
      // badge reader pedestal
      rr(ctx, GATE_POS.x - 0.25, GATE_POS.z - 0.2, 0.5, 0.7, 0.08);
      fillStroke(ctx, '#8b877d', INK, 0.075);
      ctx.fillStyle = state.hasId ? '#9bc28e' : '#d3a857';
      ctx.fillRect(GATE_POS.x - 0.14, GATE_POS.z - 0.08, 0.28, 0.18);

      // Front entrance mat and back door sign
      ctx.fillStyle = 'rgba(229, 202, 126, 0.35)';
      rr(ctx, FRONT_DOOR.x - 1.1, FRONT_DOOR.outsideZ - 0.5, 2.2, 1.2, 0.2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(229, 202, 126, 0.7)';
      ctx.lineWidth = 0.07;
      ctx.stroke();
      ctx.fillStyle = '#7e5a45';
      rr(ctx, BACK_DOOR.x - 0.5, BACK_DOOR.z - 0.25, 1.0, 0.5, 0.08);
      fillStroke(ctx, '#7e5a45', INK, 0.06);
      ctx.fillStyle = '#d5b56c';
      ctx.fillRect(BACK_DOOR.x - 0.08, BACK_DOOR.z - 0.08, 0.16, 0.16);
      for (const entry of BREACH_ENTRIES) this.drawBreachFixture(entry);
    }

    // Elevator doors on the current floor
    for (const tp of travelPointsIn(area)) {
      this.statsValue.shapes += 1;
      rr(ctx, tp.x - 0.85, tp.z - 0.42, 1.7, 0.84, 0.08);
      fillStroke(ctx, '#7b7d78', INK, 0.075);
      ctx.fillStyle = '#5f625f';
      ctx.fillRect(tp.x - 0.04, tp.z - 0.34, 0.08, 0.68);
      ctx.fillStyle = '#d5b56c';
      ctx.beginPath();
      ctx.arc(tp.x, tp.z - 0.56, 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(30, 25, 20, 0.65)';
      ctx.lineWidth = 0.05;
      ctx.strokeRect(tp.x - 0.85, tp.z - 0.42, 1.7, 0.84);
    }
  }

  private drawBreachFixture(entry: (typeof BREACH_ENTRIES)[number]): void {
    const ctx = this.ctx;
    const x = entry.landing.x;
    const z = entry.landing.z;
    if (entry.vent) {
      const cx = entry.approach.x;
      const cz = entry.approach.z;
      ctx.save();
      rr(ctx, cx - 0.62, cz - 0.95, 1.24, 1.5, 0.14);
      fillStroke(ctx, '#5e666d', INK, 0.09);
      ctx.fillStyle = '#9ba4aa';
      for (let i = 0; i < 4; i++) ctx.fillRect(cx - 0.46, cz - 0.72 + i * 0.25, 0.92, 0.08);
      ctx.fillStyle = '#ffcc33';
      ctx.fillRect(cx - 0.5, cz - 1.02, 1.0, 0.12);
      ctx.restore();
      return;
    }
    // Loose window: glass frame drawn into the west/east wall, landing mat on the interior side.
    const towardInside = entry.id === 'east-window' ? -1 : 1;
    const wx = entry.approach.x + (towardInside > 0 ? 0.95 : -0.95);
    const wz = entry.approach.z;
    ctx.save();
    rr(ctx, wx - 0.22, wz - 0.86, 0.44, 1.72, 0.08);
    fillStroke(ctx, '#9b7d4e', INK, 0.08);
    ctx.fillStyle = '#87cfe3';
    ctx.fillRect(wx - 0.12, wz - 0.7, 0.24, 1.4);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.moveTo(wx - 0.08, wz - 0.6);
    ctx.lineTo(wx + 0.08, wz + 0.1);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 204, 51, 0.35)';
    rr(ctx, x - 0.6, z - 0.5, 1.2, 1.0, 0.12);
    ctx.fill();
    ctx.restore();
  }

  private drawClues(state: RimSceneState): void {
    const ctx = this.ctx;
    for (const clue of state.clues) {
      if (clue.collected) continue;
      this.statsValue.shapes += 1;
      const pulse = 0.5 + Math.sin(this.clock * 3.4 + clue.x) * 0.16;
      if (!this.inView(clue.x, clue.z, 3)) continue;
      ctx.fillStyle = `rgba(226, 197, 116, ${0.08 + pulse * 0.08})`;
      ctx.beginPath();
      ctx.arc(clue.x, clue.z, 1.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(226, 197, 116, ${0.12 + pulse * 0.1})`;
      ctx.beginPath();
      ctx.arc(clue.x, clue.z, 1.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(238, 211, 137, ${0.55 + pulse * 0.35})`;
      ctx.lineWidth = 0.085;
      ctx.beginPath();
      ctx.arc(clue.x, clue.z, 0.75 + pulse * 0.22, 0, Math.PI * 2);
      ctx.stroke();
      // little folder/dossier
      ctx.save();
      ctx.translate(clue.x, clue.z);
      ctx.rotate(-0.18);
      rr(ctx, -0.36, -0.3, 0.72, 0.58, 0.06);
      fillStroke(ctx, '#d9caa4', INK, 0.075);
      ctx.fillStyle = '#b7a37a';
      ctx.fillRect(-0.27, -0.16, 0.54, 0.08);
      ctx.fillRect(-0.27, 0.02, 0.36, 0.06);
      ctx.restore();
      ctx.fillStyle = '#f0d68f';
      ctx.beginPath();
      ctx.moveTo(clue.x, clue.z - 1.12);
      ctx.lineTo(clue.x + 0.16, clue.z - 0.9);
      ctx.lineTo(clue.x, clue.z - 0.7);
      ctx.lineTo(clue.x - 0.16, clue.z - 0.9);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.055;
      ctx.stroke();
    }
  }

  private drawCones(state: RimSceneState): void {
    const ctx = this.ctx;
    for (const actor of state.actors) {
      if (actor.kind !== 'guard' || actor.area !== state.area) continue;
      const chase = actor.state === 'chase';
      const suspicious = actor.state === 'suspicious';
      const range = chase ? 10.5 : suspicious ? 8.5 : 7.2;
      const half = chase ? 0.66 : 0.56;
      const dir = actor.yaw;
      if (!this.inView(actor.x, actor.z, range + 1)) continue;
      const alpha = chase ? 0.24 : suspicious ? 0.18 : 0.1;
      const color = chase ? '#c85946' : suspicious ? '#d6a64a' : '#ddd0a6';
      ctx.fillStyle = rgba(color, alpha);
      ctx.beginPath();
      ctx.moveTo(actor.x, actor.z);
      ctx.arc(actor.x, actor.z, range, Math.PI / 2 - dir - half, Math.PI / 2 - dir + half);
      ctx.closePath();
      ctx.fill();
      // slightly brighter core near the guard
      ctx.fillStyle = rgba(color, alpha * 0.55);
      ctx.beginPath();
      ctx.moveTo(actor.x, actor.z);
      ctx.arc(actor.x, actor.z, range * 0.48, Math.PI / 2 - dir - half * 0.85, Math.PI / 2 - dir + half * 0.85);
      ctx.closePath();
      ctx.fill();
      // crisp cone edges
      ctx.strokeStyle = rgba(color, chase ? 0.55 : 0.32);
      ctx.lineWidth = 0.06;
      ctx.stroke();
    }
  }

  private drawActors(state: RimSceneState): void {
    const ctx = this.ctx;
    const sorted = [...state.actors].sort((a, b) => a.z - b.z);
    const self = state.actors.find((a) => a.isSelf) ?? null;
    for (const actor of sorted) {
      if (actor.area !== state.area) continue;
      if (!this.inView(actor.x, actor.z, 2.5)) continue;
      this.statsValue.actors += 1;
      this.statsValue.shapes += 1;
      this.statsValue.drawCalls += 1;
      this.drawActor(actor, state, self);
    }
    // hover tooltip bracket is handled by DOM; keep ctx state clean
    ctx.lineCap = 'round';
  }

  private drawActor(actor: RimActor, state: RimSceneState, self: RimActor | null): void {
    const ctx = this.ctx;
    const look = this.lookFor(actor);
    const selected = state.selectedKey === actor.key;
    const hovered = state.hoverKey === actor.key;
    const crouched = !!actor.crouch;
    const sc = (crouched ? 0.84 : 1) * look.scale;
    const isSelf = !!actor.isSelf;
    const target = !!actor.isTarget;

    // selection / self / target ground rings
    if (isSelf) {
      ctx.strokeStyle = 'rgba(232, 202, 122, 0.8)';
      ctx.lineWidth = 0.075;
      ctx.beginPath();
      ctx.ellipse(actor.x, actor.z + 0.12, 0.82, 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (target) {
      const pulse = 0.5 + Math.sin(this.clock * 4.5) * 0.18;
      ctx.strokeStyle = `rgba(208, 86, 67, ${0.55 + pulse * 0.35})`;
      ctx.lineWidth = 0.1;
      ctx.beginPath();
      ctx.ellipse(actor.x, actor.z + 0.1, 0.88 + pulse * 0.1, 0.56 + pulse * 0.06, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (selected) {
      ctx.strokeStyle = '#f1e2b9';
      ctx.lineWidth = 0.105;
      const r = 0.95 + Math.sin(this.clock * 3.2) * 0.025;
      for (let i = 0; i < 4; i++) {
        const a0 = i * (Math.PI / 2) + Math.PI / 4 - 0.38;
        ctx.beginPath();
        ctx.arc(actor.x, actor.z + 0.08, r, a0, a0 + 0.76);
        ctx.stroke();
      }
    }
    if (hovered && !selected) {
      ctx.strokeStyle = 'rgba(246, 234, 204, 0.65)';
      ctx.lineWidth = 0.065;
      ctx.beginPath();
      ctx.ellipse(actor.x, actor.z + 0.1, 0.9, 0.56, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // contact shadow
    ctx.fillStyle = 'rgba(12, 9, 6, 0.28)';
    ctx.beginPath();
    ctx.ellipse(actor.x + 0.1, actor.z + 0.26, 0.52 * sc, 0.32 * sc, 0, 0, Math.PI * 2);
    ctx.fill();

    const dx = Math.sin(actor.yaw);
    const dz = Math.cos(actor.yaw);
    const px = Math.cos(actor.yaw);
    const pz = -Math.sin(actor.yaw);
    const seed = hashStr(actor.key);
    const walk = actor.moving ? Math.sin(this.clock * (actor.sprint ? 12 : 8.5) + seed) : 0;
    const bob = actor.moving ? Math.abs(walk) * 0.045 : Math.sin(this.clock * 1.6 + seed) * 0.015;

    ctx.save();
    ctx.translate(actor.x, actor.z);
    ctx.scale(sc, sc);

    // feet / shoes
    ctx.fillStyle = '#2c2621';
    for (const side of [-1, 1]) {
      const step = walk * side * 0.16;
      const fx = px * side * 0.19 - dx * 0.08 + dx * step;
      const fz = pz * side * 0.19 - dz * 0.08 + dz * step;
      ctx.beginPath();
      ctx.ellipse(fx, fz + 0.16, 0.16, 0.21, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // legs/pants (slightly behind torso)
    ctx.fillStyle = look.pants;
    rr(ctx, -0.3, -0.02, 0.6, 0.42, 0.14);
    fillStroke(ctx, look.pants, INK, 0.075);

    // torso / outfit
    const torsoY = -0.38 - bob;
    rr(ctx, -0.4, torsoY, 0.8, 0.8, 0.27);
    fillStroke(ctx, look.shirt, INK, 0.085);
    // outfit details
    if (look.guard) {
      ctx.fillStyle = look.accent;
      ctx.fillRect(-0.28, torsoY + 0.18, 0.56, 0.13);
      ctx.fillStyle = '#cfc8b7';
      ctx.beginPath();
      ctx.arc(0.26, torsoY + 0.26, 0.075, 0, Math.PI * 2);
      ctx.fill();
    } else if (look.outfit === 'suit') {
      ctx.fillStyle = look.accent;
      ctx.beginPath();
      ctx.moveTo(-0.15, torsoY + 0.02);
      ctx.lineTo(0, torsoY + 0.28);
      ctx.lineTo(0.15, torsoY + 0.02);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(20,15,11,0.55)';
      ctx.lineWidth = 0.05;
      ctx.stroke();
    } else if (look.outfit === 'hoodie') {
      ctx.strokeStyle = shade(look.shirt, -0.25);
      ctx.lineWidth = 0.07;
      ctx.beginPath();
      ctx.arc(0, torsoY + 0.06, 0.2, 0.15, Math.PI - 0.15);
      ctx.stroke();
    } else if (look.outfit === 'blouse' || look.outfit === 'sweater') {
      ctx.fillStyle = look.accent;
      ctx.fillRect(-0.28, torsoY + 0.17, 0.56, 0.09);
    } else if (look.outfit === 'overalls') {
      ctx.fillStyle = look.accent;
      ctx.fillRect(-0.26, torsoY + 0.08, 0.12, 0.42);
      ctx.fillRect(0.14, torsoY + 0.08, 0.12, 0.42);
    }

    // arms
    for (const side of [-1, 1]) {
      const ax = px * side * 0.4 + dx * 0.05;
      const az = pz * side * 0.4 + dz * 0.05;
      rr(ctx, ax - 0.12, torsoY + 0.18 + az, 0.24, 0.38, 0.1);
      fillStroke(ctx, look.shirt, INK, 0.065);
      ctx.fillStyle = look.skin;
      ctx.beginPath();
      ctx.arc(ax + dx * 0.02, torsoY + 0.52 + az, 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.045;
      ctx.stroke();
    }

    // held item flavor: clipboard / mug / baton
    if (!look.guard && !isSelf && seed % 5 === 0) {
      ctx.fillStyle = '#d8ccb0';
      rr(ctx, 0.32, torsoY + 0.3, 0.24, 0.32, 0.04);
      fillStroke(ctx, '#d8ccb0', INK, 0.045);
    } else if (look.guard) {
      ctx.strokeStyle = '#2b2521';
      ctx.lineWidth = 0.1;
      ctx.beginPath();
      ctx.moveTo(0.34, torsoY + 0.46);
      ctx.lineTo(0.62, torsoY + 0.72);
      ctx.stroke();
    } else if (isSelf) {
      ctx.fillStyle = '#c7b17a';
      rr(ctx, 0.32, torsoY + 0.36, 0.2, 0.26, 0.04);
      fillStroke(ctx, '#c7b17a', INK, 0.04);
    }

    // head
    const headX = dx * 0.1;
    const headY = torsoY - 0.08 + dz * 0.08;
    ctx.fillStyle = look.skin;
    ctx.beginPath();
    ctx.arc(headX, headY, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.075;
    ctx.stroke();

    // hair / headwear (drawn on the back half of the head relative to facing)
    if (look.guard) {
      // security cap with brim toward facing
      ctx.fillStyle = '#26313f';
      ctx.beginPath();
      ctx.arc(headX - dx * 0.04, headY - dz * 0.04, 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.065;
      ctx.stroke();
      ctx.fillStyle = '#1b2430';
      ctx.beginPath();
      ctx.ellipse(headX + dx * 0.25, headY + dz * 0.25, 0.23, 0.12, Math.atan2(dz, dx), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = look.accent;
      ctx.beginPath();
      ctx.arc(headX, headY, 0.08, 0, Math.PI * 2);
      ctx.fill();
    } else if (look.hairStyle !== 'bald') {
      ctx.fillStyle = look.hair;
      ctx.beginPath();
      ctx.arc(headX - dx * 0.06, headY - dz * 0.06, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.06;
      ctx.stroke();
      if (look.hairStyle === 'bun') {
        ctx.beginPath();
        ctx.arc(headX - dx * 0.34, headY - dz * 0.34, 0.16, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (look.hairStyle === 'long' || look.hairStyle === 'ponytail') {
        ctx.beginPath();
        ctx.ellipse(headX - dx * 0.28, headY - dz * 0.28 + 0.06, 0.19, 0.32, Math.atan2(dz, dx), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (look.hairStyle === 'cap') {
        ctx.fillStyle = look.accent;
        ctx.beginPath();
        ctx.arc(headX, headY, 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 0.06;
        ctx.stroke();
        ctx.fillStyle = shade(look.accent, -0.3);
        ctx.beginPath();
        ctx.ellipse(headX + dx * 0.25, headY + dz * 0.25, 0.22, 0.11, Math.atan2(dz, dx), 0, Math.PI * 2);
        ctx.fill();
      } else if (look.hairStyle === 'slick') {
        ctx.fillStyle = shade(look.hair, 0.25);
        ctx.beginPath();
        ctx.ellipse(headX - dx * 0.1, headY - dz * 0.1, 0.13, 0.21, Math.atan2(dz, dx) + 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // face detail: skin patch forward so the pawn reads as facing its yaw
      ctx.fillStyle = look.skin;
      ctx.beginPath();
      ctx.ellipse(headX + dx * 0.17, headY + dz * 0.17, 0.15, 0.11, Math.atan2(dz, dx), 0, Math.PI * 2);
      ctx.fill();
    }
    // glasses / eyes toward facing
    if (look.glasses) {
      ctx.strokeStyle = '#2b2925';
      ctx.lineWidth = 0.06;
      const ex = headX + dx * 0.19;
      const ey = headY + dz * 0.19;
      ctx.beginPath();
      ctx.arc(ex + px * 0.09, ey + pz * 0.09, 0.08, 0, Math.PI * 2);
      ctx.moveTo(ex - px * 0.09 + 0.08, ey - pz * 0.09);
      ctx.arc(ex - px * 0.09, ey - pz * 0.09, 0.08, 0, Math.PI * 2);
      ctx.stroke();
    } else if (!look.guard) {
      ctx.fillStyle = '#2a221d';
      const ex = headX + dx * 0.2;
      const ey = headY + dz * 0.2;
      ctx.beginPath();
      ctx.arc(ex + px * 0.1, ey + pz * 0.1, 0.035, 0, Math.PI * 2);
      ctx.arc(ex - px * 0.1, ey - pz * 0.1, 0.035, 0, Math.PI * 2);
      ctx.fill();
    }
    if (look.beard && !look.guard) {
      ctx.fillStyle = look.hair;
      ctx.beginPath();
      ctx.arc(headX + dx * 0.1, headY + dz * 0.1 + 0.12, 0.16, 0.15, Math.PI - 0.15);
      ctx.fill();
    }
    ctx.restore();

    // status bubble / thought icon
    const bubble = this.bubbleFor(actor, state, self, look);
    if (bubble) {
      const bx = actor.x + 0.02;
      const by = actor.z - (1.15 + bubble.offset) * sc;
      const r = 0.34;
      ctx.fillStyle = '#e3d8bc';
      rr(ctx, bx - r, by - r, r * 2, r * 2, 0.18);
      fillStroke(ctx, '#e3d8bc', INK, 0.07);
      ctx.beginPath();
      ctx.moveTo(bx - 0.11, by + r - 0.04);
      ctx.lineTo(bx, by + r + 0.16);
      ctx.lineTo(bx + 0.12, by + r - 0.04);
      ctx.closePath();
      ctx.fillStyle = '#e3d8bc';
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.06;
      ctx.stroke();
      ctx.font = `700 ${r * 1.28}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = bubble.color ?? '#3a2d20';
      ctx.fillText(bubble.glyph, bx, by + 0.03);
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    }
  }

  private bubbleFor(
    actor: RimActor,
    state: RimSceneState,
    self: RimActor | null,
    look: RimLook,
  ): { glyph: string; color?: string; offset: number } | null {
    const selected = state.selectedKey === actor.key;
    const hovered = state.hoverKey === actor.key;
    if (look.guard) {
      if (actor.mood === 'asleep') return { glyph: 'z', color: '#6f6a5c', offset: 0 };
      if (actor.state === 'chase') return { glyph: '!', color: '#a43c2d', offset: 0 };
      if (actor.state === 'suspicious') return { glyph: '?', color: '#9a6b1e', offset: 0 };
      if (selected || hovered) return { glyph: '👁', offset: 0 };
      return null;
    }
    if (actor.isTarget && !state.menu) return { glyph: '🎯', color: '#8f3125', offset: 0 };
    if (selected || hovered) {
      return { glyph: actor.kind === 'player' ? '🗡' : this.roleGlyph(actor.name), offset: 0 };
    }
    if (state.menu) {
      return seedBubble(actor.key) ? { glyph: this.roleGlyph(actor.name), offset: 0 } : null;
    }
    if (actor.kind === 'npc' && self && Math.hypot(actor.x - self.x, actor.z - self.z) < 5.5) {
      return seedBubble(actor.key + 'n') ? { glyph: this.roleGlyph(actor.name), offset: 0 } : null;
    }
    return null;
  }

  private roleGlyph(name: string): string {
    const def = npcDefById(name);
    const role = def?.role ?? name;
    if (/IT|sysadmin|engineer|developer|cyber/i.test(role)) return '💻';
    if (/legal|counsel|compliance|audit/i.test(role)) return '📋';
    if (/finance|account|treasur/i.test(role)) return '📈';
    if (/sales|growth|marketing/i.test(role)) return '📞';
    if (/security|guard/i.test(role)) return '🛡';
    if (/research|scien|lab/i.test(role)) return '🔬';
    if (/design|creative|studio/i.test(role)) return '🎨';
    if (/manager|VP|chief|head|director|chair/i.test(role)) return '☕';
    return '📎';
  }

  // ------------------------------------------------------------------ basement

  private drawBasement(state: RimSceneState): void {
    const ctx = this.ctx;
    const bx = BASEMENT.x;
    const bz = BASEMENT.z;
    const mood = state.jailMood ?? 'calm';
    this.statsValue.shapes += 20;
    // concrete floor slab
    const x0 = bx - 8.6;
    const x1 = bx + 8.6;
    const z0 = bz - 6.2;
    const z1 = bz + 6.2;
    ctx.fillStyle = '#1d1b19';
    ctx.fillRect(x0 - 3, z0 - 3, x1 - x0 + 6, z1 - z0 + 6);
    ctx.fillStyle = '#57524b';
    ctx.fillRect(x0, z0, x1 - x0, z1 - z0);
    ctx.strokeStyle = 'rgba(25, 21, 17, 0.28)';
    ctx.lineWidth = 0.06;
    for (let gx = x0; gx <= x1; gx += 2) {
      ctx.beginPath();
      ctx.moveTo(gx, z0);
      ctx.lineTo(gx, z1);
      ctx.stroke();
    }
    for (let gz = z0; gz <= z1; gz += 2) {
      ctx.beginPath();
      ctx.moveTo(x0, gz);
      ctx.lineTo(x1, gz);
      ctx.stroke();
    }
    // cinderblock walls
    ctx.fillStyle = '#3e3933';
    ctx.fillRect(x0 - 1.2, z0 - 1.2, x1 - x0 + 2.4, onWall(1.2));
    ctx.fillRect(x0 - 1.2, z1, x1 - x0 + 2.4, 1.2);
    ctx.fillRect(x0 - 1.2, z0 - 1.2, 1.2, z1 - z0 + 2.4);
    ctx.fillRect(x1, z0 - 1.2, 1.2, z1 - z0 + 2.4);
    ctx.strokeStyle = '#241f1a';
    ctx.lineWidth = 0.12;
    ctx.strokeRect(x0, z0, x1 - x0, z1 - z0);
    ctx.strokeStyle = 'rgba(255, 244, 214, 0.1)';
    ctx.lineWidth = 0.08;
    ctx.strokeRect(x0 + 1.2, z0 + 1.2, x1 - x0 - 2.4, z1 - z0 - 2.4);

    // holding cell on the left: back wall, bars, door, cot, toilet, window, duct
    const cellMinX = bx + BASEMENT.cellMinX;
    const cellMaxX = bx + BASEMENT.cellMaxX;
    const backZ = bz + BASEMENT.backZ;
    const barZ = bz + BASEMENT.barZ;
    ctx.fillStyle = '#45413c';
    ctx.fillRect(cellMinX, backZ, cellMaxX - cellMinX, barZ - backZ);
    ctx.strokeStyle = '#26211c';
    ctx.lineWidth = 0.1;
    ctx.strokeRect(cellMinX, backZ, cellMaxX - cellMinX, barZ - backZ);
    // cot
    rr(ctx, cellMinX + 0.6, backZ + 0.5, 2.2, 1.15, 0.14);
    fillStroke(ctx, '#7b6c57', INK, 0.075);
    ctx.fillStyle = '#d1c3a4';
    rr(ctx, cellMinX + 0.72, backZ + 0.58, 0.8, 0.9, 0.1);
    ctx.fill();
    ctx.fillStyle = '#5e6b71';
    rr(ctx, cellMinX + 1.55, backZ + 0.58, 1.1, 0.9, 0.1);
    ctx.fill();
    // toilet
    ctx.fillStyle = '#b7b3a8';
    ctx.beginPath();
    ctx.ellipse(cellMinX + 1.25, barZ - 1.2, 0.36, 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.065;
    ctx.stroke();
    // duct vent at back
    const dx = bx + BASEMENT.ductX;
    const dz = bz + BASEMENT.ductZ;
    rr(ctx, dx - 0.55, dz - 0.3, 1.1, 0.6, 0.08);
    fillStroke(ctx, '#6e6a61', INK, 0.07);
    ctx.strokeStyle = '#33302b';
    ctx.lineWidth = 0.06;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(dx - 0.36, dz + i * 0.14);
      ctx.lineTo(dx + 0.36, dz + i * 0.14);
      ctx.stroke();
    }
    // barred window
    rr(ctx, cellMinX + 3.4, backZ - 0.05, 1.5, 0.42, 0.06);
    fillStroke(ctx, '#283138', INK, 0.07);
    ctx.fillStyle = '#9eb4ad';
    ctx.fillRect(cellMinX + 3.45, backZ + 0.02, 1.4, 0.32);
    ctx.strokeStyle = '#24211d';
    ctx.lineWidth = 0.07;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(cellMinX + 3.55 + i * 0.3, backZ);
      ctx.lineTo(cellMinX + 3.55 + i * 0.3, backZ + 0.4);
      ctx.stroke();
    }
    // cell bars
    ctx.strokeStyle = '#26221e';
    ctx.lineWidth = 0.16;
    ctx.beginPath();
    ctx.moveTo(cellMinX, barZ);
    ctx.lineTo(cellMaxX, barZ);
    ctx.stroke();
    ctx.strokeStyle = '#8f8a7e';
    ctx.lineWidth = 0.075;
    for (let x = cellMinX + 0.3; x < cellMaxX; x += 0.55) {
      if (Math.abs(x - (bx + BASEMENT.escapeDoorX)) < 0.55) continue;
      ctx.beginPath();
      ctx.moveTo(x, barZ - 0.8);
      ctx.lineTo(x, barZ + 0.2);
      ctx.stroke();
    }
    // cell door
    const doorX = bx + BASEMENT.escapeDoorX;
    const doorOpen = state.jailMood === 'escaping' || state.jailMood === 'watching' ? 0.35 : 0;
    ctx.save();
    ctx.translate(doorX, barZ);
    ctx.rotate(doorOpen);
    rr(ctx, -0.5, -0.75, 1.0, 1.0, 0.06);
    fillStroke(ctx, 'rgba(62, 58, 52, 0.75)', '#b3ad9e', 0.09);
    ctx.restore();
    ctx.fillStyle = '#d4b260';
    ctx.beginPath();
    ctx.arc(doorX + 0.34, barZ - 0.15, 0.08, 0, Math.PI * 2);
    ctx.fill();

    // Big Tony's security nook on the right
    const nookX = bx + 1.1;
    const nookZ = bz - 1.2;
    rr(ctx, nookX - 0.2, nookZ - 1.4, 4.2, 3.9, 0.16);
    fillStroke(ctx, '#4d4841', '#28231e', 0.08);
    // desk
    rr(ctx, nookX + 0.3, nookZ + 0.6, 2.9, 1.15, 0.13);
    fillStroke(ctx, '#765a3e', INK, 0.085);
    rr(ctx, nookX + 0.55, nookZ + 0.25, 1.15, 0.8, 0.1);
    fillStroke(ctx, '#343c3d', INK, 0.07);
    ctx.fillStyle = '#8fc6b9';
    ctx.fillRect(nookX + 0.68, nookZ + 0.37, 0.88, 0.42);
    ctx.fillStyle = 'rgba(235, 232, 196, 0.18)';
    ctx.fillRect(nookX + 0.7, nookZ + 0.41, 0.8, 0.1);
    // donut box
    rr(ctx, nookX + 2.05, nookZ + 0.72, 0.82, 0.52, 0.08);
    fillStroke(ctx, '#d4b98f', INK, 0.06);
    ctx.fillStyle = '#a9825a';
    ctx.beginPath();
    ctx.arc(nookX + 2.3, nookZ + 0.97, 0.14, 0, Math.PI * 2);
    ctx.arc(nookX + 2.62, nookZ + 0.97, 0.14, 0, Math.PI * 2);
    ctx.fill();
    // chair
    ctx.fillStyle = '#3b3631';
    ctx.beginPath();
    ctx.ellipse(bx + BASEMENT.guardX, bz + BASEMENT.guardZ + 0.45, 0.55, 0.46, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#211d19';
    ctx.lineWidth = 0.07;
    ctx.stroke();
    // keys ring on desk
    ctx.strokeStyle = '#d8bb6d';
    ctx.lineWidth = 0.07;
    ctx.beginPath();
    ctx.arc(nookX + 3.05, nookZ + 0.52, 0.16, 0, Math.PI * 2);
    ctx.stroke();
    // stairs / hallway sign
    ctx.fillStyle = '#372f27';
    rr(ctx, bx - 6.0, bz + 4.7, 2.9, 0.55, 0.08);
    fillStroke(ctx, '#3a3128', INK, 0.06);
    ctx.fillStyle = '#cfbd91';
    ctx.font = '700 0.32px "Nunito", sans-serif';
    ctx.fillText('STEPS ↑', bx - 5.75, bz + 5.08);
    // overhead lamp pools
    const lampPositions = [
      [bx - 3.8, bz - 1.5],
      [bx + 2.2, bz + 1.2],
    ] as const;
    for (const [lx, lz] of lampPositions) {
      const lg = ctx.createRadialGradient(lx, lz, 0.2, lx, lz, 5.2);
      const dim = mood === 'calm' || mood === 'asleep' ? 0.17 : 0.13;
      lg.addColorStop(0, `rgba(255, 226, 166, ${dim})`);
      lg.addColorStop(1, 'rgba(255, 226, 166, 0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(lx, lz, 5.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // cell bars shadow line
    ctx.strokeStyle = 'rgba(12, 9, 6, 0.45)';
    ctx.lineWidth = 0.15;
    ctx.beginPath();
    ctx.moveTo(cellMinX, barZ + 0.55);
    ctx.lineTo(cellMaxX, barZ + 0.55);
    ctx.stroke();
  }

  // ------------------------------------------------------------------ effects / portraits

  private drawEffects(): void {
    const ctx = this.ctx;
    for (const e of this.effects) {
      const t = clamp(e.age / e.dur, 0, 1);
      const alpha = 1 - t;
      if (e.kind === 'ring') {
        ctx.strokeStyle = rgba(e.color, alpha * 0.85);
        ctx.lineWidth = 0.13;
        ctx.beginPath();
        ctx.arc(e.x, e.z, 0.35 + e.maxR * t, 0, Math.PI * 2);
        ctx.stroke();
      } else if (e.kind === 'poof') {
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          const d = (0.3 + t * 0.9) * e.maxR * 0.75;
          ctx.fillStyle = rgba(e.color, alpha * 0.55);
          ctx.beginPath();
          ctx.arc(e.x + Math.cos(a) * d, e.z + Math.sin(a) * d * 0.7, 0.22 + t * 0.2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (e.kind === 'text' && e.text) {
        ctx.font = '700 0.58px "Nunito", "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 0.16;
        ctx.strokeStyle = rgba(INK, alpha * 0.85);
        ctx.fillStyle = rgba(e.color, alpha);
        const ty = e.z - 1.25 - t * 1.1;
        ctx.strokeText(e.text, e.x, ty);
        ctx.fillText(e.text, e.x, ty);
        ctx.textAlign = 'start';
      }
    }
  }

  /** Draw a colonist-bar / inspect-pane style portrait into any canvas. */
  renderPortrait(canvas: HTMLCanvasElement, actor: RimActor): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const look = this.lookFor(actor);
    ctx.clearRect(0, 0, w, h);
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    if (look.guard) {
      bg.addColorStop(0, '#26313f');
      bg.addColorStop(1, '#171d26');
    } else if (actor.kind === 'player') {
      bg.addColorStop(0, shade(look.shirt, -0.45));
      bg.addColorStop(1, '#1b1815');
    } else {
      bg.addColorStop(0, '#4c4338');
      bg.addColorStop(1, '#241f1a');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(224, 198, 126, 0.35)';
    ctx.lineWidth = Math.max(1, w * 0.035);
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
    const cx = w / 2;
    // shoulders
    ctx.fillStyle = look.shirt;
    ctx.beginPath();
    ctx.ellipse(cx, h * 1.0, w * 0.4, h * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1.5, w * 0.03);
    ctx.stroke();
    if (look.guard) {
      ctx.fillStyle = look.accent;
      ctx.fillRect(cx - w * 0.2, h * 0.82, w * 0.4, h * 0.07);
    } else if (look.outfit === 'suit') {
      ctx.fillStyle = look.accent;
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.11, h * 0.68);
      ctx.lineTo(cx, h * 0.92);
      ctx.lineTo(cx + w * 0.11, h * 0.68);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = look.accent;
      ctx.fillRect(cx - w * 0.22, h * 0.8, w * 0.44, h * 0.06);
    }
    // neck
    ctx.fillStyle = shade(look.skin, -0.12);
    ctx.fillRect(cx - w * 0.09, h * 0.6, w * 0.18, h * 0.12);
    // head
    ctx.fillStyle = look.skin;
    ctx.beginPath();
    ctx.ellipse(cx, h * 0.44, w * 0.23, h * 0.25, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1.5, w * 0.028);
    ctx.stroke();
    // hair
    if (look.guard) {
      ctx.fillStyle = '#26313f';
      ctx.beginPath();
      ctx.ellipse(cx, h * 0.27, w * 0.28, h * 0.15, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillRect(cx - w * 0.3, h * 0.26, w * 0.6, h * 0.07);
      ctx.strokeRect(cx - w * 0.3, h * 0.26, w * 0.6, h * 0.07);
      ctx.fillStyle = look.accent;
      ctx.beginPath();
      ctx.arc(cx, h * 0.22, w * 0.045, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = look.hair;
      if (look.hairStyle === 'bald') {
        // tiny side tufts
        ctx.beginPath();
        ctx.arc(cx - w * 0.21, h * 0.42, w * 0.05, 0, Math.PI * 2);
        ctx.arc(cx + w * 0.21, h * 0.42, w * 0.05, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.ellipse(cx, h * 0.3, w * 0.25, h * 0.14, 0, Math.PI, Math.PI * 2);
        ctx.fill();
        if (look.hairStyle === 'bun') {
          ctx.beginPath();
          ctx.arc(cx, h * 0.16, w * 0.11, 0, Math.PI * 2);
          ctx.fill();
        }
        if (look.hairStyle === 'long' || look.hairStyle === 'ponytail') {
          ctx.beginPath();
          ctx.ellipse(cx - w * 0.25, h * 0.48, w * 0.065, h * 0.22, 0, 0, Math.PI * 2);
          ctx.ellipse(cx + w * 0.25, h * 0.48, w * 0.065, h * 0.22, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        if (look.hairStyle === 'cap') {
          ctx.fillStyle = look.accent;
          ctx.beginPath();
          ctx.ellipse(cx, h * 0.28, w * 0.27, h * 0.13, 0, Math.PI, Math.PI * 2);
          ctx.fill();
          ctx.fillRect(cx - w * 0.27, h * 0.27, w * 0.54, h * 0.07);
          ctx.stroke();
        }
      }
    }
    // eyes + glasses
    ctx.fillStyle = '#201813';
    ctx.beginPath();
    ctx.arc(cx - w * 0.085, h * 0.45, w * 0.032, 0, Math.PI * 2);
    ctx.arc(cx + w * 0.085, h * 0.45, w * 0.032, 0, Math.PI * 2);
    ctx.fill();
    if (look.glasses) {
      ctx.strokeStyle = '#2a2621';
      ctx.lineWidth = Math.max(1.2, w * 0.022);
      ctx.beginPath();
      ctx.arc(cx - w * 0.09, h * 0.45, w * 0.085, 0, Math.PI * 2);
      ctx.moveTo(cx + w * 0.005, h * 0.45);
      ctx.arc(cx + w * 0.09, h * 0.45, w * 0.085, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (look.beard) {
      ctx.fillStyle = look.hair;
      ctx.beginPath();
      ctx.ellipse(cx, h * 0.57, w * 0.16, h * 0.08, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(50, 32, 24, 0.65)';
      ctx.lineWidth = Math.max(1, w * 0.02);
      ctx.beginPath();
      ctx.arc(cx, h * 0.5, w * 0.075, 0.25, Math.PI - 0.25);
      ctx.stroke();
    }
  }

  private lookFor(actor: RimActor): RimLook {
    if (actor.kind === 'npc') {
      const def = npcDefById(actor.id);
      if (def) return lookFromNpc(def);
    }
    if (actor.kind === 'guard') {
      const def = GUARD_DEFS.find((g) => g.id === actor.id);
      return lookFromGuard(def, actor);
    }
    return lookFromAgent(agentDefById(actor.agentId), actor);
  }
}

function seedBubble(key: string): boolean {
  return hashStr(key) % 3 === 0;
}
function onWall(v: number): number {
  return v;
}

function lookFromNpc(def: NpcDef): RimLook {
  return {
    shirt: def.shirt,
    accent: def.accent,
    pants: def.pants,
    skin: def.skin,
    hair: def.hair,
    hairStyle: def.hairStyle,
    glasses: def.glasses,
    beard: def.beard,
    outfit: def.outfit,
    guard: false,
    scale: 1,
    faction: 'staff',
  };
}
function lookFromGuard(def: GuardDef | undefined, actor: RimActor): RimLook {
  const seed = hashStr(def?.id ?? actor.id);
  return {
    shirt: '#334255',
    accent: '#cdb47d',
    pants: '#222b37',
    skin: SKINS[seed % SKINS.length]!,
    hair: HAIRS[(seed >> 3) % HAIRS.length]!,
    hairStyle: 'short',
    glasses: seed % 11 === 0,
    outfit: 'shirt',
    guard: true,
    scale: actor.bulky ? 1.16 : 1.05,
    faction: 'security',
  };
}
function lookFromAgent(def: AgentDef | undefined, actor: RimActor): RimLook {
  const seed = hashStr(actor.id + (actor.agentId ?? ''));
  const color = actor.color || def?.color || '#d6b26e';
  return {
    shirt: '#4a4c4e',
    accent: color,
    pants: '#292b2d',
    skin: SKINS[seed % SKINS.length]!,
    hair: HAIRS[(seed >> 2) % HAIRS.length]!,
    hairStyle: (['short', 'slick', 'long', 'bun', 'ponytail', 'cap', 'bald'] as const)[seed % 7]!,
    glasses: seed % 7 === 0,
    outfit: 'suit',
    guard: false,
    scale: 1.05,
    faction: 'agent',
  };
}
