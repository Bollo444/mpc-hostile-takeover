/**
 * Synergy Dynamics HQ — three floors plus the surrounding grounds.
 * One character = one 2m x 2m tile.
 *
 * # wall / solid boundary                c tall cabinet / rack / dumpster / truck
 * d desk / parked car (low cover)        t table / picnic table (low cover)
 * s sofa / bench (low cover)             p plant / large tree (outdoor trees block vision)
 * h hedge (blocks movement + vision)     ~ pond (blocks movement)
 * . interior floor                       , grass
 * : pavement / road                      X extraction zone
 *
 * Low cover blocks movement, but a crouching agent behind it is hidden from guards.
 */
export const TILE = 2;

export type AreaId = 'ground' | 'floor2' | 'floor3' | 'floor4' | 'floor5';
export const AREA_IDS: readonly AreaId[] = ['ground', 'floor2', 'floor3', 'floor4', 'floor5'];

export const GROUND_ROWS: readonly string[] = [
  '################################################################',
  '#,,,,,,,,p,,,,,,,,,,,,p,,hhh,,,,,p,,,,,,,p,,,hhh,,,,,,,,,,,,,,,#',
  '#,,,,::::,,,,,,p,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,p,,,,::::,,,,#',
  '#,,,,::::::::::::::::::::::::::::::::::::::::::::::::::::::,,,,#',
  '#,,,,::::::dd::::::::::::::::::::::::::::::::::::::::::::::,,,,#',
  '#,,,,:::::::::::::::::::::::::::::::::::::ccc::::::::::::::,,,,#',
  '#,,,,::::::::::::::::::::::::::::::::::::::::::::::::cc::::,,,,#',
  '#,,,,::::::::ss::::::::::::::::::::::::::::::::::::::::::::,,,,#',
  '#,,,,::::,tt,s,,,,,,,,,,,,,,:::tt::::::,ccc,,,,,,,,,,,,::::,,,,#',
  '#,,,,::::,,,,,,,,,ss,,,,,,,cc::::::cc::,,,,,,,,,cc,,,,,::::,,,,#',
  '#,h,,::::,,###########################################,::::,,,,#',
  '#,h,,::::,,#p.......................................p#,::::,,,,#',
  '#,hp,::::,,#p.......................................p#,::::,p,,#',
  '#,,,,::::,,#####..#########..###########..############,::::,,,,#',
  '#,,,,::::p,#pcc....cc.#p.........#.p.................#p::::,,,,#',
  '#,,,,::::,,#..tttt..p.#.cc....cc.#..p......ddd...cc..#,::::,,,,#',
  '#,,,,::::,,#..tttt....#.cc....cc.#.p........d....cc..#,::::,,,,#',
  '#,,,,::::,,#...ssss...#.dd....dd.#...ssss........cc..#,::::,,,,#',
  '#,,,,::::,,#.........p#....p.p...#............p....p.#,::::,,,,#',
  '#,,,,::::,,#####..#########..###########..############,::::,,,,#',
  '#,,,,::::,,#p........................................#,::::,,,,#',
  '#,,,,::::,,#p........................................#,::::,,,,#',
  '#,,,,::::,,####..#################..##########..######,::::,,,,#',
  '#,,,,::::,,#p...............p#p.........p#pcc......cp#,::::,,,,#',
  '#,,p,::::,,#...dd..dd...dd...#.....p.....#.cc......c.#,::::,p,,#',
  '#,,,,::::,,#.................#..ttttttt..#...........#,::::,,,,#',
  '#,,,,::::,,#...dd..dd...dd...#..ttttttt..#..dd..dd...#,::::,,,,#',
  '#,,,,::::,,#p...............p#...........#...........#,::::,,,,#',
  '#,,,,::::,,#..ss..........ss.#p.........p#..dd..dd..p#,::::,,,,#',
  '#,,,,::::,,####..###########............######..######,::::,,,,#',
  '#,,,,::::,,#...........#p.................p#p........#,::::,,,,#',
  '#,,,,::::,,#.cc...cc...#...................#......cc.#,::::,,,,#',
  '#,,,,::::p,#.cc...cc.p.#...................#.ttt..cc.#p::::,,,,#',
  '#,,,,::::,,#.cc...cc...#...................#......cc.#,::::,,,,#',
  '#,,,,::::,,#p........p.#p.................p#p.......p#,::::,,,,#',
  '#,,,,::::,,####################....###################,::::,,,,#',
  '#,,p,::::,,,,,,,,,,,:::::::::::::::::::::::::::::,,,,,,::::,ph,#',
  '#,,,,::::::::::::::::::::::::::::::::::::::::::::::cccc::::,,h,#',
  '#,,,,::::::::::::::::::t::::::::::pp:::pppp:::t::::cccc::::,,h,#',
  '#,,,,::d::d::d::d:::::s:::::::::::~~ss:::::::::s::t::::::::,,,,#',
  '#,,,,:::::::::::::::::s:::::::::::~~ss:::::p:::s::t::::::::,,,,#',
  '#,,,,::::::::::::::::::t::::::::::pp::::p:p:::t::::::::::::,,,,#',
  '#,,,,::d::d::d::d::::::::::::::::::::::::::::::::::::::::::,,,,#',
  '#,,,,::::::::::::::::::::::::::::::::::::::::::::::::::::::,,,,#',
  '#,,,,::::::::::::::::p::::::::::::::::::::::p:::::::p::::::,,,,#',
  '#,,,,:d:::::::::::::::::::p:::::::::::p::::::::::::::::d:::,,,,#',
  '#,,,,::::::::::::::::::::::::::::::::::::::::::::::::::::::,,,,#',
  '################################################################',
];

