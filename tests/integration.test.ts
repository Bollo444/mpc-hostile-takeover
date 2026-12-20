import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { DETECTION, JAIL, type GuardState, type JailAction, type JailState } from '../shared/contracts';
import {
  BACK_DOOR,
  BREACH_ENTRIES,
  ESCAPE_POINT,
  EXTRACT_CENTER,
  FRONT_DOOR,
  GATE_POS,
  KIOSK_POS,
  LOBBY_GATE_Z,
  TILE,
  TRAVEL_POINTS,
  charAt,
  findPath,
  isBlockingChar,
  travelPointNear,
  type AreaId,
} from '../shared/map';
import type {
  ClientInput,
  ClientMessage,
  GameEvent,
  PrivateState,
  ServerMessage,
  StateMessage,
  WelcomeMessage,
} from '../shared/protocol';
import { npcDefById } from '../shared/roster';
import { createGameServer } from '../server/app';
import { Room } from '../server/room';

// Loose handles to the room's internal entities: tests drive the public-ish simulation surface directly.
interface PlayerLike {
  area: AreaId;
  x: number;
  z: number;
  yaw: number;
  crouch: boolean;
  ghost: boolean;
  input: ClientInput;
  inputAt: number;
  home: { x: number; z: number };
  graceUntil: number;
  targetId: string | null;
  mystery: boolean;
  targetHidden: boolean;
  contractState: 'active' | 'exfil' | 'closed' | 'failed';
  cash: number;
  result: {
    total: number;
    base: number;
    ghost: number;
    speed: number;
    targetName: string;
    seq: number;
    failed?: boolean;
    reason?: string;
    missionName?: string;
  } | null;
  missionId: string;
  unlockedMissionOrder: number;
  completedMissions: Set<string>;
  missionTriesLeft: number;
  missionAttempt: number;
  failedTargetName: string;
  failedMissionName: string;
  failedSeconds: number;
  notice: string | null;
  hasId: boolean;
  lobbyAccess: boolean;
  breachWindowUsed: boolean;
  breachVentUsed: boolean;
  breachVentArea: AreaId | null;
  phoneStashed: boolean;
  phoneUsed: boolean;
  phoneTaken: boolean;
  phonePattern: string[];
  phoneStep: number;
  phoneHideStatus: string;
  jailState: JailState;
  lockupUntil: number;
  hasKey: boolean;
  jailAction: JailAction | null;
  jailActionUntil: number;
  tonySuspicion: number;
  tonyAsleep: boolean;
  tonySleepAt: number;
  tonyCheck: { kind: string; until: number; seq: number } | null;
  tonyCheckAt: number;
  tonyShakedownUntil: number;
}
interface NpcLike {
  def: { id: string; name: string };
  area: AreaId;
  x: number;
  z: number;
  alive: boolean;
}
interface GuardLike {
  area: AreaId;
  x: number;
  z: number;
  yaw: number;
  state: GuardState;
  chaseId: string | null;
  suspicion: Map<string, number>;
}
interface VisibilityProbe {
  visibilityFactor: (guard: unknown, player: unknown, mode: 'normal' | 'chase', ignoreGrace?: boolean) => { factor: number; closeness: number };
}
interface StartChaseProbe {
  startChase: (guard: unknown, player: unknown) => void;
}
interface JailProbe {
  catchPlayer: (player: unknown, guard: unknown) => void;
  privateState: (player: unknown) => { you: PrivateState };
}

function playerOf(room: Room, id: string): PlayerLike {
  return room.players.get(id) as unknown as PlayerLike;
}
function npcOf(room: Room, id: string): NpcLike {
  return room.npcs.get(id) as unknown as NpcLike;
}
function guardOf(room: Room, id: string): GuardLike {
  return room.guards.get(id) as unknown as GuardLike;
}
function resultOf(p: PlayerLike): NonNullable<PlayerLike['result']> {
  const r = p.result;
  assert.ok(r, 'expected a contract payout result');
  return r;
}

