/**
 * The type half of `scenoco check`: the project's own `tsc`, over its tsconfig, and its errors said as a
 * fix, first and short. A model reads the first words of an error and acts on them: tsc's own words are
 * a type dump whose answer — `Did you mean 'steps'?` — comes last, if at all. What is not recognised is
 * said as tsc said it, its first line.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export interface TscError {
  file: string;
  line: number;
  col: number;
  code: string;
  /** The message, its continuation lines joined with newlines. */
  text: string;
}

/** The project's `tsc --noEmit`, or null where it has no tsconfig.json or no typescript. */
export function runTsc(root: string): TscError[] | null {
  if (!existsSync(join(root, 'tsconfig.json'))) return null;
  let bin: string;
  try {
    const manifest = createRequire(join(root, 'package.json')).resolve('typescript/package.json');
    const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as { bin: string | Record<string, string> };
    bin = join(dirname(manifest), typeof pkg.bin === 'string' ? pkg.bin : pkg.bin.tsc!);
  } catch {
    return null;
  }
  // Whole types: a union of names cut short would not hold the one a typo meant.
  const r = spawnSync(process.execPath, [bin, '--noEmit', '-p', root, '--pretty', 'false', '--noErrorTruncation'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return parseTsc(`${r.stdout ?? ''}${r.stderr ?? ''}`);
}

/** tsc's plain output: `file(line,col): error TS1234: message`, then indented continuation lines. */
export function parseTsc(out: string): TscError[] {
  const errors: TscError[] = [];
  for (const line of out.split('\n')) {
    const m = line.match(/^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/);
    if (m) errors.push({ file: m[1]!, line: +m[2]!, col: +m[3]!, code: m[4]!, text: m[5]! });
    else if (/^\s/.test(line) && line.trim() && errors.length) errors.at(-1)!.text += `\n${line.trim()}`;
  }
  return errors;
}

/** What a rewrite may ask: a line of the source, and which module exports a name. */
export interface Context {
  /** The text of a line of a file, 1-based. */
  line(file: string, line: number): string;
  /** The module — 'three', '@scenoco-three/core', or a project file as './path' from `file` — exporting `name`, if one does. */
  exporter(name: string, file: string): string | null;
  /** What `name` is on the project's class `cls`, if the class declares it: why a tag cannot set it. */
  member?(cls: string, name: string): 'method' | 'readonly' | 'getter' | 'private' | 'function' | 'field' | null;
}

/** One error as a line to print: `file:line:col  fix`, or tsc's first line where nothing better is known. */
export function explain(e: TscError, ctx: Context): string | null {
  const at = `${e.file}:${e.line}:${e.col}`;
  const first = e.text.split('\n')[0]!;

  // An attribute the tag has no setting for: the tag, the attribute, and tsc's own suggestion first.
  const prop = e.text.match(/Property '(\w+)' does not exist on type '([^']*)'/);
  if (prop && ['TS2322', 'TS2353', 'TS2339'].includes(e.code) && !/JSX\.IntrinsicElements/.test(e.text)) {
    const source = ctx.line(e.file, e.line);
    const tag = e.text.match(/BehaviourInit<(\w+)>/)?.[1] ?? source.slice(0, e.col).match(/<(\w+)[^<]*$/)?.[1];
    if (tag && (/IntrinsicAttributes|BehaviourInit|Init</.test(prop[2]!) || source.includes(`<${tag}`))) {
      const guess = e.text.match(/Did you mean '(\w+)'\?/)?.[1];
      // A member the class has, that a tag cannot set: say what it is, not that it is missing.
      const kind = ctx.member?.(tag, prop[1]!);
      const why: Record<string, string> = {
        method: `${prop[1]} is a method of ${tag}, not a setting: a tag sets fields that hold data`,
        readonly: `${prop[1]} is readonly on ${tag}: a tag sets fields it can write`,
        getter: `${prop[1]} is a getter on ${tag}: a tag sets fields it can write — give it a setter, or make it a field`,
        private: `${prop[1]} is private to ${tag}: a tag sets public fields`,
        function: `${tag}'s ${prop[1]} holds a function, which reads as a method: type it so it may be null — ${prop[1]}: (() => unknown) | null = null — and a tag sets it, as a scene or a prefab`,
      };
      if (kind && why[kind]) return `${at}  <${tag} ${prop[1]}>: ${why[kind]}`;
      return `${at}  <${tag} ${prop[1]}>: ${tag} has no ${prop[1]}${guess ? ` — did you mean ${guess}?` : `. An attribute sets a public field or property of ${tag}, or a prop its prefab takes.`}`;
    }
  }

  // A lowercase tag: R3F's spelling. A tag here is a class, imported.
  const intrinsic = e.text.match(/Property '(\w+)' does not exist on type 'JSX\.IntrinsicElements'/);
  if (intrinsic) {
    const name = intrinsic[1]!;
    const cls = name[0]!.toUpperCase() + name.slice(1);
    const from = ctx.exporter(cls, e.file);
    return `${at}  <${name}>: a tag is a class you import, capitalised — <${cls}>${from ? `, with import { ${cls} } from '${from}'` : ''}`;
  }
  if (e.code === 'TS2786' && /^'[a-z]\w*' cannot be used as a JSX component/.test(first)) return null; // said with the tag above

  // A string that is not one of the names a call takes — a key, an axis, a button: the closest one.
  // The parameter's type runs to the end of the line: it may hold a quote of its own, the key "'".
  const arg = first.match(/Argument of type '"([^"]*)"' is not assignable to parameter of type '(.*)'\.?$/);
  if (arg) {
    const options = [...arg[2]!.matchAll(/"([^"]*)"/g)].map((m) => m[1]!);
    if (options.length >= 5) {
      const near = closest(arg[1]!, options);
      const what = options.includes('ArrowUp') || options.some((o) => /^left shift$/i.test(o)) ? 'no key is called' : 'there is no';
      return `${at}  ${what} '${arg[1]}'${near ? ` — did you mean '${near}'?` : ''}`;
    }
  }

  // A name from the wrong module: SceNoCo's from the renderer's, or the other way round.
  const member = e.text.match(/Module '"([^"]+)"' has no exported member '(\w+)'/);
  if (member) {
    const from = ctx.exporter(member[2]!, e.file);
    if (from && from !== member[1]) return `${at}  ${member[2]} is not in '${member[1]}': import { ${member[2]} } from '${from}'`;
  }

  // A name used and never imported.
  const missing = e.text.match(/^Cannot find name '(\w+)'/);
  if (missing) {
    const from = ctx.exporter(missing[1]!, e.file);
    if (from) return `${at}  ${missing[1]} is not imported: import { ${missing[1]} } from '${from}'`;
  }

  return `${at}  ${first.length > 240 ? `${first.slice(0, 240)}…` : first} (${e.code})`;
}

/** The closest of `options` to `word` within a typo's reach — two edits, a swap counting one — any case. */
export function closest(word: string, options: readonly string[]): string | null {
  let best: string | null = null;
  let bestDistance = Math.max(2, Math.floor(word.length / 4)) + 1;
  let bestCased = Infinity;
  for (const option of options) {
    const d = distance(word.toLowerCase(), option.toLowerCase());
    // Equally close, the one written most like it: 'ArowUp' means 'ArrowUp', not 'ARROWUP'.
    const cased = distance(word, option);
    if (d < bestDistance || (d === bestDistance && cased < bestCased)) {
      best = option;
      bestDistance = d;
      bestCased = cased;
    }
  }
  return best && best !== word ? best : null;
}

/** Optimal string alignment distance: insertions, deletions, substitutions and adjacent swaps. */
function distance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
}

