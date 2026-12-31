import { ACESFilmicToneMapping, Group, PerspectiveCamera, WebGLRenderer } from 'three';
import { GameAudio } from './audio';
import { BasketView, DiscView } from './basket';
import { Game } from './game/game';
import { Hands } from './game/hands';
import { setupMouse } from './game/mouse';
import { loadSettings } from './game/settings';
import { loadFonts } from './game/panel';
import { PlayerHand } from './human';
import { browserStorage, Sharpness } from './sharpness';
import { Worlds, type WorldQuality } from './world';
import { setupSession } from './xrSession';

const status = document.querySelector<HTMLParagraphElement>('#status')!;

async function start(): Promise<void> {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor'); // y = 0 är ditt riktiga golv
  const sharpness = new Sharpness(renderer.xr, browserStorage());
  document.body.prepend(renderer.domElement);

  const camera = new PerspectiveCamera(60, 1, 0.05, 700);
  // Kamerans läge gäller bara på webbsidan. I headsetet styr huvudet.
  const resetCamera = (): void => {
    camera.fov = 60;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.position.set(0, 1.65, 0);
    camera.rotation.set(-0.04, 0, 0);
    camera.scale.setScalar(1);
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  resetCamera();
  const rig = new Group();
  rig.add(camera);

  await loadFonts(); // skyltarna ritas med spelets typsnitt
  const [worlds, basket, discs, left, right] = await Promise.all([
    Worlds.load(renderer, chooseQuality()), BasketView.load(), DiscView.load(), PlayerHand.load('left'), PlayerHand.load('right'),
  ]);
  const world = await worlds.get(loadSettings().course);
  const audio = new GameAudio(), hands = new Hands(renderer, rig, left, right);
  const game = new Game({
    renderer, camera, rig, hands, basket, discs, audio, worlds, world,
    onQuit: () => void renderer.xr.getSession()?.end().catch(showError),
  });
  const wake = (): void => {
    void audio.unlock();
    audio.ambience(true);
  };
  const session = setupSession(renderer, {
    onClick: wake,
    onStart: (s) => {
      sharpness.begin(s);
      game.sessionChanged(true);
    },
    onEnd: () => {
      resetCamera();
      game.sessionChanged(false);
    },
  });
  setupMouse(renderer.domElement, game, () => !renderer.xr.isPresenting);
  renderer.domElement.addEventListener('pointerdown', wake, { once: true });
  window.addEventListener('resize', () => {
    if (!renderer.xr.isPresenting) resetCamera();
  });
  // Kompilera allt i förväg så att första kastet inte hackar.
  await renderer.compileAsync(game.world.scene, camera);
  if (import.meta.env.DEV) Object.assign(window, { game, renderer, camera, rig, worlds });

  let last = 0, frames = 0, since = 0;
  renderer.setAnimationLoop((milliseconds) => {
    const time = milliseconds / 1000, dt = last ? Math.min(0.1, Math.max(0, time - last)) : 0;
    last = time;
    if (renderer.xr.isPresenting) sharpness.apply();
    game.update(time, dt);
    renderer.render(game.world.scene, camera);
    frames++;
    if (time - since < 1) return;
    const fps = Math.round(frames / (time - since));
    if (renderer.xr.isPresenting) {
      game.setFps(fps);
      sharpness.measured(fps);
    }
    frames = 0;
    since = time;
  });
  session.setReady();
}

/** Quest 2 får lägre detalj. Kan styras med ?q=low eller ?q=high. */
function chooseQuality(): WorldQuality {
  const wanted = new URLSearchParams(location.search).get('q');
  if (wanted === 'low' || wanted === 'high') return wanted;
  return /Quest 2/.test(navigator.userAgent) ? 'low' : 'high';
}

function showError(error: unknown): void {
  console.error(error);
  status.textContent = `Spelet kunde inte laddas: ${error instanceof Error ? error.message : error}`;
}

start().catch(showError);
