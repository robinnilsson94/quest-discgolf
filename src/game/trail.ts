import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, ShaderMaterial, Vector3 } from 'three';

const POINTS = 260;
const STEP = 0.4;
const a = new Vector3();
const b = new Vector3();
const side = new Vector3();

/** Ett ljust band efter discen, så att man kan läsa kurvan även när discen är liten i fjärran. */
export class Trail {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly path = Array.from({ length: POINTS }, () => new Vector3());
  private readonly position = new BufferAttribute(new Float32Array(POINTS * 6), 3).setUsage(DynamicDrawUsage) as BufferAttribute;
  private count = 0;
  private fade = 0;

  constructor() {
    const g = new BufferGeometry(), along = new Float32Array(POINTS * 2), index: number[] = [];
    for (let i = 0; i < POINTS; i++) {
      along[i * 2] = along[i * 2 + 1] = i;
      if (i < POINTS - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    g.setAttribute('position', this.position);
    g.setAttribute('aAlong', new BufferAttribute(along, 1));
    g.setIndex(index);
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { uCount: { value: 1 }, uFade: { value: 1 } },
      vertexShader: 'attribute float aAlong;\nvarying float vAlong;\nvoid main() { vAlong = aAlong; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
uniform float uCount, uFade;
varying float vAlong;
void main() {
  float t = vAlong / uCount;
  gl_FragColor = vec4(mix(vec3(1.0, 0.45, 0.06), vec3(1.0, 0.85, 0.55), t) * smoothstep(0.0, 0.12, t) * (0.25 + 0.55 * t) * uFade, 1.0);
}`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
  }

  start(from: Vector3): void {
    this.path[0]!.copy(from);
    this.count = 1;
    this.fade = 1;
    this.mesh.visible = false;
  }

  hide(): void {
    this.mesh.visible = false;
    this.count = 0;
  }

  /** `point` är discens läge medan den flyger, annars null: då tonar bandet bort. */
  update(point: Vector3 | null, eye: Vector3, dt: number): void {
    if (!this.count) return;
    if (point) {
      const last = this.path[this.count - 1]!;
      if (last.distanceToSquared(point) > STEP * STEP && this.count < POINTS) this.path[this.count++]!.copy(point);
    } else if ((this.fade -= dt * 0.35) <= 0) return this.hide();
    if (this.count < 3) return;
    const out = this.position.array as Float32Array;
    for (let i = 0; i < this.count; i++) {
      const p = this.path[i]!;
      a.copy(this.path[Math.min(this.count - 1, i + 1)]!).sub(this.path[Math.max(0, i - 1)]!);
      b.copy(eye).sub(p);
      const away = b.length();
      side.crossVectors(a, b).normalize().multiplyScalar(0.012 + 0.0016 * away);
      out[i * 6] = p.x + side.x; out[i * 6 + 1] = p.y + side.y; out[i * 6 + 2] = p.z + side.z;
      out[i * 6 + 3] = p.x - side.x; out[i * 6 + 4] = p.y - side.y; out[i * 6 + 5] = p.z - side.z;
    }
    this.position.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, (this.count - 1) * 6);
    this.mesh.material.uniforms.uCount!.value = this.count;
    this.mesh.material.uniforms.uFade!.value = this.fade;
    this.mesh.visible = true;
  }
}
