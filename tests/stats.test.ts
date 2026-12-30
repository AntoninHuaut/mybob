import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import {
  beforeSend,
  initStats,
  sanitizeUrl,
  trackEvent,
  trackPageView,
  UMAMI_DOMAINS,
} from '../src/stats';

test('beforeSend aborts any request whose URL still carries a #p share fragment', () => {
  assert.equal(beforeSend('event', { url: '/app#p4:secretHousePayload' }), false);
  assert.equal(beforeSend('event', { url: '/app#p1:legacyPayload' }), false);
  assert.equal(beforeSend('event', { url: 'https://mybob.antoninhuaut.fr/app#p4:abc' }), false);
});

test('beforeSend reduces clean URLs to pathname + allowlisted utm_* params and strips share referrers', () => {
  const payload = beforeSend('event', {
    url: 'https://mybob.antoninhuaut.fr/app?nouveau=1&utm_source=forum&foo=bar#section',
    referrer: 'https://mybob.antoninhuaut.fr/app#p4:secret',
  });
  assert.notEqual(payload, false);
  if (payload !== false) {
    assert.equal(payload.url, '/app?utm_source=forum');
    assert.equal(payload.referrer, '');
  }
  assert.equal(sanitizeUrl('/?utm_campaign=launch&secret=1'), '/?utm_campaign=launch');
});

test('initStats injects Umami with strict privacy attributes and never throws when umami is blocked', () => {
  const window = new Window({ url: 'https://mybob.antoninhuaut.fr/' });
  const script = initStats({
    scriptUrl: 'https://umami.antoninhuaut.fr/script.js',
    websiteId: 'site-123',
    doc: window.document as unknown as Document,
    win: {},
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
