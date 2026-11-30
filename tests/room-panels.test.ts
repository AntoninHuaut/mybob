import assert from 'node:assert/strict';
import test from 'node:test';
import { roomDetailHtml, roomSummaryHtml, sceneLabelsHtml } from '../src/ui/roomPanels';
import type { Level, Room } from '../src/model/types';

const icon = () => '';

const room = (id: string, kind: Room['kind'], planArea?: number): Room => ({
  id,
  name: id,
  kind,
  polygon: [
    [0, 0],
    [4, 0],
    [4, 3],
    [0, 3],
  ],
  label: [2, 1.5],
  viewpoint: [2, 1.5],
  ...(planArea === undefined ? {} : { planArea }),
});

const level = (rooms: Room[]): Level => ({
  id: 'niveau',
  name: 'Niveau',
  elevation: 0,
  ceilingHeight: 2.5,
  outline: [
    [0, 0],
    [4, 0],
    [4, 3],
    [0, 3],
  ],
  walls: [],
  rooms,
  lights: [],
  spawn: { position: [2, 1.5], yaw: 0 },
});

test('the living area is the plan’s stated one when rooms declare planArea', () => {
  const html = roomSummaryHtml(level([room('sejour', 'living', 12)]), {
    areasFromPlan: true,
    icon,
  });
  assert.match(html, /<strong>12,00<\/strong><span>m² habitables au plan/);
});

test('the living area stays computed without planArea', () => {
  const html = roomSummaryHtml(level([room('sejour', 'living')]), {
    areasFromPlan: false,
    icon,
  });
  assert.match(html, /<strong>12,00<\/strong><span>m² habitables</);
  assert.doesNotMatch(html, /au plan/);
});

test('the garage is kept out of the living total', () => {
  const html = roomSummaryHtml(
    level([room('sejour', 'living', 12), room('garage', 'garage', 18)]),
    { areasFromPlan: true, icon },
  );
  assert.match(html, /<strong>12,00<\/strong><span>m² habitables au plan/);
  assert.match(html, /Garage <span>18,00 m²/);
});

test('under a sloping ceiling, the label shows the habitable area and the card both', () => {
  // Rising south from 1.20 m on the north side: 1.80 m is reached 60 cm in.
  const sloped: Level = {
    ...level([room('chambre', 'bedroom')]),
    ceilingSlopes: [{ id: 'r', start: [4, 0], end: [0, 0], height: 1.2, rise: 1 }],
  };
  assert.match(sceneLabelsHtml(sloped, undefined), /<small>9,60 m²<\/small>/);
  const withPlanArea = { ...sloped, rooms: [room('chambre', 'bedroom', 11)] };
  assert.match(sceneLabelsHtml(withPlanArea, undefined), /<small>9,60 m²<\/small>/);
  assert.match(roomDetailHtml(withPlanArea.rooms[0], withPlanArea, icon), /11,00 m² <span>au plan/);
  const card = roomDetailHtml(sloped.rooms[0], sloped, icon);
  assert.match(card, /9,60 m² <span>habitables/);
  assert.match(card, /Surface habitable \(plafond ≥ 1,80 m\)<\/span><strong>9,60 m²/);
  assert.match(card, /Surface au sol<\/span><strong>12,00 m²/);
  // Without slopes, the floor area, as before.
  const flat = level([room('chambre', 'bedroom')]);
  assert.match(sceneLabelsHtml(flat, undefined), /<small>12,00 m²<\/small>/);
  assert.doesNotMatch(roomDetailHtml(flat.rooms[0], flat, icon), /Surface habitable/);
});

test('a room without viewpoint offers no visit and says why', () => {
  const { viewpoint: _, ...strip } = room('comble', 'storage');
  const card = roomDetailHtml(strip, level([strip]), icon);
  assert.match(card, /<button id="visit-room" class="visit-room" disabled>/);
  assert.match(card, /Pas de visite : moins de 1,80 m de plafond partout/);
  const visited = room('sejour', 'living');
  assert.doesNotMatch(roomDetailHtml(visited, level([visited]), icon), /disabled/);
});
