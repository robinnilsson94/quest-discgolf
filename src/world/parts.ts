import { BoxGeometry, BufferAttribute, MeshLambertMaterial, type BufferGeometry, type Texture } from 'three';
import { COMMON } from './common';
import { uniforms } from './shading';

export type Rgb = readonly [number, number, number];

export function paint(g: BufferGeometry, c: Rgb): BufferGeometry {
  const n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set(c, i * 3);
  g.setAttribute('color', new BufferAttribute(a, 3));
  return g;
}
let seed = 0;
export function box(w: number, h: number, d: number, x: number, y: number, z: number, c: Rgb, rx = 0, rz = 0): BufferGeometry {
  const g = new BoxGeometry(w, h, d), p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  const long = [w, h, d].indexOf(Math.max(w, h, d));
  seed += 0.37;
  for (let i = 0; i < p.count; i++) {
    const v = [p.getX(i), p.getY(i), p.getZ(i)], na = [n.getX(i), n.getY(i), n.getZ(i)].map(Math.abs);
    const other = [0, 1, 2].find((k) => k !== long && na[k]! < 0.5) ?? 0;
    uv.setXY(i, v[other]! / 1.4 + seed, v[long]! / 1.4 + seed * 1.7);
  }
  return paint(g.rotateX(rx).rotateZ(rz).translate(x, y, z), c);
}

/** Lambert med samma himmelsljus och dis som marken. */
export function sceneryMaterial(map: Texture): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ map, vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vWorldN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;\nvWorldN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld;\nvarying vec3 vWorldN;\n${COMMON}`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
vec3 wn = normalize(vWorldN);
reflectedLight.indirectDiffuse = diffuseColor.rgb * (uSky * (0.72 + 0.28 * wn.y) + uBounce * (0.55 - 0.45 * wn.y));`)
      .replace('#include <fog_fragment>', '')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = worldFog(gl_FragColor.rgb, vWorld - cameraPosition);\n#include <tonemapping_fragment>');
  };
  return material;
}
