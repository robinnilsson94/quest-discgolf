import { BackSide, Mesh, ShaderMaterial, SphereGeometry, type Texture } from 'three';
import { COMMON, OUTPUT } from './common';
import { uniforms } from './shading';

/** Himmel med sommarmoln från en HDRI (övre halvklotet). Ritas sist, bakom allt. `probe` ger även skogsrand och mark för omgivningskartan. */
export function createSky(map: Texture, probe = false): Mesh {
  const material = new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms: { ...uniforms, map: { value: map } }, defines: probe ? { PROBE: '1' } : {},
    vertexShader: /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`,
    fragmentShader: /* glsl */ `
${COMMON}
uniform sampler2D map;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  // Bildens sol ligger vid u = 0.5947; vrid så att den hamnar i spelets solriktning.
  float az = atan(d.z, d.x) - atan(uSunDir.z, uSunDir.x);
  vec2 uv = vec2(az / 6.2831853 + 0.5947, max(asin(clamp(d.y, -1.0, 1.0)) / 1.5707963, 0.004));
  // Egna derivator, annars syns en skarv där atan slår om.
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= floor(dx.x + 0.5);
  dy.x -= floor(dy.x + 0.5);
  vec3 c = textureGrad(map, uv, dx, dy).rgb;
  // Bilden är exponerad för solen; lyft den till en klar sommarhimmel
  c = pow(c, vec3(1.45)) * 2.9 + vec3(0.03, 0.06, 0.13);
  float s = max(dot(d, uSunDir), 0.0);
  c *= mix(vec3(0.96, 1.0, 1.02), vec3(1.12, 1.0, 0.88), 0.35 + 0.55 * s * s);
  c = mix(c, mix(uFog, uFogSun, s * s * s * 0.6) * 1.12, exp(-max(d.y, 0.0) * 9.0) * 0.75);
#ifdef PROBE
  vec3 wood = mix(vec3(0.13, 0.19, 0.05), vec3(0.09, 0.14, 0.04), 0.5 + 0.5 * sin(atan(d.z, d.x) * 9.0)) * (0.5 + 0.7 * max(dot(normalize(vec3(d.x, 0.0, d.z)), -normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0));
  c = mix(c, wood, smoothstep(0.26, 0.18, d.y + 0.03 * sin(atan(d.z, d.x) * 23.0)));
  c = mix(c, vec3(0.20, 0.27, 0.08), smoothstep(0.0, 0.06, -d.y));
#endif
  gl_FragColor = vec4(c, 1.0);
  ${OUTPUT}
}`,
  });
  const mesh = new Mesh(new SphereGeometry(1, 32, probe ? 16 : 10, 0, Math.PI * 2, 0, Math.PI * (probe ? 1 : 0.55)), material);
  mesh.name = 'himmel';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3.5;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
