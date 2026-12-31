import {
  DirectionalLight, LinearMipmapLinearFilter, Mesh, NoColorSpace, PerspectiveCamera, PMREMGenerator, RepeatWrapping, Scene, SRGBColorSpace, TextureLoader, Vector3,
  type BufferGeometry, type Camera, type MeshLambertMaterial, type ShaderMaterial, type Texture, type WebGLRenderer, type WebGLRenderTarget,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_BASKET } from '../physics/basketShapes';
import type { Tree as Obstacle } from '../physics/types';
import type { ShadowArea } from './castShadows';
import { createFurniture } from './course';
import { Ground, Lawn, bakeTone, fieldTexture, groundMaterial } from './ground';
import { createHouse } from './house';
import { JARVA } from './jarva';
import { offscreen } from './offscreen';
import { PAR3 } from './par3';
import { castBasket, castScenery, createFog, SUN, uniforms } from './shading';
import { FIRST_CONIFER, obstacles, Site, TREES, type CourseId, type Hole } from './site';
import { createSky } from './sky';
import { NearTrees, TREE_BUDGET, createCards, renderImpostors, type TreeGeometry } from './trees';
import { createUndergrowth } from './undergrowth';
import { ViewCone } from './view';

export { TEE } from './course';
export { heading, type CourseId, type Hole, type Spot } from './site';

export type WorldQuality = 'high' | 'low';

/** Banorna i menyns ordning. */
export const COURSES = [PAR3, JARVA] as const;
export const courseSpec = (id: CourseId) => COURSES.find((c) => c.id === id)!;

export interface World {
  id: CourseId;
  scene: Scene;
  holes: readonly Hole[];
  /** Träningsängen, om banan har en. */
  range: Hole | null;
  sunDirection: readonly [number, number, number];
  /** Det som discen kan träffa: träd, buskar och klubbhuset. */
  obstacles: Obstacle[];
  height(x: number, z: number): number;
  /** Meter in i skogen, negativt ute på banan. */
  forest(x: number, z: number): number;
  /** Korgen på det här hålet får full detalj, och landskapets skuggor ritas skarpt runt hålet. */
  setActive(hole: Hole): void;
  update(time: number, wind: Vector3, camera: Camera): void;
}

interface Assets {
  grass: Texture;
  wood: Texture;
  leaves: Texture;
  bark: Texture;
  under: Texture;
  sky: Texture;
  environment: Texture;
  impostors: Texture;
  tone: Texture;
  ground: MeshLambertMaterial;
  trees: TreeGeometry;
}

const base = import.meta.env.BASE_URL;

/** Klubbhuset som en rad stolpar, så att fysiken bara behöver känna till en sorts hinder. */
function houseObstacles(site: Site): Obstacle[] {
  const { x, z } = site.spec.house, y = site.height(x, z);
  const at = (u: number, v: number, r: number): Obstacle => ({ ...site.fromHouse(u, v), y, trunkRadius: r, trunkHeight: 5, crownRadius: 0, crownBottom: 0, crownTop: 0, density: 0 });
  const out = [at(4, -4, 3.8), at(7.6, -4, 3.8), at(11.2, -4, 3.8)];
  for (let u = 0.8; u < 15.2; u += 1.2) out.push(at(u, u > 5.9 ? 0.05 : -0.8, 0.8));
  return out;
}

/** Laddar banorna när de behövs. Texturer och trädmodeller delas, och en bana som laddats en gång finns kvar. */
export class Worlds {
  private readonly made = new Map<CourseId, World>();

  private constructor(private readonly renderer: WebGLRenderer, private readonly quality: WorldQuality, private readonly assets: Assets) {}

  static async load(renderer: WebGLRenderer, quality: WorldQuality): Promise<Worlds> {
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
    const model = (name: string) => new GLTFLoader().loadAsync(`${base}models/${name}.glb`);
    const [grass, grassNormal, gravel, litter, forest, leaves, bark, wood, under, sky, ...files] = await Promise.all([
      texture('world-grass', { repeat: true, anisotropy: 4 }),
      texture('world-grass-n', { srgb: false, repeat: true }),
      texture('world-path', { repeat: true, anisotropy: 4 }),
      texture('autumn-litter', { srgb: false, repeat: true, anisotropy: 4 }),
      texture('world-forest', { repeat: true, anisotropy: 2 }),
      texture('leaves', { srgb: false, flipY: false, anisotropy: 2 }),
      texture('world-bark', { repeat: true, flipY: false }),
      texture('world-wood', { repeat: true, anisotropy: 2 }),
      texture('world-under', { anisotropy: 2 }),
      texture('world-sky'),
      model('autumn-trees'), model('conifers'),
    ]);
    sky.wrapS = RepeatWrapping;
    const trees: TreeGeometry = new Map();
    for (const { scene } of files) scene.traverse((o) => { if (o instanceof Mesh) trees.set(o.name, o.geometry as BufferGeometry); });
    // Lövkartan är två kartor under varandra: lövträden överst, barrträden i resten.
    TREES.forEach((name, i) => {
      const uv = trees.get(`${name}_leaf`)!.getAttribute('uv');
      for (let k = 0; k < uv.count; k++) uv.setY(k, i < FIRST_CONIFER ? uv.getY(k) * 0.25 : 0.25 + uv.getY(k));
    });
    const tone = bakeTone(renderer, 1024).texture, impostors = offscreen(renderer, () => renderImpostors(renderer, trees, leaves, bark)).texture;
    uniforms.uBasketShadow.value = castBasket(renderer, FIXED_BASKET).texture;

    const probeScene = new Scene(), dome = createSky(sky, true), pmrem = new PMREMGenerator(renderer);
    probeScene.add(dome);
    const environment = offscreen(renderer, () => pmrem.fromScene(probeScene, 0, 0.1, 10)).texture;
    pmrem.dispose();
    dome.geometry.dispose();
    (dome.material as ShaderMaterial).dispose();

    for (const t of [tone, impostors, grass, grassNormal, gravel, litter, forest, leaves, bark, wood, under, sky, uniforms.uBasketShadow.value]) renderer.initTexture(t);
    const ground = groundMaterial({ grass, grassNormal, gravel, litter, forest, tone }, quality);
    return new Worlds(renderer, quality, { grass, wood, leaves, bark, under, sky, environment, impostors, tone, ground, trees });
  }

