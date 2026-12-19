import assert from 'node:assert/strict';
import test from 'node:test';
import { createFurniture } from '../src/furniture/model';
import {
  validateVariantBook,
  VariantSession,
  legacyVariantsStorageKey,
  variantsStorageKey,
  type VariantBook,
} from '../src/furniture/variants';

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

test('deleting a variant keeps the other layouts and always leaves one active', () => {
  const { cleanup } = setup();
  try {
    const session = new VariantSession();
    session.register('house', ['ground', 'upper']);
    const sofa = createFurniture({ id: 'sofa', kind: 'sofa' });
    session.save('house', 'upper', [sofa]);
    session.duplicate('house', 'Alternative');
    session.save('house', 'upper', []);
    session.deleteActive('house');
    assert.equal(session.active('house').name, 'Aménagement initial');
    assert.equal(session.load('house', 'upper')[0].id, 'sofa');
    assert.throws(() => session.deleteActive('house'), /au moins une variante/);
    const restored = new VariantSession();
    restored.register('house', ['ground', 'upper']);
    assert.equal(restored.book('house').variants.length, 1);
    assert.equal(restored.load('house', 'upper')[0].id, 'sofa');
  } finally {
    cleanup();
  }
});

test('a book saved under the v1 key is upgraded on load and rewritten under v2', () => {
  const { data, cleanup } = setup();
  try {
    data.set(
      legacyVariantsStorageKey('house'),
      JSON.stringify({
        version: 1,
        activeId: 'a',
        variants: [{ id: 'a', name: 'A', levels: { ground: [] } }],
      }),
    );
    const session = new VariantSession();
    session.register('house', ['ground']);
    assert.equal(session.book('house').version, 2);
    session.save('house', 'ground', [createFurniture({ kind: 'tv' })]);
    assert.ok(data.has(variantsStorageKey('house')));
  } finally {
    cleanup();
  }
});

test('variants retain precise independent layouts across selections and reloads', () => {
  const { data, cleanup } = setup();
  try {
    const sofa = createFurniture({ id: 'sofa', kind: 'sofa', width: 2.123456, position: [3, 3] });
    const desk = createFurniture({ id: 'desk', kind: 'desk', position: [4, 4] });
    const session = new VariantSession();
    session.register('house', ['ground', 'upstairs']);
    assert.equal(data.has(variantsStorageKey('house')), false);
    session.save('house', 'ground', [sofa]);
    session.save('house', 'upstairs', [desk]);
    assert.equal(session.load('house', 'ground')[0].width, 2.123456);
    session.duplicate('house', 'Option B');
    const optionB = session.active('house').id;
    session.save('house', 'ground', [{ ...sofa, position: [5, 3] }]);
    session.save('house', 'upstairs', []);
    session.select('house', 'initial');
    assert.deepEqual(session.load('house', 'ground')[0].position, [3, 3]);
    assert.equal(session.load('house', 'upstairs').length, 1);
    session.select('house', optionB);
    assert.deepEqual(session.load('house', 'ground')[0].position, [5, 3]);
    assert.equal(session.load('house', 'upstairs').length, 0);
    const restored = new VariantSession();
    restored.register('house', ['ground', 'upstairs']);
    assert.equal(restored.active('house').name, 'Option B');
    assert.equal(restored.load('house', 'ground')[0].width, 2.123456);
    const returned = restored.load('house', 'ground');
    returned[0].width = 100;
    assert.equal(restored.load('house', 'ground')[0].width, 2.123456);
  } finally {
    cleanup();
  }
});

test('failed variant writes remain exportable across project switches and explicit replacement rollback', () => {
  const { fail, cleanup } = setup();
  try {
    const session = new VariantSession();
    session.register('one', ['ground']);
    session.register('two', ['ground']);
    const sofa = createFurniture({ kind: 'sofa' });
    fail(true);
    assert.throws(() => session.save('one', 'ground', [sofa]), /non sauvegardée/);
    assert.deepEqual(session.unsavedProjectIds, ['one']);
    assert.deepEqual(session.load('two', 'ground'), []);
    assert.equal(session.load('one', 'ground')[0].id, sofa.id);
    assert.throws(() => session.duplicate('one', 'Essai'), /non sauvegardée/);
    assert.equal(session.book('one').variants.length, 2);
    const exported = JSON.parse(JSON.stringify(session.book('one')));
    assert.equal(
      validateVariantBook(exported, ['ground']).variants[1].levels.ground[0].id,
      sofa.id,
    );
    const previous = session.capture('one');
    session.install('one', {
      version: 2,
      activeId: 'empty',
      variants: [{ id: 'empty', name: 'Import', levels: { ground: [] } }],
    });
    session.restore('one', previous);
    assert.equal(session.active('one').name, 'Essai');
    assert.equal(session.hasUnsaved, true);
    assert.throws(() => session.save('two', 'ground', [sofa]), /non sauvegardée/);
    fail(false);
    session.save('one', 'ground', session.load('one', 'ground'));
    assert.deepEqual(session.unsavedProjectIds, ['two']);
    session.save('two', 'ground', session.load('two', 'ground'));
    assert.equal(session.hasUnsaved, false);
  } finally {
    cleanup();
  }
});

