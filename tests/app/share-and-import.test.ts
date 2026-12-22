import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import type { ShareDocument } from '../../src/model/linkPacker';
import { encodeShareLinkHash } from '../../src/model/shareLink';
import { bootApp } from './harness';

let house: Awaited<ReturnType<typeof bootApp>>;
before(async () => {
  house = await bootApp();
});

const until = async (done: () => boolean, message: string) => {
  for (let i = 0; i < 100; i++) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
};
/** What pasting a link into the address bar of the open tab does. */
const paste = (hash: string) => {
  const oldURL = location.href;
  history.replaceState(null, '', hash);
  const event = Object.assign(new Event('hashchange'), { oldURL, newURL: location.href });
  window.dispatchEvent(event);
};
const toastText = () => house.$('#toast').textContent ?? '';
const document_ = (id: string): ShareDocument => ({ ...house.demo(), id, name: id });

test('a link pasted into an open tab opens, and the project on screen is left alone', async () => {
  await house.install(document_('mine'));
  paste(await encodeShareLinkHash(document_('theirs')));
  await until(() => house.app.current.id === 'theirs', 'the received project is shown');
  assert.equal(house.app.readOnlyLink, true);
  assert.ok(house.stored('mine'));
  assert.equal(house.stored('theirs'), undefined);

  // A broken link after it leaves the received project and its address.
  const address = location.hash;
  paste('#p3:AAAA');
  await until(() => /tronqué/.test(toastText()), 'the refusal says why');
  assert.equal(house.app.current.id, 'theirs');
  assert.equal(location.hash, address);
});

test('a received link added to the projects opens that copy the next time', async () => {
  const received = document_('shared');
  const link = await encodeShareLinkHash(received);
  await house.share.adoptReceived(received);
  const { id } = house.app.current;
  assert.match(id, /^shared-[0-9a-f]{8}$/);
  house.view.loadProject('studio-demo');
  paste(link);
  await until(() => house.app.current.id === id, 'the copy is shown');
  assert.equal(house.app.readOnlyLink, false);
});

test('a broken file is refused as such, without blaming the storage', async () => {
  await house.library.importProject(new File(['{"id": '], 'maison.json'));
  assert.match(toastText(), /fichier est abîmé/);
  assert.doesNotMatch(toastText(), /stockage|données locales/);
});

test('renaming a project refreshes the address', async () => {
  await house.install(document_('renamed'));
  await until(() => location.hash.startsWith('#p3:'), 'the first address is written');
  await new Promise((resolve) => setTimeout(resolve, 600));
  const address = location.hash;
  const renaming = house.library.renameProject();
  const dialog = [...document.querySelectorAll('dialog')].find((d) => d.open)!;
  dialog.querySelector('input')!.value = 'Autre nom';
  dialog.close('confirm');
  await renaming;
  await until(() => location.hash !== address, 'the address follows the name');
});

test('a link pasted while a window is open waits, so its draft cannot reach another project', async () => {
  await house.install(document_('target'));
  const link = await encodeShareLinkHash(document_('target'));
  await house.install(document_('edited'));
  const address = location.hash;
  const dialog = document.createElement('dialog');
  document.body.append(dialog);
  dialog.showModal();
  paste(link);
  assert.match(toastText(), /Fermez/);
  assert.equal(location.hash, address);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(house.app.current.id, 'edited');
  dialog.close();
  dialog.remove();
  paste(link);
  await until(() => house.app.current.id === 'target', 'the link opens once the window is closed');
});
