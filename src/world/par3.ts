import { BIRCH, BUSH, DEEP, holesFrom, knoll, LIME, OAK, OLIVE, random, smoothstep, fairwayDistance, type Hole, type Path, type Site, type SiteSpec, type Tree } from './site';

/**
 * Den lilla banan: nio korta par 3-hål i en slinga kring klubbhuset, efter Järvas lilla bana. Längderna ligger runt den
 * banans snitt på drygt 40 meter. Hålens lägen är egna; någon karta över förlagan finns inte att utgå från.
 */
const HOLES = holesFrom([
  [8, -40, 38, -30, 3, 'Mjukstart. Öppet hela vägen'],
  [46, -26, 52, 18, 3, 'Från kullen, mellan de två träden'],
  [50, 27, 27, 42, 3, 'Kort och öppet: ta en tvåa'],
  [18, 46, -33, 50, 3, 'Genom porten och upp på kullen'],
  [-42, 46, -54, 10, 3, 'Fritt till höger, träd till vänster'],
  [-46, 3, 10, 16, 3, 'Banans längsta. Här behövs fart'],
  [22, 18, 14, -16, 3, 'Vik runt trädet mitt på'],
  [6, -16, -38, -8, 3, 'Lågt under kronorna'],
  [-42, -20, -6, -38, 3, 'Hem till klubbhuset'],
]);

/** Kastträningen: en äng söder om banan där man kastar rakt ut, med en korg att sikta på. */
const RANGE: Hole = { number: 0, par: 0, tee: { x: 0, z: 68 }, basket: { x: 0, z: 118 }, length: 50, note: 'Kasta så långt du kan' };

/** Träningsängen är en öppning i skogen åt söder. */
function forest(x: number, z: number): number {
  const a = Math.atan2(z, x), wave = 3 * Math.sin(a * 7 + 1) + 2 * Math.sin(a * 13);
  const course = Math.hypot(x, z * 1.02) - 73 + wave;
  const meadow = Math.max(Math.abs(x) - 30 + wave * 0.6, z - 172, 40 - z);
  return Math.min(course, meadow);
}

function hills(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const roll = 1.15 * Math.sin(x * 0.043 + 0.6) * Math.cos(z * 0.038 - 0.3) + 0.45 * Math.sin(x * 0.085 + z * 0.066 + 1) + 0.12 * Math.sin(x * 0.21 - z * 0.17);
  const own = knoll(x, z, HOLES[1]!.tee, 1.9, 11) + knoll(x, z, HOLES[3]!.basket, 1.8, 9) + knoll(x, z, HOLES[5]!.tee, 1.1, 10)
    - knoll(x, z, HOLES[6]!.basket, 1.0, 12) + knoll(x, z, HOLES[8]!.tee, 1.2, 9);
  const angle = Math.atan2(z, x);
  const far = smoothstep(95, 230, r) * (9 + 5 * Math.sin(angle * 3 + 0.7) + 2 * Math.sin(angle * 7)) * (1 - 0.8 * smoothstep(0.5, 0.95, z / (r || 1)));
  return roll * (1 - 0.6 * smoothstep(60, 120, z)) + own + far;
}

/** Grusgången från parkeringen förbi klubbhuset. */
const GRAVEL: Path = [[-70, -40, 1.3], [-38, -47, 1.4], [-12, -49.5, 2.2], [8, -48, 1.8], [22, -44, 1.1], [44, -37, 0.9]];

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

/** Alla träd som discen kan nå. Ritas med riktig geometri nära och som bildkort längre bort. */
function trees(site: Site): Tree[] {
  const rnd = random(77), out = FEATURES.map(([x, z, k, p, s]) => site.place(x, z, k, p, s, rnd));
  for (let i = 0; i < 6000 && out.length < 118; i++) {
    const x = (rnd() - 0.5) * 156, z = (rnd() - 0.5) * 152, k = rnd(), c = rnd(), depth = forest(x, z);
    if (depth > 2 || (z > 54 && Math.abs(x) < 26) || site.inHouse(x, z, 5) || site.path(x, z) < 2.5) continue;
    // Dungar mellan hålen, gles öppen gräsmatta i övrigt.
    const grove = Math.sin(x * 0.075 + 1.7) * Math.cos(z * 0.083 - 0.4) + 0.4 * Math.sin(x * 0.19 + z * 0.13);
    if (grove < 0.15 && depth < -7) continue;
    const bush = k < 0.16;
    if (site.all.some((h) => fairwayDistance(h, x, z) < (bush ? 6.5 : 8.5) || Math.hypot(x - h.tee.x, z - h.tee.z) < 7 || Math.hypot(x - h.basket.x, z - h.basket.z) < 8)) continue;
    if (out.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 26)) continue;
    const kind = bush ? BUSH : k < 0.6 ? 4 + Math.floor(rnd() * 3) : Math.floor(rnd() * 4);
    out.push(site.place(x, z, kind, kind === BUSH ? DEEP : kind >= 4 ? (c < 0.65 ? BIRCH : LIME) : c < 0.3 ? DEEP : c < 0.65 ? OAK : c < 0.85 ? LIME : OLIVE, 0.8 + 0.3 * rnd(), rnd));
  }
  return out;
}

/** Skogen runt om, bara som bildkort. */
function farTrees(site: Site, count: number): Tree[] {
  const rnd = random(1313), out: Tree[] = [];
  for (let i = 0; i < 40000 && out.length < count; i++) {
    const a = rnd() * 6.283, r = 72 + 125 * rnd() ** 1.35, x = Math.cos(a) * r, z = Math.sin(a) * r, k = rnd(), c = rnd(), d = rnd();
    const depth = forest(x, z);
    if (depth < 1.5 || depth > 48 || site.inHouse(x, z, 3) || site.path(x, z) < 3) continue;
    const kind = (depth < 7 ? k < 0.4 : k < 0.1) ? BUSH : k < 0.72 ? 4 + Math.floor(d * 3) : Math.floor(d * 4);
    const palette = kind === BUSH ? DEEP : kind >= 4 ? (c < 0.5 ? BIRCH : c < 0.75 ? LIME : OAK) : c < 0.4 ? DEEP : c < 0.75 ? OAK : OLIVE;
    out.push(site.place(x, z, kind, palette, 0.85 + 0.35 * rnd(), rnd));
  }
  // Bortre skogskanter på höjderna
  for (let i = 0; i < count * 0.4; i++) {
    const a = rnd() * 6.283, r = 190 + 190 * rnd(), c = rnd();
    out.push(site.place(Math.cos(a) * r, Math.sin(a) * r, 2 + Math.floor(rnd() * 5), c < 0.4 ? DEEP : c < 0.75 ? OAK : BIRCH, 1.1 + 0.6 * rnd(), rnd));
  }
  return out;
}

export const PAR3: SiteSpec = {
  id: 'par3', name: 'Par 3-banan', holes: HOLES, range: RANGE,
  grid: { x0: -90, z0: -90, step: 1.25, nx: 144, nz: 216 },
  hills, forest, woods: [], paths: [GRAVEL], house: { x: -9, z: -57, rotation: 0.1 },
  mown: (x, z) => Math.max(Math.abs(x) - 10, 58 - z),
  mowing: { fairway: 5.2, green: 9 }, green: [1.6, 5],
  shadow: ({ number }) => ({ x: 0, z: number ? 0 : 108, half: 78 }), ridge: [120, 175, 185, 215], trees, farTrees,
};
