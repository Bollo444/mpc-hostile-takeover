import { TILE, zoneAtTile, type AreaId, type ZoneId } from './map';

/** In-world clue pickup locations for cold-case (unknown target) contracts. */
export interface ClueSpot {
  id: string;
  label: string;
  room: string;
  area: AreaId;
  col: number;
  row: number;
  x: number;
  z: number;
}

type SpotDef = { id: string; label: string; room: string; area: AreaId; col: number; row: number };

const GROUND_SPOTS: readonly SpotDef[] = [
  { id: 'coffee', label: 'Coffee-stained memo', room: 'Break Room', area: 'ground', col: 15, row: 18 },
  { id: 'break2', label: 'Donut-box napkin', room: 'Break Room', area: 'ground', col: 20, row: 16 },
  { id: 'server', label: 'Server-room printout', room: 'IT Room', area: 'ground', col: 28, row: 18 },
  { id: 'exec', label: 'Crumpled exec memo', room: 'Executive Suite', area: 'ground', col: 39, row: 14 },
  { id: 'exec2', label: 'Gold-plated business card', room: 'Executive Suite', area: 'ground', col: 48, row: 17 },
  { id: 'corridor', label: 'Dropped sticky note', room: 'Main Corridor', area: 'ground', col: 20, row: 21 },
  { id: 'pit', label: 'Water-cooler gossip', room: 'The Pit', area: 'ground', col: 17, row: 25 },
  { id: 'pit2', label: 'Shredded performance review', room: 'The Pit', area: 'ground', col: 21, row: 27 },
  { id: 'boardroom', label: 'Boardroom tablet', room: 'Boardroom', area: 'ground', col: 31, row: 27 },
  { id: 'board2', label: 'Projector remote', room: 'Boardroom', area: 'ground', col: 38, row: 24 },
  { id: 'records', label: 'Misfiled folder', room: 'Records Room', area: 'ground', col: 16, row: 30 },
  { id: 'lobby', label: 'Visitor sign-in sheet', room: 'Lobby', area: 'ground', col: 30, row: 34 },
  { id: 'security', label: 'CCTV still frame', room: 'Security Room', area: 'ground', col: 48, row: 30 },
  { id: 'sec2', label: 'Locker-room tip', room: 'Security Room', area: 'ground', col: 48, row: 33 },
];

const EXTERIOR_SPOTS: readonly SpotDef[] = [
  { id: 'foodtruck', label: 'Food-truck order slip', room: 'Front Plaza', area: 'ground', col: 49, row: 39 },
  { id: 'fountain', label: 'Coins and a receipt', room: 'Front Plaza Fountain', area: 'ground', col: 33, row: 40 },
  { id: 'picnic', label: 'Parking-lot drop', room: 'Front Parking', area: 'ground', col: 9, row: 40 },
  { id: 'loadingdock', label: 'Delivery manifest', room: 'Loading Dock', area: 'ground', col: 29, row: 8 },
  { id: 'backalley', label: 'Dumpster-dived envelope', room: 'Back Alley', area: 'ground', col: 43, row: 6 },
  { id: 'backgarden', label: 'Groundskeeper’s note', room: 'Back Garden', area: 'ground', col: 9, row: 7 },
  { id: 'backlane', label: 'Trucker’s dispatch slip', room: 'Back Alley', area: 'ground', col: 36, row: 4 },
];

const FLOOR2_SPOTS: readonly SpotDef[] = [
  { id: 'legal', label: 'Redlined contract', room: 'Legal Department', area: 'floor2', col: 3, row: 8 },
  { id: 'finance', label: 'Quarterly ledger', room: 'Finance', area: 'floor2', col: 19, row: 9 },
  { id: 'compliance', label: 'Audit binder', room: 'Compliance Office', area: 'floor2', col: 35, row: 7 },
  { id: 'f2hall', label: 'Hallway sticky note', room: 'Floor 2 Hallway', area: 'floor2', col: 20, row: 13 },
  { id: 'f2conf', label: 'Conference call transcript', room: 'Conference Room', area: 'floor2', col: 2, row: 16 },
  { id: 'f2lounge', label: 'Wellness-room brochure', room: 'Wellness Lounge', area: 'floor2', col: 6, row: 24 },
  { id: 'f2archive', label: 'Archive box label', room: 'Archive', area: 'floor2', col: 34, row: 24 },
];