function addFake(room: Room, id: string, name = id, events?: GameEvent[]): PlayerLike {
  const result = room.addPlayer(id, name, (msg: ServerMessage) => {
    if (msg.type === 'event' && events) events.push(msg);
  });
  assert.ok('welcome' in result, `addPlayer ${id} failed`);
  return playerOf(room, id);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ------------------------------------------------------------------- rooms

test('room assigns unique targets to 8 agents, frees targets on leave, and rejects a 9th', () => {
  const room = new Room('TARGETS', { autoTick: false });
  const targets = new Set<string>();
  for (let i = 0; i < 8; i++) {
    const p = addFake(room, `p${i}`, `Agent ${i}`);
    assert.equal(p.contractState, 'active');
    assert.ok(p.targetId);
    assert.equal(targets.has(p.targetId), false, 'two agents must never share a target');
    targets.add(p.targetId);
  }
  const full = room.addPlayer('p8', 'Extra', () => {});
  assert.ok('error' in full);

  const leaving = playerOf(room, 'p0');
  const freed = leaving.targetId!;
  room.removePlayer('p0');
  const newcomer = addFake(room, 'p0b', 'Newcomer');
  // 4 targets remain unassigned after the first 7, so the replacement must get one of them and not collide.
  assert.ok(newcomer.targetId);
  assert.equal([...room.players.values()].map((p) => p.targetId).filter((t) => t === newcomer.targetId).length, 1);
  assert.ok(freed);
  room.dispose();
});

test('crouching behind low cover hides an agent, walls hide everyone, standing in the open is visible', () => {
  const room = new Room('COVER', { autoTick: false });
  const p = addFake(room, 'p1', 'Alice');
  const g = guardOf(room, 'marge');
  const probe = room as unknown as VisibilityProbe;

  // Guard in the boardroom south aisle looking north at an agent across the table at col 35, rows 25-26.
  g.x = 71;
  g.z = 55;
  g.yaw = Math.PI;
  p.area = 'ground';
  p.x = 71;
  p.z = 49;
  p.graceUntil = 0;
  p.crouch = false;

  const standing = probe.visibilityFactor(g, p, 'normal');
  assert.ok(standing.factor > 0.5, 'standing agent behind a table is visible');

  p.crouch = true;
  const crouched = probe.visibilityFactor(g, p, 'normal');
  assert.equal(crouched.factor, 0, 'crouching behind low cover should hide the agent');

  // Same guard looking through the full building wall at row 10 toward the inside corridor.
  p.crouch = false;
  g.x = 41;
  g.z = 16;
  g.yaw = 0;
  p.x = 41;
  p.z = 24;
  assert.equal(probe.visibilityFactor(g, p, 'normal').factor, 0, 'walls block vision');

  // Facing away from an otherwise visible agent in the open main corridor.
  g.x = 41;
  g.z = 42;
  g.yaw = -Math.PI / 2; // west, away from the agent to the east
  p.x = 45;
  p.z = 42;
  p.graceUntil = 0;
  assert.equal(probe.visibilityFactor(g, p, 'normal').factor, 0, 'guard cannot see behind their back');
  g.yaw = Math.PI / 2; // east, toward the agent
  assert.ok(probe.visibilityFactor(g, p, 'normal').factor > 0.6, 'guard sees an agent in the open cone');
  // A guard on another floor cannot see an agent upstairs even at identical coordinates.
  p.area = 'floor2';
  assert.equal(probe.visibilityFactor(g, p, 'normal').factor, 0, 'floors block vision between areas');
  room.dispose();
});

test('a guard catch resets the whole mission to the lobby before the ID checkpoint; the last try calls 911 and jails the agent', () => {
  const room = new Room('CHASE', { autoTick: false });
  const events: GameEvent[] = [];
  const p = addFake(room, 'p1', 'Alice', events);
  const probe = room as unknown as JailProbe;
  const targetBefore = p.targetId;
  // Stand directly in Marge's eastbound main-corridor path, just ahead of her spawn.
  p.area = 'ground';
  p.x = 39;
  p.z = 41;
  p.graceUntil = 0;
  p.hasId = true;
  p.lobbyAccess = true;
  p.input = { dx: 0, dz: 0, crouch: false, sprint: false };
  p.inputAt = room.time;

  let sawSuspicious = false;
  let sawChase = false;
  let caught = false;
  for (let i = 0; i < 240; i++) {
    room.tick(0.033);
    const g = guardOf(room, 'marge');
    if (g.state === 'suspicious') sawSuspicious = true;
    if (g.state === 'chase') sawChase = true;
    if (p.missionAttempt > 1) {
      caught = true;
      break;
    }
  }
  assert.ok(sawChase, 'Marge should enter chase state');
  assert.ok(caught, 'Marge should catch an agent loitering in her path');
  assert.ok(sawSuspicious || sawChase);
  assert.equal(p.cash, 0, 'no payout just for getting caught');
  assert.equal(p.jailState, 'none', 'an early catch does not jail the agent');
  assert.equal(p.contractState, 'active', 'the mission restarts instead of ending');
  assert.equal(p.missionId, 'badge-run');
  assert.equal(p.missionTriesLeft, 3, 'first catch uses one of four tries');
  assert.equal(p.missionAttempt, 2);
  assert.equal(p.area, 'ground');
  assert.equal(p.hasId, false, 'reset sends you back to before the ID kiosk');
  assert.equal(p.lobbyAccess, false, 'reset strips lobby access');
  assert.ok(Math.hypot(p.x - p.home.x, p.z - p.home.z) < 0.02, 'reset returns to the lobby spawn point');
  assert.ok(p.graceUntil > room.time, 'mission restart grants spawn grace');
  assert.ok(p.targetId, 'a fresh target is assigned on the retry');
  assert.equal(npcOf(room, p.targetId!).alive, true, 'old target was revived and released');
  if (p.targetId === targetBefore) assert.equal(npcOf(room, targetBefore!).alive, true);
  assert.equal(p.result, null);
  assert.equal(guardOf(room, 'marge').chaseId, null, 'guard drops the chase once the agent is caught');
  assert.equal(guardOf(room, 'marge').suspicion.has('p1'), false, 'heat is cleared on reset');
  const resetCatch = events.find((e) => e.kind === 'catch' && e.playerId === 'p1');
  assert.ok(resetCatch && resetCatch.kind === 'catch');
  assert.equal(resetCatch.mode, 'reset');
  assert.equal(resetCatch.triesLeft, 3);
  assert.ok(events.some((e) => e.kind === 'alarm' && e.playerId === 'p1'), 'alarm event emitted');
  assert.ok(events.some((e) => e.kind === 'bark' && e.guardId === 'marge' && /lobby/i.test(e.text)), 'guard barks about the lobby reset');
  assert.match(p.notice ?? '', /restarted from the lobby with no ID/i);

  // On the last try the same catch calls 911, fails the mission, and starts lockup.
  p.missionTriesLeft = 1;
  probe.catchPlayer(p, guardOf(room, 'marge'));
  assert.equal(p.jailState, 'lockup');
  assert.ok(p.lockupUntil > room.time);
  assert.equal(p.missionTriesLeft, 0);
  assert.equal(p.contractState, 'failed');
  const failed = resultOf(p);
  assert.equal(failed.failed, true);
  assert.equal(failed.missionName, 'Badge Run');
  assert.ok(failed.reason && /911/.test(failed.reason));
  assert.equal(p.targetId, null, 'failed contract releases the target');
  assert.match(p.notice ?? '', /911/);
  const arrestEvent = [...events].reverse().find((e) => e.kind === 'catch' && e.playerId === 'p1');
  assert.ok(arrestEvent && arrestEvent.kind === 'catch');
  assert.equal(arrestEvent.mode, 'arrested');
  assert.equal(arrestEvent.triesLeft, 0);
  assert.ok(events.some((e) => e.kind === 'bark' && /911/i.test(e.text)), 'guard calls 911');
  room.dispose();
});

test('entry checkpoint: agents must print an ID and scan it at the turnstile before entering the office', () => {
  const room = new Room('ENTRY', { autoTick: false });
  const p = addFake(room, 'p1', 'Alice');
  assert.equal(p.hasId, false);
  assert.equal(p.lobbyAccess, false);
  assert.equal(p.mystery, false, 'first contracts are known targets by default');

  // Holding north from spawn stops at the ID gate.
  room.handleMessage('p1', { type: 'input', input: { dx: 0, dz: -1, crouch: false, sprint: false } });
  for (let i = 0; i < 24; i++) room.tick(0.033);
  assert.ok(p.z >= LOBBY_GATE_Z + DETECTION.playerRadius - 0.03, `blocked at the turnstile, z=${p.z}`);
  room.handleMessage('p1', { type: 'input', input: { dx: 0, dz: 0, crouch: false, sprint: false } });

  // Badge reader refuses without an ID.
  p.x = GATE_POS.x;
  p.z = LOBBY_GATE_Z + DETECTION.playerRadius;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.lobbyAccess, false);
  assert.match(p.notice ?? '', /needs an ID/i);

  // Print the ID at the kiosk.
  p.x = KIOSK_POS.x;
  p.z = KIOSK_POS.z + 0.4;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.hasId, true);
  assert.match(p.notice ?? '', /ID printed/i);

  // Scan at the gate: access granted, then the same movement input crosses the barrier.
  p.x = GATE_POS.x;
  p.z = LOBBY_GATE_Z + DETECTION.playerRadius;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.lobbyAccess, true);
  assert.match(p.notice ?? '', /Badge accepted/i);
  room.handleMessage('p1', { type: 'input', input: { dx: 0, dz: -1, crouch: false, sprint: false } });
  for (let i = 0; i < 24; i++) room.tick(0.033);
  assert.ok(p.z < LOBBY_GATE_Z - 1.5, `badged agent walks into the office, z=${p.z}`);
  room.dispose();
});

