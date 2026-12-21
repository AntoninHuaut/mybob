import assert from 'node:assert/strict';
import test from 'node:test';
import { recoverMissingChunks } from '../src/app/missingChunk';

test('a script missing at start-up reloads the page a few times, never once it is in use', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stored = new Map<string, string>();
  const storage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  };
  /** One page view: its own window, the same session storage. */
  const visit = (starting: boolean) => {
    const page = new EventTarget();
    let reloads = 0;
    recoverMissingChunks(
      () => starting,
      () => reloads++,
      storage,
      page,
    );
    page.dispatchEvent(new Event('vite:preloadError'));
    page.dispatchEvent(new Event('vite:preloadError'));
    assert.equal(reloads, 0, 'the servers get a pause first');
    t.mock.timers.tick(20_000);
    return reloads;
  };
  assert.equal(visit(false), 0);
  assert.deepEqual([visit(true), visit(true), visit(true), visit(true)], [1, 1, 1, 0]);
});
