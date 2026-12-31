import { BIRCH, BUSH, DEEP, holesFrom, knoll, LIME, OAK, OLIVE, PINE, random, smoothstep, SPRUCE, type Path, type Site, type SiteSpec, type Tree, type Wood } from './site';

/**
 * Den stora banan, efter Järva DiscGolfPark i Stockholm. Längder och par är banans korta tees som de står på UDisc.
 * Teernas och korgarnas lägen är uppskattade med ögat ur ett flygfoto, och vilken tee som hör till vilket hål är en
 * tolkning: ingen öppen karta visar det. Höjderna är också uppskattade, utom toppen som ligger på 50 meter över havet.
 * x är öster och z söder, i meter. Klubbhuset ligger vid (-190, 113) och toppen vid (16, -80).
 */
const HOLES = holesFrom([
  [-196, 86, -207, 3, 3, 'Ut genom korridoren mellan granarna'],
  [-203, -12, -214, -96, 3, 'Uppför mot kullen, smalt i början'],
  [-251, -105, -226, -181, 3, 'Högt utslag ned mot dungen'],
  [-254, -183, -231.5, -244, 3, 'Banans kortaste. Träd på båda sidor'],
  [-287, -273, -164.5, -279, 3, 'Från höjden, långt över dalen'],
  [-124, -246.5, -43, -195, 3, 'Öppen äng. Korgen står i sluttningen'],
  [-98, -144, -34, -113, 3, 'Kort men brant uppför'],
  [5, -78, -66, -43, 3, 'Från toppen ned i skålen'],
  [-92, 0, -143, 73, 3, 'Hem längs grusvägen mellan granblocken'],
  [-165, 128, -68, 158, 3, 'Över gräsmattan in i björkarna'],
  [-42, 192, 132, 217, 4, 'Banans längsta. Dela upp den i två'],
  [141, 228, 139, 137, 3, 'Rakt i gläntan mellan björk och gran'],
  [147, 78, 139, -47, 3, 'Smalt mellan två granskogar'],
  [160, -100, 104, -184, 3, 'Ned mot ängarna i norr'],
  [89, -202, 54, -67, 3, 'Uppför hela vägen, mot toppen'],
  [48, -50, 58, 26, 3, 'Brant ned genom snåren'],
  [43, 41, -52, 106, 4, 'Längs skogskanten, svänger vänster'],
  [-70, 104, -147, 108, 3, 'Hem till klubbhuset'],
]);

/** Backarna är konstgjorda, byggda av schaktmassor: runda, branta och täckta av gräs. x, z, höjd, radie. */
const KNOLLS: readonly (readonly [number, number, number, number])[] = [
  [14, -84, 22, 80], [96, -112, 5, 50], [-20, -140, -3, 36],
  [-262, -98, 9, 36], [-208, -8, 5, 30], [-262, -192, 8, 25], [-292, -272, 11, 34], [-215, -278, -3, 34], [-132, -252, 7, 34], [-222, -215, -2.5, 26],
  [-96, 4, 6, 32], [-70, 158, 2.5, 26], [-40, 196, 5, 24], [45, 205, -2.5, 34], [136, 222, 6, 34], [148, 82, 7, 26], [142, 10, -2, 30], [166, -102, 6, 32],
  [46, 44, 6, 24], [-70, 100, 5, 22], [-10, 80, -1.5, 30],
];

function hills(x: number, z: number): number {
  let y = 0.7 * Math.sin(x * 0.041 + 0.6) * Math.cos(z * 0.036 - 0.3) + 0.35 * Math.sin(x * 0.085 + z * 0.066 + 1) + 0.1 * Math.sin(x * 0.21 - z * 0.17);
  for (const [kx, kz, h, r] of KNOLLS) y += knoll(x, z, { x: kx, z: kz }, h, r);
  // Slätten i norr och öster är platt; längre bort höjer sig skogen.
  const r = Math.hypot(x, z), a = Math.atan2(z, x);
  return y + smoothstep(420, 640, r) * (10 + 6 * Math.sin(a * 3 + 0.7) + 3 * Math.sin(a * 7));
}