test('variant JSON rejects malformed identity, active IDs, furniture and unknown levels', () => {
  const book = {
    version: 2,
    activeId: 'a',
    variants: [{ id: 'a', name: 'A', levels: { ground: [] } }],
  };
  assert.doesNotThrow(() => validateVariantBook(book, ['ground']));
  for (const bad of [
    null,
    { ...book, version: 3 },
    { ...book, activeId: 'missing' },
    { ...book, variants: [...book.variants, ...book.variants] },
    { ...book, variants: [{ id: 'a', name: '', levels: { ground: [] } }] },
    { ...book, variants: [{ id: 'a', name: 'A', levels: { unknown: [] } }] },
    { ...book, variants: [{ id: 'a', name: 'A', levels: { ground: [null] } }] },
  ])
    assert.throws(() => validateVariantBook(bad, ['ground']));
});

test('prepareImport accepts valid variant books and rejects imports without variants', () => {
  const { cleanup } = setup();
  try {
    const session = new VariantSession();
    session.register('house', ['ground', 'new-level']);
    const sofa = createFurniture({ kind: 'sofa' });
    const valid: VariantBook = {
      version: 2,
      activeId: 'initial',
      variants: [
        { id: 'initial', name: 'Aménagement initial', levels: { ground: [sofa], 'new-level': [] } },
      ],
    };
    const roundtrip = session.prepareImport('house', ['ground', 'new-level'], valid);
    assert.deepEqual(roundtrip, valid);
    assert.throws(() => session.prepareImport('house', ['ground', 'new-level'], undefined));
    assert.throws(() =>
      session.prepareImport('house', ['ground', 'new-level'], { levels: { ground: [] } }),
    );
  } finally {
    cleanup();
  }
});

test('bundled default furniture seeds the initial variant only when storage is empty', () => {
  const { cleanup } = setup();
  try {
    const sofa = createFurniture({ id: 'demo-sofa', kind: 'sofa', position: [3, 3] });
    const bed = createFurniture({ id: 'demo-bed', kind: 'bed', position: [2, 2] });
    const defaults: VariantBook = {
      version: 2,
      activeId: 'initial',
      variants: [
        { id: 'initial', name: 'Aménagement initial', levels: { ground: [sofa], upper: [bed] } },
      ],
    };
    const session = new VariantSession();
    session.register('demo', ['ground', 'upper'], defaults);
    assert.equal(session.load('demo', 'ground')[0].id, 'demo-sofa');
    assert.equal(session.load('demo', 'upper')[0].id, 'demo-bed');
    // User edits persist and take precedence over bundled defaults on reload.
    session.save('demo', 'ground', []);
    const reloaded = new VariantSession();
    reloaded.register('demo', ['ground', 'upper'], defaults);
    assert.deepEqual(reloaded.load('demo', 'ground'), []);
    assert.equal(reloaded.load('demo', 'upper')[0].id, 'demo-bed');
  } finally {
    cleanup();
  }
});

test('sections persist per variant and level, reject dangling sectionId, and clone on duplicate', () => {
  const { cleanup } = setup();
  try {
    const session = new VariantSession();
    session.register('house', ['ground', 'upper']);
    const sections = [
      { id: 'sec-1', name: 'Salon' },
      { id: 'sec-2', name: 'Salle à manger' },
    ];
    const sofa = createFurniture({ id: 'sofa', kind: 'sofa', sectionId: 'sec-1' });
    session.save('house', 'ground', [sofa], sections);
    assert.deepEqual(session.loadSections('house', 'ground'), sections);
    assert.deepEqual(session.loadSections('house', 'upper'), []);
    assert.equal(session.active('house').sections?.upper, undefined);

    // Dangling sectionId on save or validateVariantBook is rejected.
    assert.throws(
      () => session.save('house', 'ground', [{ ...sofa, sectionId: 'missing' }], sections),
      /section introuvable/,
    );
    assert.throws(() =>
      validateVariantBook(
        {
          version: 2,
          activeId: 'a',
          variants: [
            {
              id: 'a',
              name: 'A',
              levels: { ground: [sofa] },
              sections: { ground: [{ id: 'sec-2', name: 'Autre' }] },
            },
          ],
        },
        ['ground'],
      ),
    );
    assert.throws(() =>
      validateVariantBook(
        {
          version: 2,
          activeId: 'a',
          variants: [
            {
              id: 'a',
              name: 'A',
              levels: { ground: [] },
              sections: { unknown: [{ id: 'sec-1', name: 'Salon' }] },
            },
          ],
        },
        ['ground'],
      ),
    );

    // Duplicate deep-clones sections and preserves sectionId.
    session.duplicate('house', 'Variante B');
    assert.deepEqual(session.loadSections('house', 'ground'), sections);
    assert.equal(session.load('house', 'ground')[0].sectionId, 'sec-1');
    session.save('house', 'ground', [sofa], [{ id: 'sec-1', name: 'Séjour' }]);
    session.select('house', 'initial');
    assert.deepEqual(session.loadSections('house', 'ground'), sections);

    // Reloading from localStorage restores ordered sections and sectionId.
    const reloaded = new VariantSession();
    reloaded.register('house', ['ground', 'upper']);
    assert.deepEqual(reloaded.loadSections('house', 'ground'), sections);
    assert.equal(reloaded.load('house', 'ground')[0].sectionId, 'sec-1');

    // Clearing sections omits empty sections record cleanly.
    reloaded.save('house', 'ground', [{ ...sofa, sectionId: undefined }], []);
    assert.equal(reloaded.active('house').sections, undefined);

    // Level removal/addition keeps book aligned with current project levels.
    reloaded.register('house', ['ground', 'attic']);
    const aligned = reloaded.book('house');
    assert.deepEqual(Object.keys(aligned.variants[0].levels), ['ground', 'attic']);
    assert.equal(aligned.variants[0].sections?.upper, undefined);
  } finally {
    cleanup();
  }
});
