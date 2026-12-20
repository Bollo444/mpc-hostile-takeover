import * as THREE from 'three';

export interface IndicatorItem {
  key: string;
  kind: 'target' | 'clue' | 'extract' | 'guard';
  x: number;
  y: number;
  z: number;
  label: string;
  state?: string;
}

export interface IndicatorPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface IndicatorEl {
  root: HTMLElement;
  arrow: HTMLElement;
  text: HTMLElement;
  cls: string;
}

/** Screen-edge arrows for objectives and guards that are outside the current camera view. */
export class EdgeIndicators {
  private readonly els = new Map<string, IndicatorEl>();
  private readonly v = new THREE.Vector3();
  private visible = 0;

  constructor(private readonly root: HTMLElement) {}

  get indicatorCount(): number {
    return this.visible;
  }

  update(camera: THREE.PerspectiveCamera, items: IndicatorItem[], width: number, height: number, pad: IndicatorPadding): void {
    const seen = new Set<string>();
    let shown = 0;
    const centerX = width / 2;
    const centerY = height / 2;
    const halfW = Math.max(40, width / 2 - Math.max(pad.left, pad.right));
    const halfH = Math.max(40, height / 2 - Math.max(pad.top, pad.bottom));
    for (const item of items) {
      seen.add(item.key);
      this.v.set(item.x, item.y, item.z);
      // View-space position to tell whether the point is in front of or behind the camera.
      this.v.applyMatrix4(camera.matrixWorldInverse);
      const viewX = this.v.x;
      const viewY = this.v.y;
      const behind = this.v.z > -0.15;
      this.v.set(item.x, item.y, item.z).project(camera);
      const ndcX = this.v.x;
      const ndcY = this.v.y;
      const onScreen = !behind && this.v.z > -1 && this.v.z < 1 && Math.abs(ndcX) < 0.8 && Math.abs(ndcY) < 0.76;
      const el = this.getEl(item.key);
      const cls = `edge-ind ${item.kind}${item.state ? ` ${item.state}` : ''}`;
      if (el.cls !== cls) {
        el.root.className = cls;
        el.cls = cls;
      }
      if (el.text.textContent !== item.label) el.text.textContent = item.label;
      if (onScreen) {
        el.root.style.display = 'none';
        continue;
      }
      shown += 1;
      el.root.style.display = '';
      // Direction in screen-pixel terms from the view centre toward the off-screen target.
      let pxDir = behind ? viewX : ndcX;
      let pyDir = behind ? -viewY : -ndcY;
      if (behind && Math.abs(pxDir) + Math.abs(pyDir) < 0.05) pyDir = 1;
      const len = Math.hypot(pxDir, pyDir) || 1;
      pxDir /= len;
      pyDir /= len;
      const scaleX = Math.abs(pxDir) > 1e-4 ? halfW / Math.abs(pxDir) : Infinity;
      const scaleY = Math.abs(pyDir) > 1e-4 ? halfH / Math.abs(pyDir) : Infinity;
      const reach = Math.min(scaleX, scaleY);
      let px = centerX + pxDir * reach;
      let py = centerY + pyDir * reach;
      px = Math.max(pad.left, Math.min(width - pad.right, px));
      py = Math.max(pad.top, Math.min(height - pad.bottom, py));
      el.root.style.left = `${px.toFixed(1)}px`;
      el.root.style.top = `${py.toFixed(1)}px`;
      const rot = (Math.atan2(pyDir, pxDir) * 180) / Math.PI + 90;
      el.arrow.style.transform = `rotate(${rot.toFixed(1)}deg)`;
    }
    for (const [key, el] of this.els) {
      if (!seen.has(key)) {
        el.root.remove();
        this.els.delete(key);
      }
    }
    this.visible = shown;
  }

  /** Screen-edge arrows using a raw screen-space projector from the 2D top-down renderer. */
  updateProjected(
    project: (x: number, z: number) => { x: number; y: number },
    items: IndicatorItem[],
    width: number,
    height: number,
    pad: IndicatorPadding,
  ): void {
    const seen = new Set<string>();
    let shown = 0;
    const centerX = width / 2;
    const centerY = height / 2;
    const halfW = Math.max(40, width / 2 - Math.max(pad.left, pad.right));
    const halfH = Math.max(40, height / 2 - Math.max(pad.top, pad.bottom));
    for (const item of items) {
      seen.add(item.key);
      const p = project(item.x, item.z);
      const onScreen = p.x > pad.left + 46 && p.x < width - pad.right - 46 && p.y > pad.top + 46 && p.y < height - pad.bottom - 46;
      const el = this.getEl(item.key);
      const cls = `edge-ind ${item.kind}${item.state ? ` ${item.state}` : ''}`;
      if (el.cls !== cls) {
        el.root.className = cls;
        el.cls = cls;
      }
      if (el.text.textContent !== item.label) el.text.textContent = item.label;
      if (onScreen) {
        el.root.style.display = 'none';
        continue;
      }
      shown += 1;
      el.root.style.display = '';
      let pxDir = p.x - centerX;
      let pyDir = p.y - centerY;
      const len = Math.hypot(pxDir, pyDir) || 1;
      pxDir /= len;
      pyDir /= len;
      const scaleX = Math.abs(pxDir) > 1e-4 ? halfW / Math.abs(pxDir) : Infinity;
      const scaleY = Math.abs(pyDir) > 1e-4 ? halfH / Math.abs(pyDir) : Infinity;
      const reach = Math.min(scaleX, scaleY);
      let px = centerX + pxDir * reach;
      let py = centerY + pyDir * reach;
      px = Math.max(pad.left, Math.min(width - pad.right, px));
      py = Math.max(pad.top, Math.min(height - pad.bottom, py));
      el.root.style.left = `${px.toFixed(1)}px`;
      el.root.style.top = `${py.toFixed(1)}px`;
      const rot = (Math.atan2(pyDir, pxDir) * 180) / Math.PI + 90;
      el.arrow.style.transform = `rotate(${rot.toFixed(1)}deg)`;
    }
    for (const [key, el] of this.els) {
      if (!seen.has(key)) {
        el.root.remove();
        this.els.delete(key);
      }
    }
    this.visible = shown;
  }

  private getEl(key: string): IndicatorEl {
    let el = this.els.get(key);
    if (!el) {
      const root = document.createElement('div');
      root.className = 'edge-ind';
      root.dataset.key = key;
      const arrow = document.createElement('span');
      arrow.className = 'edge-arrow';
      arrow.textContent = '▲';
      const text = document.createElement('span');
      text.className = 'edge-label';
      root.append(arrow, text);
      this.root.appendChild(root);
      el = { root, arrow, text, cls: '' };
      this.els.set(key, el);
    }
    return el;
  }

  clear(): void {
    for (const el of this.els.values()) el.root.remove();
    this.els.clear();
    this.visible = 0;
  }
}
