import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshLambertMaterial, MirroredRepeatWrapping, ShaderMaterial, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { bakeMap } from './offscreen';
import { COMMON, OUTPUT } from './common';
import type { ViewCone } from './view';
import { HOLES, RANGE } from './holes';
import { FOREST_GLSL, GRAVEL_GLSL, GRID, TREE_HEIGHT, groundHeight, random, type Tree } from './layout';
import { LEAVES, SUN_VISIBILITY, TONE_HALF, uniforms } from './shading';

export interface GroundTextures { grass: Texture; grassNormal: Texture; gravel: Texture; litter: Texture; tone: Texture }

/** Markens karta: r torrt mot friskt, g fläckar, b nedfallna löv (tätast under kronorna), a kortklippt spelyta. */
export function bakeTone(renderer: WebGLRenderer, size: number, trees: Tree[]): WebGLRenderTarget {
  const f = (v: number) => v.toFixed(2);
  const drops = trees.filter((t) => t.kind !== 7).map((t) => `d(${f(t.x)}, ${f(t.z)}, ${f((t.kind < 4 ? 0.5 : 0.28) * TREE_HEIGHT[t.kind]! * t.scale)});`).join('\n');
  const mown = [...HOLES, RANGE].map(({ tee: a, basket: b }) => `m(vec2(${f(a.x)}, ${f(a.z)}), vec2(${f(b.x)}, ${f(b.z)}));`).join('\n');
  return bakeMap(renderer, size, /* glsl */ `
float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y); }
float fb(vec2 p) { return vn(p) * 0.40 + vn(p * 2.1 + 4.7) * 0.26 + vn(p * 4.3 + 9.1) * 0.18 + vn(p * 9.1 + 1.3) * 0.16; }
vec2 at; float leaves, fair;
void d(float x, float z, float r) { vec2 q = at - vec2(x, z); leaves += exp(-dot(q, q) / (r * r)); }
void m(vec2 a, vec2 b) {
  vec2 e = b - a; float t = clamp(dot(at - a, e) / dot(e, e), 0.0, 1.0);
  fair = min(fair, min(length(at - a - e * t) - 5.2, length(at - b) - 9.0));
}`, /* glsl */ `
vec2 p = (uv - 0.5) * ${(2 * TONE_HALF).toFixed(1)};
at = p + 1.2 * vec2(vn(p * 0.4), vn(p * 0.4 + 30.0)) - 0.6; leaves = 0.0; fair = 1e3;
${drops}
${mown}
float fleck = fb(p * 0.45 + 90.0);
leaves = clamp(leaves, 0.0, 1.0) * (0.12 + 0.38 * fleck);
result = vec4(fb(p * 0.12), fb(p * 0.8 + 50.0), clamp(leaves, 0.0, 1.0), 1.0 - smoothstep(-0.5, 0.5, fair));`,
  {}, { wrapS: MirroredRepeatWrapping, wrapT: MirroredRepeatWrapping, anisotropy: 4 });
}

const normalAt = (x: number, z: number): [number, number, number] => {
  const e = GRID.step, dx = (groundHeight(x + e, z) - groundHeight(x - e, z)) / (2 * e), dz = (groundHeight(x, z + e) - groundHeight(x, z - e)) / (2 * e), l = Math.hypot(dx, 1, dz);
  return [-dx / l, 1 / l, -dz / l];
};
function surface(points: readonly (readonly [number, number, number])[], index: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(points.flat()), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(points.flatMap(([x, , z]) => normalAt(x, z))), 3));
  g.setIndex(index);
  return g;
}

