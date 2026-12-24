import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { bootApp } from './harness';

let house: Awaited<ReturnType<typeof bootApp>>;
const paused = () => (house.app.viewer as unknown as { paused: boolean }).paused;
const settings = () => house.$('.furniture-inspector');
const sidebarOpen = () => house.$('#toggle-sidebar').getAttribute('aria-expanded') === 'true';
let piece = '';

before(async () => {
  house = await bootApp();
  await house.install({ ...house.demo(), id: 'settings', name: 'Réglages' });
  piece = house.furniture.committedFurniture()[0].id;
  house.$('#collapse-sidebar').click();
});

test('the settings give the sidebar back as they found it', () => {
  assert.equal(sidebarOpen(), false);
  house.furniture.openFurnitureEditor(piece);
  assert.equal(sidebarOpen(), true);
  assert.equal(settings().hidden, false);
  house.$('[data-inspect-action=back]').click();
  assert.equal(sidebarOpen(), false);

  house.$('#toggle-sidebar').click();
  house.$('#sidebar-house-tab').click();
  house.furniture.openFurnitureEditor(piece);
  assert.equal(house.$('#house-panel').hidden, true);
  house.$('[data-inspect-action=back]').click();
  assert.equal(house.$('#house-panel').hidden, false);
  assert.equal(sidebarOpen(), true);
});

test('a change in the settings is one undo step, and undo shows in them', () => {
  const width = () => house.$<HTMLInputElement>('.furniture-inspector input[name=width]');
  house.furniture.openFurnitureEditor(piece);
  const before = house.furniture.committedFurniture();
  width().step = 'any';
  const shown = width().value;
  width().value = String(Number(shown) - 1);
  width().dispatchEvent(new Event('change', { bubbles: true }));
  assert.notDeepEqual(house.furniture.committedFurniture(), before);
  house.press('z', { ctrlKey: true });
  assert.deepEqual(house.furniture.committedFurniture(), before);
  assert.equal(width().value, shown);
  house.press('Escape', {}, width());
});

test('a visit stays paused behind the settings, whatever closes over them', () => {
  house.app.viewer.setMode('walk');
  house.furniture.openFurnitureEditor(piece);
  assert.equal(paused(), true);
  const dialog = house.$<HTMLDialogElement>('#info-dialog');
  dialog.showModal();
  dialog.close();
  assert.equal(paused(), true);
  house.$('#collapse-sidebar').click();
  assert.equal(settings().hidden, true);
  assert.equal(paused(), false);
});

test('entering a visit closes the settings opened before it', () => {
  house.app.viewer.setMode('overview');
  house.furniture.openFurnitureEditor(piece);
  house.app.viewer.setMode('walk');
  assert.equal(settings().hidden, true);
  assert.equal(paused(), false);
});

test('closing settings opened in a visit from a collapsed furniture tab returns focus to the canvas', () => {
  house.app.viewer.setMode('walk');
  house.$('#toggle-sidebar').click();
  house.$('#sidebar-furniture-tab').click();
  house.$('#collapse-sidebar').click();
  assert.equal(sidebarOpen(), false);
  house.furniture.openFurnitureEditor(piece);
  assert.equal(paused(), true);
  house.$('[data-inspect-action=back]').click();
  assert.equal(paused(), false);
  assert.equal(sidebarOpen(), false);
  assert.equal(document.activeElement, house.app.viewer.canvas);
});
