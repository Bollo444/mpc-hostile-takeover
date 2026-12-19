import type { AreaId } from './map';

/** Selectable contracts. Each step up the board is harder, pays more, and allows fewer tries. */
export interface MissionDef {
  id: string;
  order: number;
  name: string;
  codename: string;
  difficulty: number;
  difficultyLabel: string;
  brief: string;
  /** Preferred target pool. Falls back to the full roster if every target here is taken. */
  targetArea: AreaId;
  mystery: boolean;
  clueCount: number;
  /** Catches allowed before security calls 911 and ends the mission. */
  tries: number;
  payoutScale: number;
  guardSightScale: number;
  guardChaseScale: number;
  accent: string;
}

export const MISSIONS: readonly MissionDef[] = [
  {
    id: 'badge-run',
    order: 1,
    name: 'Badge Run',
    codename: 'OPERATION INTERN',
    difficulty: 1,
    difficultyLabel: 'EASY',
    brief: 'A ground-floor mark with slow eyes on the door. Learn the badge kiosk, the turnstile, and the art of not getting caught.',
    targetArea: 'ground',
    mystery: false,
    clueCount: 0,
    tries: 4,
    payoutScale: 1,
    guardSightScale: 0.82,
    guardChaseScale: 0.9,
    accent: '#3dd6c6',
  },
  {
    id: 'paper-trail',
    order: 2,
    name: 'Paper Trail',
    codename: 'LEGAL & FINANCE',
    difficulty: 2,
    difficultyLabel: 'STANDARD',
    brief: 'The mark is hiding on Floor 2 and nobody will say their name. Read two cold-case clues, then close the file.',
    targetArea: 'floor2',
    mystery: true,
    clueCount: 2,
    tries: 3,
    payoutScale: 1.25,
    guardSightScale: 0.95,
    guardChaseScale: 1,
    accent: '#ffcc33',
  },
  {
    id: 'boardroom-coup',
    order: 3,
    name: 'Boardroom Coup',
    codename: 'EXECUTIVE & R&D',
    difficulty: 3,
    difficultyLabel: 'HARD',
    brief: 'An executive on Floor 3 has three clues trailing across the labs. Security is sharper and you only get three tries.',
    targetArea: 'floor3',
    mystery: true,
    clueCount: 3,
    tries: 3,
    payoutScale: 1.5,
    guardSightScale: 1.08,
    guardChaseScale: 1.06,
    accent: '#a78bfa',
  },
  {
    id: 'ghost-protocol',
    order: 4,
    name: 'Ghost Protocol',
    codename: 'CYBER & ROBOTICS',
    difficulty: 4,
    difficultyLabel: 'VERY HARD',
    brief: 'Climb to Floor 4 and track a target through the data center, robotics lab, and forensics wing. Two tries before 911.',
    targetArea: 'floor4',
    mystery: true,
    clueCount: 3,
    tries: 2,
    payoutScale: 2,
    guardSightScale: 1.22,
    guardChaseScale: 1.12,
    accent: '#ff8e72',
  },
  {
    id: 'skyfall',
    order: 5,
    name: 'Skyfall',
    codename: 'THE SKY VAULT',
    difficulty: 5,
    difficultyLabel: 'NIGHTMARE',
    brief: 'The top floor. Fast guards, long sight lines, a cold-case target, and one single try. One mistake and it is 911, jail, and a blown contract.',
    targetArea: 'floor5',
    mystery: true,
    clueCount: 3,
    tries: 1,
    payoutScale: 2.75,
    guardSightScale: 1.35,
    guardChaseScale: 1.2,
    accent: '#ff4058',
  },
];

export const DEFAULT_MISSION_ID = MISSIONS[0]!.id;

export function missionById(id: string | null | undefined): MissionDef | undefined {
  return MISSIONS.find((m) => m.id === id);
}

export function missionByOrder(order: number): MissionDef | undefined {
  return MISSIONS.find((m) => m.order === order);
}

export function nextMission(id: string): MissionDef | undefined {
  const current = missionById(id);
  if (!current) return MISSIONS[0];
  return missionByOrder(current.order + 1);
}
