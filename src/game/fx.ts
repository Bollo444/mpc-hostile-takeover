import * as THREE from 'three';
import { flatMat, makeCanvasTexture } from './materials';

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  spinX: number;
  spinZ: number;
}

interface Puff {
  mesh: THREE.Mesh;
  vx: number;
  vz: number;
  vy: number;
  life: number;
  max: number;
  startScale: number;
}

interface FloatText {
  sprite: THREE.Sprite;
  life: number;
  max: number;
  driftX: number;
  driftZ: number;
  baseScale: number;
}

/** Lightweight one-shot cartoon effects. Shared geometries, disposed per-effect materials. */
export class FxSystem {
  private readonly confettiGeo = new THREE.BoxGeometry(0.14, 0.14, 0.04);
  private readonly puffGeo = new THREE.IcosahedronGeometry(0.4, 1);
  private readonly particles: Particle[] = [];
  private readonly puffs: Puff[] = [];
  private readonly texts: FloatText[] = [];

  constructor(private readonly scene: THREE.Scene) {}

  burst(x: number, z: number, colors: readonly string[], count = 26, power = 5.2, y = 1.2): void {
    for (let i = 0; i < count; i++) {
      const mat = flatMat(colors[i % colors.length]!);
      const mesh = new THREE.Mesh(this.confettiGeo, mat);
      mesh.position.set(x + (Math.random() - 0.5) * 0.5, y + Math.random() * 0.6, z + (Math.random() - 0.5) * 0.5);
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      const a = Math.random() * Math.PI * 2;
      const sp = 0.9 + Math.random() * power * 0.65;
      this.scene.add(mesh);
      const life = 0.9 + Math.random() * 0.7;
      this.particles.push({
        mesh,
        vx: Math.cos(a) * sp,
        vz: Math.sin(a) * sp,
        vy: 2.6 + Math.random() * power * 0.85,
        life,
        max: life,
        spinX: (Math.random() - 0.5) * 14,
        spinZ: (Math.random() - 0.5) * 14,
      });
    }
  }

  poof(x: number, z: number, color = '#fff6e3', count = 6): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false });
      const mesh = new THREE.Mesh(this.puffGeo, mat);
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.6;
      const sp = 0.9 + Math.random() * 1.8;
      mesh.position.set(x + Math.cos(a) * 0.25, 1.0 + Math.random() * 0.5, z + Math.sin(a) * 0.25);
      mesh.scale.setScalar(0.35);
      this.scene.add(mesh);
      const life = 0.45 + Math.random() * 0.25;
      this.puffs.push({
        mesh,
        vx: Math.cos(a) * sp,
        vz: Math.sin(a) * sp,
        vy: 0.7 + Math.random() * 0.8,
        life,
        max: life,
        startScale: 0.32 + Math.random() * 0.2,
      });
    }
  }

  text(text: string, x: number, y: number, z: number, color: string, scale = 1): void {
    const tex = makeCanvasTexture(768, 192, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const fontPx = text.length > 10 ? 96 : text.length > 7 ? 112 : 134;
      ctx.font = `900 ${fontPx}px "Arial Black", Impact, Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 26;
      ctx.strokeStyle = '#241c3a';
      ctx.strokeText(text, w / 2, h / 2 + 8);
      ctx.fillStyle = color;
      ctx.fillText(text, w / 2, h / 2 + 8);
    });
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.set(3.1 * scale, 0.78 * scale, 1);
    sprite.renderOrder = 30;
    this.scene.add(sprite);
    const life = 1.35;
    this.texts.push({
      sprite,
      life,
      max: life,
      driftX: (Math.random() - 0.5) * 0.3,
      driftZ: (Math.random() - 0.5) * 0.3,
      baseScale: scale,
    });
  }

  eliminate(x: number, z: number, target: boolean): void {
    this.poof(x, z, '#fff6e3', 7);
    this.burst(x, z, target ? ['#ff5d73', '#ffcc33', '#fff6e3', '#3dd6c6', '#a78bfa'] : ['#fff6e3', '#c7bde8'], target ? 34 : 12, target ? 6.2 : 4, 1.3);
    this.text('POOF!', x, 2.0, z, '#ffcc33', target ? 1.05 : 0.8);
  }

  caught(x: number, z: number): void {
    this.poof(x, z, '#ff5d73', 5);
    this.burst(x, z, ['#ff5d73', '#5b8cff', '#fff6e3'], 18, 4.2, 1.3);
    this.text('BUSTED!', x, 2.0, z, '#ff5d73', 1.0);
  }

  contract(x: number, z: number, payoutText: string): void {
    this.burst(x, z, ['#ffcc33', '#42d17a', '#fff6e3', '#3dd6c6', '#ff8fa3', '#a78bfa'], 52, 7.5, 1.5);
    this.text(payoutText, x, 2.3, z, '#ffcc33', 1.22);
  }

  update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.life -= dt;
      p.vy -= 11.5 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      if (p.mesh.position.y < 0.08 && p.vy < 0) {
        p.mesh.position.y = 0.08;
        p.vy *= -0.32;
        p.vx *= 0.62;
        p.vz *= 0.62;
        p.spinX *= 0.6;
        p.spinZ *= 0.6;
      }
      p.mesh.rotation.x += p.spinX * dt;
      p.mesh.rotation.z += p.spinZ * dt;
      const s = Math.min(1, p.life / 0.22);
      if (s < 1) p.mesh.scale.setScalar(Math.max(0.01, s));
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
      }
    }

    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i]!;
      p.life -= dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const t = 1 - Math.max(0, p.life) / p.max;
      p.mesh.scale.setScalar(p.startScale + t * 1.25);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.8 * (1 - t));
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.MeshBasicMaterial).dispose();
        this.puffs.splice(i, 1);
      }
    }

    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i]!;
      t.life -= dt;
      t.sprite.position.y += dt * 0.95;
      t.sprite.position.x += t.driftX * dt;
      t.sprite.position.z += t.driftZ * dt;
      const mat = t.sprite.material as THREE.SpriteMaterial;
      const fadeIn = Math.min(1, (t.max - t.life) / 0.08);
      mat.opacity = Math.max(0, Math.min(fadeIn, t.life / 0.4));
      const pop = 1 + Math.max(0, 0.18 - (t.max - t.life)) * 1.8;
      t.sprite.scale.set(3.1 * t.baseScale * pop, 0.78 * t.baseScale * pop, 1);
      if (t.life <= 0) {
        this.scene.remove(t.sprite);
        mat.map?.dispose();
        mat.dispose();
        this.texts.splice(i, 1);
      }
    }
  }
}
