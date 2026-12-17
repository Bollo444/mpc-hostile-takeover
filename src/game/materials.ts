import * as THREE from 'three';

export const INK = 0x241c3a;

let cachedGradient: THREE.DataTexture | null = null;

/** Four-band ramp that gives MeshToonMaterial its chunky cel-shaded bands. */
export function toonGradient(): THREE.DataTexture {
  if (!cachedGradient) {
    const data = new Uint8Array([78, 142, 212, 255]);
    const tex = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    cachedGradient = tex;
  }
  return cachedGradient;
}

const toonCache = new Map<string, THREE.MeshToonMaterial>();
const flatCache = new Map<string, THREE.MeshBasicMaterial>();

export interface ToonOptions {
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
}

export function toonMat(color: THREE.ColorRepresentation, opts: ToonOptions = {}): THREE.MeshToonMaterial {
  const key = [
    new THREE.Color(color).getHexString(),
    opts.transparent ? 1 : 0,
    opts.opacity ?? 1,
    opts.side ?? THREE.FrontSide,
    opts.emissive !== undefined ? new THREE.Color(opts.emissive).getHexString() : 'none',
    opts.emissiveIntensity ?? 1,
  ].join('|');
  let mat = toonCache.get(key);
  if (!mat) {
    mat = new THREE.MeshToonMaterial({
      color,
      gradientMap: toonGradient(),
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
      side: opts.side ?? THREE.FrontSide,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 1,
    });
    toonCache.set(key, mat);
  }
  return mat;
}

export function flatMat(
  color: THREE.ColorRepresentation,
  opts: { transparent?: boolean; opacity?: number; side?: THREE.Side; blending?: THREE.Blending } = {},
): THREE.MeshBasicMaterial {
  const key = [
    new THREE.Color(color).getHexString(),
    opts.transparent ? 1 : 0,
    opts.opacity ?? 1,
    opts.side ?? THREE.FrontSide,
    opts.blending ?? THREE.NormalBlending,
  ].join('|');
  let mat = flatCache.get(key);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({
      color,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
      side: opts.side ?? THREE.FrontSide,
      blending: opts.blending ?? THREE.NormalBlending,
      toneMapped: false,
    });
    flatCache.set(key, mat);
  }
  return mat;
}

let outlineMaterial: THREE.MeshBasicMaterial | null = null;

export function outlineMat(): THREE.MeshBasicMaterial {
  if (!outlineMaterial) {
    outlineMaterial = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide, toneMapped: false });
  }
  return outlineMaterial;
}

/**
 * Add an inverted-hull ink outline to every toon mesh in a group.
 * Meshes flagged userData.noOutline (screens, badges, LEDs) are skipped.
 */
export function outlineGroup(root: THREE.Object3D, scale = 1.055, limit = 90): void {
  const targets: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.userData.outline === true || obj.userData.noOutline === true) return;
    if (!(obj.material instanceof THREE.MeshToonMaterial)) return;
    targets.push(obj);
  });
  for (const mesh of targets.slice(0, limit)) {
    const outline = new THREE.Mesh(mesh.geometry, outlineMat());
    outline.scale.setScalar(scale);
    outline.userData.outline = true;
    outline.castShadow = false;
    outline.receiveShadow = false;
    outline.frustumCulled = false;
    mesh.add(outline);
  }
}

/** Make a canvas texture for signs, badges, and decals. */
export function makeCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
