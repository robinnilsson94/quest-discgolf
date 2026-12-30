/**
 * Banan: nio korta par 3-hål i en slinga kring klubbhuset, efter Järvas lilla bana. Längderna ligger runt den banans
 * snitt på drygt 40 meter. Hålens lägen är egna; någon karta över förlagan finns inte att utgå från.
 */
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
export interface Spot {
  readonly x: number;
  readonly z: number;
}

const HOLES_RAW: readonly (readonly [number, number, number, number, string])[] = [
  [8, -40, 38, -30, 'Mjukstart. Öppet hela vägen'],
  [46, -26, 52, 18, 'Från kullen, mellan de två träden'],
  [50, 27, 27, 42, 'Kort och öppet: ta en tvåa'],
  [18, 46, -33, 50, 'Genom porten och upp på kullen'],
  [-42, 46, -54, 10, 'Fritt till höger, träd till vänster'],
  [-46, 3, 10, 16, 'Banans längsta. Här behövs fart'],
  [22, 18, 14, -16, 'Vik runt trädet mitt på'],
  [6, -16, -38, -8, 'Lågt under kronorna'],
  [-42, -20, -6, -38, 'Hem till klubbhuset'],
];

export const HOLES: readonly Hole[] = HOLES_RAW.map(([tx, tz, bx, bz, note], i) => ({
  number: i + 1, par: 3, tee: { x: tx, z: tz }, basket: { x: bx, z: bz }, length: Math.hypot(bx - tx, bz - tz), note,
}));

/** Kastträningen: en äng söder om banan där man kastar rakt ut, med en korg att sikta på. */
export const RANGE: Hole = { number: 0, par: 0, tee: { x: 0, z: 68 }, basket: { x: 0, z: 118 }, length: 50, note: 'Kasta så långt du kan' };
/** Avståndsskyltar på träningsängen, meter. */
export const RANGE_MARKS = [20, 30, 40, 50, 60, 70, 80, 90] as const;

/** Avstånd från en punkt till sträckan mellan tee och korg. */
export function fairwayDistance({ tee, basket }: Pick<Hole, 'tee' | 'basket'>, x: number, z: number): number {
  const dx = basket.x - tee.x, dz = basket.z - tee.z;
  const t = Math.min(1, Math.max(0, ((x - tee.x) * dx + (z - tee.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - tee.x - dx * t, z - tee.z - dz * t);
}
