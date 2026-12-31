import {
  BackSide, CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Ray, SphereGeometry, Vector3,
  type Group, type Object3D, type PerspectiveCamera, type WebGLRenderer,
} from 'three';
import type { GameAudio } from '../audio';
import type { BasketView, DiscView } from '../basket';
import { DISC_KINDS, DISCS, DiscSimulation, type DiscKind } from '../physics';
import { courseSpec, COURSES, heading, TEE, type CourseId, type Hole, type World, type Worlds } from '../world';
import { Board, kmh } from './board';
import { aimRay, measuredVelocity, pulse, showBeam, type HandInput, type Hands } from './hands';
import { playableLie } from './lie';
import { Menu, type Section } from './menu';
import { Label } from './panel';
import { MAX_THROWS, Round, scoreName, toPar } from './round';
import { boost, loadRecords, loadSettings, markShown, POWERS, saveRecords, saveSettings, wasShown, type WindLevel } from './settings';
import type { Swing, Throw } from './swing';
import { Trail } from './trail';

const FADE_TIME = 0.24;
const MENU_DIM = 0.45;
/** Så många discar får ligga kvar på träningsängen. */
const MAX_LYING = 12;
/** Närmare än så här väljs puttern åt en. */
const PUTTER_RANGE = 16;
const WIND: Record<WindLevel, readonly [number, number]> = { av: [0, 0], lätt: [1, 2.5], frisk: [3.5, 6] };
export const DISC_INFO: Record<DiscKind, { name: string; detail: string; design: string; swatch: readonly [string, string, string] }> = {
  putter: { name: 'Putter', detail: 'Långsam och rak. För puttar och korta inspel.', design: 'vindros', swatch: ['#ffc21a', '#e0164f', '#141a30'] },
  midrange: { name: 'Midrange', detail: 'Rak och förlåtande. Räcker till de flesta hålen.', design: 'bolja', swatch: ['#1596dc', '#0c49b4', '#e8edf2'] },
  driver: { name: 'Driver', detail: 'Går längst, men kräver fart. Viker av åt vänster i slutet av en högerhänt backhand.', design: 'glod', swatch: ['#f0501a', '#a80f16', '#f2ddc0'] },
};

type Phase = 'ready' | 'loading' | 'flight' | 'result' | 'fadeOut' | 'fadeIn' | 'finished';
type MenuTab = 'play' | 'discs' | 'settings' | 'quit';

export interface GameParts {
  renderer: WebGLRenderer;
  camera: PerspectiveCamera;
  rig: Group;
  hands: Hands;
  basket: BasketView;
  discs: DiscView;
  audio: GameAudio;
  worlds: Worlds;
  /** Banan man börjar på. */
  world: World;
  onQuit(): void;
}

const UP = new Vector3(0, 1, 0);
const position = new Vector3();
const forward = new Vector3();
const upward = new Vector3();
const spare = new Vector3();
const chainCenter = new Vector3();
const rotation = new Quaternion();
const scale = new Vector3();
const ray = new Ray();

export class Game {
  readonly settings = loadSettings();
  /** Banan som visas. */
  world: World;
  readonly simulation = new DiscSimulation(DISCS.driver);
  private readonly records = loadRecords();
  private readonly templates: Record<DiscKind, Object3D>;
  private readonly board = new Board();
  private readonly menu: Menu;
  private menuTab: MenuTab = 'play';
  private readonly trail = new Trail();
  /** Avståndet ovanför korgen. */
  private readonly tag = new Label(1.1, 200);
  /** Farten direkt efter kastet, och längden när discen stannat. */
  private readonly flash = new Label(1.1, 128);
  private flashTime = 0;
  private readonly fade: Mesh<SphereGeometry, MeshBasicMaterial>;
  private readonly shadow: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly head = new Vector3(0, 1.65, 0);
  private readonly gaze = new Vector3(0, 0, -1);

