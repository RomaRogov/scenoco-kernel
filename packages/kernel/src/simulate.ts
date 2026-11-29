import { Runtime } from './kernel/runtime.js';
import { destroy, flushDestroyed } from './kernel/lifecycle.js';
import { provideCamera } from './kernel/camera.js';
import { childrenOf } from './kernel/nodes.js';
import type { Node, RenderCamera } from './kernel/renderer.js';
import { Input } from './input/Input.js';
import { keysOf, MouseButton, type KeyCode, type KeyName } from './input/KeyCode.js';
import { activeBuild, attachWorld, detachWorld, loadInto } from './scenes.js';
import { Behaviour } from './kernel/Behaviour.js';
import { findObjectOfType, findObjectsOfType } from './kernel/registry.js';
import type { BehaviourType } from './kernel/types.js';
import { sceneCamera } from './play.js';
import { Screen, setScreenSize } from './Screen.js';
import { port, type SceneOf, type Vector3Of } from './port.js';

export interface SimulateOptions {
  /** Seconds per `fixedUpdate`. Unity's default, 0.02. */
  fixedDelta?: number;
  /** The screen, in pixels: what `Screen` says and what pointer positions are on. Default 1920×1080. */
  size?: [width: number, height: number];
  /**
   * The game's page, as text — `import page from '../index.html?raw'` — so its UI is there: what
   * `UIDocument` lays out and `click('Play')` presses. Its `<body>` without scripts becomes the
   * document's, and its `<style>` elements join the document's head, in jsdom, until `dispose`.
   */
  page?: string;
}

/** A point of the screen in pixels from its top-left, as the page's bridge takes them. */
export type ScreenPoint = [x: number, y: number];

/** The one key a name presses: a modifier named without a side is its left one. */
function keyOf(key: KeyCode | KeyName): KeyCode {
  const keys = keysOf(key);
  if (!keys[0]) throw new Error(`No key is called ${JSON.stringify(key)}: use a KeyCode — KeyCode.Space, KeyCode.LeftShift — or its name, 'Space'.`);
  return keys[0];
}

/** A game run by a test: no canvas and no loop — its frames pass when `step` says. */
export interface Simulation {
  /** The scene everything is in, as `play`'s. */
  readonly scene: SceneOf;
  /** The camera that would draw — what `this.camera` is. Nothing is drawn. */
  readonly camera: RenderCamera | null;
  readonly runtime: Runtime;
  /** The scene function loaded last — `expect(game.currentScene).toBe(Level2)`. */
  readonly currentScene: (() => unknown) | null;
  /** Run `frames` frames of `dt` seconds: input, every behaviour, coroutines, physics. A count that is not whole is seconds: `step(0.5)` is `stepSeconds(0.5)`. */
  step(frames?: number, dt?: number): void;
  /** Run exactly `frames` frames of `dt` seconds (1/60). */
  stepFrames(frames?: number, dt?: number): void;
  /** Run `seconds` of game time, as frames at 60 a second: `stepSeconds(1.5)` is 90 frames. */
  stepSeconds(seconds: number): void;
  /** One frame of `dt` seconds (1/60), as Unity's player loop runs it. */
  update(dt?: number): void;
  /** The first live behaviour of a class in this game — `findObjectOfType` — or of a class by its name, `find('Coin')`. */
  find<T extends Behaviour>(type: BehaviourType<T> | string): T | null;
  /** Every live behaviour of a class in this game — `findObjectsOfType` — or of a class by its name. */
  findAll<T extends Behaviour>(type: BehaviourType<T> | string): T[];
  /** `find`, by Unity's name. */
  findObjectOfType<T extends Behaviour>(type: BehaviourType<T> | string): T | null;
  /** `findAll`, by Unity's name. */
  findObjectsOfType<T extends Behaviour>(type: BehaviourType<T> | string): T[];
  /** Step until `condition` is true, at most `maxFrames`: whether it came true. */
  until(condition: () => boolean, maxFrames?: number, dt?: number): boolean;
  /** Hold a key down, as the keyboard would, until `keyUp`: `KeyCode.Space`, or a name as `Input` takes one (`'Shift'` is the left one). */
  keyDown(key: KeyCode | KeyName): void;
  keyUp(key: KeyCode | KeyName): void;
  /** Hold a key for `frames` frames, then let it go and step one more. */
  press(key: KeyCode | KeyName, frames?: number): void;
  /** Press and lift at a point, a frame each — or press a page's `data-button` by its name. */
  click(target: ScreenPoint | string): void;
  /** Press at a point, as the mouse or a finger would, until `pointerUp`. */
  pointerDown(x: number, y: number): void;
  pointerMove(x: number, y: number): void;
  pointerUp(): void;
  /** Press at `from`, drag to `to` over `frames` frames, lift. */
  swipe(from: ScreenPoint, to: ScreenPoint, frames?: number): void;
  /** Where a world position is on the screen, in pixels: where to aim a pointer. */
  worldToScreen(position: Vector3Of): ScreenPoint;
  /** Stop it: every behaviour is destroyed, `onDestroy` runs, and input is let go. The next `simulate` does it too. */
  dispose(): void;
  /** `dispose`. */
  destroy(): void;
}

