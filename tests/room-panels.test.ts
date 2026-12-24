import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { HouseViewer } from '../src/scene/viewer';
import { exportSceneImage } from '../src/ui/imageExport';
import {
  areaTotals,
  roomDetailHtml,
  roomPaintHtml,
  roomRowsHtml,
  roomSummaryHtml,
  sceneLabelsHtml,
  surfaceRows,
} from '../src/ui/roomPanels';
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
  assert.match(
    html,
    /data-testid="stat-habitable"[^>]*><strong[^>]*>12,00<\/strong><span[^>]*>m² habitables au plan/,
  );
});

test('the living area stays computed without planArea', () => {
  const html = roomSummaryHtml(level([room('sejour', 'living')]), {
    areasFromPlan: false,
    icon,
  });
  assert.match(
    html,
    /data-testid="stat-habitable"[^>]*><strong[^>]*>12,00<\/strong><span[^>]*>m² habitables</,
  );
  assert.doesNotMatch(html, /au plan/);
});

test('the garage is kept out of the living total', () => {
  const html = roomSummaryHtml(
    level([room('sejour', 'living', 12), room('garage', 'garage', 18)]),
    { areasFromPlan: true, icon },
  );
  assert.match(
    html,
    /data-testid="stat-habitable"[^>]*><strong[^>]*>12,00<\/strong><span[^>]*>m² habitables au plan/,
  );
  assert.match(html, /data-testid="stat-garage"[\s\S]*Garage <span[^>]*>18,00 m²/);
});

/**
 * The attic fixture: a 4 × 3 m room under a ceiling rising south from 1.20 m on the north
 * side, which reaches 1.80 m 60 cm in. Its plan states the printed floor area, 12 m², while
 * only 9.60 m² of it is habitable.
 */
const attic = (rooms: Room[] = [room('chambre', 'bedroom', 12)]): Level => ({
  ...level(rooms),
  ceilingSlopes: [{ id: 'r', start: [4, 0], end: [0, 0], height: 1.2, rise: 1 }],
});
const figure = (value: string) => new RegExp(`<strong[^>]*>${value} m²</strong>`);

test('the plan’s area is a floor area: an attic room matching it is not flagged', () => {
  const house = attic();
  assert.doesNotMatch(roomRowsHtml(house, undefined, icon), /contour|<sup/i);
  assert.doesNotMatch(roomDetailHtml(house.rooms[0], house, icon), /precision-note/);
  // Stating the habitable area instead is now a gap.
  const wrong = attic([room('chambre', 'bedroom', 9.6)]);
  assert.match(roomRowsHtml(wrong, undefined, icon), /<sup/);
  assert.match(roomDetailHtml(wrong.rooms[0], wrong, icon), /data-testid="precision-note"/);
});

test('an attic room shows three lines that add up, a flat one its habitable area only', () => {
  const house = attic();
  assert.deepEqual(surfaceRows(house.rooms[0], house), [
    ['Surface habitable (≥ 1,80 m)', 9.6],
    ['Sous 1,80 m', 2.4],
    ['Surface au sol', 12],
  ]);
  const card = roomDetailHtml(house.rooms[0], house, icon);
  assert.match(card, new RegExp(`Surface habitable \\(≥ 1,80 m\\)</span>${figure('9,60').source}`));
  assert.match(card, new RegExp(`Sous 1,80 m</span>${figure('2,40').source}`));
  assert.match(card, new RegExp(`Surface au sol</span>${figure('12,00').source}`));
  assert.match(card, /data-testid="room-area"[^>]*>9,60 m² <span[^>]*>habitables/);
  // Rounded apart, the habitable and low parts would show 9.61 + 2.40 for 12.00 here.
  const edge = attic([
    {
      ...room('chambre', 'bedroom'),
      polygon: [
        [0, 0],
        [4.0016, 0],
        [4.0016, 3],
        [0, 3],
      ],
    },
  ]);
  const [habitable, under, floor] = surfaceRows(edge.rooms[0], edge).map(([, value]) => value);
  assert.equal((habitable + under).toFixed(2), floor.toFixed(2));
  const flat = level([room('chambre', 'bedroom', 12)]);
  assert.deepEqual(surfaceRows(flat.rooms[0], flat), [['Surface habitable', 12]]);
  const flatCard = roomDetailHtml(flat.rooms[0], flat, icon);
  assert.doesNotMatch(flatCard, /Sous 1,80 m|Surface au sol|Surface utile/);
});