const FLOOR3_SPOTS: readonly SpotDef[] = [
  { id: 'rnd', label: 'Prototype lab notes', room: 'R&D Lab', area: 'floor3', col: 6, row: 9 },
  { id: 'exec3', label: 'Executive calendar', room: 'Executive Suite', area: 'floor3', col: 15, row: 9 },
  { id: 'skyboard', label: 'Sky-boardroom napkin', room: 'Sky Boardroom', area: 'floor3', col: 34, row: 8 },
  { id: 'f3hall', label: 'Dropped keycard log', room: 'Floor 3 Hallway', area: 'floor3', col: 10, row: 12 },
  { id: 'studio', label: 'Design sprint sticky note', room: 'Innovation Studio', area: 'floor3', col: 5, row: 18 },
  { id: 'skylounge', label: 'Cocktail-napkin confession', room: 'Sky Lounge', area: 'floor3', col: 34, row: 18 },
  { id: 'vault', label: 'Vault sign-out sheet', room: 'Records Vault', area: 'floor3', col: 5, row: 24 },
  { id: 'f3break', label: 'Barista’s cup sleeve', room: 'Floor 3 Break Room', area: 'floor3', col: 37, row: 21 },
];

const FLOOR4_SPOTS: readonly SpotDef[] = [
  { id: 'datacenter', label: 'Server-rack log tape', room: 'Data Center', area: 'floor4', col: 4, row: 6 },
  { id: 'robotics', label: 'Robot-arm calibration sheet', room: 'Robotics Lab', area: 'floor4', col: 17, row: 5 },
  { id: 'forensics', label: 'Forensics evidence tag', room: 'Forensics Lab', area: 'floor4', col: 30, row: 7 },
  { id: 'vrrange', label: 'Testing-range scorecard', room: 'VR Testing Range', area: 'floor4', col: 5, row: 17 },
  { id: 'control', label: 'Control-room shift roster', room: 'Control Room', area: 'floor4', col: 16, row: 15 },
  { id: 'evidence', label: 'Evidence-locker sign-out slip', room: 'Evidence Locker', area: 'floor4', col: 4, row: 22 },
  { id: 'canteen', label: 'Night-shift meal receipt', room: 'Night-Shift Canteen', area: 'floor4', col: 32, row: 22 },
];

const FLOOR5_SPOTS: readonly SpotDef[] = [
  { id: 'chairman', label: 'Chairman’s engraved pen', room: 'Chairman’s Suite', area: 'floor5', col: 5, row: 6 },
  { id: 'skydeal', label: 'Mergers-and-acquisitions napkin', room: 'Sky Boardroom', area: 'floor5', col: 17, row: 6 },
  { id: 'skyvault', label: 'Vault audit ledger', room: 'Sky Vault', area: 'floor5', col: 28, row: 7 },
  { id: 'observation', label: 'Observatory guest log', room: 'Observatory', area: 'floor5', col: 18, row: 15 },
  { id: 'securityops', label: 'Security Ops radio transcript', room: 'Security Ops', area: 'floor5', col: 31, row: 17 },
  { id: 'archive5', label: 'Executive archive index card', room: 'Executive Archive', area: 'floor5', col: 5, row: 22 },
  { id: 'skykitchen', label: 'Sky Kitchen seating chart', room: 'Sky Kitchen', area: 'floor5', col: 33, row: 22 },
];

const SPOT_DEFS: readonly SpotDef[] = [...GROUND_SPOTS, ...EXTERIOR_SPOTS, ...FLOOR2_SPOTS, ...FLOOR3_SPOTS, ...FLOOR4_SPOTS, ...FLOOR5_SPOTS];

