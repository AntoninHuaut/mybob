import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSidebarOpen, parseSidebarStyle, serializeSidebarOpen } from '../src/ui/sidebarState';

test('sidebar defaults to collapsed on first visit and parses persisted values', () => {
  assert.equal(parseSidebarOpen(null), false);
  assert.equal(parseSidebarOpen('collapsed'), false);
  assert.equal(parseSidebarOpen('invalid'), false);
  assert.equal(parseSidebarOpen('open'), true);
  assert.equal(serializeSidebarOpen(true), 'open');
  assert.equal(serializeSidebarOpen(false), 'collapsed');
});

test('collapsed sidebar style defaults to pill and accepts rail', () => {
  assert.equal(parseSidebarStyle(null), 'pill');
  assert.equal(parseSidebarStyle('pill'), 'pill');
  assert.equal(parseSidebarStyle('unknown'), 'pill');
  assert.equal(parseSidebarStyle('rail'), 'rail');
});
