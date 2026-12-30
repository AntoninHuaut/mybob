import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { encodeShareLinkHash } from '../../src/model/shareLink';
import type { HouseDocument } from '../../src/model/subprojects';
import { furnishingStorageKey } from '../../src/furniture/layouts';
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
const names = (id?: string) => {
  const scope = id
    ? document.querySelector(`[data-subprojects-of="${CSS.escape(id)}"]`)
    : document.querySelector(
        `[data-subprojects-of="${CSS.escape(house.app.current.subproject?.house ?? house.app.current.id)}"]`,
      );
  return scope ? [...scope.children].map((item) => item.textContent) : [];
};
const shown = () => house.app.current.subproject?.name;
const pieces = (id: string) => house.app.layoutSession.load(id, GROUND).length;
const stored = (id: string) => house.store.houseProjects(id).map((project) => project.id);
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

test('an imported house lists its sub-projects directly beneath it in the menu', async () => {
  await house.install(file('two'));
  assert.equal(shown(), 'Avec escalier');
  assert.deepEqual(names(), ['Sans escalier', 'Avec escalier']);
  assert.equal(house.$('#header-subproject').textContent, 'Avec escalier');
  const houseButton = house.$('#project-list [data-house="two"]');
  const group = houseButton.nextElementSibling as HTMLElement | null;
  assert.equal(group?.dataset.subprojectsOf, 'two');
  assert.equal(document.querySelectorAll('#project-list [data-house="two"]').length, 1);
  assert.equal(house.$('#project-list [data-house][aria-checked=true]').dataset.house, 'two');
  assert.equal(
    house.$('#project-list [data-subproject][aria-checked=true]').dataset.subproject,
    'two/b',
  );
  assert.equal(exported().activeId, 'b');
});

test('the choice is hidden for a plan alone', async () => {
  await house.install({ ...house.demo(), id: 'alone', name: 'Seule' });
  assert.equal(document.querySelector('[data-subprojects-of="alone"]'), null);
  assert.equal(house.$('#rename-subproject').hidden, true);
  assert.equal(exported().subprojects, undefined);
});

test('clicking a sub-project of another house opens that house on that sub-project', async () => {
  await house.install(file('other'));
  await house.install({ ...house.demo(), id: 'solo', name: 'Solo' });
  assert.deepEqual(names('other'), ['Sans escalier', 'Avec escalier']);
  house.$<HTMLButtonElement>('#project-list [data-subproject="other/a"]').click();
  await until(() => house.app.current.id === 'other/a', 'the clicked sub-project is opened');
  assert.equal(shown(), 'Sans escalier');
  assert.equal(house.$('#project-list [data-house][aria-checked=true]').dataset.house, 'other');
  assert.equal(
    house.$('#project-list [data-subproject][aria-checked=true]').dataset.subproject,
    'other/a',
  );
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
  const current = house.store.findProject('edits/a')!;
  house.planHistory.applyPlanEdit(current, deleteLevel(current, UPPER), GROUND);
  assert.equal(pieces('edits/b'), before);
  assert.equal(house.stored('edits/b')!.levels.length, 2);
  house.planHistory.restorePlanEdit(house.store.findProject('edits/a')!, 'undo');
  assert.equal(house.app.current.levels.length, 2);
  assert.equal(shown(), 'Sans escalier');
});

test('duplicating a plan alone makes a house of two, renamed and removed one by one', async () => {
  await house.install({ ...house.demo(), id: 'grown', name: 'Maison' });
  await named(house.subprojects.duplicateSubproject, 'Combles');
  assert.equal(shown(), 'Combles');
  assert.deepEqual(names(), ['Projet initial', 'Combles']);
  const [first, second] = stored('grown');
  assert.equal(first, 'grown');
  assert.equal(pieces(second), pieces(first));

  await named(house.subprojects.renameSubproject, 'projet INITIAL');
  assert.equal(shown(), 'Combles', 'a name already taken is refused');
  await named(house.subprojects.renameSubproject, 'Avec combles');
  assert.equal(house.$('#project-list [data-house][aria-checked=true]').dataset.house, 'grown');
  await named(house.library.renameProject, 'Maison neuve');
  assert.deepEqual(names(), ['Projet initial', 'Avec combles']);
  assert.deepEqual(
    house.store.houseProjects('grown').map((project) => project.name),
    ['Maison neuve', 'Maison neuve'],
  );

  await house.view.openSubproject('grown');
  house.subprojects.openRemoveSubproject();
  house.$('#confirm-delete-project').click();
  await until(() => shown() === 'Avec combles', 'the other sub-project is shown');
  assert.deepEqual(stored('grown'), [second]);
  assert.equal(document.querySelector('[data-subprojects-of="grown"]'), null);
  assert.equal(exported().id, 'grown', 'the plan left is exported as the house');
});