/**
 * Which module exports a name: the project's own files first (`export class|const|function|type|interface`),
 * then the renderer's packages — the core and the renderer itself — imported once, as Node can.
 */
export async function exporters(root: string, files: readonly string[], packages: readonly string[]): Promise<Context['exporter']> {
  const own = new Map<string, string>();
  for (const file of files) {
    const code = readFileSync(file, 'utf8');
    for (const m of code.matchAll(/^export (?:abstract )?(?:class|const|function|type|interface|enum) (\w+)/gm)) if (!own.has(m[1]!)) own.set(m[1]!, file);
  }
  const names = new Map<string, Set<string>>();
  for (const name of packages) {
    try {
      names.set(name, new Set(Object.keys(await import(pathToFileURL(entry(root, name)).href))));
    } catch {
      // A package Node cannot load by itself (one that needs a page): its names are not offered.
    }
  }
  return (name, file) => {
    const local = own.get(name);
    if (local) {
      let rel = relativeModule(file, local);
      if (!rel.startsWith('.')) rel = `./${rel}`;
      return rel;
    }
    for (const [pkg, set] of names) if (set.has(name)) return pkg;
    return null;
  };
}

/** A package's entry for `import`, from its package.json's exports or main. */
function entry(root: string, name: string): string {
  const require = createRequire(join(root, 'package.json'));
  let manifest: string;
  try {
    manifest = require.resolve(`${name}/package.json`);
  } catch {
    return require.resolve(name);
  }
  const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as { exports?: unknown; module?: string; main?: string };
  const dot = (pkg.exports as Record<string, unknown> | undefined)?.['.'] ?? pkg.exports;
  const pick = (e: unknown): string | undefined => (typeof e === 'string' ? e : e && typeof e === 'object' ? pick((e as Record<string, unknown>).import ?? (e as Record<string, unknown>).default) : undefined);
  return join(dirname(manifest), pick(dot) ?? pkg.module ?? pkg.main ?? 'index.js');
}

function relativeModule(from: string, to: string): string {
  const a = dirname(from).split(/[\\/]/).filter(Boolean);
  const b = to.replace(/\.(tsx?|jsx?)$/, '').split(/[\\/]/).filter(Boolean);
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}

/** What a member is on a class the project declares: read from its text, as a person reads it. */
export function members(files: readonly string[]): NonNullable<Context['member']> {
  const sources = files.map((f) => readFileSync(f, 'utf8'));
  return (cls, name) => {
    for (const code of sources) {
      const start = code.search(new RegExp(`class ${cls}\\b[^{]*\\{`));
      if (start < 0) continue;
      // The class's body: to its closing brace at the start of a line.
      const body = code.slice(start, code.indexOf('\n}', start) + 2);
      const line = body.split('\n').find((l) => new RegExp(`^\\s+(?:(?:public|private|protected|readonly|static|override|get|set|async)\\s+)*#?${name}\\b\\s*[(:?=;<]`).test(l));
      if (!line) return null;
      if (/^\s+(?:private|protected)\b/.test(line) || line.trim().startsWith('#')) return 'private';
      if (/\bget\s/.test(line)) return 'getter';
      if (/\breadonly\s/.test(line)) return 'readonly';
      if (new RegExp(`${name}\\s*(?:<[^>]*>)?\\(`).test(line) && !/[:=]/.test(line.split('(')[0]!)) return 'method';
      if (/=>|\bFunction\b/.test(line)) return 'function';
      return 'field';
    }
    return null;
  };
}
