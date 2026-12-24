import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { RoofInspector } from '../src/ui/roofInspector';
import type { RoofSettings } from '../src/model/roofGenerate';

const settings: RoofSettings = { type: 'gable', pitch: 40, ridge: 'auto', eave: 2.5 };

function setup(t: TestContext, refuse = false) {
  const window = new Window({ url: 'http://localhost' });
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => {
    window.close();
    if (prior) Object.defineProperty(globalThis, 'document', prior);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: window.document });
  const root = window.document.createElement('aside');
  window.document.body.append(root);
  const calls: unknown[][] = [];
  const record =
    (name: string) =>
    (...args: unknown[]) =>
      calls.push([name, ...args]);
  const inspector = new RoofInspector(root as unknown as HTMLElement, {
    onSettings: refuse
      ? () => {
          throw new Error('Dimension impossible.');
        }
      : record('settings'),
    onDeleteRoof: record('delete-roof'),
    onWindow: record('window'),
    onDeleteWindow: record('delete-window'),
    onDormer: record('dormer'),
    onDeleteDormer: record('delete-dormer'),
    onVent: record('vent'),
    onDeleteVent: record('delete-vent'),
  });
  const field = (name: string) =>
    root.querySelector(`[name="${name}"]`) as unknown as HTMLInputElement;
  const change = (name: string, value: string) => {
    field(name).value = value;
    field(name).dispatchEvent(new window.Event('change', { bubbles: true }) as unknown as Event);
  };
  const click = (action: string) =>
    (root.querySelector(`[data-action=${action}]`) as unknown as HTMLButtonElement).click();
  return { root, inspector, calls, field, change, click };
}

test('settings typed before « Ajouter un toit » build the roof in one edit', (t) => {
  const { inspector, calls, field, change, click } = setup(t);
  inspector.show({
    kind: 'roof',
    ceiling: 2.5,
    settings,
    exists: false,
    wings: 0,
    ends: [],
  });
  assert.equal(field('eave').value, '250');
  change('pitch', '35');
  change('type', 'hip');
  assert.deepEqual(calls, []);
  click('add-roof');
  assert.deepEqual(calls, [['settings', { ...settings, pitch: 35, type: 'hip' }]]);
});

test('on a built roof each setting rebuilds it; a roof window has its own panel', (t) => {
  const { root, inspector, calls, field, change, click } = setup(t);
  inspector.show({
    kind: 'roof',
    ceiling: 2.5,
    settings,
    exists: true,
    wings: 2,
    ends: [],
  });
  assert.match(root.textContent!, /2 ailes, raccordées par des noues/);
  assert.equal(field('thickness').value, '0');
  // At 250 cm the eave meets the ceiling: no inner slope, until the roof has a thickness.
  change('eave', '250');
  const noSlope = root.querySelector('[data-no-slope]') as unknown as HTMLElement;
  assert.equal(noSlope.hidden, false);
  change('thickness', '30');
  inspector.show({
    kind: 'roof',
    ceiling: 2.5,
    settings: { ...settings, eave: 2.5, thickness: 0.3 },
    exists: true,
    wings: 2,
    ends: [],
  });
  assert.equal(field('thickness').value, '30');
  assert.equal(noSlope.hidden, true);
  calls.length = 0;
  change('eave', '220');
  click('delete-roof');
  inspector.show({
    kind: 'window',
    window: { id: 'velux', center: [1, 1], width: 0.78, height: 0.98 },
  });
  assert.equal(field('width').value, '78');
  change('height', '118');
  click('delete-window');
  assert.deepEqual(calls, [
    ['settings', { ...settings, eave: 2.2, thickness: 0.3 }],
    ['delete-roof'],
    ['window', 'velux', { height: 1.18 }],
    ['delete-window'],
  ]);
});

test('each free end of the roof is a gable or a hip, chosen in the panel', (t) => {
  const { root, inspector, calls, field, change } = setup(t);
  const ends = [
    { key: '1-west', wing: 1, side: 'west', end: 'gable' },
    { key: '2-south', wing: 2, side: 'south', end: 'hip' },
  ] as const;
  inspector.show({ kind: 'roof', ceiling: 2.5, settings, exists: true, wings: 2, ends: [...ends] });
  assert.match(root.textContent!, /Aile 2, côté sud/);
  assert.equal(field('end:2-south').value, 'hip');
  change('end:1-west', 'hip');
  change('type', 'hip');
  assert.deepEqual(calls, [
    ['settings', { ...settings, ends: { '1-west': 'hip' } }],
    ['settings', { ...settings, type: 'hip' }],
  ]);
});

