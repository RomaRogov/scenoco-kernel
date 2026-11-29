import { afterEach, describe, expect, it } from 'vitest';
import { Input, KeyCode } from '@scenoco/kernel';

// Let go of what a test held: `Input.clear()` would reset the pointer too, which takes a renderer.
afterEach(() => {
  for (const key of [KeyCode.RightShift, KeyCode.Space, KeyCode.A]) Input.key(key, false);
});

describe('Input: keys by name', () => {
  it('takes a key the ways it gets written, and a modifier with no side as either', () => {
    Input.key(KeyCode.RightShift, true);
    Input.key(KeyCode.Space, true);
    Input.key(KeyCode.A, true);
    expect([Input.getKey('Shift'), Input.getKey('shift'), Input.getKey('right shift'), Input.getKey('RightShift'), Input.getKey('left shift')]).toEqual([true, true, true, true, false]);
    expect([Input.getKeyDown('Space'), Input.getKeyDown('space'), Input.getKeyDown(' '), Input.getKeyDown(KeyCode.Space)]).toEqual([true, true, true, true]);
    expect([Input.getKey('a'), Input.getKey('A'), Input.getKey('KeyA'), Input.getKey('b')]).toEqual([true, true, true, false]);
    expect([Input.getKey('Ctrl'), Input.getKey('Enter'), Input.getKey('Return')]).toEqual([false, false, false]);
    // @ts-expect-error a name no key has is refused before the game runs
    expect(Input.getKey('Spcae')).toBe(false);
  });
});
