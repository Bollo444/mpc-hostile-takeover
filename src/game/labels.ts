import * as THREE from 'three';

export interface LabelSpec {
  key: string;
  html: string;
  className: string;
  x: number;
  y: number;
  z: number;
  hidden?: boolean;
  dim?: boolean;
}

/** Projects world-space anchors into DOM pills, updating only what changed. */
export class LabelLayer {
  private readonly els = new Map<string, HTMLElement>();
  private readonly v = new THREE.Vector3();

  constructor(private readonly root: HTMLElement) {}

  update(camera: THREE.PerspectiveCamera, specs: LabelSpec[], width: number, height: number): void {
    const seen = new Set<string>();
    for (const s of specs) {
      seen.add(s.key);
      let el = this.els.get(s.key);
      if (!el) {
        el = document.createElement('div');
        el.dataset.key = s.key;
        this.root.appendChild(el);
        this.els.set(s.key, el);
      }
      const cls = `label ${s.className}`;
      if (el.dataset.cls !== cls) {
        el.className = cls;
        el.dataset.cls = cls;
      }
      if (el.dataset.html !== s.html) {
        el.innerHTML = s.html;
        el.dataset.html = s.html;
      }
      if (s.hidden) {
        el.style.display = 'none';
        continue;
      }
      this.v.set(s.x, s.y, s.z).project(camera);
      const onScreen = this.v.z > -1 && this.v.z < 1 && this.v.x > -1.12 && this.v.x < 1.12 && this.v.y > -1.12 && this.v.y < 1.12;
      if (!onScreen) {
        el.style.display = 'none';
        continue;
      }
      el.style.display = '';
      const px = (this.v.x * 0.5 + 0.5) * width;
      const py = (-this.v.y * 0.5 + 0.5) * height;
      el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.style.opacity = s.dim ? '0.72' : '1';
    }
    for (const [key, el] of this.els) {
      if (!seen.has(key)) {
        el.remove();
        this.els.delete(key);
      }
    }
  }
  /** Update labels from a caller-supplied screen-space projector (used by the 2D renderer). */
  updateProjected(
    project: (x: number, y: number, z: number) => { x: number; y: number; visible: boolean },
    specs: LabelSpec[],
    width: number,
    height: number,
  ): void {
    const seen = new Set<string>();
    for (const s of specs) {
      seen.add(s.key);
      let el = this.els.get(s.key);
      if (!el) {
        el = document.createElement('div');
        el.dataset.key = s.key;
        this.root.appendChild(el);
        this.els.set(s.key, el);
      }
      const cls = `label ${s.className}`;
      if (el.dataset.cls !== cls) {
        el.className = cls;
        el.dataset.cls = cls;
      }
      if (el.dataset.html !== s.html) {
        el.innerHTML = s.html;
        el.dataset.html = s.html;
      }
      if (s.hidden) {
        el.style.display = 'none';
        continue;
      }
      const p = project(s.x, s.y, s.z);
      const onScreen = p.visible && p.x > -width * 0.12 && p.x < width * 1.12 && p.y > -height * 0.12 && p.y < height * 1.12;
      if (!onScreen) {
        el.style.display = 'none';
        continue;
      }
      el.style.display = '';
      el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.style.opacity = s.dim ? '0.72' : '1';
    }
    for (const [key, el] of this.els) {
      if (!seen.has(key)) {
        el.remove();
        this.els.delete(key);
      }
    }
  }
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