/** Banans mark i rutor som gallras var för sig, plus glesa ringar ut mot horisonten. Nätet är detsamma som fysiken räknar på. */
function geometries(): BufferGeometry[] {
  const { x0, z0, step, nx, nz } = GRID, size = 36, out: BufferGeometry[] = [];
  for (let cz = 0; cz < nz; cz += size) for (let cx = 0; cx < nx; cx += size) {
    const points: [number, number, number][] = [], index: number[] = [], w = size + 1;
    for (let j = 0; j <= size; j++) for (let i = 0; i <= size; i++) {
      const x = x0 + (cx + i) * step, z = z0 + (cz + j) * step;
      points.push([x, groundHeight(x, z), z]);
      if (i < size && j < size) { const a = j * w + i; index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
    }
    out.push(surface(points, index));
  }
  // Första ringen ligger gömd under rutnätets kant, inne i skogen.
  const points: [number, number, number][] = [], index: number[] = [], edge: [number, number][] = [], hx = (nx * step) / 2, hz = (nz * step) / 2, mx = x0 + hx, mz = z0 + hz;
  for (let i = 0; i < 36; i++) edge.push([-hx + (i / 36) * 2 * hx, -hz]);
  for (let i = 0; i < 54; i++) edge.push([hx, -hz + (i / 54) * 2 * hz]);
  for (let i = 0; i < 36; i++) edge.push([hx - (i / 36) * 2 * hx, hz]);
  for (let i = 0; i < 54; i++) edge.push([-hx, hz - (i / 54) * 2 * hz]);
  const n = edge.length, scales = [0.975, 1.02, 1.08, 1.15, 1.24, 1.36, 1.52, 1.75, 2.1, 2.6, 3.3, 4.4];
  scales.forEach((s, r) => edge.forEach(([x, z], i) => {
    const wx = mx + x * s, wz = mz + z * s;
    points.push([wx, groundHeight(wx, wz) - (r ? 0 : 0.5), wz]);
    const a = r * n + i, b = r * n + ((i + 1) % n);
    if (r < scales.length - 1) index.push(a, b, a + n, b, b + n, a + n);
  }));
  return [...out, surface(points, index)];
}

/** Klippt gräs med ränder, ruff, skogsbotten och grusgång. Belyst som spelets föremål så att discens skugga stämmer. */
export function createGround(t: GroundTextures, quality: 'high' | 'low'): Group {
  const material = new MeshLambertMaterial();
  if (quality === 'low') material.defines = { LOW: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { tGrass: { value: t.grass }, tGrassN: { value: t.grassNormal }, tGravel: { value: t.gravel }, tLitter: { value: t.litter }, tTone: { value: t.tone } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vWorldN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;\nvWorldN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWorld;
varying vec3 vWorldN;
uniform sampler2D tGrass, tGrassN, tGravel, tLitter, tTone;
${COMMON}
${SUN_VISIBILITY}
${LEAVES}
${GRAVEL_GLSL}
${FOREST_GLSL}`)
      .replace('#include <map_fragment>', /* glsl */ `
vec2 wp = vWorld.xz;
float camDist = distance(vWorld, cameraPosition), radius = length(wp);
vec4 tone = texture2D(tTone, wp / ${(2 * TONE_HALF).toFixed(1)} + 0.5);
vec3 g1 = texture2D(tGrass, wp / 1.7).rgb, g2 = texture2D(tGrass, mat2(0.8, -0.6, 0.6, 0.8) * wp / 6.3 + 0.37).rgb;
vec3 nTex = texture2D(tGrassN, wp / 1.7).rgb * 2.0 - 1.0;
vec3 surface = mix(g1, g2, 0.38);
// Friskt sommargräs, lite gulare på torra ryggar
surface *= mix(vec3(0.66, 0.90, 0.62), vec3(1.04, 0.98, 0.66), smoothstep(0.28, 0.72, tone.r * 0.55 + tone.g * 0.45)) * (0.82 + 0.36 * tone.g);
float fairway = tone.a * step(max(abs(wp.x), wp.y - 60.0), 80.0);
if (wp.y > 78.0) fairway = 1.0 - smoothstep(9.0, 11.0, abs(wp.x) + (tone.g - 0.5) * 3.0);
surface *= mix(vec3(0.74, 0.76, 0.62), vec3(1.08, 1.10, 1.0) * mix(1.0, mowStripe(wp * 0.72), 1.5), fairway);
#ifndef LOW
float near = 1.0 - smoothstep(5.0, 13.0, camDist);
surface *= mix(1.0, 0.72 + 0.56 * smoothstep(0.03, 0.17, g1.g), near * 0.6);
#endif
// Skogsbotten i brynet och utanför: förna under löven
float wood = smoothstep(-2.0, 5.0, forestDepth(wp) + (tone.g - 0.5) * 7.0);
surface = mix(surface, vec3(0.050, 0.060, 0.022) * (0.5 + 1.0 * tone.g), wood * 0.85);
float gd = gravelDistance(wp) + (tone.g - 0.5) * 1.3 + (g1.g - 0.12) * 2.2;
float gravel = 1.0 - smoothstep(-0.10, 0.16, gd);
vec3 stone = texture2D(tGravel, wp / 2.4).rgb;
if (gravel > 0.0) {
  surface = mix(surface, mix(vec3(dot(stone, vec3(0.33))), stone, 0.75) * vec3(1.35, 1.36, 1.38) + 0.01, gravel);
  nTex.xy *= 1.0 - 0.7 * gravel;
}
surface *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.35, abs(gd - 0.12))) * (1.0 - gravel);
// Löv: rutans egen turordning avgör vilka som ligger här. På håll blir de en jämn färgton.
float amount = tone.b * mix(1.0, 0.7, gravel), fine = 1.0 - smoothstep(14.0, 34.0, camDist);
vec3 mean = vec3(0.16, 0.12, 0.045);
vec3 litterMean = mix(surface, mean, amount * 0.35);
if (fine > 0.0) {
  vec4 l = texture2D(tLitter, wp / 2.4), l2 = texture2D(tLitter, mat2(0.6, 0.8, -0.8, 0.6) * wp / 2.9 + 0.31);
  float k1 = smoothstep(0.35, 0.65, l.a) * smoothstep(-0.05, 0.05, amount * 1.15 - l.b - 0.04);
  float k2 = smoothstep(0.35, 0.65, l2.a) * smoothstep(-0.05, 0.05, amount * 1.05 - 0.22 - l2.b);
  vec3 one = surface * (1.0 - 0.35 * max(l.a, l2.a) * amount);
  one = mix(one, mix(vec3(0.17, 0.10, 0.04), vec3(0.32, 0.25, 0.07), l2.g) * l2.r * 0.80, k2);
  one = mix(one, mix(vec3(0.20, 0.13, 0.05), vec3(0.40, 0.33, 0.09), l.g) * l.r * 0.95, k1);
  nTex.xy = mix(nTex.xy, (vec2(l.g, l.b) - 0.5) * 0.7, k1);
  litterMean = mix(litterMean, one, fine);
}
surface = litterMean;
// Utanför skogsbrynet täcks åsarna av skog
float ridge = smoothstep(120.0, 175.0, radius) * wood;
float crown = valueNoise(wp / 6.5) * 0.6 + valueNoise(wp / 2.7) * 0.4;
surface = mix(surface, leafColor(floor(4.2 * valueNoise(wp / 15.0)), crown) * (0.25 + 0.75 * crown), ridge);
diffuseColor.rgb = surface;
`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
vec3 wn = normalize(vWorldN + vec3(nTex.x, 0.0, -nTex.y) * 0.75 / (1.0 + camDist * 0.07));
normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
float sunny = sunVisible(vWorld);
reflectedLight.directDiffuse *= mix(sunny, 0.24, wood);
float back = pow(max(dot(normalize(vWorld - cameraPosition), uSunDir), 0.0), 3.0);
reflectedLight.directDiffuse *= 1.22 + back * 0.6;
reflectedLight.indirectDiffuse = surface * (uSky * (0.62 + 0.30 * wn.y) * mix(1.0, 0.62, max(wood, (1.0 - sunny) * 0.35)) + uBounce * 0.4);
`)
      .replace('#include <fog_fragment>', '')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = worldFog(gl_FragColor.rgb, vWorld - cameraPosition);\n#include <tonemapping_fragment>');
  };
  const group = new Group();
  group.name = 'mark';
  for (const g of geometries()) {
    const mesh = new Mesh(g, material);
    mesh.receiveShadow = true;
    mesh.renderOrder = 2.5;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return group;
}

