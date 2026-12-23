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
const { alignToolOptions, showToolOptions, tallestToolOptions } =
  await import('../src/ui/planToolOptions');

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

test('the options row sits right under both edit bars, outside them', () => {
  const document = render();
  const planBar = document.querySelector('#plan-edit-bar')!;
  const siteBar = document.querySelector('#site-edit-bar')!;
  const row = document.querySelector('#plan-tool-options')!;
  assert.equal(planBar.nextElementSibling, siteBar);
  assert.equal(siteBar.nextElementSibling, row);
  assert.equal(planBar.querySelector('.plan-edit-options'), null, 'no option inside the plan bar');
  assert.equal(
    siteBar.querySelector('.plan-edit-options'),
    null,
    'no option inside the exterior bar',
  );
});

// « Niveau » opens its panel on Sélection: it has no tool of its own, so no row either.
test('Sélection, Conduit and Luminaire have no options row', () => {
  const document = render();
  const row = document.querySelector<HTMLElement>('#plan-tool-options')!;
  for (const tool of ['select', 'flue', 'light'] as const) {
    row.hidden = false;
    showToolOptions(document, { ...BASE, tool });
    assert.equal(row.hidden, true, tool);
  }
});

test('Murs offers Mur, Cloison and Séparation, its thickness and the grid', () => {
  const document = render();
  showToolOptions(document, { ...BASE, tool: 'wall' });
  assert.deepEqual(visibleOptions(document), [
    'Mur extérieur 20 cm',
    'Cloison 10 cm',
    'Séparation',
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

test('Escalier offers Droit, Quart tournant and Trémie seule, the chosen shape pressed', () => {
  const document = render();
  showToolOptions(document, { ...BASE, tool: 'stair', stairShape: 'quarter' });
  assert.deepEqual(visibleOptions(document), ['Droit', 'Quart tournant', 'Trémie seule']);
  const pressed = (shape: string) =>
    document.querySelector(`[data-stair-shape="${shape}"]`)!.getAttribute('aria-pressed');
  assert.equal(pressed('quarter'), 'true');
  assert.equal(pressed('straight'), 'false');
});

test('Toit offers windows, dormers and vents, disabled until a roof exists', () => {
  const document = render();
  showToolOptions(document, { ...BASE, tool: 'roof', roofPlace: 'dormer' });
  assert.deepEqual(visibleOptions(document), [
    'Fenêtre de toit',
    'Lucarne',
    'Chatière',
    'Sortie de ventilation',
  ]);
  const button = (place: string) =>
    document.querySelector<HTMLButtonElement>(`[data-roof-place="${place}"]`)!;
  assert.equal(button('dormer').getAttribute('aria-pressed'), 'true');
  assert.equal(button('window').getAttribute('aria-pressed'), 'false');
  assert.equal(button('window').disabled, false);
  showToolOptions(document, { ...BASE, tool: 'roof', roofExists: false });
  assert.equal(button('window').disabled, true);
  assert.equal(button('dormer').disabled, true);
});

test('the reserve measures the tallest group, wrapped, and leaves the row as it was', () => {
  const document = render();
  const row = document.querySelector<HTMLElement>('#plan-tool-options')!;
  showToolOptions(document, { ...BASE, tool: 'stair' });
  // Porte's five types wrap onto two lines in a narrow window; every other group fits one.
  row.getBoundingClientRect = () => {
    const doors = [...row.querySelectorAll<HTMLElement>('[data-family="door"]')];
    const twoLines =
      !row.querySelector<HTMLElement>('#opening-options')!.hidden &&
      doors.every((button) => !button.hidden);
    return { height: twoLines ? 96 : 52 } as DOMRect;
  };
  assert.equal(tallestToolOptions(document), 96);
  assert.deepEqual(visibleOptions(document), ['Droit', 'Quart tournant', 'Trémie seule']);
});

test('Exterior Surfaces and Limites use the same shared options row with pressed states', () => {
  const document = render();
  const row = document.querySelector<HTMLElement>('#plan-tool-options')!;
  for (const tool of ['select', 'plot'] as const) {
    row.hidden = false;
    showToolOptions(document, { bar: 'site', tool, surfaceKind: 'gravel', boundaryType: 'hedge' });
    assert.equal(row.hidden, true, tool);
  }
  showToolOptions(document, {
    bar: 'site',
    tool: 'surface',
    surfaceKind: 'terrace',
    boundaryType: 'hedge',
  });
  assert.deepEqual(visibleOptions(document), ['Gravier', 'Allée', 'Terrasse', 'Pelouse']);
  assert.equal(
    document.querySelector('[data-surface="terrace"]')?.getAttribute('aria-pressed'),
    'true',
  );
  showToolOptions(document, {
    bar: 'site',
    tool: 'boundary',
    surfaceKind: 'gravel',
    boundaryType: 'fence',
  });
  assert.deepEqual(visibleOptions(document), [
    'Haie',
    'Clôture grillage',
    'Clôture grillage souple',
    'Clôture à lames',
    'Mur',
    'Portail',
    'Portail grillage souple',
    'Portail à lames',
  ]);
  assert.equal(
    document.querySelector('[data-boundary="fence"]')?.getAttribute('aria-pressed'),
    'true',
  );
  // Switching back to a plan tool hides exterior options and restores plan choices.
  showToolOptions(document, { ...BASE, tool: 'stair' });
  assert.deepEqual(visibleOptions(document), ['Droit', 'Quart tournant', 'Trémie seule']);
});

test('plan tool options hug their content and center under the active tool button clamped to the bar', () => {
  const document = render();
  const stack = document.querySelector<HTMLElement>('.plan-edit-stack')!;
  const bar = document.querySelector<HTMLElement>('#plan-edit-bar')!;
  const siteBar = document.querySelector<HTMLElement>('#site-edit-bar')!;
  const row = document.querySelector<HTMLElement>('#plan-tool-options')!;
  const group = document.querySelector<HTMLElement>('#stair-options')!;
  const stair = document.querySelector<HTMLElement>('#place-stair')!;
  const wall = document.querySelector<HTMLElement>('#wall-tool')!;
  const roof = document.querySelector<HTMLElement>('#roof-tool')!;
  const siteSurface = document.querySelector<HTMLElement>('#site-surface')!;

  assert.equal(row.classList.contains('self-stretch'), false);
  assert.equal(row.classList.contains('w-fit'), true);
  assert.equal(group.classList.contains('grow'), false);

  bar.hidden = false;
  stack.getBoundingClientRect = () => ({ left: 400, right: 1280, width: 880 }) as DOMRect;
  bar.getBoundingClientRect = () => ({ left: 400, right: 1280, width: 880 }) as DOMRect;
  siteBar.getBoundingClientRect = () => ({ left: 800, right: 1280, width: 480 }) as DOMRect;

  let rowWidth = 310;
  row.getBoundingClientRect = () => ({ width: rowWidth }) as DOMRect;
  stair.getBoundingClientRect = () => ({ left: 820, right: 920, width: 100 }) as DOMRect;
  wall.getBoundingClientRect = () => ({ left: 490, right: 570, width: 80 }) as DOMRect;
  roof.getBoundingClientRect = () => ({ left: 1200, right: 1280, width: 80 }) as DOMRect;
  siteSurface.getBoundingClientRect = () => ({ left: 970, right: 1070, width: 100 }) as DOMRect;

  showToolOptions(document, { ...BASE, tool: 'stair' });
  alignToolOptions(document, { bar: 'plan', tool: 'stair' });
  assert.equal(row.style.marginRight, '255px');

  // Clamp to the left edge of the main edit bar without overflowing.
  rowWidth = 580;
  showToolOptions(document, { ...BASE, tool: 'wall' });
  alignToolOptions(document, { bar: 'plan', tool: 'wall' });
  assert.equal(row.style.marginRight, '300px');

  // Clamp to the right edge (0px clears inline marginRight).
  rowWidth = 260;
  showToolOptions(document, { ...BASE, tool: 'roof' });
  alignToolOptions(document, { bar: 'plan', tool: 'roof' });
  assert.equal(row.style.marginRight, '');

  // Tools without options hide the row and clear any prior offset.
  showToolOptions(document, { ...BASE, tool: 'stair' });
  alignToolOptions(document, { bar: 'plan', tool: 'stair' });
  assert.equal(row.style.marginRight, '280px');
  showToolOptions(document, { ...BASE, tool: 'select' });
  alignToolOptions(document, { bar: 'plan', tool: 'select' });
  assert.equal(row.style.marginRight, '');

  // Exterior bar centers its shared options row under #site-surface too.
  bar.hidden = true;
  siteBar.hidden = false;
  rowWidth = 260;
  showToolOptions(document, {
    bar: 'site',
    tool: 'surface',
    surfaceKind: 'gravel',
    boundaryType: 'hedge',
  });
  alignToolOptions(document, { bar: 'site', tool: 'surface' });
  assert.equal(row.style.marginRight, '130px');
});
