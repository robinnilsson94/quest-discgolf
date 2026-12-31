import type { Tree as Obstacle } from '../physics/types';

export interface Spot {
  readonly x: number;
  readonly z: number;
}

export interface Hole {
  number: number;
  par: number;
  tee: Spot;
  basket: Spot;
  /** Rakt avstånd i meter. */
  length: number;
  /** En rad om hålet. */
  note: string;
}

export type CourseId = 'par3' | 'jarva';

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const knoll = (x: number, z: number, at: Spot, height: number, radius: number): number =>
  height * Math.exp(-((x - at.x) ** 2 + (z - at.z) ** 2) / (radius * radius));

/** Avstånd från en punkt till sträckan mellan tee och korg. */
export function fairwayDistance({ tee, basket }: Pick<Hole, 'tee' | 'basket'>, x: number, z: number): number {
  const dx = basket.x - tee.x, dz = basket.z - tee.z;
  const t = clamp(((x - tee.x) * dx + (z - tee.z) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(x - tee.x - dx * t, z - tee.z - dz * t);
}

/** Riktningen från tee mot korg som vridning kring Y; 0 är mot -Z. */
export const heading = ({ tee, basket }: Pick<Hole, 'tee' | 'basket'>): number => Math.atan2(-(basket.x - tee.x), -(basket.z - tee.z));

export type HoleRow = readonly [teeX: number, teeZ: number, basketX: number, basketZ: number, par: number, note: string];
export const holesFrom = (rows: readonly HoleRow[]): Hole[] => rows.map(([tx, tz, bx, bz, par, note], i) => ({
  number: i + 1, par, tee: { x: tx, z: tz }, basket: { x: bx, z: bz }, length: Math.hypot(bx - tx, bz - tz), note,
}));

// ------------------------------------------------------------------ träd

/** Näten i autumn-trees.glb och conifers.glb. */
export const TREES = ['maple0', 'maple1', 'broad0', 'broad1', 'tall0', 'tall1', 'tall2', 'bush', 'spruce0', 'spruce1', 'spruce2', 'pine0', 'pine1', 'pine2'] as const;
export const TREE_HEIGHT = [13.4, 10.6, 10.8, 9.1, 19.7, 18.2, 16.8, 4.7, 20.7, 16.8, 10.6, 20.2, 14.7, 17.4] as const;
export const BUSH = 7;
export const FIRST_CONIFER = 8;
/** Stam och krona för fysiken, i samma ordning: stamradie, stamhöjd, kronradie, underkant, överkant, täthet. */
const SHAPE: readonly (readonly [number, number, number, number, number, number])[] = [
  [0.21, 8, 4.3, 1.4, 13.6, 1], [0.19, 6, 4.1, 1.3, 10.8, 1], [0.22, 6, 5.1, 1.4, 11, 1], [0.2, 5, 4.5, 1.3, 9.3, 1],
  [0.16, 14, 3.3, 6.8, 19.8, 0.8], [0.16, 13, 3.4, 6.2, 18.3, 0.8], [0.15, 11, 3.5, 4.1, 17, 0.8], [0.06, 1.2, 2.5, -0.6, 4.6, 1.5],
  // Granen är bredast nedtill: ellipsoidens mitt ligger därför lågt.
  [0.24, 15, 2.9, -6, 17, 1.7], [0.21, 12, 2.6, -5, 14, 1.7], [0.16, 8, 2, -3.5, 9, 1.7],
  [0.17, 16, 3.6, 7, 20, 0.9], [0.2, 11, 3.3, 5.2, 14.6, 0.9], [0.17, 13, 3.6, 5.4, 17.3, 0.9],
];
/** Paletter, se LEAVES i shading.ts. */
export const DEEP = 0, OAK = 1, BIRCH = 2, LIME = 3, OLIVE = 4, SPRUCE = 5, PINE = 6;

export interface Tree {
  x: number; y: number; z: number; rotation: number; scale: number; kind: number; palette: number; tint: number;
  /** Så djupt inne i skogen att det alltid ritas som bildkort. */
  deep?: boolean;
}

export function obstacles(trees: readonly Tree[]): Obstacle[] {
  return trees.map(({ x, y, z, kind, scale }) => {
    const [trunkRadius, trunkHeight, crownRadius, crownBottom, crownTop, density] = SHAPE[kind]!;
    return { x, y, z, trunkRadius: trunkRadius * scale, trunkHeight: trunkHeight * scale, crownRadius: crownRadius * scale, crownBottom: crownBottom * scale, crownTop: crownTop * scale, density };
  });
}

// ------------------------------------------------------------------ platsen

/** x, z och halv bredd. */
export type Path = readonly (readonly [number, number, number])[];
export type Wood = readonly [x: number, z: number, radius: number];

export interface House {
  /** Framsidans vänstra hörn. Lokalt går huset 15 m längs +X med framsidan mot +Z. */
  x: number;
  z: number;
  rotation: number;
}

export interface SiteSpec {
  id: CourseId;
  name: string;
  holes: readonly Hole[];
  /** Träningsängen, om platsen har en. */
  range: Hole | null;
  /** Antalet rutor ska vara jämnt delbart med CHUNK. */
  grid: { x0: number; z0: number; step: number; nx: number; nz: number };
  hills(x: number, z: number): number;
  /** Meter in i skogen, negativt utanför. */
  forest(x: number, z: number): number;
  woods: readonly Wood[];
  paths: readonly Path[];
  house: House;
  /** Extra klippt yta, som avstånd (negativt innanför). */
  mown?(x: number, z: number): number;
  /** Klippt på var sida om kastlinjen och runt korgen, meter. */
  mowing: { fairway: number; green: number };
  /** Plan radie runt korgen, och var marken åter följer backen. */
  green: readonly [number, number];
  /** Halva sidan på skuggkartan runt hålet som spelas. */
  shadow(hole: Hole): { x: number; z: number; half: number };
  /** Radien där skogsklädda höjder börjar synas (första två) och där all mark är skog (sista två). */
  ridge: readonly [number, number, number, number];
  trees(site: Site): Tree[];
  /** Skog utanför banan, bara som bildkort. */
  farTrees(site: Site, count: number): Tree[];
}

/** Marknätets rutor delas i kvadrater med så här många rutor. */
export const CHUNK = 72;
/** Hur långt fälten mäter, meter. Utanför gäller ändvärdet. */
export const FOREST_REACH = 8, PATH_REACH = 4, MOWN_REACH = 4;

/** En bana: marken, skogen, stigarna och hålen. Både bilden och fysiken räknar på samma nät. */
export class Site {
  readonly heights: Float32Array;
  readonly forestField: Float32Array;
  readonly pathField: Float32Array;
  readonly mownField: Float32Array;
  readonly width: number;
  readonly all: readonly Hole[];
  private readonly pads: { x: number; z: number; inner: number; outer: number; y: number }[];
  private readonly cos: number;
  private readonly sin: number;

  constructor(readonly spec: SiteSpec) {
    const { grid, holes, range, house, green } = spec, { x0, z0, step, nx, nz } = grid, w = nx + 1, n = w * (nz + 1);
    this.width = w;
    this.all = range ? [...holes, range] : holes;
    this.cos = Math.cos(house.rotation);
    this.sin = Math.sin(house.rotation);
    const middle = this.fromHouse(7.5, 0);
    this.pads = [
      ...this.all.flatMap(({ tee, basket }) => [{ ...tee, inner: 2.9, outer: 7 }, { ...basket, inner: green[0], outer: green[1] }]),
      { ...middle, inner: 13, outer: 19 },
    ].map((p) => ({ ...p, y: spec.hills(p.x, p.z) }));

    this.heights = new Float32Array(n);
    this.forestField = new Float32Array(n);
    this.pathField = new Float32Array(n).fill(PATH_REACH);
    this.mownField = new Float32Array(n).fill(MOWN_REACH);
    for (let j = 0, k = 0; j <= nz; j++) for (let i = 0; i < w; i++, k++) {
      const x = x0 + i * step, z = z0 + j * step;
      this.heights[k] = spec.hills(x, z);
      this.forestField[k] = clamp(spec.forest(x, z), -FOREST_REACH, FOREST_REACH);
      if (spec.mown) this.mownField[k] = clamp(spec.mown(x, z), -MOWN_REACH, MOWN_REACH);
    }
    // Varje form ändrar bara rutorna i sin närhet, så att stora banor laddas fort.
    for (const p of this.pads) this.splat(p.x - p.outer, p.z - p.outer, p.x + p.outer, p.z + p.outer, (k, x, z) => (this.heights[k] = this.level(p, x, z, this.heights[k]!)));
    for (const [cx, cz, r] of spec.woods) {
      const e = r + FOREST_REACH;
      this.splat(cx - e, cz - e, cx + e, cz + e, (k, x, z) => {
        const wave = 1.6 * Math.sin(x * 0.31 + z * 0.12) + 1.1 * Math.sin(z * 0.43 - x * 0.17);
        this.forestField[k] = clamp(Math.max(this.forestField[k]!, r - Math.hypot(x - cx, z - cz) + wave), -FOREST_REACH, FOREST_REACH);
      });
    }
    for (const path of spec.paths) for (let s = 1; s < path.length; s++) {
      const [ax, az, aw] = path[s - 1]!, [bx, bz, bw] = path[s]!, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz, e = Math.max(aw, bw) + PATH_REACH;
      this.splat(Math.min(ax, bx) - e, Math.min(az, bz) - e, Math.max(ax, bx) + e, Math.max(az, bz) + e, (k, x, z) => {
        const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
        this.pathField[k] = Math.min(this.pathField[k]!, Math.max(-PATH_REACH, Math.hypot(x - ax - dx * t, z - az - dz * t) - aw - (bw - aw) * t));
      });
    }
    const { fairway, green: around } = spec.mowing;
    for (const h of holes) {
      const { tee: a, basket: b } = h, e = Math.max(fairway, around) + MOWN_REACH;
      this.splat(Math.min(a.x, b.x) - e, Math.min(a.z, b.z) - e, Math.max(a.x, b.x) + e, Math.max(a.z, b.z) + e, (k, x, z) => {
        const d = Math.min(fairwayDistance(h, x, z) - fairway, Math.hypot(x - b.x, z - b.z) - around);
        this.mownField[k] = clamp(Math.min(this.mownField[k]!, d), -MOWN_REACH, MOWN_REACH);
      });
    }
  }

  private splat(ax: number, az: number, bx: number, bz: number, set: (k: number, x: number, z: number) => void): void {
    const { x0, z0, step, nx, nz } = this.spec.grid;
    for (let j = Math.max(0, Math.floor((az - z0) / step)); j <= Math.min(nz, Math.ceil((bz - z0) / step)); j++) {
      for (let i = Math.max(0, Math.floor((ax - x0) / step)); i <= Math.min(nx, Math.ceil((bx - x0) / step)); i++) set(j * this.width + i, x0 + i * step, z0 + j * step);
    }
  }

  private level(p: (typeof this.pads)[number], x: number, z: number, y: number): number {
    const d2 = (x - p.x) ** 2 + (z - p.z) ** 2;
    return d2 < p.outer * p.outer ? y + (p.y - y) * (1 - smoothstep(p.inner, p.outer, Math.sqrt(d2))) : y;
  }

  /** En punkt i husets egna mått, i världen. */
  fromHouse(x: number, z: number): Spot {
    const { house } = this.spec;
    return { x: house.x + x * this.cos + z * this.sin, z: house.z - x * this.sin + z * this.cos };
  }

  inHouse(x: number, z: number, margin: number): boolean {
    const { house } = this.spec, dx = x - house.x, dz = z - house.z, u = dx * this.cos - dz * this.sin, v = dx * this.sin + dz * this.cos;
    return u > -2 - margin && u < 17 + margin && v > -8 - margin && v < 4 + margin;
  }

  /** Markens höjd i meter: exakt på nätets trianglar inne på banan, formeln utanför. */
  readonly height = (x: number, z: number): number => {
    const { x0, z0, step, nx, nz } = this.spec.grid, u = (x - x0) / step, v = (z - z0) / step;
    if (!(u >= 0 && v >= 0 && u < nx && v < nz)) return this.spec.hills(x, z);
    const i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, k = j * this.width + i, h = this.heights;
    const a = h[k]!, b = h[k + 1]!, c = h[k + this.width]!, d = h[k + this.width + 1]!;
    // Rutan delas längs diagonalen b-c, som i ground.ts.
    return s + t < 1 ? a + (b - a) * s + (c - a) * t : d + (c - d) * (1 - s) + (b - d) * (1 - t);
  };

  private sample(field: Float32Array, x: number, z: number): number {
    const { x0, z0, step, nx, nz } = this.spec.grid, u = clamp((x - x0) / step, 0, nx - 1e-3), v = clamp((z - z0) / step, 0, nz - 1e-3);
    const i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, k = j * this.width + i;
    return (field[k]! * (1 - s) + field[k + 1]! * s) * (1 - t) + (field[k + this.width]! * (1 - s) + field[k + this.width + 1]! * s) * t;
  }

  /** Meter in i skogen; negativt ute på banan. Mäter bara till FOREST_REACH. */
  readonly forest = (x: number, z: number): number => this.sample(this.forestField, x, z);
  /** Meter till närmaste grusgångs kant, negativt på den. */
  readonly path = (x: number, z: number): number => this.sample(this.pathField, x, z);

  /** Meter till närmaste klippta yta, negativt på den. */
  readonly mown = (x: number, z: number): number => this.sample(this.mownField, x, z);

  /** Fritt för ett träd: håller undan för kastlinjer, tee, korgar, stigar och huset. */
  clear(x: number, z: number, fairway: number): boolean {
    if (this.inHouse(x, z, 5) || this.path(x, z) < 2.2) return false;
    return !this.all.some((h) => fairwayDistance(h, x, z) < fairway || Math.hypot(x - h.tee.x, z - h.tee.z) < 7 || Math.hypot(x - h.basket.x, z - h.basket.z) < 7.5);
  }

  place(x: number, z: number, kind: number, palette: number, scale: number, rnd: () => number, deep = false): Tree {
    return { x, z, y: this.height(x, z) - 0.05, kind, palette, scale, rotation: rnd() * 6.283, tint: rnd(), deep };
  }
}
