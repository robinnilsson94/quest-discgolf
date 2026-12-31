import { BufferAttribute, BufferGeometry, DataTexture, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Mesh, MeshLambertMaterial, MirroredRepeatWrapping, ShaderMaterial, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { bakeMap } from './offscreen';
import { COMMON, OUTPUT } from './common';
import type { ViewCone } from './view';
import { FIELDS, LEAVES, SUN_VISIBILITY, TONE_SIZE, uniforms } from './shading';
import { BUSH, CHUNK, TREE_HEIGHT, random, type Site, type Tree } from './site';

export interface GroundTextures { grass: Texture; grassNormal: Texture; gravel: Texture; litter: Texture; forest: Texture; tone: Texture }

/** Brus som marken delar: r torrt mot friskt, g fläckar, b stora moln av skugga. */
export function bakeTone(renderer: WebGLRenderer, size: number): WebGLRenderTarget {
  return bakeMap(renderer, size, /* glsl */ `
float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y); }
float fb(vec2 p) { return vn(p) * 0.40 + vn(p * 2.1 + 4.7) * 0.26 + vn(p * 4.3 + 9.1) * 0.18 + vn(p * 9.1 + 1.3) * 0.16; }`, /* glsl */ `
vec2 p = (uv - 0.5) * ${TONE_SIZE.toFixed(1)};
result = vec4(fb(p * 0.12), fb(p * 0.8 + 50.0), fb(p * 0.045 + 20.0), 1.0);`,
  {}, { wrapS: MirroredRepeatWrapping, wrapT: MirroredRepeatWrapping, anisotropy: 4 });
}

/** Banans fält som bild, en ruta per hörn i marknätet. Se FIELDS i shading.ts. */
export function fieldTexture(site: Site, trees: readonly Tree[]): DataTexture {
  const { x0, z0, step, nx, nz } = site.spec.grid, w = nx + 1, h = nz + 1, data = new Uint8Array(w * h * 4), leaves = new Float32Array(w * h);
  for (const t of trees) {
    if (t.kind === BUSH) continue;
    const r = (t.kind < 4 ? 0.5 : 0.28) * TREE_HEIGHT[t.kind]! * t.scale, reach = Math.ceil((r * 1.8) / step), ci = Math.round((t.x - x0) / step), cj = Math.round((t.z - z0) / step);
    for (let j = Math.max(0, cj - reach); j <= Math.min(nz, cj + reach); j++) for (let i = Math.max(0, ci - reach); i <= Math.min(nx, ci + reach); i++) {
      const d2 = (x0 + i * step - t.x) ** 2 + (z0 + j * step - t.z) ** 2;
      leaves[j * w + i]! += Math.exp(-d2 / (r * r));
    }
  }
  const byte = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let k = 0; k < w * h; k++) {
    data[k * 4] = byte(site.forestField[k]! / 16 + 0.5);
    data[k * 4 + 1] = byte(site.pathField[k]! / 8 + 0.5);
    data[k * 4 + 2] = byte(Math.min(1, leaves[k]!));
    data[k * 4 + 3] = byte(site.mownField[k]! / 8 + 0.5);
  }
  const t = new DataTexture(data, w, h);
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}


/** Rutans kant viks ned så här långt, så att grövre grannar inte lämnar springor. */
const SKIRT = 0.7;
/** Avståndet där en ruta byter till varannan och var fjärde punkt, meter från rutans kant. */
const LOD = [18, 95] as const;

/** Trianglar för en ruta med `step` mellan punkterna, plus kjolen runt om. */
function chunkIndex(step: number): BufferAttribute {
  const w = CHUNK + 1, out: number[] = [], skirt = w * w;
  for (let j = 0; j < CHUNK; j += step) for (let i = 0; i < CHUNK; i += step) {
    const a = j * w + i, b = a + step, c = a + w * step, d = c + step;
    out.push(a, c, b, b, c, d);
  }
  // Kjolens hörn ligger i ordning runt kanten: norr, öster, söder, väster
  const edge = (k: number): number => (k < CHUNK ? k : k < 2 * CHUNK ? (k - CHUNK) * w + CHUNK : k < 3 * CHUNK ? CHUNK * w + 3 * CHUNK - k : k < 4 * CHUNK ? (4 * CHUNK - k) * w : 0);
  for (let k = 0; k < 4 * CHUNK; k += step) {
    const a = edge(k), b = edge(k + step), c = skirt + k, d = skirt + ((k + step) % (4 * CHUNK));
    out.push(a, b, c, b, d, c);
  }
  return new BufferAttribute(new Uint16Array(out), 1);
}

