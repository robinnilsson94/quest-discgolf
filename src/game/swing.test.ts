import { describe, expect, it } from 'vitest';
import { DISCS, DiscSimulation } from '../physics';
import { playSwing, type SwingShape } from './fakeSwing';
import { SwingTracker, type Assist, type Throw } from './swing';

interface Options extends SwingShape {
  assist?: Assist;
  power?: number;
}

function swing(speed: number, o: Options = {}): Throw | null {
  const tracker = new SwingTracker();
  playSwing(tracker, speed, o);
  return tracker.release('right', DISCS.driver, o.assist ?? 'på', o.power ?? 1);
}

function carry(result: Throw, spec = DISCS.driver): number {
  const sim = new DiscSimulation(spec);
  sim.setHole({ x: 300, y: 0, z: 300 });
  const from = result.state.position.clone();
  sim.release(result.state);
  for (let t = 0; t < 20 && sim.status !== 'settled'; t += 1 / 90) sim.step(1 / 90);
  return Math.hypot(sim.state.position.x - from.x, sim.state.position.z - from.z);
}

describe('sving', () => {
  it.each([72, 90, 120])('mäter handens fart utan förstärkning i %i Hz', (hz) => {
    for (const speed of [7, 12, 17, 22]) {
      const { swing: s } = swing(speed, { hz, noise: 0.001 })!;
      expect(s.speed / speed).toBeGreaterThan(0.93);
      expect(s.speed / speed).toBeLessThan(1.04);
    }
  });

  it('siktar rakt fast armen går i en båge och knappen släpps sent', () => {
    const yaws = [0.012, 0.015, 0.02, 0.03, 0.045, 0.06, 0.08, 0.1].map((late) => {
      const { state } = swing(16, { late, noise: 0.001 })!;
      return Math.atan2(state.velocity.x, -state.velocity.z);
    });
    expect(Math.max(...yaws.map(Math.abs))).toBeLessThan(0.07);
  });

  it('utan hjälp avgör släppets ögonblick riktningen', () => {
    const { state } = swing(16, { late: 0.06, assist: 'av' })!;
    expect(Math.abs(Math.atan2(state.velocity.x, -state.velocity.z))).toBeGreaterThan(0.4);
  });

  it('skiljer backhand från forehand och ger rätt spinn', () => {
    for (const speed of [8, 16]) {
      const back = swing(speed)!, fore = swing(speed, { forehand: true })!;
      expect(back.swing.forehand).toBe(false);
      expect(fore.swing.forehand).toBe(true);
      expect(back.state.angularVelocity.y).toBeLessThan(0);
      expect(fore.state.angularVelocity.y).toBeGreaterThan(0);
      if (speed > 10) expect(back.swing.rpm).toBeGreaterThan(fore.swing.rpm * 1.2);
    }
  });

  it('kastar drygt 50 meter med både backhand och forehand vid 18,7 m/s, men inte vid 12', () => {
    for (const forehand of [false, true]) {
      expect(carry(swing(18.7, { forehand, launch: 10 })!)).toBeGreaterThan(50);
      expect(carry(swing(12, { forehand, launch: 10 })!)).toBeLessThan(32);
    }
  });

  it('snabbare arm ger alltid längre kast', () => {
    const lengths = [8, 10, 12, 14, 16, 18, 20, 22].map((v) => carry(swing(v, { launch: 9 })!));
    for (let i = 1; i < lengths.length; i++) expect(lengths[i]!).toBeGreaterThan(lengths[i - 1]! + 2);
  });

  it('använder headsetets egen fart när läget halkar efter', () => {
    const { swing: s } = swing(17, { lag: 0.02, native: true })!;
    expect(s.native).toBe(true);
    expect(Math.abs(s.speed - 17)).toBeLessThan(1.3);
  });

  it('belönar en hel sving mer än ett kort ryck', () => {
    const full = swing(16)!.swing, jerk = swing(12, { windup: 0.05, late: 0.09 })!.swing;
    expect(full.reach).toBeGreaterThan(0.6);
    expect(full.score).toBeGreaterThan(jerk.score + 20);
    expect(jerk.tip).not.toBe('Fin sving!');
  });

  it('räknar inte en stilla hand som kast', () => {
    expect(swing(1)).toBeNull();
  });
});
