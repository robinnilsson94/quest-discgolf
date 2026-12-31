import { CanvasTexture, CylinderGeometry, Mesh, PlaneGeometry, SRGBColorSpace, type BufferGeometry, type Texture } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BASKET } from '../physics/basketDimensions';
import { FIXED_BASKET } from '../physics/basketShapes';
import { box, paint, sceneryMaterial, type Rgb } from './parts';
import { heading, type Hole, type Site, type Spot } from './site';

/** Teemattan: bredd och längd i meter, och höjden över marken. */
export const TEE = { width: 1.7, length: 3.4, height: 0.05 } as const;

/** Avståndsskyltar på träningsängen, meter. */
const RANGE_MARKS = [20, 30, 40, 50, 60, 70, 80, 90] as const;

const TIMBER: Rgb = [1.0, 0.72, 0.46], STEEL: Rgb = [1.1, 1.12, 1.15], BAND: Rgb = [2.4, 1.35, 0.12];

const merged = (parts: BufferGeometry[]): BufferGeometry => {
  const g = mergeGeometries(parts.map((p) => (p.getIndex() ? p.toNonIndexed() : p)))!;
  for (const p of parts) p.dispose();
  return g;
};

/** Enkel korg för de hål som inte spelas just nu. */
function farBasket({ x, z }: Spot, y: number): BufferGeometry {
  const parts: BufferGeometry[] = [], { bandTop, bandBottom, chainTop } = FIXED_BASKET, R = BASKET.cageRadius;
  const tube = (r: number, h: number, y: number, c: Rgb, open = false) => parts.push(paint(new CylinderGeometry(r, r, h, open ? 20 : 6, 1, open).translate(0, y, 0), c));
  tube(BASKET.poleRadius, FIXED_BASKET.poleTop, FIXED_BASKET.poleTop / 2, STEEL);
  tube(BASKET.bandRadius, bandTop - bandBottom, (bandTop + bandBottom) / 2, BAND, true);
  tube(BASKET.bandRadius - 0.01, bandTop - bandBottom, (bandTop + bandBottom) / 2, BAND, true);
  const inside = parts[2]!.getIndex()!;
  for (let i = 0; i < inside.count; i += 3) { const a = inside.getX(i); inside.setX(i, inside.getX(i + 1)); inside.setX(i + 1, a); }
  const bottom = BASKET.rimHeight - BASKET.cageDepth;
  tube(R, 0.02, BASKET.rimHeight, STEEL, true);
  parts.push(paint(new CylinderGeometry(R, R, 0.008, 20).translate(0, bottom, 0), [0.55, 0.56, 0.57]));
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    parts.push(box(0.007, BASKET.cageDepth, 0.007, Math.cos(a) * R, (bottom + BASKET.rimHeight) / 2, Math.sin(a) * R, STEEL));
    const h = chainTop - BASKET.chainBottomY, lean = Math.atan2(BASKET.outerTopRadius - BASKET.chainBottomRadius, h);
    parts.push(paint(new CylinderGeometry(0.006, 0.006, h, 3).rotateZ(-lean).translate((BASKET.outerTopRadius + BASKET.chainBottomRadius) / 2, BASKET.chainBottomY + h / 2, 0).rotateY(a), STEEL));
  }
  return merged(parts).translate(x, y, z);
}

