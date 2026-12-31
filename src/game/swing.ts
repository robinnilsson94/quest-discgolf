import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { emptyState, type DiscSpec, type DiscState } from '../physics';

/** Drygt en sekund i 120 bilder per sekund. */
const SIZE = 144;
/** Med släpphjälp söks handens toppfart så här långt bakåt från släppet (s). Knappen släpps ofta lite sent. */
const LOOKBACK = 0.12;
/** Utan hjälp gäller handen strax före släppet; så lång tid tar det för avtryckaren att gå upp (s). */
const TRIGGER_LAG = 0.012;
/** Halva fönstret för farten: ett prov åt varje håll. Längre fönster kapar toppen i en krökt sving. */
const HALF_WINDOW = 0.0185;
/** Kastriktningen vägs samman av proven så här nära toppfarten (s). */
const HEADING = 0.045;
const MIN_THROW_SPEED = 1.6;
/** Snabbare än en människa kastar (cirka 145 km/h). Skyddar bara mot hopp i spårningen. */
const MAX_SPEED = 40;
/** Headsetets egen fartmätning används när den inte skiljer mer än så här från rörelsen vi ser. */
const AGREE = 1.6;
/** Så långt tillbaka analyseras svingen (s). */
const HISTORY = 0.9;
/** Ungefärligt avstånd från axeln till handen, för att skilja handledens snärt från armens egen vridning (m). */
const ARM = 0.65;
export const CURVE_POINTS = 48;

export type Assist = 'av' | 'på';
export type Side = 'left' | 'right';

/** Det som mättes i svingen. Vinklar i grader, som handen höll discen innan hjälpen rättade den. */
export interface Swing {
  side: Side;
  forehand: boolean;
  /** Discens utgångsfart, m/s. */
  speed: number;
  /** Handens toppfart, m/s. Samma som `speed` utan farthjälp. */
  handSpeed: number;
  /** Varv per minut. */
  rpm: number;
  /** Uppåt är positivt. */
  launch: number;
  nose: number;
  /** Positivt = hyzer, negativt = anhyzer, oavsett hand och kast. */
  hyzer: number;
  /** Hur långt handen rörde sig framåt i dragningen, meter. */
  reach: number;
  /** Släppet efter toppfarten, millisekunder. */
  late: number;
  /** Handledens snärt: 1 = handen följer armen, högre = extra snärt. */
  snap: number;
  /** Största avvikelsen från en rak dragning, meter. */
  bend: number;
  /** 0–100. */
  score: number;
  tip: string;
  /** Handens fart fram till släppet, jämnt fördelad över `curveTime` sekunder. */
  curve: Float32Array;
  curveTime: number;
  /** Toppfartens plats i kurvan, 0–1. */
  peakAt: number;
  /** Prov per sekund och om headsetets egen fart användes, för felsökning. */
  rate: number;
  native: boolean;
}

export interface Throw {
  state: DiscState;
  swing: Swing;
}

const up = new Vector3();
const along = new Vector3();
const spare = new Vector3();
const spare2 = new Vector3();
const turn = new Quaternion();
const spinning = new Vector3();

/**
 * Följer discens mitt i handen och räknar ut kastet i släppet. Discen får precis den fart som dess mitt hade:
 * ingen dold förstärkning. Spinnet är en uppskattning, eftersom fingrarnas snärt inte syns i kontrollen.
 */
export class SwingTracker {
  private readonly times = new Float64Array(SIZE);
  private readonly points = Array.from({ length: SIZE }, () => new Vector3());
  private readonly rotations = Array.from({ length: SIZE }, () => new Quaternion());
  /** Headsetets egen mätning av discmittens fart; w = 1 om den finns. */
  private readonly measured = Array.from({ length: SIZE }, () => new Vector3());
  private readonly hasMeasured = new Uint8Array(SIZE);
  /** Utjämnad fart per prov, räknas i släppet. */
  private readonly velocities = Array.from({ length: SIZE }, () => new Vector3());
  private readonly speeds = new Float64Array(SIZE);
  /** Tiden som farten gäller för: mitt emellan grannarna den räknades ur. */
  private readonly centers = new Float64Array(SIZE);
  private count = 0;
  private usedNative = false;

  reset(): void {
    this.count = 0;
  }

  /** Tid i sekunder. `velocity` är headsetets egen mätning i samma rymd som `socket`, om den finns. */
  add(time: number, socket: Matrix4, velocity: Vector3 | null = null): void {
    if (this.count && time <= this.times[(this.count - 1) % SIZE]!) return;
    const i = this.count++ % SIZE;
    this.times[i] = time;
    this.points[i]!.setFromMatrixPosition(socket);
    this.rotations[i]!.setFromRotationMatrix(socket);
    this.hasMeasured[i] = velocity ? 1 : 0;
    if (velocity) this.measured[i]!.copy(velocity);
  }

