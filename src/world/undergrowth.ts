import { BufferAttribute, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, type Texture } from 'three';
import { COMMON, OUTPUT } from './common';
import { SUN_VISIBILITY, uniforms } from './shading';
import { random, type Site } from './site';

/** Så långt syns snåren, meter. */
const REACH = 62;

/** Ormbunkar, sly, nässlor och småplantor i skogsbrynen: två korsade bilder per planta. */
export function createUndergrowth(site: Site, map: Texture, count: number): Mesh {
  const rnd = random(606), place: number[] = [], look: number[] = [], { x0, z0, step, nx, nz } = site.spec.grid;
  for (let i = 0; i < count * 60 && place.length < count * 4; i++) {
    const x = x0 + rnd() * nx * step, z = z0 + rnd() * nz * step, depth = site.forest(x, z), k = rnd();
    if (depth < -1.6 || depth > 5.5 || site.path(x, z) < 0.8 || site.mown(x, z) < 0.6 || site.inHouse(x, z, 0)) continue;
    if (site.all.some((h) => Math.hypot(x - h.tee.x, z - h.tee.z) < 4)) continue;
    const kind = k < 0.36 ? 0 : k < 0.62 ? 1 : k < 0.84 ? 2 : 3, size = [0.8, 1.1, 1.05, 1.7][kind]! * (0.7 + 0.6 * rnd());
    place.push(x, site.height(x, z) - 0.05, z, size);
    look.push(kind, rnd() * 3.14, rnd());
  }
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  [0, 1].forEach((q) => {
    const c = Math.cos(q * 1.57), s = Math.sin(q * 1.57);
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) { position.push((u - 0.5) * c, v, (u - 0.5) * s); uv.push(u, v); }
    index.push(...[0, 1, 2, 0, 2, 3].map((k) => k + q * 4));
  });
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.setAttribute('aPlace', new InstancedBufferAttribute(new Float32Array(place), 4));
  g.setAttribute('aLook', new InstancedBufferAttribute(new Float32Array(look), 3));
  g.instanceCount = place.length / 4;
  const material = new ShaderMaterial({
    side: DoubleSide, uniforms: { ...uniforms, map: { value: map } },
    vertexShader: /* glsl */ `
${COMMON}
${SUN_VISIBILITY}
attribute vec4 aPlace;
attribute vec3 aLook; // sort, vridning, slump
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vLight;
void main() {
  float d = distance(cameraPosition.xz, aPlace.xz), size = aPlace.w * (1.0 - smoothstep(${(REACH - 14).toFixed(1)}, ${REACH.toFixed(1)}, d));
  float c = cos(aLook.y), s = sin(aLook.y);
  vec3 p = position * size;
  p = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
  p.xz += (uWind.xz * 0.02 + 0.012) * sin(uTime * 1.7 + aLook.z * 40.0) * position.y * position.y * size;
  vPos = p + aPlace.xyz;
  vUv = vec2((uv.x + aLook.x) * 0.25, uv.y);
  float back = max(dot(normalize(vPos - cameraPosition), uSunDir), 0.0);
  float ao = mix(0.35, 1.0, uv.y);
  vLight = (uSun * mix(0.18, 0.62 + 0.5 * back * back, sunVisible(aPlace.xyz)) + uSky * 0.95 + uBounce * 0.5) * ao * (0.8 + 0.4 * aLook.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
}`,
    fragmentShader: /* glsl */ `
${COMMON}
uniform sampler2D map;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vLight;
void main() {
  vec4 t = texture2D(map, vUv);
  vec2 dx = dFdx(vUv) * vec2(2048.0, 512.0), dy = dFdy(vUv) * vec2(2048.0, 512.0);
  float a = t.a * (1.0 + max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy)))) * 0.25);
  a = (a - 0.42) / max(fwidth(a), 0.08) + 0.5;
  if (a < 0.1) discard;
  gl_FragColor = vec4(worldFog(t.rgb * vLight, vPos - cameraPosition), clamp(a, 0.0, 1.0));
  ${OUTPUT}
}`,
  });
  material.alphaToCoverage = true;
  const mesh = new Mesh(g, material);
  mesh.name = 'undervegetation';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 2.8;
  return mesh;
}
