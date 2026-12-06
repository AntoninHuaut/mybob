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
  assert.equal(isOwnStaleHash('#p2:b', ['#p2:a', '#p2:b'], '#p2:b'), true);
  assert.equal(isOwnStaleHash('#p2:b', ['#p2:a', '#p2:b'], null), true);
});

test('a reload overtaken by a later write recognises its older own hash', () => {
  // The reload left with #p2:a, a debounced write published #p2:b before the page went away.
  assert.equal(isOwnStaleHash('#p2:a', ['#p2:a', '#p2:b'], '#p2:b'), true);
  assert.equal(isOwnStaleHash('#p2:a', ['#p2:a', '#p2:b'], ''), true);
});

test('going back to an older link of this tab is still a link', () => {
  assert.equal(isOwnStaleHash('#p2:a', ['#p2:a', '#p2:b'], '#p2:a'), false);
});

test('a hash this tab never published is a link', () => {
  assert.equal(isOwnStaleHash('#p2:z', ['#p2:a', '#p2:b'], '#p2:b'), false);
  assert.equal(isOwnStaleHash('#p2:a', [], null), false);
});

test('legacy #p1: hashes are recognised and rejected with a clear message', async () => {
  assert.equal(isLegacyShareLink('#p1:abc'), true);
  assert.equal(isShareLink('#p1:abc'), false);
  assert.equal(isLegacyShareLink('#p2:abc'), false);
  assert.equal(isShareLink('#p2:abc'), true);
  await assert.rejects(
    () => decodeShareLinkHash('#p1:abc'),
    new ShareLinkError(LEGACY_SHARE_LINK_MESSAGE),
  );
});