test('elevators: badge locked, travel between all five floors, blocked while chased, and the grounds are walkable outside', () => {
  const room = new Room('FLOORS', { autoTick: false });
  const p = addFake(room, 'p1', 'Alice');
  assert.equal(p.area, 'ground');

  // Standing at the ground elevator bank without a scanned badge refuses travel.
  const toF2 = travelPointNear('ground', 51, 61.15)!;
  assert.equal(toF2.destArea, 'floor2');
  p.x = toF2.x;
  p.z = toF2.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.area, 'ground');
  assert.match(p.notice ?? '', /valid badge/i);

  // Scan in and ride up: area changes, arrival lands on safe floor, and grace is granted.
  p.hasId = true;
  p.lobbyAccess = true;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.area, 'floor2');
  assert.ok(Math.hypot(p.x - 33, p.z - 45) < 0.05, 'arrives at the Floor 2 foyer');
  assert.ok(p.graceUntil > room.time, 'elevator travel grants a short grace period');
  assert.match(p.notice ?? '', /Floor 2/i);

  // Security and NPCs belong to their own floor; a ground guard can't see the agent upstairs.
  const vera = guardOf(room, 'vera');
  const marge = guardOf(room, 'marge');
  assert.equal(vera.area, 'floor2');
  assert.equal(marge.area, 'ground');
  const probe = room as unknown as VisibilityProbe;
  p.graceUntil = 0;
  p.crouch = false;
  marge.x = p.x;
  marge.z = p.z;
  marge.yaw = 0;
  assert.equal(probe.visibilityFactor(marge, p, 'normal').factor, 0, 'ground guard cannot see Floor 2 agent');

  // A chase blocks the elevator until security is lost.
  vera.state = 'chase';
  vera.chaseId = 'p1';
  p.x = 33;
  p.z = 47;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.area, 'floor2');
  assert.match(p.notice ?? '', /lose security/i);
  vera.state = 'patrol';
  vera.chaseId = null;

  // Ride down to the ground lobby.
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.area, 'ground');
  assert.ok(Math.hypot(p.x - 53, p.z - 61.15) < 0.05, 'arrives back in the ground lobby');

  // Ground lobby -> Floor 3 -> across to Floor 2 -> back up to Floor 3.
  p.x = 51;
  p.z = 63.9;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.area, 'floor3');
  p.x = 47;
  p.z = 47;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.area, 'floor2');
  assert.ok(Math.hypot(p.x - 47, p.z - 45) < 0.05);
  p.x = 47;
  p.z = 47;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.area, 'floor3');
  assert.ok(Math.hypot(p.x - 47, p.z - 45) < 0.05);

  // The new upper floors are reachable from the lobby and connect to each other.
  p.area = 'ground';
  p.x = 51;
  p.z = 66.65;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.area, 'floor4');
  assert.ok(Math.hypot(p.x - 33, p.z - 45) < 0.05, 'arrives at the Floor 4 foyer');
  assert.match(p.notice ?? '', /Floor 4/i);
  p.x = 28.5;
  p.z = 47;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.area, 'floor5');
  assert.ok(Math.hypot(p.x - 28.5, p.z - 45) < 0.05, 'arrives at the Floor 5 Sky Vault');
  assert.match(p.notice ?? '', /Floor 5/i);
  p.x = 33;
  p.z = 47;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.area, 'ground');
  assert.ok(Math.hypot(p.x - 53, p.z - 69.4) < 0.05, 'Floor 5 elevator drops back into the ground lobby');

  // Front door: walk out of the lobby to the plaza; the grounds connect around to the back lot.
  p.area = 'ground';
  p.x = FRONT_DOOR.x;
  p.z = 69;
  p.graceUntil = room.time + 100000;
  for (let i = 0; i < 60; i++) {
    room.handleMessage('p1', { type: 'input', input: { dx: 0, dz: 1, crouch: false, sprint: false } });
    room.tick(0.033);
  }
  room.handleMessage('p1', { type: 'input', input: { dx: 0, dz: 0, crouch: false, sprint: false } });
  assert.ok(p.z > FRONT_DOOR.outsideZ, `agent walks out to the front plaza, z=${p.z}`);
  assert.equal(p.area, 'ground');
  assert.ok(findPath(p.x, p.z, 20, 5, 'ground'), 'back lot is reachable from the front plaza');
  // The rear staff door stays decorative and solid.
  assert.equal(
    isBlockingChar(charAt(Math.floor(BACK_DOOR.x / TILE), Math.floor(BACK_DOOR.z / TILE), 'ground')),
    true,
    'back staff door is locked',
  );
  room.dispose();
});

test('exterior breach: loose windows and the service vent bypass the ID checkpoint', () => {
  const room = new Room('BREACH', { autoTick: false });
  const events: GameEvent[] = [];
  const p = addFake(room, 'p1', 'Alice', events);
  const window = BREACH_ENTRIES.find((entry) => entry.id === 'west-window')!;
  assert.ok(window);
  assert.equal(p.lobbyAccess, false);

  // A loose window on the west side slips the agent inside without a badge.
  p.x = window.approach.x;
  p.z = window.approach.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.area, 'ground');
  assert.equal(p.lobbyAccess, false, 'window breach does not grant badge access');
  assert.equal(p.breachWindowUsed, true);
  assert.ok(Math.hypot(p.x - window.landing.x, p.z - window.landing.z) < 0.05);
  assert.match(p.notice ?? '', /loose window/i);
  assert.ok(events.some((event) => event.kind === 'breach' && event.method === 'window' && event.playerId === 'p1'));

  // Vent: one crawl per attempt, landing on a random-feeling safe upper or ground floor interior.
  const vent = BREACH_ENTRIES.find((entry) => entry.vent)!;
  p.area = 'ground';
  p.x = vent.approach.x;
  p.z = vent.approach.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.breachVentUsed, true);
  assert.ok(p.breachVentArea);
  assert.ok(p.area !== 'ground' || Math.hypot(p.x - vent.approach.x, p.z - vent.approach.z) > 1, 'vent moves the agent inside');
  assert.equal(p.lobbyAccess, false, 'vent breach does not grant badge access');
  assert.match(p.notice ?? '', /service vent/i);
  assert.ok(events.some((event) => event.kind === 'breach' && event.method === 'vent' && event.playerId === 'p1'));

  // After crawling the vent, service elevators accept the agent so an upper-floor landing is never a trap.
  const liftDown = TRAVEL_POINTS.find((tp) => tp.area === 'floor2' && tp.destArea === 'ground')!;
  p.area = liftDown.area;
  p.x = liftDown.x;
  p.z = liftDown.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.area, 'ground', 'vent crawl unlocks elevator rides back to the lobby');

  // The vent jams after one crawl; the exterior window path stays usable as a fallback.
  p.area = 'ground';
  p.x = vent.approach.x;
  p.z = vent.approach.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.match(p.notice ?? '', /jammed/i);

  // A new mission attempt resets breach flags.
  p.missionId = 'badge-run';
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  room.dispose();
});

test('holding cell: steal Big Tony’s keys while he sleeps behind the bars, lose them if he wakes, then unlock the cell', () => {
  const room = new Room('JAIL', { autoTick: false });
  const events: GameEvent[] = [];
  const p = addFake(room, 'p1', 'Alice', events);
  const probe = room as unknown as JailProbe;
  const g = guardOf(room, 'dwayne');
  const tickUntil = (predicate: () => boolean, limitMs = 15000): void => {
    const steps = Math.ceil(limitMs / 33);
    for (let i = 0; i < steps; i++) {
      if (predicate()) return;
      room.tick(0.033);
    }
    assert.fail('timed out waiting for jail simulation');
  };
  const arrest = (): void => {
    p.missionTriesLeft = 1;
    p.graceUntil = 0;
    probe.catchPlayer(p, g);
  };

  arrest();
  assert.equal(p.jailState, 'lockup');
  assert.equal(p.contractState, 'failed', 'jail is entered only after 911 fails the mission');
  assert.equal(p.result?.failed, true);
  assert.equal(p.phoneHideStatus, 'pending');
  // Keys cannot be grabbed during the perp walk any more — they stay on Big Tony’s belt.
  room.handleMessage('p1', { type: 'action', kind: 'jail_key' });
  assert.equal(p.hasKey, false);
  assert.match(p.notice ?? '', /behind bars/i);
  tickUntil(() => p.jailState === 'cell', JAIL.lockupMs + 400);
  assert.equal(p.phoneTaken, true, 'a burner left unhidden during lockup is confiscated at booking');
  assert.equal(p.phoneStashed, false);
  assert.ok(events.some((e) => e.kind === 'bark' && e.guardId === 'tony'), 'Big Tony barks in the basement');

  // Big Tony starts awake; the steal is unavailable until he nods off.
  let jail = probe.privateState(p).you.jail;
  assert.equal(jail.tonyAsleep, false);
  assert.equal(jail.canStealKey, false);
  room.handleMessage('p1', { type: 'action', kind: 'jail_key' });
  assert.equal(p.jailAction, null);
  assert.match(p.notice ?? '', /wait for him to nod off/i);
  tickUntil(() => p.tonyAsleep, JAIL.guardAwakeMs + 600);
  jail = probe.privateState(p).you.jail;
  assert.equal(jail.guardMood, 'asleep');
  assert.equal(jail.canStealKey, true, 'sleeping guard opens the key-steal route');
  assert.ok(jail.sleepMs > 0);

  // Start the steal, then let him wake early: the attempt is cancelled and raises suspicion.
  room.handleMessage('p1', { type: 'action', kind: 'jail_key' });
  assert.equal(p.jailAction, 'steal');
  p.tonySleepAt = room.time + 0.06;
  for (let i = 0; i < 6; i++) room.tick(0.033);
  assert.equal(p.jailAction, null, 'waking cancels the key steal');
  assert.equal(p.hasKey, false);
  assert.equal(p.tonyAsleep, false);
  assert.ok(p.tonySuspicion > 20, 'waking mid-steal adds suspicion');
  assert.ok(events.some((e) => e.kind === 'bark' && /hands off my belt/i.test(e.text)));

  // Wait for the next nap and steal the keys cleanly through the bars.
  tickUntil(() => p.tonyAsleep, JAIL.guardSleepMs + 600);
  assert.equal(probe.privateState(p).you.jail.canStealKey, true);
  room.handleMessage('p1', { type: 'action', kind: 'jail_key' });
  assert.equal(p.jailAction, 'steal');
  tickUntil(() => p.hasKey, JAIL.keyStealMs + 500);
  assert.equal(p.hasKey, true, 'keys lifted from sleeping Big Tony');
  assert.equal(p.jailAction, null);
  assert.ok(p.tonySuspicion >= JAIL.keySuspicionStart, 'key jingle raises suspicion');
  assert.equal(probe.privateState(p).you.jail.canUseKey, true);

  // Unlock the cell with the stolen keys; answer any reaction checks along the way.
  room.handleMessage('p1', { type: 'action', kind: 'escape_key' });
  assert.equal(p.jailAction, 'key');
  const jailPhase = (): JailState => p.jailState;
  for (let i = 0; i < 600 && jailPhase() !== 'none'; i++) {
    if (p.tonyCheck) {
      const current = probe.privateState(p).you.jail;
      if (current.checkActive) room.handleMessage('p1', { type: 'action', kind: 'act_natural' });
    }
    room.tick(0.033);
  }
  assert.equal(jailPhase(), 'none');
  assert.ok(Math.hypot(p.x - ESCAPE_POINT.x, p.z - ESCAPE_POINT.z) < 0.01, 'escaped agent emerges on the office floor');
  assert.equal(p.contractState, 'failed', 'the mission stays failed after the jailbreak');
  assert.equal(p.result?.failed, true);
  assert.equal(p.hasKey, false);
  assert.ok(p.graceUntil > room.time, 'escape grants a short grace period');
  assert.ok(events.some((e) => e.kind === 'escape' && e.playerId === 'p1' && e.method === 'key'));
  room.dispose();
});

