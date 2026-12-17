import * as THREE from 'three';
import {
  GATE_POS,
  KIOSK_POS,
  LOBBY_GATE_X_MAX,
  LOBBY_GATE_X_MIN,
  LOBBY_GATE_Z,
  MAP_H,
  MAP_W,
  TILE,
  WORLD_H,
  WORLD_W,
  charAt,
  tileToWorld,
} from '../../shared/map';
import { flatMat, makeCanvasTexture, toonMat, outlineGroup } from './materials';

/** Interior wall height. The south outer wall is a low cutaway ledge so the camera can see the lobby. */
const WALL_H = 2.45;
const LEDGE_H = 0.55;
const BOX = new THREE.BoxGeometry(1, 1, 1);
const TOP = 0.87; // standard table-top surface

type Zone = 'break' | 'server' | 'exec' | 'corridor' | 'pit' | 'boardroom' | 'records' | 'lobby' | 'security';

const FLOOR_PALETTE: Record<Zone, [string, string]> = {
  break: ['#ffd0b8', '#ffc4a9'],
  server: ['#bdeee3', '#b0e8dc'],
  exec: ['#e3d2ff', '#d7c2ff'],
  corridor: ['#d8f1e5', '#ccebdd'],
  pit: ['#ffe2ad', '#ffd99b'],
  boardroom: ['#c5e2ff', '#b8d9fc'],
  records: ['#ecd9bc', '#e3cdaa'],
  lobby: ['#fbf0d9', '#f4e7cd'],
  security: ['#cfd7ea', '#c2cbe0'],
};

const CHAIR_COLORS = ['#ff6b7a', '#3dd6c6', '#ffcc33', '#a78bfa', '#fb923c', '#60a5fa'];
const SCREEN_COLORS = ['#7df9ff', '#ffb3f0', '#ffe27a', '#9dffb0', '#c4b5fd'];

interface Comp {
  cells: Array<[number, number]>;
  minC: number;
  maxC: number;
  minR: number;
  maxR: number;
}

interface BoxOpts {
  rx?: number;
  ry?: number;
  rz?: number;
  mat?: THREE.Material;
  cast?: boolean;
  receive?: boolean;
}

function zoneAt(col: number, row: number): Zone {
  if (row <= 5) return col <= 9 ? 'break' : col <= 19 ? 'server' : 'exec';
  if (row <= 8) return 'corridor';
  if (row <= 14) return col <= 17 ? 'pit' : 'boardroom';
  return col <= 9 ? 'records' : col <= 19 ? 'lobby' : 'security';
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shade(hex: string, dl: number): string {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, dl);
  return '#' + c.getHexString();
}

function box(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  color: string,
  x: number,
  y: number,
  z: number,
  opts: BoxOpts = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(BOX, opts.mat ?? toonMat(color));
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  if (opts.rx) mesh.rotation.x = opts.rx;
  if (opts.ry) mesh.rotation.y = opts.ry;
  if (opts.rz) mesh.rotation.z = opts.rz;
  mesh.castShadow = opts.cast ?? true;
  mesh.receiveShadow = opts.receive ?? true;
  parent.add(mesh);
  return mesh;
}

function glowBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  color: string,
  x: number,
  y: number,
  z: number,
  opacity = 1,
): THREE.Mesh {
  return box(parent, w, h, d, color, x, y, z, {
    mat: flatMat(color, opacity < 1 ? { transparent: true, opacity } : {}),
    cast: false,
    receive: false,
  });
}

function cylinder(
  parent: THREE.Object3D,
  rTop: number,
  rBot: number,
  h: number,
  color: string,
  x: number,
  y: number,
  z: number,
  seg = 12,
  opts: { rx?: number; rz?: number; mat?: THREE.Material; cast?: boolean } = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), opts.mat ?? toonMat(color));
  mesh.position.set(x, y, z);
  if (opts.rx) mesh.rotation.x = opts.rx;
  if (opts.rz) mesh.rotation.z = opts.rz;
  mesh.castShadow = opts.cast ?? true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function sphere(
  parent: THREE.Object3D,
  r: number,
  color: string,
  x: number,
  y: number,
  z: number,
  sx = 1,
  sy = 1,
  sz = 1,
  cast = true,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), toonMat(color));
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function roundedRectGeo(w: number, h: number, r: number): THREE.ShapeGeometry {
  const rr = Math.min(r, w / 2, h / 2);
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + rr, -h / 2);
  s.lineTo(w / 2 - rr, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + rr);
  s.lineTo(w / 2, h / 2 - rr);
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - rr, h / 2);
  s.lineTo(-w / 2 + rr, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - rr);
  s.lineTo(-w / 2, -h / 2 + rr);
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + rr, -h / 2);
  s.closePath();
  const geo = new THREE.ShapeGeometry(s, 10);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function tableStyle(comp: Comp): 'boardroom' | 'exec' | 'break' | 'lobby' | 'security' | 'server' | 'generic' {
  if (comp.minR >= 16) return comp.minC >= 20 ? 'security' : 'lobby';
  if (comp.maxR <= 5) {
    if (comp.maxC <= 9) return 'break';
    if (comp.maxC <= 19) return 'server';
    return 'exec';
  }
  if (comp.minR >= 10 && comp.maxR <= 12 && comp.minC >= 21) return 'boardroom';
  return 'generic';
}

function componentsOf(target: string): Comp[] {
  const seen = new Set<string>();
  const out: Comp[] = [];
  for (let r = 0; r < MAP_H; r++) {
    for (let c = 0; c < MAP_W; c++) {
      if (charAt(c, r) !== target || seen.has(`${c},${r}`)) continue;
      const cells: Array<[number, number]> = [];
      const queue: Array<[number, number]> = [[c, r]];
      seen.add(`${c},${r}`);
      while (queue.length) {
        const [cc, cr] = queue.shift()!;
        cells.push([cc, cr]);
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nc = cc + dc;
          const nr = cr + dr;
          const k = `${nc},${nr}`;
          if (charAt(nc, nr) === target && !seen.has(k)) {
            seen.add(k);
            queue.push([nc, nr]);
          }
        }
      }
      const cols = cells.map(([cc]) => cc);
      const rows = cells.map(([, rr]) => rr);
      out.push({
        cells,
        minC: Math.min(...cols),
        maxC: Math.max(...cols),
        minR: Math.min(...rows),
        maxR: Math.max(...rows),
      });
    }
  }
  return out;
}

function makeChair(seat: string, frame = '#2a2238'): THREE.Group {
  const g = new THREE.Group();
  box(g, 0.62, 0.13, 0.6, seat, 0, 0.52, 0);
  box(g, 0.62, 0.62, 0.13, seat, 0, 0.85, -0.285);
  box(g, 0.46, 0.06, 0.46, shade(seat, 0.1), 0, 0.6, 0.02);
  cylinder(g, 0.065, 0.075, 0.42, frame, 0, 0.27, 0, 8);
  cylinder(g, 0.34, 0.37, 0.07, frame, 0, 0.045, 0, 10);
  for (const a of [0, Math.PI * 0.66, Math.PI * 1.33]) {
    box(g, 0.1, 0.06, 0.34, frame, Math.sin(a) * 0.28, 0.04, Math.cos(a) * 0.28, { ry: a });
  }
  return g;
}

export class OfficeWorld {
  readonly group = new THREE.Group();
  private readonly blinkers: Array<{ mesh: THREE.Object3D; phase: number; speed: number }> = [];
  private readonly extractArcs: THREE.Object3D[] = [];
  private readonly rings: THREE.Mesh[] = [];
  private extractGem!: THREE.Mesh;
  private extractGlow!: THREE.Mesh;
  private extractSprite!: THREE.Sprite;
  private readonly gateArms: Array<{ pivot: THREE.Group; openYaw: number }> = [];
  private readonly gateLampMats: THREE.MeshBasicMaterial[] = [];
  private gateOpenUntil = -1;
  private gateOpenAmount = 0;
  private time = 0;