test('duplicating in the example waits for its copy to be shown, then opens the sub-project', async () => {
  house.view.loadProject('studio-demo');
  const { viewer } = house.app;
  const hold = viewer.holdImage;
  // A slow machine, once started: the opening veil outlives the change.
  const loading = house.$('#loading');
  const startup = loading.className;
  loading.classList.remove('loading-startup');
  viewer.holdImage = (done) => {
    setTimeout(done, 200);
    return done;
  };
  const answer = async (title: string, name: string) => {
    const asked = () =>
      [...document.querySelectorAll('dialog')].find((d) => d.textContent!.includes(title));
    await until(() => !!asked(), `« ${title} » is asked`);
    asked()!.querySelector('input')!.value = name;
    asked()!.close('confirm');
  };
  try {
    void house.subprojects.duplicateSubproject();
    await answer('Exemple en lecture seule', 'Copie lente');
    await answer('Dupliquer le sous-projet', 'Combles');
    await until(() => shown() === 'Combles', 'the new sub-project is shown');
  } finally {
    viewer.holdImage = hold;
    loading.className = startup;
  }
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
  assert.deepEqual(names('sent'), ['Sans escalier', 'Avec escalier']);
  await house.view.openSubproject('sent/a');
  assert.equal(house.app.readOnlyLink, true);
  assert.equal(shown(), 'Sans escalier');
  assert.deepEqual(stored('sent'), []);
  await house.share.adoptReceived(house.app.receivedShare!.document);
  const { house: adopted } = house.app.current.subproject!;
  assert.equal(stored(adopted).length, 2);

  // The same link later opens that copy, on the sub-project the link shows.
  await house.view.openSubproject(stored(adopted)[0]);
  house.view.loadProject('studio-demo');
  history.replaceState(null, '', hash);
  await house.share.openSharedLink('studio-demo');
  assert.equal(house.app.readOnlyLink, false);
  assert.equal(house.app.current.id, stored(adopted)[1]);
});

test('importing the house a link shows replaces the read-only view', async () => {
  history.replaceState(null, '', await encodeShareLinkHash(file('both') as HouseDocument));
  await house.share.openSharedLink('studio-demo');
  assert.equal(house.app.readOnlyLink, true);
  await house.install(file('both'));
  assert.equal(house.app.readOnlyLink, false);
  assert.equal(house.app.receivedShare, undefined);
  assert.equal(house.app.current.id, 'both/b');
});

test('furniture another tab gives a sibling is in the next export, without a reload', async () => {
  await house.install(file('tabs'));
  assert.ok(exported().subprojects[0].furnishing.levels[GROUND].length > 0);
  const key = furnishingStorageKey('tabs/a');
  const other = JSON.parse(localStorage.getItem(key)!);
  other.levels[GROUND] = [];
  localStorage.setItem(key, JSON.stringify(other));
  const event = Object.assign(new Event('storage'), { key, storageArea: localStorage });
  window.dispatchEvent(event);
  assert.equal(exported().subprojects[0].furnishing.levels[GROUND].length, 0);
  assert.equal(document.querySelector('#stale-banner'), null);
});

test('a house with unreadable furniture is not copied as if it were empty', async () => {
  await house.install(file('broken'));
  localStorage.setItem(furnishingStorageKey('broken/a'), '{');
  house.app.layoutSession.reread('broken/a');
  const count = house.store.importedProjects().length;
  await named(() => house.library.duplicateProject(), 'Copie');
  assert.equal(house.store.importedProjects().length, count);
  assert.match(house.$('#toast').textContent!, /lire les aménagements/);
});

test('a replacement refused by a full storage gives the old house back', async () => {
  await house.install(file('full'));
  const key = furnishingStorageKey('full/a');
  const before = localStorage.getItem(key);
  const list = localStorage.getItem('maison-atelier:projects:v1');
  const real = localStorage;
  const size = () => Object.keys(real).reduce((sum, k) => sum + real.getItem(k)!.length, 0);
  const quota = size();
  const incoming = file('full');
  incoming.subprojects.push(
    { ...house.demo(), id: 'c', name: 'Troisième' },
    { ...house.demo(), id: 'd', name: 'Quatrième' },
  );
  const limited = new Proxy(real, {
    get: (target, name) => {
      if (name === 'setItem')
        return (k: string, value: string) => {
          if (size() - (target.getItem(k)?.length ?? 0) + value.length > quota)
            throw new Error('QuotaExceededError');
          target.setItem(k, value);
        };
      const value = Reflect.get(target, name, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: limited });
  try {
    await assert.rejects(house.install(incoming), /mémoire locale est indisponible ou pleine/);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: real });
  }
  assert.equal(localStorage.getItem(key), before);
  assert.equal(localStorage.getItem('maison-atelier:projects:v1'), list);
  assert.equal(localStorage.getItem(furnishingStorageKey('full/c')), null);
});

test('a visit on the lawn or in a doorway stays there from one sub-project to the other', async () => {
  await house.install(file('visit'));
  const { viewer } = house.app;
  assert.ok(viewer.setMode('walk'));
  const at = () => [viewer.walk.position.x, viewer.walk.position.z];
  const lawn = [-4, -3.5];
  [viewer.walk.position.x, viewer.walk.position.z] = lawn;
  await house.view.openSubproject('visit/a');
  assert.equal(viewer.mode, 'walk');
  assert.deepEqual(at(), lawn);

  const doorway = [1.6, 2.65];
  [viewer.walk.position.x, viewer.walk.position.z] = doorway;
  await house.view.openSubproject('visit/b');
  assert.ok(Math.hypot(at()[0] - doorway[0], at()[1] - doorway[1]) < 0.75, 'a step aside at most');
});

test('duplicating the whole house copies every sub-project under a new house', async () => {
  await house.install(file('copied'));
  await named(() => house.library.duplicateProject(), 'Copie');
  const { house: copy } = house.app.current.subproject!;
  assert.notEqual(copy, 'copied');
  assert.equal(stored(copy).length, 2);
  assert.equal(stored('copied').length, 2);
});
