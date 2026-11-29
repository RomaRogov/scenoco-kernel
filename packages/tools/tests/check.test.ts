import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkOverrides } from '../src/overrides.js';
import { closest, explain, members, parseTsc, type Context } from '../src/types.js';

const ctx = (source: string, exports: Record<string, string> = {}): Context => ({ line: () => source, exporter: (name) => exports[name] ?? null });
const one = (out: string, c: Context) => explain(parseTsc(out)[0]!, c);

describe('scenoco check says a type error as its fix', () => {
  it('a misspelt attribute: the tag, the name, and the one meant — first and short', () => {
    const out = `src/a.tsx(57,18): error TS2322: Type '{ stpes: number; }' is not assignable to type 'IntrinsicAttributes & BehaviourInit<GuardPatrol> & { key?: string; }'.
  Property 'stpes' does not exist on type 'IntrinsicAttributes & BehaviourInit<GuardPatrol> & { key?: string; }'. Did you mean 'steps'?`;
    expect(one(out, ctx('    <GuardPatrol stpes={3} />'))).toBe('src/a.tsx:57:18  <GuardPatrol stpes>: GuardPatrol has no stpes — did you mean steps?');
  });

  it("a lowercase tag: R3F's spelling, as the class and where it comes from; tsc's second error about it is not said", () => {
    const out = `src/a.tsx(37,5): error TS2339: Property 'octahedronGeometry' does not exist on type 'JSX.IntrinsicElements'.
src/a.tsx(37,6): error TS2786: 'octahedronGeometry' cannot be used as a JSX component.`;
    const [first, second] = parseTsc(out);
    const c = ctx('', { OctahedronGeometry: 'three' });
    expect(explain(first!, c)).toBe("src/a.tsx:37:5  <octahedronGeometry>: a tag is a class you import, capitalised — <OctahedronGeometry>, with import { OctahedronGeometry } from 'three'");
    expect(explain(second!, c)).toBeNull();
  });

  it("a misspelt key: the closest name, written as the typo was — not the whole list", () => {
    const out = `src/p.ts(62,26): error TS2345: Argument of type '"ArowUp"' is not assignable to parameter of type '" " | "'" | "ARROWUP" | "ArrowUp" | "arrowup" | "Space" | "left shift"'.`;
    expect(one(out, ctx(''))).toBe("src/p.ts:62:26  no key is called 'ArowUp' — did you mean 'ArrowUp'?");
  });

  it("a name from the wrong package, and one never imported: the import to write", () => {
    const c = ctx('', { Scene: 'three', GuardPatrol: '../scripts/GuardPatrol' });
    expect(one(`src/m.tsx(2,10): error TS2305: Module '"@scenoco-three/core"' has no exported member 'Scene'.`, c)).toBe("src/m.tsx:2:10  Scene is not in '@scenoco-three/core': import { Scene } from 'three'");
    expect(one(`src/p.tsx(56,6): error TS2304: Cannot find name 'GuardPatrol'.`, c)).toBe("src/p.tsx:56:6  GuardPatrol is not imported: import { GuardPatrol } from '../scripts/GuardPatrol'");
  });

  it("anything else as tsc said it: its first line, with its code", () => {
    expect(one(`src/x.ts(1,1): error TS2554: Expected 1 arguments, but got 0.`, ctx(''))).toBe('src/x.ts:1:1  Expected 1 arguments, but got 0. (TS2554)');
  });

  it('closest is within a typo, and none past it', () => {
    expect(closest('stpes', ['steps', 'speed'])).toBe('steps');
    expect(closest('visible', ['steps', 'speed'])).toBeNull();
  });
});

describe('scenoco check: a member a tag cannot set is said for what it is', () => {
  const dir = join(import.meta.dirname, '..', '.tmp', `members-${process.pid}`);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('a method, a readonly field, a getter, a private field, a function — each with what to write', () => {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'Run.ts');
    writeFileSync(file, `export class Run extends Behaviour {
  speed = 2;
  readonly lives = 3;
  private secret = 1;
  next: () => unknown = () => null;
  get score() { return 0; }
  restart(): void {}
}
`);
    const member = members([file]);
    expect(['speed', 'lives', 'secret', 'next', 'score', 'restart', 'nothing'].map((n) => member('Run', n))).toEqual(['field', 'readonly', 'private', 'function', 'getter', 'method', null]);
    const say = (name: string) => explain(parseTsc(`src/m.tsx(27,14): error TS2322: Type '{ ${name}: number; }' is not assignable to type 'IntrinsicAttributes & BehaviourInit<Run>'.
  Property '${name}' does not exist on type 'IntrinsicAttributes & BehaviourInit<Run>'.`)[0]!, { line: () => `    <Run ${name}={1} />`, exporter: () => null, member });
    expect(say('next')).toBe("src/m.tsx:27:14  <Run next>: Run's next holds a function, which reads as a method: type it so it may be null — next: (() => unknown) | null = null — and a tag sets it, as a scene or a prefab");
    expect(say('restart')).toBe('src/m.tsx:27:14  <Run restart>: restart is a method of Run, not a setting: a tag sets fields that hold data');
    expect(say('lives')).toBe('src/m.tsx:27:14  <Run lives>: lives is readonly on Run: a tag sets fields it can write');
  });
});

describe('scenoco check: overrides on a prefab tag', () => {
  const dir = join(import.meta.dirname, '..', '.tmp', `overrides-${process.pid}`);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("says a typo of what the prefab contains, and leaves a property it cannot know — three.js's — alone", () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'Walker.ts'), `export class Walker extends Behaviour { startCell = [0, 0]; private secret = 1; }\n`);
    writeFileSync(join(dir, 'prefabs.tsx'), `export const Player = prefab(() => (\n  <Mesh>\n    <MeshStandardMaterial color="#fff" />\n    <Walker />\n  </Mesh>\n));\n`);
    writeFileSync(join(dir, 'Main.tsx'), `export const Main = () => (\n  <Scene>\n    <Player position={[0, 0, 0]} startCel={[1, 7]} castShadow colour="#f00" secret={2} />\n  </Scene>\n);\n`);
    const said = checkOverrides([join(dir, 'Walker.ts'), join(dir, 'prefabs.tsx'), join(dir, 'Main.tsx')]);
    expect(said).toEqual([
      `${join(dir, 'Main.tsx')}:3:34  <Player startCel>: Player has nothing called startCel — did you mean startCell? (An attribute on a prefab's tag sets that copy's field or prop of that name.)`,
      `${join(dir, 'Main.tsx')}:3:63  <Player colour>: Player has nothing called colour — did you mean color? (An attribute on a prefab's tag sets that copy's field or prop of that name.)`,
    ]);
  });
});
