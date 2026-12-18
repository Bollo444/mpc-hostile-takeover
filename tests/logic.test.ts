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
  AREA_IDS,
  BACK_DOOR,
  ESCAPE_POINT,
  EXTRACT_CENTER,
  FRONT_DOOR,
  GATE_POS,
  KIOSK_POS,
  LOBBY_GATE_X_MAX,
  LOBBY_GATE_X_MIN,
  LOBBY_GATE_Z,
  SPAWN_TILES,
  TILE,
  TRAVEL_POINTS,
  areaDef,
  blocksVisionAt,
  charAt,
  collidesCircle,
  findPath,
  inExtractionZone,
  isBlockingChar,
  isExteriorCell,
  isWalkableTile,
  moveCircle,
  movePlayer,
  tileToWorld,
  traceLine,
  travelPointNear,
  type AreaId,
} from '../shared/map';
import { AGENT_DEFS, GUARD_DEFS, NPC_DEFS, agentDefById, sanitizeAgentId } from '../shared/roster';
import { sanitizeName, sanitizeRoom } from '../shared/protocol';

test('all three areas have valid grids and every walkable tile is reachable from spawn', () => {
  const counts: Record<AreaId, number> = { ground: 0, floor2: 0, floor3: 0 };
  for (const area of AREA_IDS) {
    const def = areaDef(area);
    assert.equal(def.rows.length, def.rowsCount, `${area} row count`);
    for (const row of def.rows) assert.equal(row.length, def.cols, `${area} row width`);
    assert.equal(def.cols >= 40, true);

    const [sc, sr] = area === 'ground' ? SPAWN_TILES[0]! : ([20, 22] as const);
    assert.equal(isWalkableTile(sc, sr, area), true, `${area} start tile must be walkable`);
    const queue: Array<[number, number]> = [[sc, sr]];
    const seen = new Set<string>([`${sc},${sr}`]);
    while (queue.length) {
      const [col, row] = queue.shift()!;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nc = col + dc;
        const nr = row + dr;
        const key = `${nc},${nr}`;
        if (!seen.has(key) && isWalkableTile(nc, nr, area)) {
          seen.add(key);
          queue.push([nc, nr]);
        }
      }
    }
    let walkable = 0;
    for (let row = 0; row < def.rowsCount; row++) {
      for (let col = 0; col < def.cols; col++) {
        if (!isWalkableTile(col, row, area)) continue;
        walkable++;
        assert.ok(seen.has(`${col},${row}`), `${area} tile ${col},${row} should be reachable`);
      }
    }
    counts[area] = walkable;
    assert.equal(def.rowsCount >= 26, true);
  }
  assert.ok(counts.ground > 2000, `ground floor should be much larger than before (${counts.ground})`);
  assert.ok(counts.floor2 > 600 && counts.floor3 > 600, `upper floors should be substantial (${counts.floor2}, ${counts.floor3})`);

  const start = tileToWorld(SPAWN_TILES[0]![0], SPAWN_TILES[0]![1]);
  assert.ok(findPath(start.x, start.z, 13, 15, 'ground'));
  assert.equal(collidesCircle(start.x, start.z, 0.45, 'ground'), false);
  // The exterior loop connects the front plaza around the building to the rear service lane.
  assert.ok(findPath(start.x, start.z, 33, 36, 'ground'), 'front plaza is reachable from the lobby spawn');
  assert.ok(findPath(start.x, start.z, 20, 5, 'ground'), 'back lot is reachable by walking around the building');
});

test('extraction zone covers the lobby elevator tiles, rejects other rooms, and only exists on the ground floor', () => {
  assert.equal(inExtractionZone(EXTRACT_CENTER.x, EXTRACT_CENTER.z), true);
  assert.equal(inExtractionZone(EXTRACT_CENTER.x + 1.4, EXTRACT_CENTER.z, 'ground'), true);
  assert.equal(inExtractionZone(EXTRACT_CENTER.x, EXTRACT_CENTER.z - 1.2, 'ground'), true);
  const breakRoom = tileToWorld(13, 15);
  assert.equal(inExtractionZone(breakRoom.x, breakRoom.z), false);
  const lobbyCorner = tileToWorld(25, 33);
  assert.equal(inExtractionZone(lobbyCorner.x, lobbyCorner.z), false);
  assert.equal(inExtractionZone(EXTRACT_CENTER.x, EXTRACT_CENTER.z, 'floor2'), false);
  assert.equal(inExtractionZone(EXTRACT_CENTER.x, EXTRACT_CENTER.z, 'floor3'), false);
});

