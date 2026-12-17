/**
 * The Synergy Dynamics HQ floor plan. One character = one 2m x 2m tile.
 *
 * # wall (blocks movement + vision)      c tall cabinet / rack (blocks movement + vision)
 * d desk (low cover)                     t table / counter (low cover)
 * s sofa / bench (low cover)             p plant (low cover)
 * . floor                                X extraction zone
 *
 * Low cover blocks movement, but a crouching agent behind it is hidden from guards.
 */
export const TILE = 2;
export const MAP_W = 32;
export const MAP_H = 22;

export const MAP_ROWS: readonly string[] = [
  '################################',
  '#.cccc....#.c..c..c.#.c......c.#',
  '#.tt......#.c.....c.#....tt....#',
  '#.......pp.....................#',
  '#.ss.tt...#..tt.tt..#.ss....p..#',
  '#.......p.#.p.....p.#.....pp...#',
  '###.###########.#########.######',
  '#..............................#',
  '#...p......................p...#',
  '#####.######.###########.###.###',
  '#..dd...dd...dd...#............#',
  '#.................#...tttttt...#',
  '#..dd...dd...dd.....p........p.#',
  '#.................#............#',
  '#.....dd...dd.....#.p......p...#',
  '####.#########..#########.######',
  '#.cc..cc..#..p...p..#..c....c..#',
  '#.cc..cc..#.........#..........#',
  '#...........tt....p.......tt...#',
  '#.cc..cc..#...XXX...#..ss...c..#',
  '#.........#...XXX...#..........#',
  '################################',
];

export const WORLD_W = MAP_W * TILE;
export const WORLD_H = MAP_H * TILE;

/** Lobby spawn tiles (col, row), in join order. Agents arrive in the entry lobby south of the ID gate. */
export const SPAWN_TILES: ReadonlyArray<readonly [number, number]> = [
  [11, 19],
  [18, 19],
  [12, 19],
  [19, 19],
  [11, 20],
  [18, 20],
  [12, 20],
  [19, 20],
];

export const EXTRACT_CENTER = { x: 31, z: 40 };
export const EXTRACT_HALF = { x: 3.05, z: 1.8 };

/** Security checkpoint: turnstiles span the lobby width at z = LOBBY_GATE_Z. */
export const LOBBY_GATE_Z = 38;
export const LOBBY_GATE_X_MIN = 22;
export const LOBBY_GATE_X_MAX = 40;
/** Badge printer kiosk in the entry lobby (reachable from the first spawn tile). */
export const KIOSK_POS = { x: 24.4, z: 40.4 };
/** Turnstile badge reader. */
export const GATE_POS = { x: 28.7, z: 37.95 };
/** Where an escaped agent pops back onto the office floor (main corridor by the lobby). */
export const ESCAPE_POINT = { x: 31, z: 35 };

export type Vec2 = { x: number; z: number };

export function charAt(col: number, row: number): string {
  if (col < 0 || row < 0 || col >= MAP_W || row >= MAP_H) return '#';
  return MAP_ROWS[row]![col]!;
}

export function charAtWorld(x: number, z: number): string {
  return charAt(Math.floor(x / TILE), Math.floor(z / TILE));
}

export function tileToWorld(col: number, row: number): Vec2 {
  return { x: (col + 0.5) * TILE, z: (row + 0.5) * TILE };
}

export function worldToTile(x: number, z: number): { col: number; row: number } {
  return { col: Math.floor(x / TILE), row: Math.floor(z / TILE) };
}

/** Blocks walking (walls + all furniture). */
export function isBlockingChar(ch: string): boolean {
  return ch === '#' || ch === 'c' || ch === 'd' || ch === 't' || ch === 's' || ch === 'p';
}

/** Blocks line of sight even when standing (walls + tall furniture). */
export function blocksVisionChar(ch: string): boolean {
  return ch === '#' || ch === 'c';
}

export function isLowCoverChar(ch: string): boolean {
  return ch === 'd' || ch === 't' || ch === 's' || ch === 'p';
}

export function isWalkableTile(col: number, row: number): boolean {
  return !isBlockingChar(charAt(col, row));
}

export function inExtractionZone(x: number, z: number): boolean {
  return Math.abs(x - EXTRACT_CENTER.x) <= EXTRACT_HALF.x && Math.abs(z - EXTRACT_CENTER.z) <= EXTRACT_HALF.z;
}

/** True if a circle at (x,z) with the given radius overlaps any blocking tile. */
export function collidesCircle(x: number, z: number, radius: number): boolean {
  const minCol = Math.floor((x - radius) / TILE);
  const maxCol = Math.floor((x + radius) / TILE);
  const minRow = Math.floor((z - radius) / TILE);
  const maxRow = Math.floor((z + radius) / TILE);
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      if (!isBlockingChar(charAt(col, row))) continue;
      const left = col * TILE;
      const top = row * TILE;
      const nx = Math.max(left, Math.min(x, left + TILE));
      const nz = Math.max(top, Math.min(z, top + TILE));
      const ddx = x - nx;
      const ddz = z - nz;
      if (ddx * ddx + ddz * ddz < radius * radius) return true;
    }
  }
  return false;
}

