import * as THREE from 'three';
import type { JailAction } from '../../shared/contracts';
import { makeCanvasTexture, outlineGroup, toonMat } from './materials';

/** Basement set lives far from the office floor so both can share one scene. */
export const BASEMENT = {
  x: 160,
  z: 8,
  cellMinX: -6.9,
  cellMaxX: -0.9,
  backZ: -5.1,
  barZ: 0.55,
  playerX: -3.9,
  playerZ: -1.25,
  guardX: 1.35,
  guardZ: 1.55,
  focusX: -2.7,
  focusZ: -0.35,
  ductX: -1.65,
  ductZ: -4.15,
  escapeDoorX: -2.2,
  escapeDoorZ: 0.2,
} as const;

const BOX = new THREE.BoxGeometry(1, 1, 1);

function shade(hex: string, lightness: number): string {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, lightness);
  return '#' + c.getHexString();
}

function box(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  color: string,
  x: number,
  y: number,
  z: number,
  cast = true,
): THREE.Mesh {
  const mesh = new THREE.Mesh(BOX, toonMat(color));
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function glow(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  color: string,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    BOX,
    new THREE.MeshBasicMaterial({ color, toneMapped: false }),
  );
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function labelPlane(
  parent: THREE.Object3D,
  text: string,
  sub: string,
  bg: string,
  fg: string,
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
  ry = 0,
): void {
  const tex = makeCanvasTexture(768, 320, (ctx, W, H) => {
    ctx.fillStyle = '#241c3a';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = bg;
    ctx.fillRect(14, 14, W - 28, H - 28);
    ctx.strokeStyle = '#241c3a';
    ctx.lineWidth = 12;
    ctx.strokeRect(14, 14, W - 28, H - 28);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '400 132px "Lilita One", "Arial Black", Impact, sans-serif';
    ctx.fillText(text, W / 2, H * 0.4);
    ctx.font = '900 48px "Nunito", Arial, sans-serif';
    ctx.fillText(sub, W / 2, H * 0.76);
  });
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }),
  );
  mesh.position.set(x, y, z);
  mesh.rotation.y = ry;
  parent.add(mesh);
}

export interface BasementPose {
  x: number;
  z: number;
  yaw: number;
  scale: number;
}

/** The basement holding area: a barred cell, a security nook, and an always-open duct. */
export class BasementWorld {
  readonly group = new THREE.Group();
  private doorPivot!: THREE.Group;
  private doorOpen = 0;
  private doorTarget = 0;
  private time = 0;
  private lamp!: THREE.PointLight;
  private lampGlow!: THREE.MeshBasicMaterial;
  private monitorMat!: THREE.MeshBasicMaterial;
  private ventMat!: THREE.MeshBasicMaterial;

  constructor() {
    this.group.name = 'basement-holding';
    this.group.visible = false;
    this.build();
  }

  get focus(): { x: number; z: number } {
    return { x: BASEMENT.x + BASEMENT.focusX, z: BASEMENT.z + BASEMENT.focusZ };
  }

  get playerAnchor(): { x: number; z: number } {
    return { x: BASEMENT.x + BASEMENT.playerX, z: BASEMENT.z + BASEMENT.playerZ };
  }