test('garages and storage rooms count on the floor, not as habitable', () => {
  for (const kind of ['garage', 'storage'] as const) {
    const flat = level([room('sejour', 'living', 12), room('annexe', kind, 18)]);
    assert.deepEqual(surfaceRows(flat.rooms[1], flat), [['Surface au sol', 12]]);
    assert.deepEqual(areaTotals([flat]), { habitable: 12, floor: 30 });
  }
});

test('unused space is counted nowhere, listed nowhere, and labelled by what it is', () => {
  const attic = level([room('sejour', 'living', 12), room('sous-pente', 'unused')]);
  assert.deepEqual(areaTotals([attic]), { habitable: 12, floor: 12 });
  assert.deepEqual(surfaceRows(attic.rooms[1], attic), []);
  assert.doesNotMatch(roomRowsHtml(attic, undefined, icon), /sous-pente/);
  // Still selectable on the plan, to be given another type: its label names it, without area.
  const labels = sceneLabelsHtml(attic, undefined);
  assert.match(labels, /data-label="sous-pente"><span>Espace perdu<\/span><\/button>/);
});

test('each level totals its habitable and floor areas, and the house adds them up', () => {
  const ground = level([room('sejour', 'living', 12), room('cellier', 'storage', 5)]);
  const above = attic();
  const summary = roomSummaryHtml(above, { areasFromPlan: true, icon, house: [ground, above] });
  assert.match(
    summary,
    /data-testid="stat-habitable"[^>]*><strong[^>]*>9,60<\/strong><span[^>]*>m² habitables</,
  );
  assert.match(
    summary,
    /data-testid="stat-floor"[^>]*><strong[^>]*>12,00<\/strong><span[^>]*>m² au sol</,
  );
  assert.match(
    summary,
    /data-testid="stat-house"[\s\S]*Toute la maison<span[^>]*>21,60 m² \/ 29,00 m²<\/span>/,
  );
  const alone = roomSummaryHtml(ground, { areasFromPlan: true, icon, house: [ground] });
  assert.match(
    alone,
    /data-testid="stat-habitable"[^>]*><strong[^>]*>12,00<\/strong><span[^>]*>m² habitables au plan</,
  );
  assert.match(
    alone,
    /data-testid="stat-floor"[^>]*><strong[^>]*>17,00<\/strong><span[^>]*>m² au sol au plan</,
  );
  assert.doesNotMatch(alone, /Toute la maison/);
});

test('under a slope both totals are measured on the drawing, as the room cards are', () => {
  // The plan prints 12.50 m² where 12.00 m² are drawn: the totals must still add up.
  const house = attic([room('chambre', 'bedroom', 12.5)]);
  assert.deepEqual(areaTotals([house]), { habitable: 9.6, floor: 12 });
  const flat = level([room('chambre', 'bedroom', 12.5)]);
  assert.deepEqual(areaTotals([flat]), { habitable: 12.5, floor: 12.5 });
});

test('the list, the plan labels and the PNG export show the same habitable figure', async (t) => {
  const house = attic();
  assert.match(sceneLabelsHtml(house, undefined), /<small>9,60 m²<\/small>/);
  assert.match(roomRowsHtml(house, undefined, icon), /9,60<small[^>]*>m²/);
  assert.equal((await exportedTexts(t, house)).join(' | '), 'chambre · 9,60 m²');
});

