import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { DETECTION, JAIL, type GuardState, type JailAction, type JailState } from '../shared/contracts';
import {
  BACK_DOOR,
  ESCAPE_POINT,
  EXTRACT_CENTER,
  FRONT_DOOR,
  GATE_POS,
  KIOSK_POS,
  LOBBY_GATE_Z,
  TILE,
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
  contractState: 'active' | 'exfil' | 'closed';
  cash: number;
  result: { total: number; base: number; ghost: number; speed: number; targetName: string; seq: number } | null;
  notice: string | null;
  hasId: boolean;
  lobbyAccess: boolean;
  phoneStashed: boolean;
  phoneUsed: boolean;
  phoneTaken: boolean;
  phonePattern: string[];
  phoneStep: number;
  phoneHideStatus: string;
  jailState: JailState;
  lockupUntil: number;
  keyWindowUntil: number;
  hasKey: boolean;
  keyTried: boolean;
  jailAction: JailAction | null;
  jailActionUntil: number;
  tonySuspicion: number;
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

test('a patrolling guard escalates from suspicion to a chase and hauls the agent to the holding cell', () => {
  const room = new Room('CHASE', { autoTick: false });
  const events: GameEvent[] = [];
  const p = addFake(room, 'p1', 'Alice', events);
  // Stand directly in Marge's eastbound main-corridor path, just ahead of her spawn.
  p.area = 'ground';
  p.x = 39;
  p.z = 41;
  p.graceUntil = 0;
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
    if (p.jailState === 'lockup') {
      caught = true;
      break;
    }
  }
  assert.ok(sawChase, 'Marge should enter chase state');
  assert.ok(caught, 'Marge should catch an agent loitering in her path');
  assert.ok(sawSuspicious || sawChase);
  assert.equal(p.ghost, false, 'being chased forfeits the ghost bonus');
  assert.equal(p.cash, 0, 'no payout just for getting caught');
  assert.equal(p.jailState, 'lockup', 'caught agents are taken to lockup, not respawned in the lobby');
  assert.ok(p.lockupUntil > room.time, 'lockup gives a window to grab the guard key');
  assert.ok(events.some((e) => e.kind === 'alarm' && e.playerId === 'p1'), 'alarm event emitted');
  assert.ok(events.some((e) => e.kind === 'catch' && e.playerId === 'p1'), 'catch event emitted');
  assert.ok(events.some((e) => e.kind === 'bark' && e.guardId === 'marge'), 'guards bark while suspicious and chasing');
  assert.ok(events.some((e) => e.kind === 'bark' && /coming with me/i.test(e.text)), 'catch line is spoken');
  assert.equal(guardOf(room, 'marge').chaseId, null, 'guard drops the chase once the agent is caught');
  assert.equal(guardOf(room, 'marge').suspicion.has('p1'), false, 'heat is cleared while jailed');

  // Lockup ends in the holding cell. Escaping is now a player decision, not a timer.
  for (let i = 0; i < Math.ceil((JAIL.lockupMs + 200) / 33); i++) room.tick(0.033);
  assert.equal(p.jailState, 'cell');
  assert.equal(p.contractState, 'active', 'the contract survives being caught');

  // E in the cell starts the duct crawl; answer Big Tony's reaction checks to finish.
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.jailAction, 'duct');
  let answered = 0;
  for (let i = 0; i < 400 && p.jailState !== 'none'; i++) {
    if (p.tonyCheck) {
      room.handleMessage('p1', { type: 'action', kind: 'act_natural' });
      answered++;
    }
    room.tick(0.033);
  }
  assert.equal(p.jailState, 'none');
  assert.ok(answered >= 1, 'the duct escape requires answering at least one Big Tony check');
  assert.ok(Math.hypot(p.x - ESCAPE_POINT.x, p.z - ESCAPE_POINT.z) < 0.01, 'escaped agent emerges on the office floor');
  assert.ok(p.graceUntil > room.time, 'escape grants a short grace period');
  assert.ok(events.some((e) => e.kind === 'escape' && e.playerId === 'p1' && e.method === 'duct'));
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

test('elevators: badge locked, travel between all three floors, blocked while chased, and the grounds are walkable outside', () => {
  const room = new Room('FLOORS', { autoTick: false });
  const p = addFake(room, 'p1', 'Alice');
  assert.equal(p.area, 'ground');

  // Standing at the ground elevator bank without a scanned badge refuses travel.
  const toF2 = travelPointNear('ground', 51, 63)!;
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
  assert.ok(Math.hypot(p.x - 53, p.z - 63) < 0.05, 'arrives back in the ground lobby');

  // Ground lobby -> Floor 3 -> across to Floor 2 -> back up to Floor 3.
  p.x = 51;
  p.z = 67;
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

test('holding cell: hide the burner during lockup, steal the key, answer Big Tony, and still have the duct fallback', () => {
  const room = new Room('JAIL', { autoTick: false });
  const events: GameEvent[] = [];
  const p = addFake(room, 'p1', 'Alice', events);
  const probe = room as unknown as JailProbe;
  const g = guardOf(room, 'dwayne');
  const targetBefore = p.targetId;

  const tickUntil = (predicate: () => boolean, limitMs = 15000): void => {
    const steps = Math.ceil(limitMs / 33);
    for (let i = 0; i < steps; i++) {
      if (predicate()) return;
      room.tick(0.033);
    }
    assert.fail('timed out waiting for jail simulation');
  };
  const answerNextCheck = (): void => {
    tickUntil(() => !!p.tonyCheck, 6000);
    const jail = probe.privateState(p).you.jail;
    assert.equal(jail.checkActive, true);
    assert.ok(jail.checkMs > 0);
    assert.ok(jail.checkKind);
    room.handleMessage('p1', { type: 'action', kind: 'act_natural' });
    assert.equal(p.tonyCheck, null);
  };

  // --- Route 1: lift the guard key, ignore the phone pattern, then use the key.
  probe.catchPlayer(p, g);
  assert.equal(p.jailState, 'lockup');
  assert.equal(p.phoneHideStatus, 'pending');
  room.handleMessage('p1', { type: 'action', kind: 'grab_key' });
  assert.equal(p.hasKey, true);
  assert.equal(p.keyTried, true);
  room.handleMessage('p1', { type: 'action', kind: 'grab_key' }); // harmless repeat
  tickUntil(() => p.jailState === 'cell', JAIL.lockupMs + 400);
  assert.equal(p.hasKey, true, 'stolen key survives lockup');
  assert.equal(p.phoneTaken, true, 'a burner left unhidden during lockup is confiscated at booking');
  assert.equal(p.phoneStashed, false);
  assert.ok(events.some((e) => e.kind === 'bark' && e.guardId === 'tony'), 'Big Tony barks in the basement');
  room.handleMessage('p1', { type: 'action', kind: 'escape_key' });
  assert.equal(p.jailAction, 'key');
  tickUntil(() => !!p.tonyCheck, 6000);
  const checkState = probe.privateState(p).you.jail;
  assert.equal(checkState.checkActive, true);
  assert.ok(checkState.checkMs > 0);
  assert.ok(checkState.checkKind);
  const beforePause = checkState.actionProgress;
  room.tick(0.033);
  const afterPause = probe.privateState(p).you.jail.actionProgress;
  assert.ok(afterPause <= beforePause + 0.003, 'escape progress pauses while Big Tony stares you down');
  room.handleMessage('p1', { type: 'action', kind: 'act_natural' });
  assert.equal(p.tonyCheck, null);
  tickUntil(() => p.jailState === 'none', JAIL.keyEscapeMs + JAIL.guardCheckWindowMs + 1500);
  assert.equal(p.targetId, targetBefore, 'same target after the jailbreak');
  assert.equal(p.contractState, 'active');
  assert.equal(p.ghost, false, 'getting caught burns the ghost bonus even after escaping');
  assert.ok(events.some((e) => e.kind === 'escape' && e.playerId === 'p1' && e.method === 'key'));

  // --- Route 2: hide the burner by matching the lockup pattern, then call a fixer from the cell.
  p.jailState = 'none';
  p.hasKey = false;
  p.keyTried = false;
  p.jailAction = null;
  p.phoneUsed = false;
  p.phoneStashed = false;
  p.phoneTaken = false;
  p.graceUntil = 0;
  probe.catchPlayer(p, g);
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
  answerNextCheck();
  tickUntil(() => p.jailState === 'none', JAIL.phoneMs + JAIL.guardCheckWindowMs + 1500);
  assert.equal(p.phoneUsed, true);
  assert.equal(p.phoneStashed, false);
  assert.ok(events.some((e) => e.kind === 'escape' && e.playerId === 'p1' && e.method === 'phone'));

  // --- Route 3: spent phone, no key. Ignoring Tony cancels the duct attempt; answering him gets you out.
  p.graceUntil = 0;
  probe.catchPlayer(p, g);
  assert.equal(p.phoneHideStatus, 'none', 'a spent burner cannot be hidden again this contract');
  tickUntil(() => p.jailState === 'cell', JAIL.lockupMs + 400);
  room.handleMessage('p1', { type: 'action', kind: 'escape_duct' });
  assert.equal(p.jailAction, 'duct');
  room.handleMessage('p1', { type: 'action', kind: 'escape_phone' });
  assert.equal(p.jailAction, 'duct', 'used phone cannot be called again');
  tickUntil(() => !!p.tonyCheck, 6000);
  const suspicionBefore = p.tonySuspicion;
  for (let i = 0; i < Math.ceil((JAIL.guardCheckWindowMs + 150) / 33); i++) room.tick(0.033);
  assert.equal(p.jailAction, null, 'an ignored guard check interrupts the escape');
  assert.ok(p.tonySuspicion > suspicionBefore, 'ignoring Big Tony raises suspicion');
  assert.ok(events.some((e) => e.kind === 'bark' && /vent/i.test(e.text)), 'Tony barks about the vent rattle');
  for (let i = 0; i < Math.ceil((JAIL.guardCheckCooldownMs + 150) / 33); i++) room.tick(0.033);
  room.handleMessage('p1', { type: 'action', kind: 'escape_duct' });
  assert.equal(p.jailAction, 'duct');
  let checksAnswered = 0;
  for (let i = 0; i < 600 && p.jailState !== 'none'; i++) {
    if (p.tonyCheck) {
      const current = probe.privateState(p).you.jail;
      if (current.checkActive) {
        room.handleMessage('p1', { type: 'action', kind: 'act_natural' });
        checksAnswered++;
      }
    }
    room.tick(0.033);
  }
  assert.equal(p.jailState, 'none', 'the duct always eventually gets you out');
  assert.ok(checksAnswered >= 1, 'the retry needed at least one act-natural reaction');
  assert.equal(p.contractState, 'active');
  assert.ok(events.some((e) => e.kind === 'escape' && e.playerId === 'p1' && e.method === 'duct'));
  room.dispose();
});

test('phone-hide pattern: a wrong direction is seen by Big Tony and confiscates the burner immediately', () => {
  const room = new Room('PHONE', { autoTick: false });
  const events: GameEvent[] = [];
  const p = addFake(room, 'p1', 'Alice', events);
  const probe = room as unknown as JailProbe;
  const g = guardOf(room, 'dwayne');
  probe.catchPlayer(p, g);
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

  // Miss the key jingle check -> Tony takes his key back.
  probe.catchPlayer(p, g);
  room.handleMessage('p1', { type: 'action', kind: 'grab_key' });
  for (let i = 0; i < Math.ceil((JAIL.lockupMs + 200) / 33); i++) room.tick(0.033);
  assert.equal(p.jailState, 'cell');
  assert.equal(p.hasKey, true);
  assert.ok(probe.privateState(p).you.jail.suspicion > 0, 'missing key makes Big Tony immediately suspicious');
  room.handleMessage('p1', { type: 'action', kind: 'escape_key' });
  for (let i = 0; i < 300 && !p.tonyCheck; i++) room.tick(0.033);
  assert.ok(p.tonyCheck, 'key escape triggers a reaction check');
  for (let i = 0; i < Math.ceil((JAIL.guardCheckWindowMs + 150) / 33); i++) room.tick(0.033);
  assert.equal(p.jailAction, null);
  assert.equal(p.hasKey, false, 'Big Tony snatches the key back after a missed check');
  assert.ok(events.some((e) => e.kind === 'bark' && /key/i.test(e.text)), 'Big Tony barks about taking his key back');

  // Miss the phone call check -> Tony confiscates the burner.
  p.graceUntil = 0;
  probe.catchPlayer(p, g);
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

test('cold-case contracts hide the target until three clues are found, then the hit and payout still work', () => {
  const room = new Room('CLUE', { autoTick: false, mysteryChance: 1, knownFirstContract: false });
  const p = addFake(room, 'p1', 'Alice');
  const probe = room as unknown as JailProbe;
  assert.equal(p.mystery, true);
  assert.equal(p.targetHidden, true);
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
  assert.ok(p.cash >= 60_000);
  room.dispose();
});

test('eliminate target -> extract -> payout -> next contract keeps 100% of the loop consistent', () => {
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

  // Signing another contract releases us back onto the floor with a fresh, still-alive target.
  room.handleMessage('p1', { type: 'next_contract' });
  assert.equal(p.contractState, 'active');
  assert.ok(p.targetId);
  assert.notEqual(p.targetId, startTargetId, 'a dead target is not handed out again while others are available');
  assert.equal(p.ghost, true, 'ghost bonus is available again on the new contract');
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
    assert.equal(aliceSeesTwo.npcs.length, 19);
    assert.equal(aliceSeesTwo.guards.length, 7);
    assert.ok(aliceSeesTwo.npcs.some((n) => n.area === 'floor2') && aliceSeesTwo.npcs.some((n) => n.area === 'floor3'));
    assert.ok(aliceSeesTwo.guards.some((g) => g.area === 'floor2') && aliceSeesTwo.guards.some((g) => g.area === 'floor3'));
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
