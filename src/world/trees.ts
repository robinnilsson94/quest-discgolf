import {
  BufferAttribute, Color, DoubleSide, DynamicDrawUsage, FrontSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter,
  Matrix4, Mesh, OrthographicCamera, Quaternion, Scene, ShaderMaterial, Vector3, Vector4, WebGLRenderTarget, type BufferGeometry, type Texture, type WebGLRenderer,
} from 'three';
import { COMMON, OUTPUT } from './common';
import type { ViewCone } from './view';
import { TREES, TREE_HEIGHT, type Tree } from './site';
import { LEAVES, uniforms } from './shading';

const VERTEX = /* glsl */ `
${COMMON}
attribute vec4 color;
attribute mat4 aMatrix;
attribute vec2 aKind; // palett, slump
varying vec2 vUv;
varying vec4 vC;
varying vec3 vN;
varying vec3 vPos;
varying vec2 vKind;
varying float vNear;
uniform float uNear;
uniform vec2 uEye;
void main() {
  vNear = clamp((uNear - distance(uEye, aMatrix[3].xz)) / 3.0, 0.0, 1.0);
  vUv = uv;
  vC = color;
  vKind = aKind;
  vec4 p = aMatrix * vec4(position, 1.0);
  float ph = aKind.y * 31.0 + color.b * LEAF * 6.28;
  float g = sin(uTime * 1.0 + ph) * 0.5 + sin(uTime * 2.6 + ph * 1.7 + position.y) * 0.35;
  p.xz += (uWind.xz * 0.045 + 0.03 * uWind.zx + 0.035) * g * color.g;
  vN = normalize(mat3(aMatrix) * normal);
  vPos = p.xyz;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

/** Ljus genom löv: de lyser upp när solen står bakom, och kronans inre är mörkt. */
const LEAF_LIGHT = /* glsl */ `
vec3 leafLight(vec3 albedo, vec3 n, vec3 view, float ao) {
  float nl = dot(n, uSunDir), sun = smoothstep(-0.45, 1.0, nl);
  float back = max(dot(view, uSunDir), 0.0);
  return albedo * (uSun * (sun * mix(0.10, 1.05, ao) + back * back * 0.55 * ao) + uSky * ao * (0.70 + 0.35 * n.y) + uBounce * 0.6 * ao);
}
`;

const LEAF_FRAGMENT = /* glsl */ `
${COMMON}
${LEAVES}
${LEAF_LIGHT}
uniform sampler2D map;
varying vec2 vUv;
varying vec4 vC;
varying vec3 vN;
varying vec3 vPos;
varying vec2 vKind;
varying float vNear;
void main() {
  vec4 t = texture2D(map, vUv);
  vec2 dx = dFdx(vUv) * vec2(2048.0, 2048.0), dy = dFdy(vUv) * vec2(2048.0, 2048.0);
  float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  float a = t.a * (1.0 + lod * 0.26);
#ifndef BAKE
  vec3 face = normalize(cross(dFdx(vPos), dFdy(vPos)));
  a *= smoothstep(0.06, 0.30, abs(dot(face, normalize(vPos - cameraPosition))));
#endif
  a = min((a - 0.42) / max(fwidth(a), 0.08) + 0.5, 1.0);
#ifndef BAKE
  a *= vNear;
#endif
  if (a < 0.1) discard;
  float twig = smoothstep(0.5, 0.8, t.b);
#ifdef BAKE
  // Data för bildkorten: ljushet, nyans, bark. Gånger täckningen, så att tom yta inte mörknar kanterna i mipkedjan.
  a = clamp(a, 0.0, 1.0);
  gl_FragColor = vec4(vec3(t.r * mix(0.30, 1.0, vC.r), clamp(t.g + (vC.b - 0.5) * 0.5, 0.0, 1.0), twig * 0.6) * a, a);
#else
  // Knippena i samma krona skiljer sig åt: ljusare och mörkare
  float hue = clamp(t.g + (vC.b - 0.5) * 0.55 + (vKind.y - 0.5) * 0.3 - (vC.r - 0.5) * 0.2, 0.0, 1.0);
  vec3 albedo = mix(leafColor(vKind.x, hue) * (0.10 + 1.05 * t.r) * (0.72 + 0.5 * vC.b), vec3(0.10, 0.075, 0.055), twig);
  vec3 c = leafLight(albedo, normalize(vN), normalize(vPos - cameraPosition), vC.r);
  gl_FragColor = vec4(worldFog(c, vPos - cameraPosition), clamp(a, 0.0, 1.0));
  ${OUTPUT}
#endif
}`;

const BARK_FRAGMENT = /* glsl */ `
${COMMON}
uniform sampler2D map;
varying vec2 vUv;
varying vec4 vC;
varying vec3 vN;
varying vec3 vPos;
varying vec2 vKind;
varying float vNear;
void main() {
#ifndef BAKE
  if (vNear < 0.5) discard;
#endif
  vec3 t = texture2D(map, vUv).rgb;
  float l = dot(t, vec3(0.3, 0.6, 0.1));
  // Ljusa stammar från björkens remsa, utan den kritvita nävern; annars gråbrun lönnbark
  float pale = step(0.66, vUv.x);
  t = mix(vec3(l) * vec3(1.15, 1.02, 0.88), vec3(l) * vec3(0.66, 0.60, 0.50) + 0.02, pale) * mix(1.0, 0.75, vC.b);
#ifdef BAKE
  gl_FragColor = vec4(clamp(dot(t, vec3(0.4)) * vC.r * 1.6, 0.0, 1.0), 0.5, 1.0, 1.0);
#else
  vec3 n = normalize(vN);
  float sun = smoothstep(-0.1, 0.95, dot(n, uSunDir));
  vec3 c = t * (uSun * sun * vC.r + (uSky * (0.62 + 0.25 * n.y) + uBounce * (0.6 - 0.4 * n.y)) * vC.r);
  gl_FragColor = vec4(worldFog(c, vPos - cameraPosition), 1.0);
  ${OUTPUT}
#endif
}`;

function materials(leaves: Texture, bark: Texture, bake: boolean): [ShaderMaterial, ShaderMaterial] {
  const extra: Record<string, string> = bake ? { BAKE: '' } : {};
  const leaf = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: LEAF_FRAGMENT, side: DoubleSide, defines: { LEAF: '1.0', ...extra }, uniforms: { ...uniforms, map: { value: leaves } } });
  leaf.alphaToCoverage = !bake;
  return [new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: BARK_FRAGMENT, side: FrontSide, defines: { LEAF: '0.0', ...extra }, uniforms: { ...uniforms, map: { value: bark } } }), leaf];
}

function instanced(base: BufferGeometry, matrix: InstancedBufferAttribute, kind: InstancedBufferAttribute): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  for (const k of ['position', 'normal', 'uv', 'color']) g.setAttribute(k, base.getAttribute(k));
  g.setIndex(base.getIndex());
  g.setAttribute('aMatrix', matrix);
  g.setAttribute('aKind', kind);
  return g;
}

/** Inom så många meter har banans träd riktig geometri, om det inte blir för många trianglar. */
const NEAR = 38;
/** Trianglar för nära träd hela varvet runt. Ungefär en tredjedel syns åt gången, i vart öga. */
export const TREE_BUDGET = { high: 330_000, low: 130_000 } as const;

const PARTS = ['trunk', 'leaf'] as const;
export type TreeGeometry = Map<string, BufferGeometry>;
const part = (g: TreeGeometry, name: string): BufferGeometry => {
  const found = g.get(name);
  if (!found) throw new Error(`Trädnät saknas: ${name}`);
  return found;
};

/** Varje trädsort i två vridningar: rutor om 256 x 512, åtta sorter per rad. Bredd = halva höjden. */
const COLS = 8, ROWS = 4, CW = 256, CH = 512;

/** Bildkortens atlas ritas av samma nät som de nära träden. Allt i ett anrop, se winter/trees.ts. */
export function renderImpostors(renderer: WebGLRenderer, geometries: TreeGeometry, leaves: Texture, bark: Texture): WebGLRenderTarget {
  const target = new WebGLRenderTarget(COLS * CW, ROWS * CH, { generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, samples: 4 });
  const mats = materials(leaves, bark, true), scene = new Scene(), camera = new OrthographicCamera(-0.25, 0.25, 1, 0, 0.1, 6), m = new Matrix4(), scale = new Matrix4();
  camera.position.set(0, 0, 3);
  camera.updateMatrixWorld();
  TREES.forEach((name, kind) => {
    for (let k = 0; k < 2; k++) {
      const s = 1 / cardHeight(kind);
      m.makeRotationY(0.6 + k * 1.9).premultiply(scale.makeScale(s, s, s));
      const matrix = new InstancedBufferAttribute(new Float32Array(m.toArray()), 16), data = new InstancedBufferAttribute(new Float32Array([0, 0.5]), 2);
      const cell = new Vector4((kind % COLS) * CW, (Math.floor(kind / COLS) * 2 + k) * CH, CW, CH);
      PARTS.forEach((p, i) => {
        const mesh = new Mesh(instanced(part(geometries, `${name}_${p}`), matrix, data), mats[i]);
        mesh.frustumCulled = false;
        mesh.onBeforeRender = () => renderer.state.viewport(cell);
        scene.add(mesh);
      });
    }
  });
  const old = renderer.getRenderTarget(), auto = renderer.autoClear;
  renderer.setRenderTarget(target);
  renderer.setClearColor(new Color(0), 0);
  renderer.clear();
  renderer.autoClear = false;
  renderer.render(scene, camera);
  for (const mesh of scene.children) (mesh as Mesh).geometry.dispose();
  renderer.setRenderTarget(old);
  renderer.setClearColor(0, 1);
  renderer.autoClear = auto;
  for (const x of mats) x.dispose();
  return target;
}
/** Kortets ruta är dubbelt så hög som bred; breda kronor kräver en högre ruta än trädet. */
const WIDE = [4.9, 4.9, 6.1, 5.3, 4.5, 4.2, 4.0, 3.3, 3.7, 3.1, 2.5, 4.8, 4.2, 4.5];
function cardHeight(kind: number): number { return Math.max(TREE_HEIGHT[kind]! * 1.06, WIDE[kind]! * 4.05); }

interface Species { trees: Tree[]; matrices: Float32Array; meshes: Mesh<InstancedBufferGeometry>[]; order: Uint16Array; away: Float32Array; matrix: InstancedBufferAttribute; kind: InstancedBufferAttribute }

/** Träd med riktig geometri. */
export class NearTrees {
  readonly group = new Group();
  private readonly species: Species[] = [];
  private readonly weights: number[];
  private readonly closest: [number, number][] = [];

  constructor(geometries: TreeGeometry, leaves: Texture, bark: Texture, private readonly trees: Tree[], private readonly budget: number) {
    this.weights = TREES.map((name) => PARTS.reduce((sum, p) => sum + part(geometries, `${name}_${p}`).getIndex()!.count / 3, 0));
    const mats = materials(leaves, bark, false), m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), p = new Vector3(), s = new Vector3();
    TREES.forEach((name, index) => {
      const own = trees.filter((t) => t.kind === index);
      if (!own.length) return;
      const matrices = new Float32Array(own.length * 16);
      own.forEach((t, i) => m.compose(p.set(t.x, t.y, t.z), q.setFromAxisAngle(up, t.rotation), s.setScalar(t.scale)).toArray(matrices, i * 16));
      const matrix = new InstancedBufferAttribute(new Float32Array(own.length * 16), 16), kind = new InstancedBufferAttribute(new Float32Array(own.length * 2), 2);
      matrix.setUsage(DynamicDrawUsage);
      kind.setUsage(DynamicDrawUsage);
      const meshes = PARTS.map((which, i) => {
        const mesh = new Mesh(instanced(part(geometries, `${name}_${which}`), matrix, kind), mats[i]);
        mesh.name = `träd ${name} ${which}`;
        mesh.frustumCulled = false;
        mesh.matrixAutoUpdate = false;
        mesh.renderOrder = i * 2;
        this.group.add(mesh);
        return mesh;
      });
      this.species.push({ trees: own, matrices, meshes, order: Uint16Array.from(own.keys()), away: new Float32Array(own.length), matrix, kind });
    });
  }

  /** Hur långt ut geometrin räcker härifrån. Beror bara på var man står, så att inget byts när man vrider huvudet. */
  private reach({ x, z }: { x: number; z: number }): number {
    const { closest } = this;
    closest.length = 0;
    for (const t of this.trees) {
      const d = (t.x - x) ** 2 + (t.z - z) ** 2;
      if (!t.deep && d < NEAR * NEAR) closest.push([d, this.weights[t.kind]!]);
    }
    closest.sort((a, b) => a[0] - b[0]);
    let sum = 0;
    for (const [d, w] of closest) if ((sum += w) > this.budget) return Math.max(9, Math.sqrt(d));
    return NEAR;
  }

  /** `all` tar med varje träd som `view` ser, även de längst in i skogen; används när skuggorna ritas. */
  update(view: Pick<ViewCone, 'x' | 'z' | 'sees'>, all = false): void {
    const near = all ? 0 : (uniforms.uNear.value = this.reach(view));
    for (const s of this.species) {
      const out = s.matrix.array as Float32Array, kind = s.kind.array as Float32Array;
      let n = 0, first = 0;
      nearestFirst(s.trees, s.order, s.away, view);
      for (const i of s.order) {
        const t = s.trees[i]!;
        if (!view.sees(t.x, t.z, 5) || (!all && (t.deep || s.away[i]! > near * near))) continue;
        for (let k = 0; k < 16; k++) out[n * 16 + k] = s.matrices[i * 16 + k]!;
        if (n === 0) first = i;
        kind[n * 2] = t.palette;
        kind[n * 2 + 1] = t.tint;
        n++;
      }
      s.matrix.needsUpdate = s.kind.needsUpdate = true;
      for (const mesh of s.meshes) {
        mesh.geometry.instanceCount = n;
        mesh.visible = n > 0;
        if (mesh.renderOrder >= 2) mesh.renderOrder = 2 + 1e-5 * s.away[first]!;
      }
    }
  }
}

/** Alla träd som bildkort. Banans träd döljs på nära håll, där de har riktig geometri. */
export function createCards(course: Tree[], far: Tree[], atlas: Texture): Mesh {
  const trees = [...course, ...far];
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aPlace', new InstancedBufferAttribute(new Float32Array(trees.flatMap((t) => [t.x, t.y - 0.1, t.z, cardHeight(t.kind) * t.scale * (Math.sin(t.rotation) < 0 ? -1 : 1)])), 4));
  g.setAttribute('aCard', new InstancedBufferAttribute(new Float32Array(trees.flatMap((t) => [(t.kind % COLS) / COLS, (Math.floor(t.kind / COLS) * 2 + (t.tint > 0.5 ? 1 : 0)) / ROWS, t.palette, (t.tint * 7) % 1])), 4));
  g.setAttribute('aCourse', new InstancedBufferAttribute(Float32Array.from(trees, (_, i) => (i < course.length && !trees[i]!.deep ? 1 : 0)), 1));
  g.instanceCount = trees.length;
  const material = new ShaderMaterial({
    side: DoubleSide, uniforms: { ...uniforms, map: { value: atlas } },
    vertexShader: /* glsl */ `
