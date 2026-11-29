import { keysOf, type KeyName } from '../input/KeyCode.js';
import type { Node } from '../kernel/renderer.js';
import type { BridgeTarget } from './types.js';
/**
 * Input as the player's: DOM events where the player's would land, so the game's `Input` and any
 * HTML button read them alike. A key goes to whatever has focus, a pointer to what is under it.
 */

/** Where an object of the game is on the window, and the object — what a click names when no button has its name. */
export interface Located {
  at: [number, number];
  node: Node;
}

/**
 * The bridge's input methods; `pass` lets frames go by — stepped while the clock is held. `locate` finds an
 * object by `#name` or by its behaviour's class on the window, null when the name is neither.
 */
export function createInput(
  pass: (frames: number) => Promise<void>,
  locate: (call: string, target: BridgeTarget) => Located | null = () => null,
) {
  let pointerAt: [number, number] = [0, 0];
  let pointerTarget: Element | null = null;
  const key = (type: 'keydown' | 'keyup', name: string) => {
    const { code, key: text } = keyOf(name);
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(type, { code, key: text, bubbles: true, cancelable: true }));
  };
  /**
   * Refuse what is not a point of the window, with the call that works, before any event is sent — a
   * bad call otherwise reached the browser's elementFromPoint, whose error names neither.
   */
  const point = (call: string, x: unknown, y: unknown) => {
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
      const [cx, cy] = [Math.round(innerWidth / 2), Math.round(innerHeight / 2)];
      const example = call === 'swipe' ? `swipe([${cx}, ${cy}], [${cx - 200}, ${cy}])` : `${call}(${cx}, ${cy})`;
      const shown = (v: unknown) => (typeof v === 'string' ? JSON.stringify(v) : String(v));
      throw new Error(`${call}: (${shown(x)}, ${shown(y)}) is not a point — x and y are numbers, pixels from the window's top-left: ${example}.`);
    }
  };
  /**
   * A page's `data-button` by its name, at its centre, so a button something covers fails as a player's click
   * would; else an object of the game — `'#name'`, a behaviour's class or its name, a behaviour, a node —
   * where it is drawn on the window.
   */
  const centre = (call: string, target: BridgeTarget): { at: [number, number]; node?: Node } => {
    if (typeof target !== 'string') return locate(call, target)!;
    const name = target;
    const found = name.startsWith('#') ? null : document.querySelector(`[data-button="${CSS.escape(name)}"]`);
    if (!found) {
      const object = locate(call, name);
      if (object) return object;
      const names = [...document.querySelectorAll('[data-button]')].map((b) => b.getAttribute('data-button'));
      throw new Error(
        `${call}: "${name}" is neither a data-button (the page has: ${names.join(', ') || 'none'}) nor an object of the game — ` +
          `name one '#name' or by its behaviour's class: ${call}('Goblin').`,
      );
    }
    const r = found.getBoundingClientRect();
    if (!r.width || !r.height) throw new Error(`${call}: the "${name}" button is hidden.`);
    return { at: [r.left + r.width / 2, r.top + r.height / 2] };
  };
  const pointer = (type: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number, buttons: number) => {
    const target = type === 'pointerup' ? (pointerTarget ?? document.elementFromPoint(x, y)) : document.elementFromPoint(x, y);
    if (!target) throw new Error(`nothing on the page at (${x}, ${y}) — the window is ${innerWidth}×${innerHeight}.`);
    const init = { clientX: x, clientY: y, button: 0, buttons, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true, composed: true };
    target.dispatchEvent(new PointerEvent(type, init));
    const mouse = { pointerdown: 'mousedown', pointermove: 'mousemove', pointerup: 'mouseup' }[type];
    target.dispatchEvent(new MouseEvent(mouse, init));
    if (type === 'pointerup' && target === pointerTarget) target.dispatchEvent(new MouseEvent('click', init));
    pointerAt = [x, y];
    if (type === 'pointerdown') pointerTarget = target;
    if (type === 'pointerup') pointerTarget = null;
  };

  return {
    /** Hold a key for `frames` frames — `"Space"`, `"ArrowLeft"`, `"a"`, `"Enter"` — then let it go. */
    async press(name: string, frames = 6) {
      key('keydown', name);
      await pass(frames);
      key('keyup', name);
      await pass(1);
    },
    keyDown(name: string) {
      key('keydown', name);
    },
    keyUp(name: string) {
      key('keyup', name);
    },
    /**
     * Click or tap a page's `data-button` by name, an object of the game where it is drawn — `'#gate'`,
     * `'Goblin'` or `Goblin` for the first live one on screen, a behaviour, a node — or a point of the window
     * in pixels from its top-left; then a frame passes.
     */
    async click(target: BridgeTarget | number, at?: number) {
      const [x, y] = typeof target === 'number' ? [target, at as number] : centre('click', target).at;
      point('click', x, y);
      pointer('pointerdown', x, y, 1);
      pointer('pointerup', x, y, 0);
      await pass(1);
    },
    pointerDown(target: BridgeTarget | number, at?: number) {
      const [x, y] = typeof target === 'number' ? [target, at as number] : centre('pointerDown', target).at;
      point('pointerDown', x, y);
      pointer('pointerdown', x, y, 1);
    },
    pointerMove(x: number, y: number) {
      point('pointerMove', x, y);
      pointer('pointermove', x, y, pointerTarget ? 1 : 0);
    },
    pointerUp() {
      pointer('pointerup', ...pointerAt, 0);
    },
    /** Press at `from`, drag to `to` over `frames` frames, lift: a swipe. */
    async swipe(from: [number, number], to: [number, number], frames = 8, ...more: unknown[]) {
      // Four numbers, as `adb input swipe` and Appium take them: the same swipe, written as two points.
      if (typeof from === 'number') {
        const [x1, y1, x2, y2] = [from, to, frames, ...more].map(String);
        throw new Error(`swipe takes two points, not four numbers: swipe([${x1}, ${y1}], [${x2}, ${y2}]).`);
      }
      const pair = (p: unknown): p is [number, number] => Array.isArray(p) && p.length === 2;
      if (!pair(from) || !pair(to)) throw new Error('swipe takes two points, each [x, y] in pixels from the window\'s top-left: swipe([x, y], [x, y], frames = 8).');
      point('swipe', ...from);
      point('swipe', ...to);
      if (!Number.isInteger(frames) || frames < 1) throw new Error(`swipe: frames is a whole number of frames, 1 or more, not ${String(frames)}.`);
      pointer('pointerdown', from[0], from[1], 1);
      for (let i = 1; i <= frames; i++) {
        pointer('pointermove', from[0] + ((to[0] - from[0]) * i) / frames, from[1] + ((to[1] - from[1]) * i) / frames, 1);
        await pass(1);
      }
      pointer('pointerup', to[0], to[1], 0);
      await pass(1);
    },
  };
}

/**
 * A key by any name `Input` takes — Playwright's "Space", "ArrowLeft", "a", "7", Unity's "left shift",
 * "right" — as the DOM's code and key. A name with no side is the left key.
 */
function keyOf(name: string): { code: string; key: string } {
  const code = name.length > 1 ? keysOf(name as KeyName)[0] : undefined;
  if (code && code !== name) return keyOf(code.replace(/^Key([A-Z])$/, (_, c: string) => c.toLowerCase()).replace(/^Digit(\d)$/, '$1'));
  if (name === ' ' || name === 'Space') return { code: 'Space', key: ' ' };
  if (/^[a-z]$/i.test(name)) return { code: `Key${name.toUpperCase()}`, key: name };
  if (/^\d$/.test(name)) return { code: `Digit${name}`, key: name };
  if (name === 'Shift' || name === 'Control' || name === 'Alt' || name === 'Meta') return { code: `${name}Left`, key: name };
  const side = /^(Shift|Control|Alt|Meta)(Left|Right)$/.exec(name);
  if (side) return { code: name, key: side[1]! };
  return { code: name, key: name };
}