  constructor() {
    this.group.name = 'office-world';
    this.buildFloorAndWalls();
    this.buildRugs();
    this.buildDecals();
    this.buildPosters();
    this.buildTables();
    this.buildDesks();
    this.buildSofas();
    this.buildTallFurniture();
    this.buildPlants();
    this.buildEntryCheckpoint();
    this.buildExtraction();
  }

  /** Swing the ID turnstile arms open and turn the access lamps green for a few seconds. */
  openGate(seconds = 3.5): void {
    this.gateOpenUntil = this.time + seconds;
  }

  update(dt: number): void {
    this.time += dt;
    this.group.position.y = 0;
    const gateWantOpen = this.time < this.gateOpenUntil ? 1 : 0;
    this.gateOpenAmount += (gateWantOpen - this.gateOpenAmount) * Math.min(1, dt * 6.5);
    for (const arm of this.gateArms) arm.pivot.rotation.y = arm.openYaw * this.gateOpenAmount;
    for (const mat of this.gateLampMats) mat.color.setHex(gateWantOpen > 0 ? 0x42d17a : 0xffcc33);
    for (const b of this.blinkers) {
      const on = Math.sin(this.time * b.speed + b.phase) > -0.15;
      b.mesh.scale.y = on ? 1 : 0.25;
    }
    for (const arc of this.extractArcs) arc.rotation.y += dt * 0.7;
    this.rings[0]!.rotation.z = Math.sin(this.time * 1.4) * 0.12;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.6);
    this.rings[1]!.scale.setScalar(1 + pulse * 0.045);
    this.extractGem.position.y = 2.72 + Math.sin(this.time * 2.4) * 0.16;
    this.extractGem.rotation.y += dt * 1.7;
    this.extractGem.rotation.x = Math.sin(this.time * 0.9) * 0.25;
    (this.extractGlow.material as THREE.MeshBasicMaterial).opacity = 0.1 + pulse * 0.07;
    this.extractSprite.position.y = 3.88 + Math.sin(this.time * 1.7) * 0.08;
  }

  // ------------------------------------------------------------ floor + walls

  private buildFloorAndWalls(): void {
    const base = new THREE.Mesh(new THREE.BoxGeometry(WORLD_W + 13, 0.6, WORLD_H + 11), toonMat('#3a2f60'));
    base.position.set(WORLD_W / 2, -0.42, WORLD_H / 2);
    base.receiveShadow = true;
    this.group.add(base);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(WORLD_W + 22, 0.5, WORLD_H + 20), toonMat('#2a2148'));
    trim.position.set(WORLD_W / 2, -0.82, WORLD_H / 2);
    trim.receiveShadow = true;
    this.group.add(trim);

    // Floor tiles for every cell (including under walls, so nothing floats).
    const total = MAP_W * MAP_H;
    const floorGeo = new THREE.BoxGeometry(TILE, 0.16, TILE);
    const floorMat = toonMat('#ffffff');
    const floorMesh = new THREE.InstancedMesh(floorGeo, floorMat, total);
    floorMesh.receiveShadow = true;
    floorMesh.castShadow = false;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let idx = 0;
    for (let r = 0; r < MAP_H; r++) {
      for (let c = 0; c < MAP_W; c++) {
        dummy.position.set((c + 0.5) * TILE, -0.08, (r + 0.5) * TILE);
        dummy.updateMatrix();
        floorMesh.setMatrixAt(idx, dummy.matrix);
        const ch = charAt(c, r);
        if (ch === '#') {
          color.set('#3d3261');
        } else {
          const pal = FLOOR_PALETTE[zoneAt(c, r)];
          color.set((c + r) % 2 === 0 ? pal[0] : pal[1]);
        }
        floorMesh.setColorAt(idx, color);
        idx++;
      }
    }
    floorMesh.instanceColor!.needsUpdate = true;
    this.group.add(floorMesh);

    // Walls: tall interiors, with the south edge cut away to a low ledge for a playable camera view.
    const wallCells: Array<[number, number]> = [];
    for (let r = 0; r < MAP_H; r++) {
      for (let c = 0; c < MAP_W; c++) {
        if (charAt(c, r) === '#') wallCells.push([c, r]);
      }
    }
    const bodyMesh = new THREE.InstancedMesh(BOX, toonMat('#ffffff'), wallCells.length);
    const capMesh = new THREE.InstancedMesh(BOX, toonMat('#ffffff'), wallCells.length);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    capMesh.castShadow = true;
    capMesh.receiveShadow = true;

    wallCells.forEach(([c, r], i) => {
      const southEdge = r === MAP_H - 1;
      const h = southEdge ? LEDGE_H : WALL_H;
      dummy.position.set((c + 0.5) * TILE, h / 2, (r + 0.5) * TILE);
      dummy.scale.set(TILE, h, TILE);
      dummy.updateMatrix();
      bodyMesh.setMatrixAt(i, dummy.matrix);
      bodyMesh.setColorAt(i, color.set((c + r) % 2 === 0 ? '#8c79c4' : '#8572bd'));

      dummy.position.set((c + 0.5) * TILE, h + 0.075, (r + 0.5) * TILE);
      dummy.scale.set(TILE + 0.08, 0.15, TILE + 0.08);
      dummy.updateMatrix();
      capMesh.setMatrixAt(i, dummy.matrix);
      capMesh.setColorAt(i, color.set(southEdge ? '#6a59a0' : (c + r) % 2 === 0 ? '#4d4076' : '#473a6e'));
    });
    bodyMesh.instanceColor!.needsUpdate = true;
    capMesh.instanceColor!.needsUpdate = true;
    this.group.add(bodyMesh, capMesh);

    // A cream trim strip along the top of the cutaway ledge makes the diorama edge read clearly.
    box(this.group, WORLD_W - 0.2, 0.12, 0.16, '#fff1d6', WORLD_W / 2, LEDGE_H + 0.08, WORLD_H - 0.06);
  }

  // -------------------------------------------------------------------- rugs

  private rug(x: number, z: number, w: number, d: number, radius: number, color: string, y: number): THREE.Mesh {
    const mesh = new THREE.Mesh(roundedRectGeo(w, d, radius), toonMat(color));
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  private circleRug(x: number, z: number, radius: number, color: string, y: number): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 48), toonMat(color));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  private buildRugs(): void {
    // Long corridor runner
    this.rug(32, 16, 56, 1.5, 0.7, '#ff8e72', 0.012);
    this.rug(32, 16, 55, 0.75, 0.36, '#ffd6a5', 0.016);
    // Boardroom
    this.rug(50, 23.55, 15.5, 4.5, 0.9, '#2f8f9d', 0.012);
    this.rug(50, 23.55, 14.8, 3.8, 0.7, '#59b9b0', 0.017);
    // Executive suite
    this.rug(50.5, 7.0, 9.8, 7.4, 1.2, '#f59bb8', 0.012);
    this.rug(50.5, 7.0, 9.0, 6.6, 1.0, '#ffd0df', 0.017);
    // Break room
    this.rug(8.2, 5.2, 5.4, 3.6, 0.9, '#ff9e8a', 0.012);
    this.rug(8.2, 5.2, 4.7, 2.9, 0.7, '#ffc2b0', 0.017);
    // Lobby round rug (spawn area)
    this.circleRug(31, 35.2, 3.05, '#35c2b5', 0.012);
    this.circleRug(31, 35.2, 2.55, '#fff6e3', 0.018);
    this.circleRug(31, 35.2, 1.95, '#ffcc4d', 0.024);
    // Server room
    this.rug(30, 7.0, 8.6, 6.6, 0.8, '#69c7b6', 0.012);
    this.rug(30, 7.0, 8.0, 6.0, 0.6, '#a3eadc', 0.017);
  }

  // ------------------------------------------------------------------ decals

  private floorDecal(text: string, x: number, z: number, width: number, color: string, opacity: number, y = 0.034): void {
    const height = width * 0.25;
    const tex = makeCanvasTexture(1024, 256, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.font = '900 150px "Arial Black", Impact, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.fillText(text, w / 2, h / 2 + 8);
    });
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false, toneMapped: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.renderOrder = 1;
    this.group.add(mesh);
  }

  private buildDecals(): void {
    this.floorDecal('BREAK ROOM', 9.4, 11.25, 3.9, '#7a3b2e', 0.42);
    this.floorDecal('IT DEPT', 30.5, 11.25, 3.4, '#1e5f58', 0.42);
    this.floorDecal('EXECUTIVE', 50.5, 11.25, 3.9, '#4a2d7a', 0.38);
    this.floorDecal('THE PIT', 18, 27.05, 5.2, '#7a4220', 0.3);
    this.floorDecal('BOARDROOM', 50, 27.05, 5.4, '#1e4b7a', 0.34);
    this.floorDecal('RECORDS', 10, 37.0, 4.4, '#5a3a1e', 0.4);
    this.floorDecal('SECURITY', 50.5, 41.0, 4.5, '#2a3357', 0.36);
    this.floorDecal('SYNERGY', 31, 35.25, 3.6, '#3a2e5f', 0.62, 0.031);
  }

  // ----------------------------------------------------------------- posters

  private poster(
    title: string,
    sub: string,
    bg: string,
    fg: string,
    accent: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
  ): void {
    box(this.group, w + 0.18, h + 0.18, 0.08, '#fff1d6', x, y, z - 0.02);
    const tex = makeCanvasTexture(512, 620, (ctx, W, H) => {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = accent;
      // playful sunburst corner shapes
      ctx.beginPath();
      ctx.arc(W - 40, 40, 150, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(20, H - 20, 100, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#241c3a';
      ctx.lineWidth = 18;
      ctx.strokeRect(20, 20, W - 40, H - 40);
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 92px "Arial Black", Impact, Arial, sans-serif';
      ctx.lineWidth = 16;
      ctx.strokeStyle = '#241c3a';
      ctx.lineJoin = 'round';
      ctx.strokeText(title, W / 2, H * 0.36);
      ctx.fillText(title, W / 2, H * 0.36);
      ctx.font = '900 38px "Arial Black", Impact, Arial, sans-serif';
      const words = sub.split(' ');
      const lines: string[] = [];
      let line = '';
      for (const word of words) {
        if ((line + ' ' + word).trim().length > 15 && line) {
          lines.push(line);
          line = word;
        } else {
          line = (line + ' ' + word).trim();
        }
      }
      if (line) lines.push(line);
      lines.forEach((ln, i) => {
        const ly = H * 0.62 + i * 48;
        ctx.strokeText(ln, W / 2, ly);
        ctx.fillText(ln, W / 2, ly);
      });
    });
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    plane.position.set(x, y, z + 0.035);
    this.group.add(plane);
  }

  private buildPosters(): void {
    // South-facing wall faces: row 6 (z=14), row 9 (z=20), row 15 (z=32).
    this.poster('SYNERGY', 'TOGETHER WE SYNERGIZE', '#ffcc33', '#241c3a', '#ff8e72', 17, 1.48, 14.02, 1.5, 1.75);
    this.poster('HUSTLE', 'GRIND. HUSTLE. REPEAT.', '#ff5d73', '#fff6e3', '#ffcc33', 17, 1.48, 20.02, 1.5, 1.75);
    this.poster('FOCUS', 'DISTRACTIONS ARE A CHOICE', '#3dd6c6', '#241c3a', '#fff1d6', 17, 1.48, 32.02, 1.5, 1.75);
    this.poster('LOYALTY', "WE'RE WATCHING", '#7a5cff', '#ffcc33', '#ff8e72', 45, 1.48, 32.02, 1.5, 1.75);
  }

  // ------------------------------------------------------------------ tables

  private addTableTopDecor(g: THREE.Group, cx: number, cz: number, w: number, d: number, style: ReturnType<typeof tableStyle>, seed: number): void {
    const rand = rng(seed);
    const paper = (dx: number, dz: number, ry = 0) => {
      box(g, 0.38, 0.022, 0.52, '#fffdf5', cx + dx, TOP + 0.012, cz + dz, { ry });
    };
    const mug = (dx: number, dz: number, color: string) => {
      cylinder(g, 0.085, 0.075, 0.16, color, cx + dx, TOP + 0.08, cz + dz, 10);
      // handle
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.022, 6, 10), toonMat(color));
      handle.position.set(cx + dx + 0.09, TOP + 0.08, cz + dz);
      handle.castShadow = true;
      g.add(handle);
    };
    const laptop = (dx: number, dz: number, ry: number, screenColor: string) => {
      const lap = new THREE.Group();
      lap.position.set(cx + dx, TOP, cz + dz);
      lap.rotation.y = ry;
      box(lap, 0.52, 0.045, 0.36, '#d9dbe9', 0, 0.025, 0);
      const lid = new THREE.Group();
      lid.position.set(0, 0.05, -0.15);
      lid.rotation.x = -0.3;
      lap.add(lid);
      box(lid, 0.52, 0.36, 0.035, '#343254', 0, 0.17, 0);
      glowBox(lid, 0.44, 0.28, 0.012, screenColor, 0, 0.17, 0.025);
      g.add(lap);
    };
    const tinyPlant = (dx: number, dz: number) => {
      cylinder(g, 0.12, 0.09, 0.18, '#e07a5f', cx + dx, TOP + 0.09, cz + dz, 10);
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 1), toonMat('#42d17a'));
      leaf.position.set(cx + dx, TOP + 0.29, cz + dz);
      leaf.castShadow = true;
      g.add(leaf);
      const leaf2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12, 1), toonMat('#2fbf71'));
      leaf2.position.set(cx + dx + 0.1, TOP + 0.23, cz + dz - 0.02);
      leaf2.castShadow = true;
      g.add(leaf2);
    };
    const donutPlate = (dx: number, dz: number) => {
      cylinder(g, 0.4, 0.4, 0.035, '#fffdf5', cx + dx, TOP + 0.02, cz + dz, 20);
      const colors = ['#ff8fa3', '#8b5a3c', '#ffd166'];
      colors.forEach((c, i) => {
        const donut = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.06, 8, 14), toonMat(c));
        donut.position.set(cx + dx + (i - 1) * 0.19, TOP + 0.085, cz + dz + (i === 1 ? 0.13 : -0.07));
        donut.rotation.x = Math.PI / 2;
        donut.castShadow = true;
        g.add(donut);
      });
    };

    if (style === 'boardroom') {
      const screenColors = [SCREEN_COLORS[0]!, SCREEN_COLORS[2]!, SCREEN_COLORS[4]!];
      [-3.8, 0, 3.8].forEach((dx, i) => laptop(dx, -0.28, 0.04, screenColors[i]!));
      for (const dx of [-4.7, -2.6, -1.3, 1.3, 2.6, 4.7]) {
        paper(dx, rand() > 0.5 ? 0.3 : -0.4, (rand() - 0.5) * 0.7);
      }
      [-3.2, 3.2, 0.0].forEach((dx, i) => mug(dx + 0.4, 0.42, ['#ff6b7a', '#3dd6c6', '#ffcc33'][i]!));
      tinyPlant(0, 0.36);
      mug(-0.45, 0.25, '#a78bfa');
      box(g, 0.6, 0.09, 0.3, '#fff8e7', cx - 2.0, TOP + 0.085, cz, { ry: 0.02 });
    } else if (style === 'exec') {
      laptop(-0.5, 0.05, 0.14, SCREEN_COLORS[2]!);
      box(g, 0.85, 0.2, 0.28, '#2a2238', cx + 1.0, TOP + 0.1, cz - 0.38);
      const strip = box(g, 0.7, 0.13, 0.02, '#ffcc33', cx + 1.0, TOP + 0.1, cz - 0.235, { mat: flatMat('#ffcc33'), cast: false });
      void strip;
      paper(0.55, 0.32, 0.2);
      paper(0.68, 0.28, -0.15);
      mug(-1.4, 0.34, '#ffcc33');
      // banker's lamp
      cylinder(g, 0.16, 0.19, 0.05, '#2f8f9d', cx - 1.75, TOP + 0.03, cz - 0.25, 12);
      box(g, 0.05, 0.38, 0.05, '#ffcc33', cx - 1.75, TOP + 0.22, cz - 0.25, { rz: 0.16 });
      box(g, 0.46, 0.1, 0.2, '#2f8f9d', cx - 1.66, TOP + 0.43, cz - 0.25, { rz: 0.08 });
      glowBox(g, 0.38, 0.03, 0.16, '#fff3b0', cx - 1.64, TOP + 0.375, cz - 0.25);
      tinyPlant(1.5, -0.3);
    } else if (style === 'break') {
      if (w > 4.5) {
        donutPlate(-0.8, 0.0);
        mug(0.8, 0.3, '#ff6b7a');
        mug(0.55, -0.32, '#3dd6c6');
        tinyPlant(1.25, 0.05);
      } else {
        donutPlate(-0.35, -0.1);
        mug(0.65, 0.25, '#ffcc33');
        paper(0.55, -0.4, 0.4);
      }
    } else if (style === 'lobby') {
      // monitor facing the visitor (south)
      const mon = new THREE.Group();
      mon.position.set(cx + 0.0, TOP, cz - 0.15);
      box(mon, 0.62, 0.44, 0.08, '#2a2648', 0, 0.34, 0);
      glowBox(mon, 0.52, 0.34, 0.015, '#7df9ff', 0, 0.34, 0.046);
      box(mon, 0.1, 0.16, 0.1, '#2a2648', 0, 0.08, 0);
      g.add(mon);
      sphere(g, 0.1, '#ffcc33', cx + 1.1, TOP + 0.11, cz + 0.22);
      cylinder(g, 0.16, 0.17, 0.035, '#2a2238', cx + 1.1, TOP + 0.025, cz + 0.22, 14);
      box(g, 0.5, 0.08, 0.36, '#ff8e72', cx - 1.3, TOP + 0.045, cz + 0.15, { ry: 0.12 });
      box(g, 0.44, 0.05, 0.32, '#fff1d6', cx - 1.28, TOP + 0.1, cz + 0.13, { ry: -0.06 });
      tinyPlant(1.55, -0.15);
    } else if (style === 'security') {
      for (let i = -1; i <= 1; i++) {
        const mon = new THREE.Group();
        mon.position.set(cx + i * 1.15, TOP, cz - 0.1);
        mon.rotation.y = -i * 0.12;
        box(mon, 0.92, 0.56, 0.09, '#22203c', 0, 0.45, 0);
        glowBox(mon, 0.8, 0.44, 0.015, [SCREEN_COLORS[0]!, SCREEN_COLORS[3]!, SCREEN_COLORS[1]!][i + 1]!, 0, 0.45, 0.052);
        box(mon, 0.12, 0.17, 0.1, '#22203c', 0, 0.11, 0);
        g.add(mon);
      }
      for (let i = 0; i < 3; i++) box(g, 0.5, 0.04, 0.18, '#d9dbe9', cx + (i - 1) * 1.15, TOP + 0.03, cz + 0.52);
      mug(1.85, 0.4, '#ffcc33');
      box(g, 0.48, 0.14, 0.36, '#fff1d6', cx - 2.0, TOP + 0.07, cz + 0.25, { ry: 0.2 });
      box(g, 0.36, 0.05, 0.26, '#ff8e72', cx - 2.0, TOP + 0.155, cz + 0.25, { ry: 0.2 });
    } else if (style === 'server') {
      laptop(-0.42, 0.12, 0.1, SCREEN_COLORS[3]!);
      laptop(0.42, -0.05, -0.1, SCREEN_COLORS[0]!);
      glowBox(g, 0.14, 0.05, 0.05, '#42d17a', cx + 0.0, TOP + 0.14, cz + 0.55);
      mug(-0.95, 0.35, '#ffcc33');
      cylinder(g, 0.07, 0.06, 0.34, '#3dd6c6', cx + 0.96, TOP + 0.17, cz + 0.38, 10);
    } else {
      paper(0, 0, 0.3);
      mug(0.5, 0.2, '#ff8e72');
    }
  }

  private buildTables(): void {
    const comps = componentsOf('t');
    comps.forEach((comp, ci) => {
      const cx = ((comp.minC + comp.maxC + 1) * TILE) / 2;
      const cz = ((comp.minR + comp.maxR + 1) * TILE) / 2;
      const w = (comp.maxC - comp.minC + 1) * TILE;
      const d = (comp.maxR - comp.minR + 1) * TILE;
      const style = tableStyle(comp);
      const colors: Record<string, { top: string; apron: string; leg: string }> = {
        boardroom: { top: '#c98a5a', apron: '#9b5f3a', leg: '#5a3a2a' },
        exec: { top: '#8c5a3c', apron: '#6d422b', leg: '#3d2a21' },
        break: { top: '#ffd166', apron: '#e0a23e', leg: '#8c6a3c' },
        lobby: { top: '#35c2b5', apron: '#239a91', leg: '#2d3b55' },
        security: { top: '#7e8cc4', apron: '#5c6aa0', leg: '#2f3757' },
        server: { top: '#4e5d8a', apron: '#3c4a74', leg: '#222b45' },
        generic: { top: '#e9b872', apron: '#c48f52', leg: '#6b4a30' },
      };
      const c = colors[style]!;
      const g = new THREE.Group();
      this.group.add(g);

      // table top, apron, legs
      box(g, w - 0.14, 0.14, d - 0.14, c.top, cx, 0.8, cz);
      box(g, w - 0.34, 0.24, d - 0.34, c.apron, cx, 0.62, cz);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          box(g, 0.16, 0.72, 0.16, c.leg, cx + sx * (w / 2 - 0.3), 0.36, cz + sz * (d / 2 - 0.3));
        }
      }
      // subtle top rim
      box(g, w - 0.1, 0.045, d - 0.1, shade(c.top, 0.05), cx, 0.885, cz);

      this.addTableTopDecor(g, cx, cz, w, d, style, 100 + ci * 17);

      // chairs
      if (style === 'boardroom') {
        for (let i = 0; i < 6; i++) {
          const x = cx + (i - 2.5) * 1.92;
          const seat = CHAIR_COLORS[i % CHAIR_COLORS.length]!;
          const north = makeChair(seat);
          north.position.set(x, 0, cz - d / 2 - 0.56);
          g.add(north);
          const south = makeChair(CHAIR_COLORS[(i + 2) % CHAIR_COLORS.length]!);
          south.position.set(x, 0, cz + d / 2 + 0.56);
          south.rotation.y = Math.PI;
          g.add(south);
        }
      } else if (style === 'exec') {
        const chair = makeChair('#6d4bd8', '#ffcc33');
        chair.position.set(cx, 0, cz - d / 2 - 0.68);
        chair.scale.setScalar(1.15);
        g.add(chair);
      } else if (style === 'lobby') {
        const chair = makeChair('#ffcc33');
        chair.position.set(cx, 0, cz - d / 2 - 0.62);
        g.add(chair);
      } else if (style === 'security') {
        for (const dx of [-0.85, 0.85]) {
          const chair = makeChair(dx < 0 ? '#ff6b7a' : '#3dd6c6');
          chair.position.set(cx + dx, 0, cz - d / 2 - 0.62);
          g.add(chair);
        }
      } else if (style === 'break') {
        const n = Math.max(1, Math.floor(w / 2.3));
        for (let i = 0; i < n; i++) {
          const x = cx + (i - (n - 1) / 2) * 1.75;
          const south = makeChair(CHAIR_COLORS[(i + 1) % CHAIR_COLORS.length]!);
          south.position.set(x, 0, cz + d / 2 + 0.52);
          south.rotation.y = Math.PI;
          g.add(south);
          const cellNorth = charAt(comp.minC, comp.minR - 1);
          if (cellNorth === '.' || cellNorth === 'X') {
            const north = makeChair(CHAIR_COLORS[(i + 3) % CHAIR_COLORS.length]!);
            north.position.set(x, 0, cz - d / 2 - 0.52);
            g.add(north);
          }
        }
      }
    });
  }

  // ------------------------------------------------------------------- desks

  private buildDesks(): void {
    let seed = 0;
    for (let r = 0; r < MAP_H; r++) {
      for (let c = 0; c < MAP_W; c++) {
        if (charAt(c, r) !== 'd') continue;
        seed++;
        const rand = rng(seed * 97 + 11);
        const p = tileToWorld(c, r);
        const southOk = (() => {
          const ch = charAt(c, r + 1);
          return ch === '.' || ch === 'X';
        })();
        const northOk = (() => {
          const ch = charAt(c, r - 1);
          return ch === '.' || ch === 'X';
        })();
        const flip = !southOk && northOk;

        const g = new THREE.Group();
        g.position.set(p.x, 0, p.z);
        if (flip) g.rotation.y = Math.PI;
        this.group.add(g);

        const topColor = ['#f1c892', '#eef2f9', '#ffd9a6', '#d8ecf5'][seed % 4]!;
        const frame = '#2d2a45';
        const chairColor = CHAIR_COLORS[(seed * 3) % CHAIR_COLORS.length]!;
        const screenColor = SCREEN_COLORS[(seed * 2 + 1) % SCREEN_COLORS.length]!;

        // desk top + modesty panel + legs
        box(g, 1.82, 0.1, 1.14, topColor, 0, 0.76, 0);
        box(g, 1.7, 0.56, 0.08, shade(topColor, -0.12), 0, 0.45, -0.5);
        box(g, 1.72, 0.09, 1.04, shade(topColor, -0.06), 0, 0.67, 0);
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            box(g, 0.09, 0.72, 0.09, frame, sx * 0.84, 0.36, sz * 0.5);
          }
        }
        // monitor
        box(g, 0.08, 0.22, 0.08, frame, 0, 0.91, -0.32);
        box(g, 0.34, 0.035, 0.2, frame, 0, 0.8, -0.32);
        box(g, 0.78, 0.48, 0.075, '#2a2648', 0, 1.16, -0.3);
        glowBox(g, 0.66, 0.36, 0.02, screenColor, 0, 1.16, -0.255);
        // tiny fake code lines on the screen
        for (let k = 0; k < 3; k++) {
          glowBox(g, 0.16 + rand() * 0.3, 0.035, 0.012, '#ffffff', -0.2 + (0.16 + rand() * 0.3) / 2, 1.26 - k * 0.09, -0.242, 0.55);
        }
        // keyboard + mouse + mug + papers
        box(g, 0.62, 0.035, 0.2, '#fff8ea', 0, 0.825, 0.22);
        box(g, 0.12, 0.035, 0.16, '#d9dbe9', 0.48, 0.825, 0.23);
        const mugColor = CHAIR_COLORS[(seed + 2) % CHAIR_COLORS.length]!;
        cylinder(g, 0.075, 0.065, 0.15, mugColor, -0.62 + rand() * 0.15, 0.885, 0.15 + rand() * 0.2, 10);
        box(g, 0.3, 0.02, 0.4, '#fffdf5', 0.55, 0.82, 0.02, { ry: (rand() - 0.5) * 0.8 });
        if (rand() > 0.55) {
          cylinder(g, 0.08, 0.065, 0.14, '#e07a5f', 0.66, 0.88, -0.25, 8);
          const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 1), toonMat('#42d17a'));
          leaf.position.set(0.66, 1.03, -0.25);
          leaf.castShadow = true;
          g.add(leaf);
        }
        // chair
        const chair = makeChair(chairColor);
        chair.position.set(0, 0, 1.02);
        g.add(chair);
      }
    }
  }

  // ------------------------------------------------------------------- sofas

  private buildSofas(): void {
    const palettes: Array<{ base: string; cushion: string; accent: string; back: string }> = [
      { base: '#ff7f8e', cushion: '#ffa6b0', accent: '#ffd166', back: '#e66575' },
      { base: '#8b6cf6', cushion: '#a993ff', accent: '#ffd166', back: '#7355dd' },
      { base: '#4f9fe8', cushion: '#82bdf4', accent: '#ffcc4d', back: '#3a82c7' },
    ];
    componentsOf('s').forEach((comp, ci) => {
      const zone = zoneAt(comp.minC, comp.minR);
      const pal = zone === 'exec' ? palettes[1]! : zone === 'security' ? palettes[2]! : palettes[0]!;
      const cx = ((comp.minC + comp.maxC + 1) * TILE) / 2;
      const cz = ((comp.minR + comp.maxR + 1) * TILE) / 2;
      const w = (comp.maxC - comp.minC + 1) * TILE;
      const d = (comp.maxR - comp.minR + 1) * TILE;
      const g = new THREE.Group();
      this.group.add(g);

      box(g, w - 0.2, 0.4, d - 0.3, pal.base, cx, 0.3, cz);
      box(g, w - 0.2, 0.78, 0.3, pal.back, cx, 0.68, cz - d / 2 + 0.3);
      box(g, w - 0.36, 0.16, 0.2, pal.cushion, cx, 1.05, cz - d / 2 + 0.32);
      for (const s of [-1, 1]) {
        box(g, 0.28, 0.62, d - 0.28, pal.base, cx + s * (w / 2 - 0.24), 0.56, cz);
        for (const sz of [-1, 1]) {
          box(g, 0.18, 0.12, 0.18, '#3d2b2b', cx + s * (w / 2 - 0.3), 0.06, cz + sz * (d / 2 - 0.35));
        }
      }
      const n = Math.max(2, Math.round(w / 1.1));
      const cw = (w - 0.86) / n;
      for (let i = 0; i < n; i++) {
        box(g, cw - 0.08, 0.17, d - 0.62, pal.cushion, cx - (w - 0.86) / 2 + cw * (i + 0.5), 0.58, cz + 0.1);
      }
      // throw pillows
      box(g, 0.46, 0.44, 0.16, pal.accent, cx - w / 2 + 0.72, 0.86, cz - 0.05, { rx: -0.3, ry: 0.25, rz: 0.12 });
      box(g, 0.42, 0.4, 0.15, '#fff1d6', cx + w / 2 - 0.75, 0.85, cz - 0.04, { rx: -0.25, ry: -0.3, rz: -0.1 });
      void ci;
    });
  }

  // ---------------------------------------------------------------- tall stuff

  private buildTallFurniture(): void {
    const comps = componentsOf('c');
    comps.forEach((comp, ci) => {
      const cx = ((comp.minC + comp.maxC + 1) * TILE) / 2;
      const cz = ((comp.minR + comp.maxR + 1) * TILE) / 2;
      const w = (comp.maxC - comp.minC + 1) * TILE;
      const d = (comp.maxR - comp.minR + 1) * TILE;
      const zone = zoneAt(comp.minC, comp.minR);
      const g = new THREE.Group();
      this.group.add(g);
      const rand = rng(ci * 31 + 7);
      const frontZ = cz + d / 2;

      if (zone === 'server') {
        // server rack
        box(g, w - 0.12, 2.12, d - 0.12, '#27345e', cx, 1.06, cz);
        box(g, w - 0.02, 0.1, d - 0.02, '#3d4f88', cx, 2.15, cz);
        box(g, w - 0.34, 1.82, 0.05, '#18213f', cx, 1.08, frontZ + 0.005);
        const cols = Math.max(3, Math.round(w / 0.42));
        for (let row = 0; row < 5; row++) {
          for (let col = 0; col < cols; col++) {
            const x = cx - w / 2 + 0.34 + ((w - 0.68) * col) / Math.max(1, cols - 1);
            const y = 0.38 + row * 0.36;
            if ((row + col) % 3 === 1) {
              box(g, w - 0.55, 0.035, 0.03, '#4f63a0', cx, y - 0.1, frontZ + 0.045, { cast: false });
            }
            const ledColors = ['#42d17a', '#ffcc33', '#7df9ff', '#ff5d73'];
            const on = rand() > 0.22;
            const color = on ? ledColors[Math.floor(rand() * ledColors.length)]! : '#0e1530';
            const led = glowBox(g, 0.15, 0.065, 0.035, color, x, y, frontZ + 0.05);
            if (on) this.blinkers.push({ mesh: led, phase: rand() * 6.28, speed: 1.5 + rand() * 5.5 });
          }
        }
        // top status strip
        glowBox(g, w - 0.5, 0.055, 0.03, '#42d17a', cx, 2.0, frontZ + 0.035);
        // cable tubes on the side
        cylinder(g, 0.05, 0.05, 1.5, '#14172c', cx - w / 2 - 0.02, 0.9, frontZ - 0.2, 6);
      } else if (zone === 'exec') {
        // executive bookcase
        box(g, w - 0.14, 2.05, d - 0.16, '#7b4b2a', cx, 1.025, cz);
        box(g, w - 0.03, 0.1, d - 0.04, '#99603a', cx, 2.09, cz);
        box(g, w - 0.36, 1.74, 0.05, '#4f2f1c', cx, 1.04, frontZ - 0.065);
        const rows = 4;
        const rowH = 1.74 / rows;
        for (let row = 0; row < rows; row++) {
          const shelfY = 0.24 + row * rowH;
          box(g, w - 0.24, 0.07, 0.24, '#b16e3f', cx, shelfY, frontZ - 0.12);
          let bx = cx - w / 2 + 0.34;
          while (bx < cx + w / 2 - 0.35) {
            const bw = 0.11 + rand() * 0.08;
            const bh = 0.36 + rand() * 0.2;
            const bc = ['#ff6b7a', '#3dd6c6', '#ffcc33', '#a78bfa', '#60a5fa', '#fb923c', '#fff1d6'][Math.floor(rand() * 7)]!;
            box(g, bw, bh, 0.2, bc, bx + bw / 2, shelfY + 0.035 + bh / 2, frontZ - 0.14);
            bx += bw + 0.025;
          }
        }
      } else if (zone === 'records') {
        // records shelves with binders
        box(g, w - 0.12, 2.08, d - 0.16, '#9c653d', cx, 1.04, cz);
        box(g, w - 0.02, 0.1, d - 0.06, '#bd7d4d', cx, 2.12, cz);
        box(g, w - 0.34, 1.78, 0.05, '#5a3520', cx, 1.05, frontZ - 0.065);
        const rows = 4;
        const rowH = 1.78 / rows;
        for (let row = 0; row < rows; row++) {
          const shelfY = 0.22 + row * rowH;
          box(g, w - 0.24, 0.07, 0.24, '#d39a63', cx, shelfY, frontZ - 0.12);
          let bx = cx - w / 2 + 0.32;
          while (bx < cx + w / 2 - 0.34) {
            const bw = 0.12 + rand() * 0.07;
            const bh = 0.34 + rand() * 0.16;
            const bc = ['#4f8fe8', '#ff6b7a', '#ffcc33', '#3dd6c6', '#f5efe0', '#a78bfa'][Math.floor(rand() * 6)]!;
            box(g, bw, bh, 0.24, bc, bx + bw / 2, shelfY + 0.035 + bh / 2, frontZ - 0.14);
            glowBox(g, bw * 0.62, 0.045, 0.02, '#fffdf5', bx + bw / 2, shelfY + 0.035 + bh * 0.66, frontZ - 0.008, 0.7);
            bx += bw + 0.03;
          }
        }
      } else if (zone === 'break') {
        // kitchen counter with coffee machine and snacks
        box(g, w - 0.1, 1.58, d - 0.16, '#2f9f9b', cx, 0.79, cz);
        box(g, w + 0.02, 0.14, d + 0.02, '#fff1d6', cx, 1.65, cz);
        box(g, w - 0.2, 0.08, d - 0.2, '#f2b04a', cx, 0.06, cz);
        const doors = Math.max(1, Math.round(w / 1.7));
        const dw = (w - 0.34) / doors;
        for (let i = 0; i < doors; i++) {
          const dx = cx - (w - 0.34) / 2 + dw * (i + 0.5);
          box(g, dw - 0.08, 1.08, 0.045, '#3bb5b0', dx, 0.82, frontZ - 0.055);
          box(g, dw - 0.08, 0.012, 0.05, '#2a8a86', dx, 0.82, frontZ - 0.03, { cast: false });
          sphere(g, 0.045, '#ffd23f', dx + dw * 0.28, 1.02, frontZ - 0.02, 1, 1, 0.7, false);
        }
        // coffee machine
        const mx = cx - w * 0.26;
        box(g, 0.62, 0.7, 0.5, '#2f2b47', mx, 2.08, cz + 0.05);
        box(g, 0.66, 0.1, 0.54, '#4a456f', mx, 2.47, cz + 0.05);
        glowBox(g, 0.14, 0.08, 0.03, '#ff5d73', mx - 0.17, 2.34, cz + 0.32);
        glowBox(g, 0.14, 0.08, 0.03, '#42d17a', mx + 0.02, 2.34, cz + 0.32);
        cylinder(g, 0.065, 0.055, 0.14, '#fff8ea', mx, 1.88, cz + 0.25, 10);
        // donut box + fruit bowl
        const dx2 = cx + w * 0.1;
        box(g, 1.1, 0.2, 0.6, '#ff9e8a', dx2, 1.82, cz + 0.05);
        box(g, 1.04, 0.045, 0.54, '#ffd6c9', dx2, 1.945, cz + 0.05);
        const donutColors = ['#ff8fa3', '#8b5a3c', '#ffd166'];
        donutColors.forEach((dc, i) => {
          const donut = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.065, 8, 14), toonMat(dc));
          donut.position.set(dx2 - 0.34 + i * 0.34, 2.02, cz + 0.05);
          donut.rotation.x = Math.PI / 2;
          donut.castShadow = true;
          g.add(donut);
        });
        const bx2 = cx + w * 0.34;
        cylinder(g, 0.3, 0.2, 0.17, '#fffdf5', bx2, 1.81, cz, 14);
        sphere(g, 0.13, '#ff6b3d', bx2 - 0.1, 1.95, cz + 0.04);
        sphere(g, 0.13, '#ffd23f', bx2 + 0.1, 1.95, cz - 0.03);
        sphere(g, 0.12, '#7ed957', bx2 + 0.02, 1.99, cz + 0.11);
        // menu board on top back
        box(g, 2.0, 0.52, 0.08, '#241c3a', cx + w * 0.14, 2.55, frontZ - d / 2 + 0.1);
      } else if (zone === 'security') {
        if (w <= 2.2 && d <= 2.2 && comp.minR >= 19) {
          // vending machine
          box(g, w - 0.18, 2.18, d - 0.22, '#e63946', cx, 1.09, cz);
          box(g, w - 0.1, 0.12, d - 0.14, '#b02433', cx, 2.23, cz);
          box(g, w - 0.44, 1.32, 0.05, '#1b2a4a', cx - 0.12, 1.34, frontZ - 0.085);
          glowBox(g, w - 0.52, 1.2, 0.02, '#a9ecff', cx - 0.12, 1.34, frontZ - 0.05, 0.22);
          const snackColors = ['#ff6b7a', '#ffcc33', '#3dd6c6', '#a78bfa', '#fb923c', '#42d17a'];
          for (let row = 0; row < 4; row++) {
            for (let col = 0; col < 3; col++) {
              box(g, 0.18, 0.22, 0.06, snackColors[(row * 3 + col) % snackColors.length]!, cx - 0.58 + col * 0.3, 1.82 - row * 0.28, frontZ - 0.04);
            }
          }
          glowBox(g, w - 0.5, 0.11, 0.03, '#ffcc33', cx, 2.08, frontZ - 0.04);
          // payment column
          box(g, 0.3, 0.9, 0.06, '#2b2747', cx + w / 2 - 0.36, 1.25, frontZ - 0.06);
          glowBox(g, 0.14, 0.08, 0.02, '#42d17a', cx + w / 2 - 0.36, 1.52, frontZ - 0.02);
          box(g, 0.16, 0.05, 0.04, '#ffcc33', cx + w / 2 - 0.36, 1.25, frontZ - 0.02);
        } else {
          // lockers
          box(g, w - 0.14, 2.12, d - 0.2, '#5e79c9', cx, 1.06, cz);
          box(g, w - 0.04, 0.1, d - 0.1, '#3e57a3', cx, 2.15, cz);
          const n = Math.max(1, Math.round(w / 1.15));
          const dw = (w - 0.28) / n;
          for (let i = 0; i < n; i++) {
            const dx = cx - (w - 0.28) / 2 + dw * (i + 0.5);
            box(g, dw - 0.08, 1.86, 0.05, i % 2 === 0 ? '#6f8ae0' : '#6680d6', dx, 1.05, frontZ - 0.075);
            for (let v = 0; v < 3; v++) {
              box(g, dw * 0.55, 0.045, 0.035, '#33478f', dx, 1.72 - v * 0.11, frontZ - 0.035, { cast: false });
            }
            box(g, 0.065, 0.2, 0.05, '#ffd23f', dx + dw * 0.3, 1.02, frontZ - 0.03);
          }
        }
      } else {
        // generic storage cabinet
        box(g, w - 0.14, 1.9, d - 0.2, '#6d5a9c', cx, 0.95, cz);
        box(g, w - 0.04, 0.1, d - 0.1, '#51417c', cx, 1.92, cz);
        box(g, w - 0.3, 1.45, 0.05, '#7f6bb0', cx, 0.95, frontZ - 0.08);
        box(g, 0.08, 0.2, 0.05, '#ffd23f', cx, 0.95, frontZ - 0.03);
      }
    });
  }

  // ------------------------------------------------------------------ plants

  private buildPlants(): void {
    const greens = ['#2fbf71', '#3fd27a', '#1f9d63', '#66dd8e', '#28b56a'];
    const potColors = ['#e07a5f', '#f2b04a', '#7a5cff', '#3dd6c6'];
    const leafGeo = new THREE.IcosahedronGeometry(1, 1);
    let count = 0;
    for (let r = 0; r < MAP_H; r++) {
      for (let c = 0; c < MAP_W; c++) {
        if (charAt(c, r) !== 'p') continue;
        count++;
        const rand = rng(c * 131 + r * 17 + 5);
        const p = tileToWorld(c, r);
        const g = new THREE.Group();
        g.position.set(p.x, 0, p.z);
        g.rotation.y = rand() * Math.PI * 2;
        this.group.add(g);

        const potColor = potColors[(c + r) % potColors.length]!;
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.28, 0.54, 12), toonMat(potColor));
        pot.position.y = 0.27;
        pot.castShadow = true;
        pot.receiveShadow = true;
        g.add(pot);
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 12), toonMat(shade(potColor, 0.08)));
        rim.position.y = 0.54;
        rim.castShadow = true;
        g.add(rim);
        const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.05, 12), toonMat('#3d2a21'));
        soil.position.y = 0.6;
        g.add(soil);

        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.9, 8), toonMat('#6b4226'));
        trunk.position.set(0, 1.0, 0);
        trunk.castShadow = true;
        g.add(trunk);

        const blobs = 6;
        for (let i = 0; i < blobs; i++) {
          const a = (i / blobs) * Math.PI * 2 + rand() * 0.5;
          const rad = i === 0 ? 0 : 0.24 + rand() * 0.2;
          const size = 0.42 + rand() * 0.22;
          const leaf = new THREE.Mesh(leafGeo, toonMat(greens[Math.floor(rand() * greens.length)]!));
          leaf.position.set(Math.cos(a) * rad, 1.38 + rand() * 0.62 + (i === 0 ? 0.25 : 0), Math.sin(a) * rad);
          leaf.scale.set(size * (0.9 + rand() * 0.3), size * (0.85 + rand() * 0.3), size * (0.9 + rand() * 0.3));
          leaf.rotation.set(rand() * 3, rand() * 3, rand() * 3);
          leaf.castShadow = true;
          g.add(leaf);
        }
        outlineGroup(g, 1.045, 20);
      }
    }
    void count;
  }

  // --------------------------------------------------------- entry checkpoint

  /** Badge kiosk in the entry lobby + ID turnstiles at the office threshold. */
  private buildEntryCheckpoint(): void {
    // ---- Badge printer kiosk (west side of the entry lobby).
    const kg = new THREE.Group();
    kg.position.set(KIOSK_POS.x, 0, KIOSK_POS.z);
    this.group.add(kg);
    box(kg, 0.78, 0.14, 0.62, '#2a2238', 0, 0.07, 0);
    box(kg, 0.6, 1.02, 0.46, '#35c2b5', 0, 0.62, 0);
    box(kg, 0.66, 0.1, 0.52, '#fff6e3', 0, 1.18, 0);
    box(kg, 0.08, 0.84, 0.05, '#239a91', 0, 0.62, 0.245, { cast: false });
    const panel = new THREE.Group();
    panel.position.set(0, 1.36, 0.04);
    panel.rotation.x = -0.48;
    kg.add(panel);
    box(panel, 0.54, 0.36, 0.07, '#2a2648', 0, 0, 0);
    glowBox(panel, 0.42, 0.24, 0.02, '#7df9ff', 0, 0.03, 0.045);
    box(panel, 0.24, 0.045, 0.06, '#ffcc33', 0, -0.12, 0.04, { cast: false });
    // A chunky sample ID badge floating over the kiosk.
    const idCard = new THREE.Group();
    idCard.position.set(0.46, 1.86, 0);
    idCard.rotation.y = -0.35;
    kg.add(idCard);
    box(idCard, 0.42, 0.54, 0.05, '#fff6e3', 0, 0, 0, { cast: false });
    box(idCard, 0.34, 0.16, 0.06, '#ffcc33', 0, 0.13, 0.005, { cast: false });
    box(idCard, 0.12, 0.17, 0.065, '#3dd6c6', -0.09, -0.08, 0.005, { cast: false });
    for (let i = 0; i < 2; i++) box(idCard, 0.19, 0.045, 0.065, '#5e5180', 0.07, -0.03 - i * 0.09, 0.005, { cast: false });
    const kioskSign = this.makeSignPlane('BADGE KIOSK', 'PRINT CONTRACTOR ID', '#ffcc33', '#241c3a', '#ff5d73');
    kioskSign.position.set(0, 2.55, 0.05);
    kioskSign.scale.setScalar(0.95);
    kg.add(kioskSign);
    outlineGroup(kg, 1.04, 60);

    // ---- Turnstile counter runs on either side of the lane.
    const gateZ = LOBBY_GATE_Z;
    // The turnstile lane lines up with the open floor between the lobby tables (x 28–36).
    const innerL = 28.6;
    const innerR = 35.4;
    const laneMid = (innerL + innerR) / 2;
    const counterMat = '#35c2b5';
    const counterDark = '#239a91';
    const counterTop = '#ffd166';
    const cc = new THREE.Group();
    this.group.add(cc);
    const spans: Array<[number, number]> = [
      [LOBBY_GATE_X_MIN + 0.3, innerL],
      [innerR, LOBBY_GATE_X_MAX - 0.3],
    ];
    for (const [a, b] of spans) {
      const cx = (a + b) / 2;
      const w = b - a;
      box(cc, w, 1.0, 0.46, counterMat, cx, 0.5, gateZ);
      box(cc, w + 0.06, 0.1, 0.56, counterTop, cx, 1.04, gateZ);
      box(cc, w - 0.12, 0.12, 0.04, counterDark, cx, 0.38, gateZ + 0.24, { cast: false });
      glowBox(cc, w - 0.3, 0.09, 0.03, '#fff6e3', cx, 0.68, gateZ + 0.24);
      // glass sneeze guard so the checkpoint reads as a real barrier.
      box(cc, w - 0.1, 0.64, 0.05, '#bff8ef', cx, 1.42, gateZ - 0.05, {
        mat: flatMat('#bff8ef', { transparent: true, opacity: 0.24 }),
        cast: false,
        receive: false,
      });
      box(cc, 0.08, 0.72, 0.1, '#2a2238', a + 0.05, 1.42, gateZ - 0.05, { cast: false });
      box(cc, 0.08, 0.72, 0.1, '#2a2238', b - 0.05, 1.42, gateZ - 0.05, { cast: false });
    }

    // Inner turnstile posts with access lamps and badge reader.
    const postXs = [innerL, innerR];
    for (const px of postXs) {
      box(cc, 0.3, 1.12, 0.4, '#2f2b47', px, 0.56, gateZ);
      box(cc, 0.34, 0.09, 0.44, '#ffcc33', px, 1.16, gateZ);
      const lampMat = new THREE.MeshBasicMaterial({ color: '#ffcc33', toneMapped: false });
      this.gateLampMats.push(lampMat);
      const lamp = new THREE.Mesh(BOX, lampMat);
      lamp.scale.set(0.16, 0.14, 0.16);
      lamp.position.set(px, 1.3, gateZ);
      cc.add(lamp);
    }
    // Badge reader on the west post (matches GATE_POS).
    box(cc, 0.36, 0.28, 0.12, '#fff6e3', GATE_POS.x, 1.22, gateZ + 0.17, { cast: false });
    glowBox(cc, 0.22, 0.12, 0.04, '#7df9ff', GATE_POS.x, 1.27, gateZ + 0.25);
    glowBox(cc, 0.09, 0.09, 0.04, '#ff5d73', GATE_POS.x + 0.11, 1.18, gateZ + 0.25);

    // Swinging barrier arms meet in the middle of the lane.
    const armLen = (innerR - innerL) / 2 + 0.05;
    const mkArm = (pivotX: number, dir: 1 | -1, openYaw: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(pivotX, 0.98, gateZ);
      cc.add(pivot);
      const arm = box(pivot, armLen, 0.11, 0.11, '#ffcc33', dir * (armLen / 2), 0, 0);
      for (let i = 1; i <= 3; i++) {
        box(pivot, 0.24, 0.125, 0.125, '#241c3a', dir * (armLen * (i / 4)), 0, 0, { cast: false });
      }
      void arm;
      box(pivot, 0.2, 0.38, 0.2, '#2f2b47', 0, 0.08, 0);
      this.gateArms.push({ pivot, openYaw });
    };
    mkArm(innerL, 1, 1.25);
    mkArm(innerR, -1, -1.25);

    // Hanging checkpoint sign above the lane.
    const gateSign = this.makeSignPlane('ID CHECKPOINT', 'SCAN BADGE TO ENTER THE OFFICE', '#241c3a', '#ffcc33', '#3dd6c6');
    gateSign.position.set(laneMid, 2.82, gateZ + 0.06);
    gateSign.scale.set(1.42, 1.0, 1);
    cc.add(gateSign);
    box(cc, 4.4, 0.09, 0.12, '#ffcc33', laneMid, 3.36, gateZ);
    box(cc, 0.07, 0.48, 0.07, '#2a2238', laneMid - 2.2, 3.36, gateZ);
    box(cc, 0.07, 0.48, 0.07, '#2a2238', laneMid + 2.2, 3.36, gateZ);

    // Floor guidance stripe on the entry side.
    box(this.group, innerR - innerL - 0.2, 0.035, 0.16, '#ffcc33', laneMid, 0.072, gateZ + 0.62, { cast: false });
    outlineGroup(cc, 1.025, 90);
  }

  /** Small freestanding illustrated sign for the checkpoint. */
  private makeSignPlane(title: string, sub: string, bg: string, fg: string, accent: string): THREE.Mesh {
    const tex = makeCanvasTexture(768, 384, (ctx, w, h) => {
      ctx.fillStyle = '#241c3a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = bg;
      ctx.fillRect(14, 14, w - 28, h - 28);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(w - 46, 46, 104, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(24, h - 24, 74, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#241c3a';
      ctx.lineWidth = 12;
      ctx.strokeRect(14, 14, w - 28, h - 28);
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '400 118px "Lilita One", "Arial Black", Impact, sans-serif';
      ctx.fillText(title, w / 2, h * 0.4);
      ctx.font = '900 40px "Nunito", Arial, sans-serif';
      ctx.fillText(sub, w / 2, h * 0.72);
    });
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.7, 1.35),
      new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }),
    );
    mesh.userData.noOutline = true;
    return mesh;
  }

  // --------------------------------------------------------------- extraction

  private buildExtraction(): void {
    const cx = 31;
    const cz = 40.1;
    const mint = '#55f7c2';
    const gold = '#ffcc33';

    const glowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(3.0, 48),
      flatMat(mint, { transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending }),
    );
    glowDisc.rotation.x = -Math.PI / 2;
    glowDisc.position.set(cx, 0.043, cz);
    glowDisc.renderOrder = 1;
    this.group.add(glowDisc);
    this.extractGlow = glowDisc;

    const ringMat = flatMat(mint);
    const outer = new THREE.Mesh(new THREE.RingGeometry(2.42, 2.72, 48), ringMat);
    outer.rotation.x = -Math.PI / 2;
    outer.position.set(cx, 0.052, cz);
    outer.renderOrder = 3;
    this.group.add(outer);
    this.rings.push(outer);

    const inner = new THREE.Mesh(new THREE.RingGeometry(1.72, 1.86, 40), flatMat('#fff6e3', { transparent: true, opacity: 0.8 }));
    inner.rotation.x = -Math.PI / 2;
    inner.position.set(cx, 0.055, cz);
    inner.renderOrder = 3;
    this.group.add(inner);
    this.rings.push(inner);

    const arcGeo = new THREE.RingGeometry(2.95, 3.2, 14, 1, 0, Math.PI * 0.2);
    for (let i = 0; i < 3; i++) {
      const arc = new THREE.Mesh(arcGeo, flatMat(gold));
      arc.rotation.x = -Math.PI / 2;
      const pivot = new THREE.Group();
      pivot.position.set(cx, 0.057, cz);
      pivot.rotation.y = (i * Math.PI * 2) / 3;
      arc.position.set(0, 0, 0);
      pivot.add(arc);
      this.group.add(pivot);
      this.extractArcs.push(pivot);
    }

    // Elevator portal frame against the cutaway ledge
    box(this.group, 0.34, 2.45, 0.4, gold, cx - 3.2, 1.225, 41.72);
    box(this.group, 0.34, 2.45, 0.4, gold, cx + 3.2, 1.225, 41.72);
    box(this.group, 6.9, 0.24, 0.42, '#2fbfa3', cx, 2.52, 41.72);
    glowBox(this.group, 6.2, 0.09, 0.03, mint, cx, 2.52, 41.5);
    sphere(this.group, 0.2, gold, cx - 3.2, 2.76, 41.72);
    sphere(this.group, 0.2, gold, cx + 3.2, 2.76, 41.72);
    glowBox(this.group, 6.0, 1.02, 0.1, mint, cx, 0.52, 41.86, 0.28);
    for (let i = -2; i <= 2; i++) {
      box(this.group, 0.08, 1.0, 0.16, '#2a7f73', cx + i * 1.2, 0.54, 41.9, { rz: i * 0.07 });
    }

    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), toonMat(mint, { emissive: '#1d8f6c', emissiveIntensity: 0.6 }));
    gem.position.set(cx, 2.72, cz);
    gem.castShadow = true;
    this.group.add(gem);
    const gemRing = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.045, 8, 28), flatMat(gold));
    gemRing.position.set(cx, 2.72, cz);
    gemRing.rotation.x = Math.PI / 2.35;
    this.group.add(gemRing);
    this.extractGem = gem;

    // Floating label sprite
    const tex = makeCanvasTexture(768, 192, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.font = '900 124px "Arial Black", Impact, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 26;
      ctx.strokeStyle = '#241c3a';
      ctx.strokeText('EXTRACT', w / 2, h / 2 + 6);
      ctx.fillStyle = '#fff6e3';
      ctx.fillText('EXTRACT', w / 2, h / 2 + 6);
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#ffcc33';
      ctx.strokeText('EXTRACT', w / 2, h / 2 + 6);
    });
    const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.position.set(cx, 3.88, cz);
    sprite.scale.set(3.2, 0.8, 1);
    this.group.add(sprite);
    this.extractSprite = sprite;
  }
}