interface Chunk { mesh: Mesh; levels: BufferGeometry[]; x: number; z: number; half: number }

/** Banans mark i rutor som gallras var för sig och förenklas på håll. Nätet är detsamma som fysiken räknar på. */
function chunks(site: Site): Omit<Chunk, 'mesh'>[] {
  const { x0, z0, step, nx, nz } = site.spec.grid, w = nx + 1, out: Omit<Chunk, 'mesh'>[] = [], index = [1, 2, 4].map(chunkIndex), n = CHUNK + 1, half = (CHUNK * step) / 2;
  const h = (i: number, j: number): number => site.heights[Math.max(0, Math.min(nz, j)) * w + Math.max(0, Math.min(nx, i))]!;
  for (let cz = 0; cz < nz; cz += CHUNK) for (let cx = 0; cx < nx; cx += CHUNK) {
    const position = new Float32Array((n * n + 4 * CHUNK) * 3), normal = new Float32Array(position.length);
    const put = (k: number, i: number, j: number, drop: number): void => {
      const dx = (h(i + 1, j) - h(i - 1, j)) / (2 * step), dz = (h(i, j + 1) - h(i, j - 1)) / (2 * step), l = Math.sqrt(dx * dx + dz * dz + 1);
      position[k * 3] = x0 + i * step; position[k * 3 + 1] = h(i, j) - drop; position[k * 3 + 2] = z0 + j * step;
      normal[k * 3] = -dx / l; normal[k * 3 + 1] = 1 / l; normal[k * 3 + 2] = -dz / l;
    };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) put(j * n + i, cx + i, cz + j, 0);
    for (let k = 0; k < CHUNK; k++) {
      const s = n * n;
      put(s + k, cx + k, cz, SKIRT); put(s + CHUNK + k, cx + CHUNK, cz + k, SKIRT);
      put(s + 2 * CHUNK + k, cx + CHUNK - k, cz + CHUNK, SKIRT); put(s + 3 * CHUNK + k, cx, cz + CHUNK - k, SKIRT);
    }
    const p = new BufferAttribute(position, 3), q = new BufferAttribute(normal, 3);
    const levels = index.map((ix) => {
      const g = new BufferGeometry();
      g.setAttribute('position', p);
      g.setAttribute('normal', q);
      g.setIndex(ix);
      return g;
    });
    levels[0]!.computeBoundingSphere();
    for (const g of levels) g.boundingSphere = levels[0]!.boundingSphere;
    out.push({ levels, x: x0 + (cx + CHUNK / 2) * step, z: z0 + (cz + CHUNK / 2) * step, half });
  }
  return out;
}

/** Glesa ringar från nätets kant ut mot horisonten. Den första ligger gömd under kanten. */
function outskirts(site: Site): BufferGeometry {
  const { x0, z0, step, nx, nz } = site.spec.grid, hx = (nx * step) / 2, hz = (nz * step) / 2, mx = x0 + hx, mz = z0 + hz;
  const position: number[] = [], normal: number[] = [], index: number[] = [], edge: [number, number][] = [], a = 40, b = 54;
  for (let i = 0; i < a; i++) edge.push([-hx + (i / a) * 2 * hx, -hz]);
  for (let i = 0; i < b; i++) edge.push([hx, -hz + (i / b) * 2 * hz]);
  for (let i = 0; i < a; i++) edge.push([hx - (i / a) * 2 * hx, hz]);
  for (let i = 0; i < b; i++) edge.push([-hx, hz - (i / b) * 2 * hz]);
  const n = edge.length, { hills } = site.spec, small = hx < 150, scales = small ? [0.975, 1.02, 1.08, 1.15, 1.24, 1.36, 1.52, 1.75, 2.1, 2.6, 3.3, 4.4] : [0.985, 1.01, 1.04, 1.08, 1.14, 1.22, 1.34, 1.5, 1.7, 2, 2.4];
  scales.forEach((s, r) => edge.forEach(([x, z], i) => {
    const wx = mx + x * s, wz = mz + z * s, e = 2, dx = (hills(wx + e, wz) - hills(wx - e, wz)) / (2 * e), dz = (hills(wx, wz + e) - hills(wx, wz - e)) / (2 * e), l = Math.hypot(dx, 1, dz);
    position.push(wx, site.height(wx, wz) - (r ? 0 : 0.5), wz);
    normal.push(-dx / l, 1 / l, -dz / l);
    const p = r * n + i, q = r * n + ((i + 1) % n);
    if (r < scales.length - 1) index.push(p, q, p + n, q, q + n, p + n);
  }));
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setIndex(index);
  return g;
}

