/**
 * Overrides on a prefab's tag: `<Coin value={10} />` sets a field inside the copy, which the types cannot
 * see — they allow any name there, and the game refuses a wrong one only when the scene is built. This
 * says it before: an attribute the prefab neither takes nor contains, a typo away from one it does.
 *
 * What a prefab contains is read from the project's files: the props its function takes, the attributes
 * written inside it, and the public fields of the project's classes it places. A name that is none of
 * these and close to none — a three.js property, `visible`, `castShadow` — is not said: only a typo is.
 */
import { readFileSync } from 'node:fs';
import { parseSync } from 'rolldown/utils';
import { closest } from './types.js';

type Node = { type: string; start: number; end: number; [key: string]: unknown };

/** What the instance's own tag sets on its root, as Unity's instance Transform: never an override. */
const PLACED = new Set(['position', 'rotation', 'scale', 'name', 'key', 'ref', 'children']);

const parse = (file: string, code: string): Node | null => {
  const { program, errors } = parseSync(file, code, { lang: file.endsWith('x') ? 'tsx' : 'ts' }) as unknown as { program: Node; errors: unknown[] };
  return errors.length ? null : program;
};

function walk(node: unknown, visit: (n: Node) => void): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) return node.forEach((n) => walk(n, visit));
  const n = node as Node;
  if (typeof n.type === 'string') visit(n);
  for (const key of Object.keys(n)) if (key !== 'type' && key !== 'start' && key !== 'end') walk(n[key], visit);
}

const tagName = (opening: Node): string | null => {
  const name = opening.name as Node;
  return name?.type === 'JSXIdentifier' ? (name.name as string) : null;
};
const attrName = (attr: Node): string | null => (attr.type === 'JSXAttribute' && (attr.name as Node).type === 'JSXIdentifier' ? ((attr.name as Node).name as string) : null);

/** Every problem: `file:line:col  message`. */
export function checkOverrides(files: readonly string[]): string[] {
  const sources = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));
  const programs = new Map<string, Node>();
  for (const [f, code] of sources) {
    const p = parse(f, code);
    if (p) programs.set(f, p);
  }

  // The project's classes and their public fields and setters.
  const fields = new Map<string, Set<string>>();
  for (const program of programs.values()) {
    walk(program, (n) => {
      if (n.type !== 'ClassDeclaration' || !(n.id as Node | null)) return;
      const own = new Set<string>();
      for (const member of ((n.body as Node).body as Node[]) ?? []) {
        if (member.accessibility === 'private' || member.accessibility === 'protected') continue;
        const key = member.key as Node | undefined;
        if (key?.type !== 'Identifier') continue;
        if (member.type === 'PropertyDefinition' || (member.type === 'MethodDefinition' && member.kind === 'set')) own.add(key.name as string);
      }
      fields.set((n.id as Node).name as string, own);
    });
  }

  // The project's prefabs: what each takes and contains.
  const prefabs = new Map<string, { known: Set<string>; open: boolean }>();
  const later: [string, Node][] = [];
  for (const program of programs.values()) {
    walk(program, (n) => {
      if (n.type !== 'VariableDeclarator' || (n.id as Node).type !== 'Identifier') return;
      const init = n.init as Node | null;
      if (init?.type !== 'CallExpression' || (init.callee as Node).type !== 'Identifier' || (init.callee as Node).name !== 'prefab') return;
      const build = (init.arguments as Node[])[0];
      if (!build || !['ArrowFunctionExpression', 'FunctionExpression'].includes(build.type)) return;
      later.push([(n.id as Node).name as string, build]);
    });
  }
  for (const [name, build] of later) {
    const known = new Set<string>();
    let open = false;
    const param = (build.params as Node[])[0];
    if (param?.type === 'ObjectPattern') {
      for (const p of param.properties as Node[]) {
        const key = p.key as Node | undefined;
        if (key?.type === 'Identifier') known.add(key.name as string);
      }
    } else if (param) open = true; // ({ ...props }) or (props): it may read any name
    walk(build.body, (n) => {
      if (n.type !== 'JSXOpeningElement') return;
      const tag = tagName(n);
      if (tag && fields.has(tag)) for (const f of fields.get(tag)!) known.add(f);
      if (tag && later.some(([other]) => other === tag)) open = true; // a prefab inside: its own overrides
      for (const a of n.attributes as Node[]) {
        const attr = attrName(a);
        if (attr) known.add(attr.split('-')[0]!);
      }
    });
    prefabs.set(name, { known, open });
  }

  const problems: string[] = [];
  for (const [file, program] of programs) {
    if (!file.endsWith('.tsx')) continue;
    const code = sources.get(file)!;
    walk(program, (n) => {
      if (n.type !== 'JSXOpeningElement') return;
      const tag = tagName(n);
      const prefab = tag ? prefabs.get(tag) : undefined;
      if (!prefab || prefab.open) return;
      for (const a of n.attributes as Node[]) {
        const attr = attrName(a);
        if (!attr || PLACED.has(attr) || prefab.known.has(attr.split('-')[0]!)) continue;
        const near = closest(attr, [...prefab.known]);
        if (!near) continue;
        const before = code.slice(0, (a as Node).start).split('\n');
        problems.push(`${file}:${before.length}:${before.at(-1)!.length + 1}  <${tag} ${attr}>: ${tag} has nothing called ${attr} — did you mean ${near}? (An attribute on a prefab's tag sets that copy's field or prop of that name.)`);
      }
    });
  }
  return problems;
}
