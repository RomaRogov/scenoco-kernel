/**
 * @internal What a host — the editor, or the bridge a test drives — does to a running game from the
 * outside: holds its clock, so the page's loop stops calling `runtime.update` and frames pass only
 * when stepped, draws it from another camera, and outlines what it points at. `play` reads all three every frame.
 */
import type { RenderCamera as Camera, Node } from './kernel/renderer.js';
import type { Runtime } from './kernel/runtime.js';

const held = new WeakSet<Runtime>();
/** A viewpoint drawn instead of the game camera while it lasts. */
const viewing = new WeakMap<Runtime, Camera>();

/** @internal true while a host holds this runtime's clock. */
export function isHeld(runtime: Runtime): boolean {
  return held.has(runtime);
}

/** @internal hold the clock, or let it run. */
export function setHeld(runtime: Runtime, hold: boolean): void {
  if (hold) held.add(runtime);
  else held.delete(runtime);
}

/** @internal the camera a host asked to draw from, if any. */
export function viewOf(runtime: Runtime): Camera | null {
  return viewing.get(runtime) ?? null;
}

/** @internal draw from `camera` instead of the game's, or from the game's again with null. */
export function setView(runtime: Runtime, camera: Camera | null): void {
  if (camera) viewing.set(runtime, camera);
  else viewing.delete(runtime);
}

/** What a host outlines over the frame: the objects, read again every frame, in a colour. */
export interface Highlight {
  nodes: () => readonly Node[];
  color: string;
}
const highlighting = new WeakMap<Runtime, Highlight>();

/** @internal what a host asked to outline now, and in which colour; null when nothing. */
export function highlightOf(runtime: Runtime): { nodes: readonly Node[]; color: string } | null {
  const lit = highlighting.get(runtime);
  return lit ? { nodes: lit.nodes(), color: lit.color } : null;
}

/** @internal outline these objects over every frame, or nothing with null. */
export function setHighlight(runtime: Runtime, highlight: Highlight | null): void {
  if (highlight) highlighting.set(runtime, highlight);
  else highlighting.delete(runtime);
}
