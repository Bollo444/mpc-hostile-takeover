import type {
  ContractState,
  GuardState,
  JailAction,
  JailState,
  Payout,
  PhoneDir,
  PhoneHideStatus,
  TonyCheckKind,
  TonyMood,
} from './contracts';
import type { AreaId } from './map';

export interface ClientInput {
  dx: number;
  dz: number;
  crouch: boolean;
  sprint: boolean;
}

export type ActionKind =
  | 'interact'
  | 'stash_phone'
  | 'grab_key'
  | 'phone_step'
  | 'act_natural'
  | 'escape_duct'
  | 'escape_key'
  | 'escape_phone';

export type ClientMessage =
  | { type: 'join'; name: string; room: string; agentId?: string }
  | { type: 'input'; input: ClientInput }
  | { type: 'action'; kind: ActionKind; direction?: PhoneDir }
  | { type: 'next_contract' };

export interface PlayerSnapshot {
  id: string;
  name: string;
  agentId: string;
  color: string;
  area: AreaId;
  x: number;
  z: number;
  yaw: number;
  crouch: boolean;
  sprint: boolean;
  moving: boolean;
  jailed: boolean;
  contractState: ContractState;
  isBot?: boolean;
}

export interface NpcSnapshot {
  id: string;
  area: AreaId;
  x: number;
  z: number;
  yaw: number;
  moving: boolean;
  alive: boolean;
}

export interface GuardSnapshot {
  id: string;
  area: AreaId;
  x: number;
  z: number;
  yaw: number;
  state: GuardState;
}

export interface ClueSnapshot {
  id: string;
  area: AreaId;
  label: string;
  room: string;
  x: number;
  z: number;
  collected: boolean;
  /** Revealed only after the agent picks the clue up. */
  text: string | null;
}

export interface ContractSnapshot {
  state: ContractState;
  /** Null while a mystery target is still unidentified. */
  targetId: string | null;
  ghost: boolean;
  elapsedSeconds: number;
  mystery: boolean;
  clues: ClueSnapshot[];
  cluesFound: number;
  cluesTotal: number;
}

export interface JailPrivateState {
  phase: JailState;
  cellId: string;
  lockupMs: number;
  keyWindowMs: number;
  hasKey: boolean;
  keyTried: boolean;
  canGrabKey: boolean;
  /* Escort phone-hide minigame */
  phonePattern: PhoneDir[];
  phoneStep: number;
  phoneHideStatus: PhoneHideStatus;
  phoneTaken: boolean;
  /* Big Tony's suspicion and reaction checks */
  suspicion: number;
  guardMood: TonyMood;
  checkActive: boolean;
  checkKind: TonyCheckKind | null;
  checkMs: number;
  checkSeq: number;
  shakedownMs: number;
  canActNatural: boolean;
  action: JailAction | null;
  actionMs: number;
  actionProgress: number;
  canUseKey: boolean;
  canUsePhone: boolean;
}

export interface PrivateState {
  area: AreaId;
  cash: number;
  heat: number;
  chased: boolean;
  graceMs: number;
  agentId: string;
  /** Player has printed their contractor badge at the lobby kiosk. */
  hasId: boolean;
  /** Player has scanned their badge and may pass the lobby turnstile. */
  lobbyAccess: boolean;
  /** Burner phone hidden on the body during lockup, available in the cell. */
  phoneStashed: boolean;
  phoneUsed: boolean;
  /** Big Tony saw the hiding attempt (or booked you without the pattern) and took the burner. */
  phoneTaken: boolean;
  jail: JailPrivateState;
  contract: ContractSnapshot;
  notice: string | null;
  noticeSeq: number;
  result: (Payout & { targetName: string; timeSeconds: number; seq: number }) | null;
}

export interface StateMessage {
  type: 'state';
  t: number;
  room: string;
  players: PlayerSnapshot[];
  npcs: NpcSnapshot[];
  guards: GuardSnapshot[];
  you: PrivateState;
}

export type GameEvent =
  | { type: 'event'; kind: 'eliminate'; npcId: string; byId: string; byName: string; area: AreaId; x: number; z: number; t: number }
  | { type: 'event'; kind: 'catch'; playerId: string; name: string; area: AreaId; x: number; z: number; t: number }
  | { type: 'event'; kind: 'contract'; playerId: string; name: string; payout: Payout; targetName: string; t: number }
  | { type: 'event'; kind: 'join'; playerId: string; name: string; color: string; t: number }
  | { type: 'event'; kind: 'leave'; playerId: string; name: string; t: number }
  | { type: 'event'; kind: 'alarm'; playerId: string; name: string; t: number }
  | { type: 'event'; kind: 'escape'; playerId: string; name: string; method: JailAction; t: number }
  | { type: 'event'; kind: 'bark'; guardId: string; text: string; t: number };

export interface WelcomeMessage {
  type: 'welcome';
  id: string;
  room: string;
  name: string;
  agentId: string;
  color: string;
  spawn: { x: number; z: number; area: AreaId };
  map: { cols: number; rows: number; tile: number };
  players: PlayerSnapshot[];
}

export type ServerMessage = WelcomeMessage | StateMessage | GameEvent | { type: 'error'; message: string };

export function sanitizeName(raw: unknown): string {
  const s = String(raw ?? '')
    .replace(/[^\w \-.]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 14);
  return s || 'Temp';
}

export function sanitizeRoom(raw: unknown): string {
  const s = String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 12);
  return s || 'SYNERGY';
}
