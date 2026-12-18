import * as THREE from 'three';
import { AREA_IDS, TILE, areaDef, blocksCameraAt, type AreaId } from '../../shared/map';
import { BASEMENT, BasementWorld } from './basement';
import { FxSystem } from './fx';
import { OfficeWorld } from './world';

export interface Focus {
  x: number;
  z: number;
  yaw?: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

export type CameraModeId = 'chase' | 'close' | 'high' | 'top';

export interface CameraModeDef {
  id: CameraModeId;
  label: string;
  shortLabel: string;
  hint: string;
  fov: number;
  rig: {
    dist: number;
    height: number;
    ahead: number;
    lookY: number;
    minDist: number;
    collision: boolean;
  };
}

export const CAMERA_MODES: readonly CameraModeDef[] = [
  {
    id: 'chase',
    label: 'CHASE',
    shortLabel: 'CHASE',
    hint: 'Classic behind-the-agent view',
    fov: 54,
    rig: { dist: 4.9, height: 2.85, ahead: 1.1, lookY: 1.45, minDist: 1.45, collision: true },
  },
  {
    id: 'close',
    label: 'CLOSE',
    shortLabel: 'CLOSE',
    hint: 'Tighter over-the-shoulder framing',
    fov: 50,
    rig: { dist: 3.55, height: 2.25, ahead: 0.7, lookY: 1.3, minDist: 1.2, collision: true },
  },
  {
    id: 'high',
    label: 'HIGH',
    shortLabel: 'HIGH',
    hint: 'Raised angle with a wider view',
    fov: 56,
    rig: { dist: 6.4, height: 5.6, ahead: 1.7, lookY: 0.8, minDist: 2.1, collision: false },
  },
  {
    id: 'top',
    label: 'TOP-DOWN',
    shortLabel: 'TOP',
    hint: 'Overhead tactical view',
    fov: 48,
    rig: { dist: 4.2, height: 12.0, ahead: 0.35, lookY: 0.0, minDist: 3.4, collision: false },
  },
];

export function cameraModeDef(id: CameraModeId): CameraModeDef {
  return CAMERA_MODES.find((mode) => mode.id === id) ?? CAMERA_MODES[0]!;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerpAngle(a: number, b: number, t: number): number {
  const tau = Math.PI * 2;
  const d = ((((b - a + Math.PI) % tau) + tau) % tau) - Math.PI;
  return a + d * t;
}

/** Owns the renderer, third-person follow camera, lights, office world, basement set, and effects. */
export class GameView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  private readonly worlds: Record<AreaId, OfficeWorld>;
  readonly basement: BasementWorld;
  readonly fx: FxSystem;
  readonly lowPower: boolean;

  menuMode = true;
  basementMode = false;
  area: AreaId = 'ground';
  private zoom = 1;
  private zoomTarget = 1;
  private cameraModeId: CameraModeId = 'chase';
  /** Camera orbit yaw; sits behind the agent along their facing direction. */
  private camYaw = Math.PI;
  private readonly look = new THREE.Vector3(64, 0, 48);
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private menuTime = 0;
  private elapsed = 0;
  private shake = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const smallScreen = Math.min(window.innerWidth || 0, window.innerHeight || 0) < 640;
    const lightTier = coarse || smallScreen;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !lightTier,
      powerPreference: lightTier ? 'default' : 'high-performance',
    });
    // Software rasterizers (headless CI, some browser VMs) cannot afford shadows at playable FPS.
    let software = false;
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const name = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
      software = /swiftshader|llvmpipe|software/i.test(name);
    } catch {
      software = false;
    }
    this.lowPower = lightTier || software;
    this.renderer.setClearColor('#2a2348', 1);
    this.renderer.shadowMap.enabled = !this.lowPower;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#2a2348');
    this.scene.fog = new THREE.Fog('#2a2348', 105, 215);

    this.camera = new THREE.PerspectiveCamera(54, 16 / 9, 0.1, 240);
    this.camera.position.set(64, 36, 76);
    this.camera.lookAt(this.look);

    const hemi = new THREE.HemisphereLight(0xfff4dd, 0x6d5ba6, 1.32);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d6, 1.9);
    sun.position.set(70, 66, 44);
    sun.target.position.set(64, 0, 48);
    sun.castShadow = true;
    sun.shadow.mapSize.set(this.lowPower ? 1024 : 2048, this.lowPower ? 1024 : 2048);
    const sc = sun.shadow.camera;
    sc.left = -78;
    sc.right = 78;
    sc.top = 64;
    sc.bottom = -64;
    sc.near = 1;
    sc.far = 180;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.035;
    this.scene.add(sun, sun.target);

    const fill = new THREE.DirectionalLight(0xb7a4ff, 0.52);
    fill.position.set(-24, 22, -14);
    this.scene.add(fill);

    const worlds = {} as Record<AreaId, OfficeWorld>;
    for (const id of AREA_IDS) {
      const w = new OfficeWorld(id);
      w.group.visible = id === 'ground';
      this.scene.add(w.group);
      worlds[id] = w;
    }
    this.worlds = worlds;

    this.basement = new BasementWorld();
    this.scene.add(this.basement.group);

    this.fx = new FxSystem(this.scene);

    this.resize();
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.lowPower ? 1.25 : 2));
    this.renderer.setSize(w, h, false);
    const aspect = w / Math.max(1, h);
    this.camera.aspect = aspect;
    this.refreshLens();
  }

  /** Pick the field of view for the active camera preset, widening it on portrait phones. */
  private refreshLens(): void {
    const aspect = this.camera.aspect;
    const portraitBoost = aspect < 0.8 ? 9 : aspect < 1.15 ? 5 : 0;
    const base = this.basementMode ? 54 : cameraModeDef(this.cameraModeId).fov;
    const next = base + portraitBoost;
    if (this.camera.fov !== next) {
      this.camera.fov = next;
      this.camera.updateProjectionMatrix();
    }
  }

  get cameraYaw(): number {
    return this.camYaw;
  }

  get cameraMode(): CameraModeId {
    return this.cameraModeId;
  }

  /** Switch between the office camera presets (the basement set keeps its own framing). */
  setCameraMode(mode: CameraModeId): void {
    if (this.cameraModeId === mode) return;
    this.cameraModeId = mode;
    this.refreshLens();
  }

  /** The currently displayed floor / ground-floor world. */
  get world(): OfficeWorld {
    return this.worlds[this.area];
  }

  /** Swap the visible floor world without touching the basement set. */
  setArea(area: AreaId): void {
    if (this.area === area) return;
    this.area = area;
    for (const id of AREA_IDS) {
      this.worlds[id].group.visible = id === area && !this.basementMode;
    }
  }

  /** Snap the follow camera behind a new facing direction (spawn, basement swap). */
  resetFollow(yaw: number): void {
    this.camYaw = yaw;
    this.zoom = 1;
    this.zoomTarget = 1;
  }

  setMenuMode(menu: boolean): void {
    this.menuMode = menu;
    if (!menu) {
      this.zoom = 1;
      this.zoomTarget = 1;
    }
  }

  /** Swap between the current office floor and the basement holding area. */
  setBasementMode(on: boolean): void {
    if (this.basementMode === on) return;
    this.basementMode = on;
    for (const id of AREA_IDS) this.worlds[id].group.visible = id === this.area && !on;
    this.basement.setVisible(on);
    this.refreshLens();
  }

  zoomBy(delta: number): void {
    this.zoomTarget = clamp(this.zoomTarget + delta, 0.82, 1.34);
  }

  addShake(amount: number): void {
    this.shake = Math.min(0.55, this.shake + amount);
  }

  update(dt: number, focus: Focus | null, basementFocus?: Focus | null): void {
    this.elapsed += dt;
    const aspect = this.camera.aspect;

    if (this.menuMode) {
      this.menuTime += dt;
      const t = this.menuTime;
      const tx = 64 + Math.sin(t * 0.11) * 7.5;
      const tz = 47 + Math.cos(t * 0.083) * 6.5;
      this.desiredPos.set(tx + Math.sin(t * 0.055) * 8.5, 34 + Math.sin(t * 0.12) * 1.6, tz + 30.5);
      this.desiredLook.set(tx, 0, tz);
      const k = 1 - Math.exp(-dt * 2.4);
      this.camera.position.lerp(this.desiredPos, k);
      this.look.lerp(this.desiredLook, k);
    } else if (this.basementMode) {
      this.basement.update(dt);
      const bf = basementFocus ?? { x: this.basement.playerAnchor.x, z: this.basement.playerAnchor.z, yaw: 0 };
      const targetYaw = bf.yaw ?? 0;
      this.camYaw = lerpAngle(this.camYaw, targetYaw, 1 - Math.exp(-dt * 6.5));
      const fwdX = Math.sin(this.camYaw);
      const fwdZ = Math.cos(this.camYaw);
      const dist = (aspect < 1 ? 3.45 : 3.85) * this.zoom;
      // Keep the camera inside the holding room instead of clipping through the cinderblocks.
      const cx = clamp(bf.x - fwdX * dist, BASEMENT.x - 7.55, BASEMENT.x + 7.55);
      const cz = clamp(bf.z - fwdZ * dist, BASEMENT.z - 4.5, BASEMENT.z + 5.25);
      this.desiredPos.set(cx, aspect < 1 ? 2.55 : 2.4, cz);
      this.desiredLook.set(bf.x + fwdX * 0.7, 1.3, bf.z + fwdZ * 0.7);
      const k = 1 - Math.exp(-dt * 6.5);
      this.camera.position.lerp(this.desiredPos, k);
      this.look.lerp(this.desiredLook, 1 - Math.exp(-dt * 10));
    } else {
      this.zoom += (this.zoomTarget - this.zoom) * (1 - Math.exp(-dt * 7));
      const fx = focus?.x ?? 64;
      const fz = focus?.z ?? 48;
      if (focus?.yaw !== undefined) {
        this.camYaw = lerpAngle(this.camYaw, focus.yaw, 1 - Math.exp(-dt * 7));
      }
      const rig = cameraModeDef(this.cameraModeId).rig;
      const tall = aspect < 1 ? clamp(1 / aspect, 1, 1.25) : 1;
      const dist = rig.dist * this.zoom * tall;
      const height = rig.height + (aspect < 1 ? (rig.height > 5 ? 0.45 : 0.2) : 0);
      const fwdX = Math.sin(this.camYaw);
      const fwdZ = Math.cos(this.camYaw);
      const backX = -fwdX;
      const backZ = -fwdZ;
      // Pull shoulder-level cameras in when an interior wall or tall prop sits between them and the agent.
      let d = dist;
      if (rig.collision) {
        const maxCheck = dist * 0.72;
        const def = areaDef(this.area);
        for (let s = 0.7; s <= maxCheck; s += 0.28) {
          const px = fx + backX * s;
          const pz = fz + backZ * s;
          const col = Math.floor(px / TILE);
          const row = Math.floor(pz / TILE);
          if (row === def.rowsCount - 1) continue; // south edge is a low cutaway ledge, not a wall
          if (col < 0 || col >= def.cols || row < 0 || row >= def.rowsCount || blocksCameraAt(this.area, col, row)) {
            d = Math.max(rig.minDist, s - 0.4);
            break;
          }
        }
      }
      const cx = fx + backX * d;
      const cz = fz + backZ * d;
      this.desiredPos.set(cx, height, cz);
      this.desiredLook.set(fx + fwdX * rig.ahead, rig.lookY, fz + fwdZ * rig.ahead);
      const k = 1 - Math.exp(-dt * 9);
      this.camera.position.lerp(this.desiredPos, k);
      this.look.lerp(this.desiredLook, 1 - Math.exp(-dt * 12));
    }
    this.camera.lookAt(this.look);

    if (this.shake > 0.001) {
      this.shake = Math.max(0, this.shake - dt * 2.1);
      if (!this.menuMode) {
        this.camera.position.x += Math.sin(this.elapsed * 96) * this.shake * 0.24;
        this.camera.position.y += Math.cos(this.elapsed * 77) * this.shake * 0.17;
        this.camera.lookAt(this.look);
      }
    }

    if (!this.menuMode && !this.basementMode) this.worlds[this.area].update(dt);
    this.fx.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  projectPoint(x: number, y: number, z: number): ScreenPoint {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h,
      visible: v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1.15 && Math.abs(v.y) <= 1.15,
    };
  }
}