  /** Banan, färdig att visa. Tar någon sekund första gången. */
  async get(id: CourseId): Promise<World> {
    const old = this.made.get(id);
    if (old) return old;
    const world = this.create(new Site(courseSpec(id)));
    this.made.set(id, world);
    // Kompilera allt här, så att första bilden inte hackar.
    const probe = new PerspectiveCamera(90, 1, 0.1, 600), { tee } = world.holes[0]!;
    probe.position.set(tee.x, world.height(tee.x, tee.z) + 1.65, tee.z);
    world.setActive(world.holes[0]!);
    world.update(0, new Vector3(), probe);
    await this.renderer.compileAsync(world.scene, probe);
    return world;
  }

  private create(site: Site): World {
    const { renderer, quality, assets: a } = this, { spec } = site, high = quality === 'high', { grid } = spec;
    const near = spec.trees(site), fields = fieldTexture(site, near);
    const trees = new NearTrees(a.trees, a.leaves, a.bark, near, TREE_BUDGET[quality]), cards = createCards(near, spec.farTrees(site, high ? 900 : 520), a.impostors);
    const house = createHouse(renderer, site, a.wood, quality), lawn = new Lawn(site, quality, a.tone), furniture = createFurniture(site, a.wood, a.grass), ground = new Ground(site, a.ground);
    const scene = new Scene();
    scene.fog = createFog();
    scene.environment = a.environment;
    const sun = new DirectionalLight();
    sun.color.copy(uniforms.uSun.value).multiplyScalar(1 / uniforms.uSun.value.r);
    sun.intensity = uniforms.uSun.value.r * Math.PI;
    sun.position.set(...SUN).multiplyScalar(20);
    scene.add(sun, sun.target, ground.group, createSky(a.sky), house.mesh, trees.group, cards, createUndergrowth(site, a.under, high ? 1500 : 500), ...furniture.meshes, ...lawn.meshes);

    // Landskapets skuggor ritas en gång per hål; allt som kastar dem står stilla.
    const cast = ({ x, z, half }: ShadowArea, size: number): WebGLRenderTarget => {
      const reach = half + 14;
      trees.update({ sees: (tx, tz) => Math.abs(tx - x) < reach && Math.abs(tz - z) < reach, x, z }, true);
      // Skuggorna faller på planet y = 0, så rutan flyttas efter markens höjd.
      const y = site.height(x, z);
      return castScenery(renderer, trees.group, a.leaves, [house.mesh.geometry as BufferGeometry, ...furniture.solids], size, { x: x - (SUN[0] / SUN[1]) * y, z: z - (SUN[2] / SUN[1]) * y, half });
    };
    const place = ({ x, z, half }: ShadowArea, out: Vector3): void => {
      const y = site.height(x, z);
      out.set(x - (SUN[0] / SUN[1]) * y, z - (SUN[2] / SUN[1]) * y, 0.5 / half);
    };
    const wide: ShadowArea = { x: grid.x0 + (grid.nx * grid.step) / 2, z: grid.z0 + (grid.nz * grid.step) / 2, half: (Math.max(grid.nx, grid.nz) * grid.step) / 2 + 15 };
    const farShade = cast(wide, high ? 2048 : 1024), view = new ViewCone();
    let shade: WebGLRenderTarget | null = null, last = '';

    return {
      id: spec.id, scene, holes: spec.holes, range: spec.range, sunDirection: SUN, height: site.height, forest: site.forest,
      obstacles: [...obstacles(near), ...houseObstacles(site)],
      setActive: (hole) => {
        const { x, z } = hole.basket, area = spec.shadow(hole), key = `${area.x},${area.z}`;
        if (key !== last) {
          last = key;
          shade?.dispose();
          shade = cast(area, high ? 4096 : 2048);
          view.reset();
        }
        uniforms.uFields.value = fields;
        uniforms.uFieldAt.value.set(grid.x0 - grid.step / 2, grid.z0 - grid.step / 2, 1 / ((grid.nx + 1) * grid.step), 1 / ((grid.nz + 1) * grid.step));
        uniforms.uRidge.value.set(...spec.ridge);
        uniforms.uFarLight.value = farShade.texture;
        uniforms.uLight.value = shade!.texture;
        place(area, uniforms.uShade.value);
        place(wide, uniforms.uFarShade.value);
        uniforms.uBasketAt.value.set(x, site.height(x, z), z);
        furniture.setActive(hole);
      },
      update: (time, wind, camera) => {
        uniforms.uTime.value = time % 3600;
        uniforms.uWind.value.copy(wind);
        const eye = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
        if (!renderer.xr.isPresenting) camera.updateMatrixWorld();
        if (!view.update(eye)) return;
        uniforms.uEye.value.set(view.x, view.z);
        trees.update(view);
        lawn.update(view);
        ground.update(view);
      },
    };
  }
}