/** Granskogarna: mitt och radie. */
const SPRUCES: readonly Wood[] = [
  // Remsan väster om hål 1 och 2
  [-227, -26, 11], [-227, -10, 12], [-226, 8, 12], [-224, 26, 12], [-222, 44, 11], [-219, 58, 8],
  // Blocket mellan hål 1 och 9
  [-172, 12, 19], [-160, 36, 26], [-180, 40, 15], [-176, 62, 13],
  // Bågen runt gläntan norr om hål 9
  [-176, -92, 17], [-160, -104, 16], [-140, -112, 15], [-122, -118, 14], [-108, -100, 12], [-103, -78, 12], [-101, -56, 11], [-98, -36, 9],
  // Söder om toppen
  [-72, 14, 13], [-90, 38, 15], [-84, 58, 17], [-64, 62, 20], [-44, 58, 18], [-22, 52, 16], [-4, 42, 13], [14, 28, 12], [-78, 78, 12], [-40, 8, 8],
  // Öster om hål 16 och på var sida om hål 13
  [84, 12, 15], [98, 0, 16], [114, -4, 17], [112, 24, 18], [114, 46, 17], [116, 68, 14], [118, 88, 12], [118, 108, 10],
  [172, -30, 15], [184, -8, 24], [186, 20, 28], [190, 48, 26], [228, 10, 30], [226, 50, 34], [270, 40, 40], [280, 90, 34],
  // Söder om hål 12
  [176, 214, 17], [186, 236, 18], [120, 262, 15], [150, 268, 18],
  [44, -228, 9], [60, -234, 9], [74, -222, 7],
];
/** Lövskogen väster om vägen och söder om parkeringen. */
const BROAD: readonly Wood[] = [
  [-316, -150, 26], [-322, -200, 34], [-318, -100, 20], [-318, -240, 20], [-272, 60, 30], [-300, 30, 28], [-262, 92, 24], [-300, 110, 40], [-262, 140, 34], [-300, 170, 40], [-246, 170, 18],
  [-150, 268, 30], [-100, 288, 30], [230, 160, 30], [236, 200, 30], [252, 240, 40], [216, 268, 26], [40, 292, 30], [80, 282, 22], [-40, 300, 26],
];

type Grove = readonly [x: number, z: number, radius: number, spacing: number, kind: 'birch' | 'oak' | 'scrub'];
/** Glesa dungar man spelar igenom eller runt. */
const GROVES: readonly Grove[] = [
  [-44, 150, 36, 5.6, 'birch'], [-24, 178, 22, 6, 'birch'], [72, 150, 34, 5.6, 'birch'], [30, 168, 24, 5.5, 'scrub'], [96, 150, 14, 5, 'scrub'],
  [172, 130, 18, 5.4, 'birch'], [170, 168, 18, 5.6, 'birch'], [184, 110, 14, 6, 'birch'],
  [-206, -160, 24, 6.4, 'oak'], [-206, -226, 20, 6.4, 'oak'], [-244, -222, 20, 7, 'oak'], [-270, -220, 18, 7, 'oak'], [-284, -248, 16, 7, 'oak'],
  [-232, -58, 14, 6, 'birch'], [-56, -36, 14, 5.4, 'birch'], [-60, -68, 8, 6, 'oak'], [-184, -206, 9, 6, 'oak'],
  [-48, -190, 24, 6.2, 'scrub'], [-90, -160, 10, 5.4, 'scrub'], [20, -50, 28, 4.8, 'scrub'], [60, -62, 26, 4.8, 'scrub'], [30, -14, 18, 5, 'scrub'], [82, -120, 28, 5.4, 'scrub'],
  [58, 62, 12, 5.4, 'scrub'], [124, -72, 18, 5.4, 'scrub'], [124, -218, 12, 6, 'oak'], [-128, 116, 14, 6.4, 'birch'], [-164, 176, 20, 6, 'oak'], [-150, 214, 20, 7, 'oak'], [6, 120, 24, 8, 'scrub'],
];

