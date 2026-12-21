import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import {
  clearQuarantine,
  loadBundledProjects,
  quarantineExport,
  quarantinedEntries,
  restoreProjects,
} from '../src/projectStorage';
import type { HouseProject } from '../src/model/types';

const KEY = 'maison-atelier:projects:v1';
const validate = (value: unknown): HouseProject => {
  const p = value as { id?: string; schemaVersion?: number };
  if (p?.schemaVersion !== 1) throw new Error('schéma inconnu');
  return p as unknown as HouseProject;
};

test('an unreadable entry survives in quarantine, outside the rewritten key', () => {
  const storage = new Window().localStorage as unknown as Storage;
  storage.setItem(
    KEY,
    JSON.stringify([
      { id: 'garde', schemaVersion: 1 },
      { id: 'futur', schemaVersion: 2 },
    ]),
  );
  const restored = restoreProjects(storage, KEY, validate);
  assert.deepEqual(
    restored.projects.map((p) => p.id),
    ['garde'],
  );
  assert.equal(restored.unreadable, 1);
  // Simulates import / rename / delete: the main key is rewritten without the entry.
  storage.setItem(KEY, JSON.stringify(restored.projects));
  storage.setItem(KEY, JSON.stringify([]));
  const kept = quarantinedEntries(storage, KEY);
  assert.deepEqual(
    kept.map((entry) => JSON.parse(entry).id),
    ['futur'],
  );
  // A restart does not duplicate the quarantine.
  restoreProjects(storage, KEY, validate);
  assert.equal(quarantinedEntries(storage, KEY).length, 1);
});

test('a truncated JSON is kept byte for byte', () => {
  const storage = new Window().localStorage as unknown as Storage;
  const truncated = '[{"id":"a","schemaVersion":1},{"id":"b"';
  storage.setItem(KEY, truncated);
  const restored = restoreProjects(storage, KEY, validate);
  assert.equal(restored.projects.length, 0);
  assert.deepEqual(quarantinedEntries(storage, KEY), [truncated]);
});

test('a rejected entry followed by 50 valid entries restores all 50 valid projects', () => {
  const storage = new Window().localStorage as unknown as Storage;
  storage.setItem(
    KEY,
    JSON.stringify([
      { id: 'bad-0', schemaVersion: 2 },
      ...Array.from({ length: 50 }, (_, i) => ({ id: `ok-${i}`, schemaVersion: 1 })),
    ]),
  );
  const restored = restoreProjects(storage, KEY, validate);
  assert.equal(restored.projects.length, 50);
  assert.equal(restored.quarantined, 1);
  assert.equal(restored.unreadable, 1);
});

test('a durable quarantine remains reported after the main key is rewritten and restarted', () => {
  const storage = new Window().localStorage as unknown as Storage;
  storage.setItem(
    KEY,
    JSON.stringify([
      { id: 'garde', schemaVersion: 1 },
      { id: 'futur', schemaVersion: 2 },
    ]),
  );
  restoreProjects(storage, KEY, validate);
  storage.setItem(KEY, JSON.stringify([{ id: 'garde', schemaVersion: 1 }]));
  const second = restoreProjects(storage, KEY, validate);
  assert.equal(second.unreadable, 0);
  assert.equal(second.quarantined, 1);
});

test('when quarantine setItem fails, rejected entries stay unpersisted and exportable without claiming persistence', () => {
  const backing = new Map<string, string>();
  backing.set(
    KEY,
    JSON.stringify([
      { id: 'garde', schemaVersion: 1 },
      { id: 'futur', schemaVersion: 2 },
    ]),
  );
  const storage = {
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (k.endsWith(':quarantine')) throw new DOMException('QuotaExceededError');
      backing.set(k, v);
    },
    removeItem: (k: string) => {
      backing.delete(k);
    },
  } as unknown as Storage;

  const restored = restoreProjects(storage, KEY, validate);
  assert.equal(restored.quarantined, 0);
  assert.equal(restored.unpersisted.length, 1);
  assert.deepEqual(
    JSON.parse(quarantineExport(storage, KEY, restored.unpersisted)).map(
      (e: { id: string }) => e.id,
    ),
    ['futur'],
  );
});

test('clearQuarantine returns false when removeItem fails and true when it succeeds', () => {
  const backing = new Map<string, string>([[KEY + ':quarantine', JSON.stringify(['{"id":"x"}'])]]);
  const failing = {
    getItem: (k: string) => backing.get(k) ?? null,
    removeItem: () => {
      throw new Error('denied');
    },
  } as unknown as Storage;
  assert.equal(clearQuarantine(failing, KEY), false);
  assert.equal(quarantinedEntries(failing, KEY).length, 1);

  const working = {
    getItem: (k: string) => backing.get(k) ?? null,
    removeItem: (k: string) => backing.delete(k),
  } as unknown as Storage;
  assert.equal(clearQuarantine(working, KEY), true);
  assert.equal(quarantinedEntries(working, KEY).length, 0);
});

test('the rescue file returns readable entries as JSON and the rest as raw text', () => {
  const storage = new Window().localStorage as unknown as Storage;
  storage.setItem(
    KEY + ':quarantine',
    JSON.stringify(['{"id":"futur","schemaVersion":2}', '[{"id":"b"']),
  );
  assert.deepEqual(JSON.parse(quarantineExport(storage, KEY)), [
    { id: 'futur', schemaVersion: 2 },
    '[{"id":"b"',
  ]);
  clearQuarantine(storage, KEY);
  assert.deepEqual(quarantinedEntries(storage, KEY), []);
});

test('loadBundledProjects skips missing, non-JSON and invalid project files without throwing', async () => {
  const responses: Record<string, () => Promise<Response>> = {
    '/projects/missing.json': async () => new Response('Not found', { status: 404 }),
    '/projects/html.json': async () => new Response('<!doctype html>', { status: 200 }),
    '/projects/bad.json': async () => new Response(JSON.stringify({ id: '' }), { status: 200 }),
    '/projects/ok.json': async () => new Response(JSON.stringify({ id: 'ok' }), { status: 200 }),
  };
  const fetcher = (async (url: string | URL | Request) => responses[String(url)]()) as typeof fetch;
  const result = await loadBundledProjects(
    ['/projects/missing.json', '/projects/html.json', '/projects/bad.json', '/projects/ok.json'],
    (raw) => {
      const value = raw as { id?: string };
      if (!value?.id) throw new Error('invalid');
      return value as { id: string };
    },
    fetcher,
  );
  assert.deepEqual(result.projects, [{ id: 'ok' }]);
  assert.equal(result.failed, 3);
});
