/** GLSL som alla världens material delar. Uniformerna finns i shading.ts. */
export const COMMON = /* glsl */ `
uniform float uTime;
uniform vec3 uWind;
uniform vec3 uSunDir;
uniform vec3 uSun;
uniform vec3 uSky;
uniform vec3 uBounce;
uniform vec3 uFog;
uniform vec3 uFogSun;
uniform float uFogDensity;
uniform sampler2D uLight;
uniform sampler2D uBasketShadow;

vec3 worldFog(vec3 c, vec3 fromCamera) {
  float d2 = dot(fromCamera, fromCamera);
  float f = 1.0 - exp(-d2 * uFogDensity * uFogDensity);
  float s = max(dot(fromCamera, uSunDir) * inversesqrt(max(d2, 1e-4)), 0.0);
  return mix(c, mix(uFog, uFogSun, s * s * s * 0.6), f);
}
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float valueNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
// Svaga klippränder på greenen
float mowStripe(vec2 p) {
  float s = sin(dot(p, vec2(0.94, 0.34)) * 2.6);
  return 1.0 + 0.045 * clamp(s * 3.0, -1.0, 1.0);
}
`;

export const OUTPUT = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;