export const FLOOR2_ROWS: readonly string[] = [
  '########################################',
  '#......................................#',
  '#.ccc....ccc.#.p........p.#............#',
  '#...........p#............#.cc......cc.#',
  '#............#..dd...dd...#.cc......cc.#',
  '#...tttttt...#..dd...dd...#.....dd.....#',
  '#p..tttttt...#.....p......#.....dd....p#',
  '#............#............#............#',
  '#...........p#..dd...dd...#.cc......cc.#',
  '#.cc...p..cc.#............#....d..d....#',
  '#............#.p........p.#p..........p#',
  '######..###########..###########..######',
  '#......................................#',
  '#......................................#',
  '######..###########..###########..######',
  '#p...........#...........p#p..........p#',
  '#..tttttttt..#pdd..p..dd..#..sss..dd...#',
  '#..tttttttt..#.dd.....dd..#..sss..dd...#',
  '#...........p#...........p#.........p.p#',
  '######..###########..###########..######',
  '#p..........#p............p#...........#',
  '#.....tt....#..............#.cc.....cc.#',
  '#..ss...ss..#..............#.cc.....cc.#',
  '#.ss........#..............#.cc.....cc.#',
  '#p.........p#p............p#p.........p#',
  '########################################',
];

export const FLOOR3_ROWS: readonly string[] = [
  '########################################',
  '#......................................#',
  '#............#c......p....#p..........p#',
  '#.cc.....cc..#..........c.#............#',
  '#.cc.....cc..#...ddd....c.#............#',
  '#............#....d.....c.#..tttttttt..#',
  '#p...dddd...p#............#..tttttttt..#',
  '#....dddd....#.ss........p#............#',
  '#.cc.....cc..#.ss.....dd..#.....pp.....#',
  '#............#........dd..#............#',
  '#...........p#p..........c#p..........p#',
  '######..###########..###########..######',
  '#......................................#',
  '#......................................#',
  '######..###########..###########..######',
  '#p..........p#..........s.#p..........p#',
  '#..dd..dd....#...pp..pp...#..sss.t.ss..#',
  '#..dd..dd....#...pp..pp...#..sss.t.ss..#',
  '#p........p..#.s..........#p..........p#',
  '######..###########..###########..######',
  '#p..........#p............p#..........p#',
  '#.cc....cc..#..............#.ccc.p.....#',
  '#.cc....cc..#..............#.ccc..ttt..#',
  '#.cc....cc..#..............#......ttt..#',
  '#..........p#............p#..t......p..#',
  '########################################',
];

export const FLOOR4_ROWS: readonly string[] = [
  '########################################',
  '#......................................#',
  '#..cccccc....#..p....p....#.cccc...p...#',
  '#..c......c..#............#.c........c.#',
  '#..c..dd..c..#..ddd...p...#............#',
  '#............#....d...d...#.cc..tttt...#',
  '#.p..dddd....#............#.cc..tttt...#',
  '#....dddd....#.ss.....p...#............#',
  '#.cc..dd..cc.#.ss.........#.pp.....pp..#',
  '#............#......dd....#.cc......cc.#',
  '#p..........p#p...p..p...p#p..........p#',
  '######..###########..###########..######',
  '#......................................#',
  '#......................................#',
  '######..###########..###########..######',
  '#p..........p#..........ss#p..........p#',
  '#..dd..dd....#..tttttt....#..cc..cc....#',
  '#..dd..dd....#..tttttt....#..cc..cc....#',
  '#p........p..#.s........p.#p........p..#',
  '######..###########..###########..######',
  '#p..........#p............p#p.........p#',
  '#.cc....cc..#..............#.ttt...cc..#',
  '#.cc....cc..#..............#.ttt...cc..#',
  '#.cc....cc..#..............#....dd.....#',
  '#..........p#p............p#.dd......p.#',
  '########################################',
];

