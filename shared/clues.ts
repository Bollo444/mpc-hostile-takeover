import { TILE, tileToWorld } from './map';

/** In-world clue pickup locations for cold-case (unknown target) contracts. */
export interface ClueSpot {
  id: string;
  label: string;
  room: string;
  col: number;
  row: number;
  x: number;
  z: number;
}

const SPOT_DEFS: ReadonlyArray<{ id: string; label: string; room: string; col: number; row: number }> = [
  { id: 'coffee', label: 'Coffee-stained memo', room: 'Break Room', col: 4, row: 3 },
  { id: 'break2', label: 'Donut-box napkin', room: 'Break Room', col: 3, row: 8 },
  { id: 'server', label: 'Server-room printout', room: 'IT Room', col: 13, row: 3 },
  { id: 'exec', label: 'Crumpled exec memo', room: 'Executive Suite', col: 24, row: 3 },
  { id: 'exec2', label: 'Gold-plated business card', room: 'Executive Suite', col: 28, row: 2 },
  { id: 'corridor', label: 'Dropped sticky note', room: 'Main Corridor', col: 8, row: 8 },
  { id: 'pit', label: 'Water-cooler gossip', room: 'The Pit', col: 9, row: 13 },
  { id: 'pit2', label: 'Shredded performance review', room: 'The Pit', col: 5, row: 13 },
  { id: 'boardroom', label: 'Boardroom tablet', room: 'Boardroom', col: 21, row: 13 },
  { id: 'board2', label: 'Projector remote', room: 'Boardroom', col: 22, row: 13 },
  { id: 'records', label: 'Misfiled folder', room: 'Records Room', col: 8, row: 17 },
  { id: 'lobby', label: 'Visitor sign-in sheet', room: 'Lobby', col: 15, row: 18 },
  { id: 'security', label: 'CCTV still frame', room: 'Security Room', col: 25, row: 19 },
  { id: 'sec2', label: 'Locker-room tip', room: 'Security Room', col: 29, row: 17 },
];

export const CLUE_SPOTS: readonly ClueSpot[] = SPOT_DEFS.map((s) => {
  const p = tileToWorld(s.col, s.row);
  return { ...s, x: p.x, z: p.z };
});

/** Readable room name for a floor tile, used in witness clues and map labels. */
export function zoneNameAtTile(col: number, row: number): string {
  if (row <= 5) return col <= 9 ? 'Break Room' : col <= 19 ? 'IT Room' : 'Executive Suite';
  if (row <= 8) return 'Main Corridor';
  if (row <= 14) return col <= 17 ? 'The Pit' : 'Boardroom';
  if (row <= 20) return col <= 9 ? 'Records Room' : col <= 19 ? 'Lobby' : 'Security Room';
  return 'the office';
}

export function zoneNameAtWorld(x: number, z: number): string {
  return zoneNameAtTile(Math.floor(x / TILE), Math.floor(z / TILE));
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
