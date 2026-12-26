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
const { editReserve, fitEditBar, setEditBarCompact } = await import('../src/ui/editBarFit');

function render() {
  const window = new Window({ url: 'http://localhost' });
  window.document.body.innerHTML = appTemplate();
  return window.document as unknown as Document;
}

const TOOLS = '#plan-edit-bar > button, #site-edit-bar > button';

test('every edit-bar tool has an icon and a label the compact bar can hide', () => {
  const document = render();
  for (const button of document.querySelectorAll(TOOLS)) {
    assert.ok(button.querySelector('svg'), `${button.id} has an icon`);
    assert.ok(button.querySelector('.plan-edit-label')?.textContent?.trim(), `${button.id} label`);
  }
  // « Niveau » has no key, and « Ajouter » one per family, in its title.
  const withoutKey = [...document.querySelectorAll(TOOLS)]
    .filter((button) => !button.querySelector('kbd') && !/^(undo|redo)-/.test(button.id))
    .map((button) => button.id);
  assert.deepEqual(withoutKey, ['plan-add', 'level-panel']);
  assert.equal(document.querySelector('#flue-tool kbd')?.textContent, 'C');
});

test('a compact bar moves each label to title and aria-label, a wide one restores them', () => {
  const document = render();
  const bar = document.querySelector<HTMLElement>('#plan-edit-bar')!;
  const wall = bar.querySelector<HTMLButtonElement>('#wall-tool')!;
  const flue = bar.querySelector<HTMLButtonElement>('#flue-tool')!;
  const undo = bar.querySelector<HTMLButtonElement>('#undo-plan')!;
  const wideTitle = wall.title;
  setEditBarCompact(bar, true);
  assert.ok(bar.classList.contains('compact'));
  assert.equal(wall.getAttribute('aria-label'), 'Murs');
  assert.equal(wall.title, `Murs - ${wideTitle}`);
  assert.match(wall.title, /\(M\)/);
  assert.equal(flue.getAttribute('aria-label'), 'Conduit');
  // A button that already names itself keeps its own accessible name.
  assert.equal(undo.getAttribute('aria-label'), 'Annuler la modification du plan');
  assert.equal(undo.title, 'Annuler (Ctrl+Z)');
  setEditBarCompact(bar, false);
  assert.ok(!bar.classList.contains('compact'));
  assert.equal(wall.title, wideTitle);
  assert.equal(wall.hasAttribute('aria-label'), false);
  assert.equal(undo.getAttribute('aria-label'), 'Annuler la modification du plan');
});

test('the exterior bar keeps options in the shared options row with full labels', () => {
  const document = render();
  const bar = document.querySelector<HTMLElement>('#site-edit-bar')!;
  const row = document.querySelector<HTMLElement>('#plan-tool-options')!;
  assert.equal(bar.querySelector('.plan-edit-options'), null);
  const fence = row.querySelector<HTMLButtonElement>('[data-boundary="fence"]')!;
  assert.equal(fence.textContent?.trim(), 'Clôture grillage');
  assert.equal(row.querySelector('.plan-edit-short'), null);
});

test('the plan options row is never fitted: it keeps its text labels', () => {
  const document = render();
  const row = document.querySelector('#plan-tool-options')!;
  assert.equal(row.querySelector('.plan-edit-label, .plan-edit-short'), null);
});

test('the bar turns compact only when its labels overflow the room it has', () => {
  const document = render();
  const bar = document.querySelector<HTMLElement>('#plan-edit-bar')!;
  bar.hidden = false;
  let labelled = 1010;
  let room = 1100;
  Object.defineProperty(bar, 'clientWidth', { get: () => room });
  Object.defineProperty(bar, 'scrollWidth', {
    get: () => (bar.classList.contains('compact') ? Math.min(560, room) : Math.max(labelled, room)),
  });
  fitEditBar(bar);
  assert.equal(bar.classList.contains('compact'), false);
  room = 900;
  fitEditBar(bar);
  assert.equal(bar.classList.contains('compact'), true);
  room = 1300;
  labelled = 1010;
  fitEditBar(bar);
  assert.equal(bar.classList.contains('compact'), false, 'labels come back once they fit');
});

test('a phone keeps the plan readable: no tool column, no options band when short', () => {
  const layout = {
    barBottom: 200,
    stackRight: 64,
    optionsHeight: 40,
    hintHeight: 36,
    left: 0,
    narrow: false,
    short: false,
  };
  assert.deepEqual(editReserve(layout), { top: 336, right: 76 });
  assert.deepEqual(editReserve({ ...layout, narrow: true }), { top: 336, right: 12 });
  assert.deepEqual(editReserve({ ...layout, narrow: true, nav: 62 }), {
    top: 336,
    right: 12,
    bottom: 74,
  });
  assert.deepEqual(editReserve({ ...layout, narrow: true, covered: 400 }), {
    top: 212,
    right: 12,
    bottom: 412,
  });
  assert.deepEqual(editReserve({ ...layout, left: 74, short: true }), {
    top: 212,
    right: 12,
    bottom: 60,
    left: 74,
  });
});

test('phone bars name their icons even when all of them fit', () => {
  const document = render();
  Object.defineProperty(document.defaultView, 'innerWidth', { value: 700 });
  for (const bar of document.querySelectorAll<HTMLElement>('#plan-edit-bar, #site-edit-bar')) {
    bar.hidden = false;
    fitEditBar(bar);
    for (const button of bar.querySelectorAll('button'))
      assert.ok(button.getAttribute('aria-label'), button.id);
  }
});
