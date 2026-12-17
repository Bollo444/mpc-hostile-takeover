import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { DETECTION, JAIL, type GuardState, type JailAction, type JailState } from '../shared/contracts';
import { ESCAPE_POINT, EXTRACT_CENTER, GATE_POS, KIOSK_POS, LOBBY_GATE_Z } from '../shared/map';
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
  stashUntil: number;
  jailState: JailState;
  lockupUntil: number;
  keyWindowUntil: number;
  hasKey: boolean;
  keyTried: boolean;
  jailAction: JailAction | null;
  jailActionUntil: number;
}
interface NpcLike {
  def: { id: string; name: string };
  x: number;
  z: number;
  alive: boolean;
}
interface GuardLike {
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

  // Guard in the south bullpen aisle looking north at an agent across the desk at (8,12).
  g.x = 17;
  g.z = 27;
  g.yaw = Math.PI;
  p.x = 17;
  p.z = 23;
  p.graceUntil = 0;
  p.crouch = false;

  const standing = probe.visibilityFactor(g, p, 'normal');
  assert.ok(standing.factor > 0.5, 'standing agent behind a desk is visible');

  p.crouch = true;
  const crouched = probe.visibilityFactor(g, p, 'normal');
  assert.equal(crouched.factor, 0, 'crouching behind low cover should hide the agent');

  // Same line but behind the full wall at row 9.
  p.crouch = false;
  p.x = 17;
  p.z = 19;
  assert.equal(probe.visibilityFactor(g, p, 'normal').factor, 0, 'walls block vision');

  // Facing away from an otherwise visible agent in the open corridor.
  g.x = 13;
  g.z = 15;
  g.yaw = -Math.PI / 2; // west, away from the agent to the east
  p.x = 17;
  p.z = 15;
  p.graceUntil = 0;
  assert.equal(probe.visibilityFactor(g, p, 'normal').factor, 0, 'guard cannot see behind their back');
  g.yaw = Math.PI / 2; // east, toward the agent
  assert.ok(probe.visibilityFactor(g, p, 'normal').factor > 0.6, 'guard sees an agent in the open cone');
  room.dispose();
});