export const FLOOR5_ROWS: readonly string[] = [
  '########################################',
  '#......................................#',
  '#.dd......dd.#..tttttt....#cccc...cc...#',
  '#.dd......dd.#..tttttt....#c..........c#',
  '#............#............#c...ss...c..#',
  '#.ss......ss.#.p........p.#.cccc..cc...#',
  '#.ss......ss.#............#............#',
  '#............#....pppp....#...tttttt...#',
  '#.cc......cc.#....pppp....#...tttttt...#',
  '#.cc......cc.#............#............#',
  '#p..........p#p..p....p..p#p..........p#',
  '######..###########..###########..######',
  '#......................................#',
  '#......................................#',
  '######..###########..###########..######',
  '#p..........p#..........ss#p..........p#',
  '#..dd..dd....#..tttt......#..cc..dd....#',
  '#..dd..dd....#..tttt......#..cc..dd....#',
  '#p........p..#.p........p.#p........p..#',
  '######..###########..###########..######',
  '#p..........#p............p#p.........p#',
  '#.cc....cc..#..............#.ccc...tt..#',
  '#.cc....cc..#..............#.ccc...tt..#',
  '#.cc....cc..#..............#.....ss....#',
  '#..........p#p............p#.ss......p.#',
  '########################################',
];

const GROUND_DEF = {
  id: 'ground' as const,
  name: 'Ground Floor',
  fullName: 'Ground Floor & Grounds',
  shortName: 'Ground',
  rows: GROUND_ROWS,
  cols: GROUND_ROWS[0]!.length,
  rowsCount: GROUND_ROWS.length,
  outdoor: true,
};
const FLOOR2_DEF = {
  id: 'floor2' as const,
  name: 'Floor 2',
  fullName: 'Floor 2 · Legal & Finance',
  shortName: 'Floor 2',
  rows: FLOOR2_ROWS,
  cols: FLOOR2_ROWS[0]!.length,
  rowsCount: FLOOR2_ROWS.length,
  outdoor: false,
};
const FLOOR3_DEF = {
  id: 'floor3' as const,
  name: 'Floor 3',
  fullName: 'Floor 3 · Executive & R&D',
  shortName: 'Floor 3',
  rows: FLOOR3_ROWS,
  cols: FLOOR3_ROWS[0]!.length,
  rowsCount: FLOOR3_ROWS.length,
  outdoor: false,
};
const FLOOR4_DEF = {
  id: 'floor4' as const,
  name: 'Floor 4',
  fullName: 'Floor 4 · Cyber & Robotics',
  shortName: 'Floor 4',
  rows: FLOOR4_ROWS,
  cols: FLOOR4_ROWS[0]!.length,
  rowsCount: FLOOR4_ROWS.length,
  outdoor: false,
};
const FLOOR5_DEF = {
  id: 'floor5' as const,
  name: 'Floor 5',
  fullName: 'Floor 5 · Sky Vault',
  shortName: 'Floor 5',
  rows: FLOOR5_ROWS,
  cols: FLOOR5_ROWS[0]!.length,
  rowsCount: FLOOR5_ROWS.length,
  outdoor: false,
};

export interface AreaDef {
  id: AreaId;
  name: string;
  fullName: string;
  shortName: string;
  rows: readonly string[];
  cols: number;
  rowsCount: number;
  outdoor: boolean;
}

export const AREAS: Record<AreaId, AreaDef> = {
  ground: GROUND_DEF,
  floor2: FLOOR2_DEF,
  floor3: FLOOR3_DEF,
  floor4: FLOOR4_DEF,
  floor5: FLOOR5_DEF,
};

/** Backwards-compatible aliases for the ground floor. */
export const MAP_W = GROUND_DEF.cols;
export const MAP_H = GROUND_DEF.rowsCount;
export const MAP_ROWS = GROUND_ROWS;
export const WORLD_W = MAP_W * TILE;
export const WORLD_H = MAP_H * TILE;

export function areaDef(area: AreaId): AreaDef {
  return AREAS[area] ?? AREAS.ground;
}

export function isAreaId(raw: unknown): raw is AreaId {
  return raw === 'ground' || raw === 'floor2' || raw === 'floor3' || raw === 'floor4' || raw === 'floor5';
}

/** Lobby spawn tiles (col, row), in join order. Agents arrive on the ground floor lobby. */
export const SPAWN_TILES: ReadonlyArray<readonly [number, number]> = [
  [28, 32],
  [36, 32],
  [29, 32],
  [37, 32],
  [28, 33],
  [36, 33],
  [29, 33],
  [37, 33],
];

/** Extraction elevator in the ground-floor lobby (east side). */
export const EXTRACT_CENTER = { x: 79, z: 65 };
export const EXTRACT_HALF = { x: 3.05, z: 1.8 };

/** Security checkpoint: turnstiles span the lobby width at z = LOBBY_GATE_Z. */
export const LOBBY_GATE_Z = 60;
export const LOBBY_GATE_X_MIN = 56;
export const LOBBY_GATE_X_MAX = 80;
/** Badge printer kiosk in the entry lobby (reachable from the first spawn tile). */
export const KIOSK_POS = { x: 55, z: 65 };
/** Turnstile badge reader. */
export const GATE_POS = { x: 63.6, z: 59.95 };
/** Where an escaped agent pops back onto the ground floor (main corridor). */
export const ESCAPE_POINT = { x: 67, z: 43 };
/** Walkable front entrance gap in the lobby south wall (leads to the front plaza). */
export const FRONT_DOOR = { x: 66, z: 71, outsideZ: 73.5 };
/** Decorative locked staff door on the back of the building. */
export const BACK_DOOR = { x: 66, z: 20 };