const PATHS: readonly Path[] = [
  // Från parkeringen förbi klubbhuset och upp till toppen
  [[-216, 216, 2.2], [-204, 190, 1.7], [-190, 160, 1.7], [-182, 132, 2.4], [-172, 112, 1.8], [-152, 98, 1.5], [-144, 84, 1.5], [-120, 40, 1.4], [-104, 14, 1.4], [-74, -14, 1.4], [-34, -48, 1.4], [18, -75, 1.6]],
  [[18, -75, 1.4], [56, -74, 1.1], [92, -82, 1], [136, -96, 1], [196, -124, 1.2]],
  [[18, -75, 1], [4, -92, 0.8], [-24, -108, 0.7]],
  // Vägen på slätten i norr
  [[52, -315, 1.9], [92, -266, 1.9], [130, -216, 1.9], [178, -150, 1.9], [212, -112, 1.9], [262, -8, 1.7], [315, 40, 1.7]],
  // Grusvägen söder om björkarna
  [[-206, 196, 1.8], [-150, 208, 1.8], [-90, 207, 1.8], [-20, 214, 1.8], [44, 206, 1.6], [70, 176, 1.4], [92, 130, 1.4], [94, 84, 1.3], [80, 50, 1.2], [52, 34, 1], [56, -12, 0.9], [74, -44, 0.8]],
  [[8, 288, 1.2], [60, 240, 1.2], [104, 196, 1.2], [126, 150, 1.2], [128, 104, 1.1], [142, 88, 1.1], [168, 92, 0.9]],
  [[-98, -138, 0.8], [-128, -122, 0.8], [-150, -84, 0.7]],
  // Landsvägen i väster
  [[-300, -315, 2], [-294, -180, 2], [-300, -60, 2], [-315, 20, 2]],
];

const inGrove = (x: number, z: number): boolean => GROVES.some(([gx, gz, r]) => (x - gx) ** 2 + (z - gz) ** 2 < r * r);

function trees(site: Site): Tree[] {
  const rnd = random(1995), out: Tree[] = [];
  // Rutnät över träden, så att avståndet kan kontrolleras utan att gå igenom alla.
  const cell = 8, taken = new Map<number, Tree[]>(), key = (x: number, z: number) => Math.floor(x / cell) * 1000 + Math.floor(z / cell);
  const free = (x: number, z: number, space: number): boolean => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      if (taken.get(key(x + i * cell, z + j * cell))?.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < space * space)) return false;
    }
    return true;
  };
  const add = (x: number, z: number, space: number, fairway: number, kind: number, palette: number, scale: number, deep = false): void => {
    if (Math.max(Math.abs(x), Math.abs(z)) > 312 || !free(x, z, space) || !site.clear(x, z, fairway)) return;
    const t = site.place(x, z, kind, palette, scale, rnd, deep), k = key(x, z), list = taken.get(k);
    out.push(t);
    if (list) list.push(t);
    else taken.set(k, [t]);
  };
  const scatter = (x: number, z: number, r: number, spacing: number, put: (x: number, z: number, edge: number) => void): void => {
    for (let i = 0, n = Math.ceil((5 * r * r) / (spacing * spacing)); i < n; i++) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * r;
      put(x + Math.cos(a) * d, z + Math.sin(a) * d, r - d);
    }
  };
  // Hål 17 är ett par 4 som man ska få gå runt
  for (const [x, z, k, p, s] of [[-12, 70, 11, PINE, 0.9], [14, 66, 5, BIRCH, 0.9], [-24, 92, 4, BIRCH, 0.85], [58, 190, 12, PINE, 1], [36, 214, 0, OAK, 0.9], [90, 222, 5, BIRCH, 0.95]] as const) out.push(site.place(x, z, k, p, s, rnd));
  for (const [x, z, r] of SPRUCES) {
    scatter(x, z, r, 3.7, (px, pz) => {
      const depth = site.forest(px, pz), k = rnd(), pine = k < 0.14, young = depth < 3.5 && k > 0.6;
      if (depth < 0.3) return;
      const kind = pine ? 11 + Math.floor(rnd() * 3) : young ? 10 : k < 0.6 ? 8 : 9;
      add(px, pz, depth > 5 ? 4.1 : 3.3, 6, kind, pine ? PINE : SPRUCE, 0.82 + 0.34 * rnd(), depth > 5);
    });
  }
  for (const [x, z, r] of BROAD) {
    scatter(x, z, r, 5, (px, pz) => {
      const depth = site.forest(px, pz), k = rnd(), c = rnd();
      if (depth < 0.5) return;
      const kind = depth < 4 && k < 0.3 ? BUSH : k < 0.5 ? 4 + Math.floor(rnd() * 3) : Math.floor(rnd() * 4);
      add(px, pz, 4.9, 7, kind, kind === BUSH ? DEEP : kind > 3 ? (c < 0.6 ? BIRCH : LIME) : c < 0.6 ? OAK : c < 0.85 ? DEEP : OLIVE, 0.85 + 0.35 * rnd(), depth > 6);
    });
  }
  for (const [x, z, r, spacing, type] of GROVES) {
    scatter(x, z, r, spacing, (px, pz) => {
      const k = rnd(), c = rnd(), size = 0.8 + 0.3 * rnd();
      if (type === 'birch') add(px, pz, spacing, 5.5, k < 0.08 ? BUSH : 4 + Math.floor(rnd() * 3), k < 0.08 ? DEEP : BIRCH, size);
      else if (type === 'oak') add(px, pz, spacing, 6, k < 0.2 ? BUSH : Math.floor(rnd() * 4), k < 0.2 ? DEEP : c < 0.65 ? OAK : c < 0.85 ? LIME : OLIVE, size);
      // Slån, hagtorn och nypon, med någon låg sälg
      else add(px, pz, spacing, 7, k < 0.86 ? BUSH : 3, c < 0.55 ? OLIVE : c < 0.85 ? DEEP : LIME, k < 0.86 ? 0.55 + 0.4 * rnd() : 0.55 + 0.15 * rnd());
    });
  }
  // Ensamma björkar och buskar på slänterna
  for (let i = 0; i < 2600 && out.length < 1650; i++) {
    const x = (rnd() - 0.5) * 600, z = (rnd() - 0.5) * 600, k = rnd(), c = rnd();
    if (site.forest(x, z) > -3 || inGrove(x, z) || rnd() < 0.86 || (x > 60 && z < -130)) continue;
    if (k < 0.5) add(x, z, 11, 6, BUSH, c < 0.6 ? OLIVE : DEEP, 0.45 + 0.4 * rnd());
    else add(x, z, 13, 7.5, k < 0.82 ? 4 + Math.floor(rnd() * 3) : k < 0.92 ? 11 + Math.floor(rnd() * 3) : Math.floor(rnd() * 4), k < 0.82 ? BIRCH : k < 0.92 ? PINE : OAK, 0.7 + 0.35 * rnd());
  }
  return out;
}