/** Klippt gräs med ränder, ruff, skogsbotten och grusgång. Belyst som spelets föremål så att discens skugga stämmer. */
export function groundMaterial(t: GroundTextures, quality: 'high' | 'low'): MeshLambertMaterial {
  const material = new MeshLambertMaterial();
  if (quality === 'low') material.defines = { LOW: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { tGrass: { value: t.grass }, tGrassN: { value: t.grassNormal }, tGravel: { value: t.gravel }, tLitter: { value: t.litter }, tTone: { value: t.tone }, tForest: { value: t.forest } });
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
${FIELDS}
uniform sampler2D tForest;
uniform vec4 uRidge;`)
      .replace('#include <map_fragment>', /* glsl */ `
vec2 wp = vWorld.xz;
float camDist = distance(vWorld, cameraPosition), radius = length(wp);
vec4 tone = texture2D(tTone, wp / ${TONE_SIZE.toFixed(1)} + 0.5), field = fields(wp);
vec3 g1 = texture2D(tGrass, wp / 1.7).rgb, g2 = texture2D(tGrass, mat2(0.8, -0.6, 0.6, 0.8) * wp / 6.3 + 0.37).rgb;
vec3 nTex = texture2D(tGrassN, wp / 1.7).rgb * 2.0 - 1.0;
vec3 surface = mix(g1, g2, 0.38);
// Friskt sommargräs, lite gulare på torra ryggar
surface *= mix(vec3(0.66, 0.90, 0.62), vec3(1.04, 0.98, 0.66), smoothstep(0.28, 0.72, tone.r * 0.55 + tone.g * 0.45)) * (0.82 + 0.36 * tone.g);
float fairway = 1.0 - smoothstep(-0.5, 0.5, field.w + (tone.g - 0.5) * 1.6);
surface *= mix(vec3(0.94, 0.88, 0.62) * (0.72 + 0.44 * tone.r), vec3(1.08, 1.10, 1.0) * mix(1.0, mowStripe(wp * 0.72), 1.5), fairway);
#ifndef LOW
float near = 1.0 - smoothstep(5.0, 13.0, camDist);
surface *= mix(1.0, 0.72 + 0.56 * smoothstep(0.03, 0.17, g1.g), near * 0.6);
#endif
// Skogsbotten i brynet och utanför: förna under löven
float ridge = smoothstep(uRidge.x, uRidge.y, radius), wood = max(smoothstep(-2.0, 5.0, field.x + (tone.g - 0.5) * 7.0), smoothstep(uRidge.z, uRidge.w, radius));
ridge *= wood;
if (wood > 0.0) surface = mix(surface, texture2D(tForest, wp / 3.1).rgb * (0.45 + 0.75 * tone.g), wood * 0.9);
float gd = field.y + (tone.g - 0.5) * 1.3 + (g1.g - 0.12) * 2.2;
float gravel = 1.0 - smoothstep(-0.10, 0.16, gd);
vec3 stone = texture2D(tGravel, wp / 2.4).rgb;
if (gravel > 0.0) {
  surface = mix(surface, mix(vec3(dot(stone, vec3(0.33))), stone, 0.75) * vec3(0.84, 0.82, 0.79) + 0.01, gravel);
  nTex.xy *= 1.0 - 0.7 * gravel;
}
surface *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.35, abs(gd - 0.12))) * (1.0 - gravel);
// Löv: rutans egen turordning avgör vilka som ligger här. På håll blir de en jämn färgton.
float amount = field.z * (0.12 + 0.38 * tone.g) * mix(1.0, 0.7, gravel), fine = 1.0 - smoothstep(14.0, 34.0, camDist);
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
#ifndef LOW
// Molnens skuggor drar långsamt över landskapet
sunny *= 1.0 - 0.38 * smoothstep(0.50, 0.62, texture2D(tTone, (wp - uTime * vec2(2.2, 1.3)) / 760.0).b);
#endif
reflectedLight.directDiffuse *= mix(sunny, 0.24, wood);
float back = pow(max(dot(normalize(vWorld - cameraPosition), uSunDir), 0.0), 3.0);
reflectedLight.directDiffuse *= 1.22 + back * 0.6;
reflectedLight.indirectDiffuse = surface * (uSky * (0.62 + 0.30 * wn.y) * mix(1.0, 0.62, max(wood, (1.0 - sunny) * 0.35)) + uBounce * 0.4);
`)
      .replace('#include <fog_fragment>', '')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = worldFog(gl_FragColor.rgb, vWorld - cameraPosition);\n#include <tonemapping_fragment>');
  };
  return material;
}

export class Ground {
  readonly group = new Group();
  private readonly chunks: Chunk[];

  constructor(site: Site, material: MeshLambertMaterial) {
    this.group.name = 'mark';
    const add = (g: BufferGeometry): Mesh => {
      const mesh = new Mesh(g, material);
      mesh.receiveShadow = true;
      mesh.renderOrder = 2.5;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      return mesh;
    };
    this.chunks = chunks(site).map((c) => ({ ...c, mesh: add(c.levels[0]!) }));
    add(outskirts(site));
  }

  update({ x, z }: ViewCone): void {
    for (const c of this.chunks) {
      const d = Math.hypot(Math.max(0, Math.abs(x - c.x) - c.half), Math.max(0, Math.abs(z - c.z) - c.half));
      c.mesh.geometry = c.levels[d < LOD[0] ? 0 : d < LOD[1] ? 1 : 2]!;
    }
  }
}

interface Spec { name: string; cell: number; blades: number; radius: number; width: number; /** Bara högt gräs utanför klippta ytor. */ rough?: boolean }
const HIGH: Spec[] = [{ name: 'nära', cell: 1, blades: 640, radius: 3.3, width: 0.0046 }, { name: 'mellan', cell: 1, blades: 200, radius: 8, width: 0.0098 }, { name: 'ruff', cell: 2, blades: 115, radius: 34, width: 0.016, rough: true }];
const LOW: Spec[] = [{ name: 'nära', cell: 1, blades: 280, radius: 3, width: 0.006 }, { name: 'mellan', cell: 1, blades: 80, radius: 5.5, width: 0.014 }, { name: 'ruff', cell: 2, blades: 50, radius: 16, width: 0.02, rough: true }];

/** Strån nära betraktaren, kortklippta på spelytorna och högre i ruffen. */
class Blades {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly cells: InstancedBufferAttribute;
  private readonly slopes: InstancedBufferAttribute;
  private readonly max: number;
  constructor(private readonly site: Site, private readonly spec: Spec, seed: number, tone: Texture) {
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
    this.slopes = new InstancedBufferAttribute(new Float32Array(this.max * 2), 2).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('aCell', this.cells);
    g.setAttribute('aSlope', this.slopes);
    this.mesh = new Mesh(g, new ShaderMaterial({
      side: DoubleSide, defines: spec.rough ? { ROUGH: '' } : {}, uniforms: { ...uniforms, tTone: { value: tone }, uRadius: { value: spec.radius }, uWidth: { value: spec.width } },
      vertexShader: /* glsl */ `