export type BreachEntryId = 'west-window' | 'east-window' | 'north-vent';

export interface BreachEntry {
  id: BreachEntryId;
  name: string;
  label: string;
  /** Exterior approach point; the agent stands here to climb or crawl in. */
  approach: Vec2;
  /** Interior landing point for a window breach. */
  landing: Vec2;
  landingYaw: number;
  /** Interior landing area used by a vent; each breach picks a floor and safe landing point deterministically. */
  vent?: boolean;
}

/**
 * Unofficial ways into Synergy Dynamics HQ from the grounds. The badge checkpoint stays the
 * front door, but wandering the perimeter reveals two loose windows and a service vent.
 */
export const BREACH_ENTRIES: readonly BreachEntry[] = [
  {
    id: 'west-window',
    name: 'Loose Window',
    label: 'Loose Window · West Gym',
    approach: { x: 21.0, z: 29.0 },
    landing: { x: 24.6, z: 30.6 },
    landingYaw: Math.PI,
  },
  {
    id: 'east-window',
    name: 'Loose Window',
    label: 'Loose Window · East Loading Bay',
    approach: { x: 109.0, z: 32.6 },
    landing: { x: 86.6, z: 28.6 },
    landingYaw: Math.PI / 2,
  },
  {
    id: 'north-vent',
    name: 'Service Vent',
    label: 'Service Vent · North Service Lane',
    approach: { x: 68.0, z: 19.0 },
    landing: { x: 0, z: 0 },
    landingYaw: 0,
    vent: true,
  },
];

export const BREACH_RANGE = 2.6;

/** Safe, walkable interior landings for the exterior vent. */
export const VENT_LANDINGS: ReadonlyArray<{ area: AreaId; x: number; z: number; label: string }> = [
  { area: 'ground', x: 27.0, z: 23.0, label: 'Ground Floor · Lobby' },
  { area: 'floor2', x: 9.0, z: 3.0, label: 'Floor 2 · Legal & Finance' },
  { area: 'floor3', x: 11.0, z: 3.0, label: 'Floor 3 · Executive & R&D' },
  { area: 'floor4', x: 13.0, z: 3.0, label: 'Floor 4 · Cyber & Robotics' },
  { area: 'floor5', x: 7.0, z: 3.0, label: 'Floor 5 · Sky Vault' },
];

