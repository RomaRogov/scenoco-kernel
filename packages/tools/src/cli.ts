/**
 * `scenoco check [dir...]` — the project's whole check in one command:
 *
 * - its types: the project's own `tsc --noEmit`, each error said as its fix where it is a common one
 *   (`types.ts`) — so a scene's rules are said beside them, not only once the types pass;
 * - its scenes: every `.tsx` file under the given folders (the current one by default) only declares
 *   (`scenes.ts`);
 * - overrides on a prefab's tag that are a typo away from what the prefab has (`overrides.ts`).
 *
 * `--no-types` leaves tsc out. Each renderer's tools package owns the `scenoco` command and runs this
 * with its preset: the packages a name may be imported from.
 */
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import process from 'node:process';
import { checkOverrides } from './overrides.js';
import { checkScene, tsxFiles } from './scenes.js';
import { explain, exporters, members, runTsc } from './types.js';

/** What a renderer's preset tells the check: SceNoCo's package for it, and the renderer's own. */
export interface CheckPreset {
  jsxImportSource: string;
  dedupe: readonly string[];
}

/** Runs `scenoco <args>` and answers the exit code. */
export async function run(args: readonly string[], preset?: CheckPreset): Promise<number> {
  const [command, ...rest] = args;
  if (command !== 'check') {
    console.error('usage: scenoco check [dir...] [--no-types]   — the types, and every .tsx file as a scene, which only declares');
    return command === undefined || command === '-h' || command === '--help' ? 0 : 1;
  }
  const root = process.cwd();
  const dirs = rest.filter((a) => !a.startsWith('--'));
  const under = (match?: RegExp) => (dirs.length ? dirs : ['.']).flatMap((dir) => [...tsxFiles(dir, match)]).map((f) => relative(root, f));
  const scenes = under();
  const sources = under(/\.tsx?$/);

  const problems: string[] = [];
  const types = rest.includes('--no-types') ? null : runTsc(root);
  if (types?.length) {
    const exporter = await exporters(root, sources, preset ? [preset.jsxImportSource, ...preset.dedupe] : []);
    const lines = new Map<string, string[]>();
    const line = (file: string, n: number) => {
      if (!lines.has(file)) {
        try {
          lines.set(file, readFileSync(file, 'utf8').split('\n'));
        } catch {
          lines.set(file, []);
        }
      }
      return lines.get(file)![n - 1] ?? '';
    };
    const member = members(sources);
    for (const e of types) {
      const said = explain(e, { line, exporter, member });
      if (said) problems.push(said);
    }
  }
  problems.push(...scenes.flatMap((file) => checkScene(file, readFileSync(file, 'utf8'))));
  problems.push(...checkOverrides(sources));

  const unique = [...new Set(problems)];
  for (const problem of unique) console.error(problem);
  if (!unique.length) return 0;
  console.error(`\n${unique.length} problem(s). A .tsx file is a scene: it declares, and behaviours (.ts) do the rest.`);
  return 1;
}
