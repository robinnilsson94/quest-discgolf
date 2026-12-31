import type { Hole } from '../world/site';

/** Så många kast får man på ett hål innan man tar upp discen. */
export const MAX_THROWS = 8;

export interface Lie {
  x: number;
  z: number;
}

/** En runda: vilket hål, hur många kast och var nästa kast görs. */
export class Round {
  /** Kast per avslutat hål, 0 = inte spelat. */
  readonly scores: number[];
  index: number;
  throws = 0;
  lie: Lie;
  /** Var senaste kastet gjordes, för att kunna kasta om. */
  private before: Lie | null = null;
  /** Falskt när man kastat om eller hoppat mellan hål: rundan räknas då inte som rekord. */
  official = true;

  constructor(private readonly holes: readonly Hole[], start = 0) {
    this.scores = holes.map(() => 0);
    this.index = start;
    this.lie = { ...this.hole.tee };
    if (start) this.official = false;
  }

  get hole(): Hole {
    return this.holes[this.index]!;
  }

  par(index: number): number {
    return this.holes[index]!.par;
  }

  get onTee(): boolean {
    return this.throws === 0;
  }

  /** Meter kvar till korgen. */
  get left(): number {
    return Math.hypot(this.lie.x - this.hole.basket.x, this.lie.z - this.hole.basket.z);
  }

  get total(): number {
    return this.scores.reduce((a, b) => a + b, 0);
  }

  /** Mot par på de hål som är klara. */
  get toPar(): number {
    return this.scores.reduce((sum, s, i) => sum + (s ? s - this.holes[i]!.par : 0), 0);
  }

  get finished(): boolean {
    return this.scores[this.index]! > 0 && this.index === this.holes.length - 1;
  }

  throw(): void {
    this.before = { ...this.lie };
    this.throws++;
  }

  /** Discen har stannat utanför korgen. Sant om hålet därmed är slut. */
  land(lie: Lie): boolean {
    this.lie = { ...lie };
    if (this.throws < MAX_THROWS) return false;
    this.scores[this.index] = MAX_THROWS;
    return true;
  }

  holeOut(): void {
    this.scores[this.index] = this.throws;
  }

  get canRedo(): boolean {
    return this.before !== null && !this.scores[this.index];
  }

  /** Tar om senaste kastet. */
  redo(): void {
    if (!this.canRedo) return;
    this.lie = this.before!;
    this.before = null;
    this.throws--;
    this.official = false;
  }

  next(): void {
    this.index = Math.min(this.holes.length - 1, this.index + 1);
    this.throws = 0;
    this.before = null;
    this.lie = { ...this.hole.tee };
  }
}

/** Mot par som golfare skriver det: E, +2, −1. */
export const toPar = (n: number): string => (n === 0 ? 'E' : n > 0 ? `+${n}` : `−${-n}`);

export function scoreName(throws: number, par: number): string {
  if (throws === 1) return 'Hole in one!';
  const d = throws - par;
  return d <= -2 ? 'Eagle!' : d === -1 ? 'Birdie!' : d === 0 ? 'Par' : d === 1 ? 'Bogey' : d === 2 ? 'Dubbelbogey' : `${d} över par`;
}