function hashBreach(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic vent landing for an agent's breach attempt: the same agent gets a random-feeling floor. */
export function ventLandingFor(playerId: string, attempt = 0): { area: AreaId; x: number; z: number; label: string } {
  const seed = hashBreach(`${playerId}:${attempt}:vent`);
  return VENT_LANDINGS[seed % VENT_LANDINGS.length]!;
}

/** Nearest exterior breach point within reach on the ground floor. */
export function breachEntryNear(area: AreaId, x: number, z: number, range = BREACH_RANGE): BreachEntry | null {
  if (area !== 'ground') return null;
  // Breach fixtures are exterior-only: standing through the wall inside the building must not trigger them.
  if (!isExteriorCell('ground', Math.floor(x / TILE), Math.floor(z / TILE))) return null;
  let best: BreachEntry | null = null;
  let bestD = range;
  for (const entry of BREACH_ENTRIES) {
    const d = Math.hypot(entry.approach.x - x, entry.approach.z - z);
    if (d <= bestD) {
      bestD = d;
      best = entry;
    }
  }
  return best;
}

export interface TravelPoint {
  id: string;
  area: AreaId;
  /** Action label shown near the elevator. */
  label: string;
  /** Short destination label (also used on the 3D elevator header). */
  destLabel: string;
  x: number;
  z: number;
  destArea: AreaId;
  destX: number;
  destZ: number;
  destYaw: number;
}

export const TRAVEL_RANGE = 2.6;

/**
 * Elevator doors. Two doors sit side by side on each floor: the lobby bank opens onto both
 * upper floors, and each upper foyer can ride down to the lobby or across to the other floor.
 */
export const TRAVEL_POINTS: readonly TravelPoint[] = [
  {
    id: 'ground_to_floor2',
    area: 'ground',
    label: 'Elevator to Floor 2',
    destLabel: 'FLOOR 2',
    x: 51,
    z: 61.15,
    destArea: 'floor2',
    destX: 33,
    destZ: 45,
    destYaw: Math.PI,
  },
  {
    id: 'ground_to_floor3',
    area: 'ground',
    label: 'Elevator to Floor 3',
    destLabel: 'FLOOR 3',
    x: 51,
    z: 63.9,
    destArea: 'floor3',
    destX: 33,
    destZ: 45,
    destYaw: Math.PI,
  },
  {
    id: 'ground_to_floor4',
    area: 'ground',
    label: 'Elevator to Floor 4',
    destLabel: 'FLOOR 4',
    x: 51,
    z: 66.65,
    destArea: 'floor4',
    destX: 33,
    destZ: 45,
    destYaw: Math.PI,
  },
  {
    id: 'ground_to_floor5',
    area: 'ground',
    label: 'Elevator to Floor 5',
    destLabel: 'FLOOR 5',
    x: 51,
    z: 69.4,
    destArea: 'floor5',
    destX: 33,
    destZ: 45,
    destYaw: Math.PI,
  },
  {
    id: 'floor2_to_ground',
    area: 'floor2',
    label: 'Elevator to Ground Lobby',
    destLabel: 'LOBBY',
    x: 33,
    z: 47,
    destArea: 'ground',
    destX: 53,
    destZ: 61.15,
    destYaw: 0,
  },
  {
    id: 'floor2_to_floor3',
    area: 'floor2',
    label: 'Elevator to Floor 3',
    destLabel: 'FLOOR 3',
    x: 47,
    z: 47,
    destArea: 'floor3',
    destX: 47,
    destZ: 45,
    destYaw: Math.PI,
  },
  {
    id: 'floor2_to_floor4',
    area: 'floor2',
    label: 'Elevator to Floor 4',
    destLabel: 'FLOOR 4',
    x: 28.5,
    z: 47,
    destArea: 'floor4',
    destX: 47,
    destZ: 45,
    destYaw: Math.PI,
  },
  {
    id: 'floor2_to_floor5',
    area: 'floor2',
    label: 'Elevator to Floor 5',
    destLabel: 'FLOOR 5',
    x: 40,
    z: 47,
    destArea: 'floor5',
    destX: 47,
    destZ: 45,
    destYaw: Math.PI,
  },
  {
    id: 'floor3_to_ground',
    area: 'floor3',
    label: 'Elevator to Ground Lobby',
    destLabel: 'LOBBY',
    x: 33,
    z: 47,
    destArea: 'ground',
    destX: 53,
    destZ: 63.9,
    destYaw: 0,
  },
  {
    id: 'floor3_to_floor2',
    area: 'floor3',
    label: 'Elevator to Floor 2',
    destLabel: 'FLOOR 2',
    x: 47,
    z: 47,
    destArea: 'floor2',
    destX: 47,
    destZ: 45,
    destYaw: Math.PI,
  },
  {
    id: 'floor3_to_floor4',
    area: 'floor3',
    label: 'Elevator to Floor 4',
    destLabel: 'FLOOR 4',
    x: 40,
    z: 47,
    destArea: 'floor4',
    destX: 40,
    destZ: 45,
    destYaw: Math.PI,
  },
  {
    id: 'floor3_to_floor5',
    area: 'floor3',
    label: 'Elevator to Floor 5',
    destLabel: 'FLOOR 5',
    x: 28.5,
    z: 47,
    destArea: 'floor5',
    destX: 40,
    destZ: 45,
    destYaw: Math.PI,
  },
  {
    id: 'floor4_to_ground',
    area: 'floor4',
    label: 'Elevator to Ground Lobby',
    destLabel: 'LOBBY',
    x: 33,
    z: 47,
    destArea: 'ground',
    destX: 53,
    destZ: 66.65,
    destYaw: 0,
  },
  {
    id: 'floor4_to_floor2',
    area: 'floor4',
    label: 'Elevator to Floor 2',
    destLabel: 'FLOOR 2',
    x: 47,
    z: 47,
    destArea: 'floor2',
    destX: 28.5,
    destZ: 45,
    destYaw: Math.PI,
  },
  {
    id: 'floor4_to_floor3',
    area: 'floor4',
    label: 'Elevator to Floor 3',
    destLabel: 'FLOOR 3',
    x: 40,
    z: 47,
    destArea: 'floor3',
    destX: 40,
    destZ: 45,
    destYaw: Math.PI,
  },
  {
    id: 'floor4_to_floor5',
    area: 'floor4',
    label: 'Elevator to Floor 5',
    destLabel: 'FLOOR 5',
    x: 28.5,
    z: 47,
    destArea: 'floor5',
    destX: 28.5,
    destZ: 45,
    destYaw: Math.PI,
  },
  {
    id: 'floor5_to_ground',
    area: 'floor5',
    label: 'Elevator to Ground Lobby',
    destLabel: 'LOBBY',
    x: 33,
    z: 47,
    destArea: 'ground',
    destX: 53,
    destZ: 69.4,
    destYaw: 0,
  },
  {
    id: 'floor5_to_floor2',
    area: 'floor5',
    label: 'Elevator to Floor 2',
    destLabel: 'FLOOR 2',
    x: 47,
    z: 47,
    destArea: 'floor2',
    destX: 40,
    destZ: 45,
    destYaw: Math.PI,
  },
  {
    id: 'floor5_to_floor3',
    area: 'floor5',
    label: 'Elevator to Floor 3',
    destLabel: 'FLOOR 3',
    x: 40,
    z: 47,
    destArea: 'floor3',
    destX: 28.5,
    destZ: 45,
    destYaw: Math.PI,
  },
  {
    id: 'floor5_to_floor4',
    area: 'floor5',
    label: 'Elevator to Floor 4',
    destLabel: 'FLOOR 4',
    x: 28.5,
    z: 47,
    destArea: 'floor4',
    destX: 28.5,
    destZ: 45,
    destYaw: Math.PI,
  },
];

export function travelPointsIn(area: AreaId): TravelPoint[] {
  return TRAVEL_POINTS.filter((t) => t.area === area);
}

/** Nearest elevator interaction point within range on the given floor, if any. */
export function travelPointNear(area: AreaId, x: number, z: number, range = TRAVEL_RANGE): TravelPoint | null {
  let best: TravelPoint | null = null;
  let bestD = range;
  for (const tp of TRAVEL_POINTS) {
    if (tp.area !== area) continue;
    const d = Math.hypot(tp.x - x, tp.z - z);
    if (d <= bestD) {
      bestD = d;
      best = tp;
    }
  }
  return best;
}

export type Vec2 = { x: number; z: number };

export function charAt(col: number, row: number, area: AreaId = 'ground'): string {
  const def = areaDef(area);
  if (col < 0 || row < 0 || col >= def.cols || row >= def.rowsCount) return '#';
  return def.rows[row]![col]!;
}

export function charAtWorld(x: number, z: number, area: AreaId = 'ground'): string {
  return charAt(Math.floor(x / TILE), Math.floor(z / TILE), area);
}

export function tileToWorld(col: number, row: number): Vec2 {
  return { x: (col + 0.5) * TILE, z: (row + 0.5) * TILE };
}

export function worldToTile(x: number, z: number): { col: number; row: number } {
  return { col: Math.floor(x / TILE), row: Math.floor(z / TILE) };
}

/** True for tiles outside the ground-floor building shell (grounds, yard, plaza, street). */
export function isExteriorCell(area: AreaId, col: number, row: number): boolean {
  if (area !== 'ground') return false;
  return col <= 10 || col >= 54 || row <= 9 || row >= 36;
}

/** Blocks walking (walls + all furniture + hedges + water). */
export function isBlockingChar(ch: string): boolean {
  return ch === '#' || ch === 'c' || ch === 'd' || ch === 't' || ch === 's' || ch === 'p' || ch === 'h' || ch === '~';
}

/** Blocks line of sight even when standing (walls + tall furniture + hedges). */
export function blocksVisionChar(ch: string): boolean {
  return ch === '#' || ch === 'c' || ch === 'h';
}

/** Vision blocking on a specific tile: outdoor trees are tall enough to hide behind when standing. */
export function blocksVisionAt(area: AreaId, col: number, row: number): boolean {
  const ch = charAt(col, row, area);
  if (blocksVisionChar(ch)) return true;
  return ch === 'p' && isExteriorCell(area, col, row);
}

/** Tiles that should pull the third-person camera in (walls, racks, hedges, outdoor trees). */
export function blocksCameraAt(area: AreaId, col: number, row: number): boolean {
  return blocksVisionAt(area, col, row);
}

export function isLowCoverChar(ch: string): boolean {
  return ch === 'd' || ch === 't' || ch === 's' || ch === 'p';
}

export function isWalkableTile(col: number, row: number, area: AreaId = 'ground'): boolean {
  return !isBlockingChar(charAt(col, row, area));
}

export function inExtractionZone(x: number, z: number, area: AreaId = 'ground'): boolean {
  return (
    area === 'ground' &&
    Math.abs(x - EXTRACT_CENTER.x) <= EXTRACT_HALF.x &&
    Math.abs(z - EXTRACT_CENTER.z) <= EXTRACT_HALF.z
  );
}

/** True if a circle at (x,z) with the given radius overlaps any blocking tile. */
export function collidesCircle(x: number, z: number, radius: number, area: AreaId = 'ground'): boolean {
  const minCol = Math.floor((x - radius) / TILE);
  const maxCol = Math.floor((x + radius) / TILE);
  const minRow = Math.floor((z - radius) / TILE);
  const maxRow = Math.floor((z + radius) / TILE);
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      if (!isBlockingChar(charAt(col, row, area))) continue;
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
 * Slide a circle by (dx,dz) against an area's grid. Mutates pos and returns it.
 * Sub-steps keep fast sprinting from tunnelling through 2m walls.
 */
export function moveCircle(pos: Vec2, dx: number, dz: number, radius: number, area: AreaId = 'ground'): Vec2 {
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(dist / (radius * 0.45)));
  const sx = dx / steps;
  const sz = dz / steps;
  for (let i = 0; i < steps; i++) {
    if (sx !== 0 && !collidesCircle(pos.x + sx, pos.z, radius, area)) pos.x += sx;
    if (sz !== 0 && !collidesCircle(pos.x, pos.z + sz, radius, area)) pos.z += sz;
  }
  return pos;
}

/**
 * Move a player like moveCircle, but agents without lobby access cannot cross the ID turnstile
 * in the ground-floor lobby. Used by both server simulation and client prediction.
 */
export function movePlayer(
  pos: Vec2,
  dx: number,
  dz: number,
  radius: number,
  lobbyAccess: boolean,
  area: AreaId = 'ground',
): Vec2 {
  const beforeZ = pos.z;
  moveCircle(pos, dx, dz, radius, area);
  if (!lobbyAccess && area === 'ground') {
    const gateTop = LOBBY_GATE_Z + radius;
    const inLane = pos.x > LOBBY_GATE_X_MIN && pos.x < LOBBY_GATE_X_MAX;
    if (inLane && beforeZ >= LOBBY_GATE_Z && pos.z < gateTop) pos.z = gateTop;
  }
  return pos;
}

export interface TraceResult {
  /** A wall, tall cabinet, hedge, or outdoor tree was crossed before reaching the target. */
  hitWall: boolean;
  /** At least one low-cover tile was crossed before reaching the target. */
  hitLow: boolean;
  /** Distance from the origin to the first vision-blocking tile (or the target). */
  distance: number;
}

/** Grid DDA ray trace from (x0,z0) to (x1,z1) on an area. */
export function traceLine(x0: number, z0: number, x1: number, z1: number, area: AreaId = 'ground'): TraceResult {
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
    const ch = charAt(col, row, area);
    if (blocksVisionAt(area, col, row)) return { hitWall: true, hitLow, distance: total * Math.max(0, t) };
    if (isLowCoverChar(ch)) hitLow = true;
    if (col === endCol && row === endRow) break;
  }
  return { hitWall: false, hitLow, distance: total };
}