  get guardAnchor(): { x: number; z: number; yaw: number } {
    const gx = BASEMENT.x + BASEMENT.guardX;
    const gz = BASEMENT.z + BASEMENT.guardZ;
    const px = BASEMENT.x + BASEMENT.playerX;
    const pz = BASEMENT.z + BASEMENT.playerZ;
    return { x: gx, z: gz, yaw: Math.atan2(px - gx, pz - gz) };
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  setDoorOpenness(value: number): void {
    this.doorTarget = Math.max(0, Math.min(1, value));
  }

  /** Where the jailed agent's rig should be while lockup/cell/escape animations play. */
  playerPose(action: JailAction | null, progress: number): BasementPose {
    const bx = BASEMENT.x;
    const bz = BASEMENT.z;
    if (action === 'duct') {
      const t = Math.max(0, Math.min(1, progress));
      const x = bx + BASEMENT.playerX + (BASEMENT.ductX - BASEMENT.playerX) * t;
      const z = bz + BASEMENT.playerZ + (BASEMENT.ductZ - BASEMENT.playerZ) * t;
      return { x, z, yaw: Math.PI, scale: 0.88 * (1 - 0.72 * Math.max(0, (t - 0.55) / 0.45)) };
    }
    if (action === 'key' || action === 'phone') {
      const t = Math.max(0, Math.min(1, progress));
      const x = bx + BASEMENT.playerX + (BASEMENT.escapeDoorX - BASEMENT.playerX) * t * 0.55;
      const z = bz + BASEMENT.playerZ + (BASEMENT.escapeDoorZ - BASEMENT.playerZ) * t * 0.55;
      return { x, z, yaw: 0.1, scale: 0.88 };
    }
    return { x: bx + BASEMENT.playerX, z: bz + BASEMENT.playerZ, yaw: 0, scale: 0.88 };
  }

  private build(): void {
    const { x: bx, z: bz } = BASEMENT;
    this.buildFloorAndWalls();
    this.buildCeiling();
    this.buildCell();
    this.buildSecurityNook();
    this.buildLamp();
    // One outline pass for the whole set (after every mesh exists).
    outlineGroup(this.group, 1.03, 260);
  }

  private buildFloorAndWalls(): void {
    const { x: bx, z: bz } = BASEMENT;

    // Cutaway diorama base + checker floor.
    box(this.group, 18.2, 0.6, 13.4, '#2a223f', bx, -0.44, bz, false);
    box(this.group, 17.4, 0.16, 12.4, '#4a4564', bx, -0.08, bz, false);
    const floorGeo = new THREE.BoxGeometry(1.55, 0.05, 1.55);
    const floorMat = toonMat('#ffffff');
    const tiles = new THREE.InstancedMesh(floorGeo, floorMat, 11 * 8);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let ti = 0;
    for (let rz = 0; rz < 8; rz++) {
      for (let rx = 0; rx < 11; rx++) {
        dummy.position.set(bx - 7.75 + rx * 1.55, 0.025, bz - 5.4 + rz * 1.55);
        dummy.updateMatrix();
        tiles.setMatrixAt(ti, dummy.matrix);
        tiles.setColorAt(ti, color.set((rx + rz) % 2 === 0 ? '#625d80' : '#56516f'));
        ti++;
      }
    }
    tiles.instanceColor!.needsUpdate = true;
    tiles.receiveShadow = true;
    this.group.add(tiles);

    // Back + side walls (front is cut away for the camera).
    const wall = '#5b5578';
    box(this.group, 17.6, 3.9, 0.6, wall, bx, 1.95, bz - 5.35, false);
    box(this.group, 0.6, 3.9, 12.2, shade(wall, -0.04), bx - 8.3, 1.95, bz, false);
    box(this.group, 0.6, 3.9, 12.2, shade(wall, -0.04), bx + 8.3, 1.95, bz, false);
    // Cinderblock grooves on the back wall.
    for (let row = 0; row < 6; row++) {
      box(this.group, 17.4, 0.07, 0.1, '#4a4564', bx, 0.55 + row * 0.56, bz - 5.0, false);
    }
    // Cutaway ledge trim along the front.
    box(this.group, 17.6, 0.5, 0.35, '#3a3459', bx, 0.25, bz + 5.9, false);
    box(this.group, 17.6, 0.08, 0.42, '#8e86b8', bx, 0.54, bz + 5.9, false);
  }

  private buildCeiling(): void {
    const { x: bx, z: bz } = BASEMENT;
    // Ceiling beams + pipes.
    for (const px of [-6.2, -1.6, 3.0, 7.0]) {
      box(this.group, 0.32, 0.34, 12.1, '#3a3459', bx + px, 3.85, bz, false);
    }
    const pipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.12, 12, 8),
      toonMat('#7e8a99'),
    );
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(bx - 7.55, 3.3, bz);
    this.group.add(pipe);
    const pipe2 = pipe.clone();
    pipe2.position.set(bx + 7.55, 3.42, bz);
    pipe2.scale.set(0.7, 1, 0.7);
    this.group.add(pipe2);
  }

  private buildCell(): void {
    const { x: bx, z: bz, barZ, cellMinX, cellMaxX } = BASEMENT;
    const frontZ = bz + barZ;
    const cellW = cellMaxX - cellMinX;
    const cellCx = bx + (cellMinX + cellMaxX) / 2;

    // Cell floor paint (different tint from corridor).
    box(this.group, cellW - 0.15, 0.035, 4.4, '#4d5670', cellCx, 0.07, bz - 1.55, false);

    // Bars: fixed left section + hinged door section.
    const barColor = '#2f2b45';
    const barGeo = new THREE.CylinderGeometry(0.065, 0.065, 2.95, 8);
    const barMat = toonMat(barColor);
    const addBar = (parent: THREE.Object3D, x: number) => {
      const m = new THREE.Mesh(barGeo, barMat);
      m.position.set(x, 1.5, 0);
      m.castShadow = true;
      parent.add(m);
    };
    const fixed = new THREE.Group();
    fixed.position.set(0, 0, frontZ);
    this.group.add(fixed);
    const doorWest = bx - 2.15;
    const doorEast = bx - 0.98;
    for (let x = bx + cellMinX + 0.08; x < doorWest - 0.06; x += 0.46) addBar(fixed, x);
    // top + bottom rails for fixed section.
    const fixedW = doorWest - (bx + cellMinX);
    const fixedCx = bx + cellMinX + fixedW / 2;
    box(fixed, fixedW, 0.12, 0.14, '#3b3658', fixedCx, 2.92, 0, false);
    box(fixed, fixedW, 0.12, 0.14, '#3b3658', fixedCx, 0.16, 0, false);
    box(fixed, fixedW, 0.07, 0.08, '#3b3658', fixedCx, 1.5, 0, false);

    // Hinged door panel.
    this.doorPivot = new THREE.Group();
    this.doorPivot.position.set(doorEast, 0, frontZ);
    this.group.add(this.doorPivot);
    const doorW = doorEast - doorWest;
    for (let i = 1; i <= 3; i++) {
      const m = new THREE.Mesh(barGeo, barMat);
      m.position.set(-(doorW * i) / 4, 1.5, 0);
      m.castShadow = true;
      this.doorPivot.add(m);
    }
    box(this.doorPivot, doorW, 0.14, 0.16, '#ffcc33', -doorW / 2, 2.92, 0, false);
    box(this.doorPivot, doorW, 0.14, 0.16, '#ffcc33', -doorW / 2, 0.16, 0, false);
    box(this.doorPivot, doorW, 0.08, 0.1, '#ffcc33', -doorW / 2, 1.5, 0, false);
    // Big padlock on the door.
    box(this.doorPivot, 0.26, 0.3, 0.16, '#ffcc33', -doorW * 0.74, 1.15, 0.04, false);
    const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.035, 6, 12, Math.PI), toonMat('#bfc6d9'));
    shackle.position.set(-doorW * 0.74, 1.3, 0.06);
    this.doorPivot.add(shackle);
    box(this.doorPivot, 0.34, 0.2, 0.2, '#2f2b45', doorEast - bx, 1.15, 0, false);

    // Right side wall of cell (bars return toward back wall) + left solid wall.
    const sideBars = new THREE.Group();
    sideBars.position.set(bx + cellMaxX, 0, frontZ - 2.2);
    this.group.add(sideBars);
    for (let z = -2.0; z <= 2.0; z += 0.55) {
      const m = new THREE.Mesh(barGeo, barMat);
      m.position.set(0, 1.5, z);
      m.castShadow = true;
      sideBars.add(m);
    }
    box(sideBars, 0.12, 0.12, 4.3, '#3b3658', 0, 2.92, 0, false);
    box(sideBars, 0.12, 0.12, 4.3, '#3b3658', 0, 0.16, 0, false);
    box(this.group, 0.28, 3.0, 4.3, '#4a456b', bx + cellMinX - 0.05, 1.5, bz - 1.75, false);

    // Top sign above the bars.
    labelPlane(this.group, 'HOLDING CELL B-2', 'SYNERGY DYNAMICS · SUBLEVEL 2', '#ffcc33', '#241c3a', 4.2, 1.05, bx - 2.8, 3.35, bz - 4.6);

    // Cot against the west wall.
    const cotX = bx - 5.75;
    const cotZ = bz - 2.55;
    box(this.group, 1.05, 0.22, 3.2, '#3a3657', cotX, 0.45, cotZ);
    for (const lx of [-0.42, 0.42]) {
      for (const lz of [-1.45, 1.45]) {
        box(this.group, 0.1, 0.4, 0.1, '#2b2744', cotX + lx, 0.2, cotZ + lz);
      }
    }
    box(this.group, 0.96, 0.2, 3.05, '#d5d1ec', cotX, 0.65, cotZ);
    box(this.group, 0.78, 0.16, 0.62, '#fff6e3', cotX - 0.05, 0.8, cotZ + 1.15);
    box(this.group, 0.98, 0.11, 1.55, '#7a5cff', cotX, 0.79, cotZ - 0.5, false);
    box(this.group, 0.99, 0.05, 0.22, '#a78bfa', cotX, 0.84, cotZ + 0.18, false);

    // Toilet in the back-left corner.
    const tX = bx - 6.0;
    const tZ = bz - 4.0;
    box(this.group, 0.52, 0.84, 0.3, '#e6e9f5', tX, 0.92, tZ - 0.28);
    box(this.group, 0.6, 0.14, 0.34, '#c8cde0', tX, 1.38, tZ - 0.28);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.24, 0.42, 14), toonMat('#eef1fb'));
    bowl.position.set(tX, 0.42, tZ + 0.08);
    bowl.castShadow = true;
    this.group.add(bowl);
    const seat = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.065, 8, 18), toonMat('#cfd4e6'));
    seat.rotation.x = Math.PI / 2;
    seat.position.set(tX, 0.66, tZ + 0.08);
    this.group.add(seat);
    box(this.group, 0.4, 0.1, 0.3, '#8e86b8', tX, 0.06, tZ + 0.08, false);
    // Toilet paper roll.
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 12), toonMat('#fffdf5'));
    roll.rotation.z = Math.PI / 2;
    roll.position.set(tX + 0.52, 1.05, tZ - 0.1);
    this.group.add(roll);

    // Tiny high barred window with a moonlit sky.
    box(this.group, 1.35, 0.92, 0.14, '#2b2744', bx - 3.8, 2.92, bz - 4.99, false);
    const windowTex = makeCanvasTexture(256, 160, (ctx, w, h) => {
      const grd = ctx.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, '#18214d');
      grd.addColorStop(1, '#42559a');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff1b8';
      ctx.beginPath();
      ctx.arc(w * 0.72, h * 0.32, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      for (const [sx, sy] of [[30, 30], [80, 62], [120, 24], [54, 92]] as const) {
        ctx.beginPath();
        ctx.arc(sx, sy, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    const win = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.68),
      new THREE.MeshBasicMaterial({ map: windowTex, toneMapped: false }),
    );
    win.position.set(bx - 3.8, 2.92, bz - 4.9);
    this.group.add(win);
    for (const dx of [-0.28, 0.28]) {
      box(this.group, 0.055, 0.82, 0.08, barColor, bx - 3.8 + dx, 2.92, bz - 4.86, false);
    }
    box(this.group, 1.3, 0.055, 0.08, barColor, bx - 3.8, 2.92, bz - 4.86, false);

    // The duct / vent cover — the guaranteed escape route.
    const ventX = bx + BASEMENT.ductX;
    const ventY = 1.12;
    const ventZ = bz - 4.82;
    box(this.group, 0.94, 0.74, 0.1, '#2a2640', ventX, ventY, ventZ, false);
    this.ventMat = new THREE.MeshBasicMaterial({ color: '#ffcc33', toneMapped: false });
    const ventBlank = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.58), this.ventMat);
    ventBlank.position.set(ventX, ventY, ventZ + 0.06);
    this.group.add(ventBlank);
    for (let i = 0; i < 6; i++) {
      box(this.group, 0.8, 0.045, 0.07, '#4a4564', ventX, ventY - 0.24 + i * 0.096, ventZ + 0.1, false);
    }
    for (const dx of [-0.39, 0.39]) box(this.group, 0.05, 0.62, 0.07, '#4a4564', ventX + dx, ventY, ventZ + 0.1, false);
    // Duct pipe leaving the vent and running up the wall.
    box(this.group, 0.86, 0.42, 0.36, '#8a94a8', ventX, ventY + 0.62, ventZ, false);
    box(this.group, 0.8, 0.36, 2.5, '#7e8a9e', ventX, 2.55, bz - 3.7, false);
    // A shove-aside crate below the vent.
    box(this.group, 0.7, 0.44, 0.56, '#b9844f', ventX + 0.86, 0.26, bz - 4.1);
    box(this.group, 0.72, 0.06, 0.58, '#d8a163', ventX + 0.86, 0.5, bz - 4.1, false);

    // Tally marks scratched into the wall.
    const tallyTex = makeCanvasTexture(256, 192, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255,246,227,0.55)';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      for (let g = 0; g < 3; g++) {
        const gx = 24 + g * 76;
        for (let i = 0; i < 4; i++) {
          ctx.beginPath();
          ctx.moveTo(gx + i * 13, 50 + (i % 2) * 3);
          ctx.lineTo(gx + i * 13 + 4, 140);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(gx - 8, 128);
        ctx.lineTo(gx + 56, 62);
        ctx.stroke();
      }
    });
    const tally = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.82),
      new THREE.MeshBasicMaterial({ map: tallyTex, transparent: true, toneMapped: false }),
    );
    tally.position.set(bx - 2.5, 1.55, bz - 4.93);
    this.group.add(tally);
  }

  private buildSecurityNook(): void {
    const { x: bx, z: bz } = BASEMENT;

    // Security desk on the right with a CRT monitor and snacks.
    const dx = bx + 4.4;
    const dz = bz - 2.2;
    box(this.group, 3.0, 0.16, 1.25, '#e9a55a', dx, 0.86, dz);
    box(this.group, 2.8, 0.62, 1.08, '#8c5a3c', dx, 0.5, dz);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        box(this.group, 0.14, 0.78, 0.14, '#3d2a21', dx + sx * 1.28, 0.39, dz + sz * 0.48);
      }
    }
    // Monitor.
    const mon = new THREE.Group();
    mon.position.set(dx - 0.45, 0.95, dz - 0.08);
    mon.rotation.y = 0.2;
    box(mon, 1.05, 0.72, 0.16, '#2a2648', 0, 0.55, 0);
    this.monitorMat = new THREE.MeshBasicMaterial({ color: '#7df9ff', toneMapped: false });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.56), this.monitorMat);
    screen.position.set(0, 0.55, 0.09);
    mon.add(screen);
    box(mon, 0.34, 0.22, 0.22, '#2a2648', 0, 0.13, 0);
    this.group.add(mon);
    // Keyboard, mug, donut box.
    box(this.group, 0.72, 0.07, 0.28, '#fff3dc', dx - 0.4, 0.97, dz + 0.38, false);
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.22, 12), toonMat('#ff5d73'));
    mug.position.set(dx + 0.5, 1.04, dz + 0.25);
    mug.castShadow = true;
    this.group.add(mug);
    box(this.group, 0.7, 0.2, 0.45, '#ff8fa3', dx + 0.95, 1.03, dz - 0.2);
    for (const ox of [-0.2, 0.02, 0.24]) {
      const donut = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.042, 8, 14), toonMat(ox < 0 ? '#ffcc33' : '#8b5a3c'));
      donut.rotation.x = Math.PI / 2;
      donut.position.set(dx + 0.95 + ox, 1.16, dz - 0.2);
      this.group.add(donut);
    }
    // Guard chair.
    const chair = new THREE.Group();
    chair.position.set(dx - 0.5, 0, dz - 0.9);
    chair.rotation.y = 0.15;
    box(chair, 0.8, 0.14, 0.76, '#3d345e', 0, 0.58, 0);
    box(chair, 0.8, 0.86, 0.16, '#3d345e', 0, 1.02, -0.34);
    box(chair, 0.2, 0.55, 0.2, '#ffcc33', 0, 0.3, 0);
    box(chair, 0.72, 0.08, 0.72, '#ffcc33', 0, 0.06, 0);
    this.group.add(chair);

    // Stairwell to the office (right edge).
    const sx = bx + 7.1;
    const sz = bz - 1.9;
    box(this.group, 1.9, 0.22, 4.2, '#3a3459', sx, 0.11, sz, false);
    for (let i = 0; i < 5; i++) {
      box(this.group, 1.8, 0.24, 0.7, i % 2 === 0 ? '#8c79c4' : '#7f6bb8', sx, 0.3 + i * 0.28, sz - 1.5 + i * 0.68);
    }
    box(this.group, 0.16, 1.15, 4.2, '#ffcc33', sx - 0.95, 0.72, sz, false);
    box(this.group, 0.16, 1.15, 4.2, '#ffcc33', sx + 0.95, 0.72, sz, false);
    labelPlane(this.group, 'TO OFFICE ↑', 'STAIRS · AUTHORIZED STAFF ONLY', '#3dd6c6', '#241c3a', 2.7, 1.1, sx, 2.65, bz - 4.92);

    // A few background crates & mop bucket for cartoon clutter.
    box(this.group, 1.05, 0.95, 1.0, '#c98d52', bx + 6.35, 0.48, bz + 2.5);
    box(this.group, 0.92, 0.07, 0.88, '#e4b071', bx + 6.35, 0.98, bz + 2.5, false);
    box(this.group, 0.72, 0.62, 0.72, '#b07a43', bx + 6.4, 1.33, bz + 2.46);
    const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.28, 0.55, 12), toonMat('#3dd6c6'));
    bucket.position.set(bx + 2.6, 0.28, bz + 4.2);
    bucket.castShadow = true;
    this.group.add(bucket);
    const mop = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.2, 8), toonMat('#c98d52'));
    mop.position.set(bx + 2.85, 1.35, bz + 4.35);
    mop.rotation.z = -0.25;
    mop.rotation.x = 0.15;
    this.group.add(mop);

    // Yellow hazard line in front of the bars.
    box(this.group, 7.0, 0.035, 0.18, '#ffcc33', bx - 3.4, 0.075, bz + 0.95, false);
  }

  private buildLamp(): void {
    const { x: bx, z: bz } = BASEMENT;
    const lx = bx - 3.2;
    const lz = bz + 0.4;
    // Hanging chain + shade over the cell front.
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 6), toonMat('#2a2640'));
    chain.position.set(lx, 3.95, lz);
    this.group.add(chain);
    const shadeMesh = new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.5, 16, 1, true), toonMat('#3a3459'));
    shadeMesh.position.set(lx, 3.15, lz);
    shadeMesh.rotation.x = Math.PI;
    this.group.add(shadeMesh);
    this.lampGlow = new THREE.MeshBasicMaterial({ color: '#fff1b8', toneMapped: false });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), this.lampGlow);
    bulb.position.set(lx, 2.9, lz);
    this.group.add(bulb);

    const light = new THREE.PointLight(0xffd59a, 26, 24, 1.6);
    light.position.set(lx, 2.7, lz + 0.6);
    this.group.add(light);
    this.lamp = light;

    const cool = new THREE.PointLight(0x8fc7ff, 12, 20, 1.8);
    cool.position.set(bx + 4.6, 3.0, bz - 0.8);
    this.group.add(cool);
  }

  update(dt: number): void {
    this.time += dt;
    // Flickering bulb.
    const flicker =
      Math.sin(this.time * 17.3) * 0.06 +
      (Math.sin(this.time * 2.1) > 0.94 ? -0.75 : 0) +
      (Math.sin(this.time * 7.7 + 1.3) > 0.98 ? -0.45 : 0);
    this.lamp.intensity = Math.max(4, 26 * (1 + flicker));
    this.lampGlow.color.setHex(flicker < -0.3 ? 0x9a8a70 : 0xfff1b8);
    this.monitorMat.color.setHex(Math.sin(this.time * 9) > 0 ? 0x7df9ff : 0x5cd6e8);
    // Subtle pulse on the duct glow so it draws the eye.
    const glow = 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(this.time * 4.2));
    this.ventMat.color.setRGB(1 * glow, 0.8 * glow, 0.2 * glow);
    this.doorOpen += (this.doorTarget - this.doorOpen) * Math.min(1, dt * 5.5);
    this.doorPivot.rotation.y = -this.doorOpen * 1.25;
  }
}
