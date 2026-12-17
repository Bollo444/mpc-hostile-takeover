import * as THREE from 'three';
import type { Outfit, HairStyle, NpcDef } from '../../shared/roster';
import { INK, makeCanvasTexture, outlineGroup, toonMat } from './materials';

export interface CharacterRig {
  root: THREE.Group;
  update: (dt: number, o: { moving: boolean; sprint?: boolean; crouch?: boolean; time?: number }) => void;
  setOpacity?: (opacity: number) => void;
  dispose?: () => void;
}

interface RigConfig {
  role: 'npc' | 'mpc' | 'guard';
  outfit: Outfit;
  shirt: string;
  accent: string;
  pants: string;
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  glasses: boolean;
  beard?: boolean;
  guardCap?: string;
  sunglasses?: boolean;
  gloves?: boolean;
  badge?: 'mpc' | 'security' | null;
  bulky?: boolean;
  scale?: number;
  seed?: number;
}

const G = {
  leg: new THREE.CapsuleGeometry(0.15, 0.34, 4, 8),
  shoe: new THREE.BoxGeometry(0.28, 0.16, 0.44),
  torso: new THREE.CapsuleGeometry(0.37, 0.46, 6, 14),
  arm: new THREE.CapsuleGeometry(0.125, 0.34, 4, 8),
  hand: new THREE.SphereGeometry(0.14, 12, 10),
  head: new THREE.SphereGeometry(0.37, 22, 18),
  hairCap: new THREE.SphereGeometry(0.395, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
  ear: new THREE.SphereGeometry(0.085, 10, 8),
  neck: new THREE.CylinderGeometry(0.14, 0.155, 0.2, 12),
  eyeWhite: new THREE.SphereGeometry(0.088, 12, 10),
  pupil: new THREE.SphereGeometry(0.042, 10, 8),
  eyeFrame: new THREE.CylinderGeometry(0.118, 0.118, 0.045, 18),
  eyeLens: new THREE.CylinderGeometry(0.092, 0.092, 0.02, 18),
  lensShine: new THREE.SphereGeometry(0.014, 6, 6),
  hairBun: new THREE.SphereGeometry(0.16, 12, 10),
  hairQuiff: new THREE.SphereGeometry(0.17, 12, 10),
  hairTail: new THREE.SphereGeometry(0.15, 12, 10),
  hairLock: new THREE.CapsuleGeometry(0.18, 0.46, 4, 8),
  nose: new THREE.SphereGeometry(0.062, 10, 8),
  button: new THREE.SphereGeometry(0.045, 10, 8),
  pendant: new THREE.SphereGeometry(0.07, 10, 8),
  collarLoop: new THREE.TorusGeometry(0.26, 0.1, 8, 16),
  beltLoop: new THREE.TorusGeometry(0.33, 0.055, 6, 16),
  box1: new THREE.BoxGeometry(1, 1, 1),
};

interface AddOptions {
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
  noOutline?: boolean;
  cast?: boolean;
}

function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  color: string,
  x: number,
  y: number,
  z: number,
  opts: AddOptions = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, toonMat(color));
  mesh.position.set(x, y, z);
  if (opts.rx) mesh.rotation.x = opts.rx;
  if (opts.ry) mesh.rotation.y = opts.ry;
  if (opts.rz) mesh.rotation.z = opts.rz;
  if (opts.sx !== undefined || opts.sy !== undefined || opts.sz !== undefined) {
    mesh.scale.set(opts.sx ?? 1, opts.sy ?? 1, opts.sz ?? 1);
  }
  if (opts.noOutline) mesh.userData.noOutline = true;
  mesh.castShadow = opts.cast ?? true;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  color: string,
  x: number,
  y: number,
  z: number,
  opts: AddOptions = {},
): THREE.Mesh {
  return addMesh(parent, G.box1, color, x, y, z, { ...opts, sx: w, sy: h, sz: d });
}

function shade(hex: string, lightness: number): string {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, lightness);
  return '#' + c.getHexString();
}

