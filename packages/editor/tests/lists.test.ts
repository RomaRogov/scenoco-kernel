import { describe, expect, it } from 'vitest';
import { kindOf, listItem, plainOf } from '../src/model/values.js';

/** A renderer's vector, and the host describing it as a renderer's port does. */
class Vec {
  x: number; y: number; z: number;
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
}
const host = { describe: (value: unknown) => (value instanceof Vec ? { kind: 'vector' as const, items: [value.x, value.y, value.z] } : undefined) };

describe('editor: lists', () => {
  it('edits a list an item a line when every item is one kind it edits, and shows the rest as written', () => {
    // A spline's knots, as arrays or as the renderer's vectors.
    expect(kindOf([[0, 0.15, -3.5], [0.6, -0.6, -9]], 'knots')).toBe('list');
    expect(listItem(plainOf(host, [new Vec(1, 2, 3), new Vec()], 'knots').value)).toBe('vector');
    // Numbers, names, a palette, flags.
    expect(listItem([1, 2, 3, 5, 8])).toBe('number');
    expect(listItem(['meadow', 'canyon'])).toBe('string');
    expect(listItem(['#ff0000', '#00ff00'])).toBe('color');
    expect(listItem([true, false])).toBe('boolean');
    // Two to four numbers are one vector; nodes, prefabs, mixed lists and knots with fields of their own are shown.
    expect(kindOf([0, 1, 2], 'position')).toBe('vector');
    expect(listItem([])).toBeUndefined();
    expect(listItem([new (class Node3D { children = []; })()])).toBeUndefined();
    expect(listItem([() => null])).toBeUndefined();
    expect(listItem([1, 'two'])).toBeUndefined();
    expect(listItem([[0, 0, 0], { position: [1, 0, 0], roll: 0.2 }])).toBeUndefined();
  });
});