/** Skog bortom banan. I norr och öster ligger öppna fält med skogsbryn långt bort. */
function farTrees(site: Site, count: number): Tree[] {
  const rnd = random(4711), out: Tree[] = [];
  for (let i = 0; i < 20000 && out.length < count; i++) {
    const a = rnd() * 6.283, r = 316 + 330 * rnd() ** 1.2, x = Math.cos(a) * r, z = Math.sin(a) * r, k = rnd(), c = rnd();
    if (Math.max(Math.abs(x), Math.abs(z)) < 316) continue;
    const field = z < -40 && x > -290 && r < 520 || x > 120 && z < 60 && r < 500;
    // Alléer och åkerholmar på fälten
    if (field && rnd() > 0.012) continue;
    const kind = k < 0.42 ? 8 + Math.floor(rnd() * 2) : k < 0.55 ? 11 + Math.floor(rnd() * 3) : Math.floor(rnd() * 7);
    out.push(site.place(x, z, kind, kind > 10 ? PINE : kind > 7 ? SPRUCE : kind > 3 ? BIRCH : c < 0.6 ? OAK : DEEP, 0.95 + 0.5 * rnd(), rnd));
  }
  return out;
}

export const JARVA: SiteSpec = {
  id: 'jarva', name: 'Järva 18', holes: HOLES, range: null,
  grid: { x0: -315, z0: -315, step: 1.25, nx: 504, nz: 504 },
  hills, forest: () => -99, woods: [...SPRUCES, ...BROAD], paths: PATHS, house: { x: -198, z: 116, rotation: -0.16 },
  mowing: { fairway: 7.5, green: 10 }, green: [1, 4.5],
  shadow: ({ tee, basket, length }) => ({ x: (tee.x + basket.x) / 2, z: (tee.z + basket.z) / 2, half: Math.max(78, length / 2 + 45) }),
  ridge: [400, 470, 470, 560], trees, farTrees,
};