${COMMON}
attribute vec4 aPlace, aCard;
attribute float aCourse;
uniform vec2 uEye;
uniform float uNear;
varying float vShow;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vInfo;
void main() {
  float H = abs(aPlace.w);
  vec2 to = normalize(cameraPosition.xz - aPlace.xz), right = vec2(to.y, -to.x);
  // Kortet tonar in medan geometrin tonar ut, så att bytet inte syns som ett hopp
  vShow = aCourse > 0.5 ? 1.0 - clamp((uNear - 1.0 - distance(uEye, aPlace.xz)) / 3.0, 0.0, 1.0) : 1.0;
  if (vShow <= 0.0) H = 0.0;
  vec3 p = aPlace.xyz;
  p.xz += right * position.x * H * 0.5;
  p.y += position.y * H;
  p.xz += uWind.xz * 0.005 * H * position.y * position.y * sin(uTime * 0.9 + aCard.w * 40.0);
  vUv = aCard.xy + vec2(0.5 + position.x * sign(aPlace.w) * 0.99, position.y * 0.995) * vec2(${(1 / COLS).toFixed(4)}, ${(1 / ROWS).toFixed(4)});
  vN = normalize(vec3(to.x, 0.0, to.y) * 0.55 + vec3(right.x, 0.0, right.y) * position.x * 3.2 + vec3(0.0, 0.2 + 0.6 * position.y, 0.0));
  vPos = p;
  vInfo = vec3(aCard.z, aCard.w, position.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: /* glsl */ `
${COMMON}
${LEAVES}
${LEAF_LIGHT}
uniform sampler2D map;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vInfo;
varying float vShow;
void main() {
  if (vInfo.z > 0.965) discard; // på håll läcker rutan ovanför in här
  vec4 t = texture2D(map, vUv);
  vec2 dx = dFdx(vUv) * vec2(${(COLS * CW).toFixed(1)}, ${(ROWS * CH).toFixed(1)}), dy = dFdy(vUv) * vec2(${(COLS * CW).toFixed(1)}, ${(ROWS * CH).toFixed(1)});
  float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  float a = t.a * (1.0 + lod * 0.3);
  a = min((a - 0.42) / max(fwidth(a), 0.08) + 0.5, 1.0) * vShow;
  if (a < 0.1) discard;
  t.rgb /= max(t.a, 0.05);
  float hue = clamp(t.g + (vInfo.y - 0.5) * 0.5, 0.0, 1.0);
  vec3 albedo = mix(leafColor(vInfo.x, hue) * (0.06 + 1.45 * t.r), vec3(0.42, 0.37, 0.30) * t.r * 1.3, smoothstep(0.3, 0.8, t.b));
  float ao = clamp(t.r * 1.9, 0.12, 1.0) * mix(0.35, 1.0, smoothstep(0.0, 0.55, vInfo.z));
  vec3 c = leafLight(albedo, normalize(vN), normalize(vPos - cameraPosition), ao);
  gl_FragColor = vec4(worldFog(c, vPos - cameraPosition), clamp(a, 0.0, 1.0));
  ${OUTPUT}
}`,
  });
  material.alphaToCoverage = true;
  const mesh = new Mesh(g, material);
  mesh.name = 'skog';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 3;
  return mesh;
}

/** Närmast först: kronorna bakom döljs då av djuptestet innan deras pixlar räknas. Nästan sorterat sedan sist, så instickssortering räcker. */
function nearestFirst(trees: readonly { x: number; z: number }[], order: Uint16Array, away: Float32Array, view: { x: number; z: number }): void {
  for (let i = 0; i < trees.length; i++) away[i] = (trees[i]!.x - view.x) ** 2 + (trees[i]!.z - view.z) ** 2;
  for (let i = 1; i < order.length; i++) {
    const own = order[i]!;
    let k = i;
    for (; k > 0 && away[order[k - 1]!]! > away[own]!; k--) order[k] = order[k - 1]!;
    order[k] = own;
  }
}