/** Distance a vision ray travels before hitting a wall or tall cover. */
export function rayCast(x0: number, z0: number, dirX: number, dirZ: number, maxDist: number, area: AreaId = 'ground'): number {
  const len = Math.hypot(dirX, dirZ);
  if (len < 1e-9) return 0;
  const nx = dirX / len;
  const nz = dirZ / len;
  const res = traceLine(x0, z0, x0 + nx * maxDist, z0 + nz * maxDist, area);
  return res.hitWall ? res.distance : maxDist;
}

/** True if a straight walk between two world points never enters a blocking tile. */
export function hasClearWalk(x0: number, z0: number, x1: number, z1: number, area: AreaId = 'ground'): boolean {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const total = Math.hypot(dx, dz);
  if (total < 1e-6) return true;
  let col = Math.floor(x0 / TILE);
  let row = Math.floor(z0 / TILE);
  const endCol = Math.floor(x1 / TILE);
  const endRow = Math.floor(z1 / TILE);
  if (isBlockingChar(charAt(col, row, area)) || isBlockingChar(charAt(endCol, endRow, area))) return false;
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
    if (isBlockingChar(charAt(col, row, area))) return false;
  }
  return false;
}

/**
 * A* over walkable tiles in one area, returned as smoothed world-space points (excluding the start).
 * Returns [] when already at the goal, or null when no route exists.
 */