  private round: Round | null;
  private disc: DiscKind = this.settings.disc;
  private phase: Phase = 'ready';
  private afterFade: () => void = () => {};
  private timer = 0;
  private yaw = 0;
  private footing = 0;
  private holder: HandInput | null = null;
  private held: Object3D | null = null;
  private flying: Object3D | null = null;
  private readonly lying: Object3D[] = [];
  private readonly origin = new Vector3();
  private swing: Swing | null = null;
  private distance: number | null = null;
  private history: number[] = [];
  private headline = 'Välkommen!';
  /** Efter hålet: gå vidare i stället för att kasta igen. */
  private holeDone = false;
  private buzz = 0;
  private fps = 0;
  private boardDirty = true;

  constructor(private readonly parts: GameParts) {
    const { rig, camera, discs, basket } = parts;
    this.world = parts.world;
    this.round = new Round(this.world.holes);
    this.templates = Object.fromEntries(DISC_KINDS.map((k) => [k, discs.createDesign(DISC_INFO[k].design)])) as Record<DiscKind, Object3D>;
    discs.setGlow(0.1);
    this.menu = new Menu(rig);
    this.fade = new Mesh(
      new SphereGeometry(0.2, 12, 8),
      new MeshBasicMaterial({ color: 0, transparent: true, opacity: 0, side: BackSide, depthTest: false, depthWrite: false, fog: false }),
    );
    this.fade.renderOrder = 1000;
    this.fade.frustumCulled = false;
    this.fade.visible = false;
    camera.add(this.fade);
    this.shadow = new Mesh(
      new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: 0x0b1207, alphaMap: softCircle(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
    );
    this.shadow.visible = false;
    this.shadow.renderOrder = 4;
    basket.shadow.visible = false; // banan har en egen, bakad korgskugga
    this.enter(this.world);
    this.simulation.onEvent((event) => {
      if (event.type === 'made' || event.type === 'missed') return this.decide(event.type === 'made');
      parts.audio.impact(event);
      if (event.type === 'chain') basket.hitChains(spare.copy(event.position).sub(basket.group.position), event.speed);
    });
    this.setHole();
    this.stand();
  }

  // ---------------------------------------------------------------- läget

  private get hole(): Hole {
    return this.round?.hole ?? this.world.range!;
  }

  get training(): boolean {
    return !this.round;
  }

  get spec() {
    return DISCS[this.disc];
  }

  get canThrow(): boolean {
    return this.phase === 'ready' && !this.held && !this.menu.isOpen;
  }

  get finished(): boolean {
    return this.phase === 'finished';
  }

  /** Ögats läge och riktningen mot korgen, för musen. */
  get stance(): { eye: Vector3; yaw: number } {
    return { eye: this.head, yaw: this.yaw };
  }

  setFps(fps: number): void {
    if (Math.abs(fps - this.fps) < 3) return;
    this.fps = fps;
    this.boardDirty = true;
  }

  sessionChanged(presenting: boolean): void {
    this.dropHeld();
    this.closeMenu();
    // Huvudets läge blir känt först efter någon bildruta.
    this.go(() => this.stand());
    if (presenting && !wasShown('start')) this.headline = 'Ta en disc och kasta!';
  }

  /** Flyttar spelaren, korgen och det andra lösa till en annan bana. */
  private enter(world: World): void {
    this.world = world;
    const { rig, basket } = this.parts;
    world.scene.add(rig, basket.group, this.board.mesh, this.trail.mesh, this.tag.mesh, this.flash.mesh, this.shadow);
    this.simulation.setCourse(world.height, world.obstacles);
  }

  /** Startar en runda, från valfritt hål, eller kastträningen. */
  play(mode: 'round' | 'range', from = 0, course: CourseId = mode === 'range' ? 'par3' : this.training ? this.settings.course : this.world.id): void {
    this.closeMenu();
    if (mode === 'round' && this.settings.course !== course) {
      this.settings.course = course;
      saveSettings(this.settings);
    }
    this.go(() => {
      if (course === this.world.id) return this.begin(mode, from);
      // Mörkt medan banan byggs. Då ligger spelet kvar i samma VR-läge.
      this.phase = 'loading';
      const order = this.flash.mesh.renderOrder;
      this.removeFlying();
      this.clearLying();
      this.trail.hide();
      this.say(`${courseSpec(course).name}\nLaddar banan …`, 60);
      this.flash.mesh.renderOrder = 1001; // ovanpå det svarta
      window.setTimeout(() => void this.parts.worlds.get(course).then((world) => {
        this.enter(world);
        this.begin(mode, from);
      }, (error: unknown) => {
        console.error(error);
        this.headline = 'Banan kunde inte laddas';
        this.stand();
      }).finally(() => {
        this.flashTime = 0.01;
        this.flash.mesh.renderOrder = order;
        this.phase = 'fadeIn';
        this.timer = 0;
      }), 120);
    });
  }

  private begin(mode: 'round' | 'range', from: number): void {
    this.round = mode === 'round' ? new Round(this.world.holes, from) : null;
    this.history = [];
    this.swing = null;
    this.distance = null;
    this.clearLying();
    this.headline = mode === 'round' ? (from ? `Från hål ${from + 1}` : 'Ny runda. Lycka till!') : 'Kasta så långt du kan';
    this.setDisc(this.settings.disc);
    this.setHole();
    this.stand();
  }

  newRound(): void {
    this.play('round');
  }

  choose(kind: DiscKind): void {
    if (this.held || this.phase === 'flight') return;
    this.setDisc(kind);
    if (!this.round || this.round.onTee) {
      this.settings.disc = kind;
      saveSettings(this.settings);
    }
    this.boardDirty = true;
  }

  /** Tar om senaste kastet. */
  redo(): void {
    const { round } = this;
    if (this.holeDone || this.phase === 'finished' || this.phase === 'fadeOut' || this.phase === 'loading') return;
    if (!round) return this.clearLying();
    // Kasten kan tas om även medan discen flyger.
    if (!round.canRedo) return;
    this.closeMenu();
    round.redo();
    this.headline = 'Kastet görs om';
    this.go(() => {
      if (round.onTee) this.setDisc(this.settings.disc);
      this.stand();
    });
  }

  private setDisc(kind: DiscKind): void {
    this.disc = kind;
  }

  /** Flyttar korgen, tavlans hål och vinden. */
  private setHole(): void {
    const { world } = this, { basket: view } = this.parts, { basket } = this.hole, y = this.world.height(basket.x, basket.z);
    view.group.position.set(basket.x, y, basket.z);
    view.group.updateMatrixWorld();
    chainCenter.set(basket.x, y + 1.05, basket.z);
    this.simulation.setHole(view.group.position);
    world.setActive(this.hole);
    this.setWind();
  }

  private setWind(): void {
    const [low, high] = WIND[this.settings.wind], speed = low + (high - low) * Math.random(), a = Math.random() * Math.PI * 2;
    this.simulation.wind.set(Math.cos(a) * speed, 0, Math.sin(a) * speed);
    this.boardDirty = true;
  }

  /** Ställer spelaren där discen ligger, med korgen rakt fram i rummet. */
  private stand(): void {
    const { rig, camera } = this.parts, spot = this.round?.lie ?? this.hole.tee, { basket } = this.hole;
    this.removeFlying();
    this.trail.hide();
    this.yaw = heading({ tee: spot, basket });
    this.footing = this.feet(spot.x, spot.z);
    rig.rotation.set(0, this.yaw, 0);
    // Huvudet, inte rummets mitt, ska hamna på platsen. I en putt står man strax bakom märket.
    const back = this.round && !this.round.onTee ? 0.25 : 0;
    position.set(camera.position.x, 0, camera.position.z).applyAxisAngle(UP, this.yaw);
    rig.position.set(spot.x + Math.sin(this.yaw) * back - position.x, this.footing, spot.z + Math.cos(this.yaw) * back - position.z);
    rig.updateMatrixWorld(true);
    if (this.round && !this.round.onTee && this.round.left < PUTTER_RANGE) this.setDisc('putter');
    // Tavlan står till vänster, utanför svingen, vänd mot spelaren
    const a = this.yaw + 0.64, away = 2.5, eye = camera.position.y || 1.65;
    this.board.mesh.position.set(spot.x - Math.sin(a) * away, this.footing + eye - 0.2, spot.z - Math.cos(a) * away);
    this.board.mesh.rotation.set(0, a, 0);
    const left = Math.hypot(spot.x - basket.x, spot.z - basket.z);
    if (left > 7) this.tag.show(`${Math.round(left)} m`);
    else this.tag.hide();
    this.tag.mesh.position.set(basket.x, this.world.height(basket.x, basket.z) + 1.9 + left * 0.035, basket.z);
    this.tag.mesh.rotation.set(0, this.yaw, 0);
    this.tag.mesh.scale.setScalar(Math.max(0.8, left / 7));
    this.boardDirty = true;
  }

  private feet(x: number, z: number): number {
    const { tee } = this.hole, dx = x - tee.x, dz = z - tee.z, a = heading(this.hole), c = Math.cos(a), s = Math.sin(a);
    const onPad = Math.abs(dx * c - dz * s) < TEE.width / 2 + 0.05 && Math.abs(dx * s + dz * c) < TEE.length / 2 + 0.05;
    return this.world.height(x, z) + (onPad ? TEE.height : 0);
  }

  /** Tonar till svart, gör något och tonar tillbaka. */
  private go(then: () => void): void {
    this.dropHeld();
    this.afterFade = then;
    this.phase = 'fadeOut';
    this.timer = 0;
  }

  // ---------------------------------------------------------------- varje bildruta

  update(time: number, dt: number): void {
    const { hands, audio, basket, camera, renderer, rig } = this.parts;
    const view = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    if (!renderer.xr.isPresenting) camera.updateWorldMatrix(true, false);
    view.matrixWorld.decompose(this.head, rotation, scale);
    this.gaze.set(0, 0, -1).applyQuaternion(rotation);
    hands.update();
    // Går man omkring följer golvet marken. Aldrig medan man svingar: det skulle ge kastet falsk fart.
    if (!this.held) {
      this.footing = this.feet(this.head.x, this.head.z);
      rig.position.y += (this.footing - rig.position.y) * Math.min(1, dt * 6);
    }

    let swinging = 0;
    for (const input of hands.all) swinging = Math.max(swinging, this.handle(input, time, dt));

    this.simulation.step(dt);
    const { state, status } = this.simulation, inAir = status === 'flying' && state.velocity.lengthSq() > 1;
    this.follow();
    this.trail.update(status === 'flying' || status === 'inChains' ? state.position : null, this.head, dt);
    basket.update(this.simulation.chains, view, dt);
    this.advance(dt);
    this.menu.update(dt);
    this.dim(dt);
    this.showFlash(dt);
    // Tavlan ritas om en stund efter släppet, så att det inte hackar just då.
    if (this.boardDirty && !this.held && (this.phase !== 'flight' || this.timer > 0.35)) this.draw();

    audio.setListener(this.head, forward.copy(this.gaze), upward.set(0, 1, 0).applyQuaternion(rotation));
    audio.chainMotion(this.simulation.chainEnergy, chainCenter);
    // Discen viner i handen också, starkare ju snabbare armen går.
    if (this.held && swinging > 4) audio.discAir(swinging, 20, this.held.getWorldPosition(position));
    else audio.discAir(inAir ? state.velocity.length() : 0, inAir ? state.angularVelocity.length() : 0, inAir ? state.position : null);
    this.world.update(time, this.simulation.wind, camera);
  }

  /** Returnerar handens fart om den håller en disc. */
  private handle(input: HandInput, time: number, dt: number): number {
    const { audio } = this.parts;
    if (input.lower && !this.held) this.toggleMenu();
    const pointing = this.menu.isOpen;
    if (pointing) this.usePointer(input);
    else {
      if (input.upper) this.redo();
      if (input.stickX && !this.held) {
        this.choose(DISC_KINDS[(DISC_KINDS.indexOf(this.disc) + input.stickX + DISC_KINDS.length) % DISC_KINDS.length]!);
        this.say(DISC_INFO[this.disc].name, 1.2);
        pulse(input, 0.3, 15);
      }
      if (input.pressed && this.phase === 'finished') this.newRound();
      else if (input.squeezing && this.canThrow && !this.holder) {
        this.holder = input;
        this.held = this.templates[this.disc].clone();
        input.hand.discSocket.add(this.held);
        input.tracker.reset();
        input.aim.updateWorldMatrix(true, false);
        input.hold.take(input.aim.matrixWorld, input.side, this.settings.hold);
        input.hand.setHold(input.hold.blend);
        audio.ui('grab', input.space.getWorldPosition(position));
        pulse(input, 0.4, 25);
      }
    }

    let speed = 0;
    if (this.holder === input && this.held) {
      const { discSocket } = input.hand, was = input.hold.forehand;
      input.aim.updateWorldMatrix(true, false);
      if (input.hold.update(input.aim.matrixWorld, input.side, input.tracker.speed, this.settings.hold, dt)) {
        input.hand.setHold(input.hold.blend);
        input.tracker.reset();
        if (input.hold.forehand !== was) pulse(input, 0.35, 20);
      }
      discSocket.updateWorldMatrix(true, false);
      // När spårningen tappas står kontrollen stilla i bilden; de proven skulle dra ned farten.
      if (input.gamepad && input.space.visible) input.tracker.add(time, discSocket.matrixWorld, measuredVelocity(input, discSocket.matrixWorld));
      speed = input.tracker.speed;
      // Motståndet i luften känns i handen och växer med farten.
      this.buzz -= dt;
      if (speed > 3.5 && this.buzz <= 0) {
        this.buzz = 0.03;
        pulse(input, Math.min(0.7, ((speed - 3.5) / 16) ** 1.3 + 0.04), 32);
      }
      if (!input.squeezing || !input.gamepad) {
        const { assist, power } = this.settings, thrown = input.gamepad ? input.tracker.release(input.side, this.spec, assist, power, input.hold.forehand) : null;
        this.dropHeld();
        if (thrown && this.phase === 'ready') {
          this.throwDisc(thrown);
          pulse(input, Math.min(1, 0.45 + thrown.swing.handSpeed / 25), 45);
        }
      }
    }
    const grip = this.holder === input ? 1 : input.squeezing && !pointing ? 0.6 : 0;
    input.pose += (grip - input.pose) * Math.min(1, dt * 28);
    input.hand.setPose(input.pose, pointing ? 1 : 0);
    return speed;
  }

  throwDisc({ state, swing }: Throw): void {
    const { scene } = this.world;
    this.removeFlying();
    this.simulation.setSpec(this.spec);
    this.simulation.release(state);
    this.origin.copy(state.position);
    this.flying = this.templates[this.disc].clone();
    scene.add(this.flying);
    this.trail.start(state.position);
    this.swing = swing;
    this.distance = null;
    this.round?.throw();
    this.phase = 'flight';
    this.timer = 0;
    this.headline = this.round ? `Kast ${this.round.throws}` : 'Kastat!';
    this.boardDirty = true;
    markShown('start');
    this.parts.audio.ui('release', state.position);
    const fast = kmh(swing.speed);
    if (swing.handSpeed > 7) this.say(`${fast} km/h\n${swing.score >= 75 ? 'Fin sving!' : swing.forehand ? 'Forehand' : 'Backhand'}`, 1.8);
    if (this.counts && fast > this.records.fastest) {
      this.records.fastest = fast;
      saveRecords(this.records);
      if (swing.handSpeed > 10) this.say(`${fast} km/h\nDin snabbaste sving!`, 2.2);
    }
  }

  /** Rekord gäller bara den egna armen: ingen farthjälp och ingen vind. */
  private get counts(): boolean {
    return this.settings.power === 1 && this.settings.wind === 'av';
  }

  /** Discen gick i korgen, eller stannade utanför. */
  private decide(made: boolean): void {
    if (this.phase !== 'flight') return;
    const { round, world } = this, { audio, hands } = this.parts, { x, z } = this.simulation.state.position;
    const length = Math.hypot(x - this.origin.x, z - this.origin.z);
    this.distance = length;
    this.phase = 'result';
    this.timer = 0;
    this.boardDirty = true;
    const record = this.counts && length > this.records.longest + 0.5 && length > 15;
    if (this.counts && length > this.records.longest) {
      this.records.longest = length;
      saveRecords(this.records);
    }
    if (made) {
      audio.ui('made');
      for (const input of hands.all) pulse(input, 0.6, 90);
    }
    if (!round) {
      this.history.push(length);
      this.headline = made ? 'I korgen!' : record ? 'Nytt rekord!' : `${length.toFixed(0)} m`;
      return this.say(`${length.toFixed(0)} m${made ? '\nI korgen!' : record ? '\nNytt rekord!' : ''}`, 2.5);
    }
    if (made) {
      round.holeOut();
      this.holeDone = true;
      this.headline = scoreName(round.throws, round.hole.par);
      if (round.throws < round.hole.par) audio.ui('streak');
      return this.say(`${this.headline}\n${round.throws} kast. Totalt ${toPar(round.toPar)}`, 3);
    }
    const lie = playableLie({ x, z }, round.hole, world.forest, world.obstacles);
    this.holeDone = round.land(lie);
    this.headline = this.holeDone ? `${MAX_THROWS} kast är max` : lie.moved ? 'Du får flytta ut discen' : `${Math.round(round.left)} m kvar`;
    this.say(`${length.toFixed(0)} m${record ? '\nNytt rekord!' : `\n${this.headline}`}`, 2.2);
  }

  private advance(dt: number): void {
    this.timer += dt;
    const { material } = this.fade;
    switch (this.phase) {
      case 'flight':
        // Skyddsnät om ett kast aldrig avgörs.
        if (this.timer > 16) this.decide(false);
        break;
      case 'result': {
        const { status } = this.simulation, still = status === 'settled' || status === 'idle';
        if (!this.round) {
          if (this.timer < 0.5 || (!still && this.timer < 3)) break;
          this.layDown();
          this.phase = 'ready';
          break;
        }
        if (this.timer < (this.holeDone ? 2.6 : 1.7) || (!still && this.timer < 5)) break;
        this.go(() => this.arrive());
        break;
      }
      case 'fadeOut':
        this.fade.visible = true;
        material.opacity = Math.min(1, this.timer / FADE_TIME);
        if (this.timer < FADE_TIME) break;
        this.phase = 'fadeIn';
        this.timer = 0;
        this.afterFade();
        break;
      case 'fadeIn':
        material.opacity = Math.max(0, 1 - this.timer / FADE_TIME);
        if (this.timer < FADE_TIME) break;
        this.fade.visible = false;
        this.phase = this.round?.finished ? 'finished' : 'ready';
        this.timer = 0;
        break;
      default:
    }
  }

  /** Framme vid discen, vid nästa tee eller vid resultatkortet. */
  private arrive(): void {
    const { round } = this;
    if (!round) return;
    if (this.holeDone) {
      this.holeDone = false;
      if (round.finished) {
        const key = this.world.id === 'par3' ? 'round' : 'jarva', best = round.official && this.counts && (!this.records[key] || round.total < this.records[key]);
        if (best) {
          this.records[key] = round.total;
          saveRecords(this.records);
        }
        this.headline = `${round.total} kast på ${round.scores.length} hål${best ? '. Nytt rekord!' : ''}`;
        this.parts.audio.ui('streak');
        round.lie = { ...round.hole.basket, z: round.hole.basket.z + 3 };
      } else {
        const result = this.headline;
        round.next();
        this.headline = `${result} på hål ${round.index}`;
        this.setDisc(this.settings.disc);
        this.setHole();
      }
    }
    this.stand();
  }

  // ---------------------------------------------------------------- discarna

  /** Discen på träningsängen får ligga kvar där den landade. */
  private layDown(): void {
    if (!this.flying) return;
    this.lying.push(this.flying);
    this.flying = null;
    this.simulation.clear();
    this.shadow.visible = false;
    while (this.lying.length > MAX_LYING) this.lying.shift()!.removeFromParent();
  }

  private clearLying(): void {
    for (const d of this.lying.splice(0)) d.removeFromParent();
  }

  private removeFlying(): void {
    this.flying?.removeFromParent();
    this.flying = null;
    this.shadow.visible = false;
    this.simulation.clear();
  }

  private dropHeld(): void {
    this.held?.removeFromParent();
    this.held = this.holder = null;
  }

  private follow(): void {
    if (!this.flying) return;
    const { state } = this.simulation, [sx, sy, sz] = this.world.sunDirection;
    this.flying.position.copy(state.position);
    this.flying.quaternion.copy(state.orientation);
    // Skuggan läggs där solstrålen genom discen når marken.
    const { x, y, z } = state.position, height = Math.max(0, y - this.world.height(x, z)), reach = height / sy;
    const px = x - sx * reach, pz = z - sz * reach, e = 0.3;
    this.shadow.position.set(px, this.world.height(px, pz) + 0.015, pz);
    spare.set(this.world.height(px - e, pz) - this.world.height(px + e, pz), 2 * e, this.world.height(px, pz - e) - this.world.height(px, pz + e)).normalize();
    this.shadow.quaternion.setFromUnitVectors(UP, spare);
    const spread = 0.27 + height * 0.05;
    this.shadow.scale.set(spread, 1, spread);
    this.shadow.material.opacity = Math.max(0.18, 0.75 - height * 0.12);
    this.shadow.visible = true;
  }

  // ---------------------------------------------------------------- texter och meny

  private say(text: string, seconds: number): void {
    this.flash.show(text);
    this.flashTime = seconds;
    const { mesh } = this.flash, away = 3.4;
    // Lite nedanför blicken, så att den inte skymmer discen.
    mesh.position.set(this.head.x - Math.sin(this.yaw) * away, this.head.y - 0.55, this.head.z - Math.cos(this.yaw) * away);
    mesh.rotation.set(-0.12, this.yaw, 0, 'YXZ');
  }

  private showFlash(dt: number): void {
    if (this.flashTime <= 0) return;
    this.flashTime -= dt;
    this.flash.mesh.material.opacity = Math.min(1, Math.max(0, this.flashTime / 0.3));
    if (this.flashTime <= 0) this.flash.hide();
  }

  private draw(): void {
    this.boardDirty = false;
    const { x, z } = this.simulation.wind, speed = Math.hypot(x, z);
    // Vinden sedd från spelaren
    const along = -(x * Math.sin(this.yaw) + z * Math.cos(this.yaw)), across = x * Math.cos(this.yaw) - z * Math.sin(this.yaw);
    const from = Math.abs(along) > Math.abs(across) ? (along > 0 ? 'medvind' : 'motvind') : across > 0 ? 'från vänster' : 'från höger';
    this.board.draw({
      round: this.round, throwNumber: (this.round?.throws ?? 0) + (this.phase === 'flight' || this.phase === 'result' ? 0 : 1), hole: this.hole, disc: DISC_INFO[this.disc].name, headline: this.headline, swing: this.swing, distance: this.distance,
      records: this.records, best: this.records[this.world.id === 'par3' ? 'round' : 'jarva'], wind: speed < 0.2 ? 'Vindstilla' : `Vind ${speed.toFixed(0)} m/s ${from}`, power: this.settings.power, history: this.history, fps: this.fps,
    });
  }

  private dim(dt: number): void {
    if (this.phase === 'fadeOut' || this.phase === 'fadeIn' || this.phase === 'loading') return;
    const { material } = this.fade, goal = this.menu.isOpen ? MENU_DIM : 0;
    material.opacity += (goal - material.opacity) * Math.min(1, dt * 12);
    this.fade.visible = material.opacity > 0.01;
  }

  private toggleMenu(): void {
    if (this.phase === 'fadeOut' || this.phase === 'loading') return;
    this.parts.audio.ui('grab');
    if (this.menu.isOpen) return this.closeMenu();
    this.menuTab = 'play';
    this.fillMenu();
    const { rig } = this.parts;
    rig.updateMatrixWorld();
    rig.worldToLocal(position.copy(this.head));
    forward.copy(this.gaze).applyAxisAngle(UP, -rig.rotation.y);
    this.menu.open(position, forward);
  }

  private closeMenu(): void {
    this.menu.close();
    for (const input of this.parts.hands.all) showBeam(input, 0);
  }

  private usePointer(input: HandInput): void {
    if (!input.gamepad) return;
    const hand = input.side === 'left' ? 0 : 1, { distance, entered, onButton } = this.menu.point(hand, aimRay(input, ray));
    showBeam(input, distance || 0.6, distance > 0);
    if (entered) pulse(input, 0.2, 12);
    if (onButton && input.trigger && this.menu.select(hand)) {
      pulse(input, 0.5, 25);
      this.parts.audio.ui('grab');
      if (!this.menu.isOpen) showBeam(input, 0);
    }
  }

  private fillMenu(): void {
    const names: Record<MenuTab, readonly [string, string]> = {
      play: ['Spela', 'Välj bana, börja på valfritt hål eller träna på att kasta långt'],
      discs: ['Discar', 'Byt också med spaken i sidled'],
      settings: ['Inställningar', 'Farten på kastet är alltid din egen om du inte slår på farthjälp'],
      quit: ['Avsluta', 'Gå tillbaka till webbsidan'],
    };
    const [title, subtitle] = names[this.menuTab];
    this.menu.setView({
      tabs: [
        { id: 'play', name: 'Spela', icon: 'course' }, { id: 'discs', name: 'Discar', icon: 'gear' },
        { id: 'settings', name: 'Inställningar', icon: 'settings' }, { id: 'quit', name: 'Avsluta', icon: 'quit', danger: true },
      ],
      tab: this.menuTab, title, subtitle, sections: this.sections(),
      footer: [
        ...(this.menuTab === 'quit' ? [{ text: 'Lämna VR', action: () => { this.closeMenu(); this.parts.onQuit(); } }] : []),
        ...(this.menuTab === 'play' && this.round?.canRedo ? [{ text: 'Kasta om', action: () => this.redo() }] : []),
        { text: 'Spela vidare', primary: true, action: () => this.closeMenu() },
      ],
      onTab: (id) => {
        this.menuTab = id as MenuTab;
        this.fillMenu();
      },
    });
  }

  private sections(): Section[] {
    const { settings } = this;
    const set = (change: () => void) => (): void => {
      change();
      saveSettings(settings);
      this.boardDirty = true;
      this.fillMenu();
    };
    switch (this.menuTab) {
      case 'play':
        return [
          {
            kind: 'card', options: [
              ...COURSES.map(({ id, name, holes }) => ({
                text: name, detail: `${holes.length} hål, par ${holes.reduce((s, h) => s + h.par, 0)}, ${Math.round(holes.reduce((s, h) => s + h.length, 0))} meter`,
                selected: Boolean(this.round) && this.world.id === id, action: () => this.play('round', 0, id),
              })),
              { text: 'Kastträning', detail: 'Öppen äng med skyltar till 90 meter', selected: !this.round, action: () => this.play('range') },
            ],
          },
          {
            kind: 'chip', label: 'Från hål', columns: this.world.holes.length > 9 ? 6 : 5,
            options: this.world.holes.map(({ number, length }, i) => ({ text: `${number}: ${Math.round(length)} m`, selected: this.round?.index === i, action: () => this.play('round', i) })),
          },
        ];
      case 'discs':
        return [{
          kind: 'disc', columns: 1,
          options: DISC_KINDS.map((k) => ({
            text: DISC_INFO[k].name, detail: DISC_INFO[k].detail, swatch: DISC_INFO[k].swatch, selected: this.disc === k,
            action: () => { this.choose(k); this.fillMenu(); },
          })),
        }];
      case 'settings':
        return [
          {
            kind: 'setting', label: 'Släpphjälp', detail: 'Förlåter ett sent släpp',
            options: (['på', 'av'] as const).map((a) => ({ text: a === 'på' ? 'På' : 'Av', selected: settings.assist === a, action: set(() => (settings.assist = a)) })),
          },
          {
            kind: 'setting', label: 'Farthjälp', detail: '1× är din egen armfart',
            options: POWERS.map((p) => ({ text: boost(p), selected: settings.power === p, action: set(() => (settings.power = p)) })),
          },
          {
            kind: 'setting', label: 'Grepp', detail: 'Auto: handflatan uppåt ger forehand',
            options: (['auto', 'backhand', 'forehand'] as const).map((h) => ({ text: h[0]!.toUpperCase() + h.slice(1), selected: settings.hold === h, action: set(() => (settings.hold = h)) })),
          },
          {
            kind: 'setting', label: 'Vind', detail: 'Ny riktning på varje hål',
            options: (['av', 'lätt', 'frisk'] as const).map((w) => ({ text: w[0]!.toUpperCase() + w.slice(1), selected: settings.wind === w, action: set(() => { settings.wind = w; this.setWind(); }) })),
          },
        ];
      default:
        return [];
    }
  }
}

function softCircle(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!, g = c.createRadialGradient(32, 32, 8, 32, 32, 32);
  g.addColorStop(0, '#fff');
  g.addColorStop(0.55, '#bbb');
  g.addColorStop(1, '#000');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}
