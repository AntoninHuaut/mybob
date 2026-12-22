import assert from 'node:assert/strict';
import test from 'node:test';
import { checkedOutFiles, fingerprint } from '../scripts/e2e-fingerprint.mjs';

test('only files left out of the sparse checkout escape the fingerprint', () => {
  const listing = 'H src/main.ts\0S docs/USAGE.md\0H Some file.md\0';
  assert.deepEqual(checkedOutFiles(listing), ['src/main.ts', 'Some file.md']);
});

test('the fingerprint follows names and contents, not the listing order', () => {
  const files: Record<string, string> = { a: '1', b: '2', c: '2' };
  const of = (paths: string[], contents = files) => fingerprint(paths, (path) => contents[path]);
  assert.equal(of(['a', 'b']), of(['b', 'a']));
  assert.notEqual(of(['a', 'b']), of(['a', 'c']));
  assert.notEqual(of(['a', 'b']), of(['a', 'b'], { ...files, b: '3' }));
});