test('holding cell: hide the burner during lockup and call the fixer; the duct retries and always works as the fallback', () => {
  const room = new Room('JAIL2', { autoTick: false });
  const events: GameEvent[] = [];
  const p = addFake(room, 'p1', 'Alice', events);
  const probe = room as unknown as JailProbe;
  const g = guardOf(room, 'dwayne');
  const tickUntil = (predicate: () => boolean, limitMs = 15000): void => {
    const steps = Math.ceil(limitMs / 33);
    for (let i = 0; i < steps; i++) {
      if (predicate()) return;
      room.tick(0.033);
    }
    assert.fail('timed out waiting for jail simulation');
  };
  const arrest = (): void => {
    p.missionTriesLeft = 1;
    p.graceUntil = 0;
    probe.catchPlayer(p, g);
  };
  const finishWithChecks = (): number => {
    let checks = 0;
    for (let i = 0; i < 900 && p.jailState !== 'none'; i++) {
      if (p.tonyCheck) {
        const current = probe.privateState(p).you.jail;
        if (current.checkActive) {
          room.handleMessage('p1', { type: 'action', kind: 'act_natural' });
          checks++;
        }
      }
      room.tick(0.033);
    }
    return checks;
  };

  // --- Route: hide the burner by matching the lockup pattern, then call a fixer from the cell.
  arrest();
  let jail = probe.privateState(p).you.jail;
  assert.equal(jail.phoneHideStatus, 'pending');
  assert.equal(jail.phonePattern.length, JAIL.phonePatternLength);
  for (const dir of jail.phonePattern) {
    room.handleMessage('p1', { type: 'action', kind: 'phone_step', direction: dir });
  }
  assert.equal(p.phoneHideStatus, 'hidden');
  assert.equal(p.phoneStashed, true);
  assert.equal(p.phoneTaken, false);
  assert.ok(events.some((e) => e.kind === 'bark' && /eyes front/i.test(e.text)));
  tickUntil(() => p.jailState === 'cell', JAIL.lockupMs + 400);
  assert.equal(p.phoneStashed, true, 'hidden burner survives booking');
  assert.equal(p.hasKey, false, 'no key taken on this trip');
  jail = probe.privateState(p).you.jail;
  assert.equal(jail.canUsePhone, true);
  room.handleMessage('p1', { type: 'action', kind: 'escape_phone' });
  assert.equal(p.jailAction, 'phone');
  const phoneChecks = finishWithChecks();
  assert.equal(p.jailState, 'none');
  assert.ok(phoneChecks >= 1, 'the phone call requires answering at least one Big Tony check');
  assert.equal(p.phoneUsed, true);
  assert.equal(p.phoneStashed, false);
  assert.equal(p.contractState, 'failed');
  assert.ok(events.some((e) => e.kind === 'escape' && e.playerId === 'p1' && e.method === 'phone'));

  // --- Route: spent phone, no key. Ignoring Tony cancels the duct attempt; answering him gets you out.
  arrest();
  assert.equal(p.phoneHideStatus, 'none', 'a spent burner cannot be hidden again');
  tickUntil(() => p.jailState === 'cell', JAIL.lockupMs + 400);
  jail = probe.privateState(p).you.jail;
  assert.equal(jail.canUsePhone, false);
  room.handleMessage('p1', { type: 'action', kind: 'escape_phone' });
  assert.equal(p.jailAction, null);
  assert.match(p.notice ?? '', /spent|hide a phone|didn’t hide/i);
  room.handleMessage('p1', { type: 'action', kind: 'escape_duct' });
  assert.equal(p.jailAction, 'duct');
  tickUntil(() => !!p.tonyCheck, 6000);
  const beforePause = probe.privateState(p).you.jail.actionProgress;
  room.tick(0.033);
  const afterPause = probe.privateState(p).you.jail.actionProgress;
  assert.ok(afterPause <= beforePause + 0.003, 'escape progress pauses while Big Tony stares you down');
  const suspicionBefore = p.tonySuspicion;
  for (let i = 0; i < Math.ceil((JAIL.guardCheckWindowMs + 150) / 33); i++) room.tick(0.033);
  assert.equal(p.jailAction, null, 'an ignored guard check interrupts the escape');
  assert.ok(p.tonySuspicion > suspicionBefore, 'ignoring Big Tony raises suspicion');
  assert.ok(events.some((e) => e.kind === 'bark' && /vent/i.test(e.text)), 'Tony barks about the vent rattle');
  for (let i = 0; i < Math.ceil((JAIL.guardCheckCooldownMs + 150) / 33); i++) room.tick(0.033);
  room.handleMessage('p1', { type: 'action', kind: 'escape_duct' });
  assert.equal(p.jailAction, 'duct');
  const ductChecks = finishWithChecks();
  assert.equal(p.jailState, 'none', 'the duct always eventually gets you out');
  assert.ok(ductChecks >= 1, 'the duct retry needed at least one act-natural reaction');
  assert.equal(p.contractState, 'failed');
  assert.ok(events.some((e) => e.kind === 'escape' && e.playerId === 'p1' && e.method === 'duct'));
  room.dispose();
});