  /** Handens fart just nu, m/s. För ljud och vibration medan man svingar. */
  get speed(): number {
    if (this.count < 2) return 0;
    const a = (this.count - 2) % SIZE, b = (this.count - 1) % SIZE;
    return this.points[a]!.distanceTo(this.points[b]!) / (this.times[b]! - this.times[a]!);
  }

  /**
   * Null om handen knappt rörde sig: då har spelaren bara lagt undan discen. `power` 1 = handens verkliga fart.
   * `held` är sant när discen låg i forehandgreppet; annars avgör handens vridning.
   */
  release(side: Side, spec: DiscSpec, assist: Assist, power: number, held = false): Throw | null {
    if (this.count < 4) return null;
    const last = this.count - 1;
    let first = Math.max(0, this.count - SIZE);
    const now = this.times[last % SIZE]!;
    while (now - this.times[first % SIZE]! > HISTORY && first < last - 4) first++;
    this.measure(first, last);

    let peak = last;
    for (let i = last; i >= first && now - this.times[i % SIZE]! <= LOOKBACK; i--) {
      if (this.speeds[i % SIZE]! > this.speeds[peak % SIZE]!) peak = i;
    }
    let at = peak;
    if (assist === 'av') {
      at = last;
      while (at > first && now - this.times[at % SIZE]! < TRIGGER_LAG) at--;
    }
    const handSpeed = this.speeds[at % SIZE]!;
    if (handSpeed < MIN_THROW_SPEED) return null;

    const state = emptyState();
    // Utgå från handens läge nu, så att discen inte hoppar när den släpps.
    state.position.copy(this.points[last % SIZE]!);
    if (assist === 'av') state.velocity.copy(this.velocities[at % SIZE]!);
    else this.heading(peak, first, last, state.velocity).multiplyScalar(handSpeed);
    state.velocity.multiplyScalar(power).clampLength(0, MAX_SPEED);
    state.orientation.copy(this.rotations[at % SIZE]!);
    const speed = state.velocity.length();
    along.copy(state.velocity).divideScalar(speed);
    up.set(0, 1, 0).applyQuaternion(state.orientation);

    this.rotationAt(at, first, last, spinning);
    const wrist = spinning.dot(up);
    const backhand = side === 'right' ? -1 : 1;
    // Handen vrids åt varsitt håll i backhand och forehand. Hela dragningen räknas, inte bara släppet.
    const forehand = held || this.sweep(peak, first) * backhand < -0.3;
    const snap = Math.min(2, (Math.abs(wrist) * ARM) / handSpeed);
    const radius = spec.diameter / 2;
    // Spinn per fart: backhand ligger runt hälften av farten i kanten, forehand runt en tredjedel.
    const ratio = forehand ? 0.2 + 0.13 * Math.min(1.5, snap) : 0.3 + 0.2 * Math.min(1.5, snap);
    const rate = Math.max(24 + 1.2 * speed, (ratio * speed) / radius);
    const direction = forehand ? -backhand : backhand;

    const nose = noseAngle(up, along);
    const hyzer = lean(up, along) * (direction < 0 ? -1 : 1);
    if (assist === 'på') {
      // Kontrollen känns inte som en disc, så det mesta av nosfelet rättas. Hyzern är spelarens egen.
      spare.copy(up).addScaledVector(along, -0.7 * up.dot(along));
      if (held) {
        // Få kan vrida upp handflatan helt runt kontrollen, så en del av forehandens sidolutning rättas också.
        spare2.set(-along.z, 0, along.x).normalize();
        spare.addScaledVector(spare2, -0.4 * up.dot(spare2));
      }
      spare.normalize();
      state.orientation.premultiply(turn.setFromUnitVectors(up, spare));
      up.set(0, 1, 0).applyQuaternion(state.orientation);
    }
    // En sned snärt ger wobbel; med hjälp på bara hälften.
    spinning.addScaledVector(up, -spinning.dot(up)).multiplyScalar(assist === 'på' ? 0.12 : 0.25).clampLength(0, 6);
    state.angularVelocity.copy(up).multiplyScalar(rate * direction).add(spinning);

    const swing: Swing = {
      side, forehand, speed, handSpeed, rpm: (rate * 60) / (2 * Math.PI),
      launch: MathUtils.radToDeg(Math.asin(MathUtils.clamp(along.y, -1, 1))), nose, hyzer,
      late: (now - this.times[peak % SIZE]!) * 1000, snap,
      ...this.pull(peak, first), score: 0, tip: '',
      ...this.curve(first, last, peak),
      rate: (last - first) / Math.max(1e-3, now - this.times[first % SIZE]!), native: this.usedNative,
    };
    judge(swing);
    return { state, swing };
  }

