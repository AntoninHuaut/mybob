import assert from 'node:assert/strict';
import test from 'node:test';
import { fingerprint, isBrowserTestInput } from '../scripts/e2e-fingerprint.mjs';

test('only documentation, unit tests and plan scripts are left out of the browser test inputs', () => {
  for (const path of [
    'docs/USAGE.md',
    'tests/sky.test.ts',
    '.agents/skills/mybob-issues/SKILL.md',
    'README.md',
    'scripts/check_site.py',
    '.github/renovate.json5',
  ])
    assert.equal(isBrowserTestInput(path), false, path);
  for (const path of [
    'src/main.ts',
    'src/assets/brand/README.md',
    'e2e/startup.ts',
    'public/projects/maison-atelier.json',
    'scripts/e2e-durations.json',
    '.github/workflows/ci.yml',
    'pnpm-lock.yaml',
    'some-new-file.md',
  ])
    assert.equal(isBrowserTestInput(path), true, path);
});

test('the fingerprint follows names and contents, not the listing order', () => {
  const files: Record<string, string> = { a: '1', b: '2', c: '2' };
  const of = (paths: string[], contents = files) => fingerprint(paths, (path) => contents[path]);
  assert.equal(of(['a', 'b']), of(['b', 'a']));
  assert.notEqual(of(['a', 'b']), of(['a', 'c']));
  assert.notEqual(of(['a', 'b']), of(['a', 'b'], { ...files, b: '3' }));
});
