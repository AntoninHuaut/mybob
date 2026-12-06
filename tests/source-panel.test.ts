import assert from 'node:assert/strict';
import test from 'node:test';
import { areaGap, gapLabel, sourceDialogHtml } from '../src/ui/sourcePanel';
import type { HouseProject, Level, Room } from '../src/model/types';

const outline: [number, number][] = [
  [0, 0],
  [4, 0],
  [4, 3],
  [0, 3],
];

const room = (id: string, planArea?: number): Room => ({
  id,
  name: id,
  kind: 'living',
  polygon: outline,
  label: [2, 1.5],
  viewpoint: [2, 1.5],
  ...(planArea === undefined ? {} : { planArea }),
});

const level = (rooms: Room[]): Level => ({
  id: 'niveau',
  name: 'Niveau',
  elevation: 0,
  ceilingHeight: 2.5,
  outline,
  walls: [],
  rooms,
  lights: [],
  spawn: { position: [2, 1.5], yaw: 0 },
});

const project = (rooms: Room[], withSite = false): HouseProject => ({
  schemaVersion: 1,
  id: 'projet',
  name: 'Projet',
  description: '',
  units: 'm',
  source: { title: 'Titre du document', status: 'Démonstration', notes: ['Note du document'] },
  levels: [level(rooms)],
  ...(withSite ? { site: { boundary: outline, elevation: 0, notes: ['Note du terrain'] } } : {}),
});

test('the gap compares the reconstructed area with the one stated on the plan', () => {
  assert.equal(areaGap(room('sans-plan'), 12), undefined);
  assert.equal(areaGap(room('egal', 12), 12), 0);
  assert.equal(areaGap(room('plus-petit', 12.5), 12), -0.5);
  assert.equal(areaGap(room('plus-grand', 11.5), 12), 0.5);
});

test('a gap within tolerance reads « équivalent » rather than a noisy figure', () => {
  assert.equal(gapLabel(undefined), '-');
  assert.equal(gapLabel(0), 'équivalent');
  assert.equal(gapLabel(0.1), 'équivalent');
  assert.equal(gapLabel(-0.1), 'équivalent');
  assert.equal(gapLabel(0.12), '+0,12 m²');
  assert.equal(gapLabel(-0.12), '−0,12 m²');
});

test('areas come before the document notes', () => {
  const html = sourceDialogHtml(
    project([room('Espace de vie', 12)]),
    level([room('Espace de vie', 12)]),
  );
  const table = html.indexOf('area-table');
  const notes = html.indexOf('Ce que dit le document');
  assert.ok(table > 0 && notes > 0, 'la table et les notes sont présentes');
  assert.ok(table < notes, 'la table des surfaces précède les notes');
});

test('the Écart column appears as soon as a room states its area on the plan', () => {
  const compared = sourceDialogHtml(
    project([room('Espace de vie', 12)]),
    level([room('Espace de vie', 12)]),
  );
  assert.match(compared, /<th[^>]*>Écart<\/th>/);
  assert.match(compared, /équivalent/);
  assert.doesNotMatch(compared, /n’annonce pas de surface au plan/);

  const bare = sourceDialogHtml(project([room('Espace de vie')]), level([room('Espace de vie')]));
  assert.doesNotMatch(bare, /<th[^>]*>Écart<\/th>/);
  assert.match(bare, /n’annonce pas de surface au plan/);

  const partial = sourceDialogHtml(
    project([room('Espace de vie', 12), room('Couloir')]),
    level([room('Espace de vie', 12), room('Couloir')]),
  );
  assert.match(
    partial,
    /<td[^>]*>Couloir<\/td><td[^>]*>-<\/td><td[^>]*>12,00 m²<\/td><td[^>]*area-gap[^>]*>-<\/td>/,
  );
});

test('a significant gap is flagged in its cell', () => {
  const html = sourceDialogHtml(
    project([room('Salle d’eau', 11.5)]),
    level([room('Salle d’eau', 11.5)]),
  );
  assert.match(html, /area-gap[^>]*differs[^>]*>\+0,50 m²/);
});

test('an attic too compares the floor area with the area stated on the plan', () => {
  // Its plan states the floor, 12 m²; only 8 m² of it stand under 1.80 m or more.
  const house = project([room('Combles', 12)]);
  const attic = house.levels[0];
  attic.ceilingSlopes = [{ id: 'north', start: [4, 0], end: [0, 0], height: 0.8, rise: 1 }];
  const html = sourceDialogHtml(house, attic);
  assert.match(html, /<td[^>]*>Combles<\/td><td[^>]*>12,00 m²<\/td><td[^>]*>12,00 m²<\/td>/);
  assert.match(html, /équivalent/);
  assert.doesNotMatch(html, /sous au moins 1,80 m/);
});

test('the terrain only appears if the project declares one', () => {
  const rooms = [room('Espace de vie', 12)];
  assert.doesNotMatch(sourceDialogHtml(project(rooms), level(rooms)), /Terrain et extérieur/);
  assert.match(sourceDialogHtml(project(rooms, true), level(rooms)), /Terrain et extérieur/);
});
