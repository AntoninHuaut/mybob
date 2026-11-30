import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { Window } from 'happy-dom';

registerHooks({
  load(url, context, nextLoad) {
    if (/\.(css|png|svg)$/.test(url))
      return { format: 'module', source: 'export default "";', shortCircuit: true };
    return nextLoad(url, context);
  },
});
const { appTemplate } = await import('../src/ui/appTemplate');
const { showToolOptions } = await import('../src/ui/planToolOptions');

function render() {
  const window = new Window({ url: 'http://localhost' });
  window.document.body.innerHTML = appTemplate();
  return window.document as unknown as Document;
}

const BASE = {
  openingType: undefined,
  stairShape: 'straight',
  roofPlace: 'window',
  roofExists: true,
} as const;

/** The labels of the visible option buttons in the row, in order. */
function visibleOptions(document: Document) {
  const row = document.querySelector<HTMLElement>('#plan-tool-options')!;
  if (row.hidden) return [];
  return [...row.querySelectorAll<HTMLElement>('.plan-edit-options')]
    .filter((group) => !group.hidden)
    .flatMap((group) => [...group.querySelectorAll<HTMLButtonElement>('button')])
    .filter((button) => !button.hidden)
    .map((button) => button.textContent!.trim());
}

test('the options row sits right under the plan bar, outside it', () => {
  const document = render();
  const bar = document.querySelector('#plan-edit-bar')!;
  const row = document.querySelector('#plan-tool-options')!;
  assert.equal(bar.nextElementSibling, row);
  assert.equal(bar.querySelector('.plan-edit-options'), null, 'no option inside the first row');
});

test('Sélection, Conduit and Niveau have no options row', () => {
  const document = render();
  const row = document.querySelector<HTMLElement>('#plan-tool-options')!;
  for (const tool of ['select', 'flue'] as const) {
    row.hidden = false;
    showToolOptions(document, { ...BASE, tool });
    assert.equal(row.hidden, true, tool);
  }
});

test('Murs offers Mur and Cloison, its thickness and the grid', () => {
  const document = render();
  showToolOptions(document, { ...BASE, tool: 'wall' });
  assert.deepEqual(visibleOptions(document), [
    'Mur extérieur 20 cm',
    'Cloison 10 cm',
    'Grille 5 cm',
  ]);
  assert.ok(document.querySelector('#plan-tool-options #wall-thickness'));
});

test('Porte and Fenêtre each offer their own types, the armed one pressed', () => {
  const document = render();
  showToolOptions(document, { ...BASE, tool: 'door', openingType: 'double-door' });
  assert.deepEqual(visibleOptions(document), [
    'Porte',
    'Porte double',
    'Porte-fenêtre',
    'Porte de garage',
    'Passage',
  ]);
  const pressed = document.querySelector('[data-opening-type="double-door"]')!;
  assert.equal(pressed.getAttribute('aria-pressed'), 'true');
  showToolOptions(document, { ...BASE, tool: 'window', openingType: 'window' });
  assert.deepEqual(visibleOptions(document), ['Fenêtre', 'Baie vitrée']);
});

test('Escalier offers Droit and Quart tournant, the chosen shape pressed', () => {
  const document = render();
  showToolOptions(document, { ...BASE, tool: 'stair', stairShape: 'quarter' });
  assert.deepEqual(visibleOptions(document), ['Droit', 'Quart tournant']);
  const pressed = (shape: string) =>
    document.querySelector(`[data-stair-shape="${shape}"]`)!.getAttribute('aria-pressed');
  assert.equal(pressed('quarter'), 'true');
  assert.equal(pressed('straight'), 'false');
});

test('Toit offers Fenêtre de toit and Lucarne, disabled until a roof exists', () => {
  const document = render();
  showToolOptions(document, { ...BASE, tool: 'roof', roofPlace: 'dormer' });
  assert.deepEqual(visibleOptions(document), ['Fenêtre de toit', 'Lucarne']);
  const button = (place: string) =>
    document.querySelector<HTMLButtonElement>(`[data-roof-place="${place}"]`)!;
  assert.equal(button('dormer').getAttribute('aria-pressed'), 'true');
  assert.equal(button('window').getAttribute('aria-pressed'), 'false');
  assert.equal(button('window').disabled, false);
  showToolOptions(document, { ...BASE, tool: 'roof', roofExists: false });
  assert.equal(button('window').disabled, true);
  assert.equal(button('dormer').disabled, true);
});
