import type { Hole } from '../world/site';
import { box, COLORS, createPanel, FONT, TITLE_FONT, wrap } from './panel';
import { text } from './menu';
import type { Records } from './settings';
import { toPar, type Round } from './round';
import type { Swing } from './swing';

const W = 1200;
const H = 760;
const BAD = '#ff7a66';
const GOOD = '#7ddf8f';

export interface BoardState {
  /** Null på träningsängen. */
  round: Round | null;
  /** Numret på kastet som görs eller just gjordes. */
  throwNumber: number;
  hole: Hole;
  disc: string;
  headline: string;
  swing: Swing | null;
  /** Senaste kastets längd i meter, null medan discen flyger. */
  distance: number | null;
  records: Records;
  /** Bästa runda på den här banan, 0 = ingen än. */
  best: number;
  wind: string;
  power: number;
  /** Träningskastens längder, senaste sist. */
  history: readonly number[];
  fps: number;
}

export const kmh = (metresPerSecond: number): number => Math.round(metresPerSecond * 3.6);
const signed = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v))}°`;

/** Tavlan bredvid spelaren: hålet och ställningen till vänster, senaste svingen till höger. */
export class Board {
  private readonly panel = createPanel(1.75, W, H, true);
  readonly mesh = this.panel.mesh;

  draw(s: BoardState): void {
    const { context: c, texture } = this.panel;
    c.clearRect(0, 0, W, H);
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    box(c, 0, 0, W, H, 40, COLORS.glass);
    if (s.round?.finished) this.card(c, s, s.round);
    else {
      this.hole(c, s);
      this.swing(c, s);
    }
    if (s.fps) {
      c.textAlign = 'right';
      text(c, `${s.fps} fps`, W - 30, H - 24, `500 20px ${FONT}`, COLORS.soft);
      c.textAlign = 'left';
    }
    texture.needsUpdate = true;
  }

  private hole(c: CanvasRenderingContext2D, { round, throwNumber, hole, disc, headline, wind, history, records, power }: BoardState): void {
    c.save();
    c.beginPath();
    c.roundRect(0, 0, 400, H, [40, 0, 0, 40]);
    c.fillStyle = COLORS.side;
    c.fill();
    c.restore();
    const x = 40;
    if (round) {
      text(c, 'HÅL', x, 62, `600 34px ${TITLE_FONT}`, COLORS.soft);
      text(c, String(hole.number), x - 4, 150, `700 150px ${TITLE_FONT}`, COLORS.accent);
      text(c, `Par ${hole.par}`, x + 116, 118, `700 52px ${TITLE_FONT}`, COLORS.text);
      text(c, `${Math.round(hole.length)} m`, x + 116, 176, `700 52px ${TITLE_FONT}`, COLORS.text);
      c.font = `500 26px ${FONT}`;
      c.fillStyle = COLORS.soft;
      wrap(c, hole.note, 330).slice(0, 2).forEach((line, i) => c.fillText(line, x, 254 + i * 34));
      this.pair(c, x, 356, 'Kast', String(throwNumber));
      this.pair(c, x + 118, 356, 'Kvar', `${Math.round(round.left)} m`);
      this.pair(c, x + 240, 356, 'Totalt', toPar(round.toPar));
    } else {
      text(c, 'KASTTRÄNING', x, 62, `600 34px ${TITLE_FONT}`, COLORS.soft);
      const best = Math.max(0, ...history);
      text(c, `${best.toFixed(0)} m`, x - 4, 138, `700 110px ${TITLE_FONT}`, COLORS.accent);
      text(c, 'längst den här gången', x, 208, `500 26px ${FONT}`, COLORS.soft);
      text(c, 'Senaste kasten', x, 268, `600 26px ${FONT}`, COLORS.soft);
      history.slice(-5).reverse().forEach((d, i) => {
        const y = 308 + i * 34;
        box(c, x, y - 12, Math.max(8, (225 * d) / Math.max(best, 1)), 24, 8, i ? COLORS.tileHover : COLORS.accent);
        text(c, `${d.toFixed(0)} m`, x + 245, y + 1, `600 28px ${FONT}`, COLORS.text);
      });
    }
    c.font = `700 46px ${TITLE_FONT}`;
    c.fillStyle = COLORS.text;
    wrap(c, headline, 335).slice(0, 2).forEach((line, i) => c.fillText(line, x, 500 + i * 48));
    text(c, `Disc: ${disc}   ‹ spak ›`, x, 606, `600 27px ${FONT}`, COLORS.text, 340);
    text(c, `${wind}${power > 1 ? `   Farthjälp ${String(power).replace('.', ',')}×` : ''}`, x, 646, `500 24px ${FONT}`, COLORS.soft, 340);
    if (records.longest) text(c, `Rekord: ${records.longest.toFixed(0)} m, ${Math.round(records.fastest)} km/h`, x, 684, `500 24px ${FONT}`, COLORS.soft, 340);
    text(c, 'A/X: meny    B/Y: kasta om', x, 722, `500 24px ${FONT}`, COLORS.soft, 340);
  }

  private pair(c: CanvasRenderingContext2D, x: number, y: number, label: string, value: string): void {
    text(c, label, x, y, `500 24px ${FONT}`, COLORS.soft);
    text(c, value, x, y + 46, `700 52px ${TITLE_FONT}`, COLORS.text);
  }

  private swing(c: CanvasRenderingContext2D, { swing: s, distance }: BoardState): void {
    const x = 440, right = W - 40;
    if (!s) {
      text(c, 'SÅ HÄR KASTAR DU', x, 64, `700 48px ${TITLE_FONT}`, COLORS.text);
      const steps = [
        ['1', 'Håll in greppet', 'Då ligger discen i handen.'],
        ['2', 'Ta fart', 'Backhand: sträck discen bakåt tvärs över bröstet. Forehand: vänd handflatan uppåt, så byter discen grepp, och ta handen bakåt på samma sida.'],
        ['3', 'Svinga snabbt och släpp', 'Släpp greppet när handen går som fortast. Snabbare arm ger längre kast.'],
      ] as const;
      steps.forEach(([n, title, detail], i) => {
        const y = 160 + i * 178;
        c.fillStyle = COLORS.accent;
        c.beginPath();
        c.arc(x + 34, y + 10, 34, 0, Math.PI * 2);
        c.fill();
        c.textAlign = 'center';
        text(c, n, x + 34, y + 13, `700 44px ${TITLE_FONT}`, COLORS.onAccent);
        c.textAlign = 'left';
        text(c, title, x + 96, y - 6, `700 42px ${TITLE_FONT}`, COLORS.text);
        c.font = `500 28px ${FONT}`;
        c.fillStyle = COLORS.soft;
        wrap(c, detail, right - x - 100).forEach((line, k) => c.fillText(line, x + 96, y + 40 + k * 36));
      });
      return;
    }
    text(c, s.forehand ? 'FOREHAND' : 'BACKHAND', x, 56, `600 34px ${TITLE_FONT}`, COLORS.soft);
    text(c, String(kmh(s.speed)), x - 4, 136, `700 140px ${TITLE_FONT}`, COLORS.accent);
    const wide = c.measureText(String(kmh(s.speed))).width;
    text(c, 'km/h', x + wide + 10, 164, `600 40px ${TITLE_FONT}`, COLORS.soft);
    text(c, distance === null ? '…' : `${distance.toFixed(distance < 20 ? 1 : 0).replace('.', ',')} m`, x + 330, 136, `700 100px ${TITLE_FONT}`, COLORS.text);

    // Betyget som ring
    const cx = right - 74, cy = 116;
    c.lineWidth = 16;
    c.lineCap = 'round';
    c.strokeStyle = COLORS.tile;
    c.beginPath();
    c.arc(cx, cy, 62, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = s.score >= 75 ? GOOD : s.score >= 45 ? COLORS.accent : BAD;
    c.beginPath();
    c.arc(cx, cy, 62, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * Math.max(1, s.score)) / 100);
    c.stroke();
    c.textAlign = 'center';
    text(c, String(s.score), cx, cy - 2, `700 58px ${TITLE_FONT}`, COLORS.text);
    text(c, 'sving', cx, cy + 32, `500 20px ${FONT}`, COLORS.soft);
    c.textAlign = 'left';

    this.curve(c, s, x, 226, right - x, 230);

    const stats: [string, string][] = [
      ['Spinn', `${Math.round(s.rpm / 10) * 10} rpm`], ['Höjd', signed(s.launch)], ['Nos', signed(s.nose)],
      [s.hyzer >= 0 ? 'Hyzer' : 'Anhyzer', `${Math.abs(Math.round(s.hyzer))}°`], ['Dragning', `${s.reach.toFixed(2).replace('.', ',')} m`],
    ];
    const step = (right - x) / stats.length;
    stats.forEach(([label, value], i) => {
      text(c, label, x + i * step, 512, `500 24px ${FONT}`, COLORS.soft);
      text(c, value, x + i * step, 554, `700 42px ${TITLE_FONT}`, COLORS.text, step - 12);
    });
    box(c, x, 604, right - x, 88, 20, COLORS.tile);
    text(c, s.tip, x + 26, 649, `600 32px ${FONT}`, COLORS.text, right - x - 50);
  }

  /** Handens fart genom svingen, med släppet i slutet. */
  private curve(c: CanvasRenderingContext2D, s: Swing, x: number, y: number, width: number, height: number): void {
    box(c, x, y, width, height, 20, COLORS.tile);
    const pad = 24, w = width - pad * 2, h = height - 62, x0 = x + pad, y0 = y + height - 20;
    const top = Math.max(8, s.handSpeed) * 1.08, n = s.curve.length;
    const px = (i: number): number => x0 + (w * i) / (n - 1), py = (v: number): number => y0 - (h * Math.min(v, top)) / top;
    c.beginPath();
    c.moveTo(x0, y0);
    s.curve.forEach((v, i) => c.lineTo(px(i), py(v)));
    c.lineTo(x0 + w, y0);
    c.closePath();
    const fill = c.createLinearGradient(0, y0 - h, 0, y0);
    fill.addColorStop(0, 'rgba(255, 178, 56, 0.55)');
    fill.addColorStop(1, 'rgba(255, 178, 56, 0.04)');
    c.fillStyle = fill;
    c.fill();
    c.beginPath();
    s.curve.forEach((v, i) => (i ? c.lineTo(px(i), py(v)) : c.moveTo(px(i), py(v))));
    c.strokeStyle = COLORS.accent;
    c.lineWidth = 6;
    c.lineJoin = 'round';
    c.stroke();
    const at = x0 + w * s.peakAt;
    c.strokeStyle = COLORS.text;
    c.lineWidth = 3;
    c.setLineDash([8, 8]);
    c.beginPath();
    c.moveTo(at, y + 52);
    c.lineTo(at, y0);
    c.stroke();
    c.setLineDash([]);
    text(c, 'Handens fart', x + pad, y + 28, `500 24px ${FONT}`, COLORS.soft);
    c.textAlign = 'right';
    text(c, `Släppet ${Math.max(0, Math.round(s.late))} ms efter toppen`, x + width - pad, y + 28, `500 24px ${FONT}`, s.late > 60 ? BAD : COLORS.soft);
    c.textAlign = 'left';
  }

  private card(c: CanvasRenderingContext2D, { headline, best }: BoardState, round: Round): void {
    text(c, 'RUNDAN ÄR KLAR', 50, 70, `700 60px ${TITLE_FONT}`, COLORS.text);
    text(c, headline, 50, 128, `500 32px ${FONT}`, COLORS.soft, W - 100);
    // Nio hål per rad, som på ett scorekort
    const rows = Math.ceil(round.scores.length / 9), step = (W - 100) / 10, h = rows > 1 ? 142 : 210, k = h / 210;
    round.scores.forEach((score, i) => {
      const cx = 50 + step * ((i % 9) + 0.5), y = 172 + Math.floor(i / 9) * (h + 10), d = score - round.par(i);
      box(c, cx - step / 2 + 5, y, step - 10, h, 18, COLORS.tile);
      c.textAlign = 'center';
      text(c, String(i + 1), cx, y + 42 * k, `600 ${rows > 1 ? 26 : 32}px ${TITLE_FONT}`, COLORS.soft);
      text(c, score ? String(score) : '–', cx, y + 132 * k, `700 ${rows > 1 ? 70 : 88}px ${TITLE_FONT}`, !score ? COLORS.soft : d < 0 ? GOOD : d > 0 ? BAD : COLORS.text);
    });
    const cx = 50 + step * 9.5, all = rows * h + (rows - 1) * 10;
    box(c, cx - step / 2 + 5, 172, step - 10, all, 18, COLORS.accent);
    text(c, 'Totalt', cx, 214, `600 32px ${TITLE_FONT}`, COLORS.onAccent);
    text(c, String(round.total), cx, 172 + all / 2 + 20, `700 80px ${TITLE_FONT}`, COLORS.onAccent);
    c.textAlign = 'left';
    text(c, toPar(round.toPar), 50, 555, `700 140px ${TITLE_FONT}`, COLORS.accent);
    text(c, best ? `Bästa runda: ${best} kast` : round.official ? '' : 'Omkast eller hoppade hål: räknas inte som rekord', 50, 645, `500 32px ${FONT}`, COLORS.soft);
    text(c, 'Tryck in greppet för en ny runda', 50, 702, `600 36px ${FONT}`, COLORS.text);
  }
}
