import assert from 'node:assert/strict';
import test from 'node:test';
import type { ShareDocument } from '../src/model/linkPacker';
import { decodeShareLinkHash, encodeShareLinkHash } from '../src/model/shareLink';
import { houseId, joinHouse, MAX_SUBPROJECTS, splitHouse } from '../src/model/subprojects';
import { validateProject } from '../src/model/validate';
import { emptyHouse } from '../src/model/wallDraft';

const plan = (id: string, name: string): ShareDocument => ({ ...emptyHouse(id), name });
const house = {
  schemaVersion: 1 as const,
  id: 'house',
  name: 'Ma maison',
  activeId: 'attic',
  subprojects: [plan('house', 'Sans escalier'), plan('attic', 'Avec escalier')],
};
const open = (input: unknown) => {
  const { activeId, plans } = splitHouse(input);
  return { activeId, plans: plans.map((entry) => validateProject(entry)) };
};

test('a house file opens as plans of one house, and is written back the same', () => {
  const { activeId, plans } = open(house);
  assert.equal(activeId, 'house/attic');
  assert.deepEqual(
    plans.map((p) => [p.id, p.name, p.subproject]),
    [
      ['house', 'Ma maison', { house: 'house', name: 'Sans escalier' }],
      ['house/attic', 'Ma maison', { house: 'house', name: 'Avec escalier' }],
    ],
  );
  assert.deepEqual(plans.map(houseId), ['house', 'house']);
  assert.deepEqual(joinHouse(plans, activeId), house);
});

test('a plan alone keeps the plain format, under the identifier and name of its house', () => {
  const alone = plan('alone', 'Seule');
  assert.deepEqual(joinHouse(open(alone).plans, 'alone'), alone);
  const last = open(house).plans[1];
  assert.deepEqual(joinHouse([last], last.id), plan('house', 'Ma maison'));
});

test('a house file with broken sub-projects is refused', () => {
  const [first, second] = house.subprojects;
  for (const bad of [
    { ...house, activeId: 'gone' },
    { ...house, id: '' },
    { ...house, subprojects: [] },
    { ...house, subprojects: [first, { ...second, id: first.id }] },
    { ...house, subprojects: [first, { ...second, name: ' ' }] },
    {
      ...house,
      subprojects: Array.from({ length: MAX_SUBPROJECTS + 1 }, (_, i) => plan(`${i}`, `${i}`)),
    },
  ])
    assert.throws(() => open(bad), JSON.stringify(bad).slice(0, 80));
});

test('a link carries every sub-project and the one on screen', async () => {
  const hash = await encodeShareLinkHash(house);
  const { document } = await decodeShareLinkHash(hash);
  const { activeId, plans } = open(document);
  assert.equal(activeId, 'house/attic');
  assert.deepEqual(
    plans.map((p) => p.subproject?.name),
    ['Sans escalier', 'Avec escalier'],
  );
});
