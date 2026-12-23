import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { encodeShareLinkHash } from '../../src/model/shareLink';
import type { HouseDocument } from '../../src/model/subprojects';
import { deleteLevel } from '../../src/model/levelEdit';
import { bootApp } from './harness';

let house: Awaited<ReturnType<typeof bootApp>>;
before(async () => {
  house = await bootApp();
});

const GROUND = 'studio-rdc';
const UPPER = 'studio-etage';
const file = (id: string) => ({
  schemaVersion: 1,
  id,
  name: `Maison ${id}`,
  activeId: 'b',
  subprojects: [
    { ...house.demo(), id: 'a', name: 'Sans escalier' },
    { ...house.demo(), id: 'b', name: 'Avec escalier' },
  ],
});
const names = () =>
  [...house.$<HTMLSelectElement>('#subproject-select').options].map((o) => o.textContent);
const shown = () => house.app.current.subproject?.name;
const pieces = (id: string) => house.app.layoutSession.load(id, GROUND).length;
const stored = (id: string) => house.library.houseProjects(id).map((project) => project.id);
const until = async (done: () => boolean, message: string) => {
  for (let i = 0; i < 100; i++) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
};
/** Runs `action`, answering its name dialog. */
const named = async (action: () => Promise<unknown>, name: string) => {
  const running = action();
  const dialog = [...document.querySelectorAll('dialog')].find((d) => d.open)!;
  dialog.querySelector('input')!.value = name;
  dialog.close('confirm');
  await running;
};
const exported = () => JSON.parse(JSON.stringify(house.library.currentHouse()));

test('an imported house offers its sub-projects, one line in the list of houses', async () => {
  await house.install(file('two'));
  assert.equal(shown(), 'Avec escalier');
  assert.deepEqual(names(), ['Sans escalier', 'Avec escalier']);
  assert.equal(house.$('#subproject-wrap').hidden, false);
  const list = [...house.$<HTMLSelectElement>('#project-select').options];
  assert.equal(list.filter((o) => o.textContent === 'Maison two').length, 1);
  assert.equal(exported().activeId, 'b');
});

test('the choice is hidden for a plan alone', async () => {
  await house.install({ ...house.demo(), id: 'alone', name: 'Seule' });
  assert.equal(house.$('#subproject-wrap').hidden, true);
  assert.equal(house.$('#rename-subproject').hidden, true);
  assert.equal(exported().subprojects, undefined);
});

test('changing sub-project keeps the level and the camera, and each keeps its own edits', async () => {
  await house.install(file('edits'));
  house.view.loadProject('edits/b', UPPER);
  const { viewer } = house.app;
  viewer.orbit.alpha = 1.25;
  viewer.orbit.radius = 9;
  await house.view.openSubproject('edits/a');
  assert.equal(shown(), 'Sans escalier');
  assert.equal(viewer.level.id, UPPER);
  assert.equal(viewer.orbit.alpha, 1.25);
  assert.equal(viewer.orbit.radius, 9);

  const before = pieces('edits/a');
  house.app.layoutSession.save('edits/a', GROUND, []);
  const current = house.library.findProject('edits/a')!;
  house.planHistory.applyPlanEdit(current, deleteLevel(current, UPPER), GROUND);
  assert.equal(pieces('edits/b'), before);
  assert.equal(house.stored('edits/b')!.levels.length, 2);
  house.planHistory.restorePlanEdit(house.library.findProject('edits/a')!, 'undo');
  assert.equal(house.app.current.levels.length, 2);
  assert.equal(shown(), 'Sans escalier');
});

test('duplicating a plan alone makes a house of two, renamed and removed one by one', async () => {
  await house.install({ ...house.demo(), id: 'grown', name: 'Maison' });
  await named(house.library.duplicateSubproject, 'Combles');
  assert.equal(shown(), 'Combles');
  assert.deepEqual(names(), ['Projet initial', 'Combles']);
  const [first, second] = stored('grown');
  assert.equal(first, 'grown');
  assert.equal(pieces(second), pieces(first));

  await named(house.library.renameSubproject, 'projet INITIAL');
  assert.equal(shown(), 'Combles', 'a name already taken is refused');
  await named(house.library.renameSubproject, 'Avec combles');
  await named(house.library.renameProject, 'Maison neuve');
  assert.deepEqual(names(), ['Projet initial', 'Avec combles']);
  assert.deepEqual(
    house.library.houseProjects('grown').map((project) => project.name),
    ['Maison neuve', 'Maison neuve'],
  );

  await house.view.openSubproject('grown');
  house.library.openRemoveSubproject();
  house.$('#confirm-delete-project').click();
  await until(() => shown() === 'Avec combles', 'the other sub-project is shown');
  assert.deepEqual(stored('grown'), [second]);
  assert.equal(house.$('#subproject-wrap').hidden, true);
  assert.equal(exported().id, 'grown', 'the plan left is exported as the house');
});

test('importing a house again replaces all its sub-projects and their local data', async () => {
  await house.install(file('again'));
  localStorage.setItem('maison-atelier:paint:again/a', '{}');
  await house.install({ ...house.demo(), id: 'again', name: 'Une seule' });
  assert.deepEqual(stored('again'), ['again']);
  const left = Object.keys(localStorage).filter((key) => /again(\/|%2F)/.test(key));
  assert.deepEqual(left, []);
});

test('a received house shows every sub-project read-only, then is added whole', async () => {
  const hash = await encodeShareLinkHash(file('sent') as HouseDocument);
  history.replaceState(null, '', hash);
  await house.share.openSharedLink('studio-demo');
  assert.equal(shown(), 'Avec escalier');
  await house.view.openSubproject('sent/a');
  assert.equal(house.app.readOnlyLink, true);
  assert.equal(shown(), 'Sans escalier');
  assert.deepEqual(stored('sent'), []);
  await house.share.adoptReceived(house.app.receivedShare!.document);
  const { house: adopted } = house.app.current.subproject!;
  assert.equal(stored(adopted).length, 2);

  // The same link later opens that copy, whichever sub-project it was left on.
  await house.view.openSubproject(stored(adopted)[0]);
  house.view.loadProject('studio-demo');
  history.replaceState(null, '', hash);
  await house.share.openSharedLink('studio-demo');
  assert.equal(house.app.readOnlyLink, false);
  assert.equal(house.app.current.id, stored(adopted)[0]);
});

test('duplicating the whole house copies every sub-project under a new house', async () => {
  await house.install(file('copied'));
  await named(() => house.library.duplicateProject(), 'Copie');
  const { house: copy } = house.app.current.subproject!;
  assert.notEqual(copy, 'copied');
  assert.equal(stored(copy).length, 2);
  assert.equal(stored('copied').length, 2);
});