export function findPath(
  startX: number,
  startZ: number,
  goalCol: number,
  goalRow: number,
  area: AreaId = 'ground',
): Vec2[] | null {
  const def = areaDef(area);
  if (!isWalkableTile(goalCol, goalRow, area)) return null;
  const sc = Math.floor(startX / TILE);
  const sr = Math.floor(startZ / TILE);
  if (sc === goalCol && sr === goalRow) return [];

  const W = def.cols;
  const H = def.rowsCount;
  const key = (c: number, r: number) => r * W + c;
  const startKey = key(sc, sr);
  const goalKey = key(goalCol, goalRow);
  const gScore = new Float64Array(W * H).fill(Infinity);
  const fScore = new Float64Array(W * H).fill(Infinity);
  const cameFrom = new Int32Array(W * H).fill(-1);
  const closed = new Uint8Array(W * H);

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
    const cc = ck % W;
    const cr = Math.floor(ck / W);
    for (const [dc, dr, cost] of dirs) {
      const nc = cc + dc;
      const nr = cr + dr;
      if (!isWalkableTile(nc, nr, area)) continue;
      if (dc !== 0 && dr !== 0) {
        // no cutting corners: both orthogonal neighbours must be open
        if (!isWalkableTile(cc + dc, cr, area) || !isWalkableTile(cc, cr + dr, area)) continue;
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
    cells.push([cur % W, Math.floor(cur / W)]);
    cur = cameFrom[cur]!;
  }
  cells.reverse();
  const raw: Vec2[] = [{ x: startX, z: startZ }, ...cells.map(([c, r]) => tileToWorld(c, r))];

  // String-pull: from each point, jump to the furthest point reachable in a straight walkable line.
  const out: Vec2[] = [];
  let idx = 0;
  while (idx < raw.length - 1) {
    let far = raw.length - 1;
    while (far > idx + 1 && !hasClearWalk(raw[idx]!.x, raw[idx]!.z, raw[far]!.x, raw[far]!.z, area)) far--;
    out.push(raw[far]!);
    idx = far;
  }
  return out;
}

/** Nearest walkable tile centre to a world point. Used for respawn/fallback positioning. */
export function nearestWalkableCenter(x: number, z: number, area: AreaId = 'ground'): Vec2 {
  const start = worldToTile(x, z);
  for (let radius = 0; radius < 8; radius++) {
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        if (isWalkableTile(start.col + dc, start.row + dr, area)) {
          return tileToWorld(start.col + dc, start.row + dr);
        }
      }
    }
  }
  return { x: SPAWN_TILES[0]![0] * TILE + TILE / 2, z: SPAWN_TILES[0]![1] * TILE + TILE / 2 };
}

