import * as THREE from 'three';
import { DETECTION, type GuardState } from '../../shared/contracts';
import { rayCast } from '../../shared/map';

const RAYS = 28;

const STATE_COLOR: Record<GuardState, number> = {
  patrol: 0xffd23f,
  suspicious: 0xff9a3d,
  chase: 0xff4257,
};

const STATE_OPACITY: Record<GuardState, number> = {
  patrol: 0.22,
  suspicious: 0.3,
  chase: 0.38,
};

/** A fan-shaped vision cone clipped by walls, lying just above the office floor. */
export class VisionCone {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly positions: Float32Array;
  private readonly targetColor = new THREE.Color(0xffd23f);

  constructor(scene: THREE.Scene) {
    this.positions = new Float32Array((RAYS + 2) * 3);
    const indices: number[] = [];
    for (let i = 0; i < RAYS; i++) indices.push(0, i + 1, i + 2);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setIndex(indices);
    this.material = new THREE.MeshBasicMaterial({
      color: STATE_COLOR.patrol,
      transparent: true,
      opacity: STATE_OPACITY.patrol,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }

  /** Rebuild the cone from the guard's current position/facing and the static wall grid. */
  update(x: number, z: number, yaw: number, state: GuardState, dt: number): void {
    const range = state === 'chase' ? DETECTION.guardChaseRange : DETECTION.guardPatrolRange;
    const halfFov = state === 'chase' ? DETECTION.guardHalfFovChase : DETECTION.guardHalfFovPatrol;

    this.positions[0] = x;
    this.positions[1] = 0.06;
    this.positions[2] = z;
    for (let i = 0; i <= RAYS; i++) {
      const angle = yaw - halfFov + (2 * halfFov * i) / RAYS;
      const dx = Math.sin(angle);
      const dz = Math.cos(angle);
      const dist = rayCast(x, z, dx, dz, range);
      const o = (i + 1) * 3;
      this.positions[o] = x + dx * dist;
      this.positions[o + 1] = 0.06;
      this.positions[o + 2] = z + dz * dist;
    }
    const attr = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;

    this.targetColor.setHex(STATE_COLOR[state]);
    const a = 1 - Math.exp(-dt * 9);
    this.material.color.lerp(this.targetColor, a);
    this.material.opacity += (STATE_OPACITY[state] - this.material.opacity) * a;
  }
}