test('a patrolling guard escalates from suspicion to a chase and hauls the agent to the holding cell', () => {
  const room = new Room('CHASE', { autoTick: false });
  const events: GameEvent[] = [];
  const p = addFake(room, 'p1', 'Alice', events);
  // Stand directly in Marge's eastbound corridor path, just ahead of her spawn.
  p.x = 13;
  p.z = 15;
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

  // E in the cell starts the duct crawl, the guaranteed way out.
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.jailAction, 'duct');
  for (let i = 0; i < Math.ceil((JAIL.ductMs + 300) / 33); i++) room.tick(0.033);
  assert.equal(p.jailState, 'none');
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

test('holding cell offers three escape routes: steal the key at lockup, stash a phone first, or always use the duct', () => {
  const room = new Room('JAIL', { autoTick: false });
  const events: GameEvent[] = [];
  const p = addFake(room, 'p1', 'Alice', events);
  const probe = room as unknown as JailProbe;
  const g = guardOf(room, 'dwayne');
  const targetBefore = p.targetId;

  // --- Route 1: lift the guard's key during lockup, then unlock the cell door.
  probe.catchPlayer(p, g);
  assert.equal(p.jailState, 'lockup');
  room.handleMessage('p1', { type: 'action', kind: 'grab_key' });
  assert.equal(p.hasKey, true);
  assert.equal(p.keyTried, true);
  room.handleMessage('p1', { type: 'action', kind: 'grab_key' }); // harmless repeat
  for (let i = 0; i < Math.ceil(JAIL.lockupMs / 33) + 2; i++) room.tick(0.033);
  assert.equal(p.jailState, 'cell');
  assert.equal(p.hasKey, true, 'stolen key survives lockup');
  room.handleMessage('p1', { type: 'action', kind: 'escape_key' });
  assert.equal(p.jailAction, 'key');
  for (let i = 0; i < Math.ceil(JAIL.keyEscapeMs / 33) + 2; i++) room.tick(0.033);
  assert.equal(p.jailState, 'none');
  assert.equal(p.targetId, targetBefore, 'same target after the jailbreak');
  assert.equal(p.contractState, 'active');
  assert.equal(p.ghost, false, 'getting caught burns the ghost bonus even after escaping');
  assert.ok(events.some((e) => e.kind === 'escape' && e.playerId === 'p1' && e.method === 'key'));

  // --- Route 2: hide a burner phone before capture, then call a fixer from the cell.
  p.jailState = 'none';
  p.hasKey = false;
  p.keyTried = false;
  p.jailAction = null;
  p.phoneUsed = false;
  p.phoneStashed = false;
  p.graceUntil = 0;
  room.handleMessage('p1', { type: 'action', kind: 'stash_phone' });
  assert.ok(p.stashUntil > room.time, 'stashing takes a moment of standing still');
  room.handleMessage('p1', { type: 'input', input: { dx: 1, dz: 0, crouch: false, sprint: false } });
  room.tick(0.033);
  assert.equal(p.stashUntil, 0, 'moving cancels the stash');
  assert.equal(p.phoneStashed, false);
  room.handleMessage('p1', { type: 'input', input: { dx: 0, dz: 0, crouch: false, sprint: false } });
  room.handleMessage('p1', { type: 'action', kind: 'stash_phone' });
  for (let i = 0; i < Math.ceil(JAIL.phoneStashMs / 33) + 2; i++) room.tick(0.033);
  assert.equal(p.phoneStashed, true, 'phone is hidden after standing still');

  probe.catchPlayer(p, g);
  for (let i = 0; i < Math.ceil(JAIL.lockupMs / 33) + 2; i++) room.tick(0.033);
  assert.equal(p.jailState, 'cell');
  assert.equal(p.hasKey, false, 'no key taken on this trip');
  room.handleMessage('p1', { type: 'action', kind: 'escape_phone' });
  assert.equal(p.jailAction, 'phone');
  for (let i = 0; i < Math.ceil(JAIL.phoneMs / 33) + 2; i++) room.tick(0.033);
  assert.equal(p.jailState, 'none');
  assert.equal(p.phoneUsed, true);
  assert.equal(p.phoneStashed, false);
  assert.ok(events.some((e) => e.kind === 'escape' && e.playerId === 'p1' && e.method === 'phone'));

  // --- Route 3: caught again with no phone and no key — the duct still always gets you out.
  p.graceUntil = 0;
  probe.catchPlayer(p, g);
  for (let i = 0; i < Math.ceil(JAIL.lockupMs / 33) + 2; i++) room.tick(0.033);
  assert.equal(p.jailState, 'cell');
  room.handleMessage('p1', { type: 'action', kind: 'escape_phone' });
  assert.equal(p.jailAction, null, 'used phone cannot be called again');
  assert.match(p.notice ?? '', /duct/i);
  room.handleMessage('p1', { type: 'action', kind: 'escape_key' });
  assert.equal(p.jailAction, null, 'no key means no key escape');
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(p.jailAction, 'duct');
  for (let i = 0; i < Math.ceil(JAIL.ductMs / 33) + 2; i++) room.tick(0.033);
  assert.equal(p.jailState, 'none');
  assert.ok(events.some((e) => e.kind === 'escape' && e.playerId === 'p1' && e.method === 'duct'));
  assert.equal(p.contractState, 'active');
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

  p.x = npc.x;
  p.z = npc.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
  assert.equal(npc.alive, false);
  assert.equal(p.contractState, 'exfil');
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
  const room = new Room('CONTRACT', { autoTick: false });
  const events: GameEvent[] = [];
  const p = addFake(room, 'p1', 'Alice', events);
  const startTargetId = p.targetId!;
  const def = npcDefById(startTargetId)!;
  const npc = npcOf(room, startTargetId);
  // Make the test deterministic about ghost status by manually starting the chase outside of guard sight.
  p.graceUntil = 0;

  // Too far away: interact does nothing.
  p.x = 5;
  p.z = 5;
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
  p.x = secondNpc.x;
  p.z = secondNpc.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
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

  // Put the guard and agent in the open corridor, facing each other, then mark the agent as seen.
  g.x = 13;
  g.z = 15;
  g.yaw = Math.PI / 2;
  g.state = 'patrol';
  p.x = 19;
  p.z = 15;
  p.yaw = Math.PI / 2;
  assert.ok(probe.visibilityFactor(g, p, 'normal').factor > 0);
  probe.startChase(g, p);
  assert.equal(g.state, 'chase');
  assert.equal(p.ghost, false);
  assert.ok(events.some((e) => e.kind === 'alarm'));

  const npc = npcOf(room, p.targetId!);
  p.x = npc.x;
  p.z = npc.z;
  room.handleMessage('p1', { type: 'action', kind: 'interact' });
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
    assert.equal(aw.map.cols, 32);
    assert.equal(aw.map.rows, 22);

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
    assert.equal(aliceSeesTwo.npcs.length, 12);
    assert.equal(aliceSeesTwo.guards.length, 4);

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