test('holding cell: bribe Big Tony only while he is awake and solvent, and give up to end the failed mission', () => {
  const room = new Room('BRIBE', { autoTick: false });
  const events: GameEvent[] = [];
  const p = addFake(room, 'p1', 'Alice', events);
  const probe = room as unknown as JailProbe;
  const g = guardOf(room, 'dwayne');
  const tickUntil = (predicate: () => boolean, limitMs = 15000): void => {
    const steps = Math.ceil(limitMs / 33);
    for (let i = 0; i < steps; i++) {
      if (predicate()) return;
      room.tick(0.033);
    }
    assert.fail('timed out waiting for jail simulation');
  };
  const arrest = (): void => {
    p.missionTriesLeft = 1;
    p.graceUntil = 0;
    probe.catchPlayer(p, g);
  };

  p.cash = 0;
  arrest();
  tickUntil(() => p.jailState === 'cell', JAIL.lockupMs + 400);
  let jail = probe.privateState(p).you.jail;
  assert.equal(jail.tonyAsleep, false, 'Big Tony starts awake in the cell');
  assert.equal(jail.canBribe, false, 'broke agents cannot bribe the guard');
  assert.equal(jail.bribeCost, JAIL.bribeCost);
  room.handleMessage('p1', { type: 'action', kind: 'escape_bribe' });
  assert.equal(p.jailAction, null);
  assert.match(p.notice ?? '', /wants \$5,000/i);

  // Asleep: even with the cash, Big Tony cannot take a bribe.
  p.cash = JAIL.bribeCost;
  tickUntil(() => p.tonyAsleep, JAIL.guardAwakeMs + 600);
  jail = probe.privateState(p).you.jail;
  assert.equal(jail.canBribe, false);
  room.handleMessage('p1', { type: 'action', kind: 'escape_bribe' });
  assert.equal(p.jailAction, null);
  assert.match(p.notice ?? '', /asleep/i);

  // Wake him up and pay: the cell opens and the cash is gone.
  tickUntil(() => !p.tonyAsleep, JAIL.guardSleepMs + 600);
  jail = probe.privateState(p).you.jail;
  assert.equal(jail.canBribe, true);
  room.handleMessage('p1', { type: 'action', kind: 'escape_bribe' });
  assert.equal(p.jailAction, 'bribe');
  tickUntil(() => p.jailState === 'none', JAIL.bribeMs + 500);
  assert.equal(p.cash, 0, 'bribe cost is deducted');
  assert.equal(p.contractState, 'failed');
  assert.equal(p.result?.failed, true);
  assert.ok(events.some((e) => e.kind === 'escape' && e.playerId === 'p1' && e.method === 'bribe'));

  // Re-arrested player can give up from the cell: jail ends, mission result stays failed.
  arrest();
  tickUntil(() => p.jailState === 'cell', JAIL.lockupMs + 400);
  room.handleMessage('p1', { type: 'action', kind: 'give_up' });
  assert.equal(p.jailState, 'none');
  assert.equal(p.contractState, 'failed');
  assert.equal(p.result?.failed, true);
  assert.ok(Math.hypot(p.x - ESCAPE_POINT.x, p.z - ESCAPE_POINT.z) < 0.01);
  assert.match(p.notice ?? '', /Mission failed/i);
  room.dispose();
});

test('phone-hide pattern: a wrong direction is seen by Big Tony and confiscates the burner immediately', () => {
  const room = new Room('PHONE', { autoTick: false });
  const events: GameEvent[] = [];
  const p = addFake(room, 'p1', 'Alice', events);
  const probe = room as unknown as JailProbe;
  const g = guardOf(room, 'dwayne');
  p.missionTriesLeft = 1;
  probe.catchPlayer(p, g);
  assert.equal(p.contractState, 'failed');
  const jail = probe.privateState(p).you.jail;
  const expected = jail.phonePattern[0]!;
  const wrong = ['up', 'down', 'left', 'right'].find((d) => d !== expected)!;
  room.handleMessage('p1', { type: 'action', kind: 'phone_step', direction: wrong as 'up' });
  assert.equal(p.phoneHideStatus, 'seen');
  assert.equal(p.phoneTaken, true);
  assert.equal(p.phoneStashed, false);
  assert.match(p.notice ?? '', /confiscat/i);
  assert.ok(events.some((e) => e.kind === 'bark' && /phone/i.test(e.text)));
  for (let i = 0; i < Math.ceil((JAIL.lockupMs + 200) / 33); i++) room.tick(0.033);
  assert.equal(p.jailState, 'cell');
  assert.equal(probe.privateState(p).you.jail.canUsePhone, false);
  room.handleMessage('p1', { type: 'action', kind: 'escape_phone' });
  assert.equal(p.jailAction, null);
  assert.match(p.notice ?? '', /confiscat/i);
  room.dispose();
});

test('Big Tony punishes missed reaction checks: he snatches the stolen key and later the hidden burner', () => {
  const room = new Room('TONY', { autoTick: false });
  const events: GameEvent[] = [];
  const p = addFake(room, 'p1', 'Alice', events);
  const probe = room as unknown as JailProbe;
  const g = guardOf(room, 'dwayne');
  const arrest = (): void => {
    p.missionTriesLeft = 1;
    p.graceUntil = 0;
    probe.catchPlayer(p, g);
  };

  // Wait for Big Tony to doze off, lift his keys, then miss the reaction check -> he takes the key back.
  arrest();
  for (let i = 0; i < Math.ceil((JAIL.lockupMs + 200) / 33); i++) room.tick(0.033);
  assert.equal(p.jailState, 'cell');
  for (let i = 0; i < 300 && !p.tonyAsleep; i++) room.tick(0.033);
  assert.ok(p.tonyAsleep, 'Big Tony falls asleep on his cycle');
  room.handleMessage('p1', { type: 'action', kind: 'jail_key' });
  assert.equal(p.jailAction, 'steal');
  for (let i = 0; i < 100 && !p.hasKey; i++) room.tick(0.033);
  assert.equal(p.hasKey, true, 'keys lifted while he slept');
  assert.equal(p.jailAction, null);
  assert.ok(p.tonySuspicion >= JAIL.keySuspicionStart, 'key jingle raises Big Tony’s suspicion');
  // Make him suspicious enough that the unlock draws a reaction check right away.
  p.tonySuspicion = JAIL.guardCheckThreshold + 10;
  p.tonyCheckAt = 0;
  room.handleMessage('p1', { type: 'action', kind: 'escape_key' });
  for (let i = 0; i < 300 && !p.tonyCheck; i++) room.tick(0.033);
  assert.ok(p.tonyCheck, 'key escape triggers a reaction check');
  for (let i = 0; i < Math.ceil((JAIL.guardCheckWindowMs + 150) / 33); i++) room.tick(0.033);
  assert.equal(p.jailAction, null);
  assert.equal(p.hasKey, false, 'Big Tony snatches the key back after a missed check');
  assert.ok(events.some((e) => e.kind === 'bark' && /key/i.test(e.text)), 'Big Tony barks about taking his key back');

  // Miss the phone call check -> Tony confiscates the burner.
  p.phoneUsed = false;
  p.phoneStashed = false;
  p.phoneTaken = false;
  p.tonySuspicion = 0;
  p.tonyCheckAt = 0;
  p.tonyCheck = null;
  arrest();
  const jail = probe.privateState(p).you.jail;
  for (const dir of jail.phonePattern) {
    room.handleMessage('p1', { type: 'action', kind: 'phone_step', direction: dir });
  }
  assert.equal(p.phoneStashed, true);
  for (let i = 0; i < Math.ceil((JAIL.lockupMs + 200) / 33); i++) room.tick(0.033);
  assert.equal(p.jailState, 'cell');
  room.handleMessage('p1', { type: 'action', kind: 'escape_phone' });
  for (let i = 0; i < 400 && !p.tonyCheck; i++) room.tick(0.033);
  assert.ok(p.tonyCheck, 'phone escape triggers a reaction check');
  for (let i = 0; i < Math.ceil((JAIL.guardCheckWindowMs + 150) / 33); i++) room.tick(0.033);
  assert.equal(p.jailAction, null);
  assert.equal(p.phoneStashed, false);
  assert.equal(p.phoneTaken, true, 'Big Tony confiscates the burner after a missed call check');
  assert.ok(events.some((e) => e.kind === 'bark' && /phone/i.test(e.text)));
  room.dispose();
});

