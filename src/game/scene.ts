import * as THREE from 'three';
import { BasementWorld } from './basement';
import { FxSystem } from './fx';
import { OfficeWorld } from './world';

export interface Focus {
  x: number;
  z: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Owns the renderer, camera, lights, office world, basement set, and cartoon effects. */
export class GameView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly world: OfficeWorld;
  readonly basement: BasementWorld;
  readonly fx: FxSystem;
  readonly lowPower: boolean;

  menuMode = true;
  basementMode = false;
  private zoom = 1;
  private zoomTarget = 1;
  private readonly baseOffset = new THREE.Vector3(0, 22.5, 15.5);
  private readonly look = new THREE.Vector3(37, 0, 21);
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
    this.scene.fog = new THREE.Fog('#2a2348', 88, 170);

    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 190);
    this.camera.position.set(38, 24, 42);
    this.camera.lookAt(this.look);

    const hemi = new THREE.HemisphereLight(0xfff4dd, 0x6d5ba6, 1.32);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d6, 1.9);
    sun.position.set(29, 37, 25);
    sun.target.position.set(32, 0, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.set(this.lowPower ? 1024 : 2048, this.lowPower ? 1024 : 2048);
    const sc = sun.shadow.camera;
    sc.left = -42;
    sc.right = 42;
    sc.top = 38;
    sc.bottom = -38;
    sc.near = 1;
    sc.far = 110;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.035;
    this.scene.add(sun, sun.target);

    const fill = new THREE.DirectionalLight(0xb7a4ff, 0.52);
    fill.position.set(-24, 22, -14);
    this.scene.add(fill);

    this.world = new OfficeWorld();
    this.scene.add(this.world.group);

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
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  setMenuMode(menu: boolean): void {
    this.menuMode = menu;
    if (!menu) {
      this.zoom = 1;
      this.zoomTarget = 1;
    }
  }

  /** Swap between the office floor and the basement holding area. */
  setBasementMode(on: boolean): void {
    if (this.basementMode === on) return;
    this.basementMode = on;
    this.world.group.visible = !on;
    this.basement.setVisible(on);
  }

  zoomBy(delta: number): void {
    this.zoomTarget = clamp(this.zoomTarget + delta, 0.82, 1.34);
  }

  addShake(amount: number): void {
    this.shake = Math.min(0.55, this.shake + amount);
  }

  update(dt: number, focus: Focus | null): void {
    this.elapsed += dt;
    const aspect = this.camera.aspect;

    if (this.menuMode) {
      this.menuTime += dt;
      const t = this.menuTime;
      const tx = 37 + Math.sin(t * 0.11) * 4.3;
      const tz = 21.5 + Math.cos(t * 0.083) * 4.1;
      this.desiredPos.set(tx + Math.sin(t * 0.055) * 5.2, 24 + Math.sin(t * 0.12) * 1.2, tz + 19.5);
      this.desiredLook.set(tx, 0, tz);
      const k = 1 - Math.exp(-dt * 2.4);
      this.camera.position.lerp(this.desiredPos, k);
      this.look.lerp(this.desiredLook, k);
    } else if (this.basementMode) {
      this.basement.update(dt);
      const f = this.basement.focus;
      // Pull back on tall/portrait phone screens so the whole cell remains readable.
      const tall = aspect < 1 ? clamp(1.05 / aspect, 1, 1.85) : 1;
      this.desiredPos.set(f.x + 0.55, 9.0 * tall + 2.0, f.z + 11.6 * tall + 2.0);
      this.desiredLook.set(f.x, 1.35, f.z);
      const k = 1 - Math.exp(-dt * 4.8);
      this.camera.position.lerp(this.desiredPos, k);
      this.look.lerp(this.desiredLook, k);
    } else {
      this.zoom += (this.zoomTarget - this.zoom) * (1 - Math.exp(-dt * 7));
      const fx = focus?.x ?? 31;
      const fz = focus?.z ?? 31;
      // Phones in portrait need a wider view to see the office around the agent.
      const tall = aspect < 1.35 ? clamp(1.55 / aspect, 1, 1.78) : 1;
      const zEff = this.zoom * tall;
      const cx = clamp(fx, 13.8, 50.2);
      const cz = clamp(fz, 10.8, 35.0);
      this.desiredPos.set(cx, this.baseOffset.y * zEff, cz + this.baseOffset.z * zEff);
      this.desiredLook.set(cx, 0, cz);
      const k = 1 - Math.exp(-dt * 5.2);
      this.camera.position.lerp(this.desiredPos, k);
      this.look.lerp(this.desiredLook, k);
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

    if (!this.menuMode && !this.basementMode) this.world.update(dt);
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
