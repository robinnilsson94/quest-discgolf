import type { Tree as Obstacle } from '../physics/types';
import { fairwayDistance, HOLES, RANGE, type Spot } from './holes';

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Klubbhuset: framsidans vänstra hörn och vridning. Lokalt går huset 15 m längs +X med framsidan mot +Z. */
export const HOUSE = { x: -9, z: -57, rotation: 0.1, width: 15.2, depth: 8 } as const;

/** Meter in i skogen; negativt ute på banan. Träningsängen är en öppning åt söder. */
export function forestDepth(x: number, z: number): number {
  const wave = 3 * Math.sin(Math.atan2(z, x) * 7 + 1) + 2 * Math.sin(Math.atan2(z, x) * 13);
  const course = Math.hypot(x, z * 1.02) - 73 + wave;
  const meadow = Math.max(Math.abs(x) - 30 + wave * 0.6, z - 172, 40 - z);
  return Math.min(course, meadow);
}
export const FOREST_GLSL = /* glsl */ `
float forestDepth(vec2 p) {
  float a = atan(p.y, p.x), wave = 3.0 * sin(a * 7.0 + 1.0) + 2.0 * sin(a * 13.0);
  return min(length(vec2(p.x, p.y * 1.02)) - 73.0 + wave, max(max(abs(p.x) - 30.0 + wave * 0.6, p.y - 172.0), 40.0 - p.y));
}`;

const knoll = (x: number, z: number, at: Spot, height: number, radius: number): number =>
  height * Math.exp(-((x - at.x) ** 2 + (z - at.z) ** 2) / (radius * radius));

function hills(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const roll = 1.15 * Math.sin(x * 0.043 + 0.6) * Math.cos(z * 0.038 - 0.3) + 0.45 * Math.sin(x * 0.085 + z * 0.066 + 1) + 0.12 * Math.sin(x * 0.21 - z * 0.17);
  const own = knoll(x, z, HOLES[1]!.tee, 1.9, 11) + knoll(x, z, HOLES[3]!.basket, 1.8, 9) + knoll(x, z, HOLES[5]!.tee, 1.1, 10)
    - knoll(x, z, HOLES[6]!.basket, 1.0, 12) + knoll(x, z, HOLES[8]!.tee, 1.2, 9);
  const angle = Math.atan2(z, x);
  const far = smoothstep(95, 230, r) * (9 + 5 * Math.sin(angle * 3 + 0.7) + 2 * Math.sin(angle * 7)) * (1 - 0.8 * smoothstep(0.5, 0.95, z / (r || 1)));
  return roll * (1 - 0.6 * smoothstep(60, 120, z)) + own + far;
}

/** Plana ytor: tee, korgar och huset. Radien är helt plan, sedan ansluter marken mjukt. */
interface Pad extends Spot { inner: number; outer: number; y: number }
const PADS: readonly Pad[] = [
  ...[...HOLES, RANGE].flatMap(({ tee, basket }) => [{ ...tee, inner: 2.9, outer: 7 }, { ...basket, inner: 1.6, outer: 5 }]),
  { x: -1.5, z: -57, inner: 13, outer: 19 },
].map((p) => ({ ...p, y: hills(p.x, p.z) }));

function rawHeight(x: number, z: number): number {
  let y = hills(x, z);
  for (const p of PADS) {
    const d2 = (x - p.x) ** 2 + (z - p.z) ** 2;
    if (d2 < p.outer * p.outer) y += (p.y - y) * (1 - smoothstep(p.inner, p.outer, Math.sqrt(d2)));
  }
  return y;
}

/** Rutnätet som både bilden och fysiken använder, så att discen alltid ligger på marken man ser. */
export const GRID = { x0: -90, z0: -90, step: 1.25, nx: 144, nz: 216 } as const;
const heights = new Float32Array((GRID.nx + 1) * (GRID.nz + 1));
for (let j = 0; j <= GRID.nz; j++) for (let i = 0; i <= GRID.nx; i++) heights[j * (GRID.nx + 1) + i] = rawHeight(GRID.x0 + i * GRID.step, GRID.z0 + j * GRID.step);