test('the roof panel shows only the roof; a dormer has its own panel', (t) => {
  const { root, inspector, calls, field, change, click } = setup(t);
  inspector.show({ kind: 'roof', ceiling: 2.5, settings, exists: true, wings: 1, ends: [] });
  // What a click places is the « Toit » tool's choice, in the row under the bar.
  assert.equal(root.querySelector('[data-action^="place-"]'), null);
  assert.doesNotMatch(root.textContent!, /Un clic sur un pan/);
  inspector.show({
    kind: 'dormer',
    dormer: { id: 'lucarne', width: 1.2, depth: 1.35, setback: 0.29, window: true },
  });
  assert.equal(root.querySelector('h2')!.textContent, 'Lucarne');
  assert.equal(field('depth').value, '135');
  assert.equal(field('setback').value, '29');
  assert.equal(field('pitch').value, '');
  assert.equal(field('window').checked, true);
  change('width', '150');
  change('pitch', '45');
  change('pitch', '');
  field('window').checked = false;
  change('window', '');
  change('setback', '0');
  click('delete-dormer');
  assert.equal(calls.length, 6);
  assert.deepEqual(calls[0], ['dormer', 'lucarne', { width: 1.5 }]);
  const [, , pitched] = calls[1] as [string, string, { slope: number }];
  assert.ok(Math.abs(pitched.slope - 1) < 1e-9);
  assert.deepEqual(calls.slice(2), [
    ['dormer', 'lucarne', { slope: null }],
    ['dormer', 'lucarne', { window: false }],
    ['dormer', 'lucarne', { setback: 0 }],
    ['delete-dormer'],
  ]);
});

test('an eave at the top ceiling says why there is no interior slope', (t) => {
  const { root, inspector, change } = setup(t);
  const line = () => {
    const found = root.querySelector('[data-no-slope]') as unknown as HTMLElement;
    return found.hidden ? '' : found.textContent;
  };
  const none = 'Pas de rampant intérieur : égout au niveau du plafond';
  const show = (exists: boolean, eave: number) =>
    inspector.show({
      kind: 'roof',
      ceiling: 2.5,
      settings: { ...settings, eave },
      exists,
      wings: exists ? 1 : 0,
      ends: [],
    });
  show(false, 2.5);
  assert.match(root.textContent!, /Hauteur de l’égout \(bas du toit\)/);
  assert.match(root.textContent!, /Gauche - droite du plan/);
  assert.match(root.textContent!, /Haut - bas du plan/);
  assert.doesNotMatch(root.textContent!, /[\u2013\u2014]/);
  assert.equal(line(), none);
  // Before « Ajouter un toit », the typed eave decides.
  change('eave', '180');
  assert.equal(line(), '');
  change('eave', '260');
  assert.equal(line(), none);
  show(true, 2.5);
  assert.equal(line(), none);
  show(true, 1.8);
  assert.equal(line(), '');
});

test('a vent shows its type, changes it and is deleted', (t) => {
  const { inspector, calls, field, change, click } = setup(t);
  inspector.show({ kind: 'vent', vent: { id: 'vmc', kind: 'outlet', center: [1, 1] } });
  assert.equal(field('vent').value, 'outlet');
  change('vent', 'slate');
  click('delete-vent');
  assert.deepEqual(calls, [['vent', 'vmc', 'slate'], ['delete-vent']]);
});

test('a refused dimension restores the saved value in the focused field', (t) => {
  const { inspector, field, change, root } = setup(t, true);
  inspector.show({ kind: 'roof', ceiling: 2.5, settings, exists: true, wings: 0, ends: [] });
  field('eave').focus();
  change('eave', '99999');
  assert.equal(root.querySelector('[role=alert]')!.textContent, 'Dimension impossible.');
  assert.equal(field('eave').value, '250');
});
