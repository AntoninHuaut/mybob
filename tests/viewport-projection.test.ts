import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { ViewportProjection } from '../src/ui/viewportProjection';
import type { FrameInfo, HouseViewer } from '../src/scene/viewer';
import type { Level } from '../src/model/types';

const level: Level = {
  id: 'test',
  name: 'Test level',
  elevation: 3,
  ceilingHeight: 2.5,
  outline: [
    [0, 0],
    [4, 0],
    [4, 3],
    [0, 3],
  ],
  walls: [],
  rooms: [
    {
      id: 'small',
      name: 'Small room',
      kind: 'bathroom',
      polygon: [
        [0, 0],
        [1, 0],
        [1, 2],
        [0, 2],
      ],
      label: [0.5, 1],
      viewpoint: [0.5, 1],
      floorOffset: -0.12,
    },
  ],
  lights: [],
  spawn: { position: [2, 2], yaw: 0 },
};
const frame: FrameInfo = {
  position: [2, 1],
  headingDegrees: 45,
  planUpDegrees: 90,
  roomId: 'small',
  nearDoor: true,
  nearFurnitureId: 'sofa',
  locked: false,
};
const preferences = { showLabels: true, showDimensions: true, northAngleDeg: 10 };

test('still frames skip projection and camera movement restores it immediately', () => {
  const { projection, view, heights } = setup();
  const still = { ...frame, cameraMoved: false };
  projection.update(view, still, preferences);
  const count = heights.length;
  projection.update(view, still, preferences);
  assert.equal(heights.length, count);
  projection.update(view, { ...frame, cameraMoved: true }, preferences);
  assert.ok(heights.length > count);
  const movedCount = heights.length;
  projection.update(view, still, { ...preferences, selectedRoomId: 'small' });
  assert.ok(heights.length > movedCount);
});

function setup(
  getObstacles: () => { x: number; y: number; width: number; height: number }[] = () => [],
) {
  const window = new Window();
  window.document.body.innerHTML = `<div id="viewport">
    <div id="orientation-arrow"></div><div id="scene-labels"><button data-label="small"></button></div>
    <span id="width-label"></span><span id="depth-label"></span>
    <div id="walk-start" hidden></div><div id="door-prompt"><kbd>E</kbd><span id="door-prompt-label"></span></div><div id="stair-prompt" hidden><span id="stair-prompt-label"></span></div><div id="furniture-edit-prompt"></div>
    <button id="resume-walk"></button><svg><g id="map-marker"></g></svg><span id="mini-caption"></span>
  </div>`;
  const viewport = window.document.querySelector('#viewport')! as unknown as HTMLElement;
  Object.defineProperties(viewport, { clientWidth: { value: 500 }, clientHeight: { value: 400 } });
  const moves: { x: number; y: number; visible: boolean }[] = [];
  const projection = new ViewportProjection(
    viewport,
    { moveTo: (point) => moves.push(point) },
    getObstacles,
  );
  const heights: (number | undefined)[] = [];
  const view: Pick<HouseViewer, 'mode' | 'level' | 'measureMode' | 'measurement' | 'project'> = {
    mode: 'overview',
    level,
    measureMode: false,
    measurement: undefined,
    project(_point, height) {
      heights.push(height);
      return { x: 200, y: 150, visible: true };
    },
  };
  const el = (selector: string) => viewport.querySelector<HTMLElement>(selector)!;
  return { window, viewport, projection, view, moves, heights, el };
}

test('viewport labels retain selected small rooms and follow replacements after project reload', () => {
  const { projection, view, el } = setup();
  projection.update(view, frame, preferences);
  assert.equal(el('[data-label]').hidden, true);
  assert.equal(el('#orientation-arrow').style.transform, 'rotate(100deg)');
  projection.update(view, frame, { ...preferences, selectedRoomId: 'small' });
  assert.equal(el('[data-label]').hidden, false);
  assert.equal(el('[data-label]').style.left, '200px');
  const old = el('[data-label]');
  el('#scene-labels').innerHTML = '<button data-label="small"></button>';
  projection.update(view, frame, { ...preferences, selectedRoomId: 'small' });
  assert.equal(old.isConnected, false);
  assert.equal(el('[data-label]').style.left, '200px');
  assert.equal(el('#width-label').textContent, '4,00 m');
  assert.equal(el('#depth-label').textContent, '3,00 m');
});

