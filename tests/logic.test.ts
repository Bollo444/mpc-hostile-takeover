import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_CONTRACT,
  CHECKPOINT_RANGE,
  CLUE_RANGE,
  DETECTION,
  GHOST_BONUS,
  SPEED_BONUS_MAX,
  calculatePayout,
  formatMoney,
} from '../shared/contracts';
import { CLUE_SPOTS, pickClueSpots, zoneNameAtTile } from '../shared/clues';
import {
  ESCAPE_POINT,
  EXTRACT_CENTER,
  GATE_POS,
  KIOSK_POS,
  LOBBY_GATE_X_MAX,
  LOBBY_GATE_X_MIN,
  LOBBY_GATE_Z,
  MAP_H,
  MAP_ROWS,
  MAP_W,
  SPAWN_TILES,
  TILE,
  collidesCircle,
  findPath,
  inExtractionZone,
  isBlockingChar,
  isWalkableTile,
  moveCircle,
  movePlayer,
  tileToWorld,
  traceLine,
} from '../shared/map';
import { AGENT_DEFS, GUARD_DEFS, NPC_DEFS, agentDefById, sanitizeAgentId } from '../shared/roster';
import { sanitizeName, sanitizeRoom } from '../shared/protocol';

test('map has 32x22 rows and every walkable tile is reachable from the lobby spawn', () => {
  assert.equal(MAP_ROWS.length, MAP_H);
  for (const row of MAP_ROWS) assert.equal(row.length, MAP_W);

  const start = tileToWorld(14, 17);
  assert.equal(isWalkableTile(14, 17), true);
  const queue: Array<[number, number]> = [[14, 17]];
  const seen = new Set<string>(['14,17']);
  while (queue.length) {
    const [col, row] = queue.shift()!;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nc = col + dc;
      const nr = row + dr;
      const key = `${nc},${nr}`;
      if (!seen.has(key) && isWalkableTile(nc, nr)) {
        seen.add(key);
        queue.push([nc, nr]);
      }
    }
  }
  for (let row = 0; row < MAP_H; row++) {
    for (let col = 0; col < MAP_W; col++) {
      if (isWalkableTile(col, row)) {
        assert.ok(seen.has(`${col},${row}`), `tile ${col},${row} should be reachable`);
      }
    }
  }
  assert.ok(seen.size > 380);
  assert.ok(findPath(start.x, start.z, 15, 19));
  assert.equal(collidesCircle(start.x, start.z, 0.45), false);
});

test('extraction zone covers the lobby elevator tiles and rejects other rooms', () => {
  assert.equal(inExtractionZone(EXTRACT_CENTER.x, EXTRACT_CENTER.z), true);
  for (const [col, row] of [[14, 19], [15, 20], [16, 19]] as const) {
    const p = tileToWorld(col, row);
    assert.equal(inExtractionZone(p.x, p.z), true, `extract tile ${col},${row}`);
  }
  const breakRoom = tileToWorld(3, 4);
  assert.equal(inExtractionZone(breakRoom.x, breakRoom.z), false);
  // Extraction zone is materially smaller than the lobby so you must actually reach the portal.
  const lobbyCorner = tileToWorld(11, 16);
  assert.equal(inExtractionZone(lobbyCorner.x, lobbyCorner.z), false);
});

test('every NPC and guard patrol leg is walkable and pathfindable', () => {
  for (const def of [...NPC_DEFS, ...GUARD_DEFS]) {
    assert.ok(def.route.length >= 2, `${def.id} needs a route`);
    for (let i = 0; i < def.route.length; i++) {
      const [col, row] = def.route[i]!;
      assert.equal(isBlockingChar(MAP_ROWS[row]![col]!), false, `${def.id} waypoint ${i} (${col},${row}) must be floor`);
      const [nc, nr] = def.route[(i + 1) % def.route.length]!;
      const from = tileToWorld(col, row);
      const path = findPath(from.x, from.z, nc, nr);
      assert.ok(path !== null, `${def.id} has no path from (${col},${row}) to (${nc},${nr})`);
    }
  }
  assert.ok(NPC_DEFS.length >= 10, 'enough targets for an 8-player room plus replays');
  assert.ok(GUARD_DEFS.length >= 3);
});