export type ZoneId =
  | 'break'
  | 'server'
  | 'exec'
  | 'north-corridor'
  | 'corridor'
  | 'pit'
  | 'boardroom'
  | 'compliance'
  | 'records'
  | 'lobby'
  | 'security'
  | 'legal'
  | 'finance'
  | 'hallway'
  | 'conference'
  | 'bullpen'
  | 'marketing'
  | 'lounge'
  | 'foyer'
  | 'archive'
  | 'rnd'
  | 'exec3'
  | 'skyboard'
  | 'studio'
  | 'atrium'
  | 'skylounge'
  | 'vault'
  | 'break3'
  | 'parking'
  | 'plaza'
  | 'street'
  | 'sidewalk'
  | 'loading'
  | 'garden'
  | 'backalley'
  | 'sidepath'
  | 'grounds';

/** Named zone for a tile, used by the renderer, minimap, clue text, and objective hints. */
export function zoneAtTile(area: AreaId, col: number, row: number): ZoneId {
  if (area === 'floor2') {
    if (row <= 10) return col <= 12 ? 'legal' : col <= 25 ? 'finance' : 'compliance';
    if (row <= 14) return 'hallway';
    if (row <= 18) return col <= 12 ? 'conference' : col <= 25 ? 'bullpen' : 'marketing';
    if (col <= 11) return 'lounge';
    if (col <= 26) return 'foyer';
    return 'archive';
  }
  if (area === 'floor3') {
    if (row <= 10) return col <= 12 ? 'rnd' : col <= 25 ? 'exec3' : 'skyboard';
    if (row <= 14) return 'hallway';
    if (row <= 18) return col <= 12 ? 'studio' : col <= 25 ? 'atrium' : 'skylounge';
    if (col <= 11) return 'vault';
    if (col <= 26) return 'foyer';
    return 'break3';
  }
  if (area === 'floor4') {
    if (row <= 10) return col <= 12 ? 'server' : col <= 25 ? 'rnd' : 'security';
    if (row <= 14) return 'hallway';
    if (row <= 18) return col <= 12 ? 'studio' : col <= 25 ? 'boardroom' : 'server';
    if (col <= 11) return 'archive';
    if (col <= 26) return 'foyer';
    return 'break3';
  }
  if (area === 'floor5') {
    if (row <= 10) return col <= 12 ? 'exec3' : col <= 25 ? 'skyboard' : 'vault';
    if (row <= 14) return 'hallway';
    if (row <= 18) return col <= 12 ? 'skylounge' : col <= 25 ? 'atrium' : 'security';
    if (col <= 11) return 'archive';
    if (col <= 26) return 'foyer';
    return 'break3';
  }
  // Ground floor exterior
  if (isExteriorCell(area, col, row)) {
    if (row >= 45) return 'street';
    if (row === 44) return 'sidewalk';
    if (row >= 36) {
      if (col <= 19) return 'parking';
      return 'plaza';
    }
    if (row <= 9) {
      if (col >= 27 && col <= 41 && row >= 8) return 'loading';
      if (col <= 20) return 'garden';
      if (col >= 42) return 'backalley';
      return 'garden';
    }
    return 'sidepath';
  }
  // Ground floor interior
  if (row <= 12) return 'north-corridor';
  if (row <= 19) return col <= 21 ? 'break' : col <= 32 ? 'server' : 'exec';
  if (row <= 22) return row === 22 && col >= 12 && (col <= 16 || (col >= 34 && col <= 35) || (col >= 46 && col <= 47))
    ? col <= 16
      ? 'pit'
      : col <= 35
        ? 'boardroom'
        : 'compliance'
    : 'corridor';
  if (row <= 29) {
    if (row === 29) {
      if (col <= 22) return 'records';
      if (col <= 42) return 'lobby';
      return 'security';
    }
    return col <= 28 ? 'pit' : col <= 40 ? 'boardroom' : 'compliance';
  }
  if (row <= 34) return col <= 22 ? 'records' : col <= 42 ? 'lobby' : 'security';
  return 'lobby';
}
