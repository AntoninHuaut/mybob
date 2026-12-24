import assert from 'node:assert/strict';
import test from 'node:test';
import { createFurniture } from '../src/furniture/model';
import {
  furnishingStorageKey,
  LayoutSession,
  legacyFurnishingStorageKeys,
  readFurnishing,
  validateFurnishing,
  type Furnishing,
} from '../src/furniture/layouts';

function setup() {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const data = new Map<string, string>();
  let unavailable = false;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (unavailable) throw new Error('quota');
        data.set(key, value);
      },
    },
  });
  return {
    data,
    fail: (value: boolean) => {
      unavailable = value;
    },
    cleanup: () => {
      if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    },
  };
}

const inSession = (run: (session: LayoutSession, storage: ReturnType<typeof setup>) => void) => {
  const storage = setup();
  try {
    run(new LayoutSession(), storage);
  } finally {
    storage.cleanup();
  }
};
const sofa = createFurniture({ id: 'sofa', kind: 'sofa', width: 2.123456, position: [3, 3] });
const desk = createFurniture({ id: 'desk', kind: 'desk', position: [4, 4] });
/** What a version with variants stored and exported: the second one was on screen. */
const oldBook = (version: 1 | 2) => ({
  version,
  activeId: 'b',
  variants: [
    { id: 'a', name: 'A', levels: { ground: [desk] } },
    {
      id: 'b',
      name: 'B',
      levels: { ground: [{ ...sofa, sectionId: 's' }] },
      sections: { ground: [{ id: 's', name: 'Salon' }] },
    },
  ],
});

test('an older variant book keeps its active variant only, from storage or from a file', () =>
  inSession((session, { data }) => {
    for (const version of [1, 2] as const) {
      const read = readFurnishing({ version, variants: oldBook(version) }, ['ground']);
      assert.deepEqual(
        read.levels.ground.map(({ id }) => id),
        ['sofa'],
      );
      assert.deepEqual(read.sections, { ground: [{ id: 's', name: 'Salon' }] });
    }
    const [v2, v1] = legacyFurnishingStorageKeys('house');
    data.set(v1, JSON.stringify({ ...oldBook(1), activeId: 'a' }));
    data.set(v2, JSON.stringify(oldBook(2)));
    session.register('house', ['ground']);
    assert.equal(session.load('house', 'ground')[0].id, 'sofa', 'the newest book wins');
    session.save('house', 'ground', [desk]);
    assert.equal(JSON.parse(data.get(furnishingStorageKey('house'))!).version, 3);
    const reloaded = new LayoutSession();
    reloaded.register('house', ['ground']);
    assert.equal(reloaded.load('house', 'ground')[0].id, 'desk');
  }));

test('a layout keeps exact values across reloads, and gives copies away', () =>
  inSession((session, { data }) => {
    session.register('house', ['ground', 'upstairs']);
    assert.equal(session.load('house', 'ground').length, 0);
    assert.equal(data.has(furnishingStorageKey('house')), false);
    session.save('house', 'ground', [sofa]);
    session.save('house', 'upstairs', [desk]);
    const restored = new LayoutSession();
    restored.register('house', ['ground', 'upstairs']);
    assert.equal(restored.load('house', 'upstairs').length, 1);
    restored.load('house', 'ground')[0].width = 100;
    restored.furnishing('house').levels.ground[0].width = 100;
    assert.equal(restored.load('house', 'ground')[0].width, 2.123456);
  }));

test('failed writes remain exportable across project switches and replacement rollback', () =>
  inSession((session, { fail }) => {
    session.register('one', ['ground']);
    session.register('two', ['ground']);
    fail(true);
    assert.throws(() => session.save('one', 'ground', [sofa]), /non sauvegardé/);
    assert.deepEqual(session.unsavedProjectIds, ['one']);
    assert.deepEqual(session.load('two', 'ground'), []);
    assert.equal(session.furnishing('one').levels.ground[0].id, 'sofa');
    const previous = session.capture('one');
    session.install('one', { version: 3, levels: { ground: [] } });
    session.restore('one', previous);
    assert.equal(session.load('one', 'ground')[0].id, 'sofa');
    assert.equal(session.hasUnsaved, true);
    fail(false);
    session.save('one', 'ground', session.load('one', 'ground'));
    assert.equal(session.hasUnsaved, false);
  }));

test('a furnishing rejects a bad version, bad furniture, unknown levels and sections', () => {
  const good = { version: 3, levels: { ground: [] } };
  assert.deepEqual(validateFurnishing(good, ['ground', 'new']).levels, { ground: [], new: [] });
  for (const bad of [
    null,
    { ...good, version: 4 },
    { version: 3 },
    { ...good, levels: { unknown: [] } },
    { ...good, levels: { ground: [null] } },
    { ...good, sections: { unknown: [{ id: 's', name: 'Salon' }] } },
    {
      ...good,
      levels: { ground: [{ ...sofa, sectionId: 'missing' }] },
      sections: { ground: [{ id: 's', name: 'Salon' }] },
    },
  ])
    assert.throws(() => validateFurnishing(bad, ['ground']));
  assert.throws(() => readFurnishing({ version: 2 }, ['ground']), /ancienne version/);
});

test('bundled default furniture is used only while storage is empty', () =>
  inSession((session) => {
    const defaults: Furnishing = { version: 3, levels: { ground: [sofa], upper: [desk] } };
    session.register('demo', ['ground', 'upper'], defaults);
    assert.equal(session.load('demo', 'upper')[0].id, 'desk');
    session.save('demo', 'ground', []);
    const reloaded = new LayoutSession();
    reloaded.register('demo', ['ground', 'upper'], defaults);
    assert.deepEqual(reloaded.load('demo', 'ground'), []);
    assert.equal(reloaded.load('demo', 'upper')[0].id, 'desk');
  }));

test('sections persist per level, reject a dangling sectionId and follow the levels', () =>
  inSession((session) => {
    session.register('house', ['ground', 'upper']);
    const sections = [
      { id: 'sec-1', name: 'Salon' },
      { id: 'sec-2', name: 'Salle à manger' },
    ];
    const seat = { ...sofa, sectionId: 'sec-1' };
    session.save('house', 'ground', [seat], sections);
    assert.deepEqual(session.loadSections('house', 'upper'), []);
    assert.throws(
      () => session.save('house', 'ground', [{ ...seat, sectionId: 'missing' }], sections),
      /section introuvable/,
    );
    const reloaded = new LayoutSession();
    reloaded.register('house', ['ground', 'upper']);
    assert.deepEqual(reloaded.loadSections('house', 'ground'), sections);
    assert.equal(reloaded.load('house', 'ground')[0].sectionId, 'sec-1');
    reloaded.save('house', 'ground', [sofa], []);
    assert.equal(reloaded.furnishing('house').sections, undefined);
    reloaded.register('house', ['ground', 'attic']);
    assert.deepEqual(Object.keys(reloaded.furnishing('house').levels), ['ground', 'attic']);
  }));
test('undo retrieves a split set from every destination', () =>
  inSession((s) => {
    s.register('p', ['a', 'b', 'c']);
    s.save('p', 'b', [desk]);
    s.save('p', 'c', [sofa]);
    const items = [desk, sofa].map((i) => ({ ...i, groupId: 'g' }));
    s.save('p', 'a', items, [], { levelId: 'b', items, undone: true });
    assert.deepEqual(s.load('p', 'c'), []);
    assert.deepEqual(s.load('p', 'b'), []);
  }));
