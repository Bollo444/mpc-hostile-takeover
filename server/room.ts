import {
  CHECKPOINT_RANGE,
  CLUE_RANGE,
  DETECTION,
  JAIL,
  MAX_PLAYERS,
  TONY_ESCAPE_SUSPICION,
  calculatePayout,
  formatMoney,
  type ContractState,
  type GuardState,
  type JailAction,
  type JailState,
  type PhoneDir,
  type PhoneHideStatus,
  type TonyCheckKind,
  type TonyMood,
} from '../shared/contracts';
import { pickClueSpots, zoneNameAtTile, type ClueSpot } from '../shared/clues';
import {
  ESCAPE_POINT,
  EXTRACT_CENTER,
  GATE_POS,
  KIOSK_POS,
  MAP_H,
  MAP_W,
  SPAWN_TILES,
  TILE,
  TRAVEL_POINTS,
  TRAVEL_RANGE,
  areaDef,
  findPath,
  inExtractionZone,
  moveCircle,
  movePlayer,
  tileToWorld,
  traceLine,
  travelPointNear,
  worldToTile,
  type AreaId,
  type Vec2,
} from '../shared/map';
import type { ClientInput, ClientMessage, GameEvent, PrivateState, ServerMessage, WelcomeMessage } from '../shared/protocol';
import { sanitizeName } from '../shared/protocol';
import {
  GUARD_DEFS,
  NPC_DEFS,
  PLAYER_COLORS,
  agentDefById,
  sanitizeAgentId,
  type GuardDef,
  type NpcDef,
} from '../shared/roster';

export type SendFn = (message: ServerMessage) => void;

interface ServerPlayer {
  id: string;
  name: string;
  agentId: string;
  color: string;
  area: AreaId;
  send: SendFn;
  home: Vec2;
  x: number;
  z: number;
  yaw: number;
  crouch: boolean;
  sprint: boolean;
  moving: boolean;
  input: ClientInput;
  inputAt: number;
  graceUntil: number;
  cash: number;
  targetId: string | null;
  contractState: ContractState;
  contractStartedAt: number;
  ghost: boolean;
  contractsSigned: number;
  /** Unknown-target contract state. */
  mystery: boolean;
  targetHidden: boolean;
  clues: ClueEntry[];
  /** Entry checkpoint. */
  hasId: boolean;
  lobbyAccess: boolean;
  /** Burner phone hidden during lockup, used to call a fixer from the holding cell. */
  phoneStashed: boolean;
  phoneUsed: boolean;
  phoneTaken: boolean;
  phonePattern: PhoneDir[];
  phoneStep: number;
  phoneHideStatus: PhoneHideStatus;
  /** Basement holding cell. */
  jailState: JailState;
  lockupUntil: number;
  keyWindowUntil: number;
  hasKey: boolean;
  keyTried: boolean;
  jailAction: JailAction | null;
  jailActionStartedAt: number;
  jailActionUntil: number;
  /** Big Tony's basement suspicion and reaction checks. */
  tonySuspicion: number;
  tonyCheck: { kind: TonyCheckKind; startedAt: number; until: number; seq: number } | null;
  tonyCheckSeq: number;
  tonyCheckAt: number;
  tonyShakedownUntil: number;
  notice: string | null;
  noticeSeq: number;
  result: PrivateState['result'];
  resultSeq: number;
}

interface ClueEntry {
  spot: ClueSpot;
  collected: boolean;
  text: string;
}

interface NpcEntity {
  def: NpcDef;
  area: AreaId;
  home: Vec2;
  x: number;
  z: number;
  yaw: number;
  alive: boolean;
  moving: boolean;
  path: Vec2[];
  waypointIdx: number;
  waitUntil: number;
}

interface GuardEntity {
  def: GuardDef;
  area: AreaId;
  x: number;
  z: number;
  yaw: number;
  state: GuardState;
  path: Vec2[];
  targetIdx: number;
  suspicion: Map<string, number>;
  lastSeen: Map<string, Vec2>;
  chaseId: string | null;
  chaseLastSeen: Vec2 | null;
  lostSightFor: number;
  repathAt: number;
  investigate: Vec2 | null;
  investigateUntil: number;
  scanYaw: number;
  scanAt: number;
  scanPhase: number;
}