${COMMON}
${SUN_VISIBILITY}
${FIELDS}
attribute vec2 aSlope;  // markens lutning i rutan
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
  float y = aCell.w + dot(q, aSlope), rnd = aBlade.z, rnd2 = fract(rnd * 57.31 + aCell.x * 0.37 + aCell.y * 0.73);
  vec4 tone = texture2D(tTone, root / ${TONE_SIZE.toFixed(1)} + 0.5), field = fields(root);
  float open = step(0.25, field.y), rough = smoothstep(-0.3, 1.2, field.w + (tone.g - 0.5) * 1.6);
#ifdef ROUGH
  // Tuvor: högre där det är torrt, glest i skogen
  float h = (0.10 + 0.20 * rnd2 * rnd2) * smoothstep(0.30, 0.62, tone.r * 0.6 + tone.g * 0.4) * rough * open * (1.0 - smoothstep(-1.0, 3.0, field.x)) * step(0.3, tone.g);
#else
  float h = (0.022 + 0.030 * rnd2) * (0.75 + 0.5 * tone.g) * open * mix(0.85, 2.4, rough);
#endif
  vec3 toCam = cameraPosition - vec3(root.x, y, root.y);
  float d = length(toCam.xz);
  h *= smoothstep(0.0, 0.18, (1.0 - d / uRadius) * 1.6 - rnd * 0.6);
  float a = rnd * 43.7 + rnd2 * 6.28;
  vec2 dir = vec2(cos(a), sin(a)), side = normalize(vec2(toCam.z, -toCam.x) + dir * d * 0.55);
