import { Vector3, type Matrix4 } from 'three';
import type { Side } from './swing';

export type HoldSetting = 'auto' | 'backhand' | 'forehand';

/** Handflatan vrids uppåt förbi den här vinkeln för forehand, och tillbaka under den andra för backhand (grader). */
const TO_FOREHAND = 48;
const TO_BACKHAND = 18;
/** Snabbare än så här svingar man, och då byts aldrig greppet (m/s). */
const STILL = 2.2;
const TURN_TIME = 0.14;

const palm = new Vector3();
const thumb = new Vector3();

/** Handens vridning utåt i grader: 0 som i ett handslag, 90 med handflatan uppåt. Null när kontrollen pekar rakt upp eller ned. */
export function handRoll(aim: Matrix4, side: Side): number | null {
  palm.setFromMatrixColumn(aim, 0).normalize();
  thumb.setFromMatrixColumn(aim, 1).normalize();
  const p = side === 'right' ? -palm.y : palm.y;
  if (Math.hypot(p, thumb.y) < 0.5) return null;
  return (Math.atan2(p, thumb.y) * 180) / Math.PI;
}

/** Väljer mellan backhandens och forehandens grepp om discen efter hur handen hålls innan svingen. */
export class Hold {
  forehand = false;
  /** 0 = backhand, 1 = forehand, mjukt däremellan. */
  blend = 0;

  /** Sant medan discen vrids i handen: rörelsen hör då inte till svingen. */
  update(aim: Matrix4, side: Side, speed: number, setting: HoldSetting, dt: number): boolean {
    if (setting !== 'auto') this.forehand = setting === 'forehand';
    else if (speed < STILL) {
      const roll = handRoll(aim, side);
      // Förbi 160 grader har man vridit handen inåt, inte utåt.
      if (roll !== null && roll > TO_FOREHAND && roll < 160) this.forehand = true;
      else if (roll !== null && roll < TO_BACKHAND) this.forehand = false;
    }
    const goal = this.forehand ? 1 : 0;
    if (this.blend === goal) return false;
    const step = dt / TURN_TIME;
    this.blend = goal ? Math.min(1, this.blend + step) : Math.max(0, this.blend - step);
    return true;
  }

  /** Direkt till rätt grepp, när discen just tagits upp. */
  take(aim: Matrix4, side: Side, setting: HoldSetting): void {
    this.update(aim, side, 0, setting, 1);
  }
}