/** Markens höjd i meter: exakt på nätets trianglar inne på banan, formeln utanför. */
export function groundHeight(x: number, z: number): number {
  const u = (x - GRID.x0) / GRID.step, v = (z - GRID.z0) / GRID.step;
  if (!(u >= 0 && v >= 0 && u < GRID.nx && v < GRID.nz)) return rawHeight(x, z);
  const i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, k = j * (GRID.nx + 1) + i;
  const a = heights[k]!, b = heights[k + 1]!, c = heights[k + GRID.nx + 1]!, d = heights[k + GRID.nx + 2]!;
  // Rutan delas längs diagonalen b-c, som i ground.ts.
  return s + t < 1 ? a + (b - a) * s + (c - a) * t : d + (c - d) * (1 - s) + (b - d) * (1 - t);
}

/** Grusgången från parkeringen förbi klubbhuset: brytpunkter och halv bredd. Samma uttryck byggs till GLSL. */
const GRAVEL: readonly (readonly [number, number, number])[] = [[-70, -40, 1.3], [-38, -47, 1.4], [-12, -49.5, 2.2], [8, -48, 1.8], [22, -44, 1.1], [44, -37, 0.9]];
export function gravelDistance(x: number, z: number): number {
  let d = 1e9;
  for (let i = 1; i < GRAVEL.length; i++) {
    const [ax, az, aw] = GRAVEL[i - 1]!, [bx, bz, bw] = GRAVEL[i]!, dx = bx - ax, dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t) - aw - (bw - aw) * t);
  }
  return d;
}
const v2 = (a: number, b: number) => `vec2(${a.toFixed(2)}, ${b.toFixed(2)})`;
export const GRAVEL_GLSL = `float gravelDistance(vec2 p) { float d = 1e9, t; vec2 q;\n${GRAVEL.slice(1).map(([bx, bz, bw], i) => {
  const [ax, az, aw] = GRAVEL[i]!;
  return `q = p - ${v2(ax, az)}; t = clamp(dot(q, ${v2(bx - ax, bz - az)}) / ${((bx - ax) ** 2 + (bz - az) ** 2).toFixed(3)}, 0.0, 1.0); d = min(d, length(q - t * ${v2(bx - ax, bz - az)}) - ${aw.toFixed(2)} - t * (${(bw - aw).toFixed(2)}));`;
}).join('\n')}\nreturn d; }`;

/** Näten i autumn-trees.glb. */
export const TREES = ['maple0', 'maple1', 'broad0', 'broad1', 'tall0', 'tall1', 'tall2', 'bush'] as const;
export const TREE_HEIGHT = [13.4, 10.6, 10.8, 9.1, 19.7, 18.2, 16.8, 4.7] as const;
/** Stam och krona för fysiken, i samma ordning: stamradie, stamhöjd, kronradie, underkant, överkant, täthet. */
const SHAPE: readonly (readonly [number, number, number, number, number, number])[] = [
  [0.21, 8, 4.3, 1.4, 13.6, 1], [0.19, 6, 4.1, 1.3, 10.8, 1], [0.22, 6, 5.1, 1.4, 11, 1], [0.2, 5, 4.5, 1.3, 9.3, 1],
  [0.16, 14, 3.3, 6.8, 19.8, 0.8], [0.16, 13, 3.4, 6.2, 18.3, 0.8], [0.15, 11, 3.5, 4.1, 17, 0.8], [0.06, 1.2, 2.5, -0.6, 4.6, 1.5],
];
/** Paletter, se LEAVES i shading.ts. */
const DEEP = 0, OAK = 1, BIRCH = 2, LIME = 3, OLIVE = 4;

export interface Tree { x: number; y: number; z: number; rotation: number; scale: number; kind: number; palette: number; tint: number }

/** Träd som ger hålen deras form: x, z, sort, palett, skala. */
const FEATURES: readonly (readonly [number, number, number, number, number])[] = [
  // 2: två höga stammar med en lucka emellan
  [52.6, -5, 4, BIRCH, 0.95], [45.4, 1.5, 6, BIRCH, 1],
  // 4: porten
  [-7, 43.2, 1, OAK, 0.85], [-6, 53.6, 3, LIME, 0.9],
  // 5: trädraden till vänster
  [-39.5, 33, 0, DEEP, 0.9], [-42, 24, 2, OAK, 0.85], [-43.5, 15, 5, BIRCH, 0.95],
  // 6: långt men med sikt
  [-19, 15.6, 2, LIME, 0.8], [-12, 5.4, 6, BIRCH, 0.95],
  // 7: trädet mitt på
  [17.6, 1.5, 5, BIRCH, 0.92],
  // 8: kronor att gå under eller runt
  [-15, -7.4, 1, OLIVE, 0.9], [-18, -18, 0, OAK, 0.85],
  // 9
  [-24, -23.8, 3, LIME, 0.9], [-19, -39, 4, BIRCH, 0.9],
  // Vid klubbhuset
  [14, -55, 0, DEEP, 1], [-23, -56, 2, OAK, 1], [22, -52, 6, BIRCH, 1],
];
const inHouse = (x: number, z: number, margin: number): boolean => Math.abs(x + 1.5) < 9.5 + margin && Math.abs(z + 58) < 7 + margin;