test('elevator travel points connect all three floors and land on safe floor', () => {
  for (const area of AREA_IDS) {
    const points = TRAVEL_POINTS.filter((tp) => tp.area === area);
    assert.ok(points.length >= 2, `${area} needs elevator doors`);
    for (const tp of points) {
      assert.ok(AREA_IDS.includes(tp.destArea));
      const col = Math.floor(tp.destX / TILE);
      const row = Math.floor(tp.destZ / TILE);
      assert.equal(isWalkableTile(col, row, tp.destArea), true, `${tp.id} lands on walkable tile`);
      assert.equal(
        collidesCircle(tp.destX, tp.destZ, DETECTION.playerRadius, tp.destArea),
        false,
        `${tp.id} landing fits the player circle`,
      );
      assert.equal(travelPointNear(tp.area, tp.x, tp.z)?.id, tp.id);
    }
  }
  assert.equal(travelPointNear('ground', 51, 63)?.destArea, 'floor2');
  assert.equal(travelPointNear('ground', 51, 67)?.destArea, 'floor3');
  assert.equal(travelPointNear('floor2', 33, 45)?.destArea, 'ground');
  assert.equal(travelPointNear('floor3', 47, 45)?.destArea, 'floor2');
  assert.equal(travelPointNear('ground', 0, 0), null);
  // Ground elevator bank is inside the entry lobby, so unbadged agents cannot sneak upstairs.
  for (const tp of TRAVEL_POINTS.filter((t) => t.area === 'ground')) {
    assert.ok(tp.z > LOBBY_GATE_Z);
  }
});

test('the front entrance opens onto the grounds and the back staff door is solid', () => {
  const doorCol = Math.floor(FRONT_DOOR.x / TILE);
  const doorRow = Math.floor(FRONT_DOOR.z / TILE);
  assert.equal(isBlockingChar(charAt(doorCol, doorRow, 'ground')), false, 'front door gap is walkable');
  const frontLanding = tileToWorld(doorCol, Math.floor(FRONT_DOOR.outsideZ / TILE));
  assert.equal(isWalkableTile(doorCol, Math.floor(FRONT_DOOR.outsideZ / TILE), 'ground'), true);
  const start = tileToWorld(SPAWN_TILES[0]![0], SPAWN_TILES[0]![1]);
  assert.ok(findPath(start.x, start.z, doorCol, Math.floor(FRONT_DOOR.outsideZ / TILE), 'ground'));
  assert.ok(collidesCircle(frontLanding.x, frontLanding.z, DETECTION.playerRadius, 'ground') === false);

  const backCol = Math.floor(BACK_DOOR.x / TILE);
  const backRow = Math.floor(BACK_DOOR.z / TILE);
  assert.equal(isBlockingChar(charAt(backCol, backRow, 'ground')), true, 'back staff door stays locked');

  // Open grass/pavement behind the building, including the loading dock and garden.
  for (const [col, row] of [[20, 5], [33, 8], [10, 3], [45, 6]] as const) {
    assert.equal(isExteriorCell('ground', col, row), true, `tile ${col},${row} is outside the building`);
    assert.equal(isWalkableTile(col, row, 'ground'), true, `tile ${col},${row} is walkable back lot`);
  }
  assert.equal(isExteriorCell('floor2', 5, 5), false);
});

