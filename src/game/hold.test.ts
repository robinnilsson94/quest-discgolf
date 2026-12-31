import { Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { forehandHold } from '../human/playerHand';
import { DISCS } from '../physics';
import { poseAt } from './fakeSwing';
import { handRoll, Hold } from './hold';
import { SwingTracker } from './swing';

const RAD = Math.PI / 180, ONE = new Vector3(1, 1, 1), up = new Vector3(0, 1, 0);
/** Kontrollen pekar mot -Z och handen är vriden utåt så här många grader. */
const aimed = (roll: number, side: 'left' | 'right' = 'right', pitch = 0): Matrix4 => new Matrix4().makeRotationFromQuaternion(
  new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch * RAD).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, -1), (side === 'right' ? 1 : -1) * roll * RAD)));
/** Från pekstrålens rymd till greppets. */
const grip = new Matrix4().makeRotationX(45 * RAD);
const socket = (aim: Matrix4, hold: { position: Vector3; quaternion: Quaternion }): Matrix4 => aim.clone().multiply(grip).multiply(new Matrix4().compose(hold.position, hold.quaternion, ONE));

describe('grepp', () => {
  it('följer handens vridning, med marginal åt båda håll', () => {
    for (const side of ['left', 'right'] as const) {
      const h = new Hold();
      expect(handRoll(aimed(70, side), side)).toBeCloseTo(70, 3);
      h.take(aimed(0, side), side, 'auto');
      expect(h.forehand).toBe(false);
      h.update(aimed(35, side), side, 0, 'auto', 1);
      expect(h.forehand).toBe(false);
      h.update(aimed(70, side), side, 0, 'auto', 1);
      expect(h.forehand).toBe(true);
      h.update(aimed(35, side), side, 0, 'auto', 1);
      expect(h.forehand).toBe(true);
      h.update(aimed(5, side), side, 0, 'auto', 1);
      expect(h.forehand).toBe(false);
    }
  });

  it('byter aldrig mitt i en sving, och valet i menyn går före', () => {
    const h = new Hold();
    h.update(aimed(80), 'right', 8, 'auto', 1);
    expect(h.forehand).toBe(false);
    h.update(aimed(0), 'right', 0, 'forehand', 1);
    expect(h.forehand).toBe(true);
  });

  it('håller discen plan med ovansidan uppåt när handflatan är uppåt', () => {
    for (const side of ['left', 'right'] as const) {
      const m = socket(aimed(78, side), forehandHold(side));
      expect(up.clone().transformDirection(m).y).toBeGreaterThan(0.999);
      // Discen ligger framför handen, inte bakom.
      expect(m.elements[14]).toBeLessThan(-0.05);
    }
  });

  it('ger en riktig forehanddrive med handflatan uppåt', () => {
    // Handens bana i en forehand: bågen från fakeSwing, men med handen vriden 65–90 grader som i verkligheten.
    for (const roll of [65, 78, 90]) {
      const h = new Hold(), tracker = new SwingTracker(), hold = forehandHold('right');
      h.take(aimed(roll), 'right', 'auto');
      expect(h.forehand).toBe(true);
      const middle = new Matrix4().compose(hold.position, hold.quaternion, ONE).premultiply(grip).setPosition(0, 0, 0);
      const twist = aimed(roll).multiply(middle);
      for (let t = -0.57; t <= 0.02; t += 1 / 90) tracker.add(t + 10, poseAt(t, 19, { forehand: true, launch: 9 }).multiply(twist));
      const { swing, state } = tracker.release('right', DISCS.driver, 'på', 1, h.forehand)!;
      expect(swing.forehand).toBe(true);
      expect(swing.speed).toBeGreaterThan(17.5);
      expect(Math.abs(swing.hyzer)).toBeLessThan(16);
      expect(state.angularVelocity.y).toBeGreaterThan(0);
    }
  });
});
