import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OPENING_CATALOGUE,
  OPENING_TYPES,
  openingType,
  retypeOpening,
} from '../src/model/openingCatalogue';
import { packShareDocument, unpackShareDocument } from '../src/model/linkPacker';
import type { Opening } from '../src/model/types';
import { validateProject } from '../src/model/validate';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';

test('every catalogue type reads back as itself', () => {
  for (const type of OPENING_TYPES) {
    const opening: Opening = { id: 'o', offset: 0, ...OPENING_CATALOGUE[type].template };
    assert.equal(openingType(opening), type);
  }
});

test('a glazed two-leaf door is a French window, not a double door', () => {
  const door: Opening = { id: 'o', kind: 'door', offset: 0, width: 1.4, height: 2.15 };
  assert.equal(openingType({ ...door, glazed: true, leaves: 2 }), 'french-window');
  assert.equal(openingType({ ...door, leaves: 2 }), 'double-door');
});

test('retyping keeps id, place, width and side, and takes the new type’s other values', () => {
  const window: Opening = {
    id: 'w',
    kind: 'window',
    offset: 1.2,
    width: 1.6,
    height: 1.25,
    sill: 0.95,
    exterior: true,
  };
  assert.deepEqual(retypeOpening(window, 'bay'), {
    id: 'w',
    offset: 1.2,
    kind: 'sliding',
    width: 1.6,
    height: 2.15,
    sill: 0,
    exterior: true,
  });
  const door: Opening = {
    id: 'd',
    kind: 'door',
    offset: 0.5,
    width: 0.8,
    height: 2.1,
    hinge: 'end',
    swing: -1,
  };
  assert.deepEqual(retypeOpening(door, 'french-window'), {
    id: 'd',
    offset: 0.5,
    kind: 'door',
    width: 0.8,
    height: 2.1,
    hinge: 'end',
    swing: -1,
    glazed: true,
  });
  assert.deepEqual(retypeOpening(door, 'passage'), {
    id: 'd',
    offset: 0.5,
    kind: 'passage',
    width: 0.8,
    height: 2.05,
  });
});

test('the hinge side follows an opening between door, window and bay', () => {
  const window: Opening = {
    id: 'w',
    kind: 'window',
    offset: 1,
    width: 1.2,
    height: 1.2,
    sill: 0.9,
    hinge: 'end',
  };
  const bay = retypeOpening(window, 'bay');
  assert.equal(bay.hinge, 'end', 'the leaf slides from the side the casement hung on');
  assert.equal(retypeOpening(bay, 'door').hinge, 'end');
  assert.equal(retypeOpening(retypeOpening(bay, 'french-window'), 'window').hinge, 'end');
  assert.equal(retypeOpening(window, 'double-door').hinge, undefined);
  assert.equal(retypeOpening(window, 'passage').hinge, undefined);
  assert.equal(retypeOpening(window, 'garage').hinge, undefined);
});

test('a window’s and a bay’s hinge survive export, import and a share link', () => {
  const project = emptyHouse('vitrages');
  project.levels[0] = addWallChain(
    project.levels[0],
    [
      [1, 1],
      [7, 1],
      [7, 5],
      [1, 5],
    ],
    true,
    0.2,
  );
  project.levels[0].walls[0].openings = [
    { id: 'f', kind: 'window', offset: 0.5, width: 1.2, height: 1.2, sill: 0.9, hinge: 'end' },
    { id: 'b', kind: 'sliding', offset: 2.5, width: 2.4, height: 2.15, sill: 0, hinge: 'end' },
  ];
  const exported = validateProject(JSON.parse(JSON.stringify(project)));
  const linked = validateProject(unpackShareDocument(packShareDocument(project)));
  for (const read of [exported, linked])
    assert.deepEqual(
      read.levels[0].walls[0].openings!.map((o) => o.hinge),
      ['end', 'end'],
    );
});

test('a door’s colour and leaf design survive export, import, a share link and a retype', () => {
  const project = emptyHouse('portes');
  project.levels[0] = addWallChain(
    project.levels[0],
    [
      [1, 1],
      [7, 1],
      [7, 5],
      [1, 5],
    ],
    true,
    0.2,
  );
  const front: Opening = {
    id: 'p',
    kind: 'door',
    offset: 1,
    width: 0.9,
    height: 2.15,
    color: '#263038',
    leafDesign: 'glazed-strip',
  };
  project.levels[0].walls[0].openings = [front];
  const exported = validateProject(JSON.parse(JSON.stringify(project)));
  const linked = validateProject(unpackShareDocument(packShareDocument(project)));
  for (const read of [exported, linked]) {
    const door = read.levels[0].walls[0].openings![0];
    assert.equal(door.color, '#263038');
    assert.equal(door.leafDesign, 'glazed-strip');
  }
  const window = retypeOpening(front, 'window');
  assert.equal(window.color, '#263038', 'the colour follows a retype');
  assert.equal(window.leafDesign, undefined, 'a design belongs to a solid door');
  assert.equal(retypeOpening(front, 'door').leafDesign, 'glazed-strip');
  const pane = { ...window, frosted: true as const };
  project.levels[0].walls[0].openings = [pane];
  const frostedReads = [
    validateProject(JSON.parse(JSON.stringify(project))),
    validateProject(unpackShareDocument(packShareDocument(project))),
  ];
  for (const read of frostedReads) assert.equal(read.levels[0].walls[0].openings![0].frosted, true);
  assert.equal(retypeOpening(pane, 'window').frosted, true, 'frosting follows a glazed retype');
  assert.equal(retypeOpening(pane, 'door').frosted, undefined, 'a solid door has no glass');
  for (const noShutter of [undefined, true] as const)
    for (const frosted of [undefined, true] as const) {
      const { frosted: _, ...plain } = pane;
      const opening = { ...plain, ...(frosted && { frosted }), ...(noShutter && { noShutter }) };
      project.levels[0].walls[0].openings = [opening];
      for (const read of [
        validateProject(JSON.parse(JSON.stringify(project))),
        validateProject(unpackShareDocument(packShareDocument(project))),
      ]) {
        const [linked] = read.levels[0].walls[0].openings!;
        assert.deepEqual([linked.frosted, linked.noShutter], [frosted, noShutter]);
      }
    }
  const rolled: Opening = { ...retypeOpening(front, 'french-window'), shutter: true };
  project.levels[0].walls[0].openings = [rolled];
  for (const read of [
    validateProject(JSON.parse(JSON.stringify(project))),
    validateProject(unpackShareDocument(packShareDocument(project))),
  ])
    assert.equal(read.levels[0].walls[0].openings![0].shutter, true);
  assert.equal(retypeOpening(rolled, 'french-window').shutter, true);
  assert.equal('shutter' in retypeOpening(rolled, 'door'), false);
  const bare = { ...window, noShutter: true as const };
  assert.equal(retypeOpening(bare, 'bay').noShutter, true);
  assert.equal(retypeOpening(bare, 'door').noShutter, undefined, 'a door has no shutter');
  for (const bad of [
    { ...front, leafDesign: 'stars' },
    { ...front, color: 'blue' },
    { ...front, glazed: true },
    { ...front, leafDesign: undefined, frosted: true },
    { ...front, leafDesign: undefined, noShutter: true },
    { ...front, leafDesign: undefined, shutter: true },
    { ...front, kind: 'window', height: 1.2, sill: 0.9 },
  ]) {
    project.levels[0].walls[0].openings = [bad as Opening];
    assert.throws(
      () => validateProject(JSON.parse(JSON.stringify(project))),
      /porte|couleur|vitrage|volet/i,
    );
  }
});
