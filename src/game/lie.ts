import type { Tree } from '../physics';
import type { Hole } from '../world';
import type { Lie } from './round';

const STEP = 0.5;
/** Så långt in i skogen får man stå, och så nära ett hinder. */
const DEPTH = 1;
const ROOM = 0.75;

type Forest = (x: number, z: number) => number;
const free = (x: number, z: number, forest: Forest, obstacles: readonly Tree[]): boolean =>
  forest(x, z) < DEPTH && !obstacles.some((t) => {
    // Buskar går inte att stå i; under en trädkrona står man bra.
    const r = (t.crownBottom < 0 ? t.crownRadius * 0.7 : t.trunkRadius) + ROOM;
    return (t.x - x) ** 2 + (t.z - z) ** 2 < r * r;
  });

/** Platsen för nästa kast. Ligger discen i skogen, i en buske eller invid en stam flyttas man mot korgen, utan pliktkast. */
export function playableLie({ x, z }: Lie, { basket, tee }: Hole, forest: Forest, obstacles: readonly Tree[]): Lie & { moved: boolean } {
  const length = Math.hypot(basket.x - x, basket.z - z);
  for (let d = 0; d < length; d += STEP) {
    const px = x + ((basket.x - x) * d) / length, pz = z + ((basket.z - z) * d) / length;
    if (free(px, pz, forest, obstacles)) return { x: px, z: pz, moved: d > 0 };
  }
  return length < 1 ? { x, z, moved: false } : { ...tee, moved: true };
}