/** The texts the PNG export writes for a level seen in Plan, without header or dimensions. */
async function exportedTexts(t: TestContext, shown: Level) {
  const texts: string[] = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  const context = {
    drawImage() {},
    save() {},
    translate() {},
    scale() {},
    restore() {},
    fillRect() {},
    fillText: (text: string) => texts.push(text),
    measureText: () => ({ width: 40 }),
  };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: (tag: string) =>
        tag === 'a'
          ? { click() {} }
          : { getContext: () => context, toBlob: (done: (blob: Blob) => void) => done(new Blob()) },
    },
  });
  t.mock.method(URL, 'createObjectURL', () => 'blob:test');
  t.mock.method(URL, 'revokeObjectURL', () => {});
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const viewer = {
    mode: 'plan',
    level: shown,
    canvas: { clientWidth: 800, clientHeight: 600 },
    prepareCapture: async () => {},
    captureCanvas: () => ({ width: 800, height: 600 }),
    project: () => ({ x: 400, y: 300, visible: true }),
    scene: { meshes: [] },
  } as unknown as HouseViewer;
  await exportSceneImage(viewer, {
    labels: true,
    dimensions: false,
    header: false,
    projectName: 'Projet',
    levelName: 'Niveau',
  });
  t.mock.timers.tick(1000);
  return texts;
}

test('a room without viewpoint offers no visit and says why', () => {
  const { viewpoint: _, ...strip } = room('comble', 'storage');
  const card = roomDetailHtml(strip, level([strip]), icon);
  assert.match(card, /<button id="visit-room" data-testid="visit-room"[^>]* disabled>/);
  assert.match(card, /Pas de visite : moins de 1,80 m de plafond partout/);
  const visited = room('sejour', 'living');
  assert.doesNotMatch(roomDetailHtml(visited, level([visited]), icon), /disabled/);
});

test('a PNG export names an unused space as the plan does, without its area', async (t) => {
  const texts = await exportedTexts(t, level([room('Sous-pente', 'unused')]));
  assert.deepEqual(texts, ['Espace perdu']);
});

test('maison fermée PNG export labels the header Vue 3D and skips interior room labels', async (t) => {
  const texts: string[] = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  const context = {
    drawImage() {},
    fillRect() {},
    fillText: (text: string) => texts.push(text),
    measureText: () => ({ width: 40 }),
  };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: (tag: string) =>
        tag === 'a'
          ? { click() {} }
          : { getContext: () => context, toBlob: (done: (blob: Blob) => void) => done(new Blob()) },
    },
  });
  t.mock.method(URL, 'createObjectURL', () => 'blob:test');
  t.mock.method(URL, 'revokeObjectURL', () => {});
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const shown = level([room('sejour', 'living', 12)]);
  const viewer = {
    mode: 'overview',
    exteriorView: true,
    level: shown,
    canvas: { clientWidth: 800, clientHeight: 600 },
    prepareCapture: async () => {},
    captureCanvas: () => ({ width: 800, height: 600 }),
    project: () => ({ x: 400, y: 300, visible: true }),
    scene: { meshes: [] },
  } as unknown as HouseViewer;
  await exportSceneImage(viewer, {
    labels: true,
    dimensions: true,
    header: true,
    projectName: 'Projet',
    levelName: 'RDC',
  });
  t.mock.timers.tick(1000);
  // One 3D view: the export header names the mode, not the closed-house state.
  assert.ok(texts.some((text) => text.includes('Vue 3D')));
  assert.ok(!texts.some((text) => text.includes('sejour')));
});

test('roomPaintHtml keeps palette swatches and actions without a native color input', () => {
  const plain = roomPaintHtml(room('sejour', 'living'));
  assert.doesNotMatch(plain, /type="color"|data-paint-custom/);
  assert.equal([...plain.matchAll(/data-paint="/g)].length, 8);
  assert.match(plain, /data-paint-brush/);
  assert.match(plain, /data-paint-sample/);
  assert.match(plain, /data-paint-clear/);
  assert.match(plain, /data-paint-sampled[^>]*hidden/);

  const custom = roomPaintHtml({ ...room('sejour', 'living'), wallColor: '#123456' });
  assert.match(
    custom,
    /<button type="button" class="[^"]*" data-paint="#123456" data-paint-sampled style="--swatch: #123456" title="Teinte personnalisée \(#123456\)" aria-label="Teinte personnalisée \(#123456\)" aria-pressed="true"><\/button>/,
  );
});
test('unused room details do not advertise floor area or nominal headroom', () => {
  const r = room('unused', 'unused');
  const card = roomDetailHtml(r, level([r]), icon);
  assert.match(card, /Espace perdu/);
  assert.doesNotMatch(card, /m²|moins de 1,80/);
});
