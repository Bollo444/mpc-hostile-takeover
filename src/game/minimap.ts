import { DETECTION, type GuardState } from '../../shared/contracts';
import {
  BREACH_ENTRIES,
  EXTRACT_CENTER,
  FRONT_DOOR,
  TILE,
  TRAVEL_POINTS,
  areaDef,
  charAt,
  isExteriorCell,
  zoneAtTile,
  type AreaId,
  type ZoneId,
} from '../../shared/map';

export interface MinimapPlayer {
  x: number;
  z: number;
  yaw: number;
  color: string;
  self: boolean;
  jailed?: boolean;
}

export interface MinimapData {
  area: AreaId;
  players: MinimapPlayer[];
  npcs: Array<{ id: string; x: number; z: number; alive: boolean }>;
  guards: Array<{ x: number; z: number; yaw: number; state: GuardState }>;
  targetId: string | null;
  clues?: Array<{ x: number; z: number; collected: boolean }>;
  time: number;
}

const MINI_FLOOR: Record<ZoneId, string> = {
  break: '#ffd0b8',
  break3: '#ffd8c4',
  server: '#bdeee3',
  rnd: '#bfe9ff',
  exec: '#e3d2ff',
  exec3: '#e8d9ff',
  'north-corridor': '#dcefe8',
  corridor: '#d8f1e5',
  hallway: '#d9ecf4',
  pit: '#ffe2ad',
  bullpen: '#ffe5b8',
  boardroom: '#c5e2ff',
  skyboard: '#cfe4ff',
  compliance: '#f4dccf',
  finance: '#dbe2ff',
  legal: '#e9dcc6',
  conference: '#d5e9dc',
  marketing: '#ffd6e4',
  lounge: '#e6e0ff',
  studio: '#d5eef7',
  atrium: '#d6f5df',
  skylounge: '#d9e7ff',
  foyer: '#fbf0d9',
  archive: '#ecd9bc',
  vault: '#e5d6bd',
  records: '#ecd9bc',
  lobby: '#fbf0d9',
  security: '#cfd7ea',
  parking: '#6f6887',
  street: '#5f5878',
  plaza: '#eedcc8',
  sidewalk: '#d1c6d8',
  loading: '#b9b2c9',
  garden: '#9ada83',
  grounds: '#9ada83',
  backalley: '#a9a2b8',
  sidepath: '#c8c2d6',
};