function textBadge(text: string, width: number, height: number, color: string, bg?: string): THREE.Mesh {
  const tex = makeCanvasTexture(512, 160, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    if (bg) {
      ctx.fillStyle = INKCSS;
      ctx.fillRect(6, 6, w - 12, h - 12);
      ctx.fillStyle = bg;
      ctx.fillRect(16, 16, w - 32, h - 32);
    }
    ctx.font = `900 ${Math.round(h * 0.62)}px "Arial Black", Impact, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (bg) {
      ctx.fillStyle = INKCSS;
      ctx.fillText(text, w / 2, h / 2 + 5);
    } else {
      ctx.lineWidth = 14;
      ctx.strokeStyle = INKCSS;
      ctx.lineJoin = 'round';
      ctx.strokeText(text, w / 2, h / 2 + 5);
      ctx.fillStyle = color;
      ctx.fillText(text, w / 2, h / 2 + 5);
    }
  });
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  mesh.userData.noOutline = true;
  return mesh;
}

const INKCSS = '#241c3a';

function buildRig(cfg: RigConfig): CharacterRig {
  const root = new THREE.Group();
  root.name = cfg.role;
  root.scale.setScalar(cfg.scale ?? 0.88);
  const body = new THREE.Group();
  if (cfg.bulky) body.scale.set(1.1, 1, 1.06);
  root.add(body);

  // ---- legs + shoes
  const legMat = toonMat(cfg.pants);
  const shoeMat = toonMat('#2a2238');
  const mkLeg = (side: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.19, 0.78, 0);
    body.add(pivot);
    addMesh(pivot, G.leg, cfg.pants, 0, -0.3, 0);
    addMesh(pivot, G.shoe, '#2a2238', 0, -0.67, 0.07, { sx: 1, sy: 1, sz: 1 });
    return pivot;
  };
  const legL = mkLeg(-1);
  const legR = mkLeg(1);
  void legMat;
  void shoeMat;

  // ---- torso (bean-shaped jacket / shirt)
  const torsoColor = cfg.outfit === 'overalls' ? cfg.accent : cfg.shirt;
  const torso = addMesh(body, G.torso, torsoColor, 0, 1.05, 0, { sx: 1.12, sy: 1, sz: 0.82 });
  torso.name = 'torso';

  const sleeveColor = torsoColor;
  const frontZ = 0.295;

  if (cfg.outfit === 'suit') {
    addBox(body, 0.3, 0.5, 0.07, '#fff8ec', 0, 1.22, frontZ, { noOutline: true });
    addBox(body, 0.075, 0.36, 0.05, cfg.accent, 0, 1.2, frontZ + 0.045, { noOutline: true });
    addBox(body, 0.125, 0.11, 0.07, cfg.accent, 0, 1.43, frontZ + 0.05, { noOutline: true });
    const lapel = shade(cfg.shirt, 0.1);
    addMesh(body, G.box1, lapel, -0.12, 1.39, frontZ + 0.02, { sx: 0.07, sy: 0.36, sz: 0.045, rz: -0.27, noOutline: true });
    addMesh(body, G.box1, lapel, 0.12, 1.39, frontZ + 0.02, { sx: 0.07, sy: 0.36, sz: 0.045, rz: 0.27, noOutline: true });
  } else if (cfg.outfit === 'shirt') {
    addMesh(body, G.box1, '#fff8ec', -0.085, 1.5, frontZ + 0.015, { sx: 0.16, sy: 0.09, sz: 0.065, rz: 0.35, noOutline: true });
    addMesh(body, G.box1, '#fff8ec', 0.085, 1.5, frontZ + 0.015, { sx: 0.16, sy: 0.09, sz: 0.065, rz: -0.35, noOutline: true });
    addBox(body, 0.085, 0.3, 0.05, cfg.accent, 0, 1.24, frontZ + 0.045, { noOutline: true });
    addBox(body, 0.105, 0.075, 0.065, cfg.accent, 0, 1.42, frontZ + 0.045, { noOutline: true });
  } else if (cfg.outfit === 'blouse') {
    addBox(body, 0.09, 0.34, 0.045, cfg.accent, 0, 1.25, frontZ + 0.035, { noOutline: true });
    addBox(body, 0.3, 0.035, 0.05, '#ffd23f', 0, 1.47, frontZ + 0.02, { noOutline: true });
    addMesh(body, G.pendant, '#ffd23f', 0, 1.39, frontZ + 0.045, { noOutline: true });
    addMesh(body, G.box1, '#fff8ec', -0.1, 1.52, frontZ, { sx: 0.17, sy: 0.07, sz: 0.06, rz: 0.4, noOutline: true });
    addMesh(body, G.box1, '#fff8ec', 0.1, 1.52, frontZ, { sx: 0.17, sy: 0.07, sz: 0.06, rz: -0.4, noOutline: true });
  } else if (cfg.outfit === 'hoodie') {
    addMesh(body, G.collarLoop, sleeveColor, 0, 1.57, -0.03, { rx: Math.PI / 2, sx: 1.05, sy: 1.05, sz: 1.05 });
    addBox(body, 0.46, 0.21, 0.07, shade(cfg.shirt, -0.1), 0, 0.88, frontZ + 0.035, { noOutline: true });
    addBox(body, 0.035, 0.3, 0.035, cfg.accent, -0.085, 1.3, frontZ + 0.055, { rz: 0.06, noOutline: true });
    addBox(body, 0.035, 0.3, 0.035, cfg.accent, 0.085, 1.3, frontZ + 0.055, { rz: -0.06, noOutline: true });
  } else if (cfg.outfit === 'sweater') {
    addMesh(body, G.collarLoop, shade(cfg.shirt, -0.08), 0, 1.57, 0, { rx: Math.PI / 2, sx: 1.02, sy: 1.02, sz: 1.02 });
    addBox(body, 0.62, 0.07, 0.05, cfg.accent, 0, 1.16, frontZ + 0.03, { noOutline: true });
    addBox(body, 0.6, 0.06, 0.05, cfg.accent, 0, 1.3, frontZ + 0.025, { noOutline: true });
    addBox(body, 0.36, 0.05, 0.05, cfg.accent, 0, 0.8, frontZ + 0.02, { noOutline: true });
  } else {
    // overalls: light undershirt + denim bib and straps
    addBox(body, 0.48, 0.42, 0.065, shade(cfg.shirt, -0.02), 0, 1.24, frontZ + 0.035, { noOutline: true });
    addMesh(body, G.box1, shade(cfg.shirt, -0.02), -0.2, 1.49, frontZ + 0.01, { sx: 0.095, sy: 0.32, sz: 0.055, rz: 0.16, noOutline: true });
    addMesh(body, G.box1, shade(cfg.shirt, -0.02), 0.2, 1.49, frontZ + 0.01, { sx: 0.095, sy: 0.32, sz: 0.055, rz: -0.16, noOutline: true });
    addMesh(body, G.button, '#ffd23f', -0.17, 1.42, frontZ + 0.075, { noOutline: true, sx: 0.8, sy: 0.8, sz: 0.5 });
    addMesh(body, G.button, '#ffd23f', 0.17, 1.42, frontZ + 0.075, { noOutline: true, sx: 0.8, sy: 0.8, sz: 0.5 });
  }

  // security chest text
  if (cfg.badge === 'security') {
    const txt = textBadge('SECURITY', 0.36, 0.115, '#fff3d0');
    txt.position.set(0.17, 1.2, frontZ + 0.07);
    body.add(txt);
  } else if (cfg.badge === 'mpc') {
    const txt = textBadge('MPC', 0.25, 0.1, INKCSS, '#ffcc33');
    txt.position.set(-0.22, 1.28, frontZ + 0.075);
    body.add(txt);
  }
  // plain white accents for suit-less roles happen above; the torso mesh itself uses torsoColor.

  // ---- arms
  const handColor = cfg.gloves ? '#241c3a' : cfg.skin;
  const mkArm = (side: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.5, 1.43, 0);
    pivot.rotation.z = side * 0.17;
    body.add(pivot);
    addMesh(pivot, G.arm, sleeveColor, 0, -0.28, 0);
    addMesh(pivot, G.hand, handColor, 0, -0.6, 0);
    return pivot;
  };
  const armL = mkArm(-1);
  const armR = mkArm(1);
  if (cfg.role === 'guard') {
    // shoulder radio + antenna on the right shoulder
    addBox(body, 0.16, 0.24, 0.11, '#26223b', -0.42, 1.5, 0.16, { noOutline: false });
    addBox(body, 0.03, 0.28, 0.03, '#26223b', -0.46, 1.75, 0.14, { noOutline: true });
    addMesh(body, G.box1, '#ff4257', -0.39, 1.57, 0.22, { sx: 0.06, sy: 0.06, sz: 0.03, noOutline: true });
  }

  // ---- neck + head
  addMesh(body, G.neck, cfg.skin, 0, 1.71, 0);
  const head = new THREE.Group();
  head.position.set(0, 1.99, 0);
  body.add(head);
  addMesh(head, G.head, cfg.skin, 0, 0, 0, { sx: 1, sy: 1.02, sz: 0.96 });
  addMesh(head, G.ear, cfg.skin, -0.365, -0.01, 0.0, { sx: 0.85, sy: 1, sz: 0.7 });
  addMesh(head, G.ear, cfg.skin, 0.365, -0.01, 0.0, { sx: 0.85, sy: 1, sz: 0.7 });

  // ---- hair / cap
  const hairMatColor = cfg.hair;
  if (cfg.guardCap) {
    // peaked security cap
    addMesh(head, G.hairCap, cfg.guardCap, 0, 0.1, -0.01, { sx: 1.05, sy: 1.02, sz: 1.05 });
    addBox(head, 0.46, 0.21, 0.44, cfg.guardCap, 0, 0.24, 0, { noOutline: false });
    addMesh(head, G.box1, '#1a2350', 0, 0.19, 0.33, { sx: 0.58, sy: 0.055, sz: 0.3, rx: -0.1 });
    addMesh(head, G.box1, '#ffd23f', 0, 0.29, 0.235, { sx: 0.13, sy: 0.13, sz: 0.035, rz: Math.PI / 4, noOutline: true });
    // little sideburns
    addBox(head, 0.07, 0.18, 0.22, hairMatColor, -0.355, -0.03, -0.02, { noOutline: true });
    addBox(head, 0.07, 0.18, 0.22, hairMatColor, 0.355, -0.03, -0.02, { noOutline: true });
    if (cfg.hairStyle === 'ponytail') {
      addMesh(head, G.hairTail, hairMatColor, 0, -0.1, -0.42, { sx: 0.8, sy: 1.5, sz: 0.8 });
      addBox(head, 0.14, 0.06, 0.12, '#ffd23f', 0, 0.06, -0.34, { noOutline: true });
    }
  } else if (cfg.hairStyle === 'cap') {
    addMesh(head, G.hairCap, cfg.accent, 0, 0.1, -0.01, { sx: 1.05, sy: 1.02, sz: 1.05 });
    addBox(head, 0.46, 0.2, 0.44, cfg.accent, 0, 0.24, 0, {});
    addMesh(head, G.box1, shade(cfg.accent, -0.12), 0, 0.19, 0.33, { sx: 0.58, sy: 0.055, sz: 0.3, rx: -0.1 });
    addMesh(head, G.button, shade(cfg.accent, -0.12), 0, 0.44, 0, { sx: 0.9, sy: 0.5, sz: 0.9 });
    addBox(head, 0.075, 0.17, 0.22, cfg.hair, -0.355, -0.04, -0.02, { noOutline: true });
    addBox(head, 0.075, 0.17, 0.22, cfg.hair, 0.355, -0.04, -0.02, { noOutline: true });
  } else {
    if (cfg.hairStyle !== 'bald') {
      addMesh(head, G.hairCap, hairMatColor, 0, 0.035, -0.015, { sx: 1.02, sy: 1.03, sz: 1.02 });
    }
    if (cfg.hairStyle === 'slick') {
      addMesh(head, G.hairQuiff, hairMatColor, 0.07, 0.29, 0.2, { sx: 1.25, sy: 0.72, sz: 0.9 });
      addBox(head, 0.07, 0.2, 0.22, hairMatColor, 0.365, -0.04, -0.02, { noOutline: true });
      addBox(head, 0.07, 0.2, 0.22, hairMatColor, -0.365, -0.04, -0.02, { noOutline: true });
    } else if (cfg.hairStyle === 'bun') {
      addMesh(head, G.hairBun, hairMatColor, 0, 0.31, -0.27, {});
      addBox(head, 0.07, 0.16, 0.22, hairMatColor, -0.36, -0.04, -0.02, { noOutline: true });
      addBox(head, 0.07, 0.16, 0.22, hairMatColor, 0.36, -0.04, -0.02, { noOutline: true });
    } else if (cfg.hairStyle === 'long') {
      addMesh(head, G.hairLock, hairMatColor, 0, -0.22, -0.28, { sx: 1.04, sy: 1.0, sz: 0.7 });
      addMesh(head, G.box1, hairMatColor, -0.33, -0.25, 0.03, { sx: 0.13, sy: 0.66, sz: 0.24, rz: 0.05 });
      addMesh(head, G.box1, hairMatColor, 0.33, -0.25, 0.03, { sx: 0.13, sy: 0.66, sz: 0.24, rz: -0.05 });
    } else if (cfg.hairStyle === 'ponytail') {
      addMesh(head, G.hairTail, hairMatColor, 0, -0.06, -0.42, { sx: 0.8, sy: 1.5, sz: 0.8 });
      addBox(head, 0.14, 0.06, 0.12, cfg.accent, 0, 0.09, -0.35, { noOutline: true });
    } else if (cfg.hairStyle === 'short') {
      addMesh(head, G.hairQuiff, hairMatColor, 0, 0.27, 0.06, { sx: 1.25, sy: 0.55, sz: 1.35 });
      addBox(head, 0.07, 0.16, 0.22, hairMatColor, -0.36, -0.04, -0.02, { noOutline: true });
      addBox(head, 0.07, 0.16, 0.22, hairMatColor, 0.36, -0.04, -0.02, { noOutline: true });
    }
  }

  // ---- face
  const skinShade = shade(cfg.skin, -0.05);
  addMesh(head, G.nose, skinShade, 0, -0.045, 0.365, { sx: 0.9, sy: 1, sz: 0.85, noOutline: true });
  const sunglasses = cfg.sunglasses === true;
  for (const side of [-1, 1]) {
    if (sunglasses) {
      addMesh(head, G.box1, INKCSS, side * 0.145, 0.035, 0.345, { sx: 0.25, sy: 0.15, sz: 0.075, noOutline: true });
      addMesh(head, G.box1, '#3a3358', side * 0.145, 0.08, 0.39, { sx: 0.13, sy: 0.035, sz: 0.02, rz: side * -0.25, noOutline: true });
      addBox(head, 0.045, 0.09, 0.1, INKCSS, side * 0.315, 0.04, 0.22, { noOutline: true });
    } else if (cfg.glasses) {
      addMesh(head, G.eyeFrame, INKCSS, side * 0.14, 0.035, 0.332, { rx: Math.PI / 2, noOutline: true });
      addMesh(head, G.eyeLens, '#fffdf5', side * 0.14, 0.035, 0.352, { rx: Math.PI / 2, noOutline: true });
      addMesh(head, G.pupil, '#241c3a', side * 0.13, 0.03, 0.375, { sx: 0.95, sy: 0.95, sz: 0.55, noOutline: true });
      addBox(head, 0.075, 0.032, 0.04, INKCSS, 0, 0.045, 0.365, { noOutline: true });
      addBox(head, 0.04, 0.04, 0.26, INKCSS, side * 0.315, 0.04, 0.2, { noOutline: true });
    } else {
      addMesh(head, G.eyeWhite, '#fffdf5', side * 0.135, 0.035, 0.325, { sx: 0.92, sy: 1.05, sz: 0.48, noOutline: true });
      addMesh(head, G.pupil, '#241c3a', side * 0.128, 0.03, 0.365, { noOutline: true });
      addMesh(head, G.lensShine, '#ffffff', side * 0.115, 0.055, 0.398, { noOutline: true });
    }
    addMesh(head, G.box1, hairMatColor, side * 0.14, sunglasses ? 0.17 : 0.205, 0.345, {
      sx: 0.17,
      sy: 0.045,
      sz: 0.045,
      rz: side * -0.14,
      noOutline: true,
    });
  }
  addBox(head, 0.065, 0.045, 0.06, INKCSS, 0, 0.04, 0.36, { noOutline: true });

  if (cfg.beard) {
    addMesh(head, G.hairQuiff, hairMatColor, 0, -0.2, 0.14, { sx: 1.85, sy: 0.85, sz: 1.15, noOutline: false });
    addBox(head, 0.2, 0.05, 0.07, hairMatColor, 0, -0.105, 0.335, { noOutline: true });
  }
  addBox(head, 0.15, 0.038, 0.035, '#5b2333', cfg.role === 'mpc' ? 0.02 : 0, -0.175, 0.345, {
    rz: cfg.role === 'mpc' ? 0.13 : 0,
    noOutline: true,
  });

  if (cfg.role === 'mpc') {
    // gold earpiece
    addMesh(head, G.button, '#ffd23f', 0.37, -0.02, 0.05, { sx: 0.85, sy: 0.85, sz: 0.85, noOutline: true });
    addBox(head, 0.045, 0.2, 0.045, '#ffd23f', 0.39, -0.12, 0.03, { rz: 0.1, noOutline: true });
  }

  outlineGroup(body, cfg.bulky ? 1.052 : 1.058, 110);

  // ---- animation state
  let phase = Math.random() * Math.PI * 2;
  let crouchAmt = 0;
  const baseArmL = armL.rotation.z;
  const baseArmR = armR.rotation.z;

  const rig: CharacterRig = {
    root,
    update(dt, o) {
      const targetCrouch = o.crouch ? 1 : 0;
      crouchAmt += (targetCrouch - crouchAmt) * Math.min(1, dt * 13);
      if (o.moving) {
        phase += dt * (o.sprint ? 15.5 : 10.5) * (o.crouch ? 0.78 : 1);
      }
      const swing = o.moving ? Math.sin(phase) * (o.sprint ? 0.82 : 0.52) * (o.crouch ? 0.72 : 1) : 0;
      legL.rotation.x = swing;
      legR.rotation.x = -swing;
      armL.rotation.x = -swing * 0.82;
      armR.rotation.x = swing * 0.82;
      armL.rotation.z = baseArmL - crouchAmt * 0.12;
      armR.rotation.z = baseArmR + crouchAmt * 0.12;

      const idle = Math.sin((o.time ?? 0) * 2.1 + phase) * 0.013;
      const bob = o.moving ? Math.abs(Math.sin(phase)) * (o.sprint ? 0.075 : 0.045) : idle;
      body.position.y = bob - crouchAmt * 0.24;
      body.rotation.x = crouchAmt * 0.14;
      head.rotation.x = -crouchAmt * 0.1;
    },
  };
  return rig;
}

const GUARD_LOOKS: Record<string, { skin: string; hair: string; glasses: boolean; beard: boolean; ponytail: boolean; bulky: boolean }> = {
  marge: { skin: '#f2c49b', hair: '#a7a9be', glasses: true, beard: false, ponytail: false, bulky: false },
  dwayne: { skin: '#8d5524', hair: '#111827', glasses: false, beard: true, ponytail: false, bulky: true },
  roz: { skin: '#e0ac69', hair: '#2b1b12', glasses: true, beard: false, ponytail: true, bulky: false },
  tony: { skin: '#f1c27d', hair: '#3f2a14', glasses: false, beard: true, ponytail: false, bulky: true },
};

export function createNpcRig(def: NpcDef): CharacterRig {
  return buildRig({
    role: 'npc',
    outfit: def.outfit,
    shirt: def.shirt,
    accent: def.accent,
    pants: def.pants,
    skin: def.skin,
    hair: def.hair,
    hairStyle: def.hairStyle,
    glasses: def.glasses,
    beard: def.beard,
    badge: null,
  });
}

export function createGuardRig(id: string, index: number): CharacterRig {
  const look = GUARD_LOOKS[id] ?? GUARD_LOOKS.marge!;
  return buildRig({
    role: 'guard',
    outfit: 'shirt',
    shirt: index % 2 === 0 ? '#4f6bd8' : '#5a62c9',
    accent: '#ffd23f',
    pants: '#1e2a5a',
    skin: look.skin,
    hair: look.hair,
    hairStyle: look.ponytail ? 'ponytail' : 'short',
    glasses: look.glasses,
    beard: look.beard,
    guardCap: '#26356e',
    badge: 'security',
    bulky: look.bulky,
    scale: look.bulky ? 0.92 : 0.89,
  });
}

const AGENT_LOOKS: Record<string, { skin: string; hair: string; hairStyle: HairStyle; glasses?: boolean }> = {
  mango: { skin: '#e9b58d', hair: '#4a2c1d', hairStyle: 'bun' },
  wrench: { skin: '#8d5524', hair: '#111827', hairStyle: 'short' },
  peaches: { skin: '#f2c49b', hair: '#c0562b', hairStyle: 'long' },
  vesper: { skin: '#f6d3b5', hair: '#2b1b12', hairStyle: 'slick', glasses: true },
  biscuit: { skin: '#a86b3c', hair: '#2a1a12', hairStyle: 'short' },
  nova: { skin: '#d99a6c', hair: '#1c1830', hairStyle: 'ponytail' },
};

export function createPlayerRig(color: string, seed = 0, agentId?: string): CharacterRig {
  const look = agentId ? AGENT_LOOKS[agentId] : undefined;
  return buildRig({
    role: 'mpc',
    outfit: 'suit',
    shirt: '#2e2a4c',
    accent: color,
    pants: '#211d3a',
    skin: look?.skin ?? (seed % 2 === 0 ? '#e9b58d' : '#c98e62'),
    hair: look?.hair ?? (seed % 3 === 0 ? '#3f2a1f' : '#1d1830'),
    hairStyle: look?.hairStyle ?? 'slick',
    glasses: look?.glasses === true,
    sunglasses: look ? look.glasses !== true : true,
    gloves: true,
    badge: 'mpc',
    scale: 0.88,
  });
}