/**
 * Slide a circle by (dx,dz) against the office grid. Mutates pos and returns it.
 * Sub-steps keep fast sprinting from tunnelling through 2m walls.
 */
export function moveCircle(pos: Vec2, dx: number, dz: number, radius: number): Vec2 {
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(dist / (radius * 0.45)));
  const sx = dx / steps;
  const sz = dz / steps;
  for (let i = 0; i < steps; i++) {
    if (sx !== 0 && !collidesCircle(pos.x + sx, pos.z, radius)) pos.x += sx;
    if (sz !== 0 && !collidesCircle(pos.x, pos.z + sz, radius)) pos.z += sz;
  }
  return pos;
}

/**
 * Move a player like moveCircle, but agents without lobby access cannot cross the ID turnstile
 * from the entry lobby into the office floor. Used by both server simulation and client prediction.
 */
export function movePlayer(pos: Vec2, dx: number, dz: number, radius: number, lobbyAccess: boolean): Vec2 {
  const beforeZ = pos.z;
  moveCircle(pos, dx, dz, radius);
  if (!lobbyAccess) {
    const gateTop = LOBBY_GATE_Z + radius;
    const inLane = pos.x > LOBBY_GATE_X_MIN && pos.x < LOBBY_GATE_X_MAX;
    if (inLane && beforeZ >= LOBBY_GATE_Z && pos.z < gateTop) pos.z = gateTop;
  }
  return pos;
}

export interface TraceResult {
  /** A wall or tall cabinet was crossed before reaching the target. */
  hitWall: boolean;
  /** At least one low-cover tile was crossed before reaching the target. */
  hitLow: boolean;
  /** Distance from the origin to the first vision-blocking tile (or the target). */
  distance: number;
}

/** Grid DDA ray trace from (x0,z0) to (x1,z1). */
export function traceLine(x0: number, z0: number, x1: number, z1: number): TraceResult {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const total = Math.hypot(dx, dz);
  if (total < 1e-6) return { hitWall: false, hitLow: false, distance: 0 };

  let col = Math.floor(x0 / TILE);
  let row = Math.floor(z0 / TILE);
  const endCol = Math.floor(x1 / TILE);
  const endRow = Math.floor(z1 / TILE);
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
  const tDeltaX = stepX !== 0 ? Math.abs(TILE / dx) : Infinity;
  const tDeltaZ = stepZ !== 0 ? Math.abs(TILE / dz) : Infinity;
  let tMaxX = stepX > 0 ? ((col + 1) * TILE - x0) / dx : stepX < 0 ? (col * TILE - x0) / dx : Infinity;
  let tMaxZ = stepZ > 0 ? ((row + 1) * TILE - z0) / dz : stepZ < 0 ? (row * TILE - z0) / dz : Infinity;

  let hitLow = false;
  for (let i = 0; i < 256; i++) {
    let t: number;
    if (tMaxX < tMaxZ) {
      t = tMaxX;
      col += stepX;
      tMaxX += tDeltaX;
    } else {
      t = tMaxZ;
      row += stepZ;
      tMaxZ += tDeltaZ;
    }
    if (t >= 1 - 1e-9) break;
    const ch = charAt(col, row);
    if (blocksVisionChar(ch)) return { hitWall: true, hitLow, distance: total * Math.max(0, t) };
    if (isLowCoverChar(ch)) hitLow = true;
    if (col === endCol && row === endRow) break;
  }
  return { hitWall: false, hitLow, distance: total };
}

/** Distance a vision ray travels before hitting a wall or tall cabinet. */
export function rayCast(x0: number, z0: number, dirX: number, dirZ: number, maxDist: number): number {
  const len = Math.hypot(dirX, dirZ);
  if (len < 1e-9) return 0;
  const nx = dirX / len;
  const nz = dirZ / len;
  const res = traceLine(x0, z0, x0 + nx * maxDist, z0 + nz * maxDist);
  return res.hitWall ? res.distance : maxDist;
}

/** True if a straight walk between two world points never enters a blocking tile. */
export function hasClearWalk(x0: number, z0: number, x1: number, z1: number): boolean {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const total = Math.hypot(dx, dz);
  if (total < 1e-6) return true;
  let col = Math.floor(x0 / TILE);
  let row = Math.floor(z0 / TILE);
  const endCol = Math.floor(x1 / TILE);
  const endRow = Math.floor(z1 / TILE);
  if (isBlockingChar(charAt(col, row)) || isBlockingChar(charAt(endCol, endRow))) return false;
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
  const tDeltaX = stepX !== 0 ? Math.abs(TILE / dx) : Infinity;
  const tDeltaZ = stepZ !== 0 ? Math.abs(TILE / dz) : Infinity;
  let tMaxX = stepX > 0 ? ((col + 1) * TILE - x0) / dx : stepX < 0 ? (col * TILE - x0) / dx : Infinity;
  let tMaxZ = stepZ > 0 ? ((row + 1) * TILE - z0) / dz : stepZ < 0 ? (row * TILE - z0) / dz : Infinity;
  for (let i = 0; i < 256; i++) {
    if (col === endCol && row === endRow) return true;
    let t: number;
    if (tMaxX < tMaxZ) {
      t = tMaxX;
      col += stepX;
      tMaxX += tDeltaX;
    } else {
      t = tMaxZ;
      row += stepZ;
      tMaxZ += tDeltaZ;
    }
    if (t >= 1 + 1e-9) return true;
    if (isBlockingChar(charAt(col, row))) return false;
  }
  return false;
}

