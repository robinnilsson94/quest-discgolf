import { Matrix4, Quaternion, Vector3 } from 'three';
import type { SwingTracker } from './swing';

export interface SwingShape {
  hz?: number;
  forehand?: boolean;
  /** Släppet efter toppfarten, sekunder. */
  late?: number;
  /** Grader uppåt. */
  launch?: number;
  /** Discens lutning, positivt = höger sida ned sett i kastriktningen. */
  tilt?: number;
  /** Darrning i läget, meter. */
  noise?: number;
  /** Handens fart fram till toppen byggs upp över så här lång tid. */
  windup?: number;
  /** Skicka med den exakta farten, som headsetets egen mätning. */
  native?: boolean;
  /** Kameran tappar kontrollen: läget halkar efter så här mycket strax före toppen (s). */
  lag?: number;
}

const ONE = new Vector3(1, 1, 1);
const RAD = Math.PI / 180;

/**
 * En arm som svänger kring en axel, för högerhanden. Discens mitt går mot basens -Z med farten `speed` på toppen, som
 * nås vid `start`. Används av testerna, av musen på webbsidan och av `poseAt` i emulatorn.
 */
export function playSwing(tracker: SwingTracker, speed: number, o: SwingShape = {}, base = new Matrix4(), start = 10): void {
  const { hz = 90, late = 0.02, noise = 0, windup = 0.32, native = false, lag = 0 } = o, velocity = new Vector3(), before = new Vector3();
  tracker.reset();
  for (let i = 0, t = -windup - 0.25; t <= late + 1e-6; i++, t += 1 / hz) {
    const m = poseAt(t < 0 && t > -0.06 ? t - lag : t, speed, o).premultiply(base);
    m.elements[12]! += Math.sin(i * 12.9) * noise;
    const e = 1e-4;
    before.setFromMatrixPosition(poseAt(t - e, speed, o).premultiply(base));
    velocity.setFromMatrixPosition(poseAt(t + e, speed, o).premultiply(base)).sub(before).divideScalar(2 * e);
    tracker.add(t + start, m, native ? velocity : null);
  }
}

/** Discens läge vid tiden `t`, där 0 är toppfarten. */
export function poseAt(t: number, speed: number, { forehand = false, launch = 8, tilt = 0, windup = 0.32 }: SwingShape = {}): Matrix4 {
  const radius = 0.75, side = forehand ? 1 : -1, n = 200;
  const at = (s: number): number => (s < 0 ? speed * Math.max(0, 1 + s / windup) ** 1.3 : speed * Math.max(0, 1 - s * 4));
  // Vinkeln längs bågen, noll vid toppfarten.
  let angle = 0;
  for (let i = 0; i < n; i++) angle += (at((t * (i + 0.5)) / n) * t) / n / radius;
  const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), launch * RAD).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle * side));
  const p = new Vector3(side * radius, 0, 0).applyQuaternion(q).add(new Vector3(-side * radius, 1.2, -0.4));
  const lean = new Quaternion().setFromAxisAngle(new Vector3(0, 0, -1), tilt * RAD);
  return new Matrix4().compose(p, lean.multiply(q), ONE);
}
