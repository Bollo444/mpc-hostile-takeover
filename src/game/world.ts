import * as THREE from 'three';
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
  TRAVEL_POINTS,
  areaDef,
  charAt,
  isExteriorCell,
  tileToWorld,
  zoneAtTile,
  type AreaDef,
  type AreaId,
  type ZoneId,
} from '../../shared/map';
import { flatMat, makeCanvasTexture, toonMat, outlineGroup, outlineMat } from './materials';

/** Interior wall height. The south outer wall is a low cutaway ledge so the camera can see the lobby. */
const WALL_H = 2.45;
const LEDGE_H = 0.55;
const BOX = new THREE.BoxGeometry(1, 1, 1);
const TOP = 0.87; // standard table-top surface

type Zone = ZoneId;

const FLOOR_PALETTE: Record<Zone, [string, string]> = {
  break: ['#ffd0b8', '#ffc4a9'],
  break3: ['#ffd8c4', '#ffcbb4'],
  server: ['#bdeee3', '#b0e8dc'],
  rnd: ['#bfe9ff', '#b0def8'],
  exec: ['#e3d2ff', '#d7c2ff'],
  exec3: ['#e8d9ff', '#dcc9ff'],
  'north-corridor': ['#dcefe8', '#d0e8df'],
  corridor: ['#d8f1e5', '#ccebdd'],
  hallway: ['#d9ecf4', '#cde3ee'],
  pit: ['#ffe2ad', '#ffd99b'],
  bullpen: ['#ffe5b8', '#ffdca6'],
  boardroom: ['#c5e2ff', '#b8d9fc'],
  skyboard: ['#cfe4ff', '#bfd9fb'],
  compliance: ['#f4dccf', '#eccfbe'],
  finance: ['#dbe2ff', '#ccd6fb'],
  legal: ['#e9dcc6', '#ddcfb4'],
  conference: ['#d5e9dc', '#c7e0d2'],
  marketing: ['#ffd6e4', '#ffc8da'],
  lounge: ['#e6e0ff', '#d8d0fb'],
  studio: ['#d5eef7', '#c5e6f1'],
  atrium: ['#d6f5df', '#c7ecd2'],
  skylounge: ['#d9e7ff', '#cbdcff'],
  foyer: ['#fbf0d9', '#f4e7cd'],
  archive: ['#ecd9bc', '#e3cdaa'],
  vault: ['#e5d6bd', '#d8c7ad'],
  records: ['#ecd9bc', '#e3cdaa'],
  lobby: ['#fbf0d9', '#f4e7cd'],
  security: ['#cfd7ea', '#c2cbe0'],
  parking: ['#6f6887', '#655e7d'],
  street: ['#5f5878', '#57506e'],
  plaza: ['#eedcc8', '#e5d0b8'],
  sidewalk: ['#d1c6d8', '#c6bacf'],
  loading: ['#b9b2c9', '#aba3bd'],
  garden: ['#9ada83', '#8ccf75'],
  grounds: ['#9ada83', '#8ccf75'],
  backalley: ['#a9a2b8', '#9c95ad'],
  sidepath: ['#c8c2d6', '#bcb6cb'],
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

function tableStyle(zone: Zone): 'boardroom' | 'exec' | 'break' | 'lobby' | 'security' | 'server' | 'generic' {
  if (zone === 'boardroom' || zone === 'skyboard') return 'boardroom';
  if (zone === 'exec' || zone === 'exec3') return 'exec';
  if (zone === 'break' || zone === 'break3') return 'break';
  if (zone === 'lobby' || zone === 'foyer') return 'lobby';
  if (zone === 'security') return 'security';
  if (zone === 'server' || zone === 'rnd') return 'server';
  return 'generic';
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
  readonly area: AreaId;
  private readonly def: AreaDef;
  private readonly cols: number;
  private readonly rowsCount: number;
  private readonly worldW: number;
  private readonly worldH: number;
  private readonly outdoors: boolean;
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
  private batchMergedBase = 0;
  private batchMergedOutlines = 0;
  private batchGroups = 0;

  constructor(area: AreaId = 'ground') {
    this.area = area;
    this.def = areaDef(area);
    this.cols = this.def.cols;
    this.rowsCount = this.def.rowsCount;
    this.worldW = this.cols * TILE;
    this.worldH = this.rowsCount * TILE;
    this.outdoors = this.def.outdoor;
    this.group.name = `office-world-${area}`;
    this.buildFloorAndWalls();
    this.buildRugs();
    this.buildDecals();
    this.buildPosters();
    this.buildTables();
    this.buildDesks();
    this.buildSofas();
    this.buildTallFurniture();
    this.buildPlants();
    this.buildExtraDetails();
    if (this.outdoors) this.buildExteriorProps();
    if (area === 'ground') {
      this.buildEntryCheckpoint();
      this.buildExtraction();
    }
    this.buildElevators();
    this.markDynamicParts();
    this.batchStaticGeometry();
  }

  /** Objects whose transform/material animates in update() must stay as individual meshes. */
  private markDynamicParts(): void {
    for (const b of this.blinkers) b.mesh.userData.dynamic = true;
    for (const a of this.gateArms) a.pivot.userData.dynamic = true;
    for (const arc of this.extractArcs) arc.userData.dynamic = true;
    for (const ring of this.rings) ring.userData.dynamic = true;
    if (this.extractGem) this.extractGem.userData.dynamic = true;
    if (this.extractGlow) this.extractGlow.userData.dynamic = true;
  }

  get batchStats(): { mergedBase: number; mergedOutlines: number; groups: number } {
    return { mergedBase: this.batchMergedBase, mergedOutlines: this.batchMergedOutlines, groups: this.batchGroups };
  }

  /**
   * Collapse the thousands of static furniture/decoration meshes into a handful of merged meshes
   * (one per material) plus a single merged ink-outline mesh. Dynamic props, textured signs,
   * transparent glass, floor/wall instanced meshes, and sprites are left untouched.
   */
  private batchStaticGeometry(): void {
    this.group.updateMatrixWorld(true);
    const invGroup = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
    const relMatrix = (obj: THREE.Object3D): THREE.Matrix4 => new THREE.Matrix4().multiplyMatrices(invGroup, obj.matrixWorld);
    const items: Array<{ mesh: THREE.Mesh; matrix: THREE.Matrix4 }> = [];

    const visit = (obj: THREE.Object3D, dynamicAncestor: boolean): void => {
      const isDynamic = dynamicAncestor || obj.userData.dynamic === true;
      if (
        !isDynamic &&
        obj instanceof THREE.Mesh &&
        !(obj as THREE.InstancedMesh).isInstancedMesh &&
        obj.userData.outline !== true &&
        obj.visible &&
        obj.renderOrder === 0
      ) {
        const mat = obj.material;
        const geo = obj.geometry as THREE.BufferGeometry;
        const hasOnlyOutlineChildren = obj.children.every((c) => c.userData.outline === true);
        const mergeable =
          !Array.isArray(mat) &&
          (mat as THREE.Material).transparent !== true &&
          !(mat as THREE.MeshBasicMaterial).map &&
          ((mat as THREE.Material as { isMeshToonMaterial?: boolean }).isMeshToonMaterial === true ||
            (mat as THREE.Material as { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial === true);
        if (
          mergeable &&
          hasOnlyOutlineChildren &&
          geo &&
          geo.getAttribute('position') &&
          geo.getAttribute('normal') &&
          !geo.morphAttributes?.position
        ) {
          items.push({ mesh: obj, matrix: relMatrix(obj) });
        }
      }
      for (const child of obj.children) visit(child, isDynamic);
    };
    visit(this.group, false);

    const buckets = new Map<string, { material: THREE.Material; cast: boolean; receive: boolean; items: typeof items }>();
    for (const item of items) {
      const mesh = item.mesh;
      const mat = mesh.material as THREE.Material;
      const key = `${mat.uuid}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { material: mat, cast: mesh.castShadow, receive: mesh.receiveShadow, items: [] };
        buckets.set(key, bucket);
      }
      bucket.items.push(item);
    }

    const removed = new Set<THREE.Mesh>();
    const outlineItems: Array<{ geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }> = [];

    const transformed = (source: Array<{ mesh: THREE.Mesh; matrix: THREE.Matrix4 }>): THREE.BufferGeometry | null => {
      let vertexCount = 0;
      let indexCount = 0;
      for (const { mesh } of source) {
        const pos = mesh.geometry.getAttribute('position');
        if (!pos) return null;
        const idx = mesh.geometry.getIndex();
        vertexCount += pos.count;
        indexCount += idx ? idx.count : pos.count;
      }
      if (vertexCount === 0) return null;
      const positions = new Float32Array(vertexCount * 3);
      const normals = new Float32Array(vertexCount * 3);
      const indices = new Uint32Array(indexCount);
      const v = new THREE.Vector3();
      const n = new THREE.Vector3();
      const normalMatrix = new THREE.Matrix3();
      let vo = 0;
      let io = 0;
      for (let s = 0; s < source.length; s++) {
        const item = source[s]!;
        const geo = item.mesh.geometry;
        const pos = geo.getAttribute('position');
        const norm = geo.getAttribute('normal');
        const idx = geo.getIndex();
        normalMatrix.getNormalMatrix(item.matrix);
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(item.matrix);
          positions[(vo + i) * 3] = v.x;
          positions[(vo + i) * 3 + 1] = v.y;
          positions[(vo + i) * 3 + 2] = v.z;
          if (norm) {
            n.fromBufferAttribute(norm, i).applyMatrix3(normalMatrix).normalize();
            normals[(vo + i) * 3] = n.x;
            normals[(vo + i) * 3 + 1] = n.y;
            normals[(vo + i) * 3 + 2] = n.z;
          }
        }
        if (idx) {
          for (let i = 0; i < idx.count; i++) indices[io + i] = idx.getX(i) + vo;
          io += idx.count;
        } else {
          for (let i = 0; i < pos.count; i++) indices[io + i] = vo + i;
          io += pos.count;
        }
        vo += pos.count;
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      out.setIndex(new THREE.Uint32BufferAttribute(indices, 1));
      out.computeBoundingSphere();
      return out;
    };

    for (const bucket of buckets.values()) {
      if (bucket.items.length < 2) continue;
      const geometry = transformed(bucket.items);
      if (!geometry) continue;
      const merged = new THREE.Mesh(geometry, bucket.material);
      merged.castShadow = bucket.cast;
      merged.receiveShadow = bucket.receive;
      merged.userData.batch = true;
      merged.matrixAutoUpdate = false;
      this.group.add(merged);
      this.batchMergedBase += bucket.items.length;
      this.batchGroups += 1;
      for (const item of bucket.items) {
        removed.add(item.mesh);
        for (const child of item.mesh.children) {
          if (child instanceof THREE.Mesh && child.userData.outline === true) {
            child.updateMatrix();
            const outlineMatrix = new THREE.Matrix4().multiplyMatrices(item.matrix, child.matrix);
            outlineItems.push({ geometry: child.geometry as THREE.BufferGeometry, matrix: outlineMatrix });
          }
        }
      }
    }

    for (const mesh of removed) mesh.removeFromParent();

    if (outlineItems.length > 0) {
      // Outlines can reuse different source geometries, so transform them directly into one ink mesh.
      let vertexCount = 0;
      let indexCount = 0;
      for (const item of outlineItems) {
        const pos = item.geometry.getAttribute('position')!;
        const idx = item.geometry.getIndex();
        vertexCount += pos.count;
        indexCount += idx ? idx.count : pos.count;
      }
      const positions = new Float32Array(vertexCount * 3);
      const normals = new Float32Array(vertexCount * 3);
      const indices = new Uint32Array(indexCount);
      const v = new THREE.Vector3();
      const n = new THREE.Vector3();
      const nm = new THREE.Matrix3();
      let vo = 0;
      let io = 0;
      for (const item of outlineItems) {
        const pos = item.geometry.getAttribute('position')!;
        const norm = item.geometry.getAttribute('normal');
        const idx = item.geometry.getIndex();
        nm.getNormalMatrix(item.matrix);
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(item.matrix);
          positions[(vo + i) * 3] = v.x;
          positions[(vo + i) * 3 + 1] = v.y;
          positions[(vo + i) * 3 + 2] = v.z;
          if (norm) {
            n.fromBufferAttribute(norm, i).applyMatrix3(nm).normalize();
            normals[(vo + i) * 3] = n.x;
            normals[(vo + i) * 3 + 1] = n.y;
            normals[(vo + i) * 3 + 2] = n.z;
          }
        }
        if (idx) {
          for (let i = 0; i < idx.count; i++) indices[io + i] = idx.getX(i) + vo;
          io += idx.count;
        } else {
          for (let i = 0; i < pos.count; i++) indices[io + i] = vo + i;
          io += pos.count;
        }
        vo += pos.count;
      }
      const outlineGeo = new THREE.BufferGeometry();
      outlineGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      outlineGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      outlineGeo.setIndex(new THREE.Uint32BufferAttribute(indices, 1));
      outlineGeo.computeBoundingSphere();
      const mergedOutline = new THREE.Mesh(outlineGeo, outlineMat());
      mergedOutline.castShadow = false;
      mergedOutline.receiveShadow = false;
      mergedOutline.userData.outline = true;
      mergedOutline.userData.batch = true;
      mergedOutline.matrixAutoUpdate = false;
      this.group.add(mergedOutline);
      this.batchMergedOutlines = outlineItems.length;
    }
  }

  private cell(col: number, row: number): string {
    return charAt(col, row, this.area);
  }

  /** Exterior ground-floor tiles only (plaza, street, parking, back yard, perimeter). */
  private isOutside(col: number, row: number): boolean {
    return isExteriorCell(this.area, col, row);
  }

  private zone(col: number, row: number): Zone {
    return zoneAtTile(this.area, col, row);
  }

  /** Flood-fill connected components of a map character. */
  private componentsOf(target: string, outsideOnly = false): Comp[] {
    const seen = new Set<string>();
    const out: Comp[] = [];
    for (let r = 0; r < this.rowsCount; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (this.cell(c, r) !== target || seen.has(`${c},${r}`)) continue;
        if (outsideOnly && !this.isOutside(c, r)) continue;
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
            if (this.cell(nc, nr) === target && !seen.has(k)) {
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
    if (this.area === 'ground') {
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
  }

  // ------------------------------------------------------------ floor + walls

  private buildFloorAndWalls(): void {
    const baseColor = this.outdoors ? '#2d4a41' : '#3a2f60';
    const trimColor = this.outdoors ? '#243b36' : '#2a2148';
    const base = new THREE.Mesh(new THREE.BoxGeometry(this.worldW + 13, 0.6, this.worldH + 11), toonMat(baseColor));
    base.position.set(this.worldW / 2, -0.42, this.worldH / 2);
    base.receiveShadow = true;
    this.group.add(base);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(this.worldW + 22, 0.5, this.worldH + 20), toonMat(trimColor));
    trim.position.set(this.worldW / 2, -0.82, this.worldH / 2);
    trim.receiveShadow = true;
    this.group.add(trim);

    // Floor tiles for every cell (including under walls, so nothing floats).
    const total = this.cols * this.rowsCount;
    const floorGeo = new THREE.BoxGeometry(TILE, 0.16, TILE);
    const floorMat = toonMat('#ffffff');
    const floorMesh = new THREE.InstancedMesh(floorGeo, floorMat, total);
    floorMesh.receiveShadow = true;
    floorMesh.castShadow = false;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let idx = 0;
    for (let r = 0; r < this.rowsCount; r++) {
      for (let c = 0; c < this.cols; c++) {
        dummy.position.set((c + 0.5) * TILE, -0.08, (r + 0.5) * TILE);
        dummy.updateMatrix();
        floorMesh.setMatrixAt(idx, dummy.matrix);
        const ch = this.cell(c, r);
        if (ch === '#') {
          color.set(this.outdoors && this.isOutside(c, r) ? '#3a355a' : '#3d3261');
        } else if (ch === '~') {
          color.set((c + r) % 2 === 0 ? '#63c9ea' : '#55bde0');
        } else {
          const zid = this.zone(c, r);
          const pal = FLOOR_PALETTE[zid] ?? FLOOR_PALETTE.grounds;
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
    for (let r = 0; r < this.rowsCount; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (this.cell(c, r) === '#') wallCells.push([c, r]);
      }
    }
    const bodyMesh = new THREE.InstancedMesh(BOX, toonMat('#ffffff'), wallCells.length);
    const capMesh = new THREE.InstancedMesh(BOX, toonMat('#ffffff'), wallCells.length);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    capMesh.castShadow = true;
    capMesh.receiveShadow = true;

    wallCells.forEach(([c, r], i) => {
      const southEdge = r === this.rowsCount - 1;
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
    box(this.group, this.worldW - 0.2, 0.12, 0.16, '#fff1d6', this.worldW / 2, LEDGE_H + 0.08, this.worldH - 0.06);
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
    if (this.area === 'ground') {
      // Main corridor + north service corridor runners
      this.rug(65, 42, 78, 1.5, 0.7, '#ff8e72', 0.012);
      this.rug(65, 42, 77, 0.75, 0.36, '#ffd6a5', 0.016);
      this.rug(65, 23, 72, 1.1, 0.5, '#59b9b0', 0.012);
      // Boardroom
      this.rug(71, 53, 15.5, 4.5, 0.9, '#2f8f9d', 0.012);
      this.rug(71, 53, 14.8, 3.8, 0.7, '#59b9b0', 0.017);
      // Executive suite
      this.rug(87, 32.8, 17.5, 7.4, 1.2, '#f59bb8', 0.012);
      this.rug(87, 32.8, 16.6, 6.6, 1.0, '#ffd0df', 0.017);
      // Break room
      this.rug(34, 33, 9.6, 6.2, 0.9, '#ff9e8a', 0.012);
      this.rug(34, 33, 8.7, 5.3, 0.7, '#ffc2b0', 0.017);
      // Lobby round rug (spawn / welcome area)
      this.circleRug(65.5, 66, 3.15, '#35c2b5', 0.012);
      this.circleRug(65.5, 66, 2.6, '#fff6e3', 0.018);
      this.circleRug(65.5, 66, 2.0, '#ffcc4d', 0.024);
      // Server room
      this.rug(56, 33, 10.2, 6.2, 0.8, '#69c7b6', 0.012);
      this.rug(56, 33, 9.2, 5.2, 0.6, '#a3eadc', 0.017);
      // Front plaza welcome mat outside the lobby doors
      this.rug(66, 76, 8.5, 2.2, 0.6, '#d96d5b', 0.012);
    } else if (this.area === 'floor2') {
      this.rug(40, 26, 72, 1.5, 0.7, '#ff8e72', 0.012);
      this.rug(40, 26, 71, 0.75, 0.36, '#ffd6a5', 0.016);
      this.rug(14, 34, 13.5, 3.4, 0.8, '#2f8f9d', 0.012);
      this.rug(14, 34, 12.6, 2.6, 0.6, '#59b9b0', 0.017);
      this.rug(66, 34, 14, 4, 0.8, '#ff9e8a', 0.012);
      this.circleRug(40, 45, 2.9, '#35c2b5', 0.012);
      this.circleRug(40, 45, 2.4, '#fff6e3', 0.018);
      this.circleRug(40, 45, 1.8, '#ffcc4d', 0.024);
    } else if (this.area === 'floor3') {
      this.rug(40, 26, 72, 1.5, 0.7, '#60a5fa', 0.012);
      this.rug(40, 26, 71, 0.75, 0.36, '#bfdbfe', 0.016);
      this.rug(66, 12.6, 14.5, 4.4, 0.9, '#2f8f9d', 0.012);
      this.rug(66, 12.6, 13.6, 3.6, 0.7, '#59b9b0', 0.017);
      this.rug(66, 34, 14, 4.2, 0.9, '#7a5cff', 0.012);
      this.circleRug(40, 45, 2.9, '#a855f7', 0.012);
      this.circleRug(40, 45, 2.4, '#fff6e3', 0.018);
      this.circleRug(40, 45, 1.8, '#ffcc4d', 0.024);
    } else if (this.area === 'floor4') {
      // Cyber floor: neon teal runner, violet robotics lab, warm foyer rings.
      this.rug(40, 26, 72, 1.5, 0.7, '#0f766e', 0.012);
      this.rug(40, 26, 71, 0.75, 0.36, '#5eead4', 0.016);
      this.rug(40, 12.6, 15, 4.3, 0.9, '#5b21b6', 0.012);
      this.rug(40, 12.6, 14.1, 3.5, 0.7, '#c4b5fd', 0.017);
      this.rug(66, 34, 14, 4.2, 0.9, '#0e7490', 0.012);
      this.rug(14, 34, 13, 4.0, 0.8, '#334155', 0.012);
      this.rug(14, 34, 12.1, 3.2, 0.6, '#94a3b8', 0.017);
      this.rug(66, 12.6, 14.5, 4.4, 0.9, '#b91c1c', 0.012);
      this.rug(66, 12.6, 13.6, 3.6, 0.7, '#fecaca', 0.017);
      this.circleRug(40, 45, 2.9, '#0891b2', 0.012);
      this.circleRug(40, 45, 2.4, '#ecfeff', 0.018);
      this.circleRug(40, 45, 1.8, '#22d3ee', 0.024);
    } else {
      // Sky Vault: black-and-gold luxury with a red carpet down the centre aisle.
      this.rug(40, 26, 72, 1.5, 0.7, '#7c2d12', 0.012);
      this.rug(40, 26, 71, 0.75, 0.36, '#fbbf24', 0.016);
      this.rug(40, 39, 4.4, 13, 0.5, '#7f1d1d', 0.011);
      this.rug(40, 39, 3.6, 12.2, 0.35, '#dc2626', 0.014);
      this.rug(40, 39, 0.6, 12.0, 0.28, '#fde68a', 0.018);
      this.rug(40, 12.6, 15, 4.3, 0.9, '#1e3a8a', 0.012);
      this.rug(40, 12.6, 14.1, 3.5, 0.7, '#93c5fd', 0.017);
      this.rug(66, 34, 14, 4.2, 0.9, '#78350f', 0.012);
      this.rug(66, 34, 13.1, 3.4, 0.7, '#fcd34d', 0.017);
      this.rug(14, 34, 13, 4.0, 0.8, '#312e81', 0.012);
      this.rug(14, 34, 12.1, 3.2, 0.6, '#a5b4fc', 0.017);
      this.rug(66, 12.6, 14.5, 4.4, 0.9, '#0f172a', 0.012);
      this.rug(66, 12.6, 13.6, 3.6, 0.7, '#f59e0b', 0.017);
      this.circleRug(40, 45, 3.1, '#92400e', 0.012);
      this.circleRug(40, 45, 2.55, '#fff6e3', 0.018);
      this.circleRug(40, 45, 1.95, '#fbbf24', 0.024);
    }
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
    if (this.area === 'ground') {
      this.floorDecal('BREAK ROOM', 34, 28.5, 3.9, '#7a3b2e', 0.42);
      this.floorDecal('IT DEPT', 56, 28.5, 3.3, '#1e5f58', 0.42);
      this.floorDecal('EXECUTIVE', 87, 28.5, 3.9, '#4a2d7a', 0.38);
      this.floorDecal('THE PIT', 41, 46.5, 4.8, '#7a4220', 0.3);
      this.floorDecal('BOARDROOM', 71, 46.5, 5.2, '#1e4b7a', 0.34);
      this.floorDecal('COMPLIANCE', 95, 46.5, 4.0, '#6b3b24', 0.34);
      this.floorDecal('RECORDS', 35, 60.5, 4.2, '#5a3a1e', 0.4);
      this.floorDecal('SECURITY', 97, 60.5, 4.2, '#2a3357', 0.36);
      this.floorDecal('SYNERGY', 65, 61.9, 3.4, '#3a2e5f', 0.55, 0.031);
      this.floorDecal('FRONT PLAZA', 66, 79.0, 5.2, '#6b4b38', 0.3);
      this.floorDecal('LOADING DOCK', 67, 18.4, 4.0, '#47416b', 0.34);
    } else if (this.area === 'floor2') {
      this.floorDecal('LEGAL', 14, 4.6, 3.6, '#5a3a1e', 0.38);
      this.floorDecal('FINANCE', 40, 4.6, 3.8, '#243b8a', 0.38);
      this.floorDecal('COMPLIANCE', 66, 4.6, 4.0, '#6b3b24', 0.36);
      this.floorDecal('CONFERENCE', 14, 30.5, 4.0, '#1e4b7a', 0.34);
      this.floorDecal('BULLPEN', 40, 30.5, 3.8, '#7a4220', 0.3);
      this.floorDecal('MARKETING', 66, 30.5, 3.8, '#8a2d5a', 0.34);
      this.floorDecal('LOUNGE', 14, 40.5, 3.6, '#4a2d7a', 0.36);
      this.floorDecal('ARCHIVE', 66, 40.5, 3.8, '#5a3a1e', 0.36);
      this.floorDecal('FLOOR 2', 40, 41.0, 3.0, '#3a2e5f', 0.5, 0.031);
    } else if (this.area === 'floor3') {
      this.floorDecal('R&D LAB', 14, 4.6, 3.6, '#1e5f78', 0.4);
      this.floorDecal('EXECUTIVE', 40, 4.6, 3.8, '#4a2d7a', 0.38);
      this.floorDecal('SKY BOARDROOM', 66, 4.6, 4.2, '#1e4b7a', 0.34);
      this.floorDecal('STUDIO', 14, 30.5, 3.6, '#1e5f78', 0.36);
      this.floorDecal('ATRIUM', 40, 30.5, 3.8, '#1f6b46', 0.32);
      this.floorDecal('SKY LOUNGE', 66, 30.5, 4.0, '#4a2d7a', 0.36);
      this.floorDecal('VAULT', 14, 40.5, 3.6, '#5a3a1e', 0.36);
      this.floorDecal('BREAK ROOM', 66, 40.5, 3.8, '#7a3b2e', 0.38);
      this.floorDecal('FLOOR 3', 40, 41.0, 3.0, '#3a2e5f', 0.5, 0.031);
    } else if (this.area === 'floor4') {
      this.floorDecal('DATA CENTER', 14, 4.6, 3.4, '#0f4c5c', 0.4);
      this.floorDecal('ROBOTICS LAB', 40, 4.6, 3.8, '#4c1d95', 0.38);
      this.floorDecal('FORENSICS', 66, 4.6, 3.8, '#7f1d1d', 0.34);
      this.floorDecal('HOLO STUDIO', 14, 30.5, 3.6, '#155e75', 0.36);
      this.floorDecal('WAR ROOM', 40, 30.5, 3.8, '#1e3a8a', 0.34);
      this.floorDecal('SERVER FARM', 66, 30.5, 3.8, '#0f4c5c', 0.36);
      this.floorDecal('ARCHIVE', 14, 40.5, 3.4, '#5a3a1e', 0.36);
      this.floorDecal('FLOOR 4', 40, 41.0, 3.0, '#164e63', 0.5, 0.031);
      this.floorDecal('CANTEEN', 66, 40.5, 3.6, '#7a3b2e', 0.36);
    } else {
      this.floorDecal('EXEC SUITE', 14, 4.6, 3.4, '#4a2d7a', 0.4);
      this.floorDecal('SKY BOARDROOM', 40, 4.6, 3.8, '#1e4b7a', 0.36);
      this.floorDecal('SKY VAULT', 66, 4.6, 3.8, '#78350f', 0.38);
      this.floorDecal('SKY LOUNGE', 14, 30.5, 3.6, '#4a2d7a', 0.36);
      this.floorDecal('ATRIUM', 40, 30.5, 3.8, '#1f6b46', 0.32);
      this.floorDecal('SECURITY', 66, 30.5, 3.6, '#2a3357', 0.36);
      this.floorDecal('ARCHIVE', 14, 40.5, 3.4, '#5a3a1e', 0.36);
      this.floorDecal('FLOOR 5', 40, 41.0, 3.0, '#78350f', 0.52, 0.031);
      this.floorDecal('SKY KITCHEN', 66, 40.5, 3.8, '#7a3b2e', 0.36);
    }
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
    if (this.area === 'ground') {
      // South-facing faces of the wall at row 19, looking onto the main corridor.
      this.poster('SYNERGY', 'TOGETHER WE SYNERGIZE', '#ffcc33', '#241c3a', '#ff8e72', 28, 1.48, 40.04, 1.5, 1.75);
      this.poster('HUSTLE', 'GRIND. HUSTLE. REPEAT.', '#ff5d73', '#fff6e3', '#ffcc33', 40, 1.48, 40.04, 1.5, 1.75);
      this.poster('FOCUS', 'DISTRACTIONS ARE A CHOICE', '#3dd6c6', '#241c3a', '#fff1d6', 72, 1.48, 40.04, 1.5, 1.75);
      this.poster('LOYALTY', "WE'RE WATCHING", '#7a5cff', '#ffcc33', '#ff8e72', 96, 1.48, 40.04, 1.5, 1.75);
    } else if (this.area === 'floor2') {
      this.poster('LEGAL', 'READ THE FINE PRINT', '#ffcc33', '#241c3a', '#3dd6c6', 10, 1.48, 24.04, 1.5, 1.75);
      this.poster('FINANCE', 'NUMBERS NEVER LIE', '#3dd6c6', '#241c3a', '#fff1d6', 30, 1.48, 24.04, 1.5, 1.75);
      this.poster('COMPLY', 'OR AT LEAST LOOK LIKE IT', '#ff5d73', '#fff6e3', '#ffcc33', 53, 1.48, 24.04, 1.5, 1.75);
      this.poster('TEAM', 'SYNERGY STARTS UPSTAIRS', '#7a5cff', '#ffcc33', '#ff8e72', 72, 1.48, 24.04, 1.5, 1.75);
    } else if (this.area === 'floor3') {
      this.poster('INNOVATE', 'BREAK THINGS. THEN FILE IT.', '#3dd6c6', '#241c3a', '#fff1d6', 10, 1.48, 24.04, 1.5, 1.75);
      this.poster('VISION', 'THE CORNER OFFICE AWAITS', '#ffcc33', '#241c3a', '#ff8e72', 30, 1.48, 24.04, 1.5, 1.75);
      this.poster('SKY', 'ABOVE THE PAPERWORK', '#7a5cff', '#ffcc33', '#3dd6c6', 53, 1.48, 24.04, 1.5, 1.75);
      this.poster('R&D', 'DISRUPT YOUR COWORKERS', '#ff5d73', '#fff6e3', '#ffcc33', 72, 1.48, 24.04, 1.5, 1.75);
    } else if (this.area === 'floor4') {
      this.poster('CYBER', 'TRUST NO FIREWALL', '#0ea5e9', '#241c3a', '#7df9ff', 10, 1.48, 24.04, 1.5, 1.75);
      this.poster('ROBOTICS', 'IT WAS THE ROBOT', '#7c3aed', '#fff6e3', '#ffcc33', 30, 1.48, 24.04, 1.5, 1.75);
      this.poster('CLEARANCE', 'FOUR EYES ARE BETTER', '#14b8a6', '#241c3a', '#fff1d6', 53, 1.48, 24.04, 1.5, 1.75);
      this.poster('UPLOAD', 'YOUR SOUL, BACKED UP', '#ff5d73', '#fff6e3', '#7df9ff', 72, 1.48, 24.04, 1.5, 1.75);
    } else {
      this.poster('SKY VAULT', 'ABOVE THE LAW', '#f59e0b', '#241c3a', '#fff1d6', 10, 1.48, 24.04, 1.5, 1.75);
      this.poster('GOLD', 'WORTH ITS WEIGHT', '#1e3a8a', '#ffcc33', '#fbbf24', 30, 1.48, 24.04, 1.5, 1.75);
      this.poster('SKYFALL', "DON'T LOOK DOWN", '#dc2626', '#fff6e3', '#fde68a', 53, 1.48, 24.04, 1.5, 1.75);
      this.poster('LEGACY', 'BUILT ON SECRETS', '#3b2a7a', '#fde68a', '#fbbf24', 72, 1.48, 24.04, 1.5, 1.75);
    }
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
    const comps = this.componentsOf('t').filter((c) => !(this.outdoors && this.isOutside(c.minC, c.minR)));
    comps.forEach((comp, ci) => {
      const cx = ((comp.minC + comp.maxC + 1) * TILE) / 2;
      const cz = ((comp.minR + comp.maxR + 1) * TILE) / 2;
      const w = (comp.maxC - comp.minC + 1) * TILE;
      const d = (comp.maxR - comp.minR + 1) * TILE;
      const style = tableStyle(this.zone(comp.minC, comp.minR));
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
          const cellNorth = this.cell(comp.minC, comp.minR - 1);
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
    for (let r = 0; r < this.rowsCount; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (this.cell(c, r) !== 'd') continue;
        if (this.outdoors && this.isOutside(c, r)) continue;
        seed++;
        const rand = rng(seed * 97 + 11);
        const p = tileToWorld(c, r);
        const southOk = (() => {
          const ch = this.cell(c, r + 1);
          return ch === '.' || ch === 'X';
        })();
        const northOk = (() => {
          const ch = this.cell(c, r - 1);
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
    this.componentsOf('s').filter((c) => !(this.outdoors && this.isOutside(c.minC, c.minR))).forEach((comp, ci) => {
      const zone = this.zone(comp.minC, comp.minR);
      const pal = zone === 'exec' || zone === 'exec3' || zone === 'lounge' || zone === 'skylounge' ? palettes[1]! : zone === 'security' ? palettes[2]! : palettes[0]!;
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
    const comps = this.componentsOf('c').filter((c) => !(this.outdoors && this.isOutside(c.minC, c.minR)));
    comps.forEach((comp, ci) => {
      const cx = ((comp.minC + comp.maxC + 1) * TILE) / 2;
      const cz = ((comp.minR + comp.maxR + 1) * TILE) / 2;
      const w = (comp.maxC - comp.minC + 1) * TILE;
      const d = (comp.maxR - comp.minR + 1) * TILE;
      const zone = this.zone(comp.minC, comp.minR);
      const g = new THREE.Group();
      this.group.add(g);
      const rand = rng(ci * 31 + 7);
      const frontZ = cz + d / 2;

      if (zone === 'server' || zone === 'rnd') {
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
      } else if (zone === 'exec' || zone === 'exec3') {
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
      } else if (zone === 'records' || zone === 'compliance' || zone === 'legal' || zone === 'vault' || zone === 'archive') {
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
      } else if (zone === 'break' || zone === 'break3') {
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
    for (let r = 0; r < this.rowsCount; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (this.cell(c, r) !== 'p') continue;
        if (this.outdoors && this.isOutside(c, r)) {
          this.buildBigTree(c, r);
          continue;
        }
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

  // ------------------------------------------------------- extra floor details

  private wallClock(x: number, y: number, z: number): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    this.group.add(g);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 24), toonMat('#2a2238'));
    rim.rotation.x = Math.PI / 2;
    g.add(rim);
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.04, 24), toonMat('#fff6e3'));
    face.rotation.x = Math.PI / 2;
    face.position.z = 0.055;
    g.add(face);
    box(g, 0.035, 0.19, 0.02, '#2a2238', 0, 0.07, 0.085, { rz: 0.35, cast: false });
    box(g, 0.16, 0.035, 0.02, '#ff5d73', 0.065, -0.01, 0.087, { rz: 0.55, cast: false });
    sphere(g, 0.04, '#ffcc33', 0, 0, 0.09, 1, 1, 0.5, false);
  }

  private wallExtinguisher(x: number): void {
    const g = new THREE.Group();
    g.position.set(x, 0, 24.02);
    this.group.add(g);
    box(g, 0.34, 0.78, 0.05, '#fff6e3', 0, 0.82, 0.02, { cast: false });
    cylinder(g, 0.12, 0.14, 0.58, '#e63946', 0, 0.82, 0.16, 12);
    cylinder(g, 0.055, 0.055, 0.14, '#2a2238', 0, 1.16, 0.16, 8);
    box(g, 0.07, 0.07, 0.22, '#2a2238', 0, 1.1, 0.27, { cast: false });
    box(g, 0.34, 0.16, 0.03, '#ff5d73', 0, 1.34, 0.04, { cast: false });
  }

  private hangingLamp(x: number, z: number, bulb = '#fff2b8'): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    this.group.add(g);
    cylinder(g, 0.025, 0.025, 0.86, '#2a2238', 0, 3.42, 0, 6);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.32, 16, 1, true), toonMat('#2f2b47'));
    shade.position.y = 2.94;
    shade.castShadow = true;
    g.add(shade);
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 12, 10),
      new THREE.MeshBasicMaterial({ color: bulb, toneMapped: false }),
    );
    glow.position.y = 2.8;
    g.add(glow);
  }

  private addCabinetTopper(comp: Comp, rand: () => number): void {
    const cx = ((comp.minC + comp.maxC + 1) * TILE) / 2;
    const cz = ((comp.minR + comp.maxR + 1) * TILE) / 2;
    const w = (comp.maxC - comp.minC + 1) * TILE;
    const zone = this.zone(comp.minC, comp.minR);
    const g = new THREE.Group();
    this.group.add(g);
    const side = rand() > 0.5 ? 1 : -1;
    const px = cx + side * Math.min(1.25, w * 0.24);

    if (zone === 'server' || zone === 'rnd') {
      if (this.area === 'floor3' && zone === 'rnd') {
        // Model rocket on the R&D racks.
        const by = 2.16;
        cylinder(g, 0.05, 0.05, 0.18, '#cbd5e1', px, by, cz, 8);
        cylinder(g, 0.13, 0.16, 0.46, '#f8fafc', px, by + 0.34, cz, 12);
        const nose = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.3, 12), toonMat('#ff4058'));
        nose.position.set(px, by + 0.72, cz);
        nose.castShadow = true;
        g.add(nose);
        for (const s of [-1, 1]) box(g, 0.04, 0.28, 0.2, '#ff4058', px + s * 0.18, by + 0.28, cz);
        glowBox(g, 0.09, 0.09, 0.03, '#ffcc33', px, by + 0.36, cz + 0.16);
      } else if (this.area === 'floor4' && zone === 'rnd') {
        // Miniature robot arm mounted on a robotics lab rack.
        const by = 2.17;
        cylinder(g, 0.17, 0.22, 0.14, '#334155', px, by + 0.07, cz, 12);
        box(g, 0.12, 0.44, 0.12, '#f97316', px, by + 0.32, cz, { rz: 0.32 });
        box(g, 0.1, 0.4, 0.1, '#fb923c', px + 0.27, by + 0.62, cz, { rz: -0.58 });
        const claw = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.035, 6, 12, Math.PI), toonMat('#e2e8f0'));
        claw.position.set(px + 0.47, by + 0.55, cz);
        claw.rotation.z = 1.1;
        g.add(claw);
        sphere(g, 0.055, '#7df9ff', px + 0.47, by + 0.55, cz, 1, 1, 1, false);
      } else {
        // Server rack sensor dome + antenna + status light.
        const by = 2.16;
        cylinder(g, 0.03, 0.03, 0.42, '#94a3b8', px, by + 0.21, cz, 6);
        sphere(g, 0.09, '#7df9ff', px, by + 0.46, cz, 1, 0.8, 1, false);
        const dish = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), toonMat('#e2e8f0'));
        dish.position.set(px - side * 0.55, by + 0.08, cz);
        dish.rotation.x = Math.PI;
        g.add(dish);
      }
      return;
    }

    if (zone === 'exec' || zone === 'exec3' || zone === 'skylounge' || zone === 'lounge') {
      const by = zone === 'exec' || zone === 'exec3' ? 2.11 : 1.92;
      if (this.area === 'floor5') {
        // Gold globe trophy for the Sky Vault suites.
        cylinder(g, 0.13, 0.16, 0.08, '#78350f', px, by + 0.04, cz, 12);
        cylinder(g, 0.03, 0.03, 0.16, '#b45309', px, by + 0.16, cz, 8);
        sphere(g, 0.2, '#fbbf24', px, by + 0.35, cz, 1, 0.95, 1);
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.025, 6, 18), toonMat('#7c2d12'));
        band.position.set(px, by + 0.35, cz);
        band.rotation.y = 0.4;
        g.add(band);
      } else {
        const colors = ['#ffcc33', '#3dd6c6', '#ff8e72', '#a78bfa'];
        const c = colors[Math.floor(rand() * colors.length)]!;
        cylinder(g, 0.08, 0.13, 0.16, '#2a2238', px, by + 0.08, cz, 10);
        cylinder(g, 0.035, 0.035, 0.26, '#ffcc33', px, by + 0.28, cz, 8);
        sphere(g, 0.13, c, px, by + 0.47, cz, 1, 1, 1, false);
      }
      return;
    }

    if (zone === 'records' || zone === 'compliance' || zone === 'legal' || zone === 'vault' || zone === 'archive') {
      const by = 2.14;
      const cols = ['#d9a066', '#c98a5a', '#e7c9a0', '#b97a4a'];
      for (let i = 0; i < 2; i++) {
        const bw = 0.46 + rand() * 0.2;
        box(g, bw, 0.24 + rand() * 0.1, 0.5, cols[Math.floor(rand() * cols.length)]!, px + (i - 0.5) * 0.5, by + 0.13, cz + (rand() - 0.5) * 0.2, { ry: (rand() - 0.5) * 0.4 });
      }
      box(g, 0.06, 0.1, 0.06, '#fff6e3', px - 0.16, by + 0.27, cz + 0.22, { cast: false });
      return;
    }

    if (zone === 'break' || zone === 'break3') return;

    if (zone === 'security') {
      const by = 2.16;
      cylinder(g, 0.03, 0.03, 0.28, '#94a3b8', px, by + 0.14, cz, 6);
      box(g, 0.3, 0.16, 0.2, '#2a2238', px + side * 0.16, by + 0.3, cz, { cast: false });
      sphere(g, 0.07, '#ff4058', px + side * 0.31, by + 0.26, cz, 1, 1, 1, false);
      return;
    }

    // Generic storage cabinet: cardboard box + trailing desk plant.
    const by = 1.93;
    box(g, 0.52, 0.36, 0.46, '#d9a066', px, by + 0.18, cz, { ry: 0.18 });
    box(g, 0.54, 0.06, 0.48, '#f1c892', px, by + 0.38, cz, { ry: 0.18, cast: false });
    cylinder(g, 0.09, 0.08, 0.14, '#e07a5f', cx - side * 0.7, by + 0.07, cz, 8);
    const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 1), toonMat('#42d17a'));
    leaf.position.set(cx - side * 0.7, by + 0.26, cz);
    g.add(leaf);
  }

  private addTableExtra(comp: Comp): void {
    const w = (comp.maxC - comp.minC + 1) * TILE;
    const d = (comp.maxR - comp.minR + 1) * TILE;
    const cx = ((comp.minC + comp.maxC + 1) * TILE) / 2;
    const cz = ((comp.minR + comp.maxR + 1) * TILE) / 2;
    const zone = this.zone(comp.minC, comp.minR);
    const g = new THREE.Group();
    this.group.add(g);
    const px = cx + w / 2 - Math.min(0.8, w * 0.2);
    const pz = cz + d * 0.3;

    if (this.area === 'floor4' && (zone === 'rnd' || zone === 'boardroom' || zone === 'studio' || zone === 'foyer')) {
      // Hologram emitter with a floating projection cone.
      cylinder(g, 0.16, 0.2, 0.1, '#1e293b', px, TOP + 0.05, pz, 12);
      glowBox(g, 0.22, 0.025, 0.22, '#22d3ee', px, TOP + 0.11, pz);
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.3, 0.62, 14, 1, true),
        flatMat('#7df9ff', { transparent: true, opacity: 0.26 }),
      );
      cone.position.set(px, TOP + 0.45, pz);
      g.add(cone);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), new THREE.MeshBasicMaterial({ color: '#7df9ff', toneMapped: false }));
      gem.position.set(px, TOP + 0.5, pz);
      g.add(gem);
      this.blinkers.push({ mesh: gem, phase: px, speed: 2.4 });
      return;
    }

    if (this.area === 'floor5') {
      // Champagne bucket + bottle on the sky tables.
      cylinder(g, 0.21, 0.16, 0.3, '#cbd5e1', px, TOP + 0.15, pz, 14);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 6, 16), toonMat('#e2e8f0'));
      rim.rotation.x = Math.PI / 2;
      rim.position.set(px, TOP + 0.3, pz);
      g.add(rim);
      cylinder(g, 0.06, 0.075, 0.34, '#1f2937', px, TOP + 0.42, pz, 10, { rz: 0.28 });
      cylinder(g, 0.05, 0.06, 0.1, '#fbbf24', px + 0.13, TOP + 0.59, pz, 8, { rz: 0.28 });
      const flute = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.26, 10, 1, true), toonMat('#e0f2fe'));
      flute.position.set(px - 0.34, TOP + 0.13, pz + 0.06);
      flute.rotation.z = -0.22;
      g.add(flute);
      return;
    }

    if (this.area === 'floor2' || this.area === 'floor3') {
      // Binder stack + desk fan / pen cup for extra life on the office tables.
      const colors = this.area === 'floor2' ? ['#1d4ed8', '#f59e0b', '#e5e7eb'] : ['#7c3aed', '#14b8a6', '#f59e0b'];
      for (let i = 0; i < 3; i++) {
        box(g, 0.46, 0.075, 0.34, colors[i % colors.length]!, px, TOP + 0.04 + i * 0.075, pz, { ry: (i - 1) * 0.18 });
      }
      if (zone === 'boardroom' || zone === 'skyboard' || zone === 'exec' || zone === 'exec3') {
        cylinder(g, 0.09, 0.08, 0.26, '#2a2238', cx - w / 2 + 0.8, TOP + 0.13, cz + d * 0.28, 10);
        const dish = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.03, 6, 14), toonMat('#cbd5e1'));
        dish.position.set(cx - w / 2 + 0.8, TOP + 0.33, cz + d * 0.28);
        g.add(dish);
      }
    }
  }

  private buildCyberExtras(): void {
    // Cyan guide strips down the corridor + overhead conduit trays.
    for (const z of [24.35, 27.65]) glowBox(this.group, 68, 0.02, 0.08, '#22d3ee', 40, 0.05, z, 0.7);
    for (const z of [25.35, 26.65]) {
      box(this.group, 66, 0.05, 0.14, '#1e293b', 40, 2.36, z, { cast: false });
      for (let x = 10; x <= 70; x += 6) glowBox(this.group, 0.35, 0.06, 0.1, x % 12 === 4 ? '#ff8e72' : '#22d3ee', x, 2.32, z, 0.85);
    }
    // Wall-mounted diagnostic displays in the foyer.
    for (const [x, z, ry] of [[26.08, 42, Math.PI / 2], [53.92, 42, -Math.PI / 2]] as const) {
      const screen = box(this.group, 1.5, 0.95, 0.08, '#0f172a', x, 1.6, z, { ry, cast: false });
      void screen;
      glowBox(this.group, 0.06, 0.78, 1.3, '#7df9ff', x + (ry > 0 ? 0.05 : -0.05), 1.6, z, 0.35);
    }
  }

  private buildSkyExtras(): void {
    // Velvet-rope stanchions flanking the red carpet in the foyer.
    for (const x of [36.2, 43.8]) {
      for (const z of [35.4, 39.0, 42.6]) {
        cylinder(this.group, 0.045, 0.06, 1.02, '#fbbf24', x, 0.51, z, 10);
        cylinder(this.group, 0.19, 0.22, 0.08, '#78350f', x, 0.04, z, 12);
        sphere(this.group, 0.1, '#fde68a', x, 1.06, z, 1, 1, 1, false);
      }
      cylinder(this.group, 0.04, 0.04, 3.3, '#b91c1c', x, 0.96, 37.2, 8, { rx: Math.PI / 2 });
      cylinder(this.group, 0.04, 0.04, 3.3, '#b91c1c', x, 0.96, 40.8, 8, { rx: Math.PI / 2 });
    }
    // Chandelier over the foyer round rug.
    const ch = new THREE.Group();
    ch.position.set(40, 0, 45);
    this.group.add(ch);
    cylinder(ch, 0.035, 0.035, 0.9, '#b45309', 0, 3.75, 0, 8);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.055, 8, 28), toonMat('#fbbf24'));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 3.3;
    ch.add(ring);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      cylinder(ch, 0.03, 0.035, 0.26, '#fff6e3', Math.cos(a) * 0.65, 3.42, Math.sin(a) * 0.65, 8);
      const flame = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: '#fde68a', toneMapped: false }));
      flame.position.set(Math.cos(a) * 0.65, 3.6, Math.sin(a) * 0.65);
      ch.add(flame);
    }
    sphere(ch, 0.16, '#fbbf24', 0, 3.15, 0, 1, 1.2, 1, false);
    // Giant gold vault door on the north wall of the Sky Vault room.
    const vd = new THREE.Group();
    vd.position.set(64, 1.25, 2.04);
    this.group.add(vd);
    const door = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 0.16, 32), toonMat('#b45309'));
    door.rotation.x = Math.PI / 2;
    vd.add(door);
    const doorRing = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.07, 8, 28), toonMat('#fbbf24'));
    doorRing.position.z = 0.1;
    vd.add(doorRing);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.1, 16), toonMat('#7c2d12'));
    hub.rotation.x = Math.PI / 2;
    hub.position.z = 0.14;
    vd.add(hub);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      box(vd, 0.08, 0.62, 0.05, '#fde68a', Math.cos(a) * 0.38, Math.sin(a) * 0.38, 0.15, { rz: a - Math.PI / 2, cast: false });
    }
    box(vd, 1.9, 0.08, 0.12, '#fbbf24', 0, 1.05, 0.04, { cast: false });
    box(vd, 1.9, 0.08, 0.12, '#fbbf24', 0, -1.05, 0.04, { cast: false });
  }

  private buildExtraDetails(): void {
    if (this.outdoors) return;
    const area = this.area;
    for (const x of [20, 42, 63]) this.wallClock(x, 2.0, 24.07);
    for (const x of [5, 46.5, 67]) this.wallExtinguisher(x);
    this.hangingLamp(16, 26);
    this.hangingLamp(40, 26);
    this.hangingLamp(64, 26);

    const titles: Record<Exclude<AreaId, 'ground'>, [string, string, string, string, string]> = {
      floor2: ['FLOOR 2', 'LEGAL & FINANCE', '#ffcc33', '#241c3a', '#3dd6c6'],
      floor3: ['FLOOR 3', 'EXECUTIVE & R&D', '#a78bfa', '#241c3a', '#ffcc33'],
      floor4: ['FLOOR 4', 'CYBER & ROBOTICS', '#0e7490', '#ecfeff', '#ff8e72'],
      floor5: ['FLOOR 5', 'SKY VAULT', '#f59e0b', '#241c3a', '#ff4058'],
    };
    if (area !== 'ground') {
      const t = titles[area];
      const sign = this.makeSignPlane(t[0], t[1], t[2], t[3], t[4]);
      sign.position.set(52, 2.06, 27.95);
      sign.rotation.y = Math.PI;
      sign.scale.set(1.05, 0.55, 1);
      this.group.add(sign);
    }

    let ci = 0;
    for (const comp of this.componentsOf('c')) {
      ci++;
      this.addCabinetTopper(comp, rng(ci * 67 + area.length * 19 + 3));
    }
    for (const comp of this.componentsOf('t')) this.addTableExtra(comp);

    if (area === 'floor4') this.buildCyberExtras();
    if (area === 'floor5') this.buildSkyExtras();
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
    // The turnstile lane lines up with the wide opening between lobby and boardroom.
    const innerL = 63.5;
    const innerR = 72.5;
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
    const cx = EXTRACT_CENTER.x;
    const cz = EXTRACT_CENTER.z;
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

    // Extraction portal frame against the lobby's east wall.
    const px = 84.5;
    box(this.group, 0.34, 2.45, 0.4, gold, px, 1.225, cz - 3.2);
    box(this.group, 0.34, 2.45, 0.4, gold, px, 1.225, cz + 3.2);
    box(this.group, 0.42, 0.24, 6.9, '#2fbfa3', px, 2.52, cz);
    glowBox(this.group, 0.03, 0.09, 6.2, mint, px - 0.2, 2.52, cz);
    sphere(this.group, 0.2, gold, px, 2.76, cz - 3.2);
    sphere(this.group, 0.2, gold, px, 2.76, cz + 3.2);
    glowBox(this.group, 0.1, 1.02, 6.0, mint, px + 0.06, 0.52, cz, 0.28);
    for (let i = -2; i <= 2; i++) {
      box(this.group, 0.16, 1.0, 0.08, '#2a7f73', px + 0.02, 0.54, cz + i * 1.2, { rz: i * 0.07 });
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

  // ------------------------------------------------------------- outdoor props

  private buildBigTree(c: number, r: number): void {
    const rand = rng(c * 131 + r * 17 + 5);
    const p = tileToWorld(c, r);
    const g = new THREE.Group();
    g.position.set(p.x, 0, p.z);
    g.rotation.y = rand() * Math.PI * 2;
    this.group.add(g);

    cylinder(g, 0.62, 0.72, 0.22, '#8b6a4f', 0, 0.11, 0, 12);
    cylinder(g, 0.46, 0.46, 0.08, '#5c4634', 0, 0.24, 0, 12);
    cylinder(g, 0.2, 0.3, 2.35, '#6b4226', 0, 1.38, 0, 10);
    box(g, 0.5, 0.25, 0.16, '#5c4634', 0.25, 1.5, 0, { rz: 0.15 });
    const leafGeo = new THREE.IcosahedronGeometry(1, 1);
    const greens = ['#2fbf71', '#3fd27a', '#1f9d63', '#66dd8e', '#45c97b'];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + rand() * 0.4;
      const rad = i === 0 ? 0 : 0.55 + rand() * 0.55;
      const size = 0.78 + rand() * 0.42;
      const leaf = new THREE.Mesh(leafGeo, toonMat(greens[Math.floor(rand() * greens.length)]!));
      leaf.position.set(Math.cos(a) * rad - 0.25 + (i === 0 ? 0.25 : 0), 2.95 + rand() * 1.15 + (i === 0 ? 0.35 : 0), Math.sin(a) * rad);
      leaf.scale.set(size * (0.95 + rand() * 0.2), size * (0.8 + rand() * 0.25), size * (0.95 + rand() * 0.2));
      leaf.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      g.add(leaf);
    }
    outlineGroup(g, 1.035, 24);
  }

  private buildExteriorProps(): void {
    this.buildFrontEntrance();
    this.buildBackEntrance();
    this.buildBreachEntries();
    this.buildPond();
    this.buildHedges();
    this.buildCars();
    this.buildOutdoorTallProps();
    this.buildPicnicAndBenches();
    this.addStreetLights();
  }

  private buildFrontEntrance(): void {
    const z = FRONT_DOOR.z;
    const teal = '#35c2b5';
    const gold = '#ffcc33';
    // Framed lobby doorway across the gap in the south building wall.
    for (const x of [62.25, 69.75]) {
      box(this.group, 0.5, 2.95, 0.62, teal, x, 1.475, z);
      box(this.group, 0.56, 0.22, 0.68, gold, x, 2.84, z);
    }
    box(this.group, 8.2, 0.34, 0.66, '#2a9c93', 66, 2.98, z);
    // Open sliding glass panels tucked to either side of the doorway.
    const glassMat = flatMat('#bff8ef', { transparent: true, opacity: 0.28 });
    box(this.group, 1.85, 2.35, 0.08, '#bff8ef', 63.35, 1.25, 71.35, { mat: glassMat, cast: false, receive: false });
    box(this.group, 1.85, 2.35, 0.08, '#bff8ef', 68.65, 1.25, 71.35, { mat: glassMat, cast: false, receive: false });
    box(this.group, 0.09, 2.45, 0.14, gold, 64.3, 1.25, 71.35);
    box(this.group, 0.09, 2.45, 0.14, gold, 67.7, 1.25, 71.35);
    glowBox(this.group, 0.12, 0.12, 0.12, '#42d17a', 64.3, 2.5, 71.42);
    glowBox(this.group, 0.12, 0.12, 0.12, '#42d17a', 67.7, 2.5, 71.42);
    // Canopy and sign facing the plaza.
    box(this.group, 9.0, 0.18, 2.7, '#ff5d73', 66, 3.4, 73.0);
    for (let i = -3; i <= 3; i++) box(this.group, 0.62, 0.2, 2.76, '#fff6e3', 66 + i * 1.24, 3.4, 73.0, { cast: false });
    glowBox(this.group, 0.45, 0.1, 0.45, '#ffe9a8', 63.2, 3.28, 72.4);
    glowBox(this.group, 0.45, 0.1, 0.45, '#ffe9a8', 68.8, 3.28, 72.4);
    const sign = this.makeSignPlane('SYNERGY', 'MAIN LOBBY · FRONT PLAZA', '#ffcc33', '#241c3a', '#3dd6c6');
    sign.position.set(66, 4.1, 72.3);
    sign.scale.set(1.65, 0.95, 1);
    this.group.add(sign);
    box(this.group, 4.9, 0.1, 0.14, '#ffcc33', 66, 3.58, 71.9);
    // Doorway mat and directional strips.
    box(this.group, 6.8, 0.04, 0.24, gold, 66, 0.08, 73.4, { cast: false });
  }

  private buildBackEntrance(): void {
    const z = BACK_DOOR.z - 0.14;
    // Locked staff door on the north wall facing the service lane.
    box(this.group, 0.46, 2.6, 0.46, '#6d5a9c', 64.85, 1.3, z);
    box(this.group, 0.46, 2.6, 0.46, '#6d5a9c', 67.15, 1.3, z);
    box(this.group, 2.76, 0.28, 0.5, '#51417c', 66, 2.58, z);
    box(this.group, 2.0, 2.3, 0.16, '#4a3b6b', 66, 1.18, z);
    box(this.group, 0.08, 2.2, 0.1, '#2f2447', 66, 1.18, z - 0.03, { cast: false });
    box(this.group, 0.16, 0.3, 0.1, '#ff5d73', 66, 1.3, z - 0.12);
    box(this.group, 0.6, 0.08, 0.06, '#ffcc33', 66, 1.24, z - 0.13, { rz: 0.32, cast: false });
    const sign = this.makeSignPlane('STAFF ONLY', 'LOCKED · USE FRONT LOBBY', '#7a5cff', '#ffcc33', '#ff8e72');
    sign.position.set(66, 3.35, 19.7);
    sign.rotation.y = Math.PI;
    sign.scale.set(1.35, 0.78, 1);
    this.group.add(sign);
    glowBox(this.group, 0.24, 0.14, 0.1, '#ff5d73', 66, 2.79, 19.68);
  }

  private buildBreachEntries(): void {
    for (const entry of BREACH_ENTRIES) {
      const g = new THREE.Group();
      this.group.add(g);
      if (entry.vent) {
        g.position.set(entry.approach.x, 0, entry.approach.z + 0.55);
        box(g, 1.5, 1.9, 0.36, '#59626a', 0, 1.05, 0);
        box(g, 1.72, 0.16, 0.48, '#ffcc33', 0, 2.06, 0);
        for (let i = 0; i < 4; i++) {
          box(g, 1.18, 0.09, 0.06, '#aab3b8', 0, 0.42 + i * 0.36, 0.2, { cast: false });
        }
        box(g, 0.12, 1.0, 0.5, '#3a4147', -0.58, 1.0, 0.04);
        box(g, 0.12, 1.0, 0.5, '#3a4147', 0.58, 1.0, 0.04);
        // A spilled maintenance pallet / loose panel flags the service vent from the lane.
        box(g, 0.8, 0.12, 0.62, '#d9a066', 1.25, 0.1, -0.18, { ry: 0.22 });
        outlineGroup(g, 1.03, 30);
        continue;
      }
      const leftSide = entry.id === 'west-window';
      const wallX = entry.approach.x + (leftSide ? 0.9 : -0.9);
      const wz = entry.approach.z;
      g.position.set(wallX, 0, wz);
      // Loose timber-and-glass window frame leaning just off the exterior wall.
      box(g, 0.18, 1.55, 1.65, '#7d6240', 0, 1.28, 0);
      box(g, 0.23, 1.18, 1.38, '#87cfe3', 0, 1.3, 0, { cast: false });
      box(g, 0.08, 1.34, 0.18, '#3a2b1a', 0, 1.28, 0);
      box(g, 0.26, 0.14, 1.85, '#ffcc33', 0, 2.08, 0);
      // Open, dangling frame leaf and a landing mat inside.
      const leaf = box(g, 0.1, 1.3, 0.86, '#9b7d4e', leftSide ? 0.55 : -0.55, 1.25, 0.42, { ry: leftSide ? -0.55 : 0.55 });
      void leaf;
      box(g, 0.08, 1.22, 0.72, '#87cfe3', leftSide ? 0.6 : -0.6, 1.25, 0.42, {
        ry: leftSide ? -0.55 : 0.55,
        mat: flatMat('#87cfe3', { transparent: true, opacity: 0.5 }),
        cast: false,
        receive: false,
      });
      const matX = entry.landing.x - wallX;
      const matZ = entry.landing.z - wz;
      box(g, 1.3, 0.045, 1.02, '#e3b24c', matX, 0.045, matZ, { cast: false });
      outlineGroup(g, 1.03, 30);
    }
  }

  private buildPond(): void {
    for (const comp of this.componentsOf('~', true)) {
      const x0 = comp.minC * TILE;
      const x1 = (comp.maxC + 1) * TILE;
      const z0 = comp.minR * TILE;
      const z1 = (comp.maxR + 1) * TILE;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const w = x1 - x0;
      const d = z1 - z0;
      const rim = new THREE.Mesh(new THREE.RingGeometry(Math.max(w, d) * 0.34, Math.max(w, d) * 0.5, 44), flatMat('#c9b79c'));
      rim.rotation.x = -Math.PI / 2;
      rim.position.set(cx, 0.05, cz);
      rim.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
      this.group.add(rim);
      const water = new THREE.Mesh(new THREE.CircleGeometry(Math.max(w, d) * 0.42, 44), flatMat('#67d5f2', { transparent: true, opacity: 0.86 }));
      water.rotation.x = -Math.PI / 2;
      water.position.set(cx, 0.065, cz);
      water.scale.set(w / Math.max(w, d), d / Math.max(w, d), 1);
      this.group.add(water);
      // Tiered fountain centerpiece.
      cylinder(this.group, 0.46, 0.58, 0.46, '#d6c5a8', cx, 0.26, cz, 12);
      cylinder(this.group, 0.62, 0.3, 0.18, '#ead9bb', cx, 0.58, cz, 12);
      cylinder(this.group, 0.24, 0.34, 0.6, '#c4b295', cx, 0.96, cz, 12);
      sphere(this.group, 0.26, '#9be8ff', cx, 1.36, cz);
      // Lily pads and rocks.
      const pads: Array<[number, number, number]> = [[-1.25, 0.65, 0.28], [1.2, -0.8, 0.24], [-0.4, -1.3, 0.22]];
      for (const [dx, dz, rad] of pads) {
        cylinder(this.group, rad, rad, 0.035, '#4fbf7f', cx + dx, 0.078, cz + dz, 12, { cast: false });
        sphere(this.group, 0.08, '#ff8fb8', cx + dx + 0.08, 0.11, cz + dz);
      }
      sphere(this.group, 0.32, '#a79bbd', cx - Math.max(w, d) * 0.38, 0.12, cz + Math.max(w, d) * 0.22);
      sphere(this.group, 0.24, '#8f84a8', cx + Math.max(w, d) * 0.36, 0.1, cz - Math.max(w, d) * 0.28);
    }
  }

  private buildHedges(): void {
    const leafGeo = new THREE.IcosahedronGeometry(0.56, 1);
    const greens = ['#2f9e5b', '#37ae65', '#297f4c', '#42b972'];
    for (const comp of this.componentsOf('h', true)) {
      const g = new THREE.Group();
      this.group.add(g);
      for (const [c, r] of comp.cells) {
        const p = tileToWorld(c, r);
        const rand = rng(c * 53 + r * 29 + 11);
        box(g, TILE * 0.92, 1.5, TILE * 0.92, greens[(c + r) % greens.length]!, p.x, 0.75, p.z);
        for (let i = 0; i < 2; i++) {
          const leaf = new THREE.Mesh(leafGeo, toonMat(greens[(c + r + i) % greens.length]!));
          leaf.position.set(p.x + (rand() - 0.5) * 0.9, 1.55 + rand() * 0.15, p.z + (rand() - 0.5) * 0.9);
          leaf.scale.set(0.85 + rand() * 0.25, 0.62 + rand() * 0.2, 0.85 + rand() * 0.25);
          leaf.rotation.set(rand() * 2, rand() * 3, rand() * 2);
          leaf.castShadow = true;
          g.add(leaf);
        }
      }
    }
  }

  private buildCars(): void {
    const colors = ['#ff5d73', '#3dd6c6', '#ffcc33', '#7a5cff', '#60a5fa', '#fb923c', '#f472b6', '#a3e635'];
    for (const comp of this.componentsOf('d', true)) {
      const x0 = comp.minC * TILE;
      const x1 = (comp.maxC + 1) * TILE;
      const z0 = comp.minR * TILE;
      const z1 = (comp.maxR + 1) * TILE;
      const w = x1 - x0;
      const d = z1 - z0;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const zone = this.zone(comp.minC, comp.minR);
      const alongX = w > d || (zone === 'backalley' && comp.maxC - comp.minC >= 1);
      const length = Math.max(w, d) >= 4 ? Math.min(3.25, Math.max(w, d) * 0.82) : 2.35;
      const color = colors[(comp.minC * 7 + comp.minR * 13) % colors.length]!;
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);
      g.rotation.y = alongX ? Math.PI / 2 : 0;
      this.group.add(g);
      const hl = length / 2;
      box(g, 1.34, 0.46, length, color, 0, 0.5, 0);
      box(g, 1.26, 0.14, length * 0.95, shade(color, -0.1), 0, 0.3, 0);
      box(g, 1.16, 0.34, length * 0.55, shade(color, 0.08), 0, 0.88, length * 0.05);
      box(g, 1.02, 0.2, 0.05, '#bfe9ff', 0, 0.91, length * 0.05 - length * 0.29);
      box(g, 1.02, 0.2, 0.05, '#bfe9ff', 0, 0.91, length * 0.05 + length * 0.29);
      for (const zz of [-hl + 0.45, hl - 0.45]) {
        cylinder(g, 0.25, 0.25, 0.18, '#2a2238', -0.67, 0.24, zz, 10, { rz: Math.PI / 2 });
        cylinder(g, 0.25, 0.25, 0.18, '#2a2238', 0.67, 0.24, zz, 10, { rz: Math.PI / 2 });
      }
      glowBox(g, 0.28, 0.12, 0.04, '#ffe9a8', -0.4, 0.52, -hl - 0.01);
      glowBox(g, 0.28, 0.12, 0.04, '#ffe9a8', 0.4, 0.52, -hl - 0.01);
      glowBox(g, 0.24, 0.1, 0.04, '#ff5d73', -0.4, 0.52, hl + 0.01);
      glowBox(g, 0.24, 0.1, 0.04, '#ff5d73', 0.4, 0.52, hl + 0.01);
      outlineGroup(g, 1.03, 26);
    }
  }

  private buildOutdoorTallProps(): void {
    for (const comp of this.componentsOf('c', true)) {
      const x0 = comp.minC * TILE;
      const x1 = (comp.maxC + 1) * TILE;
      const z0 = comp.minR * TILE;
      const z1 = (comp.maxR + 1) * TILE;
      const w = x1 - x0;
      const d = z1 - z0;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const zone = this.zone(comp.minC, comp.minR);
      const wCells = comp.maxC - comp.minC + 1;
      if (zone === 'plaza' && wCells >= 4) this.buildFoodTruck(cx, cz, w, d);
      else if (wCells >= 3) this.buildTallTruck(cx, cz, w, d, zone === 'loading' ? 'delivery' : 'van');
      else if (zone === 'loading' || zone === 'backalley') this.buildDumpster(cx, cz, w, d, (comp.minC + comp.minR) % 2 === 0);
      else this.buildCratePile(cx, cz, w, d, comp.minC + comp.minR);
    }
  }

  private buildFoodTruck(cx: number, cz: number, w: number, d: number): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    this.group.add(g);
    const bodyW = w - 0.8;
    const bodyD = d - 0.7;
    const frontZ = bodyD / 2;
    box(g, bodyW, 2.35, bodyD, '#ffe0a3', 0, 1.42, 0);
    box(g, bodyW + 0.06, 0.28, bodyD + 0.06, '#ff5d73', 0, 2.5, 0);
    box(g, bodyW + 0.06, 0.24, bodyD + 0.06, '#35c2b5', 0, 0.42, 0);
    // Cab at the east end.
    box(g, 1.75, 1.5, bodyD * 0.92, '#ffcc33', bodyW / 2 - 0.7, 1.25, 0);
    box(g, 1.2, 0.62, bodyD * 0.86, '#bfe9ff', bodyW / 2 - 0.72, 1.72, 0, { cast: false });
    // Serving window + counter on the south face (toward the plaza).
    box(g, 3.4, 1.2, 0.12, '#2a2238', -1.0, 1.68, frontZ + 0.02);
    glowBox(g, 3.0, 0.88, 0.05, '#ffe9a8', -1.0, 1.7, frontZ + 0.09);
    box(g, 3.7, 0.14, 0.62, '#fff6e3', -1.0, 1.0, frontZ + 0.32);
    // Striped awning over the counter.
    for (let i = 0; i < 6; i++) {
      box(g, 0.62, 0.12, 1.0, i % 2 === 0 ? '#ff5d73' : '#fff6e3', -2.6 + i * 0.64, 2.38, frontZ + 0.5, { rx: -0.22, cast: false });
    }
    const sign = this.makeSignPlane('SNACKS', 'HOT FOOD · COLD DRINKS', '#ffcc33', '#241c3a', '#ff5d73');
    sign.position.set(-0.3, 3.05, frontZ - 0.05);
    sign.scale.set(1.05, 0.62, 1);
    g.add(sign);
    // Wheels
    for (const xx of [-bodyW * 0.32, bodyW * 0.3]) {
      cylinder(g, 0.42, 0.42, 0.26, '#2a2238', xx, 0.44, -bodyD / 2 + 0.25, 12, { rx: Math.PI / 2 });
      cylinder(g, 0.42, 0.42, 0.26, '#2a2238', xx, 0.44, bodyD / 2 - 0.25, 12, { rx: Math.PI / 2 });
    }
    outlineGroup(g, 1.025, 40);
  }

  private buildTallTruck(cx: number, cz: number, w: number, d: number, kind: 'delivery' | 'van'): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    this.group.add(g);
    const bodyW = w - 0.55;
    const bodyD = d - 0.55;
    const color = kind === 'delivery' ? '#f3ece0' : '#7a5cff';
    const cabColor = kind === 'delivery' ? '#ffcc33' : '#3dd6c6';
    box(g, bodyW, 2.1, bodyD, color, 0, 1.38, 0);
    box(g, bodyW + 0.05, 0.22, bodyD + 0.05, kind === 'delivery' ? '#ff5d73' : '#2a2148', 0, 2.5, 0);
    const cabW = 1.6;
    box(g, cabW, 1.45, bodyD * 0.94, cabColor, bodyW / 2 - 0.55, 1.12, 0);
    box(g, cabW * 0.8, 0.55, bodyD * 0.86, '#bfe9ff', bodyW / 2 - 0.58, 1.55, 0, { cast: false });
    if (kind === 'delivery') {
      const logo = this.makeSignPlane('GROUNDS', 'SYNERGY FACILITIES', '#3dd6c6', '#241c3a', '#ffcc33');
      logo.position.set(-1.2, 1.5, bodyD / 2 + 0.03);
      logo.scale.set(0.95, 0.55, 1);
      g.add(logo);
    }
    for (const xx of [-bodyW * 0.3, bodyW * 0.26]) {
      cylinder(g, 0.4, 0.4, 0.26, '#2a2238', xx, 0.42, -bodyD / 2 + 0.2, 12, { rx: Math.PI / 2 });
      cylinder(g, 0.4, 0.4, 0.26, '#2a2238', xx, 0.42, bodyD / 2 - 0.2, 12, { rx: Math.PI / 2 });
    }
    outlineGroup(g, 1.03, 32);
  }

  private buildDumpster(cx: number, cz: number, w: number, d: number, blue: boolean): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    this.group.add(g);
    const color = blue ? '#3b6fd4' : '#2f9e5b';
    box(g, w - 0.4, 1.45, d - 0.3, color, 0, 0.78, 0);
    box(g, w - 0.3, 0.14, d - 0.2, shade(color, 0.08), 0, 1.56, -0.08, { rx: -0.08 });
    box(g, w - 0.22, 0.16, 0.26, shade(color, -0.12), 0, 0.26, -d / 2 + 0.2);
    box(g, w - 0.22, 0.16, 0.26, shade(color, -0.12), 0, 0.26, d / 2 - 0.2);
    box(g, w - 0.7, 0.2, 0.06, '#fff6e3', 0, 1.02, d / 2 - 0.13, { cast: false });
    for (const xx of [-w * 0.34, w * 0.34]) {
      for (const zz of [-d * 0.34, d * 0.34]) {
        cylinder(g, 0.16, 0.16, 0.12, '#2a2238', xx, 0.16, zz, 8, { rz: Math.PI / 2 });
      }
    }
    outlineGroup(g, 1.03, 28);
  }

  private buildCratePile(cx: number, cz: number, w: number, d: number, seed: number): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    this.group.add(g);
    const rand = rng(seed * 19 + 3);
    const n = Math.max(2, Math.round(w * d * 0.7));
    const cols = ['#d9a066', '#c98f55', '#e0b67c', '#b87f4a'];
    for (let i = 0; i < n; i++) {
      const sz = 0.62 + rand() * 0.38;
      const px = (rand() - 0.5) * Math.max(0.4, w - 1.3);
      const pz = (rand() - 0.5) * Math.max(0.3, d - 1.2);
      const py = i < 2 ? sz / 2 : i < 4 ? sz + 0.42 : sz * 2 + 0.25;
      const c = cols[Math.floor(rand() * cols.length)]!;
      box(g, sz, sz, sz, c, px, py, pz);
      box(g, sz + 0.03, 0.08, 0.1, '#8a5f33', px, py, pz, { cast: false });
    }
    outlineGroup(g, 1.035, 24);
  }

  private buildPicnicAndBenches(): void {
    // Picnic tables / loading pallets on 't'.
    for (const comp of this.componentsOf('t', true)) {
      const x0 = comp.minC * TILE;
      const x1 = (comp.maxC + 1) * TILE;
      const z0 = comp.minR * TILE;
      const z1 = (comp.maxR + 1) * TILE;
      const w = x1 - x0;
      const d = z1 - z0;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const zone = this.zone(comp.minC, comp.minR);
      if (zone === 'loading') {
        const g = new THREE.Group();
        g.position.set(cx, 0, cz);
        this.group.add(g);
        const pw = Math.min(2.6, w - 0.3);
        const pd = Math.min(1.8, d - 0.3);
        box(g, pw, 0.16, pd, '#b98a5e', 0, 0.1, 0);
        box(g, pw, 0.12, pd, '#a8794f', 0, 0.26, 0);
        box(g, pw - 0.35, 0.62, pd - 0.35, '#d9c3a3', 0, 0.66, 0);
        box(g, pw - 0.35, 0.08, pd - 0.3, '#fff6e3', 0, 0.82, 0, { cast: false });
        outlineGroup(g, 1.03, 24);
        continue;
      }
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);
      g.rotation.y = w >= d ? 0 : Math.PI / 2;
      this.group.add(g);
      const len = Math.min(3.6, Math.max(2.2, Math.max(w, d) * 0.8));
      const wood = '#d89b62';
      box(g, len, 0.14, 0.9, wood, 0, 0.82, 0);
      box(g, len, 0.11, 0.34, '#c98f55', 0, 0.5, 0.78);
      box(g, len, 0.11, 0.34, '#c98f55', 0, 0.5, -0.78);
      for (const xx of [-len * 0.34, len * 0.34]) {
        box(g, 0.13, 0.78, 0.13, '#8a5f33', xx, 0.4, 0.3);
        box(g, 0.13, 0.78, 0.13, '#8a5f33', xx, 0.4, -0.3);
        box(g, 0.13, 0.62, 0.13, '#8a5f33', xx, 0.32, 0.78);
        box(g, 0.13, 0.62, 0.13, '#8a5f33', xx, 0.32, -0.78);
      }
      outlineGroup(g, 1.03, 26);
    }
    // Park benches on 's'.
    const benchColors = ['#ff6b7a', '#3dd6c6', '#ffcc33', '#7a5cff'];
    let bi = 0;
    for (const comp of this.componentsOf('s', true)) {
      const x0 = comp.minC * TILE;
      const x1 = (comp.maxC + 1) * TILE;
      const z0 = comp.minR * TILE;
      const z1 = (comp.maxR + 1) * TILE;
      const w = x1 - x0;
      const d = z1 - z0;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const alongX = w >= d;
      const color = benchColors[bi++ % benchColors.length]!;
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);
      g.rotation.y = alongX ? 0 : Math.PI / 2;
      this.group.add(g);
      const len = Math.min(3.0, Math.max(1.6, (alongX ? w : d) * 0.78));
      box(g, len, 0.13, 0.56, color, 0, 0.54, 0);
      box(g, len, 0.56, 0.12, shade(color, -0.08), 0, 0.86, -0.25);
      for (const xx of [-len * 0.36, len * 0.36]) {
        box(g, 0.12, 0.52, 0.46, '#2a2238', xx, 0.27, 0);
        box(g, 0.12, 0.46, 0.1, '#2a2238', xx, 0.88, -0.25);
      }
      outlineGroup(g, 1.03, 22);
    }
  }

  private addStreetLights(): void {
    for (const x of [12, 40, 92, 116]) {
      const g = new THREE.Group();
      g.position.set(x, 0, 88.9);
      this.group.add(g);
      cylinder(g, 0.1, 0.16, 3.3, '#2f2b47', 0, 1.65, 0, 10);
      box(g, 0.12, 0.12, 0.9, '#2f2b47', 0, 3.28, 0.4);
      box(g, 0.46, 0.16, 0.62, '#ffcc33', 0, 3.24, 0.82);
      glowBox(g, 0.34, 0.08, 0.5, '#fff2b8', 0, 3.14, 0.82);
      outlineGroup(g, 1.04, 18);
    }
  }

  // ---------------------------------------------------------------- elevators

  private buildElevators(): void {
    for (const tp of TRAVEL_POINTS) {
      if (tp.area !== this.area) continue;
      const g = new THREE.Group();
      if (this.area === 'ground') {
        // West wall of the lobby; local +z faces east into the lobby.
        g.position.set(47.94, 0, tp.z);
        g.rotation.y = Math.PI / 2;
      } else {
        // North face of the south foyer wall; local +z faces north into the foyer.
        g.position.set(tp.x, 0, 49.94);
        g.rotation.y = Math.PI;
      }
      this.group.add(g);

      const accent =
        tp.destArea === 'ground'
          ? '#35c2b5'
          : tp.destArea === 'floor2'
            ? '#ffcc33'
            : tp.destArea === 'floor3'
              ? '#a78bfa'
              : tp.destArea === 'floor4'
                ? '#ff8e72'
                : '#ff4058';
      const bg = accent;
      const fg = '#241c3a';
      // Door recess, frame, and sliding panels.
      box(g, 2.25, 2.5, 0.2, '#2a2148', 0, 1.25, 0.06);
      box(g, 2.0, 2.28, 0.12, '#59628f', 0, 1.14, 0.14);
      box(g, 0.98, 2.28, 0.14, '#6e7ab8', -0.5, 1.14, 0.16);
      box(g, 0.98, 2.28, 0.14, '#6e7ab8', 0.5, 1.14, 0.16);
      box(g, 0.06, 2.18, 0.16, '#2a2148', 0, 1.14, 0.18, { cast: false });
      glowBox(g, 1.7, 0.08, 0.06, '#55f7c2', 0, 2.3, 0.22);
      box(g, 0.24, 2.6, 0.34, '#ffcc33', -1.22, 1.3, 0.12);
      box(g, 0.24, 2.6, 0.34, '#ffcc33', 1.22, 1.3, 0.12);
      box(g, 2.7, 0.24, 0.38, '#2fbfa3', 0, 2.64, 0.12);
      box(g, 0.14, 0.14, 0.14, accent, -1.22, 2.74, 0.16);
      box(g, 0.14, 0.14, 0.14, accent, 1.22, 2.74, 0.16);
      // Call panel beside the door.
      box(g, 0.24, 0.42, 0.1, '#fff6e3', 1.62, 1.24, 0.12);
      glowBox(g, 0.12, 0.1, 0.04, accent, 1.62, 1.36, 0.18);
      glowBox(g, 0.08, 0.08, 0.04, '#42d17a', 1.62, 1.18, 0.18);
      // Destination sign above the frame.
      const sign = this.makeSignPlane(tp.destLabel, 'ELEVATOR', bg, fg, '#fff6e3');
      sign.position.set(0, 3.42, 0.18);
      sign.scale.set(0.85, 0.5, 1);
      g.add(sign);
      box(g, 2.1, 0.08, 0.12, '#ffcc33', 0, 2.98, 0.16);
      // Floor mat in front of the doors.
      box(g, 2.2, 0.03, 1.15, accent, 0, 0.06, 0.85, { cast: false });
      // Directional chevrons on the mat.
      for (let i = 0; i < 3; i++) {
        box(g, 0.36, 0.04, 0.12, '#241c3a', 0, 0.08, 0.5 + i * 0.28, { cast: false });
      }
      outlineGroup(g, 1.025, 36);
    }
  }
}
