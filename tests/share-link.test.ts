import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodeShareLinkHash,
  isLegacyShareLink,
  isOwnStaleHash,
  isShareLink,
  LEGACY_SHARE_LINK_MESSAGE,
  ShareLinkError,
} from '../src/model/shareLink';

test('the last published hash is the tab’s own, whatever the page showed when left', () => {
  assert.equal(isOwnStaleHash('#p3:b', ['#p3:a', '#p3:b'], '#p3:b'), true);
  assert.equal(isOwnStaleHash('#p3:b', ['#p3:a', '#p3:b'], null), true);
});

test('a reload overtaken by a later write recognises its older own hash', () => {
  // The reload left with #p3:a, a debounced write published #p3:b before the page went away.
  assert.equal(isOwnStaleHash('#p3:a', ['#p3:a', '#p3:b'], '#p3:b'), true);
  assert.equal(isOwnStaleHash('#p3:a', ['#p3:a', '#p3:b'], ''), true);
});

test('going back to an older link of this tab is still a link', () => {
  assert.equal(isOwnStaleHash('#p3:a', ['#p3:a', '#p3:b'], '#p3:a'), false);
});

test('a hash this tab never published is a link', () => {
  assert.equal(isOwnStaleHash('#p3:z', ['#p3:a', '#p3:b'], '#p3:b'), false);
  assert.equal(isOwnStaleHash('#p3:a', [], null), false);
});

test('a #p2: link is an older format, rejected with the same message', async () => {
  assert.equal(isLegacyShareLink('#p2:abc'), true);
  assert.equal(isShareLink('#p2:abc'), false);
  await assert.rejects(
    () => decodeShareLinkHash('#p2:abc'),
    new ShareLinkError(LEGACY_SHARE_LINK_MESSAGE),
  );
});

test('legacy #p1: hashes are recognised and rejected with a clear message', async () => {
  assert.equal(isLegacyShareLink('#p1:abc'), true);
  assert.equal(isShareLink('#p1:abc'), false);
  assert.equal(isLegacyShareLink('#p3:abc'), false);
  assert.equal(isShareLink('#p3:abc'), true);
  await assert.rejects(
    () => decodeShareLinkHash('#p1:abc'),
    new ShareLinkError(LEGACY_SHARE_LINK_MESSAGE),
  );
});
