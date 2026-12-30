import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { DISC_KINDS } from '../physics';
import { playSwing } from './fakeSwing';
import type { Game } from './game';
import { SwingTracker } from './swing';

const ONE = new Vector3(1, 1, 1);

/** Prova utan headset: dra uppåt och släpp. Längden ger fart, sidled ger riktning. Kastet går genom samma mätning som i VR. */
export function setupMouse(canvas: HTMLCanvasElement, game: Game, active: () => boolean): void {
  let start: { x: number; y: number } | null = null, forehand = false;
  const tracker = new SwingTracker();
  canvas.addEventListener('pointerdown', ({ clientX, clientY, pointerId }) => {
    if (!active()) return;
    if (game.finished) return game.newRound();
    if (!game.canThrow) return;
    start = { x: clientX, y: clientY };
    canvas.setPointerCapture(pointerId);
  });
  canvas.addEventListener('pointercancel', () => (start = null));
  canvas.addEventListener('pointerup', ({ clientX, clientY }) => {
    if (!start || !game.canThrow) return;
    const pull = (start.y - clientY) / window.innerHeight, side = (clientX - start.x) / window.innerHeight;
    start = null;
    if (pull < 0.04) return;
    // Drag över halva höjden är en riktigt hård sving.
    const speed = Math.min(26, 5 + 28 * pull), { eye, yaw } = game.stance;
    const base = new Matrix4().compose(new Vector3(eye.x, eye.y - 1.65, eye.z), new Quaternion().setFromEuler(new Euler(0, yaw - side * 1.2, 0)), ONE);
    playSwing(tracker, speed, { forehand, launch: speed < 9 ? 12 : 9, tilt: forehand ? 6 : -6 }, base);
    const thrown = tracker.release('right', game.spec, game.settings.assist, game.settings.power);
    if (thrown) game.throwDisc(thrown);
  });
  window.addEventListener('keydown', ({ key }) => {
    if (!active()) return;
    if (key === 'f') forehand = !forehand;
    if (key === 'b') game.redo();
    if (key === 't') game.play(game.training ? 'round' : 'range');
    const kind = DISC_KINDS[Number(key) - 1];
    if (kind) game.choose(kind);
  });
}
