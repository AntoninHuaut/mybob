import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { SiteInspector } from '../src/ui/siteInspector';
import type { ProjectSite } from '../src/model/types';

const site: ProjectSite = {
  boundary: [
    [0, 0],
    [20, 0],
    [20, 15],
    [0, 15],
  ],
  elevation: -0.1,
  notes: [],
  surfaces: [
    {
      id: 'terrasse',
      kind: 'terrace',
      height: 0.3,
      polygon: [
        [1, 1],
        [4, 1],
        [4, 3],
        [1, 3],
      ],
    },
  ],
  boundaries: [
    {
      id: 'haie',
      kind: 'hedge',
      height: 1.6,
      points: [
        [0.3, 0.3],
        [10.3, 0.3],
      ],
    },
  ],
};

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
  const inspector = new SiteInspector(root as unknown as HTMLElement, {
    onPlot: refuse
      ? () => {
          throw new Error('Dimension impossible.');
        }
      : record('plot'),
    onSurface: record('surface'),
    onBoundary: record('boundary'),
    onDelete: record('delete'),
  });
  const field = (name: string) =>
    root.querySelector(`[name="${name}"]`) as unknown as HTMLInputElement;
  const change = (name: string, value: string) => {
    field(name).value = value;
    field(name).dispatchEvent(new window.Event('change', { bubbles: true }) as unknown as Event);
  };
  return { root, inspector, calls, field, change };
}

test('the plot panel shows its size in cm and edits the house colours', (t) => {
  const { root, inspector, calls, field, change } = setup(t);
  inspector.show(site, { kind: 'plot' });
  assert.equal(root.querySelector('h2')!.textContent, 'Terrain');
  assert.equal(field('width').value, '2000');
  assert.equal(field('depth').value, '1500');
  assert.equal(field('elevation').value, '-10');
  assert.equal(root.querySelector('[data-action=delete]'), null);
  assert.equal(field('declaredArea').value, '');
  change('facadeColor', '#aabbcc');
  change('depth', '1600');
  change('declaredArea', '496');
  change('declaredArea', '');
  assert.deepEqual(calls, [
    ['plot', { facadeColor: '#aabbcc' }],
    ['plot', { depth: 16 }],
    ['plot', { declaredArea: 496 }],
    ['plot', { declaredArea: null }],
  ]);
  inspector.show({ ...site, declaredArea: 312.5 }, { kind: 'plot' });
  assert.equal(field('declaredArea').value, '312.5');
});

test('surrounds and shutters are added by a checkbox, which reveals their colour', (t) => {
  const { root, inspector, calls } = setup(t);
  const box = (name: string) =>
    root.querySelector(`[data-optional="${name}"]`) as unknown as HTMLInputElement;
  const color = (name: string) =>
    root.querySelector(`[data-color="${name}"]`) as unknown as HTMLElement;
  inspector.show(site, { kind: 'plot' });
  assert.equal(box('shutterColor').checked, false);
  assert.equal(color('shutterColor').hidden, true);
  box('shutterColor').click();
  inspector.show({ ...site, shutterColor: '#ffffff' }, { kind: 'plot' });
  assert.equal(box('shutterColor').checked, true);
  assert.equal(color('shutterColor').hidden, false);
  box('shutterColor').click();
  assert.deepEqual(calls, [
    ['plot', { shutterColor: '#f3f2ec' }],
    ['plot', { shutterColor: '' }],
  ]);
});

test('a terrace shows its height; a limit its type, length and default thickness', (t) => {
  const { root, inspector, calls, field, change } = setup(t);
  inspector.show(site, { kind: 'surface', id: 'terrasse' });
  assert.equal(root.querySelector('h2')!.textContent, 'Terrasse');
  assert.equal(field('surfaceHeight').value, '30');
  change('surfaceHeight', '45');
  assert.equal(field('finish').value, 'slabs');
  change('finish', 'wood');
  inspector.show(site, { kind: 'boundary', id: 'haie' });
  assert.equal(root.querySelector('h2')!.textContent, 'Haie');
  assert.equal(field('thickness').value, '');
  assert.equal(field('thickness').placeholder, '60');
  assert.match(root.querySelector('[data-value=length]')!.textContent!, /^1\s000 cm$/);
  change('type', 'fence-slats');
  change('thickness', '');
  (root.querySelector('[data-action=delete]') as unknown as HTMLButtonElement).click();
  assert.deepEqual(calls, [
    ['surface', 'terrasse', { height: 0.45 }],
    ['surface', 'terrasse', { finish: 'wood' }],
    ['boundary', 'haie', { type: 'fence-slats' }],
    ['boundary', 'haie', { thickness: null }],
    ['delete'],
  ]);
  inspector.show(site, { kind: 'surface', id: 'gone' });
  assert.equal(root.hidden, true);
});

test('a refused dimension restores the saved value in the focused field', (t) => {
  const { inspector, field, change, root } = setup(t, true);
  inspector.show(site, { kind: 'plot' });
  field('width').focus();
  change('width', '99999');
  assert.equal(root.querySelector('[role=alert]')!.textContent, 'Dimension impossible.');
  assert.equal(field('width').value, '2000');
});