const CELL_X = 256, CELL_Y = 192, COLS = 4;
function signAtlas(HOLES: readonly Hole[], marks: readonly number[]): CanvasTexture {
  const canvas = document.createElement('canvas'), count = HOLES.length + marks.length + 1;
  canvas.width = CELL_X * COLS;
  canvas.height = CELL_Y * Math.ceil(count / COLS);
  const c = canvas.getContext('2d')!;
  c.textBaseline = 'middle';
  for (let i = 0; i < count; i++) {
    const x = (i % COLS) * CELL_X, y = Math.floor(i / COLS) * CELL_Y, hole = HOLES[i], mark = marks[i - HOLES.length];
    c.fillStyle = hole ? '#17382b' : '#f3f1ea';
    c.fillRect(x, y, CELL_X, CELL_Y);
    c.strokeStyle = hole ? '#f3f1ea' : '#17382b';
    c.lineWidth = 6;
    c.strokeRect(x + 9, y + 9, CELL_X - 18, CELL_Y - 18);
    c.textAlign = 'center';
    if (hole) {
      c.fillStyle = '#ffb238';
      c.font = "700 132px 'Barlow Condensed', sans-serif";
      c.fillText(String(hole.number), x + 72, y + 100);
      c.fillStyle = '#ffffff';
      c.font = "700 60px 'Barlow Condensed', sans-serif";
      c.fillText(`${Math.round(hole.length)} m`, x + 176, y + 72);
      c.font = "600 42px 'Barlow Condensed', sans-serif";
      c.fillText(`Par ${hole.par}`, x + 176, y + 128);
    } else {
      c.fillStyle = '#17382b';
      c.font = `700 ${mark ? 138 : 66}px 'Barlow Condensed', sans-serif`;
      c.fillText(mark ? String(mark) : 'KASTA', x + CELL_X / 2, y + 102);
    }
  }
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface Furniture {
  /** Allt som står fast på banan. */
  meshes: Mesh[];
  /** Fasta delar som kastar skugga. */
  solids: BufferGeometry[];
  /** Döljer den enkla korgen där den riktiga står. */
  setActive(hole: Hole): void;
}

/** Teemattor, skyltar och de korgar som inte är aktiva. */
export function createFurniture(site: Site, wood: Texture, grass: Texture): Furniture {
  const { holes: HOLES, range } = site.spec, marks = range ? RANGE_MARKS : [], groundHeight = site.height, high = CELL_Y * Math.ceil((HOLES.length + marks.length + 1) / COLS);
  const material = sceneryMaterial(wood), solid: BufferGeometry[] = [], boards: BufferGeometry[] = [];
  const board = (cell: number, w: number, h: number, x: number, y: number, z: number, turn: number) => {
    const g = new PlaneGeometry(w, h), uv = g.getAttribute('uv'), u = (cell % COLS) * CELL_X, v = Math.floor(cell / COLS) * CELL_Y;
    for (let i = 0; i < 4; i++) uv.setXY(i, (u + uv.getX(i) * CELL_X) / (CELL_X * COLS), 1 - (v + (1 - uv.getY(i)) * CELL_Y) / high);
    boards.push(paint(g.rotateY(turn).translate(x, y, z), [1, 1, 1]));
  };
  const mats: BufferGeometry[] = [];
  site.all.forEach((hole, i) => {
    const { tee } = hole, y = groundHeight(tee.x, tee.z), turn = heading(hole), own: BufferGeometry[] = [], w = TEE.width / 2, l = TEE.length / 2;
    for (const s of [-1, 1]) own.push(box(0.09, 0.3, TEE.length + 0.18, s * (w + 0.045), TEE.height - 0.14, 0, TIMBER), box(TEE.width, 0.3, 0.09, 0, TEE.height - 0.14, s * (l + 0.045), TIMBER));
    // Skylten står till höger bakom mattan, vänd mot den som kliver upp
    const sx = w + 1.0, sz = -0.9;
    own.push(box(0.09, 1.35, 0.09, sx - 0.3, 0.67, sz, TIMBER), box(0.09, 1.35, 0.09, sx + 0.3, 0.67, sz, TIMBER), box(0.8, 0.62, 0.035, sx, 1.22, sz + 0.05, TIMBER));
    for (const g of own) solid.push(g.rotateY(turn).translate(tee.x, y, tee.z));
    mats.push(box(TEE.width, 0.02, TEE.length, 0, TEE.height - 0.01, 0, [0.55, 0.85, 0.62]).rotateY(turn).translate(tee.x, y, tee.z));
    const c = Math.cos(turn), s = Math.sin(turn), bz = sz + 0.071;
    board(i < HOLES.length ? i : HOLES.length + marks.length, 0.74, 0.555, tee.x + sx * c + bz * s, y + 1.22, tee.z - sx * s + bz * c, turn);
  });
  marks.forEach((metres, i) => {
    for (const side of [-1, 1]) {
      const x = side * 12.5, z = range!.tee.z + metres, y = groundHeight(x, z), turn = Math.PI;
      solid.push(box(0.1, 1.7, 0.1, x - 0.5, y + 0.85, z + 0.06, TIMBER), box(0.1, 1.7, 0.1, x + 0.5, y + 0.85, z + 0.06, TIMBER), box(1.5, 1.12, 0.04, x, y + 1.45, z + 0.03, TIMBER));
      board(HOLES.length + i, 1.44, 1.08, x, y + 1.45, z - 0.005, turn);
    }
  });
  const make = (name: string, g: BufferGeometry, m = material): Mesh => {
    const mesh = new Mesh(g, m);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return mesh;
  };
  const timber = merged(solid), baskets = site.all.map(({ basket }, i) => make(`korg ${i + 1}`, farBasket(basket, groundHeight(basket.x, basket.z))));
  return {
    meshes: [make('trä', timber), make('teemattor', merged(mats), sceneryMaterial(grass)), make('skyltar', merged(boards), sceneryMaterial(signAtlas(HOLES, marks))), ...baskets],
    solids: [timber, ...baskets.map((b) => b.geometry as BufferGeometry)],
    setActive: ({ number }) => baskets.forEach((b, i) => (b.visible = i !== (number ? number - 1 : HOLES.length))),
  };
}
