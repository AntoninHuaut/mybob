import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { beforeEach } from 'node:test';
import type { HouseProject } from '../src/model/types';
import {
  discardUnreadableProjects,
  findProject,
  importedProjects,
  PROJECTS_KEY,
  restoreLibrary,
  saveImported,
  unreadableProjects,
  watchStaleProjects,
} from '../src/app/projectStore';

const demo = JSON.parse(
  readFileSync(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
) as HouseProject;
const project = (id: string): HouseProject => ({ ...demo, id, name: id });
const ids = () => importedProjects().map(({ id }) => id);

let stored: Map<string, string>;
let written: string[];
/** The key the browser refuses to write, as a full storage does. */
let refused: string | undefined;

beforeEach(() => {
  stored = new Map([
    [PROJECTS_KEY, JSON.stringify([project('a'), project('b')])],
    ['paint', 'red'],
    ['sun', 'south'],
  ]);
  written = [];
  refused = undefined;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem(key: string, value: string) {
        if (key === refused) throw new Error('Quota');
        written.push(key);
        stored.set(key, value);
      },
      removeItem: (key: string) => stored.delete(key),
    },
  });
  watchStaleProjects(() => {});
});

test('undoing a save gives back the list and the keys it changed, and touches no other', () => {
  restoreLibrary([demo]);
  const before = new Map(stored);
  const undo = saveImported([project('c')], ['paint', 'sun', 'new'], () => {
    localStorage.setItem('paint', 'blue');
    localStorage.setItem('new', 'x');
  });
  assert.deepEqual(ids(), ['c']);
  assert.equal(JSON.parse(stored.get(PROJECTS_KEY)!).length, 1);
  written = [];
  undo();
  assert.deepEqual(stored, before);
  assert.deepEqual(written, [PROJECTS_KEY, 'paint'], 'another tab hears of no other edit');
  assert.deepEqual(ids(), ['a', 'b']);
  // The list is known as stored: the next save is not taken for another tab's.
  saveImported([]);
});

test('a save the browser refuses changes nothing', () => {
  restoreLibrary([demo]);
  const before = new Map(stored);
  refused = PROJECTS_KEY;
  assert.throws(() => saveImported([], ['paint'], () => localStorage.removeItem('paint')), /Quota/);
  assert.deepEqual(stored, before);
  assert.deepEqual(ids(), ['a', 'b']);
});

test('an import takes the place of the bundled project of the same id', () => {
  restoreLibrary([demo]);
  const renamed = { ...demo, name: 'Mine' };
  const undo = saveImported([renamed]);
  assert.equal(findProject(demo.id), renamed);
  undo();
  assert.equal(findProject(demo.id), demo);
});

test('projects that could not be set aside are not overwritten', () => {
  const broken = '{"id":"broken"}';
  stored.set(PROJECTS_KEY, `[${broken}]`);
  refused = `${PROJECTS_KEY}:quarantine`;
  assert.equal(restoreLibrary([demo]), 1);
  assert.throws(() => saveImported([project('a')]), /quarantaine/);
  assert.equal(stored.get(PROJECTS_KEY), `[${broken}]`);
  assert.deepEqual(JSON.parse(unreadableProjects()), [{ id: 'broken' }]);
  assert.ok(discardUnreadableProjects());
  saveImported([project('a')]);
  assert.deepEqual(ids(), ['a']);
});

// Last: a tab that found another one's write saves nothing until it is reloaded.
test('the list another tab wrote is never overwritten', () => {
  restoreLibrary([demo]);
  let reported = 0;
  watchStaleProjects(() => reported++);
  const theirs = JSON.stringify([project('theirs')]);
  stored.set(PROJECTS_KEY, theirs);
  let wrote = false;
  const save = () => saveImported([], ['paint'], () => (wrote = true));
  assert.throws(save, /autre onglet/);
  assert.throws(save, /autre onglet/);
  assert.equal(stored.get(PROJECTS_KEY), theirs);
  assert.equal(wrote, false);
  assert.equal(reported, 2);
});