/**
 * A* over walkable tiles, returned as smoothed world-space points (excluding the start).
 * Returns [] when already at the goal, or null when no route exists.
 */
export function findPath(startX: number, startZ: number, goalCol: number, goalRow: number): Vec2[] | null {
  if (!isWalkableTile(goalCol, goalRow)) return null;
  const sc = Math.floor(startX / TILE);
  const sr = Math.floor(startZ / TILE);
  if (sc === goalCol && sr === goalRow) return [];

  const key = (c: number, r: number) => r * MAP_W + c;
  const startKey = key(sc, sr);
  const goalKey = key(goalCol, goalRow);
  const gScore = new Float64Array(MAP_W * MAP_H).fill(Infinity);
  const fScore = new Float64Array(MAP_W * MAP_H).fill(Infinity);
  const cameFrom = new Int32Array(MAP_W * MAP_H).fill(-1);
  const closed = new Uint8Array(MAP_W * MAP_H);

  const heuristic = (c: number, r: number) => {
    const ax = Math.abs(c - goalCol);
    const az = Math.abs(r - goalRow);
    return Math.max(ax, az) + (Math.SQRT2 - 1) * Math.min(ax, az);
  };

  // Small binary heap of [f, key]
  const heap: Array<[number, number]> = [];
  const push = (f: number, k: number) => {
    heap.push([f, k]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p]![0] <= heap[i]![0]) break;
      [heap[p], heap[i]] = [heap[i]!, heap[p]!];
      i = p;
    }
  };
  const pop = (): [number, number] | undefined => {
    if (heap.length === 0) return undefined;
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i]!, heap[m]!];
        i = m;
      }
    }
    return top;
  };

  gScore[startKey] = 0;
  fScore[startKey] = heuristic(sc, sr);
  push(fScore[startKey]!, startKey);
  const dirs: Array<[number, number, number]> = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
  ];

  let found = false;
  while (heap.length > 0) {
    const current = pop()!;
    const ck = current[1];
    if (closed[ck]) continue;
    closed[ck] = 1;
    if (ck === goalKey) {
      found = true;
      break;
    }
    const cc = ck % MAP_W;
    const cr = Math.floor(ck / MAP_W);
    for (const [dc, dr, cost] of dirs) {
      const nc = cc + dc;
      const nr = cr + dr;
      if (!isWalkableTile(nc, nr)) continue;
      if (dc !== 0 && dr !== 0) {
        // no cutting corners: both orthogonal neighbours must be open
        if (!isWalkableTile(cc + dc, cr) || !isWalkableTile(cc, cr + dr)) continue;
      }
      const nk = key(nc, nr);
      if (closed[nk]) continue;
      const tentative = gScore[ck]! + cost;
      if (tentative < gScore[nk]!) {
        cameFrom[nk] = ck;
        gScore[nk] = tentative;
        fScore[nk] = tentative + heuristic(nc, nr);
        push(fScore[nk]!, nk);
      }
    }
  }
  if (!found) return null;

  const cells: Array<[number, number]> = [];
  let cur = goalKey;
  while (cur !== startKey && cur !== -1) {
    cells.push([cur % MAP_W, Math.floor(cur / MAP_W)]);
    cur = cameFrom[cur]!;
  }
  cells.reverse();
  const raw: Vec2[] = [ { x: startX, z: startZ }, ...cells.map(([c, r]) => tileToWorld(c, r)) ];

  // String-pull: from each point, jump to the furthest point reachable in a straight walkable line.
  const out: Vec2[] = [];
  let idx = 0;
  while (idx < raw.length - 1) {
    let far = raw.length - 1;
    while (far > idx + 1 && !hasClearWalk(raw[idx]!.x, raw[idx]!.z, raw[far]!.x, raw[far]!.z)) far--;
    out.push(raw[far]!);
    idx = far;
  }
  return out;
}

/** Nearest walkable tile centre to a world point. Used for respawn/fallback positioning. */
export function nearestWalkableCenter(x: number, z: number): Vec2 {
  const start = worldToTile(x, z);
  for (let radius = 0; radius < 8; radius++) {
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        if (isWalkableTile(start.col + dc, start.row + dr)) {
          return tileToWorld(start.col + dc, start.row + dr);
        }
      }
    }
  }
  return { x: SPAWN_TILES[0]![0] * TILE + TILE / 2, z: SPAWN_TILES[0]![1] * TILE + TILE / 2 };
}