test('measurement projection uses the lowered floor, and the walk HUD respects dialogs and capture', () => {
  const { window, projection, view, el, moves, heights } = setup();
  Object.assign(view, { measurement: { a: [0.2, 0.5], b: [0.8, 1.5] } });
  projection.update(view, frame, preferences);
  assert.ok(Math.abs(heights.at(-1)! - -0.02) < 1e-9);
  assert.deepEqual(moves, [{ x: 200, y: 150, visible: true }]);
  Object.assign(view, { mode: 'walk', measurement: undefined });
  projection.update(view, frame, preferences);
  assert.equal(el('#mini-caption').textContent, 'Small room');
  assert.equal(el('#map-marker').getAttribute('transform'), 'translate(2 1) rotate(45)');
  assert.equal(el('#door-prompt').hidden, false);
  assert.equal(el('#furniture-edit-prompt').hidden, false);
  // A swinging part of a piece (a shower flap) offers both keys: the furniture prompt steps below.
  assert.equal(el('#furniture-edit-prompt').dataset.stacked, 'true');
  assert.equal(el('#door-prompt-label').textContent, 'Ouvrir / fermer');
  projection.update(view, { ...frame, nearDoor: false }, preferences);
  assert.equal(el('#furniture-edit-prompt').dataset.stacked, 'false');
  const nearPost = { label: 'Baisser le volet', on: false };
  projection.update(view, { ...frame, nearDoor: false, nearPost }, preferences);
  assert.equal(el('#door-prompt').hidden, false);
  assert.equal(el('#door-prompt-label').textContent, 'Baisser le volet');
  const unlinked = { ...frame, nearDoor: false, nearPost: { label: 'Non relié' } };
  projection.update(view, unlinked, preferences);
  assert.equal(el('#door-prompt kbd').hidden, true, 'an unlinked post has no key to press');
  projection.update(view, frame, preferences);
  assert.equal(el('#resume-walk').hidden, false);
  assert.equal(el('#stair-prompt').hidden, true);
  projection.update(view, { ...frame, nearStair: 'down' }, preferences);
  assert.equal(el('#stair-prompt').hidden, false);
  assert.equal(el('#stair-prompt-label').textContent, 'Descendre');
  window.document.body.insertAdjacentHTML('beforeend', '<dialog open></dialog>');
  projection.update(view, { ...frame, locked: true }, preferences);
  assert.equal(el('#furniture-edit-prompt').hidden, true);
  assert.equal(el('#resume-walk').hidden, true);
  projection.update(view, frame, preferences);
  assert.equal(el('#resume-walk').hidden, false);
  window.document.querySelector('#viewport')!.classList.add('touch-walk');
  projection.update(view, frame, preferences);
  assert.equal(el('#resume-walk').hidden, true, 'a finger has no mouse to capture again');
  window.document.querySelector('#viewport')!.classList.remove('touch-walk');
  el('#walk-start').hidden = false;
  projection.update(view, frame, preferences);
  assert.equal(el('#door-prompt').hidden, true);
  assert.equal(el('#resume-walk').hidden, true);
  Object.assign(view, { mode: 'plan' });
  projection.update(view, frame, preferences);
  assert.equal(el('#map-marker').getAttribute('visibility'), 'hidden');
});

test('keyboard selection changes invalidate still-frame label obstacles', () => {
  const { projection, view, heights, window } = setup();
  const still = { ...frame, cameraMoved: false };
  projection.update(view, still, preferences);
  const count = heights.length;
  projection.update(view, still, preferences);
  assert.equal(heights.length, count);
  window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
  projection.update(view, still, preferences);
  assert.ok(heights.length > count);
});