  /** Farten i varje prov: rörelsen mellan grannarna, eller headsetets egen mätning när den är rimlig. */
  private measure(first: number, last: number): void {
    this.usedNative = false;
    for (let i = first; i <= last; i++) {
      const k = i % SIZE, t0 = this.times[k]!;
      let a = i, b = i;
      while (a > first && t0 - this.times[(a - 1) % SIZE]! <= HALF_WINDOW) a--;
      while (b < last && this.times[(b + 1) % SIZE]! - t0 <= HALF_WINDOW) b++;
      if (a === b) a > first ? a-- : b++;
      const out = this.velocities[k]!;
      const dt = this.times[b % SIZE]! - this.times[a % SIZE]!;
      out.copy(this.points[b % SIZE]!).sub(this.points[a % SIZE]!).divideScalar(dt);
      this.centers[k] = (this.times[a % SIZE]! + this.times[b % SIZE]!) / 2;
      const seen = out.length();
      if (this.hasMeasured[k]) {
        const own = this.measured[k]!.length();
        // Tappar kameran kontrollen står läget stilla en stund, men tröghetssensorn mäter vidare.
        if (own > seen / AGREE && own < seen * AGREE) {
          out.copy(this.measured[k]!);
          this.centers[k] = t0;
          this.usedNative = true;
        }
      }
      this.speeds[k] = out.length();
    }
    // Enstaka prov som sticker ut är ett hopp i spårningen, inte en sving.
    for (let i = first + 2; i <= last; i++) {
      const k = i % SIZE, near = Math.max(this.speeds[(i - 2) % SIZE]!, i + 2 <= last ? this.speeds[(i + 2) % SIZE]! : 0);
      if (this.speeds[k]! < near * 1.5 || this.speeds[k]! < 5 || near < 2) continue;
      this.velocities[k]!.multiplyScalar(near / this.speeds[k]!);
      this.speeds[k] = near;
    }
  }

  /**
   * Riktningen när handen gick som fortast. Armen går i en båge och hinner vrida sig 10–15 grader mellan två prov,
   * så ett enda prov vore för slumpmässigt: en rät linje anpassas till riktningen över tiden kring toppen.
   */
  private heading(peak: number, first: number, last: number, out: Vector3): Vector3 {
    const top = this.speeds[peak % SIZE]!, t0 = this.centers[peak % SIZE]!;
    // Toppens tid är tyngdpunkten av de snabbaste proven, lika långt åt båda håll.
    const reach = Math.min(HEADING, this.centers[last % SIZE]! - t0) + 1e-6;
    let sum = 0, middle = 0;
    for (let i = first; i <= last; i++) {
      const k = i % SIZE, t = this.centers[k]! - t0;
      if (Math.abs(t) > reach) continue;
      const w = (this.speeds[k]! / top) ** 10;
      sum += w;
      middle += w * t;
    }
    middle /= sum;
    let n = 0, st = 0, stt = 0;
    spare.set(0, 0, 0);
    spare2.set(0, 0, 0);
    for (let i = first; i <= last; i++) {
      const k = i % SIZE, t = this.centers[k]! - t0 - middle;
      if (Math.abs(t) > HEADING) continue;
      const w = (this.speeds[k]! / top) ** 2, f = w / Math.max(0.1, this.speeds[k]!);
      n += w; st += w * t; stt += w * t * t;
      spare.addScaledVector(this.velocities[k]!, f);
      spare2.addScaledVector(this.velocities[k]!, f * t);
    }
    // Linjens värde i toppens tid (t = 0).
    const det = n * stt - st * st;
    if (det < 1e-9) return out.copy(spare).normalize();
    return out.copy(spare).multiplyScalar(stt).addScaledVector(spare2, -st).normalize();
  }

  /** Handens vridning kring ett prov, rad/s i världen. */
  private rotationAt(center: number, first: number, last: number, out: Vector3): void {
    const a = Math.max(first, center - 2), b = Math.min(last, center + 2);
    const dt = this.times[b % SIZE]! - this.times[a % SIZE]!;
    rotationBetween(this.rotations[a % SIZE]!, this.rotations[b % SIZE]!, out).divideScalar(Math.max(1e-3, dt));
  }

  /** Samlad vridning kring discens axel under dragningens sista 0,22 s, radianer. */
  private sweep(peak: number, first: number): number {
    let sum = 0;
    for (let i = peak; i > first && this.times[peak % SIZE]! - this.times[i % SIZE]! < 0.22; i--) {
      rotationBetween(this.rotations[(i - 1) % SIZE]!, this.rotations[i % SIZE]!, spare);
      sum += spare.dot(spare2.set(0, 1, 0).applyQuaternion(this.rotations[i % SIZE]!));
    }
    return sum;
  }