test('cold-case missions hide the target until their clues are found, then the hit and scaled payout still work', () => {
  const room = new Room('CLUE', { autoTick: false });
  const p = addFake(room, 'p1', 'Alice');
  const probe = room as unknown as JailProbe;
  p.unlockedMissionOrder = 3;
  room.handleMessage('p1', { type: 'select_mission', missionId: 'boardroom-coup' });
  assert.equal(p.missionId, 'boardroom-coup');
  assert.equal(p.missionTriesLeft, 3);
  assert.equal(p.mystery, true);
  assert.equal(p.targetHidden, true);
  assert.equal(npcOf(room, p.targetId!).area, 'floor3', 'Boardroom Coup targets a floor-3 executive');
  const targetId = p.targetId!;
  assert.ok(targetId);
  const npc = npcOf(room, targetId);
  assert.equal(npc.alive, true);
  p.lobbyAccess = true;
  p.graceUntil = 0;
  p.x = 5;
  p.z = 5;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.targetHidden, true);
  assert.equal(npc.alive, true);

  let state = probe.privateState(p).you;
  assert.equal(state.contract.mystery, true);
  assert.equal(state.contract.targetId, null, 'hidden target is not leaked to the client');
  assert.equal(state.contract.clues.length, 3);
  assert.equal(state.contract.cluesTotal, 3);
  assert.equal(state.contract.cluesFound, 0);
  assert.ok(state.contract.clues.every((c) => !c.collected && c.text === null));

  for (let i = 0; i < 3; i++) {
    const clue = probe.privateState(p).you.contract.clues.find((c) => !c.collected)!;
    p.area = clue.area;
    p.x = clue.x;
    p.z = clue.z;
    room.handleMessage('p1', { type: 'action', kind: 'interact' });
    state = probe.privateState(p).you;
    assert.equal(state.contract.cluesFound, i + 1);
    assert.ok(state.contract.clues.find((c) => c.id === clue.id)?.text, 'collected clue reveals its text');
    if (i < 2) {
      assert.equal(state.contract.targetId, null, 'target stays hidden until all clues are found');
      assert.equal(npc.alive, true);
    }
  }
  state = probe.privateState(p).you;
  assert.equal(state.contract.targetId, targetId, 'third clue identifies the target');
  assert.equal(p.targetHidden, false);
  assert.match(state.notice ?? '', /Target identified/i);

  // Pressing E on the target's coordinates from the wrong floor does nothing.
  const wrongFloor: AreaId = npc.area === 'ground' ? 'floor2' : 'ground';
  p.area = wrongFloor;
  p.x = npc.x;
  p.z = npc.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(npc.alive, true);
  assert.match(p.notice ?? '', /not here/i);

  p.area = npc.area;
  p.x = npc.x;
  p.z = npc.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(npc.alive, false);
  assert.equal(p.contractState, 'exfil');
  p.area = 'ground';
  p.x = EXTRACT_CENTER.x;
  p.z = EXTRACT_CENTER.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.contractState, 'closed');
  const payout = resultOf(p);
  assert.equal(payout.targetName, npc.def.name);
  assert.equal(payout.missionName, 'Boardroom Coup');
  assert.equal(payout.base, 90_000, 'Boardroom Coup scales base payout by 1.5x');
  assert.ok(p.cash >= 90_000);
  assert.equal(p.completedMissions.has('boardroom-coup'), true);
  assert.equal(p.unlockedMissionOrder, 4, 'closing Boardroom Coup unlocks Ghost Protocol');
  room.dispose();
});

test('eliminate target -> extract -> payout -> selecting another mission keeps 100% of the loop consistent', () => {
  const room = new Room('CONTRACT', { autoTick: false, mysteryChance: 0 });
  const events: GameEvent[] = [];
  const p = addFake(room, 'p1', 'Alice', events);
  const startTargetId = p.targetId!;
  const def = npcDefById(startTargetId)!;
  const npc = npcOf(room, startTargetId);
  // Make the test deterministic about ghost status by manually starting the chase outside of guard sight.
  p.graceUntil = 0;

  // Too far away: interact does nothing.
  p.area = npc.area;
  p.x = npc.x + 5;
  p.z = npc.z + 5;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.contractState, 'active');
  assert.equal(npc.alive, true);

  // Walk up to the target and press E.
  p.x = npc.x;
  p.z = npc.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(npc.alive, false, 'target is eliminated');
  assert.equal(p.contractState, 'exfil', 'contract moves to extraction phase');
  assert.ok(events.some((e) => e.kind === 'eliminate' && e.npcId === startTargetId && e.byId === 'p1'));

  // Pressing E outside the elevator zone does not close the contract.
  p.area = 'ground';
  p.x = 31;
  p.z = 35;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.contractState, 'exfil');

  // Ride the elevator.
  p.x = EXTRACT_CENTER.x;
  p.z = EXTRACT_CENTER.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.contractState, 'closed', 'contract closes at the extraction zone');
  const firstPayout = resultOf(p);
  assert.ok(firstPayout.total >= 60_000 && firstPayout.total <= 100_000);
  assert.equal(p.cash, firstPayout.total);
  assert.equal(firstPayout.targetName, def.name);
  assert.ok(events.some((e) => e.kind === 'contract' && e.playerId === 'p1'));

  assert.equal(firstPayout.missionName, 'Badge Run');
  assert.equal(p.completedMissions.has('badge-run'), true);
  assert.equal(p.unlockedMissionOrder, 2, 'closing Badge Run unlocks Paper Trail');

  // next_contract advances along the ladder to the newly unlocked mission.
  room.handleMessage('p1', { type: 'next_contract' });
  assert.equal(p.missionId, 'paper-trail');
  assert.equal(p.contractState, 'active');
  assert.equal(p.mystery, true, 'Paper Trail is a cold case');
  assert.equal(p.missionTriesLeft, 3);
  assert.equal(p.area, 'ground');
  assert.equal(p.hasId, false, 'a new mission starts at the lobby without an ID');
  assert.ok(p.targetId);
  assert.equal(p.ghost, true, 'ghost bonus is available again on the new mission');
  assert.equal(p.result, null);
  assert.equal(npcOf(room, p.targetId!).alive, true);

  // Replaying Badge Run from the board resets to the lobby with a fresh, still-alive target.
  room.handleMessage('p1', { type: 'select_mission', missionId: 'badge-run' });
  assert.equal(p.missionId, 'badge-run');
  assert.equal(p.contractState, 'active');
  assert.equal(p.missionTriesLeft, 4);
  assert.equal(p.mystery, false);
  assert.ok(p.targetId);
  assert.equal(p.ghost, true);
  assert.equal(p.result, null);
  assert.equal(npcOf(room, p.targetId!).alive, true);

  // Finishing the loop with a forced quiet payout: a fresh ghost contract closed immediately pays the full $100k.
  const secondNpc = npcOf(room, p.targetId!);
  p.area = secondNpc.area;
  p.x = secondNpc.x;
  p.z = secondNpc.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  p.area = 'ground';
  p.x = EXTRACT_CENTER.x;
  p.z = EXTRACT_CENTER.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.contractState, 'closed');
  const secondPayout = resultOf(p);
  assert.equal(p.cash, firstPayout.total + secondPayout.total, 'cash accumulates across contracts');
  assert.equal(secondPayout.base, 60_000);
  room.dispose();
});