test('traceLine: walls block vision, low cover does not, crouch-cover logic gets the right flags', () => {
  // Low cover: bullpen desk at row 12, col 8, viewed from the aisle to the south.
  const low = traceLine(17, 27, 17, 23);
  assert.equal(low.hitWall, false);
  assert.equal(low.hitLow, true);

  // Wall: row 9, col 8 sits between the same aisle and the corridor.
  const wall = traceLine(17, 27, 17, 19);
  assert.equal(wall.hitWall, true);
  assert.ok(wall.distance > 6 && wall.distance <= 7.01, `wall distance ${wall.distance}`);

  // Tall cabinet in records: col 2, rows 16-17.
  const cabinet = traceLine(5, 37, 5, 33);
  assert.equal(cabinet.hitWall, true);
  assert.equal(cabinet.hitLow, false);

  // Clear line down an open aisle.
  const open = traceLine(13, 15, 29, 15);
  assert.equal(open.hitWall, false);
  assert.equal(open.hitLow, false);
});

test('moveCircle slides along walls and never tunnels into blocking tiles', () => {
  const pos = { x: 3, z: 3 }; // centre of break room tile (1,1); wall at col 0 is x < 2
  for (let i = 0; i < 30; i++) moveCircle(pos, -0.2, 0, 0.45);
  assert.ok(pos.x >= 2.44 && pos.x <= 2.6, `stopped near wall, got x=${pos.x}`);
  assert.equal(collidesCircle(pos.x, pos.z, 0.45), false);
  // While pressed against the west wall, moving south still works (sliding along z).
  const beforeZ = pos.z;
  moveCircle(pos, -0.3, 0.8, 0.45);
  assert.ok(pos.z > beforeZ + 0.4, 'should slide along the wall on the free axis');
  assert.equal(collidesCircle(pos.x, pos.z, 0.45), false);
});

test('contract payouts hit the expected tiers', () => {
  const perfect = calculatePayout({ ghost: true, elapsedSeconds: 0 });
  assert.deepEqual(perfect, { base: BASE_CONTRACT, ghost: GHOST_BONUS, speed: SPEED_BONUS_MAX, total: 100_000 });

  const half = calculatePayout({ ghost: true, elapsedSeconds: 75 });
  assert.equal(half.speed, SPEED_BONUS_MAX / 2);
  assert.equal(half.total, BASE_CONTRACT + GHOST_BONUS + SPEED_BONUS_MAX / 2);

  const slow = calculatePayout({ ghost: false, elapsedSeconds: 400 });
  assert.deepEqual(slow, { base: BASE_CONTRACT, ghost: 0, speed: 0, total: BASE_CONTRACT });

  assert.equal(formatMoney(92_500), '$92,500');
});

test('entry checkpoint: spawn tiles, kiosk and turnstile are reachable and the gate blocks unbadged agents', () => {
  assert.equal(SPAWN_TILES.length, 8);
  for (const [col, row] of SPAWN_TILES) {
    assert.equal(isBlockingChar(MAP_ROWS[row]![col]!), false, `spawn tile ${col},${row} must be walkable`);
    const p = tileToWorld(col, row);
    assert.ok(p.z > LOBBY_GATE_Z, 'agents spawn south of the ID turnstile');
    assert.equal(collidesCircle(p.x, p.z, DETECTION.playerRadius), false, `spawn tile ${col},${row} must fit the player circle`);
  }
  assert.equal(collidesCircle(KIOSK_POS.x, KIOSK_POS.z, 0.1), false, 'badge kiosk stands on open lobby floor');
  assert.ok(Math.hypot(KIOSK_POS.x - tileToWorld(SPAWN_TILES[0]![0], SPAWN_TILES[0]![1]).x, KIOSK_POS.z - tileToWorld(SPAWN_TILES[0]![0], SPAWN_TILES[0]![1]).z) <= CHECKPOINT_RANGE, 'first spawn is within reach of the kiosk');
  assert.ok(Math.hypot(GATE_POS.x - GATE_POS.x, GATE_POS.z - (LOBBY_GATE_Z + DETECTION.playerRadius)) <= CHECKPOINT_RANGE, 'gate reader is reachable from the turnstile');
  assert.ok(GATE_POS.x > LOBBY_GATE_X_MIN && GATE_POS.x < LOBBY_GATE_X_MAX, 'gate reader sits in the turnstile lane');
  assert.ok(Math.abs(ESCAPE_POINT.z - 35) < 0.01 && !collidesCircle(ESCAPE_POINT.x, ESCAPE_POINT.z, DETECTION.playerRadius), 'basement escape point is safe office floor');

  const spawn = tileToWorld(SPAWN_TILES[0]![0], SPAWN_TILES[0]![1]);
  const blocked = { ...spawn };
  for (let i = 0; i < 30; i++) movePlayer(blocked, 0, -0.3, DETECTION.playerRadius, false);
  assert.ok(Math.abs(blocked.z - (LOBBY_GATE_Z + DETECTION.playerRadius)) < 0.02, `unbadged agent stops at the turnstile, z=${blocked.z}`);
  // Can still slide east/west along the barrier and return into the entry lobby.
  const bx = blocked.x;
  for (let i = 0; i < 10; i++) movePlayer(blocked, 0.2, -0.2, DETECTION.playerRadius, false);
  assert.ok(blocked.x > bx + 1.4, 'slides along the gate');
  assert.ok(blocked.z >= LOBBY_GATE_Z + DETECTION.playerRadius - 0.02);
  movePlayer(blocked, 0, 0.8, DETECTION.playerRadius, false);
  assert.ok(blocked.z > LOBBY_GATE_Z + 0.7, 'free to move back into the lobby');
  // With a scanned badge, the same northward path opens up.
  const cleared = { ...spawn };
  for (let i = 0; i < 30; i++) movePlayer(cleared, 0, -0.3, DETECTION.playerRadius, true);
  assert.ok(cleared.z < LOBBY_GATE_Z - 3, `badged agent walks through, z=${cleared.z}`);
});

