import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BASKET, DISCS, DiscSimulation, emptyState, makeRelease, RigidDisc, solvePutt, type DiscSpec, type DiscState, type PuttOptions, type Tree } from './index';

const CALM = new Vector3(), DEG = Math.PI / 180, DT = 1 / 90;

function random(seed: number): () => number {
  let r = seed;
  return () => (r = (r * 48271) % 2147483647) / 2147483647;
}

function run(sim: DiscSimulation, state: DiscState, onStep?: () => void): number {
  sim.chains.reset();
  sim.release(state);
  let t = 0;
  while (sim.status !== 'settled' && t < 25) {
    sim.step(DT);
    t += DT;
    onStep?.();
  }
  return t;
}

/** Fri flykt till marken. `ratio` är spinn mot fart, 0,5 för backhand och 0,3 för forehand. */
function fly(spec: DiscSpec, speed: number, launch: number, { nose = 0, hyzer = 0, ratio = 0.5, left = false } = {}) {
  const d = new RigidDisc(spec), spin = (ratio * speed) / (spec.diameter / 2) / (2 * Math.PI);
  d.load(makeRelease(new Vector3(0, 1.2, 0), speed, spin, launch * DEG, 0, hyzer * DEG, nose * DEG, left));
  let right = 0;
  for (let t = 0; d.py > 0 && t < 20; t += 1 / 576) {
    d.integrate(1 / 576, 0, 0, 0);
    right = Math.max(right, d.px);
  }
  return { length: -d.pz, side: d.px, right };
}

describe('flykt', () => {
  it('puttern stämmer med publicerad simulering (49 m vid 20 m/s och 15 grader)', () => {
    const { length } = fly(DISCS.putter, 20, 15, { ratio: 0.45 });
    expect(length).toBeGreaterThan(40);
    expect(length).toBeLessThan(57);
  });

  it('snabbare discar flyger längre i hög fart men inte i låg', () => {
    const at = (speed: number) => [DISCS.putter, DISCS.midrange, DISCS.driver].map((spec) => fly(spec, speed, 10, { nose: -2 }).length);
    const [p, m, d] = at(20);
    expect(m!).toBeGreaterThan(p! + 2);
    expect(d!).toBeGreaterThan(m! + 4);
    const slow = at(10);
    expect(Math.max(...slow) - Math.min(...slow)).toBeLessThan(1.5);
  });

  it('svänger höger i hög fart och viker vänster i slutet, spegelvänt för vänsterhanden', () => {
    const fast = fly(DISCS.driver, 20, 10), slow = fly(DISCS.driver, 14, 10), left = fly(DISCS.driver, 14, 10, { left: true });
    expect(fast.right).toBeGreaterThan(2);
    expect(fast.side).toBeLessThan(fast.right);
    expect(slow.side).toBeLessThan(-0.2);
    expect(left.side).toBeCloseTo(-slow.side, 3);
  });

  it('nosen upp ger högre och kortare kast', () => {
    expect(fly(DISCS.driver, 18, 10, { nose: 8 }).length).toBeLessThan(fly(DISCS.driver, 18, 10, { nose: -1 }).length - 6);
  });

  it('hyzer går vänster och anhyzer höger', () => {
    expect(fly(DISCS.midrange, 16, 10, { hyzer: 20 }).side).toBeLessThan(-4);
    expect(fly(DISCS.midrange, 16, 10, { hyzer: -15 }).side).toBeGreaterThan(4);
  });
});

function makeRate(sim: DiscSimulation, distance: number, offset: number, count: number, options: PuttOptions = {}): number {
  const rnd = random(11);
  let made = 0;
  for (let i = 0; i < count; i++) {
    const target = new Vector3(offset + 0.03 * (rnd() - 0.5), 1 + 0.18 * rnd(), 0);
    const state = solvePutt(new Vector3(0, 1.2, distance), sim.spec, CALM, { hyzer: 0.2 * rnd(), spin: 7 + 3 * rnd(), ...options, target });
    state.position.add(sim.basket);
    run(sim, state);
    if (sim.result === 'made') made++;
  }
  return made / count;
}