/** Fast 2D overview of the current floor: walls, cover, guards + cones, NPCs, target, and agents. */
export class Minimap {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly bases = new Map<AreaId, HTMLCanvasElement>();
  private readonly dpr: number;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(192 * this.dpr);
    this.canvas.height = Math.round(132 * this.dpr);
    this.ctx = this.canvas.getContext('2d')!;
  }

  private baseFor(area: AreaId): HTMLCanvasElement {
    const cached = this.bases.get(area);
    if (cached) return cached;
    const def = areaDef(area);
    const base = document.createElement('canvas');
    base.width = this.canvas.width;
    base.height = this.canvas.height;
    const ctx = base.getContext('2d')!;
    ctx.setTransform(base.width / def.cols, 0, 0, base.height / def.rowsCount, 0, 0);
    ctx.fillStyle = '#2a2348';
    ctx.fillRect(0, 0, def.cols, def.rowsCount);
    const outdoors = def.outdoor;

    for (let r = 0; r < def.rowsCount; r++) {
      for (let c = 0; c < def.cols; c++) {
        const ch = charAt(c, r, area);
        const outside = outdoors && isExteriorCell(area, c, r);
        if (ch === '#') {
          ctx.fillStyle = r === def.rowsCount - 1 ? '#5d4d91' : outside ? '#5d5682' : '#7a67b4';
          ctx.fillRect(c, r, 1, 1);
          ctx.fillStyle = '#403467';
          ctx.fillRect(c, r, 1, 0.22);
          continue;
        }
        if (ch === 'X' && area === 'ground') {
          ctx.fillStyle = '#74f2c4';
        } else if (ch === '~') {
          ctx.fillStyle = '#63c9ea';
        } else {
          const zid = zoneAtTile(area, c, r);
          ctx.fillStyle = MINI_FLOOR[zid] ?? '#c8c2d6';
        }
        ctx.fillRect(c, r, 1, 1);

        if (ch === 'c') {
          ctx.fillStyle = outside ? '#8a6a4a' : '#5a4a8e';
          this.roundRect(ctx, c + 0.12, r + 0.12, 0.76, 0.76, 0.16);
          ctx.fill();
        } else if (ch === 'd') {
          ctx.fillStyle = outside ? '#7f9fd9' : '#e79a58';
          this.roundRect(ctx, c + 0.18, r + 0.3, 0.64, 0.4, 0.12);
          ctx.fill();
        } else if (ch === 't') {
          ctx.fillStyle = '#f0b25c';
          this.roundRect(ctx, c + 0.08, r + 0.2, 0.84, 0.6, 0.14);
          ctx.fill();
        } else if (ch === 's') {
          ctx.fillStyle = '#ff8fa3';
          this.roundRect(ctx, c + 0.12, r + 0.24, 0.76, 0.52, 0.18);
          ctx.fill();
        } else if (ch === 'h') {
          ctx.fillStyle = '#2f9e5b';
          this.roundRect(ctx, c + 0.06, r + 0.06, 0.88, 0.88, 0.2);
          ctx.fill();
        } else if (ch === 'p') {
          ctx.fillStyle = outside ? '#2f9e5b' : '#42c97a';
          ctx.beginPath();
          ctx.arc(c + 0.5, r + 0.5, outside ? 0.4 : 0.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Elevator doors / stairwell markers (color keyed to destination floor).
    for (const tp of TRAVEL_POINTS) {
      if (tp.area !== area) continue;
      const tx = tp.x / TILE;
      const tz = tp.z / TILE;
      ctx.fillStyle =
        tp.destArea === 'ground'
          ? '#35c2b5'
          : tp.destArea === 'floor2'
            ? '#ffcc33'
            : tp.destArea === 'floor3'
              ? '#a78bfa'
              : tp.destArea === 'floor4'
                ? '#ff8e72'
                : '#ff4058';
      ctx.strokeStyle = '#241c3a';
      ctx.lineWidth = 0.12;
      this.roundRect(ctx, tx - 0.42, tz - 0.34, 0.84, 0.68, 0.16);
      ctx.fill();
      ctx.stroke();
    }

    if (area === 'ground') {
      // Extraction ring next to the lobby east wall.
      const ex = EXTRACT_CENTER.x / TILE;
      const ez = EXTRACT_CENTER.z / TILE;
      ctx.strokeStyle = '#1d6f62';
      ctx.lineWidth = 0.22;
      ctx.beginPath();
      ctx.arc(ex, ez, 1.0, 0, Math.PI * 2);
      ctx.stroke();
      // Front entrance opening on the south wall.
      const fx = FRONT_DOOR.x / TILE;
      const fz = FRONT_DOOR.z / TILE;
      ctx.fillStyle = '#ffcc33';
      ctx.fillRect(fx - 2.2, fz - 0.35, 4.4, 0.7);
      // Back service door (locked).
      ctx.fillStyle = '#7a5cff';
      ctx.fillRect(32.3, 9.55, 1.4, 0.45);
      for (const entry of BREACH_ENTRIES) {
        const cx = entry.approach.x / TILE;
        const cz = entry.approach.z / TILE;
        ctx.fillStyle = entry.vent ? '#9bc28e' : '#ff9d5c';
        ctx.strokeStyle = '#241c3a';
        ctx.lineWidth = 0.1;
        if (entry.vent) {
          ctx.fillRect(cx - 0.3, cz - 0.35, 0.6, 0.7);
          ctx.strokeRect(cx - 0.3, cz - 0.35, 0.6, 0.7);
        } else {
          ctx.beginPath();
          ctx.arc(cx, cz, 0.32, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }
    this.bases.set(area, base);
    return base;
  }

  private roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  render(data: MinimapData): void {
    const ctx = this.ctx;
    const def = areaDef(data.area);
    const sx = this.canvas.width / def.cols;
    const sy = this.canvas.height / def.rowsCount;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.baseFor(data.area), 0, 0);
    ctx.setTransform(sx, 0, 0, sy, 0, 0);

    // guards: cones + dots
    for (const g of data.guards) {
      const gx = g.x / TILE;
      const gz = g.z / TILE;
      const range = (g.state === 'chase' ? DETECTION.guardChaseRange : DETECTION.guardPatrolRange) / TILE;
      const half = g.state === 'chase' ? DETECTION.guardHalfFovChase : DETECTION.guardHalfFovPatrol;
      ctx.beginPath();
      ctx.moveTo(gx, gz);
      const steps = 12;
      for (let i = 0; i <= steps; i++) {
        const a = g.yaw - half + (2 * half * i) / steps;
        ctx.lineTo(gx + Math.sin(a) * range * 0.92, gz + Math.cos(a) * range * 0.92);
      }
      ctx.closePath();
      ctx.fillStyle = g.state === 'chase' ? 'rgba(255,66,87,0.34)' : g.state === 'suspicious' ? 'rgba(255,154,61,0.3)' : 'rgba(255,210,63,0.25)';
      ctx.fill();
    }

    // mystery clues: pulsing yellow diamonds
    for (const c of data.clues ?? []) {
      if (c.collected) continue;
      const cx = c.x / TILE;
      const cz = c.z / TILE;
      const r = 0.46 + 0.08 * Math.sin(data.time * 5 + cx);
      ctx.beginPath();
      ctx.moveTo(cx, cz - r);
      ctx.lineTo(cx + r, cz);
      ctx.lineTo(cx, cz + r);
      ctx.lineTo(cx - r, cz);
      ctx.closePath();
      ctx.fillStyle = '#ffcc33';
      ctx.fill();
      ctx.strokeStyle = '#241c3a';
      ctx.lineWidth = 0.16;
      ctx.stroke();
    }

    // target + npcs
    for (const n of data.npcs) {
      if (!n.alive) continue;
      const nx = n.x / TILE;
      const nz = n.z / TILE;
      if (n.id === data.targetId) {
        const pulse = 0.56 + 0.16 * Math.sin(data.time * 5);
        ctx.beginPath();
        ctx.arc(nx, nz, pulse, 0, Math.PI * 2);
        ctx.strokeStyle = '#ff3d5a';
        ctx.lineWidth = 0.2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(nx, nz, 0.36, 0, Math.PI * 2);
        ctx.fillStyle = '#ff3d5a';
        ctx.fill();
        ctx.strokeStyle = '#241c3a';
        ctx.lineWidth = 0.15;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(nx, nz, 0.26, 0, Math.PI * 2);
        ctx.fillStyle = '#fff6e3';
        ctx.fill();
        ctx.strokeStyle = '#241c3a';
        ctx.lineWidth = 0.12;
        ctx.stroke();
      }
    }

    // guards dot
    for (const g of data.guards) {
      const gx = g.x / TILE;
      const gz = g.z / TILE;
      ctx.beginPath();
      ctx.arc(gx, gz, 0.38, 0, Math.PI * 2);
      ctx.fillStyle = g.state === 'chase' ? '#ff4257' : g.state === 'suspicious' ? '#ff9a3d' : '#ffd23f';
      ctx.fill();
      ctx.strokeStyle = '#241c3a';
      ctx.lineWidth = 0.17;
      ctx.stroke();
    }

    // players (jailed agents are down in the basement, off this floor)
    for (const p of data.players) {
      if (p.jailed) continue;
      const px = p.x / TILE;
      const pz = p.z / TILE;
      if (p.self) {
        ctx.beginPath();
        ctx.arc(px, pz, 0.62, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(px, pz, p.self ? 0.5 : 0.38, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
      ctx.strokeStyle = '#241c3a';
      ctx.lineWidth = 0.17;
      ctx.stroke();
      if (p.self) {
        ctx.beginPath();
        ctx.moveTo(px + Math.sin(p.yaw) * 0.95, pz + Math.cos(p.yaw) * 0.95);
        ctx.lineTo(px + Math.sin(p.yaw + 2.4) * 0.45, pz + Math.cos(p.yaw + 2.4) * 0.45);
        ctx.lineTo(px + Math.sin(p.yaw - 2.4) * 0.45, pz + Math.cos(p.yaw - 2.4) * 0.45);
        ctx.closePath();
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.strokeStyle = '#241c3a';
        ctx.lineWidth = 0.14;
        ctx.stroke();
      }
    }
  }
}
