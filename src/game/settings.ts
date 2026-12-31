import type { CourseId } from '../world';
import { DISC_KINDS, type DiscKind } from '../physics';
import type { HoldSetting } from './hold';
import type { Assist } from './swing';

export type WindLevel = 'av' | 'lätt' | 'frisk';

export interface Settings {
  /** Släpphjälp: förlåter ett sent släpp och rättar det mesta av nosen. Ändrar aldrig farten. */
  assist: Assist;
  /** Discens fart mot handens. 1 = verklig fart. */
  power: number;
  wind: WindLevel;
  /** Hur discen ligger i handen. Auto följer handen: handflatan uppåt ger forehand. */
  hold: HoldSetting;
  /** Banan man senast spelade. */
  course: CourseId;
  /** Discen man senast valde för utkast. */
  disc: DiscKind;
}

export interface Records {
  /** Meter. */
  longest: number;
  /** Discens utgångsfart, km/h. */
  fastest: number;
  /** Bästa hela rundan i antal kast, 0 = ingen än. */
  round: number;
  /** Samma för den stora banan. */
  jarva: number;
}

export const POWERS = [1, 1.25, 1.5, 1.75, 2] as const;
export const boost = (power: number): string => `${String(power).replace('.', ',')}×`;

const DEFAULTS: Settings = { assist: 'på', power: 1, wind: 'av', hold: 'auto', course: 'par3', disc: 'driver' };

const parse = (text: string | null): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(text ?? '{}');
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** Tål trasig eller gammal data: okända värden ersätts med standardvärdet. */
export function parseSettings(text: string | null): Settings {
  const raw = parse(text);
  const pick = <T>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);
  return {
    assist: pick(raw.assist, ['av', 'på'], DEFAULTS.assist),
    power: pick<number>(raw.power, POWERS, DEFAULTS.power),
    wind: pick(raw.wind, ['av', 'lätt', 'frisk'], DEFAULTS.wind),
    hold: pick(raw.hold, ['auto', 'backhand', 'forehand'], DEFAULTS.hold),
    course: pick(raw.course, ['par3', 'jarva'], DEFAULTS.course),
    disc: pick(raw.disc, DISC_KINDS, DEFAULTS.disc),
  };
}

export function parseRecords(text: string | null): Records {
  const raw = parse(text), number = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  return { longest: number(raw.longest), fastest: number(raw.fastest), round: number(raw.round), jarva: number(raw.jarva) };
}

export const loadSettings = (): Settings => parseSettings(read('val'));
export const saveSettings = (settings: Settings): void => write('val', JSON.stringify(settings));
export const loadRecords = (): Records => parseRecords(read('rekord'));
export const saveRecords = (records: Records): void => write('rekord', JSON.stringify(records));
export const wasShown = (hint: string): boolean => read(`tips-${hint}`) !== null;
export const markShown = (hint: string): void => write(`tips-${hint}`, '1');

function read(key: string): string | null {
  try {
    return localStorage.getItem(`quest-discgolf-${key}`);
  } catch {
    return null; // lagring kan vara avstängd
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(`quest-discgolf-${key}`, value);
  } catch {
    // Värdet gäller då bara till sidan stängs.
  }
}
