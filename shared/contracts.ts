/** Pure contract/economy rules shared by the server, tests, and client UI. */

export const MAX_PLAYERS = 8;
export const BASE_CONTRACT = 60_000;
export const GHOST_BONUS = 25_000;
export const SPEED_BONUS_MAX = 15_000;
export const SPEED_BONUS_PAR_SECONDS = 150;

export interface PayoutInput {
  ghost: boolean;
  elapsedSeconds: number;
}

export interface Payout {
  base: number;
  ghost: number;
  speed: number;
  total: number;
}

export function calculatePayout(input: PayoutInput): Payout {
  const base = BASE_CONTRACT;
  const ghost = input.ghost ? GHOST_BONUS : 0;
  const fastEnough = Math.max(0, 1 - Math.max(0, input.elapsedSeconds) / SPEED_BONUS_PAR_SECONDS);
  const speed = Math.round(SPEED_BONUS_MAX * Math.min(1, fastEnough));
  return { base, ghost, speed, total: base + ghost + speed };
}

export function formatMoney(amount: number): string {
  return '$' + Math.round(amount).toLocaleString('en-US');
}

export type GuardState = 'patrol' | 'suspicious' | 'chase';
export type ContractState = 'active' | 'exfil' | 'closed';
export type JailState = 'none' | 'lockup' | 'cell';
export type JailAction = 'duct' | 'key' | 'phone';
export type PhoneDir = 'up' | 'down' | 'left' | 'right';
export type PhoneHideStatus = 'none' | 'pending' | 'hidden' | 'seen';
export type TonyMood = 'calm' | 'suspicious' | 'watching' | 'shakedown';
export type TonyCheckKind = 'cell' | 'rattle' | 'key' | 'listen';

/** Basement holding cell tuning (milliseconds / percentages). */
export const JAIL = {
  lockupMs: 6500,
  keyWindowMs: 3200,
  ductMs: 4200,
  phoneMs: 3600,
  escapeGraceMs: 3200,
  keyEscapeMs: 1200,
  phonePatternLength: 3,
  guardCheckWindowMs: 2400,
  guardCheckCooldownMs: 1100,
  guardCheckThreshold: 28,
  guardCheckReduce: 24,
  guardCheckFailAdd: 34,
  guardShakedownMs: 2400,
  keySuspicionStart: 22,
} as const;

/** Suspicion (0-100) Big Tony gains per second while an escape attempt is running. */
export const TONY_ESCAPE_SUSPICION = {
  duct: 9.5,
  key: 14,
  phone: 11,
} as const;

/** Range (world units) for picking up a clue and for ID kiosk/gate interactions. */
export const CLUE_RANGE = 2.4;
export const CHECKPOINT_RANGE = 2.6;

/** Detection tuning. World units: one tile = 2m, agents are ~2m tall. */
export const DETECTION = {
  guardRadius: 0.36,
  playerRadius: 0.45,
  npcRadius: 0.3,
  playerWalkSpeed: 4.7,
  playerSprintSpeed: 6.5,
  playerCrouchSpeed: 2.6,
  guardPatrolSpeed: 2.9,
  guardChaseSpeed: 5.15,
  guardPatrolRange: 8.6,
  guardChaseRange: 11.2,
  guardHalfFovPatrol: 0.62, // radians (~71° total cone)
  guardHalfFovChase: 0.9,
  crouchVisibilityScale: 0.62,
  suspiciousThreshold: 0.28,
  chaseThreshold: 1,
  catchDistance: 1.25,
  loseSightSeconds: 2.3,
  investigateSeconds: 4.2,
  sprintNoiseRadius: 5.8,
  incidentNoiseRadius: 8.5,
  spawnGraceMs: 2600,
} as const;
