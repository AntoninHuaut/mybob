import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import {
  beforeSend,
  initStats,
  isStatsDisabled,
  sanitizeUrl,
  setStatsDisabled,
  trackEvent,
  trackPageView,
  UMAMI_DISABLED_KEY,
  UMAMI_DOMAINS,
} from '../src/stats';

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

test('beforeSend aborts any request whose URL still carries a #p share fragment', () => {
  const storage = memoryStorage();
  assert.equal(beforeSend('event', { url: '/app#p4:secretHousePayload' }, storage), false);
  assert.equal(beforeSend('event', { url: '/app#p1:legacyPayload' }, storage), false);
  assert.equal(
    beforeSend('event', { url: 'https://mybob.antoninhuaut.fr/app#p4:abc' }, storage),
    false,
  );
});

test('beforeSend reduces clean URLs to pathname + allowlisted utm_* params and strips share referrers', () => {
  const storage = memoryStorage();
  const payload = beforeSend(
    'event',
    {
      url: 'https://mybob.antoninhuaut.fr/app?nouveau=1&utm_source=forum&foo=bar#section',
      referrer: 'https://mybob.antoninhuaut.fr/app#p4:secret',
    },
    storage,
  );
  assert.notEqual(payload, false);
  if (payload !== false) {
    assert.equal(payload.url, '/app?utm_source=forum');
    assert.equal(payload.referrer, '');
  }
  assert.equal(sanitizeUrl('/?utm_campaign=launch&secret=1'), '/?utm_campaign=launch');
});

test('opt-out toggle stops script injection and aborts beforeSend', () => {
  const storage = memoryStorage();
  assert.equal(isStatsDisabled(storage), false);
  setStatsDisabled(true, storage);
  assert.equal(isStatsDisabled(storage), true);
  assert.equal(storage.getItem(UMAMI_DISABLED_KEY), '1');
  assert.equal(beforeSend('event', { url: '/' }, storage), false);

  const window = new Window({ url: 'https://mybob.antoninhuaut.fr/' });
  const script = initStats({
    scriptUrl: 'https://umami.antoninhuaut.fr/script.js',
    websiteId: 'site-123',
    doc: window.document as unknown as Document,
    win: {},
    storage,
  });
  assert.equal(script, undefined);

  setStatsDisabled(false, storage);
  assert.equal(isStatsDisabled(storage), false);
});

test('initStats injects Umami with strict privacy attributes and never throws when umami is blocked', () => {
  const window = new Window({ url: 'https://mybob.antoninhuaut.fr/' });
  const storage = memoryStorage();
  const script = initStats({
    scriptUrl: 'https://umami.antoninhuaut.fr/script.js',
    websiteId: 'site-123',
    doc: window.document as unknown as Document,
    win: {},
    storage,
  });
  assert.ok(script);
  assert.equal(script.getAttribute('data-website-id'), 'site-123');
  assert.equal(script.getAttribute('data-auto-track'), 'false');
  assert.equal(script.getAttribute('data-exclude-hash'), 'true');
  assert.equal(script.getAttribute('data-domains'), UMAMI_DOMAINS);
  assert.equal(script.getAttribute('data-before-send'), 'mybobBeforeSend');

  assert.doesNotThrow(() => trackPageView('/'));
  assert.doesNotThrow(() => trackEvent('demo-open'));
});
