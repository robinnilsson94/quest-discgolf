import {
  DirectionalLight, LinearMipmapLinearFilter, Mesh, NoColorSpace, PerspectiveCamera, PMREMGenerator, RepeatWrapping, Scene, SRGBColorSpace, TextureLoader, Vector3,
  type BufferGeometry, type Camera, type ShaderMaterial, type Texture, type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_BASKET } from '../physics/basketShapes';
import type { Tree as Obstacle } from '../physics/types';
import { createFurniture } from './course';
import { Lawn, bakeTone, createGround } from './ground';
import type { Hole } from './holes';
import { createHouse } from './house';
import { HOUSE, courseTrees, farTrees, groundHeight, obstacles } from './layout';
import { offscreen } from './offscreen';
import { castBasket, castScenery, createFog, SUN, uniforms } from './shading';
import { bakeCirrus, createSky } from './sky';
import { NearTrees, createCards, renderImpostors } from './trees';
import { ViewCone } from './view';

export { heading, TEE } from './course';
export { HOLES, RANGE, RANGE_MARKS, type Hole, type Spot } from './holes';
export { groundHeight } from './layout';

export type WorldQuality = 'high' | 'low';

export interface World {
  scene: Scene;
  sun: DirectionalLight;
  sunDirection: readonly [number, number, number];
  /** Det som discen kan träffa: träd, buskar och klubbhuset. */
  obstacles: Obstacle[];
  /** Korgen på det här hålet får full detalj och skarp skugga. */
  setActive(hole: Hole): void;
  update(time: number, wind: Vector3, camera: Camera): void;
}

const base = import.meta.env.BASE_URL;

/** Klubbhuset som en rad stolpar, så att fysiken bara behöver känna till en sorts hinder. */
function houseObstacles(): Obstacle[] {
  const c = Math.cos(HOUSE.rotation), s = Math.sin(HOUSE.rotation), y = groundHeight(HOUSE.x, HOUSE.z);
  const at = (x: number, z: number, r: number): Obstacle => ({
    x: HOUSE.x + x * c + z * s, y, z: HOUSE.z - x * s + z * c, trunkRadius: r, trunkHeight: 5, crownRadius: 0, crownBottom: 0, crownTop: 0, density: 0,
  });
  const out = [at(4, -4, 3.8), at(7.6, -4, 3.8), at(11.2, -4, 3.8)];
  for (let x = 0.8; x < HOUSE.width; x += 1.2) out.push(at(x, x > 5.9 ? 0.05 : -0.8, 0.8));
  return out;
}

/** Banan: nio hål i ett sommargrönt parklandskap med klubbhus, och en äng för kastträning. */
export async function createWorld(renderer: WebGLRenderer, quality: WorldQuality): Promise<World> {
  const high = quality === 'high';
  const texture = async (name: string, o: { srgb?: boolean; repeat?: boolean; flipY?: boolean; anisotropy?: number } = {}): Promise<Texture> => {
    const t = await new TextureLoader().loadAsync(`${base}textures/${name}.webp`);
    t.colorSpace = o.srgb === false ? NoColorSpace : SRGBColorSpace;
    if (o.repeat) t.wrapS = t.wrapT = RepeatWrapping;
    t.flipY = o.flipY ?? true;
    t.anisotropy = high ? o.anisotropy ?? 1 : 1;
    t.minFilter = LinearMipmapLinearFilter;
    return t;
  };
  const [grass, grassNormal, gravel, litter, leaves, bark, wood, treeFile] = await Promise.all([
    texture('world-grass', { repeat: true, anisotropy: 4 }),
    texture('world-grass-n', { srgb: false, repeat: true }),
    texture('world-path', { repeat: true, anisotropy: 4 }),
    texture('autumn-litter', { srgb: false, repeat: true, anisotropy: 4 }),
    texture('autumn-leaves', { srgb: false, flipY: false, anisotropy: 2 }),
    texture('world-bark', { repeat: true, flipY: false }),
    texture('world-wood', { repeat: true, anisotropy: 2 }),
    new GLTFLoader().loadAsync(`${base}models/autumn-trees.glb`),
  ]);
  const geometries = new Map<string, BufferGeometry>();
  treeFile.scene.traverse((o) => { if (o instanceof Mesh) geometries.set(o.name, o.geometry as BufferGeometry); });

  const near = courseTrees(), tone = bakeTone(renderer, high ? 2048 : 1024, near), cirrus = bakeCirrus(renderer), atlas = offscreen(renderer, () => renderImpostors(renderer, geometries, leaves, bark));
  const trees = new NearTrees(geometries, leaves, bark, near), cards = createCards(near, farTrees(high ? 900 : 520), atlas.texture);
  const house = createHouse(renderer, wood, quality), lawn = new Lawn(quality, tone.texture), furniture = createFurniture(wood, grass);

  // Landskapets skuggor ritas en gång här; allt som kastar dem står stilla.
  trees.update({ sees: () => true, x: 0, z: 0 }, true);
  const shade = castScenery(renderer, trees.group, leaves, [house.mesh.geometry as BufferGeometry, ...furniture.solids], high ? 4096 : 2048);
  const basket = castBasket(renderer, FIXED_BASKET);
  uniforms.uLight.value = shade.texture;
  uniforms.uBasketShadow.value = basket.texture;

  const scene = new Scene();
  scene.fog = createFog();
  const sun = new DirectionalLight();
  sun.color.copy(uniforms.uSun.value).multiplyScalar(1 / uniforms.uSun.value.r);
  sun.intensity = uniforms.uSun.value.r * Math.PI;
  sun.position.set(...SUN).multiplyScalar(20);
  scene.add(sun, sun.target, createGround({ grass, grassNormal, gravel, litter, tone: tone.texture }, quality), createSky(cirrus.texture), house.mesh, trees.group, cards, ...furniture.meshes, ...lawn.meshes);

  const probeScene = new Scene(), dome = createSky(cirrus.texture, true), pmrem = new PMREMGenerator(renderer);
  probeScene.add(dome);
  scene.environment = offscreen(renderer, () => pmrem.fromScene(probeScene, 0, 0.1, 10)).texture;
  pmrem.dispose();
  dome.geometry.dispose();
  (dome.material as ShaderMaterial).dispose();

  const view = new ViewCone();
  const update = (time: number, wind: Vector3, camera: Camera): void => {
    uniforms.uTime.value = time % 3600;
    uniforms.uWind.value.copy(wind);
    const eye = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    if (!renderer.xr.isPresenting) camera.updateMatrixWorld();
    if (!view.update(eye)) return;
    uniforms.uEye.value.set(view.x, view.z);
    trees.update(view);
    lawn.update(view);
  };

  for (const t of [tone.texture, cirrus.texture, atlas.texture, shade.texture, basket.texture, grass, grassNormal, gravel, litter, leaves, bark, wood]) renderer.initTexture(t);
  const probe = new PerspectiveCamera(90, 1, 0.1, 600);
  probe.position.set(0, 1.65, 5);
  update(0, new Vector3(), probe);
  await renderer.compileAsync(scene, probe);

  return {
    scene, sun, sunDirection: SUN, update, obstacles: [...obstacles(near), ...houseObstacles()],
    setActive: (hole) => {
      const { x, z } = hole.basket;
      uniforms.uBasketAt.value.set(x, groundHeight(x, z), z);
      furniture.setActive(hole);
    },
  };
}
