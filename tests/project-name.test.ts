import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { askProjectName, exportFileName, importDefaultName } from '../src/ui/projectName';

function setup(t: TestContext) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const window = new Window();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: window.document });
  t.after(() => {
    window.close();
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  return window;
}

test('the name dialog starts from the current name and returns the typed one, trimmed', async (t) => {
  const window = setup(t);
  const states: boolean[] = [];
  const result = askProjectName('Importer une maison', '<Maison>', 'Importer', (open) =>
    states.push(open),
  );
  const dialog = window.document.querySelector('dialog')!;
  assert.equal(dialog.open, true);
  assert.equal(dialog.querySelector('h2')!.textContent, 'Importer une maison');
  const input = dialog.querySelector('input')!;
  assert.equal(input.value, '<Maison>');
  input.value = '  Maison du lotissement  ';
  dialog.close('confirm');
  assert.equal(await result, 'Maison du lotissement');
  assert.deepEqual(states, [true, false]);
  assert.equal(window.document.querySelector('dialog'), null);
});

test('Cancel, or an empty name, changes nothing', async (t) => {
  const window = setup(t);
  const cancelled = askProjectName('Renommer le projet', 'Projet', 'Renommer', () => {});
  window.document.querySelector('dialog')!.close('cancel');
  assert.equal(await cancelled, undefined);
  const empty = askProjectName('Renommer le projet', 'Projet', 'Renommer', () => {});
  const dialog = window.document.querySelector('dialog')!;
  dialog.querySelector('input')!.value = '   ';
  dialog.close('confirm');
  assert.equal(await empty, undefined);
});

test('importDefaultName derives the project name from the JSON filename stem', () => {
  assert.equal(importDefaultName('Ma maison.json', 'Projet'), 'Ma maison');
  assert.equal(importDefaultName('plan-v2.JSON', 'Projet'), 'plan-v2');
  assert.equal(importDefaultName('  .json ', 'Projet'), 'Projet');
});

test('an export is named after its project and the day, and gives that name back on import', () => {
  const name = exportFileName('Maison d’Élise (copie)', new Date(2026, 11, 5));
  assert.equal(name, 'maison-d-elise-copie-2026-12-05.json');
  assert.equal(exportFileName('…', new Date(2026, 0, 1)), 'maison-2026-01-01.json');
  for (const file of [name, 'maison-d-elise-copie-2026-12-05 (1).json'])
    assert.equal(importDefaultName(file, 'Maison d’Élise (copie)'), 'Maison d’Élise (copie)');
  // Renamed by hand: the file's name wins, as before.
  assert.equal(importDefaultName('plan-2026-12-05.json', 'Maison'), 'plan-2026-12-05');
});

test('transport identifiers yield to a meaningful embedded title', () => {
  const uuid = '00000000-0000-4000-8000-000000000001';
  const generatedProjectName = 'mybob-furnishing-' + uuid;
  for (const stem of [uuid, uuid + '-' + uuid + '-json']) {
    assert.equal(importDefaultName(stem + '.JSON', ' Atelier '), 'Atelier');
    assert.equal(importDefaultName(stem + '.json', '  '), stem);
    assert.equal(importDefaultName(stem + '.json', generatedProjectName), 'Maison importée');
  }
  assert.equal(importDefaultName(generatedProjectName + '.json', ' Atelier '), 'Atelier');
  assert.equal(
    importDefaultName(generatedProjectName + '.json', generatedProjectName),
    'Maison importée',
  );
  assert.equal(importDefaultName(generatedProjectName + '.json', '  '), 'Maison importée');
  assert.equal(importDefaultName('  .json ', generatedProjectName), 'Maison importée');
  assert.equal(importDefaultName('maison-' + uuid + '.json', 'Atelier'), 'maison-' + uuid);
});