const place = (x: number, z: number, kind: number, palette: number, scale: number, rnd: () => number): Tree =>
  ({ x, z, y: groundHeight(x, z) - 0.05, kind, palette, scale, rotation: rnd() * 6.283, tint: rnd() });

/** Alla träd som discen kan nå. Ritas med riktig geometri nära och som bildkort längre bort. */
export function courseTrees(): Tree[] {
  const rnd = random(77), out = FEATURES.map(([x, z, k, p, s]) => place(x, z, k, p, s, rnd));
  const all = [...HOLES, RANGE];
  for (let i = 0; i < 6000 && out.length < 118; i++) {
    const x = (rnd() - 0.5) * 156, z = (rnd() - 0.5) * 152, k = rnd(), c = rnd(), depth = forestDepth(x, z);
    if (depth > 2 || (z > 54 && Math.abs(x) < 26) || inHouse(x, z, 5) || gravelDistance(x, z) < 2.5) continue;
    // Dungar mellan hålen, gles öppen gräsmatta i övrigt.
    const grove = Math.sin(x * 0.075 + 1.7) * Math.cos(z * 0.083 - 0.4) + 0.4 * Math.sin(x * 0.19 + z * 0.13);
    if (grove < 0.15 && depth < -7) continue;
    const bush = k < 0.16;
    if (all.some((h) => fairwayDistance(h, x, z) < (bush ? 6.5 : 8.5) || Math.hypot(x - h.tee.x, z - h.tee.z) < 7 || Math.hypot(x - h.basket.x, z - h.basket.z) < 8)) continue;
    if (out.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 26)) continue;
    const kind = bush ? 7 : k < 0.6 ? 4 + Math.floor(rnd() * 3) : Math.floor(rnd() * 4);
    out.push(place(x, z, kind, kind === 7 ? DEEP : kind >= 4 ? (c < 0.65 ? BIRCH : LIME) : c < 0.3 ? DEEP : c < 0.65 ? OAK : c < 0.85 ? LIME : OLIVE, 0.8 + 0.3 * rnd(), rnd));
  }
  return out;
}

export function obstacles(trees: readonly Tree[]): Obstacle[] {
  return trees.map(({ x, y, z, kind, scale }) => {
    const [trunkRadius, trunkHeight, crownRadius, crownBottom, crownTop, density] = SHAPE[kind]!;
    return { x, y, z, trunkRadius: trunkRadius * scale, trunkHeight: trunkHeight * scale, crownRadius: crownRadius * scale, crownBottom: crownBottom * scale, crownTop: crownTop * scale, density };
  });
}

/** Skogen runt om, bara som bildkort. */
export function farTrees(count: number): Tree[] {
  const rnd = random(1313), out: Tree[] = [];
  for (let i = 0; i < 40000 && out.length < count; i++) {
    const a = rnd() * 6.283, r = 72 + 125 * rnd() ** 1.35, x = Math.cos(a) * r, z = Math.sin(a) * r, k = rnd(), c = rnd(), d = rnd();
    const depth = forestDepth(x, z);
    if (depth < 1.5 || depth > 48 || inHouse(x, z, 3) || gravelDistance(x, z) < 3) continue;
    const kind = (depth < 7 ? k < 0.4 : k < 0.1) ? 7 : k < 0.72 ? 4 + Math.floor(d * 3) : Math.floor(d * 4);
    const palette = kind === 7 ? DEEP : kind >= 4 ? (c < 0.5 ? BIRCH : c < 0.75 ? LIME : OAK) : c < 0.4 ? DEEP : c < 0.75 ? OAK : OLIVE;
    out.push(place(x, z, kind, palette, 0.85 + 0.35 * rnd(), rnd));
  }
  // Bortre skogskanter på höjderna
  for (let i = 0; i < count * 0.4; i++) {
    const a = rnd() * 6.283, r = 190 + 190 * rnd(), c = rnd();
    out.push(place(Math.cos(a) * r, Math.sin(a) * r, 2 + Math.floor(rnd() * 5), c < 0.4 ? DEEP : c < 0.75 ? OAK : BIRCH, 1.1 + 0.6 * rnd(), rnd));
  }
  return out;
}