interface Spec { name: string; cell: number; blades: number; radius: number; width: number }
const HIGH: Spec[] = [{ name: 'nära', cell: 1, blades: 640, radius: 3.3, width: 0.0046 }, { name: 'mellan', cell: 1, blades: 200, radius: 7, width: 0.0098 }];
const LOW: Spec[] = [{ name: 'nära', cell: 1, blades: 280, radius: 3, width: 0.006 }, { name: 'mellan', cell: 1, blades: 80, radius: 5.5, width: 0.014 }];

/** Strån nära betraktaren, kortklippta på spelytorna och högre i ruffen. */
class Blades {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly cells: InstancedBufferAttribute;
  private readonly max: number;
  constructor(private readonly spec: Spec, seed: number, tone: Texture) {
    const rnd = random(seed), n = spec.blades, grid = Math.ceil(Math.sqrt(n)), blade = new Float32Array(n * 12), t = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = (((i % grid) + rnd()) / grid - 0.5) * spec.cell, z = ((Math.floor(i / grid) + rnd()) / Math.ceil(n / grid) - 0.5) * spec.cell, r = rnd();
      for (let k = 0; k < 3; k++) blade.set([x, z, r, [-1, 1, 0][k]!], (i * 3 + k) * 4);
      t[i * 3 + 2] = 1;
    }
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 9), 3));
    g.setAttribute('aBlade', new BufferAttribute(blade, 4));
    g.setAttribute('aT', new BufferAttribute(t, 1));
    this.max = Math.ceil(((2 * spec.radius) / spec.cell + 2) ** 2);
    this.cells = new InstancedBufferAttribute(new Float32Array(this.max * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('aCell', this.cells);
    this.mesh = new Mesh(g, new ShaderMaterial({
      side: DoubleSide, uniforms: { ...uniforms, tTone: { value: tone }, uRadius: { value: spec.radius }, uWidth: { value: spec.width } },
      vertexShader: /* glsl */ `
${COMMON}
${SUN_VISIBILITY}
${GRAVEL_GLSL}
attribute vec4 aBlade;  // x, z i rutan, slump, sida (-1..1)
attribute float aT;     // 0 rot, 1 spets
attribute vec4 aCell;   // världs-x, världs-z, vridning (0-3), höjd
uniform float uRadius, uWidth;
uniform sampler2D tTone;
varying vec3 vColor;
void main() {
  vec2 q = aBlade.xy;
  q = aCell.z < 0.5 ? q : aCell.z < 1.5 ? vec2(q.y, -q.x) : aCell.z < 2.5 ? -q : vec2(-q.y, q.x);
  vec2 root = aCell.xy + q;
  float y = aCell.w, rnd = aBlade.z, rnd2 = fract(rnd * 57.31 + aCell.x * 0.37 + aCell.y * 0.73);
  vec4 tone = texture2D(tTone, root / ${(2 * TONE_HALF).toFixed(1)} + 0.5);
  float h = (0.022 + 0.030 * rnd2) * (0.75 + 0.5 * tone.g) * step(0.25, gravelDistance(root)) * mix(2.3, 0.85, root.y > 78.0 ? step(abs(root.x), 10.0) : tone.a);
  vec3 toCam = cameraPosition - vec3(root.x, y, root.y);
  float d = length(toCam.xz);
  h *= smoothstep(0.0, 0.18, (1.0 - d / uRadius) * 1.6 - rnd * 0.6);
  float a = rnd * 43.7 + rnd2 * 6.28;
  vec2 dir = vec2(cos(a), sin(a)), side = normalize(vec2(toCam.z, -toCam.x) + dir * d * 0.55);
  float w = uWidth * (0.7 + 0.6 * rnd2) * (1.0 + d * 0.10) * mix(0.42, 1.0, smoothstep(0.7, 3.2, d)) * step(1e-4, h);
  float t = aT, lean = 0.6 * (0.4 + rnd2);
  vec2 sway = uWind.xz * (0.05 + 0.10 * (0.5 + 0.5 * sin(uTime * 2.1 - dot(root, vec2(0.35, 0.5)))));
  vec3 p = vec3(root.x, y, root.y);
  p.xz += (dir * lean + sway * min(h * 6.0, 1.4)) * h * t * t + side * aBlade.w * w * (1.0 - t);
  p.y += h * t * (1.0 - 0.28 * lean * t);
  vec3 view = normalize(p - cameraPosition);
  float dry = smoothstep(0.28, 0.72, tone.r * 0.55 + tone.g * 0.45);
  vec3 albedo = mix(vec3(0.036, 0.078, 0.013), vec3(0.100, 0.145, 0.027), rnd2) * mix(vec3(0.88, 1.0, 0.95), vec3(1.42, 1.12, 0.95), dry);
  albedo = mix(albedo, vec3(0.30, 0.24, 0.09), step(0.90, fract(rnd * 17.0)) * 0.8) * mowStripe(root * 0.72) * mix(0.55, 1.28, t);
  float back = pow(max(dot(view, uSunDir * vec3(1.0, 0.35, 1.0)), 0.0), 3.0);
  vec3 lit = uSun * sunVisible(vec3(root.x, y, root.y)) * (0.58 + 0.3 * rnd2 * t + 0.9 * back * t) + uSky * 0.9 + uBounce * 0.4;
  vColor = worldFog(albedo * lit, p - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
      fragmentShader: `varying vec3 vColor;\nvoid main() {\n  gl_FragColor = vec4(vColor, 1.0);\n  ${OUTPUT}\n}`,
    }));
    this.mesh.name = `gräs ${spec.name}`;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
  }

  update(view: ViewCone): void {
    const { cell, radius } = this.spec, out = this.cells.array as Float32Array, reach = radius + cell * 0.5;
    let n = 0;
    for (let ix = Math.floor((view.x - radius) / cell); ix <= Math.floor((view.x + radius) / cell); ix++) {
      for (let iz = Math.floor((view.z - radius) / cell); iz <= Math.floor((view.z + radius) / cell); iz++) {
        const x = (ix + 0.5) * cell, z = (iz + 0.5) * cell;
        if ((x - view.x) ** 2 + (z - view.z) ** 2 > reach * reach || n >= this.max || !view.sees(x, z, cell * 0.75)) continue;
        out[n * 4] = x;
        out[n * 4 + 1] = z;
        out[n * 4 + 2] = (ix * 7 + iz * 13) & 3;
        out[n * 4 + 3] = groundHeight(x, z);
        n++;
      }
    }
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    this.cells.needsUpdate = true;
  }
}

export class Lawn {
  readonly meshes: Mesh[];
  private readonly layers: Blades[];
  constructor(quality: 'high' | 'low', tone: Texture) {
    this.layers = (quality === 'high' ? HIGH : LOW).map((s, i) => new Blades(s, 71 + i, tone));
    this.meshes = this.layers.map((l) => l.mesh);
  }
  update(view: ViewCone): void { for (const l of this.layers) l.update(view); }
}
