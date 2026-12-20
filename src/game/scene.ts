import * as THREE from 'three';
import { AREA_IDS, TILE, areaDef, blocksCameraAt, type AreaId } from '../../shared/map';
import { BASEMENT, BasementWorld } from './basement';
import { FxSystem } from './fx';
import { OfficeWorld } from './world';

export interface Focus {
  x: number;
  z: number;
  yaw?: number;
  moving?: boolean;
}

export interface ScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

export type CameraModeId = 'chase' | 'close' | 'high' | 'top';
export type QualityMode = 'auto' | 'high' | 'low';

export interface CameraModeDef {
  id: CameraModeId;
  label: string;
  shortLabel: string;
  hint: string;
  fov: number;
  rig: {
    /** Orbit distance from the look target at zoom 1. */
    dist: number;
    /** Elevation of the camera above the look target, in degrees. */
    pitch: number;
    /** Height of the point the camera orbits around and looks at. */
    lookY: number;
    /** How far ahead of the orbit centre the view looks, in world units. */
    ahead: number;
    /** Closest the camera may be pulled in by wall collision. */
    minDist: number;
    collision: boolean;
  };
}

function deg(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export const CAMERA_MODES: readonly CameraModeDef[] = [
  {
    id: 'chase',
    label: 'CHASE',
    shortLabel: 'CHASE',
    hint: 'Classic behind-the-agent view',
    fov: 54,
    rig: { dist: 5.0, pitch: 24, lookY: 0.95, ahead: 0.9, minDist: 1.45, collision: true },
  },
  {
    id: 'close',
    label: 'CLOSE',
    shortLabel: 'CLOSE',
    hint: 'Tighter over-the-shoulder framing',
    fov: 50,
    rig: { dist: 3.4, pitch: 20, lookY: 1.0, ahead: 0.5, minDist: 1.2, collision: true },
  },
  {
    id: 'high',
    label: 'HIGH',
    shortLabel: 'HIGH',
    hint: 'Raised angle with a wider view',
    fov: 56,
    rig: { dist: 6.8, pitch: 48, lookY: 0.7, ahead: 1.2, minDist: 2.1, collision: true },
  },
  {
    id: 'top',
    label: 'TOP-DOWN',
    shortLabel: 'TOP',
    hint: 'Overhead tactical view',
    fov: 48,
    rig: { dist: 12.2, pitch: 82, lookY: 0.2, ahead: 0.3, minDist: 3.4, collision: true },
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

function angleDelta(from: number, to: number): number {
  const tau = Math.PI * 2;
  return ((((to - from + Math.PI) % tau) + tau) % tau) - Math.PI;
}

/** Owns the renderer, free-orbit third-person follow camera, lights, worlds, basement set, and effects. */
export class GameView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  private readonly worlds: Partial<Record<AreaId, OfficeWorld>> = {};
  private readonly softwareRenderer: boolean;
  readonly basement: BasementWorld;
  readonly fx: FxSystem;
  readonly lowPower: boolean;

  menuMode = true;
  private renderEnabled = true;
  basementMode = false;
  area: AreaId = 'ground';
  private zoom = 1;
  private zoomTarget = 1;
  private cameraModeId: CameraModeId = 'chase';
  /** Free-orbit camera yaw (also the horizontal look direction, camera -> player). */
  private camYaw = Math.PI;
  private targetYaw = Math.PI;
  /** Elevation above the look target; higher sees more of the floor around the player. */
  private camPitch = deg(24);
  private targetPitch = deg(24);
  private camDist = 5.0;
  private lookSensitivity = 1;
  private invertY = false;
  private autoFollow = false;
  private lastOrbitAt = -1e9;
  private readonly focusPos = new THREE.Vector3(64, 0, 48);
  private hasFocus = false;
  private readonly look = new THREE.Vector3(64, 0, 48);
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private menuTime = 0;
  private elapsed = 0;
  private shake = 0;
  private qualityMode: QualityMode = 'auto';
  private outlinesSuppressed = false;
  private resolutionScale = 1;
  private builtWorlds = 0;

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
    this.softwareRenderer = software;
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

    // Worlds are built lazily per floor to keep load time and memory down on phones.
    this.ensureWorld('ground');

    this.basement = new BasementWorld();
    this.scene.add(this.basement.group);

    this.fx = new FxSystem(this.scene);

    this.resize();
  }

  private ensureWorld(area: AreaId): OfficeWorld {
    let world = this.worlds[area];
    if (!world) {
      world = new OfficeWorld(area);
      this.worlds[area] = world;
      this.builtWorlds += 1;
      this.scene.add(world.group);
      if (this.outlinesSuppressed) this.syncOutlines(world.group);
    }
    world.group.visible = area === this.area && !this.basementMode;
    return world;
  }

  private applyRendererSize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const cap = this.lowPower ? 1.25 : 2;
    const base = Math.min(window.devicePixelRatio || 1, cap);
    const effective = Math.max(0.45, base * this.resolutionScale);
    this.renderer.setPixelRatio(effective);
    this.renderer.setSize(w, h, false);
    const aspect = w / Math.max(1, h);
    this.camera.aspect = aspect;
    this.refreshLens();
  }

  resize(): void {
    this.applyRendererSize();
  }

  /** Pick the lens for the active preset; portrait screens keep a usable horizontal field of view. */
  private refreshLens(): void {
    const aspect = this.camera.aspect;
    const base = this.basementMode ? 54 : cameraModeDef(this.cameraModeId).fov;
    let next = base;
    if (aspect < 1.25 && aspect > 0.05) {
      const targetHorizDeg = aspect < 0.8 ? 64 : 70;
      const needed =
        (2 * Math.atan(Math.tan(deg(targetHorizDeg) / 2) / Math.max(0.3, aspect)) * 180) / Math.PI;
      next = Math.min(92, Math.max(base, needed));
    }
    if (Math.abs(this.camera.fov - next) > 0.05) {
      this.camera.fov = next;
      this.camera.updateProjectionMatrix();
    }
  }

  get cameraYaw(): number {
    return this.camYaw;
  }

  get cameraPitch(): number {
    return this.camPitch;
  }

  get cameraZoom(): number {
    return this.zoomTarget;
  }

  get cameraDistance(): number {
    return this.camDist;
  }

  get cameraMode(): CameraModeId {
    return this.cameraModeId;
  }

  get fieldOfView(): number {
    return this.camera.fov;
  }

  get resolutionScaleFactor(): number {
    return this.resolutionScale;
  }

  get outlinesVisible(): boolean {
    return !this.outlinesSuppressed;
  }

  get quality(): QualityMode {
    return this.qualityMode;
  }

  get worldCount(): number {
    return this.builtWorlds;
  }

  get autoFollowEnabled(): boolean {
    return this.autoFollow;
  }

  get sensitivity(): number {
    return this.lookSensitivity;
  }

  setLookSensitivity(value: number): void {
    this.lookSensitivity = clamp(value, 0.2, 3);
  }

  setInvertY(enabled: boolean): void {
    this.invertY = enabled;
  }

  setAutoFollow(enabled: boolean): void {
    this.autoFollow = enabled;
  }

  /** Switch quality tier: low drops ink outlines and renders at a lower resolution scale. */
  setQualityMode(mode: QualityMode): void {
    this.qualityMode = mode;
    const suppress = mode === 'low';
    if (this.outlinesSuppressed !== suppress) {
      this.outlinesSuppressed = suppress;
      this.syncOutlines();
    }
    this.setResolutionScale(mode === 'low' ? 0.8 : 1);
  }

  setOutlinesSuppressed(suppressed: boolean): void {
    if (this.outlinesSuppressed === suppressed) return;
    this.outlinesSuppressed = suppressed;
    this.syncOutlines();
  }

  /** Apply current outline visibility to the scene, or just one newly added rig. */
  syncOutlines(root?: THREE.Object3D): void {
    const target = root ?? this.scene;
    target.traverse((obj) => {
      if (obj.userData.outline === true) obj.visible = !this.outlinesSuppressed;
    });
  }

  setResolutionScale(scale: number): void {
    const next = clamp(scale, 0.55, 1);
    if (Math.abs(next - this.resolutionScale) < 0.01) return;
    this.resolutionScale = next;
    this.applyRendererSize();
  }

  /** Switch between the office camera presets (keeps the orbit yaw, resets pitch + zoom). */
  setCameraMode(mode: CameraModeId): void {
    if (this.cameraModeId === mode) return;
    this.cameraModeId = mode;
    const rig = cameraModeDef(mode).rig;
    this.targetPitch = deg(rig.pitch);
    this.zoomTarget = 1;
    this.refreshLens();
  }

  /** The currently displayed floor / ground-floor world (built on first use). */
  get world(): OfficeWorld {
    return this.ensureWorld(this.area);
  }

  /** Swap the visible floor world without touching the basement set. */
  setArea(area: AreaId): void {
    if (this.area === area) return;
    this.area = area;
    this.ensureWorld(area);
    for (const id of AREA_IDS) {
      const world = this.worlds[id];
      if (world) world.group.visible = id === area && !this.basementMode;
    }
  }

  /** Snap the follow camera to a preset orientation (spawn, area change, basement swap). */
  resetFollow(yaw: number): void {
    this.camYaw = yaw;
    this.targetYaw = yaw;
    this.camPitch = deg(cameraModeDef(this.cameraModeId).rig.pitch);
    this.targetPitch = this.camPitch;
    this.camDist = cameraModeDef(this.cameraModeId).rig.dist;
    this.zoom = 1;
    this.zoomTarget = 1;
    this.hasFocus = false;
    this.lastOrbitAt = this.elapsed;
  }

  /** Free-orbit look drag in screen pixels. Drag right turns the view right; drag up raises the camera. */
  orbitBy(dxPixels: number, dyPixels: number): void {
    const yawDelta = dxPixels * 0.0052 * this.lookSensitivity;
    this.targetYaw -= yawDelta;
    const vertical = dyPixels * 0.0038 * this.lookSensitivity;
    this.targetPitch = clamp(this.targetPitch + (this.invertY ? vertical : -vertical), deg(10), deg(86));
    this.lastOrbitAt = this.elapsed;
  }

  /** Return the orbit yaw to the player's current facing (with preset default pitch + zoom). */
  recenter(yaw?: number): void {
    if (yaw !== undefined) this.targetYaw = yaw;
    const rig = cameraModeDef(this.cameraModeId).rig;
    this.targetPitch = deg(rig.pitch);
    this.zoomTarget = 1;
    this.lastOrbitAt = this.elapsed;
  }

  /** Enable/disable the 3D WebGL render pass (camera state still updates when disabled). */
  setRenderEnabled(on: boolean): void {
    this.renderEnabled = on;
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
    for (const id of AREA_IDS) {
      const world = this.worlds[id];
      if (world) world.group.visible = id === this.area && !on;
    }
    this.basement.setVisible(on);
    this.refreshLens();
  }

  zoomBy(delta: number): void {
    this.zoomTarget = clamp(this.zoomTarget + delta, 0.6, 1.6);
  }

  /** Pinch zoom: factor > 1 means fingers spread (zoom in, move the camera closer). */
  zoomByScale(factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    this.zoomTarget = clamp(this.zoomTarget / factor, 0.6, 1.6);
  }

  addShake(amount: number): void {
    this.shake = Math.min(0.55, this.shake + amount);
  }

  /** Pull the camera in when a wall or tall prop would sit between it and the player. */
  private resolveCameraDistance(
    tx: number,
    ty: number,
    tz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    minDist: number,
  ): number {
    const def = areaDef(this.area);
    const steps = Math.max(2, Math.ceil(maxDist / 0.25));
    for (let i = 1; i <= steps; i++) {
      const s = (maxDist * i) / steps;
      const px = tx + dx * s;
      const py = ty + dy * s;
      const pz = tz + dz * s;
      if (py > 2.72) continue; // above wall height: overhead views can see over walls
      const col = Math.floor(px / TILE);
      const row = Math.floor(pz / TILE);
      if (row === def.rowsCount - 1) continue; // south edge is a low cutaway ledge
      if (col < 0 || col >= def.cols || row < 0 || row >= def.rowsCount || blocksCameraAt(this.area, col, row)) {
        return Math.max(minDist, s - 0.35);
      }
    }
    return maxDist;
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
      if (this.renderEnabled) this.basement.update(dt);
      const bf = basementFocus ?? { x: this.basement.playerAnchor.x, z: this.basement.playerAnchor.z, yaw: 0 };
      const targetYaw = bf.yaw ?? 0;
      this.camYaw = lerpAngle(this.camYaw, targetYaw, 1 - Math.exp(-dt * 6.5));
      this.targetYaw = this.camYaw;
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
      this.zoom += (this.zoomTarget - this.zoom) * (1 - Math.exp(-dt * 10));
      const fx = focus?.x ?? 64;
      const fz = focus?.z ?? 48;

      // Smooth the orbit pivot so client prediction jitter does not shake the camera.
      if (!this.hasFocus) {
        this.focusPos.set(fx, 0, fz);
        this.hasFocus = true;
      } else {
        const fk = 1 - Math.exp(-dt * 22);
        this.focusPos.x += (fx - this.focusPos.x) * fk;
        this.focusPos.z += (fz - this.focusPos.z) * fk;
      }

      // Optional soft auto-follow: only recenters behind movement after the player stops steering the camera.
      if (this.autoFollow && focus?.yaw !== undefined && focus.moving && this.elapsed - this.lastOrbitAt > 1.2) {
        const delta = angleDelta(this.targetYaw, focus.yaw);
        if (Math.abs(delta) > 0.02) {
          this.targetYaw += delta * (1 - Math.exp(-dt * 2.1));
        }
      }

      const yawK = 1 - Math.exp(-dt * 18);
      this.camYaw = lerpAngle(this.camYaw, this.targetYaw, yawK);
      this.camPitch += (this.targetPitch - this.camPitch) * (1 - Math.exp(-dt * 16));

      const rig = cameraModeDef(this.cameraModeId).rig;
      const tall = aspect < 1 ? clamp(1 / aspect, 1, 1.12) : 1;
      const desiredDist = rig.dist * this.zoom * tall;
      const fwdX = Math.sin(this.camYaw);
      const fwdZ = Math.cos(this.camYaw);
      const targetX = this.focusPos.x + fwdX * rig.ahead;
      const targetZ = this.focusPos.z + fwdZ * rig.ahead;
      const targetY = rig.lookY;
      const cp = Math.cos(this.camPitch);
      const sp = Math.sin(this.camPitch);
      const bx = -fwdX * cp;
      const bz = -fwdZ * cp;

      let allowed = desiredDist;
      if (rig.collision) {
        allowed = this.resolveCameraDistance(targetX, targetY, targetZ, bx, sp, bz, desiredDist, rig.minDist);
      }
      const distK = 1 - Math.exp(-dt * (allowed < this.camDist ? 22 : 7));
      this.camDist += (allowed - this.camDist) * distK;

      this.desiredPos.set(targetX + bx * this.camDist, targetY + sp * this.camDist, targetZ + bz * this.camDist);
      this.desiredLook.set(targetX, targetY, targetZ);
      // Angles and focus are already smoothed, so place the camera directly in orbit space (no wall-cutting lerps).
      this.camera.position.copy(this.desiredPos);
      this.look.copy(this.desiredLook);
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

    if (this.renderEnabled) {
      if (!this.menuMode && !this.basementMode) this.world.update(dt);
      this.fx.update(dt);
    }
    if (this.renderEnabled) this.renderer.render(this.scene, this.camera);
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