#ifdef ROUGH
  float flower = step(0.95, fract(rnd * 71.0)) * step(0.45, tone.g);
#endif
  float w = uWidth * (0.7 + 0.6 * rnd2) * (1.0 + d * 0.10) * mix(0.42, 1.0, smoothstep(0.7, 3.2, d)) * step(1e-4, h);
  float t = aT, lean = 0.6 * (0.4 + rnd2);
  vec2 sway = uWind.xz * (0.05 + 0.10 * (0.5 + 0.5 * sin(uTime * 2.1 - dot(root, vec2(0.35, 0.5)))));
  vec3 p = vec3(root.x, y, root.y);
  p.xz += (dir * lean + sway * min(h * 6.0, 1.4)) * h * t * t + side * aBlade.w * w * (1.0 - t);
  p.y += h * t * (1.0 - 0.28 * lean * t);
#ifdef ROUGH
  // Ängsblommor: strået ersätts av en liten blomma uppe i gräset
  if (flower > 0.5) { p = vec3(root.x, y + h * 0.95, root.y); p.xz += side * aBlade.w * (0.012 + 0.0011 * d); p.y += (0.5 - t) * (0.026 + 0.0022 * d) * step(1e-4, h); }
#endif
  vec3 view = normalize(p - cameraPosition);
  float dry = smoothstep(0.28, 0.72, tone.r * 0.55 + tone.g * 0.45);
  vec3 albedo = mix(vec3(0.036, 0.078, 0.013), vec3(0.100, 0.145, 0.027), rnd2) * mix(vec3(0.88, 1.0, 0.95), vec3(1.42, 1.12, 0.95), dry);
  albedo = mix(albedo, vec3(0.30, 0.24, 0.09), step(0.90, fract(rnd * 17.0)) * 0.8) * mowStripe(root * 0.72) * mix(0.55, 1.28, t);
#ifdef ROUGH
  albedo = mix(albedo * 0.85, vec3(0.16, 0.15, 0.06), 0.45 * rnd2 * t);
  if (flower > 0.5) albedo = rnd2 < 0.45 ? vec3(0.72, 0.72, 0.66) : rnd2 < 0.8 ? vec3(0.80, 0.56, 0.05) : vec3(0.36, 0.20, 0.55);
#endif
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
    const { cell, radius } = this.spec, out = this.cells.array as Float32Array, slopes = this.slopes.array as Float32Array, reach = radius + cell * 0.5;
    let n = 0;
    for (let ix = Math.floor((view.x - radius) / cell); ix <= Math.floor((view.x + radius) / cell); ix++) {
      for (let iz = Math.floor((view.z - radius) / cell); iz <= Math.floor((view.z + radius) / cell); iz++) {
        const x = (ix + 0.5) * cell, z = (iz + 0.5) * cell;
        if ((x - view.x) ** 2 + (z - view.z) ** 2 > reach * reach || n >= this.max || !view.sees(x, z, cell * 0.75)) continue;
        if (this.spec.rough && (this.site.mown(x, z) < -1.8 || this.site.forest(x, z) > 3.5)) continue;
        out[n * 4] = x;
        out[n * 4 + 1] = z;
        out[n * 4 + 2] = (ix * 7 + iz * 13) & 3;
        const h = this.site.height;
        out[n * 4 + 3] = h(x, z);
        slopes[n * 2] = (h(x + 0.6, z) - h(x - 0.6, z)) / 1.2;
        slopes[n * 2 + 1] = (h(x, z + 0.6) - h(x, z - 0.6)) / 1.2;
        n++;
      }
    }
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    this.cells.needsUpdate = this.slopes.needsUpdate = true;
  }
}

export class Lawn {
  readonly meshes: Mesh[];
  private readonly layers: Blades[];
  constructor(site: Site, quality: 'high' | 'low', tone: Texture) {
    this.layers = (quality === 'high' ? HIGH : LOW).map((s, i) => new Blades(site, s, 71 + i, tone));
    this.meshes = this.layers.map((l) => l.mesh);
  }
  update(view: ViewCone): void { for (const l of this.layers) l.update(view); }
}