test('every NPC and guard patrol leg is walkable in its own area and pathfindable', () => {
  const npcAreas = new Set<string>();
  for (const def of NPC_DEFS) {
    npcAreas.add(def.area);
    assert.ok(def.route.length >= 2, `${def.id} needs a route`);
    for (let i = 0; i < def.route.length; i++) {
      const [col, row] = def.route[i]!;
      assert.equal(
        isBlockingChar(charAt(col, row, def.area)),
        false,
        `${def.id} waypoint ${i} (${col},${row}) must be floor in ${def.area}`,
      );
      const [nc, nr] = def.route[(i + 1) % def.route.length]!;
      const from = tileToWorld(col, row);
      const path = findPath(from.x, from.z, nc, nr, def.area);
      assert.ok(path !== null, `${def.id} has no path from (${col},${row}) to (${nc},${nr}) in ${def.area}`);
    }
  }
  for (const def of GUARD_DEFS) {
    assert.ok(def.route.length >= 2, `${def.id} needs a route`);
    for (let i = 0; i < def.route.length; i++) {
      const [col, row] = def.route[i]!;
      assert.equal(
        isBlockingChar(charAt(col, row, def.area)),
        false,
        `${def.id} waypoint ${i} (${col},${row}) must be floor in ${def.area}`,
      );
      const [nc, nr] = def.route[(i + 1) % def.route.length]!;
      const from = tileToWorld(col, row);
      const path = findPath(from.x, from.z, nc, nr, def.area);
      assert.ok(path !== null, `${def.id} has no path from (${col},${row}) to (${nc},${nr}) in ${def.area}`);
    }
  }
  assert.ok(NPC_DEFS.length >= 18, 'a bigger office needs more coworkers');
  assert.ok(GUARD_DEFS.length >= 6, 'more floors and grounds need more security');
  for (const area of AREA_IDS) {
    assert.ok(NPC_DEFS.some((n) => n.area === area), `NPCs on ${area}`);
    assert.ok(GUARD_DEFS.some((g) => g.area === area), `guards on ${area}`);
  }
  assert.equal(npcAreas.size, 3);
});

test('traceLine: walls and outdoor trees block vision, low cover does not, crouch-cover logic gets the right flags', () => {
  // Low cover: boardroom table tiles at rows 25-26, col 35, viewed from the south aisle.
  const low = traceLine(71, 55, 71, 49);
  assert.equal(low.hitWall, false);
  assert.equal(low.hitLow, true);

  // Full building wall at row 10 between the back lot and the north corridor.
  const wall = traceLine(41, 16, 41, 24);
  assert.equal(wall.hitWall, true);
  assert.ok(wall.distance > 3.5 && wall.distance <= 5.01, `wall distance ${wall.distance}`);

  // Tall outdoor tree at col 9, row 1 blocks sight; it is tall cover, not low cover.
  assert.equal(charAt(9, 1, 'ground'), 'p');
  assert.equal(blocksVisionAt('ground', 9, 1), true);
  const tree = traceLine(19, 8, 19, 2.5);
  assert.equal(tree.hitWall, true);
  assert.equal(tree.hitLow, false);

  // Interior potted plants are still low cover (they do not block standing vision).
  assert.equal(charAt(12, 12, 'ground'), 'p');
  assert.equal(blocksVisionAt('ground', 12, 12), false);

  // Clear line down the north corridor.
  const open = traceLine(30, 23, 40, 23);
  assert.equal(open.hitWall, false);
  assert.equal(open.hitLow, false);
});

