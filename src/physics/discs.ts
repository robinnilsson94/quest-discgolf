import type { DiscAero, DiscSpec } from './types';

const DEG = Math.PI / 180;

interface Shape {
  mass: number;
  diameter: number;
  height: number;
  rimDepth: number;
}

function disc(name: string, shape: Shape, aero: Partial<DiscAero>): DiscSpec {
  return {
    name, ...shape,
    axialInertia: 0.165,
    transverseInertia: 0.0835,
    aero: {
      cl0: 0.15,
      clAlpha: 0.046 / DEG,
      cdMin: 0.071,
      alphaCdMin: -4 * DEG,
      cdAlpha2: 0.00076 / (DEG * DEG),
      cm0: -0.015,
      cmAlpha: 0.002 / DEG,
      cmq: -0.52,
      cnr: -0.00074,
      ...aero,
    },
  };
}

/**
 * Generiska discar. Puttern följer publicerade vindtunnelvärden. Midrange och driver är anpassade så att
 * flykten stämmer med vanliga längder för farten, se docs/physics.md.
 */
export const DISCS = {
  putter: disc('Putter', { mass: 0.174, diameter: 0.211, height: 0.02, rimDepth: 0.014 }, {}),
  midrange: disc('Midrange', { mass: 0.176, diameter: 0.217, height: 0.019, rimDepth: 0.013 }, {
    cl0: 0.14, clAlpha: 0.043 / DEG, cdMin: 0.057, cm0: -0.012, cmAlpha: 0.0022 / DEG, cdAlpha2: 0.00068 / (DEG * DEG),
  }),
  driver: disc('Driver', { mass: 0.173, diameter: 0.211, height: 0.016, rimDepth: 0.012 }, {
    cl0: 0.14, clAlpha: 0.041 / DEG, cdMin: 0.043, cm0: -0.0115, cmAlpha: 0.0024 / DEG, cdAlpha2: 0.0006 / (DEG * DEG),
  }),
} as const;

export type DiscKind = keyof typeof DISCS;
export const DISC_KINDS = Object.keys(DISCS) as DiscKind[];