const ZERO_INPUT: ClientInput = { dx: 0, dz: 0, crouch: false, sprint: false };
const BROADCAST_MS = 1000 / 15;
const SIM_STEP_MS = 33;
const INTERACT_RANGE = 2.2;
const CELL_ID = 'B-2';
const JAB_LINES = ['Huh? Who’s there?', 'Wait a minute…', 'Hello? Somebody there?'];
const CHASE_LINES = ['Hey! Stop right there!', 'Freeze! Security!', 'You’re done, pal!'];
const PHONE_DIRS: readonly PhoneDir[] = ['up', 'down', 'left', 'right'];
const TONY_CHECK_LINES: Record<TonyCheckKind, string> = {
  cell: 'What are you up to in there?',
  rattle: 'What was that rattle in the vent?',
  key: 'Huh? Did I just hear my key jingle?',
  listen: 'Who keeps calling this cell?',
};
const TONY_COOL_LINES = ['Hmm. Must’ve been the pipes.', 'Sit tight, pal.', 'Quit squirmin’ in there.'];
const TONY_FAIL_LINES: Record<JailAction, string> = {
  duct: 'I hear you rattling that vent! Back away from it!',
  key: 'That’s my key! Hand it over, pal.',
  phone: 'Give me that phone!',
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function finite(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function round(v: number, digits = 2): number {
  const m = 10 ** digits;
  return Math.round(v * m) / m;
}

function angleTo(ax: number, az: number, bx: number, bz: number): number {
  return Math.atan2(bx - ax, bz - az);
}

/** Move an agent along its path. Returns true if it actually moved this tick. */
function followPath(
  entity: { x: number; z: number; yaw: number },
  path: Vec2[],
  speed: number,
  dt: number,
  radius: number,
  area: AreaId = 'ground',
): boolean {
  let remaining = speed * dt;
  let movedAny = false;
  while (remaining > 1e-6 && path.length > 0) {
    const target = path[0]!;
    const dx = target.x - entity.x;
    const dz = target.z - entity.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-3) {
      path.shift();
      continue;
    }
    entity.yaw = Math.atan2(dx, dz);
    const step = Math.min(remaining, dist);
    const bx = entity.x;
    const bz = entity.z;
    moveCircle(entity, (dx / dist) * step, (dz / dist) * step, radius, area);
    const moved = Math.hypot(entity.x - bx, entity.z - bz);
    if (moved < 1e-5) {
      // Blocked (should be rare on A* routes): drop trivially close points, otherwise wait for next tick.
      if (dist < 0.35) path.shift();
      break;
    }
    movedAny = true;
    remaining -= moved;
    if (dist <= step + 1e-3) {
      path.shift();
    } else {
      break;
    }
  }
  return movedAny;
}

export class Room {
  readonly code: string;
  readonly players = new Map<string, ServerPlayer>();
  readonly npcs = new Map<string, NpcEntity>();
  readonly guards = new Map<string, GuardEntity>();
  time = 0;

  private readonly assignedTargets = new Map<string, string>();
  private readonly autoTick: boolean;
  private readonly mysteryChance: number;
  private readonly knownFirstContract: boolean;
  private readonly timer: ReturnType<typeof setInterval> | null = null;
  private lastReal = 0;
  private broadcastAcc = 0;
  private disposed = false;

  constructor(
    code: string,
    opts: { autoTick?: boolean; mysteryChance?: number; knownFirstContract?: boolean } = {},
  ) {
    this.code = code;
    this.autoTick = opts.autoTick !== false;
    this.mysteryChance = opts.mysteryChance ?? 0.5;
    this.knownFirstContract = opts.knownFirstContract !== false;

    for (const def of NPC_DEFS) {
      const home = tileToWorld(def.route[0]![0], def.route[0]![1]);
      this.npcs.set(def.id, {
        def,
        area: def.area,
        home,
        x: home.x,
        z: home.z,
        yaw: 0,
        alive: true,
        moving: false,
        path: [],
        waypointIdx: 1 % def.route.length,
        waitUntil: 0,
      });
    }
    for (const def of GUARD_DEFS) {
      const start = tileToWorld(def.route[0]![0], def.route[0]![1]);
      this.guards.set(def.id, {
        def,
        area: def.area,
        x: start.x,
        z: start.z,
        yaw: angleTo(start.x, start.z, tileToWorld(def.route[1]![0], def.route[1]![1]).x, tileToWorld(def.route[1]![0], def.route[1]![1]).z),
        state: 'patrol',
        path: [],
        targetIdx: 1 % def.route.length,
        suspicion: new Map(),
        lastSeen: new Map(),
        chaseId: null,
        chaseLastSeen: null,
        lostSightFor: 0,
        repathAt: 0,
        investigate: null,
        investigateUntil: 0,
        scanYaw: 0,
        scanAt: 0,
        scanPhase: Math.random() * Math.PI * 2,
      });
    }

    if (this.autoTick) {
      this.lastReal = performance.now();
      this.timer = setInterval(() => this.realStep(), SIM_STEP_MS);
      this.timer.unref?.();
    }
  }

  // ---------------------------------------------------------------- lifecycle

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
  }

  private realStep(): void {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - this.lastReal) / 1000));
    this.lastReal = now;
    this.tick(dt);
  }

  /** Advance the simulation by dt seconds and broadcast snapshots when due. */
  tick(dt: number): void {
    if (this.disposed) return;
    const step = clamp(dt, 0, 0.08);
    this.time += step * 1000;
    this.updatePlayers(step);
    this.updateNpcs(step);
    this.updateGuards(step);

    this.broadcastAcc += step * 1000;
    if (this.broadcastAcc >= BROADCAST_MS) {
      this.broadcastAcc = 0;
      this.broadcastState();
    }
  }

  private freshColor(): string {
    const used = new Set([...this.players.values()].map((p) => p.color));
    return PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[this.players.size % PLAYER_COLORS.length]!;
  }

  private findSpawn(): Vec2 {
    for (const [col, row] of SPAWN_TILES) {
      const c = tileToWorld(col, row);
      let clear = true;
      for (const p of this.players.values()) {
        if (Math.hypot(p.x - c.x, p.z - c.z) < 0.8) {
          clear = false;
          break;
        }
      }
      if (clear) return c;
    }
    const [col, row] = SPAWN_TILES[this.players.size % SPAWN_TILES.length]!;
    return tileToWorld(col, row);
  }

  addPlayer(
    id: string,
    rawName: string,
    send: SendFn,
    rawAgentId?: unknown,
  ): { welcome: WelcomeMessage } | { error: string } {
    if (this.players.size >= MAX_PLAYERS) return { error: 'That room is full (8 agents max). Try another room code.' };
    const name = sanitizeName(rawName);
    const agentId = sanitizeAgentId(rawAgentId);
    const agentDef = agentDefById(agentId);
    const usedColors = new Set([...this.players.values()].map((p) => p.color));
    const preferredColor = agentDef && !usedColors.has(agentDef.color) ? agentDef.color : this.freshColor();
    const spawn = this.findSpawn();
    const player: ServerPlayer = {
      id,
      name,
      agentId,
      color: preferredColor,
      area: 'ground',
      send,
      home: { ...spawn },
      x: spawn.x,
      z: spawn.z,
      yaw: Math.PI,
      crouch: false,
      sprint: false,
      moving: false,
      input: { ...ZERO_INPUT },
      inputAt: this.time,
      graceUntil: this.time + DETECTION.spawnGraceMs,
      cash: 0,
      targetId: null,
      contractState: 'closed',
      contractStartedAt: this.time,
      ghost: true,
      contractsSigned: 0,
      mystery: false,
      targetHidden: false,
      clues: [],
      hasId: false,
      lobbyAccess: false,
      phoneStashed: false,
      phoneUsed: false,
      phoneTaken: false,
      phonePattern: [],
      phoneStep: 0,
      phoneHideStatus: 'none',
      jailState: 'none',
      lockupUntil: 0,
      keyWindowUntil: 0,
      hasKey: false,
      keyTried: false,
      jailAction: null,
      jailActionStartedAt: 0,
      jailActionUntil: 0,
      tonySuspicion: 0,
      tonyCheck: null,
      tonyCheckSeq: 0,
      tonyCheckAt: 0,
      tonyShakedownUntil: 0,
      notice: null,
      noticeSeq: 0,
      result: null,
      resultSeq: 0,
    };
    this.players.set(id, player);
    this.assignContract(player, true);

    const welcome: WelcomeMessage = {
      type: 'welcome',
      id,
      room: this.code,
      name,
      agentId,
      color: player.color,
      spawn: { ...spawn, area: 'ground' },
      map: { cols: MAP_W, rows: MAP_H, tile: TILE },
      players: this.playerSnapshots(),
    };
    this.sendTo(player, welcome);
    this.notice(player, this.contractIntro(player));
    this.emit({
      type: 'event',
      kind: 'join',
      playerId: player.id,
      name: player.name,
      color: player.color,
      t: this.time,
    });
    this.broadcastState();
    return { welcome };
  }

  removePlayer(id: string): void {
    const player = this.players.get(id);
    if (!player) return;
    this.players.delete(id);
    this.releaseTarget(player);
    for (const g of this.guards.values()) {
      g.suspicion.delete(id);
      g.lastSeen.delete(id);
      if (g.chaseId === id) {
        g.chaseId = null;
        g.state = 'patrol';
        g.path = [];
        g.investigate = null;
        g.chaseLastSeen = null;
        g.lostSightFor = 0;
      }
    }
    this.emit({ type: 'event', kind: 'leave', playerId: id, name: player.name, t: this.time });
  }

  // ------------------------------------------------------------------ messages

  handleMessage(playerId: string, message: ClientMessage): void {
    const player = this.players.get(playerId);
    if (!player) return;
    switch (message.type) {
      case 'input': {
        const raw = message.input;
        if (!raw) return;
        player.input = {
          dx: clamp(finite(raw.dx), -1, 1),
          dz: clamp(finite(raw.dz), -1, 1),
          crouch: raw.crouch === true,
          sprint: raw.sprint === true,
        };
        player.inputAt = this.time;
        break;
      }
      case 'action':
        switch (message.kind) {
          case 'interact':
            this.interact(player);
            break;
          case 'stash_phone':
            this.tryStashPhone(player);
            break;
          case 'grab_key':
            this.grabKey(player);
            break;
          case 'phone_step':
            this.phoneStep(player, message.direction);
            break;
          case 'act_natural':
            this.actNatural(player);
            break;
          case 'escape_duct':
            this.startEscape(player, 'duct');
            break;
          case 'escape_key':
            this.startEscape(player, 'key');
            break;
          case 'escape_phone':
            this.startEscape(player, 'phone');
            break;
          default:
            break;
        }
        break;
      case 'next_contract':
        this.nextContract(player);
        break;
      default:
        break;
    }
  }

  // ------------------------------------------------------------------- helpers

  private sendTo(player: ServerPlayer, message: ServerMessage): void {
    try {
      player.send(message);
    } catch {
      // Socket is closing; the close handler will clean up.
    }
  }

  private emit(event: GameEvent): void {
    for (const player of this.players.values()) this.sendTo(player, event);
  }

  private say(guard: GuardEntity, text: string): void {
    this.emit({ type: 'event', kind: 'bark', guardId: guard.def.id, text, t: this.time });
  }

  private notice(player: ServerPlayer, text: string): void {
    player.notice = text;
    player.noticeSeq++;
  }

  private contractIntro(player: ServerPlayer): string {
    if (player.targetHidden) {
      return 'New cold-case contract: target unknown. Find 3 clues around the office to identify them.';
    }
    const npc = this.npcs.get(player.targetId ?? '');
    if (!npc) return 'No contract available right now.';
    return `New contract: eliminate ${npc.def.name} (${npc.def.role}).`;
  }

  private releaseTarget(player: ServerPlayer): void {
    if (player.targetId && this.assignedTargets.get(player.targetId) === player.id) {
      this.assignedTargets.delete(player.targetId);
    }
    player.targetId = null;
  }

  private revivingDeadUnassignedNpcs(): void {
    for (const npc of this.npcs.values()) {
      if (npc.alive || this.assignedTargets.has(npc.def.id)) continue;
      npc.alive = true;
      npc.x = npc.home.x;
      npc.z = npc.home.z;
      npc.yaw = 0;
      npc.moving = false;
      npc.path = [];
      npc.waypointIdx = 1 % npc.def.route.length;
      npc.waitUntil = 0;
    }
  }

  /** Assign a fresh target to the player. Returns false only if the roster is somehow exhausted. */
  private assignContract(player: ServerPlayer, silent = false): boolean {
    this.releaseTarget(player);
    let candidates = [...this.npcs.values()].filter((n) => n.alive && !this.assignedTargets.has(n.def.id));
    if (candidates.length === 0) {
      this.revivingDeadUnassignedNpcs();
      candidates = [...this.npcs.values()].filter((n) => n.alive && !this.assignedTargets.has(n.def.id));
    }
    if (candidates.length === 0) return false;
    const npc = candidates[Math.floor(Math.random() * candidates.length)]!;
    this.assignedTargets.set(npc.def.id, player.id);
    player.targetId = npc.def.id;
    player.contractsSigned++;
    const isMystery =
      (player.contractsSigned > 1 || !this.knownFirstContract) && Math.random() < this.mysteryChance;
    player.mystery = isMystery;
    player.targetHidden = isMystery;
    player.clues = [];
    if (isMystery) {
      const spots = pickClueSpots(npc.def.id, player.contractsSigned);
      const zones = npc.def.route.map(([col, row]) => zoneNameAtTile(npc.def.area, col, row));
      const zoneA = zones[0] ?? 'the office';
      const zoneB = zones[Math.floor(zones.length / 2)] ?? zoneA;
      const zoneC = zones[zones.length - 1] ?? zoneA;
      const firstName = npc.def.name.split(' ')[0] ?? npc.def.name;
      const texts = [
        `${spots[0]?.label ?? 'Memo'}: a crumpled note says the target is the ${npc.def.role} and keeps ducking into ${zoneA}.`,
        `A witness in ${spots[1]?.room ?? 'the office'} heard the target goes by “${firstName}” and always swings past ${zoneB}.`,
        `Badge log found at ${spots[2]?.label ?? 'the desk'}: the name on the file is ${npc.def.name}, last seen around ${zoneC}. Confirm the hit.`,
      ];
      player.clues = spots.map((spot, i) => ({ spot, collected: false, text: texts[i] ?? '' }));
    }
    player.contractState = 'active';
    player.contractStartedAt = this.time;
    player.ghost = true;
    player.phoneStashed = false;
    player.phoneUsed = false;
    player.phoneTaken = false;
    player.phonePattern = [];
    player.phoneStep = 0;
    player.phoneHideStatus = 'none';
    player.tonySuspicion = 0;
    player.tonyCheck = null;
    player.tonyCheckAt = 0;
    player.tonyShakedownUntil = 0;
    player.result = null;
    if (!silent) this.notice(player, this.contractIntro(player));
    return true;
  }

  private nextContract(player: ServerPlayer): void {
    if (player.jailState !== 'none') return;
    if (player.contractState !== 'closed') {
      this.notice(player, 'Finish your current contract first.');
      return;
    }
    if (!this.assignContract(player)) this.notice(player, 'No contracts available right now. Try again in a moment.');
  }

  // -------------------------------------------------------------------- player

  private updatePlayers(dt: number): void {
    for (const p of this.players.values()) {
      if (p.jailState !== 'none') {
        p.moving = false;
        p.crouch = false;
        p.sprint = false;
        p.input = { ...ZERO_INPUT };
        p.inputAt = this.time;
        continue;
      }
      if (this.time - p.inputAt > 650) p.input = { ...ZERO_INPUT };

      let dx = p.input.dx;
      let dz = p.input.dz;
      const len = Math.hypot(dx, dz);
      if (len > 1) {
        dx /= len;
        dz /= len;
      }
      p.crouch = p.input.crouch;
      p.sprint = p.input.sprint && !p.crouch;

      const movingInput = len > 0.08;
      if (movingInput) {
        const speed = p.crouch
          ? DETECTION.playerCrouchSpeed
          : p.sprint
            ? DETECTION.playerSprintSpeed
            : DETECTION.playerWalkSpeed;
        // dx/dz are already clipped to the unit circle, so diagonals keep the same top speed.
        const mx = dx * speed * dt;
        const mz = dz * speed * dt;
        const bx = p.x;
        const bz = p.z;
        movePlayer(p, mx, mz, DETECTION.playerRadius, p.lobbyAccess, p.area);
        p.moving = Math.hypot(p.x - bx, p.z - bz) > 0.002;
        p.yaw = Math.atan2(dx, dz);
      } else {
        p.moving = false;
      }
    }
    this.updateJailAndPhone(dt);
  }

  /** Tick lockup, phone-hiding, Big Tony's suspicion checks, and escape channels. */
  private updateJailAndPhone(dt: number): void {
    for (const p of this.players.values()) {
      if (p.jailState === 'lockup' && this.time >= p.lockupUntil) {
        let phoneConfiscated = false;
        if (p.phoneHideStatus === 'pending') {
          p.phoneHideStatus = 'seen';
          p.phoneTaken = true;
          p.phoneStashed = false;
          phoneConfiscated = true;
          this.sayTony('Hold still — what’s this in your pocket?');
        }
        p.jailState = 'cell';
        p.keyTried = true;
        p.tonyCheck = null;
        p.tonyShakedownUntil = 0;
        p.tonySuspicion = p.hasKey ? JAIL.keySuspicionStart : 0;
        p.tonyCheckAt = this.time + JAIL.guardCheckCooldownMs;
        if (p.hasKey) this.sayTony('Wait a minute… where’s my key?');
        let msg: string;
        if (p.hasKey) {
          msg = 'Locked in Holding Cell B-2. Big Tony is eyeing his belt — use the key fast and act natural when he looks.';
        } else if (p.phoneStashed) {
          msg = 'Locked in Holding Cell B-2. Your burner is hidden — call your fixer, or take the duct. Act natural when Big Tony gets suspicious.';
        } else {
          msg = 'Locked in Holding Cell B-2. Crawl the duct when Big Tony isn’t staring — and act natural when he gets suspicious.';
        }
        if (phoneConfiscated) msg += ' He also confiscated the burner you couldn’t hide.';
        this.notice(p, msg);
      }

      if (p.jailState !== 'cell') continue;

      if (p.tonyShakedownUntil > 0 && this.time >= p.tonyShakedownUntil) p.tonyShakedownUntil = 0;

      if (p.tonyCheck) {
        if (this.time >= p.tonyCheck.until) {
          this.failTonyCheck(p);
        } else if (p.jailAction) {
          // Freeze the escape channel while Big Tony is staring you down.
          const pauseMs = dt * 1000;
          p.jailActionStartedAt += pauseMs;
          p.jailActionUntil += pauseMs;
        }
      } else if (p.tonyShakedownUntil <= this.time) {
        if (p.jailAction) {
          const rate = TONY_ESCAPE_SUSPICION[p.jailAction];
          p.tonySuspicion = Math.min(100, p.tonySuspicion + rate * dt);
          if (p.tonySuspicion >= 100) {
            this.startShakedown(p);
          } else if (p.tonySuspicion >= JAIL.guardCheckThreshold && this.time >= p.tonyCheckAt) {
            this.startTonyCheck(p, p.jailAction === 'duct' ? 'rattle' : p.jailAction === 'key' ? 'key' : 'listen');
          }
        } else {
          p.tonySuspicion = Math.max(0, p.tonySuspicion - 4 * dt);
        }
      }

      if (p.jailState === 'cell' && p.jailAction && this.time >= p.jailActionUntil) {
        this.finishEscape(p);
      }
    }
  }

  private tryStashPhone(player: ServerPlayer): void {
    if (player.jailState === 'cell') {
      this.notice(player, 'Booking is over — use the hidden burner from the cell panel if you stashed it.');
      return;
    }
    if (player.jailState === 'lockup') {
      this.notice(player, 'Tap the hide-phone pattern to tuck the burner away before booking.');
      return;
    }
    if (player.phoneUsed) {
      this.notice(player, 'Your last burner is spent. Finish a contract to get a fresh one.');
      return;
    }
    if (player.phoneTaken) {
      this.notice(player, 'Big Tony took that burner. The duct is always an option if you get caught.');
      return;
    }
    this.notice(player, 'Keep the burner on you. If security catches you, hide it with the pattern during lockup.');
  }

  private sayTony(text: string): void {
    this.emit({ type: 'event', kind: 'bark', guardId: 'tony', text, t: this.time });
  }

  private rollPhonePattern(): PhoneDir[] {
    const out: PhoneDir[] = [];
    let idx = Math.floor(Math.random() * PHONE_DIRS.length);
    for (let i = 0; i < JAIL.phonePatternLength; i++) {
      out.push(PHONE_DIRS[idx]!);
      idx = (idx + 1 + Math.floor(Math.random() * (PHONE_DIRS.length - 1))) % PHONE_DIRS.length;
    }
    return out;
  }

  private phoneStep(player: ServerPlayer, rawDir: unknown): void {
    if (player.jailState !== 'lockup') {
      this.notice(player, 'Save the phone-hiding pattern for the perp walk.');
      return;
    }
    if (player.phoneHideStatus === 'hidden' || player.phoneHideStatus === 'seen') return;
    if (player.phoneHideStatus === 'none') {
      this.notice(player, 'You don’t have a burner to hide this trip.');
      return;
    }
    if (!PHONE_DIRS.includes(rawDir as PhoneDir)) return;
    const dir = rawDir as PhoneDir;
    const expected = player.phonePattern[player.phoneStep];
    if (!expected) return;
    if (dir !== expected) {
      player.phoneTaken = true;
      player.phoneStashed = false;
      player.phoneHideStatus = 'seen';
      this.sayTony('Hey! What are you doing with that phone?');
      this.notice(player, 'Wrong move — Big Tony saw you fumbling with the burner and confiscated it!');
      return;
    }
    player.phoneStep++;
    if (player.phoneStep >= player.phonePattern.length) {
      player.phoneStashed = true;
      player.phoneHideStatus = 'hidden';
      this.sayTony('Eyes front, pal.');
      this.notice(player, 'Burner tucked away. Big Tony didn’t see a thing.');
    }
  }

  private startTonyCheck(player: ServerPlayer, kind: TonyCheckKind): void {
    if (player.tonyCheck) return;
    player.tonyCheckSeq++;
    player.tonyCheck = { kind, startedAt: this.time, until: this.time + JAIL.guardCheckWindowMs, seq: player.tonyCheckSeq };
    this.sayTony(TONY_CHECK_LINES[kind]);
  }

  private actNatural(player: ServerPlayer): void {
    if (player.jailState !== 'cell') return;
    if (!player.tonyCheck) {
      this.notice(player, 'No need to act natural — Big Tony isn’t looking right now.');
      return;
    }
    player.tonyCheck = null;
    player.tonySuspicion = Math.max(0, player.tonySuspicion - JAIL.guardCheckReduce);
    player.tonyCheckAt = this.time + JAIL.guardCheckCooldownMs;
    this.sayTony(TONY_COOL_LINES[Math.floor(Math.random() * TONY_COOL_LINES.length)]!);
    this.notice(player, 'You play it cool. Big Tony turns back to his donuts.');
  }

  private failTonyCheck(player: ServerPlayer): void {
    if (!player.tonyCheck) return;
    player.tonyCheck = null;
    player.tonySuspicion = clamp(player.tonySuspicion + JAIL.guardCheckFailAdd, 0, 100);
    player.tonyCheckAt = this.time + JAIL.guardCheckCooldownMs;
    const method = player.jailAction;
    if (method) {
      player.jailAction = null;
      player.jailActionStartedAt = 0;
      player.jailActionUntil = 0;
      if (method === 'key') {
        player.hasKey = false;
        player.keyTried = true;
        this.notice(player, 'Big Tony caught you with his key and snatched it back. The duct still works.');
      } else if (method === 'phone') {
        player.phoneStashed = false;
        player.phoneTaken = true;
        this.notice(player, 'Big Tony heard the call and confiscated your burner. The duct still works.');
      } else {
        this.notice(player, 'Big Tony heard the racket and made you back off. Wait for him to settle, then try again.');
      }
      this.sayTony(TONY_FAIL_LINES[method]);
    } else {
      this.notice(player, 'Big Tony stared you down. Wait a beat and try again.');
    }
    if (player.tonySuspicion >= 100) this.startShakedown(player);
  }

  private startShakedown(player: ServerPlayer): void {
    player.tonyShakedownUntil = this.time + JAIL.guardShakedownMs;
    player.tonySuspicion = 40;
    player.tonyCheck = null;
    player.tonyCheckAt = this.time + JAIL.guardShakedownMs + JAIL.guardCheckCooldownMs;
    if (player.jailAction) {
      player.jailAction = null;
      player.jailActionStartedAt = 0;
      player.jailActionUntil = 0;
    }
    if (player.hasKey) {
      player.hasKey = false;
      player.keyTried = true;
    }
    this.sayTony('That’s it — I’m shaking down this cell!');
    this.notice(player, 'Big Tony shook down the cell and took anything he found. Sit tight while he backs off.');
  }

  private grabKey(player: ServerPlayer): void {
    if (player.jailState !== 'lockup') {
      if (player.jailState === 'cell') this.notice(player, 'Too late for pickpocketing — use the stolen key if you got it.');
      return;
    }
    if (player.hasKey || player.keyTried) return;
    if (this.time > player.keyWindowUntil) {
      player.keyTried = true;
      this.notice(player, 'Too slow — the guard swatted your hand away. Find another way out.');
      return;
    }
    player.hasKey = true;
    player.keyTried = true;
    this.notice(player, 'Key lifted! Use it on the cell door once you’re locked in — and act natural if Tony hears it.');
  }

  private startEscape(player: ServerPlayer, method: JailAction): void {
    if (player.jailState !== 'cell') {
      this.notice(player, 'You can only escape once you’re locked in the cell.');
      return;
    }
    if (player.tonyShakedownUntil > this.time) {
      this.notice(player, 'Big Tony is tearing the cell apart — sit tight until he backs off.');
      return;
    }
    if (player.tonyCheck) {
      this.notice(player, 'Big Tony is staring right at you — act natural first!');
      return;
    }
    if (player.jailAction) return;
    let duration: number = JAIL.ductMs;
    let msg = 'Crawling through the duct… keep quiet.';
    if (method === 'key') {
      if (!player.hasKey) {
        this.notice(player, 'No key. You missed your chance during lockup — try the duct or a hidden phone.');
        return;
      }
      duration = JAIL.keyEscapeMs;
      msg = 'Unlocking the cell door with the stolen key… easy with that jingle.';
    } else if (method === 'phone') {
      if (!player.phoneStashed || player.phoneUsed || player.phoneTaken) {
        this.notice(
          player,
          player.phoneUsed
            ? 'Your burner phone is spent. The duct is always an option.'
            : player.phoneTaken
              ? 'Big Tony confiscated your burner during booking. The duct is always an option.'
              : 'You didn’t hide a phone during lockup. The duct is always an option.',
        );
        return;
      }
      duration = JAIL.phoneMs;
      msg = 'Calling your fixer on the contraband burner… keep your voice down.';
    }
    player.jailAction = method;
    player.jailActionStartedAt = this.time;
    player.jailActionUntil = this.time + duration;
    this.notice(player, msg);
  }

  private finishEscape(player: ServerPlayer): void {
    const method: JailAction = player.jailAction ?? 'duct';
    player.jailState = 'none';
    player.jailAction = null;
    player.jailActionStartedAt = 0;
    player.jailActionUntil = 0;
    player.lockupUntil = 0;
    player.keyWindowUntil = 0;
    player.hasKey = false;
    player.keyTried = false;
    player.phonePattern = [];
    player.phoneStep = 0;
    player.phoneHideStatus = 'none';
    player.tonySuspicion = 0;
    player.tonyCheck = null;
    player.tonyCheckAt = 0;
    player.tonyShakedownUntil = 0;
    if (method === 'phone') {
      player.phoneUsed = true;
      player.phoneStashed = false;
      player.phoneTaken = false;
    }
    player.area = 'ground';
    player.x = ESCAPE_POINT.x;
    player.z = ESCAPE_POINT.z;
    player.yaw = Math.PI;
    player.crouch = false;
    player.sprint = false;
    player.moving = false;
    player.input = { ...ZERO_INPUT };
    player.inputAt = this.time;
    player.graceUntil = this.time + JAIL.escapeGraceMs;
    this.clearGuardHeat(player.id);
    const lines: Record<JailAction, string> = {
      duct: 'You shimmied through the duct and popped out by the lobby. Back to work.',
      key: 'Cell door unlocked. You slipped back onto the office floor.',
      phone: 'Your fixer came through and popped the cell door. Back to the office.',
    };
    this.notice(player, lines[method]);
    this.emit({
      type: 'event',
      kind: 'escape',
      playerId: player.id,
      name: player.name,
      method,
      t: this.time,
    });
  }

  private clearGuardHeat(playerId: string): void {
    for (const g of this.guards.values()) {
      g.suspicion.delete(playerId);
      g.lastSeen.delete(playerId);
      if (g.chaseId === playerId) {
        g.chaseId = null;
        g.state = 'patrol';
        g.path = [];
        g.investigate = null;
        g.chaseLastSeen = null;
        g.lostSightFor = 0;
      }
    }
  }

  // ----------------------------------------------------------------------- NPC

  private updateNpcs(dt: number): void {
    for (const npc of this.npcs.values()) {
      if (!npc.alive) {
        npc.moving = false;
        npc.path = [];
        continue;
      }
      if (npc.path.length === 0) {
        npc.moving = false;
        if (npc.waitUntil === 0) {
          npc.waitUntil = this.time + (npc.def.pauseMin + Math.random() * (npc.def.pauseMax - npc.def.pauseMin)) * 1000;
        } else if (this.time >= npc.waitUntil) {
          npc.waitUntil = 0;
          npc.waypointIdx = (npc.waypointIdx + 1) % npc.def.route.length;
          const [col, row] = npc.def.route[npc.waypointIdx]!;
          npc.path = findPath(npc.x, npc.z, col, row, npc.area) ?? [];
        }
      } else {
        npc.moving = followPath(npc, npc.path, npc.def.speed, dt, DETECTION.npcRadius, npc.area);
        if (npc.path.length === 0) npc.waitUntil = 0;
      }
    }
  }

  // --------------------------------------------------------------------- guard

  /** Visibility from a guard to a player. factor > 0 means the guard can see them right now. */
  private visibilityFactor(
    guard: GuardEntity,
    player: ServerPlayer,
    mode: 'normal' | 'chase',
    ignoreGrace = false,
  ): { factor: number; closeness: number } {
    if (guard.area !== player.area) return { factor: 0, closeness: 0 };
    if (!ignoreGrace) {
      if (player.jailState !== 'none' || player.graceUntil > this.time || player.contractState === 'closed') {
        return { factor: 0, closeness: 0 };
      }
    }
    const dx = player.x - guard.x;
    const dz = player.z - guard.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) return { factor: mode === 'chase' ? 3 : 2.5, closeness: 1 };

    const range =
      (mode === 'chase' ? DETECTION.guardChaseRange : DETECTION.guardPatrolRange) *
      (player.crouch ? DETECTION.crouchVisibilityScale : 1);
    if (dist > range) return { factor: 0, closeness: 0 };

    const halfFov = mode === 'chase' ? DETECTION.guardHalfFovChase : DETECTION.guardHalfFovPatrol;
    const cos = (dx * Math.sin(guard.yaw) + dz * Math.cos(guard.yaw)) / dist;
    if (cos < Math.cos(halfFov)) return { factor: 0, closeness: 0 };

    const trace = traceLine(guard.x, guard.z, player.x, player.z, guard.area);
    if (trace.hitWall) return { factor: 0, closeness: 0 };
    // Crouching behind a desk, sofa, table, or plant hides you completely.
    if (player.crouch && trace.hitLow) return { factor: 0, closeness: 0 };

    const closeness = 1 - dist / range;
    const factor = mode === 'chase' ? 3 : 0.6 + 1.85 * closeness;
    return { factor, closeness };
  }

  private startChase(guard: GuardEntity, player: ServerPlayer): void {
    this.say(guard, CHASE_LINES[Math.floor(Math.random() * CHASE_LINES.length)]!);
    guard.state = 'chase';
    guard.chaseId = player.id;
    guard.chaseLastSeen = { x: player.x, z: player.z };
    guard.lastSeen.set(player.id, { ...guard.chaseLastSeen });
    guard.lostSightFor = 0;
    guard.repathAt = 0;
    guard.path = [];
    guard.investigate = null;
    guard.suspicion.set(player.id, 1);
    player.ghost = false;
    this.emit({
      type: 'event',
      kind: 'alarm',
      playerId: player.id,
      name: player.name,
      t: this.time,
    });
  }

  private resetGuardToPatrol(guard: GuardEntity): void {
    guard.state = 'patrol';
    guard.chaseId = null;
    guard.chaseLastSeen = null;
    guard.lostSightFor = 0;
    guard.path = [];
    guard.investigate = null;
  }

  private updateGuards(dt: number): void {
    for (const guard of this.guards.values()) {
      if (guard.state !== 'chase') this.updateGuardSuspicion(guard, dt);
      if (guard.state === 'patrol') this.updateGuardPatrol(guard, dt);
      else if (guard.state === 'suspicious') this.updateGuardInvestigate(guard, dt);
      else this.updateGuardChase(guard, dt);
    }
    for (const guard of this.guards.values()) {
      if (guard.state === 'chase' && guard.chaseId) {
        const target = this.players.get(guard.chaseId);
        if (target) target.ghost = false;
      }
    }
  }

  private updateGuardPatrol(guard: GuardEntity, dt: number): void {
    if (guard.path.length === 0) {
      const [col, row] = guard.def.route[guard.targetIdx]!;
      const path = findPath(guard.x, guard.z, col, row, guard.area);
      if (path && path.length > 0) {
        guard.path = path;
      } else {
        guard.targetIdx = (guard.targetIdx + 1) % guard.def.route.length;
        return;
      }
    }
    followPath(guard, guard.path, guard.def.speed, dt, DETECTION.guardRadius, guard.area);
    if (guard.path.length === 0) guard.targetIdx = (guard.targetIdx + 1) % guard.def.route.length;
  }

  private updateGuardInvestigate(guard: GuardEntity, dt: number): void {
    if (!guard.investigate) {
      this.resetGuardToPatrol(guard);
      return;
    }
    const inv = guard.investigate;
    const dist = Math.hypot(inv.x - guard.x, inv.z - guard.z);

    if (guard.path.length === 0 && dist > 0.85) {
      const tile = worldToTile(inv.x, inv.z);
      const path = findPath(guard.x, guard.z, tile.col, tile.row, guard.area);
      if (path && path.length > 0) guard.path = path;
    }

    if (guard.path.length > 0) {
      followPath(guard, guard.path, guard.def.speed * 1.08, dt, DETECTION.guardRadius, guard.area);
      if (guard.path.length === 0) {
        guard.scanYaw = guard.yaw;
        guard.scanAt = this.time;
        guard.investigateUntil = Math.max(guard.investigateUntil, this.time + DETECTION.investigateSeconds * 1000);
      }
      return;
    }

    // Arrived: sweep the flashlight/cone back and forth looking for the intruder.
    guard.yaw = guard.scanYaw + Math.sin((this.time - guard.scanAt) * 0.0035 + guard.scanPhase) * 0.85;
    if (this.time >= guard.investigateUntil) {
      this.say(guard, 'I’m seeing things again… must be the coffee.');
      this.resetGuardToPatrol(guard);
    }
  }

  private updateGuardSuspicion(guard: GuardEntity, dt: number): void {
    let bestId: string | null = null;
    let bestVal = 0;

    for (const player of this.players.values()) {
      let s = guard.suspicion.get(player.id) ?? 0;
      const vis = this.visibilityFactor(guard, player, 'normal');

      if (vis.factor > 0) {
        s += vis.factor * dt;
        guard.lastSeen.set(player.id, { x: player.x, z: player.z });
      } else {
        s -= 0.5 * dt;
        // Sprinting makes noise even through walls.
        if (
          player.moving &&
          player.sprint &&
          !player.crouch &&
          player.jailState === 'none' &&
          player.graceUntil <= this.time &&
          player.contractState !== 'closed' &&
          player.area === guard.area
        ) {
          const dist = Math.hypot(player.x - guard.x, player.z - guard.z);
          if (dist < DETECTION.sprintNoiseRadius) {
            s += 0.55 * dt;
            if (!guard.lastSeen.has(player.id)) guard.lastSeen.set(player.id, { x: player.x, z: player.z });
          }
        }
      }

      s = clamp(s, 0, 1);
      guard.suspicion.set(player.id, s);
      if (s > bestVal) {
        bestVal = s;
        bestId = player.id;
      }
    }

    if (!bestId) return;

    if (guard.state === 'patrol' && bestVal >= DETECTION.suspiciousThreshold) {
      const player = this.players.get(bestId);
      if (!player) return;
      if (bestVal >= DETECTION.chaseThreshold) {
        this.startChase(guard, player);
        return;
      }
      const seen = guard.lastSeen.get(bestId) ?? { x: player.x, z: player.z };
      guard.state = 'suspicious';
      guard.investigate = { ...seen };
      guard.investigateUntil = this.time + (DETECTION.investigateSeconds + 1.4) * 1000;
      guard.path = [];
      guard.scanYaw = angleTo(guard.x, guard.z, seen.x, seen.z);
      guard.scanAt = this.time;
      guard.scanPhase = Math.random() * Math.PI * 2;
      this.say(guard, JAB_LINES[Math.floor(Math.random() * JAB_LINES.length)]!);
    } else if (guard.state === 'suspicious' && bestVal >= DETECTION.chaseThreshold) {
      const player = this.players.get(bestId);
      if (player) this.startChase(guard, player);
    }
  }

  private updateGuardChase(guard: GuardEntity, dt: number): void {
    const player = guard.chaseId ? this.players.get(guard.chaseId) : undefined;
    if (!player) {
      this.resetGuardToPatrol(guard);
      return;
    }
    const last = guard.chaseLastSeen ?? { x: player.x, z: player.z };
    const vis = this.visibilityFactor(guard, player, 'chase');

    if (vis.factor > 0) {
      last.x = player.x;
      last.z = player.z;
      guard.chaseLastSeen = last;
      guard.lastSeen.set(player.id, { ...last });
      guard.lostSightFor = 0;
    } else {
      guard.lostSightFor += dt;
    }

    const dist = Math.hypot(player.x - guard.x, player.z - guard.z);
    if (vis.factor > 0 && dist <= DETECTION.catchDistance) {
      this.catchPlayer(player, guard);
      return;
    }

    if (guard.lostSightFor >= DETECTION.loseSightSeconds) {
      // Lost them. Search the last known position, then resume the patrol.
      guard.state = 'suspicious';
      guard.chaseId = null;
      guard.investigate = { ...last };
      guard.investigateUntil = this.time + (DETECTION.investigateSeconds + 1.4) * 1000;
      guard.path = [];
      guard.scanYaw = angleTo(guard.x, guard.z, last.x, last.z);
      guard.scanAt = this.time;
      guard.scanPhase = Math.random() * Math.PI * 2;
      guard.suspicion.set(player.id, 0.25);
      guard.chaseLastSeen = null;
      guard.lostSightFor = 0;
      this.say(guard, 'I know I saw someone… where’d they go?');
      return;
    }

    if (guard.repathAt <= this.time) {
      const tile = worldToTile(last.x, last.z);
      guard.path = findPath(guard.x, guard.z, tile.col, tile.row, guard.area) ?? [];
      guard.repathAt = this.time + 300;
    }

    if (guard.path.length > 0) {
      followPath(guard, guard.path, DETECTION.guardChaseSpeed, dt, DETECTION.guardRadius, guard.area);
      if (guard.path.length === 0) guard.repathAt = 0;
    } else {
      const dx = last.x - guard.x;
      const dz = last.z - guard.z;
      const dd = Math.hypot(dx, dz);
      if (dd > 0.05) {
        guard.yaw = Math.atan2(dx, dz);
        moveCircle(guard, (dx / dd) * DETECTION.guardChaseSpeed * dt, (dz / dd) * DETECTION.guardChaseSpeed * dt, DETECTION.guardRadius, guard.area);
      }
    }
  }

  private catchPlayer(player: ServerPlayer, guard: GuardEntity): void {
    const caughtAt = { x: player.x, z: player.z };
    player.ghost = false;
    player.jailState = 'lockup';
    player.lockupUntil = this.time + JAIL.lockupMs;
    player.keyWindowUntil = this.time + JAIL.keyWindowMs;
    player.hasKey = false;
    player.keyTried = false;
    player.jailAction = null;
    player.jailActionStartedAt = 0;
    player.jailActionUntil = 0;
    player.phoneStashed = false;
    player.phoneTaken = false;
    player.phonePattern = player.phoneUsed ? [] : this.rollPhonePattern();
    player.phoneStep = 0;
    player.phoneHideStatus = player.phoneUsed ? 'none' : 'pending';
    player.tonySuspicion = 0;
    player.tonyCheck = null;
    player.tonyCheckAt = 0;
    player.tonyShakedownUntil = 0;
    player.moving = false;
    player.crouch = false;
    player.sprint = false;
    player.input = { ...ZERO_INPUT };
    player.inputAt = this.time;
    player.graceUntil = 0;
    this.say(guard, 'You’re coming with me, pal. Big Tony’s got a cell with your name on it.');
    this.notice(player, 'Busted! Security is hauling you to Holding Cell B-2. Lift the guard’s key and match the pattern to hide your burner on the way down!');
    this.clearGuardHeat(player.id);
    this.emit({
      type: 'event',
      kind: 'catch',
      playerId: player.id,
      name: player.name,
      area: player.area,
      x: caughtAt.x,
      z: caughtAt.z,
      t: this.time,
    });
  }

  /** A target was just eliminated. Nearby guards hear it and react to what they can see. */
  private guardReactToIncident(guard: GuardEntity, killer: ServerPlayer, x: number, z: number): void {
    if (guard.state === 'chase' || guard.area !== killer.area) return;
    const dist = Math.hypot(x - guard.x, z - guard.z);
    if (dist > DETECTION.incidentNoiseRadius) return;
    const trace = traceLine(guard.x, guard.z, x, z, guard.area);
    if (trace.hitWall) return;

    const vis = this.visibilityFactor(guard, killer, 'chase', true);
    if (vis.factor > 0) {
      this.startChase(guard, killer);
      return;
    }
    guard.state = 'suspicious';
    guard.investigate = { x, z };
    guard.investigateUntil = this.time + (DETECTION.investigateSeconds + 1.2) * 1000;
    guard.path = [];
    guard.scanYaw = angleTo(guard.x, guard.z, x, z);
    guard.scanAt = this.time;
    guard.scanPhase = Math.random() * Math.PI * 2;
    guard.suspicion.set(killer.id, Math.max(guard.suspicion.get(killer.id) ?? 0, 0.45));
    this.say(guard, 'What was that noise?');
  }

  // ------------------------------------------------------------------ actions

  private interact(player: ServerPlayer): void {
    // --- Basement holding cell
    if (player.jailState === 'lockup') {
      this.grabKey(player);
      return;
    }
    if (player.jailState === 'cell') {
      if (player.jailAction) {
        this.notice(player, 'Almost out — hold tight.');
        return;
      }
      // E always tries the duct, which is the guaranteed escape route.
      this.startEscape(player, 'duct');
      return;
    }

    // --- Cash out at the ground-floor lobby extraction elevator before anything else.
    if (player.contractState === 'exfil' && inExtractionZone(player.x, player.z, player.area)) {
      this.closeContract(player);
      return;
    }

    // --- A clue or target within reach beats a nearby elevator door or lobby fixture.
    if (this.collectClueInReach(player) || this.eliminateInReach(player)) return;

    // --- Elevator portals (lobby bank up to Floors 2/3, upper foyers down/across).
    const portal = travelPointNear(player.area, player.x, player.z, TRAVEL_RANGE);
    if (portal) {
      if (!player.lobbyAccess) {
        this.notice(player, 'The elevators need a valid badge. Print your ID at the lobby kiosk and scan in at the turnstile.');
        return;
      }
      if (this.isPlayerChased(player)) {
        this.notice(player, 'No time for the elevator — lose security first!');
        return;
      }
      this.travelPlayer(player, portal.id);
      return;
    }

    // --- Ground-floor lobby entry checkpoint (badge kiosk + ID turnstile).
    if (player.area === 'ground' && !player.lobbyAccess && player.contractState !== 'exfil') {
      const dKiosk = Math.hypot(player.x - KIOSK_POS.x, player.z - KIOSK_POS.z);
      const dGate = Math.hypot(player.x - GATE_POS.x, player.z - GATE_POS.z);
      if (dKiosk <= CHECKPOINT_RANGE) {
        if (player.hasId) {
          this.notice(player, 'Badge ready. Scan it at the turnstile to enter the office.');
        } else {
          player.hasId = true;
          this.notice(player, 'Contractor ID printed. Scan it at the lobby turnstile to enter the office.');
        }
        return;
      }
      if (dGate <= CHECKPOINT_RANGE) {
        if (!player.hasId) {
          this.notice(player, 'The turnstile needs an ID. Print one at the badge kiosk first.');
        } else {
          player.lobbyAccess = true;
          this.notice(player, 'Badge accepted. Welcome to Synergy Dynamics — try not to get attached.');
        }
        return;
      }
    }

    if (player.contractState === 'active') {
      if (player.targetHidden) {
        this.notice(player, 'No clue within reach on this floor. Follow the yellow ? markers on the minimap — check the other floors and the grounds.');
        return;
      }

      const npc = player.targetId ? this.npcs.get(player.targetId) : undefined;
      if (!npc || !npc.alive) {
        this.notice(player, 'Your target is no longer available.');
        return;
      }
      if (npc.area !== player.area) {
        this.notice(player, `Your target is on ${areaDef(npc.area).fullName}, not here. Use the elevators or the lobby exit.`);
        return;
      }
      this.notice(player, `Too far. Get closer to ${npc.def.name}.`);
      return;
    }

    if (player.contractState === 'exfil') {
      if (player.area !== 'ground') {
        this.notice(player, 'No extraction elevator on this floor. Take an elevator down to the Ground Floor lobby.');
      } else {
        const distToElevator = Math.hypot(player.x - EXTRACT_CENTER.x, player.z - EXTRACT_CENTER.z);
        this.notice(player, `No elevator here. The extraction zone is ${Math.round(distToElevator / TILE)} tiles away in the lobby.`);
      }
      return;
    }

    this.notice(player, 'You are off the clock. Sign your next contract first.');
  }

  /** Collect the nearest uncollected clue on this floor if the agent is in reach. */
  private collectClueInReach(player: ServerPlayer): boolean {
    if (player.contractState !== 'active' || !player.targetHidden) return false;
    const nearest = player.clues
      .filter((c) => !c.collected && c.spot.area === player.area)
      .map((c) => ({ c, d: Math.hypot(c.spot.x - player.x, c.spot.z - player.z) }))
      .sort((a, b) => a.d - b.d)[0];
    if (!nearest || nearest.d > CLUE_RANGE) return false;
    nearest.c.collected = true;
    const found = player.clues.filter((c) => c.collected).length;
    if (found >= player.clues.length) {
      player.targetHidden = false;
      const npc = player.targetId ? this.npcs.get(player.targetId) : undefined;
      this.notice(
        player,
        `Target identified: ${npc?.def.name ?? 'unknown'} (${npc?.def.role ?? 'employee'}) — last seen on ${npc ? areaDef(npc.area).fullName : 'the grounds'}. Finish the job.`,
      );
    } else {
      this.notice(player, `Clue ${found}/${player.clues.length} — ${nearest.c.text}`);
    }
    return true;
  }

  /** Eliminate the active target if the agent is on the right floor and in reach. */
  private eliminateInReach(player: ServerPlayer): boolean {
    if (player.contractState !== 'active' || player.targetHidden) return false;
    const npc = player.targetId ? this.npcs.get(player.targetId) : undefined;
    if (!npc || !npc.alive || npc.area !== player.area) return false;
    if (Math.hypot(npc.x - player.x, npc.z - player.z) > INTERACT_RANGE) return false;

    const ix = npc.x;
    const iz = npc.z;
    npc.alive = false;
    npc.moving = false;
    npc.path = [];
    npc.waitUntil = 0;
    player.contractState = 'exfil';

    for (const guard of this.guards.values()) this.guardReactToIncident(guard, player, ix, iz);

    this.emit({
      type: 'event',
      kind: 'eliminate',
      npcId: npc.def.id,
      byId: player.id,
      byName: player.name,
      area: player.area,
      x: ix,
      z: iz,
      t: this.time,
    });
    this.notice(player, `${npc.def.name} is off the org chart. Reach the green extraction elevator in the Ground Floor lobby and press E.`);
    return true;
  }

  private isPlayerChased(player: ServerPlayer): boolean {
    for (const g of this.guards.values()) {
      if (g.state === 'chase' && g.chaseId === player.id) return true;
    }
    return false;
  }

  private travelPlayer(player: ServerPlayer, pointId: string): void {
    const tp = TRAVEL_POINTS.find((t) => t.id === pointId);
    if (!tp) return;
    player.area = tp.destArea;
    player.x = tp.destX;
    player.z = tp.destZ;
    player.yaw = tp.destYaw;
    player.moving = false;
    player.crouch = false;
    player.sprint = false;
    player.input = { ...ZERO_INPUT };
    player.inputAt = this.time;
    player.graceUntil = this.time + 1400;
    this.clearGuardHeat(player.id);
    this.notice(player, `Elevator doors open: ${areaDef(tp.destArea).fullName}.`);
  }

  private closeContract(player: ServerPlayer): void {
    const npc = this.npcs.get(player.targetId ?? '');
    if (!npc || player.contractState !== 'exfil') return;
    const elapsedSeconds = Math.max(0, (this.time - player.contractStartedAt) / 1000);
    const payout = calculatePayout({ ghost: player.ghost, elapsedSeconds });
    player.cash += payout.total;
    player.resultSeq++;
    player.result = {
      ...payout,
      targetName: npc.def.name,
      timeSeconds: Math.round(elapsedSeconds * 10) / 10,
      seq: player.resultSeq,
    };
    player.contractState = 'closed';
    player.mystery = false;
    player.targetHidden = false;
    player.clues = [];
    this.releaseTarget(player);
    this.notice(player, `Contract closed for ${formatMoney(payout.total)}. Sign another whenever you're ready.`);
    this.emit({
      type: 'event',
      kind: 'contract',
      playerId: player.id,
      name: player.name,
      payout: { base: payout.base, ghost: payout.ghost, speed: payout.speed, total: payout.total },
      targetName: npc.def.name,
      t: this.time,
    });
  }

  // ------------------------------------------------------------------ snapshots

  private playerSnapshots(): WelcomeMessage['players'] {
    const out: WelcomeMessage['players'] = [];
    for (const p of this.players.values()) {
      out.push({
        id: p.id,
        name: p.name,
        agentId: p.agentId,
        color: p.color,
        area: p.area,
        x: round(p.x, 2),
        z: round(p.z, 2),
        yaw: round(p.yaw, 3),
        crouch: p.crouch,
        sprint: p.sprint,
        moving: p.moving,
        jailed: p.jailState !== 'none',
        contractState: p.contractState,
      });
    }
    return out;
  }

  private privateState(player: ServerPlayer): { you: PrivateState; notice: string | null } {
    const jailed = player.jailState !== 'none';
    const chased = !jailed && [...this.guards.values()].some((g) => g.state === 'chase' && g.chaseId === player.id);
    let heat = chased ? 1 : 0;
    if (!jailed && player.graceUntil <= this.time && player.contractState !== 'closed') {
      for (const g of this.guards.values()) {
        if (g.state === 'chase' && g.chaseId !== player.id) continue;
        heat = Math.max(heat, g.suspicion.get(player.id) ?? 0);
      }
    }
    if (jailed || player.graceUntil > this.time) heat = 0;
    const elapsedSeconds =
      player.contractState === 'closed' ? 0 : Math.max(0, (this.time - player.contractStartedAt) / 1000);
    const action = player.jailAction;
    const actionTotal = Math.max(1, player.jailActionUntil - player.jailActionStartedAt);
    const actionProgress = action ? clamp((this.time - player.jailActionStartedAt) / actionTotal, 0, 1) : 0;
    const cluesFound = player.clues.filter((c) => c.collected).length;
    const inCell = player.jailState === 'cell';
    const checkActive = !!player.tonyCheck && this.time < player.tonyCheck.until;
    const shakedownMs = Math.max(0, Math.round(player.tonyShakedownUntil - this.time));
    let guardMood: TonyMood = 'calm';
    if (inCell) {
      if (checkActive) guardMood = 'watching';
      else if (shakedownMs > 0) guardMood = 'shakedown';
      else if (player.tonySuspicion >= 18) guardMood = 'suspicious';
    }
    const notice = player.notice;
    const you: PrivateState = {
      area: player.area,
      cash: player.cash,
      heat: round(clamp(heat, 0, 1), 2),
      chased,
      graceMs: Math.max(0, Math.round(player.graceUntil - this.time)),
      agentId: player.agentId,
      hasId: player.hasId,
      lobbyAccess: player.lobbyAccess,
      phoneStashed: player.phoneStashed,
      phoneUsed: player.phoneUsed,
      phoneTaken: player.phoneTaken,
      jail: {
        phase: player.jailState,
        cellId: CELL_ID,
        lockupMs: player.jailState === 'lockup' ? Math.max(0, Math.round(player.lockupUntil - this.time)) : 0,
        keyWindowMs:
          player.jailState === 'lockup' && !player.keyTried ? Math.max(0, Math.round(player.keyWindowUntil - this.time)) : 0,
        hasKey: player.hasKey,
        keyTried: player.keyTried,
        canGrabKey:
          player.jailState === 'lockup' && !player.keyTried && this.time <= player.keyWindowUntil,
        phonePattern: player.jailState === 'lockup' ? [...player.phonePattern] : [],
        phoneStep: player.phoneStep,
        phoneHideStatus: player.phoneHideStatus,
        phoneTaken: player.phoneTaken,
        suspicion: Math.round(clamp(player.tonySuspicion, 0, 100)),
        guardMood,
        checkActive,
        checkKind: checkActive && player.tonyCheck ? player.tonyCheck.kind : null,
        checkMs: checkActive && player.tonyCheck ? Math.max(0, Math.round(player.tonyCheck.until - this.time)) : 0,
        checkSeq: player.tonyCheckSeq,
        shakedownMs,
        canActNatural: inCell && checkActive,
        action,
        actionMs: action ? Math.max(0, Math.round(player.jailActionUntil - this.time)) : 0,
        actionProgress: round(actionProgress, 3),
        canUseKey: inCell && player.hasKey && !action && !checkActive && shakedownMs <= 0,
        canUsePhone:
          inCell && player.phoneStashed && !player.phoneUsed && !player.phoneTaken && !action && !checkActive && shakedownMs <= 0,
      },
      contract: {
        state: player.contractState,
        targetId: player.targetHidden ? null : player.targetId,
        ghost: player.ghost,
        elapsedSeconds: round(elapsedSeconds, 1),
        mystery: player.mystery,
        clues: player.clues.map((c) => ({
          id: c.spot.id,
          area: c.spot.area,
          label: c.spot.label,
          room: c.spot.room,
          x: c.spot.x,
          z: c.spot.z,
          collected: c.collected,
          text: c.collected ? c.text : null,
        })),
        cluesFound,
        cluesTotal: player.clues.length,
      },
      notice,
      noticeSeq: player.noticeSeq,
      result: player.result,
    };
    return { you, notice };
  }

  broadcastState(): void {
    if (this.players.size === 0) return;
    const players = this.playerSnapshots();
    const npcs = [...this.npcs.values()].map((n) => ({
      id: n.def.id,
      area: n.area,
      x: round(n.x, 2),
      z: round(n.z, 2),
      yaw: round(n.yaw, 3),
      moving: n.moving,
      alive: n.alive,
    }));
    const guards = [...this.guards.values()].map((g) => ({
      id: g.def.id,
      area: g.area,
      x: round(g.x, 2),
      z: round(g.z, 2),
      yaw: round(g.yaw, 3),
      state: g.state,
    }));

    for (const player of this.players.values()) {
      const { you, notice } = this.privateState(player);
      if (notice !== null) player.notice = null;
      this.sendTo(player, {
        type: 'state',
        t: round(this.time, 1),
        room: this.code,
        players,
        npcs,
        guards,
        you,
      });
    }
  }
}