test('moveCircle slides along walls and never tunnels into blocking tiles', () => {
  const pos = { x: 27, z: 31 }; // inside break room, tile (13,15); west wall at col 11 ends at x=24
  for (let i = 0; i < 30; i++) moveCircle(pos, -0.2, 0, 0.45, 'ground');
  assert.ok(pos.x >= 24.4 && pos.x <= 24.65, `stopped near wall, got x=${pos.x}`);
  assert.equal(collidesCircle(pos.x, pos.z, 0.45, 'ground'), false);
  // While pressed against the west wall, moving south still works (sliding along z).
  const beforeZ = pos.z;
  moveCircle(pos, -0.3, 0.8, 0.45, 'ground');
  assert.ok(pos.z > beforeZ + 0.4, 'should slide along the wall on the free axis');
  assert.equal(collidesCircle(pos.x, pos.z, 0.45, 'ground'), false);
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
    assert.equal(isBlockingChar(charAt(col, row, 'ground')), false, `spawn tile ${col},${row} must be walkable`);
    const p = tileToWorld(col, row);
    assert.ok(p.z > LOBBY_GATE_Z, 'agents spawn south of the ID turnstile');
    assert.equal(collidesCircle(p.x, p.z, DETECTION.playerRadius, 'ground'), false, `spawn tile ${col},${row} must fit the player circle`);
  }
  assert.equal(collidesCircle(KIOSK_POS.x, KIOSK_POS.z, 0.1, 'ground'), false, 'badge kiosk stands on open lobby floor');
  const spawn = tileToWorld(SPAWN_TILES[0]![0], SPAWN_TILES[0]![1]);
  assert.ok(Math.hypot(KIOSK_POS.x - spawn.x, KIOSK_POS.z - spawn.z) <= CHECKPOINT_RANGE, 'first spawn is within reach of the kiosk');
  assert.ok(
    Math.hypot(GATE_POS.x - GATE_POS.x, GATE_POS.z - (LOBBY_GATE_Z + DETECTION.playerRadius)) <= CHECKPOINT_RANGE,
    'gate reader is reachable from the turnstile',
  );
  assert.ok(GATE_POS.x > LOBBY_GATE_X_MIN && GATE_POS.x < LOBBY_GATE_X_MAX, 'gate reader sits in the turnstile lane');
  assert.equal(collidesCircle(ESCAPE_POINT.x, ESCAPE_POINT.z, DETECTION.playerRadius, 'ground'), false, 'basement escape point is safe office floor');

  const blocked = { ...spawn };
  for (let i = 0; i < 30; i++) movePlayer(blocked, 0, -0.3, DETECTION.playerRadius, false, 'ground');
  assert.ok(Math.abs(blocked.z - (LOBBY_GATE_Z + DETECTION.playerRadius)) < 0.02, `unbadged agent stops at the turnstile, z=${blocked.z}`);
  // Can still slide east/west along the barrier and return into the entry lobby.
  const bx = blocked.x;
  for (let i = 0; i < 10; i++) movePlayer(blocked, 0.2, -0.2, DETECTION.playerRadius, false, 'ground');
  assert.ok(blocked.x > bx + 1.0, 'slides along the gate');
  assert.ok(blocked.z >= LOBBY_GATE_Z + DETECTION.playerRadius - 0.02);
  movePlayer(blocked, 0, 0.8, DETECTION.playerRadius, false, 'ground');
  assert.ok(blocked.z > LOBBY_GATE_Z + 0.7, 'free to move back into the lobby');
  // With a scanned badge, the same northward path opens through the turnstile lane into the office.
  const cleared = { x: GATE_POS.x, z: LOBBY_GATE_Z + DETECTION.playerRadius };
  for (let i = 0; i < 30; i++) movePlayer(cleared, 0, -0.3, DETECTION.playerRadius, true, 'ground');
  assert.ok(cleared.z < LOBBY_GATE_Z - 3, `badged agent walks through, z=${cleared.z}`);
});

test('every clue spot is on walkable floor across floors and grounds, and mystery contracts pick three deterministic clues', () => {
  assert.ok(CLUE_SPOTS.length >= 30);
  const counts: Record<AreaId, number> = { ground: 0, floor2: 0, floor3: 0 };
  let outdoorSpots = 0;
  for (const spot of CLUE_SPOTS) {
    assert.ok(AREA_IDS.includes(spot.area), `${spot.id} has a valid area`);
    assert.equal(
      isBlockingChar(charAt(spot.col, spot.row, spot.area)),
      false,
      `${spot.id} clue tile must be walkable in ${spot.area}`,
    );
    assert.equal(
      collidesCircle(spot.x, spot.z, DETECTION.playerRadius, spot.area),
      false,
      `${spot.id} clue must not sit inside furniture`,
    );
    const p = tileToWorld(spot.col, spot.row);
    assert.equal(spot.x, p.x);
    assert.equal(spot.z, p.z);
    assert.ok(CLUE_RANGE > DETECTION.playerRadius);
    counts[spot.area]++;
    if (isExteriorCell(spot.area, spot.col, spot.row)) outdoorSpots++;
  }
  for (const area of AREA_IDS) assert.ok(counts[area] >= 5, `${area} should have clues (${counts[area]})`);
  assert.ok(outdoorSpots >= 3, 'some clues should be hidden out in the grounds/back lot');
  const a = pickClueSpots('chad', 2);
  const b = pickClueSpots('chad', 2);
  assert.deepEqual(a.map((s) => s.id), b.map((s) => s.id), 'same target + contract number -> same clues');
  assert.equal(new Set(a.map((s) => s.id)).size, 3);
  const c = pickClueSpots('brenda', 3);
  assert.notDeepEqual(a.map((s) => s.id), c.map((s) => s.id));
  assert.ok(zoneNameAtTile('ground', 13, 15).includes('Break'));
  assert.ok(zoneNameAtTile('floor2', 5, 4).includes('Legal'));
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