  /** Dragningens längd längs kastriktningen, och hur långt den avvek från en rak linje. */
  private pull(peak: number, first: number): { reach: number; bend: number } {
    let start = peak;
    while (start > first && this.velocities[(start - 1) % SIZE]!.dot(along) > 0.2) start--;
    const from = this.points[start % SIZE]!, to = this.points[peak % SIZE]!;
    const reach = spare.copy(to).sub(from).dot(along);
    const line = spare.copy(to).sub(from);
    const length = line.length() || 1;
    line.divideScalar(length);
    let bend = 0;
    for (let i = start; i <= peak; i++) {
      spare2.copy(this.points[i % SIZE]!).sub(from);
      bend = Math.max(bend, spare2.addScaledVector(line, -spare2.dot(line)).length());
    }
    return { reach, bend };
  }

  private curve(first: number, last: number, peak: number): Pick<Swing, 'curve' | 'curveTime' | 'peakAt'> {
    const curve = new Float32Array(CURVE_POINTS), t0 = this.times[first % SIZE]!, curveTime = this.times[last % SIZE]! - t0;
    let i = first;
    for (let k = 0; k < CURVE_POINTS; k++) {
      const t = t0 + (curveTime * k) / (CURVE_POINTS - 1);
      while (i < last - 1 && this.times[(i + 1) % SIZE]! < t) i++;
      const a = this.times[i % SIZE]!, b = this.times[(i + 1) % SIZE]!;
      curve[k] = MathUtils.lerp(this.speeds[i % SIZE]!, this.speeds[(i + 1) % SIZE]!, MathUtils.clamp((t - a) / (b - a), 0, 1));
    }
    return { curve, curveTime, peakAt: (this.times[peak % SIZE]! - t0) / curveTime };
  }
}

function rotationBetween(a: Quaternion, b: Quaternion, out: Vector3): Vector3 {
  turn.copy(a).invert().premultiply(b);
  if (turn.w < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
  const s = Math.hypot(turn.x, turn.y, turn.z);
  return out.set(turn.x, turn.y, turn.z).multiplyScalar(s > 1e-9 ? (2 * Math.atan2(s, turn.w)) / s : 2);
}

/** Nosen mot kastriktningen i grader, positivt = nosen upp. */
function noseAngle(normal: Vector3, direction: Vector3): number {
  return -MathUtils.radToDeg(Math.asin(MathUtils.clamp(normal.dot(direction), -1, 1)));
}

/** Lutning åt höger sett i kastriktningen, grader. */
function lean({ x, z }: Vector3, direction: Vector3): number {
  const flat = Math.hypot(direction.x, direction.z) || 1e-6;
  return MathUtils.radToDeg(Math.asin(MathUtils.clamp((x * -direction.z + z * direction.x) / flat, -1, 1)));
}

/** Full poäng innanför `good`, noll vid `bad`. */
const grade = (value: number, good: number, bad: number): number => MathUtils.clamp((value - bad) / (good - bad), 0, 1);

/** Betyg och ett enda råd: det som skulle ge mest. Lugna kast och puttar bedöms inte som fullsvingar. */
function judge(s: Swing): void {
  const full = grade(s.handSpeed, 11, 7);
  const parts = [
    { weight: 25 * full, value: grade(s.reach, s.forehand ? 0.5 : 0.65, 0.2), tip: s.forehand ? 'Ta armen längre bak innan du snärtar till' : 'Sträck discen längre bak innan du drar' },
    { weight: 25, value: grade(Math.abs(s.nose), 3, 16), tip: s.nose > 0 ? 'Nosen pekade upp: vrid ned handleden' : 'Nosen pekade ned: vrid upp handleden' },
    { weight: 20, value: grade(s.late, 25, 110), tip: 'Släpp lite tidigare, när handen går som fortast' },
    { weight: 15, value: grade(s.launch, 5, -8) * grade(s.launch, 18, 32), tip: s.launch < 6 ? 'Kasta lite högre' : 'Kasta lite lägre' },
    { weight: 15 * full, value: grade(s.snap, 1, 0.35), tip: 'Låt handleden snärta till i slutet' },
  ];
  let sum = 0, total = 0, worst = 6;
  s.tip = s.handSpeed > 11 ? 'Fin sving!' : 'Snyggt och kontrollerat';
  for (const { weight, value, tip } of parts) {
    sum += weight * value;
    total += weight;
    if (weight * (1 - value) > worst) {
      worst = weight * (1 - value);
      s.tip = tip;
    }
  }
  s.score = Math.round((100 * sum) / total);
}
