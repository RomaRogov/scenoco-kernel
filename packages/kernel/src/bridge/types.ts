/**
 * `window.__scenoco` as a type: what a browser test or an agent calls in the running game's page, in
 * development. The bridge itself (`index.ts`) is declared as this, so the two cannot drift; a test in
 * Playwright reads it as `window.__scenoco`, typed.
 */
import type { Behaviour } from '../kernel/Behaviour.js';
import type { BehaviourType } from '../kernel/types.js';
import type { Node } from '../kernel/renderer.js';

/**
 * What every call of the bridge names objects by, the way `eval`'s code does: `'#gate'` — the node given
 * that name; `'Goblin'` or the class `Goblin` — every live one (a class takes its subclasses too, as
 * Unity's `FindObjectsOfType`); or a behaviour or a node itself, as `find` and `node` answer them.
 */
export type BridgeTarget = string | BehaviourType | Behaviour | Node;

/** Where the held clock stands. */
export interface BridgeClock {
  /** True while the bridge holds the clock: the game moves only when stepped. */
  held: boolean;
  time: number;
  frame: number;
  timeScale: number;
}

/** One live behaviour, as `telemetry('Ship')` reads it: where it is, then its fields and getters. */
export interface TelemetryRow {
  /** The name its node was given, or the node's kind. */
  on: string;
  /** Its node's world position, `[x, y, z]`. */
  at: number[];
  /** Each field and getter by name — or, for `telemetry('Ship.speed')`, that one under `'speed'`. */
  [field: string]: unknown;
}

/** A node by name, as `telemetry('#arena')` reads it. Vectors are `[x, y, z]`. */
export interface TelemetryNode {
  type: string;
  name: string;
  position: number[];
  worldPosition: number[];
  rotation: number[];
  scale: number[];
  visible: boolean;
  children: number;
  /** Each behaviour on it, by class name, as its fields. */
  behaviours: Record<string, Record<string, unknown>>;
}

export interface ScenocoBridge {
  /** Every call, in a few lines: the first thing to read. */
  help(): string;
  clock(): BridgeClock;
  /** Resolves once the game has run its first frames: a key pressed sooner goes nowhere. Call it first. */
  ready(frames?: number): Promise<BridgeClock>;
  /** Hold the clock: from here the game moves only when stepped. */
  pause(): BridgeClock;
  /** Run in real time again. */
  play(): BridgeClock;
  /** Exactly `frames` frames (1/60 s each); a count that is not whole is seconds: `step(0.5)`. */
  step(frames?: number, dt?: number): Promise<BridgeClock>;
  stepFrames(frames?: number, dt?: number): Promise<BridgeClock>;
  /** That much game time, as frames at 60 a second. */
  stepSeconds(seconds: number): Promise<BridgeClock>;
  /** Step until `code` is true — `until('GameState.lives < 3')` — at most `maxFrames` (600). */
  until(code: string | (() => unknown), maxFrames?: number, dt?: number): Promise<BridgeClock & { met: boolean; frames: number }>;
  /** Rows of values over time: `watch(['Ship.speed', 'Time.time'], 60, 10)`. */
  watch(fields: string[], frames?: number, every?: number): Promise<Record<string, unknown>[]>;
  /**
   * An expression's value as plain data — now, not a promise; with `await` or `return`, a promise. A
   * behaviour's class name stands for its first live one: `eval('GameState.score')` is the live
   * GameState's score field, no static needed; `findAll(Coin).length` counts every one.
   */
  eval(code: string): unknown;
  /** The first live behaviour of a class, by its name or the class itself (its subclasses too) — the object itself. */
  find(type: string | BehaviourType): Behaviour | null;
  findAll(type: string | BehaviourType): Behaviour[];
  /** `find`. */
  get(type: string | BehaviourType): Behaviour | null;
  /** A node by the name it was given in the scene, `'arena'` or `'#arena'`; null when none has it. */
  node(name: string): Node | null;
  /** The scene as text, with every behaviour's fields. */
  outline(depth?: number): string;
  /** `'#arena'`, or a node itself — that node. */
  telemetry(target: `#${string}`): TelemetryNode;
  /**
   * `'Ship'` or the class — a row for every live Ship: `telemetry('Ship')[0].at[0]` is the first one's x;
   * `'Ship.speed'` — that field of each, as `row.speed`; a behaviour itself — its one row.
   */
  telemetry(target: string | BehaviourType | Behaviour): TelemetryRow[];
  telemetry(target: Node): TelemetryNode;
  /** A field on every behaviour of a class, now and after each load: `set('Ship.speed', 9)`; with no value, cleared. */
  set(path: string, value?: unknown): Record<string, unknown>;
  /** The active scene again from its start, `Random` from `seed`. */
  reload(seed?: number): Promise<BridgeClock>;
  /** The project's scenes by name. */
  scenes(): Promise<string[]>;
  /** Unity's LoadScene by name, now: `load('Level2')`. */
  load(name: string): Promise<BridgeClock>;
  /** Draw from another viewpoint for a screenshot, until `view(null)` or `play()`: looking at a point, or at an object (a bare name is a node's). */
  view(options: { cameraPos: number[]; lookAt?: number[] | BridgeTarget; fov?: number } | null): Promise<BridgeClock>;
  /** A key held `frames` frames (6), then let go: any name `Input` takes — 'Space', 'ArrowLeft', 'a', 'Shift'. */
  press(key: string, frames?: number): Promise<void>;
  keyDown(key: string): void;
  keyUp(key: string): void;
  /**
   * Click a page's data-button by name — `click('Play')` — or an object of the game where it is drawn —
   * `click('#gate')`, `click('Goblin')` or `click(Goblin)` for the first live one on screen, `click(goblin)`
   * for that one — or a point in pixels from the window's top-left: `click(640, 360)`.
   */
  click(target: BridgeTarget | number, at?: number): Promise<void>;
  pointerDown(target: BridgeTarget | number, at?: number): void;
  pointerMove(x: number, y: number): void;
  pointerUp(): void;
  swipe(from: [number, number], to: [number, number], frames?: number): Promise<void>;
  /** Where an object's middle is drawn, in window pixels for Playwright's `page.mouse`: `'#gate'`, a behaviour or a node, or the first live `'Goblin'` on screen. Null when none is on screen. */
  screenPoint(target: BridgeTarget): [number, number] | null;
  /**
   * Outline objects over the game in an orange glow, as Unity's editor outlines a selection, seen through
   * what stands in front: `'#gate'`, a behaviour or a node, or every live `'Goblin'` / `Goblin`, new ones as they come. `highlight(null)` takes
   * it off. Answers how many it outlines now, once the outline is drawn.
   */
  highlight(target: BridgeTarget | null, color?: string): Promise<number>;
}

declare global {
  interface Window {
    /** The running game, in development: SceNoCo's bridge. `await window.__scenoco.ready()` first. */
    __scenoco?: ScenocoBridge;
  }
}
