import { Color, FogExp2, Vector2, Vector3, Vector4, type IUniform, type Texture } from 'three';
import { shadowCaster } from './castShadows';

/** Mot solen: eftermiddag från sydväst, så att klubbhusets framsida får ljus. */
const el = (46 * Math.PI) / 180, side = Math.hypot(0.80, 0.60);
export const SUN: readonly [number, number, number] = [(-0.80 / side) * Math.cos(el), Math.sin(el), (0.60 / side) * Math.cos(el)];
/** Sidan på markens brusruta, meter. Den upprepas speglad. */
export const TONE_SIZE = 160;

/** Uniformer som alla världens material delar (samma objekt, så att de uppdateras på ett ställe). */
export const uniforms = {
  uTime: { value: 0 },
  uWind: { value: new Vector3() },
  uSunDir: { value: new Vector3(...SUN) },
  uSun: { value: new Color(3.1, 2.72, 2.12) },
  uSky: { value: new Color(0.40, 0.50, 0.68) },
  uBounce: { value: new Color(0.15, 0.20, 0.08) },
  uFog: { value: new Color(0.52, 0.62, 0.76) },
  uFogSun: { value: new Color(0.95, 0.84, 0.66) },
  uFogDensity: { value: 0.0024 },
  uLight: { value: null as Texture | null },
  uFarLight: { value: null as Texture | null },
  /** Skuggkartornas rutor: mitt och 1/sidan. */
  uShade: { value: new Vector3() },
  uFarShade: { value: new Vector3() },
  /** Banans fält (skog, stig, löv, klippt) och var i världen de ligger: hörn och 1/storlek. */
  uFields: { value: null as Texture | null },
  uFieldAt: { value: new Vector4() },
  /** Var skogsklädda höjder börjar vid horisonten, se ground.ts. */
  uRidge: { value: new Vector4() },
  /** Träd närmare än så här har riktig geometri. */
  uNear: { value: 38 },
  /** Den aktiva korgens fot. */
  uBasketAt: { value: new Vector3() },
  /** Betraktaren i markplanet, för bytet mellan träd och bildkort. */
  uEye: { value: new Vector2() },
  uBasketShadow: { value: null as Texture | null },
} satisfies Record<string, IUniform>;

export const createFog = (): FogExp2 => new FogExp2(uniforms.uFog.value.clone(), uniforms.uFogDensity.value);

export const { castScenery, castBasket, SUN_VISIBILITY } = shadowCaster({ sun: SUN, basket: { back: 0.4, length: 3.3, half: 0.45 } });

/** Läser banans fält: x = meter in i skogen, y = meter till stigen, z = löv på marken, w = meter till klippt yta. */
export const FIELDS = /* glsl */ `
uniform sampler2D uFields;
uniform vec4 uFieldAt;
vec4 fields(vec2 p) {
  vec4 f = texture2D(uFields, (p - uFieldAt.xy) * uFieldAt.zw);
  return vec4((f.r - 0.5) * 16.0, (f.g - 0.5) * 8.0, f.b, (f.a - 0.5) * 8.0);
}
`;

/** Lövens färg: h = lövets nyans (0..1) i trädets palett p. Samma för kronor, bildkort och avlägsna skogar. */
export const LEAVES = /* glsl */ `
vec3 leafColor(float p, float h) {
  vec3 a, b, c;
  if (p < 0.5) { a = vec3(0.026, 0.060, 0.012); b = vec3(0.052, 0.104, 0.020); c = vec3(0.105, 0.165, 0.034); }      // lönn
  else if (p < 1.5) { a = vec3(0.040, 0.068, 0.014); b = vec3(0.080, 0.118, 0.024); c = vec3(0.150, 0.180, 0.042); } // ek
  else if (p < 2.5) { a = vec3(0.066, 0.104, 0.022); b = vec3(0.125, 0.172, 0.038); c = vec3(0.215, 0.250, 0.064); } // björk
  else if (p < 3.5) { a = vec3(0.052, 0.098, 0.014); b = vec3(0.108, 0.172, 0.026); c = vec3(0.190, 0.250, 0.044); } // lind
  else if (p > 5.5) { a = vec3(0.030, 0.050, 0.020); b = vec3(0.066, 0.092, 0.036); c = vec3(0.120, 0.146, 0.062); } // tall
  else if (p > 4.5) { a = vec3(0.016, 0.032, 0.012); b = vec3(0.038, 0.062, 0.021); c = vec3(0.078, 0.108, 0.036); } // gran
  else { a = vec3(0.056, 0.074, 0.026); b = vec3(0.096, 0.114, 0.040); c = vec3(0.165, 0.172, 0.062); }              // sälg
  return h < 0.5 ? mix(a, b, h * 2.0) : mix(b, c, h * 2.0 - 1.0);
}
`;