test('furniture revisions move labels away from changed obstacles without idle layout work', () => {
  let obstacles = [{ x: 0, y: 0, width: 30, height: 30 }];
  let queries = 0;
  const { projection, view, el } = setup(() => {
    queries++;
    return obstacles;
  });
  Object.assign(view, { mode: 'plan' });
  const label = el('[data-label]');
  Object.defineProperties(label, { offsetWidth: { value: 100 }, offsetHeight: { value: 24 } });
  const still = { ...frame, cameraMoved: false, furnitureObstaclesRevision: 1 };
  projection.update(view, still, preferences);
  const first = [label.style.left, label.style.top, label.hidden];
  assert.equal(queries, 1);
  projection.update(view, still, preferences);
  assert.equal(queries, 1);
  obstacles = [{ x: 140, y: 120, width: 120, height: 60 }];
  projection.update(view, { ...still, furnitureObstaclesRevision: 2 }, preferences);
  assert.equal(queries, 2);
  assert.notDeepEqual([label.style.left, label.style.top, label.hidden], first);
  projection.update(view, { ...still, furnitureObstaclesRevision: 2 }, preferences);
  assert.equal(queries, 2);
});

test('a still frame drawn again writes nothing to the page, in Vue 3D or in the visit', async () => {
  for (const mode of ['overview', 'walk'] as const) {
    const { window, viewport, projection, view } = setup();
    Object.assign(view, { mode });
    const still = { ...frame, cameraMoved: false };
    projection.update(view, still, preferences);
    const records: unknown[] = [];
    const observer = new window.MutationObserver((list) => records.push(...list));
    observer.observe(viewport as unknown as Parameters<typeof observer.observe>[0], {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
    projection.update(view, still, preferences);
    projection.update(view, still, { ...preferences });
    await new Promise((resolve) => setTimeout(resolve, 0));
    observer.disconnect();
    assert.equal(records.length, 0, `${mode}: no DOM write for an unchanged frame`);
  }
});

test('each flight reads « Monte » behind its foot, in Plan only, and room names avoid it', () => {
  const { projection, view, el } = setup();
  const stairs = [
    { id: 'escalier', start: [1, 1], end: [3, 1], width: 0.9, rise: 2.7, steps: 12 },
  ] as Level['stairs'];
  Object.assign(view, {
    level: { ...level, stairs },
    project: ([x, z]: [number, number]) => ({ x: x * 100, y: z * 100, visible: true }),
  });
  el('#scene-labels').insertAdjacentHTML(
    'beforeend',
    '<span data-stair-mark="escalier" hidden></span>',
  );
  const mark = el('[data-stair-mark]');
  projection.update(view, frame, preferences);
  assert.equal(mark.hidden, true, 'Vue 3D shows the flight itself');
  Object.assign(view, { mode: 'plan' });
  projection.update(view, frame, { ...preferences, showLabels: false });
  assert.deepEqual([mark.hidden, mark.style.left, mark.style.top], [false, '75px', '100px']);
  Object.assign(view, { mode: 'walk' });
  projection.update(view, frame, preferences);
  assert.equal(mark.hidden, true);
});

test('plan scale bar appears in Plan with zoom-aware metric label and hides in other modes', () => {
  const { viewport, projection, view, el } = setup();
  viewport.insertAdjacentHTML(
    'beforeend',
    '<div id="plan-scale-bar" hidden><div id="plan-scale-track"></div><span id="plan-scale-label"></span></div>',
  );
  Object.assign(view, {
    mode: 'plan',
    project: ([x, z]: [number, number]) => ({ x: x * 52, y: z * 52, visible: true }),
  });
  projection.update(view, frame, preferences);
  assert.equal(el('#plan-scale-bar').hidden, false);
  assert.equal(el('#plan-scale-track').style.width, '104px');
  assert.equal(el('#plan-scale-label').textContent, '2 m');

  Object.assign(view, { mode: 'overview' });
  projection.update(view, frame, preferences);
  assert.equal(el('#plan-scale-bar').hidden, true);
});

test('overview keeps the selected label when anchors coincide', () => {
  const { projection, view, el } = setup();
  Object.assign(view, {
    mode: 'overview',
    level: { ...level, rooms: [level.rooms[0], { ...level.rooms[0], id: 'other', planArea: 8 }] },
  });
  el('#scene-labels').insertAdjacentHTML('beforeend', '<button data-label="other"></button>');
  projection.update(view, frame, { ...preferences, selectedRoomId: 'small' });
  assert.equal(el('[data-label="small"]').hidden, false);
  assert.equal(el('[data-label="other"]').hidden, true);
});