export const CLUE_SPOTS: readonly ClueSpot[] = SPOT_DEFS.map((s) => {
  const p = { x: (s.col + 0.5) * TILE, z: (s.row + 0.5) * TILE };
  return { ...s, x: p.x, z: p.z };
});

const ZONE_NAMES: Record<ZoneId, string> = {
  break: 'Break Room',
  server: 'IT Room',
  exec: 'Executive Suite',
  'north-corridor': 'Service Corridor',
  corridor: 'Main Corridor',
  pit: 'The Pit',
  boardroom: 'Boardroom',
  compliance: 'Compliance Office',
  records: 'Records Room',
  lobby: 'Lobby',
  security: 'Security Room',
  legal: 'Legal Department',
  finance: 'Finance',
  hallway: 'Hallway',
  conference: 'Conference Room',
  bullpen: 'Open Bullpen',
  marketing: 'Marketing',
  lounge: 'Wellness Lounge',
  foyer: 'Elevator Foyer',
  archive: 'Archive',
  rnd: 'R&D Lab',
  exec3: 'Executive Suite',
  skyboard: 'Sky Boardroom',
  studio: 'Innovation Studio',
  atrium: 'Atrium',
  skylounge: 'Sky Lounge',
  vault: 'Records Vault',
  break3: 'Break Room',
  parking: 'Front Parking',
  plaza: 'Front Plaza',
  street: 'Street',
  sidewalk: 'Sidewalk',
  loading: 'Loading Dock',
  garden: 'Back Garden',
  backalley: 'Back Alley',
  sidepath: 'Building Perimeter',
  grounds: 'Grounds',
};

/** Readable room name for a tile on a floor, used in witness clues, labels, and hints. */
const AREA_ZONE_NAMES: Partial<Record<AreaId, Partial<Record<ZoneId, string>>>> = {
  floor4: {
    server: 'Data Center',
    rnd: 'Robotics Lab',
    security: 'Forensics Lab',
    studio: 'VR Testing Range',
    boardroom: 'Control Room',
    archive: 'Evidence Locker',
    break3: 'Night-Shift Canteen',
    foyer: 'Floor 4 Elevator Foyer',
    hallway: 'Floor 4 Hallway',
  },
  floor5: {
    exec3: 'Chairman’s Suite',
    skyboard: 'Sky Boardroom',
    vault: 'Sky Vault',
    skylounge: 'Sky Lounge',
    atrium: 'Observatory',
    security: 'Security Ops',
    archive: 'Executive Archive',
    break3: 'Sky Kitchen',
    foyer: 'Floor 5 Elevator Foyer',
    hallway: 'Floor 5 Hallway',
  },
};

export function zoneNameAtTile(area: AreaId, col: number, row: number): string {
  const zone = zoneAtTile(area, col, row);
  const override = AREA_ZONE_NAMES[area]?.[zone];
  if (override) return override;
  if (zone === 'hallway') return area === 'floor3' ? 'Floor 3 Hallway' : 'Floor 2 Hallway';
  if (zone === 'foyer') return area === 'floor3' ? 'Floor 3 Elevator Foyer' : 'Floor 2 Elevator Foyer';
  if (zone === 'break' && area === 'ground') return 'Break Room';
  if (zone === 'exec' && area === 'ground') return 'Executive Suite';
  return ZONE_NAMES[zone];
}

export function zoneNameAtWorld(area: AreaId, x: number, z: number): string {
  return zoneNameAtTile(area, Math.floor(x / TILE), Math.floor(z / TILE));
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pick three distinct clue spots for a target contract. Deterministic for a given
 * target + contract number so reconnects/tests see the same trail.
 */
export function pickClueSpots(targetId: string, contractNumber: number, count = 3): ClueSpot[] {
  const rand = seededRandom(hashSeed(`${targetId}:${contractNumber}`));
  const pool = [...CLUE_SPOTS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, Math.min(count, pool.length));
}