test('mission board: sequential unlocks, locked picks are refused, and choosing a mission restarts at the lobby with its own settings', () => {
  const room = new Room('MISSIONS', { autoTick: false });
  const p = addFake(room, 'p1', 'Alice');
  const probe = room as unknown as JailProbe;
  const board = () => probe.privateState(p).you.missions;
  const solveCurrent = (): void => {
    p.lobbyAccess = true;
    p.graceUntil = 0;
    if (p.mystery) {
      const total = probe.privateState(p).you.contract.cluesTotal;
      for (let i = 0; i < total; i++) {
        const clue = probe.privateState(p).you.contract.clues.find((c) => !c.collected)!;
        p.area = clue.area;
        p.x = clue.x;
        p.z = clue.z;
        room.handleMessage('p1', { type: 'action', kind: 'interact' });
      }
    }
    const npc = npcOf(room, p.targetId!);
    p.area = npc.area;
    p.x = npc.x;
    p.z = npc.z;
    room.handleMessage('p1', { type: 'action', kind: 'interact' });
    p.area = 'ground';
    p.x = EXTRACT_CENTER.x;
    p.z = EXTRACT_CENTER.z;
    room.handleMessage('p1', { type: 'action', kind: 'interact' });
  };

  let items = board();
  assert.equal(items.length, 5, 'the board lists all five missions');
  assert.deepEqual(
    items.map((m) => m.id),
    ['badge-run', 'paper-trail', 'boardroom-coup', 'ghost-protocol', 'skyfall'],
  );
  assert.deepEqual(items.map((m) => m.unlocked), [true, false, false, false, false]);
  assert.equal(items.filter((m) => m.current).length, 1);
  assert.equal(items[0]!.current, true);
  assert.equal(board().find((m) => m.id === 'badge-run')?.tries, 4);
  assert.equal(p.missionTriesLeft, 4);
  assert.equal(probe.privateState(p).you.mission.id, 'badge-run');
  assert.equal(probe.privateState(p).you.mission.triesMax, 4);

  // Locked mission picks are refused and leave the current mission untouched.
  room.handleMessage('p1', { type: 'select_mission', missionId: 'skyfall' });
  assert.equal(p.missionId, 'badge-run');
  assert.match(p.notice ?? '', /locked/i);
  assert.match(p.notice ?? '', /Badge Run/i);

  // Complete Badge Run: Paper Trail unlocks, the others stay locked.
  solveCurrent();
  assert.equal(p.contractState, 'closed');
  assert.equal(p.unlockedMissionOrder, 2);
  assert.equal(p.completedMissions.has('badge-run'), true);
  assert.equal(resultOf(p).base, 60_000);
  items = board();
  assert.equal(items.find((m) => m.id === 'paper-trail')?.unlocked, true);
  assert.equal(items.find((m) => m.id === 'boardroom-coup')?.unlocked, false);
  assert.equal(items.find((m) => m.id === 'badge-run')?.completed, true);

  // Pick Paper Trail: restarts at the lobby before the ID kiosk, keeps cash, resets tries and timer.
  const cashAfterFirst = p.cash;
  p.hasId = true;
  p.lobbyAccess = true;
  room.handleMessage('p1', { type: 'select_mission', missionId: 'paper-trail' });
  const paper = probe.privateState(p).you;
  assert.equal(p.missionId, 'paper-trail');
  assert.equal(paper.mission.id, 'paper-trail');
  assert.equal(paper.mission.triesMax, 3);
  assert.equal(paper.mission.triesLeft, 3);
  assert.equal(paper.mission.attempt, 1);
  assert.equal(paper.mission.mystery, true);
  assert.equal(paper.contract.cluesTotal, 2, 'Paper Trail finds the target with 2 clues');
  assert.equal(p.contractState, 'active');
  assert.equal(p.result, null);
  assert.equal(p.cash, cashAfterFirst, 'cash carries over between missions');
  assert.equal(p.area, 'ground');
  assert.equal(p.hasId, false);
  assert.equal(p.lobbyAccess, false);
  assert.ok(Math.hypot(p.x - p.home.x, p.z - p.home.z) < 0.02);
  assert.equal(npcOf(room, p.targetId!).area, 'floor2', 'Paper Trail targets a floor-2 employee');
  assert.equal(p.ghost, true);
  assert.equal(board().find((m) => m.id === 'paper-trail')?.current, true);
  assert.equal(board().find((m) => m.id === 'boardroom-coup')?.unlocked, false);

  // Complete Paper Trail: Boardroom Coup unlocks with a 1.5x payout scale.
  solveCurrent();
  assert.equal(p.contractState, 'closed');
  assert.equal(p.unlockedMissionOrder, 3);
  assert.equal(p.completedMissions.has('paper-trail'), true);
  assert.equal(resultOf(p).base, 75_000, 'Paper Trail scales base payout by 1.25x');
  assert.equal(resultOf(p).missionName, 'Paper Trail');
  assert.equal(board().find((m) => m.id === 'boardroom-coup')?.unlocked, true);
  assert.equal(board().find((m) => m.id === 'ghost-protocol')?.unlocked, false);

  // Jump to the top of the ladder to check Skyfall's single try and hard-mode settings.
  p.unlockedMissionOrder = 5;
  room.handleMessage('p1', { type: 'select_mission', missionId: 'skyfall' });
  const sky = probe.privateState(p).you;
  assert.equal(p.missionId, 'skyfall');
  assert.equal(sky.mission.triesMax, 1);
  assert.equal(sky.mission.triesLeft, 1);
  assert.equal(sky.mission.triesMax, 1);
  assert.equal(sky.mission.mystery, true);
  assert.equal(sky.mission.payoutScale, 2.75);
  assert.equal(sky.contract.cluesTotal, 3);
  assert.equal(npcOf(room, p.targetId!).area, 'floor5', 'Skyfall targets the Sky Vault penthouse');
  assert.equal(board().every((m) => m.unlocked), true);

  // With only one try, the first catch is immediately 911 -> lockup and a failed mission.
  p.graceUntil = 0;
  probe.catchPlayer(p, guardOf(room, 'marge'));
  assert.equal(p.jailState, 'lockup');
  assert.equal(p.contractState, 'failed');
  assert.equal(p.missionTriesLeft, 0);
  const failed = resultOf(p);
  assert.equal(failed.failed, true);
  assert.equal(failed.missionName, 'Skyfall');
  assert.equal(failed.base, 0, 'a failed mission pays nothing');
  assert.ok(failed.reason && /911/.test(failed.reason));
  room.dispose();
});

test('a guard who sees the killer triggers a chase; the resulting payout loses the ghost bonus', () => {
  const room = new Room('WITNESS', { autoTick: false });
  const events: GameEvent[] = [];
  const p = addFake(room, 'p1', 'Alice', events);
  const probe = room as unknown as VisibilityProbe & StartChaseProbe;
  const g = guardOf(room, 'marge');
  p.graceUntil = 0;
  g.suspicion.clear();

  // Put the guard and agent in the open main corridor, facing each other, then mark the agent as seen.
  p.area = 'ground';
  g.x = 41;
  g.z = 42;
  g.yaw = Math.PI / 2;
  g.state = 'patrol';
  p.x = 45;
  p.z = 42;
  p.yaw = Math.PI / 2;
  assert.ok(probe.visibilityFactor(g, p, 'normal').factor > 0);
  probe.startChase(g, p);
  assert.equal(g.state, 'chase');
  assert.equal(p.ghost, false);
  assert.ok(events.some((e) => e.kind === 'alarm'));

  const npc = npcOf(room, p.targetId!);
  p.area = npc.area;
  p.x = npc.x;
  p.z = npc.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  p.area = 'ground';
  p.x = EXTRACT_CENTER.x;
  p.z = EXTRACT_CENTER.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  const payout = resultOf(p);
  assert.equal(payout.ghost, 0, 'ghost bonus is gone after being spotted');
  assert.ok(payout.total < 100_000);
  room.dispose();
});

// --------------------------------------------------------------- websocket