test('every clue spot is on walkable floor and mystery contracts pick three distinct deterministic clues', () => {
  assert.ok(CLUE_SPOTS.length >= 10);
  for (const spot of CLUE_SPOTS) {
    assert.equal(isBlockingChar(MAP_ROWS[spot.row]![spot.col]!), false, `${spot.id} clue tile must be walkable`);
    assert.equal(collidesCircle(spot.x, spot.z, DETECTION.playerRadius), false, `${spot.id} clue must not sit inside furniture`);
    const p = tileToWorld(spot.col, spot.row);
    assert.equal(spot.x, p.x);
    assert.equal(spot.z, p.z);
    assert.ok(CLUE_RANGE > DETECTION.playerRadius);
  }
  const a = pickClueSpots('chad', 2);
  const b = pickClueSpots('chad', 2);
  assert.deepEqual(a.map((s) => s.id), b.map((s) => s.id), 'same target + contract number -> same clues');
  assert.equal(new Set(a.map((s) => s.id)).size, 3);
  const c = pickClueSpots('brenda', 3);
  assert.notDeepEqual(a.map((s) => s.id), c.map((s) => s.id));
  assert.ok(zoneNameAtTile(4, 3).includes('Break'));
});

test('every playable agent and target has a backstory, and agents have unique ids', () => {
  assert.ok(AGENT_DEFS.length >= 6);
  assert.equal(new Set(AGENT_DEFS.map((a) => a.id)).size, AGENT_DEFS.length);
  for (const agent of AGENT_DEFS) {
    assert.ok(agent.backstory.length > 30, `${agent.id} backstory`);
    assert.ok(agent.motive.length > 20, `${agent.id} motive`);
    assert.ok(agent.name.length <= 14, 'agent names fit the display limit');
    assert.equal(agentDefById(agent.id)?.name, agent.name);
  }
  for (const npc of NPC_DEFS) {
    assert.ok(npc.bio.length > 20, `${npc.id} bio`);
    assert.ok(npc.sin.length > 15, `${npc.id} sin`);
  }
  assert.equal(sanitizeAgentId('wrench'), 'wrench');
  assert.equal(sanitizeAgentId('nope'), 'mango');
});

test('names and room codes are sanitized for the wire', () => {
  assert.equal(sanitizeName('  <b>Agent   Mango!!</b>  '), 'bAgent Mangob');
  assert.equal(sanitizeName(''), 'Temp');
  assert.equal(sanitizeName('A'.repeat(40)).length, 14);
  assert.equal(sanitizeRoom(' synergy-hq '), 'SYNERGY-HQ');
  assert.equal(sanitizeRoom('room 42!'), 'ROOM42');
  assert.equal(sanitizeRoom(''), 'SYNERGY');
});
