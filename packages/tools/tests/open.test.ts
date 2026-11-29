import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { openFile } from '../src/open.js';

// Its own folder, per run: test files run side by side, and each removes only what it made.
const root = new URL(`./.tmp/open-${process.pid}/`, import.meta.url).pathname;
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('opening a file from the editor', () => {
  it('runs the project’s command with the place filled in, and refuses anything outside the project', async () => {
    mkdirSync(`${root}src`, { recursive: true });
    const scene = `${root}src/Open.tsx`;
    writeFileSync(scene, 'export const Open = () => null;\n');
    const out = `${root}opened.txt`;
    const record = `node -e "require('fs').writeFileSync(process.argv[1], process.argv.slice(2).join(' '))" ${out} {file}:{line}:{col}`;
    await openFile(root.replace(/\/$/, ''), scene, 4, 7, 'custom', record);
    expect(readFileSync(out, 'utf8')).toBe(`${scene}:4:7`);

    await expect(openFile(root, '/etc/hosts', 1, 1, 'custom', record)).rejects.toThrow(/not a file of this project/);
    await expect(openFile(root, scene, 1, 1, 'custom', null)).rejects.toThrow(/set scenoco\(\{ editor/);
    await expect(openFile(root, scene, 1, 1, 'custom', 'no-such-editor {file}')).rejects.toThrow(/not a command on the dev server's PATH/);
  });
});