/**
 * Run a scene without drawing it — for a test, in Node or jsdom: `const game = simulate(Main)`, its
 * behaviours awake and started, then
 * `game.press(KeyCode.Space)`, `game.until(() => findObjectOfType(GameState)!.phase === 'over')`.
 * The scene is built and behaviours run exactly as under `play`, on frames of a fixed `dt`, so a
 * test of the game's rules gives the same answer every run. One game runs at a time: a new one
 * disposes the one before, which a test that forgot `dispose` would leave running — its behaviours
 * still found by the next test's `findObjectOfType`.
 */
let running: Simulation | null = null;
/** The reference frame rate a test's seconds are counted in, and its frame. */
const FPS = 60;
const FRAME = 1 / FPS;

export function simulate(build: () => unknown, options: SimulateOptions = {}): Simulation {
  running?.dispose();
  const restorePage = options.page === undefined ? null : showPage(options.page);
  const renderer = port();
  const scene = renderer.createScene();
  const runtime = new Runtime(scene, { fixedDelta: options.fixedDelta });
  let camera: RenderCamera | null = null;
  provideCamera(runtime, () => camera);
  const screen: ScreenPoint = [Screen.width, Screen.height];
  if (options.size) setScreenSize(...options.size);
  attachWorld(scene, () => {
    camera = sceneCamera(scene);
    if (camera) renderer.fitCamera(camera, Screen.width, Screen.height);
  });
  // Whatever a previous game or test left held would be pressed in this one.
  Input.clear();
  loadInto(scene, build, false);
  // Returned started, as a test reads it: a test that places something before its first step would
  // otherwise see that thing's start() put it back where the scene wrote it.
  runtime.startPending();

  const frame = (dt: number) => {
    Input.advance(Math.min(Math.max(dt, 0), runtime.maxDelta));
    runtime.update(dt);
    Input.endFrame();
  };
  let disposed = false;
  const game: Simulation = {
    scene,
    get camera() {
      return camera;
    },
    runtime,
    get currentScene() {
      return activeBuild();
    },
    step(frames = 1, dt = FRAME) {
      if (Number.isInteger(frames)) game.stepFrames(frames, dt);
      else game.stepSeconds(frames);
    },
    stepFrames(frames = 1, dt = FRAME) {
      for (let i = 0; i < frames; i++) frame(dt);
    },
    stepSeconds(seconds) {
      game.stepFrames(Math.round(seconds * FPS));
    },
    update(dt = FRAME) {
      frame(dt);
    },
    find<T extends Behaviour>(type: BehaviourType<T> | string): T | null {
      return typeof type === 'string' ? (game.findAll<T>(type)[0] ?? null) : findObjectOfType(type);
    },
    findAll<T extends Behaviour>(type: BehaviourType<T> | string): T[] {
      if (typeof type !== 'string') return findObjectsOfType(type);
      return findObjectsOfType(Behaviour).filter((b) => b.constructor.name === type) as T[];
    },
    findObjectOfType: (type) => game.find(type),
    findObjectsOfType: (type) => game.findAll(type),
    until(condition, maxFrames = 600, dt = FRAME) {
      for (let i = 0; i < maxFrames; i++) {
        if (condition()) return true;
        frame(dt);
      }
      if (condition()) return true;
      // Easy to miss when the result is not asserted: a game whose rounds outgrew the default.
      console.warn(`simulate: until(${condition.toString().replace(/\s+/g, ' ')}) was still false after ${maxFrames} frames. Pass more: until(condition, ${maxFrames * 4}).`);
      return false;
    },
    keyDown: (key) => Input.key(keyOf(key), true),
    keyUp: (key) => Input.key(keyOf(key), false),
    press(key, frames = 6) {
      Input.key(keyOf(key), true);
      game.step(frames);
      Input.key(keyOf(key), false);
      game.step();
    },
    click(target) {
      if (typeof target === 'string') {
        if (restorePage && !document.querySelector(`[data-button="${target.replace(/["\\]/g, '\\$&')}"]`)) {
          const names = [...document.querySelectorAll('[data-button]')].map((b) => b.getAttribute('data-button'));
          throw new Error(`click: the page has no data-button called "${target}". It has: ${names.join(', ') || 'none'}.`);
        }
        Input.pageButton(target);
        game.step();
        return;
      }
      game.pointerDown(...target);
      game.step();
      game.pointerUp();
      game.step();
    },
    pointerDown: (x, y) => Input.pointerDown(x, y, Screen.width, Screen.height, MouseButton.Left),
    pointerMove: (x, y) => Input.pointerMove(x, y, Screen.width, Screen.height),
    pointerUp: () => Input.pointerUp(MouseButton.Left),
    swipe(from, to, frames = 8) {
      game.pointerDown(...from);
      for (let i = 1; i <= frames; i++) {
        game.pointerMove(from[0] + ((to[0] - from[0]) * i) / frames, from[1] + ((to[1] - from[1]) * i) / frames);
        game.step();
      }
      game.pointerUp();
      game.step();
    },
    worldToScreen(position) {
      const { x, y, z } = position as { x: number; y: number; z?: number };
      // Drawn with no camera, the world is the screen: a 2D stage's units are its pixels.
      if (!camera && renderer.drawsWithoutCamera) return [x, y];
      if (!camera) throw new Error(`worldToScreen: the scene has no camera to see it from. Put one in it${renderer.cameraExample ? `: ${renderer.cameraExample}` : '.'}`);
      const [px, py] = renderer.project(camera, [x, y, z ?? 0]);
      return [((px + 1) / 2) * Screen.width, ((1 - py) / 2) * Screen.height];
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (running === game) running = null;
      for (const child of [...childrenOf(scene)]) destroy(child);
      flushDestroyed();
      runtime.dispose();
      detachWorld(scene);
      setScreenSize(...screen);
      Input.clear();
      restorePage?.();
    },
    destroy() {
      game.dispose();
    },
  };
  running = game;
  return game;
}

/**
 * The page's body, without its scripts, as the document's, with its `<style>` elements: a HUD
 * hidden by a class is hidden here too. And how to put the last one back.
 */
function showPage(page: string): () => void {
  if (typeof document === 'undefined' || typeof DOMParser === 'undefined') {
    throw new Error("simulate: a page needs a document. Run the test in jsdom: test: { environment: 'jsdom' } in vite.config.ts.");
  }
  const parsed = new DOMParser().parseFromString(page, 'text/html');
  for (const script of parsed.querySelectorAll('script')) script.remove();
  const styles = [...parsed.head.querySelectorAll('style')].map((s) => document.head.appendChild(document.importNode(s, true)));
  const before = document.body.innerHTML;
  document.body.innerHTML = parsed.body.innerHTML;
  return () => {
    document.body.innerHTML = before;
    for (const style of styles) style.remove();
  };
}