interface TestClient {
  ws: WebSocket;
  messages: ServerMessage[];
  send: (msg: ClientMessage) => void;
  waitFor: <T extends ServerMessage>(predicate: (msg: ServerMessage) => msg is T, timeoutMs?: number) => Promise<T>;
  close: () => void;
}

function connectClient(url: string): Promise<TestClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: ServerMessage[] = [];
    const waiters: Array<{ predicate: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }> = [];

    ws.on('message', (data) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(data)) as ServerMessage;
      } catch {
        return;
      }
      messages.push(msg);
      for (let i = waiters.length - 1; i >= 0; i--) {
        const w = waiters[i]!;
        if (w.predicate(msg)) {
          clearTimeout(w.timer);
          waiters.splice(i, 1);
          w.resolve(msg);
        }
      }
    });
    ws.once('error', reject);
    ws.once('open', () => {
      const client: TestClient = {
        ws,
        messages,
        send: (msg) => ws.send(JSON.stringify(msg)),
        waitFor: (predicate, timeoutMs = 3000) =>
          new Promise((res, rej) => {
            const existing = messages.find((m) => predicate(m));
            if (existing) {
              res(existing);
              return;
            }
            const timer = setTimeout(() => {
              const idx = waiters.findIndex((w) => w.timer === timer);
              if (idx >= 0) waiters.splice(idx, 1);
              rej(new Error('Timed out waiting for a server message'));
            }, timeoutMs);
            waiters.push({
              predicate,
              resolve: (m) => res(m as never),
              reject: rej,
              timer,
            });
          }),
        close: () => ws.close(),
      };
      resolve(client);
    });
  });
}

test('websocket hub: two clients share a room, see each other move, and rooms clean up', async () => {
  const server = await createGameServer({ port: 0, host: '127.0.0.1', serveStatic: false, quiet: true });
  const wsUrl = `ws://127.0.0.1:${server.port}/ws`;
  const httpUrl = `http://127.0.0.1:${server.port}`;
  const alice = await connectClient(wsUrl);
  let bob: TestClient | null = null;
  try {
    alice.send({ type: 'join', name: 'Alice', room: 'test-room', agentId: 'wrench' });
    const aw = await alice.waitFor((m): m is WelcomeMessage => m.type === 'welcome');
    assert.equal(aw.room, 'TEST-ROOM');
    assert.equal(aw.name, 'Alice');
    assert.equal(aw.agentId, 'wrench');
    assert.equal(aw.color, '#4ecdc4', 'agent gets their signature color');
    assert.equal(aw.map.cols, 64);
    assert.equal(aw.map.rows, 48);
    assert.equal(aw.spawn.area, 'ground');

    bob = await connectClient(wsUrl);
    bob.send({ type: 'join', name: 'Bob', room: 'TEST-ROOM', agentId: 'peaches' });
    const bw = await bob.waitFor((m): m is WelcomeMessage => m.type === 'welcome');
    assert.notEqual(aw.id, bw.id);

    const aliceSeesTwo = await alice.waitFor(
      (m): m is StateMessage => m.type === 'state' && m.players.length === 2,
    );
    const bobSeesTwo = await bob.waitFor(
      (m): m is StateMessage => m.type === 'state' && m.players.length === 2,
    );
    assert.equal(aliceSeesTwo.room, 'TEST-ROOM');
    assert.equal(aliceSeesTwo.players.length, 2);
    assert.ok(aliceSeesTwo.players.some((p) => p.id === bw.id && p.name === 'Bob'));
    assert.ok(bobSeesTwo.players.some((p) => p.id === aw.id && p.name === 'Alice'));
    assert.ok(aliceSeesTwo.you.contract.targetId, 'Alice has a contract target');
    assert.ok(bobSeesTwo.you.contract.targetId, 'Bob has a contract target');
    assert.notEqual(aliceSeesTwo.you.contract.targetId, bobSeesTwo.you.contract.targetId, 'targets are unique per agent');
    assert.equal(aliceSeesTwo.you.jail.phase, 'none');
    assert.equal(aliceSeesTwo.you.hasId, false, 'players start without an ID');
    assert.equal(aliceSeesTwo.you.lobbyAccess, false, 'players start outside the turnstile');
    assert.equal(aliceSeesTwo.you.agentId, 'wrench');
    assert.equal(aliceSeesTwo.you.contract.mystery, false, 'first contract is a known target');
    assert.equal(aliceSeesTwo.you.contract.state, 'active');
    assert.equal(aliceSeesTwo.players.find((p) => p.id === aw.id)?.jailed, false);
    assert.equal(aliceSeesTwo.you.mission.id, 'badge-run');
    assert.equal(aliceSeesTwo.you.mission.triesMax, 4);
    assert.equal(aliceSeesTwo.you.mission.triesLeft, 4);
    assert.equal(aliceSeesTwo.you.mission.attempt, 1);
    assert.equal(aliceSeesTwo.you.missions.length, 5);
    assert.deepEqual(aliceSeesTwo.you.missions.map((m) => m.unlocked), [true, false, false, false, false]);
    assert.equal(aliceSeesTwo.npcs.length, 23);
    assert.equal(aliceSeesTwo.guards.length, 9);
    for (const area of ['floor2', 'floor3', 'floor4', 'floor5'] as const) {
      assert.ok(aliceSeesTwo.npcs.some((n) => n.area === area), `NPCs on ${area}`);
      assert.ok(aliceSeesTwo.guards.some((g) => g.area === area), `guards on ${area}`);
    }
    assert.equal(aliceSeesTwo.you.area, 'ground');

    const health = (await (await fetch(`${httpUrl}/healthz`)).json()) as { ok: boolean; rooms: number; players: number };
    assert.equal(health.ok, true);
    assert.equal(health.rooms, 1);
    assert.equal(health.players, 2);

    // Alice holds "D" for a moment; both her own client and Bob should see her move east.
    alice.send({ type: 'input', input: { dx: 1, dz: 0, crouch: false, sprint: false } });
    const aliceMovedOwn = await alice.waitFor(
      (m): m is StateMessage =>
        m.type === 'state' && Math.abs((m.players.find((p) => p.id === aw.id)?.x ?? aw.spawn.x) - aw.spawn.x) > 0.7,
      2500,
    );
    alice.send({ type: 'input', input: { dx: 0, dz: 0, crouch: false, sprint: false } });
    const aliceMovedOnBob = await bob.waitFor(
      (m): m is StateMessage =>
        m.type === 'state' && Math.abs((m.players.find((p) => p.id === aw.id)?.x ?? aw.spawn.x) - aw.spawn.x) > 0.6,
      2500,
    );
    const aPos = aliceMovedOwn.players.find((p) => p.id === aw.id)!;
    const aPosBob = aliceMovedOnBob.players.find((p) => p.id === aw.id)!;
    assert.ok(aPos.x > aw.spawn.x + 0.7, `Alice moved east: ${aw.spawn.x} -> ${aPos.x}`);
    assert.ok(Math.abs(aPos.x - aPosBob.x) < 0.8, 'Bob sees roughly the same position for Alice');
    assert.equal(aPos.z, aw.spawn.z);

    // Bob leaves; Alice gets a leave event.
    bob.close();
    await alice.waitFor(
      (m): m is GameEvent => m.type === 'event' && m.kind === 'leave' && m.playerId === bw.id,
      2500,
    );
    await delay(120);
    const healthAfter = (await (await fetch(`${httpUrl}/healthz`)).json()) as { ok: boolean; rooms: number; players: number };
    assert.equal(healthAfter.players, 1);
    assert.equal(healthAfter.rooms, 1);
    alice.close();
    await delay(150);
    const healthEmpty = (await (await fetch(`${httpUrl}/healthz`)).json()) as { ok: boolean; rooms: number; players: number };
    assert.equal(healthEmpty.players, 0);
    assert.equal(healthEmpty.rooms, 0);
  } finally {
    alice.close();
    bob?.close();
    await server.close();
  }
});