describe('korg', () => {
  it.each([4, 10])('rak putt från %i m går i, var på banan korgen än står', (distance) => {
    for (const spec of Object.values(DISCS)) {
      const sim = new DiscSimulation(spec);
      sim.setCourse(() => 3, []);
      sim.setHole({ x: 40, y: 3, z: -25 });
      expect(makeRate(sim, distance, 0.04, 20)).toBeGreaterThanOrEqual(0.8);
    }
  });

  it('bommar bredvid', () => {
    const sim = new DiscSimulation(DISCS.putter);
    for (const offset of [-0.9, 0.9]) expect(makeRate(sim, 6, offset, 10)).toBe(0);
  });

  it('tunnlar inte i 27 m/s', () => {
    const sim = new DiscSimulation(DISCS.driver);
    for (const y of [0.4, 0.7, 1.05, 1.36]) {
      const s = emptyState();
      s.position.set(0, y, 2);
      s.velocity.set(0, 0.4, -27);
      let through = 0;
      run(sim, s, () => { const p = sim.state.position; if (Math.abs(p.x) < 0.02 && p.z < -0.15 && p.z > -0.6 && p.y < BASKET.bandTop) through++; });
      expect(through).toBe(0);
    }
  });
});

const TREE: Tree = { x: 0, y: 0, z: -10, trunkRadius: 0.16, trunkHeight: 9, crownRadius: 4, crownBottom: 3, crownTop: 11, density: 1 };

describe('terräng', () => {
  const slope = (x: number, z: number): number => 0.12 * x - 0.08 * z + 0.6 * Math.sin(x * 0.12) * Math.cos(z * 0.1);

  it('slumpkast blir alltid klara, ovanpå marken', () => {
    const rnd = random(5), sim = new DiscSimulation(DISCS.driver);
    sim.random = rnd;
    sim.setCourse(slope, [TREE, { ...TREE, x: 6, z: -22, y: slope(6, -22) }]);
    sim.setHole({ x: 2, y: slope(2, -30), z: -30 });
    for (let i = 0; i < 160; i++) {
      const s = makeRelease(new Vector3(0, slope(0, 0) + 1.2, 0), 6 + 22 * rnd(), 5 + 12 * rnd(), (rnd() - 0.2) * 0.8, (rnd() - 0.5) * 0.8, (rnd() - 0.5) * 2, (rnd() - 0.5) * 0.5, rnd() < 0.5);
      const t = run(sim, s), p = sim.state.position;
      if (!(Number.isFinite(p.x + p.y + p.z) && t < 22 && p.y > slope(p.x, p.z) - 0.05)) throw new Error(`kast ${i}: ${p.toArray()} t=${t}`);
      if (Math.hypot(p.x, p.z + 10) > 0.6 && Math.hypot(p.x - 2, p.z + 30) > 1) expect(p.y - slope(p.x, p.z)).toBeLessThan(0.25);
    }
  }, 60000);

  it('discen glider några meter på plan mark', () => {
    const sim = new DiscSimulation(DISCS.driver);
    sim.setHole({ x: 100, y: 0, z: 100 });
    let landed = 0;
    sim.onEvent((e) => { if (e.type === 'ground' && !landed) landed = -e.position.z; });
    run(sim, makeRelease(new Vector3(0, 1.2, 0), 17, 13, 0.17, 0, 0, 0, false));
    expect(-sim.state.position.z - landed).toBeGreaterThan(1.5);
    expect(-sim.state.position.z - landed).toBeLessThan(14);
  });
});

describe('träd', () => {
  it('stammen stoppar discen', () => {
    const sim = new DiscSimulation(DISCS.driver);
    sim.setCourse(() => 0, [TREE]);
    sim.setHole({ x: 100, y: 0, z: 100 });
    let hits = 0;
    sim.onEvent((e) => { if (e.type === 'tree') hits++; });
    run(sim, makeRelease(new Vector3(0, 1.2, 0), 22, 15, 0.03, 0, 0, 0, false));
    expect(hits).toBeGreaterThan(0);
    expect(sim.state.position.z).toBeGreaterThan(-12);
  });

  it('kronan bromsar men släpper ibland igenom', () => {
    const sim = new DiscSimulation(DISCS.driver);
    sim.random = random(3);
    sim.setCourse(() => 0, [{ ...TREE, trunkHeight: 0 }]);
    sim.setHole({ x: 100, y: 0, z: 100 });
    const lengths = Array.from({ length: 40 }, () => {
      run(sim, makeRelease(new Vector3(0, 1.2, 0), 20, 15, 0.35, 0, 0, 0, false));
      return -sim.state.position.z;
    });
    expect(lengths.filter((l) => l < 25).length).toBeGreaterThan(20);
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeGreaterThan(5);
  });
});
