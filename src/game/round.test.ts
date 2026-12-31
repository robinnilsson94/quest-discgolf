import { describe, expect, it } from 'vitest';
import { COURSES, courseSpec } from '../world';
import { fairwayDistance, Site } from '../world/site';
import { parseRecords, parseSettings } from './settings';
import { MAX_THROWS, Round, scoreName, toPar } from './round';

const HOLES = courseSpec('par3').holes;
const sites = COURSES.map((spec) => ({ name: spec.name, site: new Site(spec) }));

describe('runda', () => {
  it('räknar kast, flyttar läget och går vidare', () => {
    const r = new Round(HOLES);
    r.throw();
    expect(r.land({ x: 1, z: 2 })).toBe(false);
    expect(r.lie).toEqual({ x: 1, z: 2 });
    r.throw();
    r.holeOut();
    expect(r.scores[0]).toBe(2);
    expect(r.toPar).toBe(-1);
    r.next();
    expect(r.index).toBe(1);
    expect(r.lie).toEqual(HOLES[1]!.tee);
    expect(r.official).toBe(true);
  });

  it('tar om ett kast utan att räkna det, men då räknas inte rundan som rekord', () => {
    const r = new Round(HOLES);
    r.throw();
    r.land({ x: 1, z: 2 });
    r.redo();
    expect(r.throws).toBe(0);
    expect(r.lie).toEqual(HOLES[0]!.tee);
    expect(r.official).toBe(false);
    expect(r.canRedo).toBe(false);
  });

  it('avslutar hålet efter för många kast', () => {
    const r = new Round(HOLES);
    let over = false;
    for (let i = 0; i < MAX_THROWS; i++) { r.throw(); over = r.land({ x: 0, z: 0 }); }
    expect(over).toBe(true);
    expect(r.scores[0]).toBe(MAX_THROWS);
  });

  it('skriver resultat som golfare gör', () => {
    expect([toPar(0), toPar(3), toPar(-2)]).toEqual(['E', '+3', '−2']);
    expect([scoreName(1, 3), scoreName(2, 3), scoreName(3, 3), scoreName(6, 3)]).toEqual(['Hole in one!', 'Birdie!', 'Par', '3 över par']);
  });
});

describe('banorna', () => {
  it('den lilla har nio par 3-hål i approachlängd', () => {
    expect(HOLES).toHaveLength(9);
    for (const h of HOLES) {
      expect(h.par).toBe(3);
      expect(h.length).toBeGreaterThan(25);
      expect(h.length).toBeLessThan(60);
    }
  });

  it('Järva har 18 hål med samma längder och par som de korta teerna i verkligheten', () => {
    const { holes } = courseSpec('jarva');
    const real = [84, 85, 80, 65, 123, 96, 71, 79, 89, 101, 176, 91, 125, 101, 139, 77, 114, 77];
    expect(holes).toHaveLength(18);
    holes.forEach((h, i) => expect(Math.abs(h.length - real[i]!)).toBeLessThan(2));
    expect(holes.reduce((s, h) => s + h.par, 0)).toBe(56);
    expect(holes.filter((h) => h.par === 4).map((h) => h.number)).toEqual([11, 17]);
  });

  it.each(sites)('$name: fri plats kring tee och korg, och inget träd mitt i en kastlinje', ({ site }) => {
    const trees = site.spec.trees(site), small = site.spec.id === 'par3';
    expect(trees.length).toBeGreaterThan(60);
    for (const h of site.all) {
      expect(site.forest(h.tee.x, h.tee.z)).toBeLessThan(-1);
      expect(site.forest(h.basket.x, h.basket.z)).toBeLessThan(-1);
      for (const t of trees) {
        expect(Math.hypot(t.x - h.tee.x, t.z - h.tee.z)).toBeGreaterThan(6);
        expect(Math.hypot(t.x - h.basket.x, t.z - h.basket.z)).toBeGreaterThan(5);
        // Hål 7 på den lilla banan och de två par 4-hålen ska man gå runt något på.
        if (h.par !== 4 && !(small && h.number === 7)) expect(fairwayDistance(h, t.x, t.z)).toBeGreaterThan(1.5);
      }
      // Plant där man står
      const y = site.height(h.tee.x, h.tee.z);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) expect(Math.abs(site.height(h.tee.x + dx, h.tee.z + dz) - y)).toBeLessThan(0.03);
    }
  });
});

describe('sparade val', () => {
  it('tål trasig data', () => {
    expect(parseSettings('{"power":9,"assist":1')).toEqual(parseSettings(null));
    expect(parseSettings('{"power":1.5,"disc":"putter"}')).toMatchObject({ power: 1.5, disc: 'putter', assist: 'på' });
    expect(parseRecords('{"longest":"x","fastest":71}')).toEqual({ longest: 0, fastest: 71, round: 0, jarva: 0 });
  });
});
