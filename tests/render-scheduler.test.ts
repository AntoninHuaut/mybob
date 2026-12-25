import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import {
  IDLE_REFRESH_MS,
  RENDER_SETTLE_FRAMES,
  RenderScheduler,
  STATIC_SETTLE_FRAMES,
  wakesScene,
} from '../src/scene/renderScheduler';

const still = () => false;

/** Runs `frames` loop turns 16 ms apart and counts the images drawn. */
function run(
  scheduler: RenderScheduler,
  frames: number,
  start = 0,
  signature: (frame: number) => ArrayLike<number> = () => [1],
  busy: () => boolean = still,
) {
  let drawn = 0;
  for (let frame = 0; frame < frames; frame++)
    if (scheduler.shouldRender(start + frame * 16, signature(frame), busy)) drawn++;
  return drawn;
}

test('a still scene finishes its smoothing then stops redrawing', () => {
  const scheduler = new RenderScheduler();
  assert.equal(run(scheduler, RENDER_SETTLE_FRAMES), RENDER_SETTLE_FRAMES);
  assert.equal(scheduler.idle, true);
  // Half a second of rest: nothing drawn.
  assert.equal(run(scheduler, 30, RENDER_SETTLE_FRAMES * 16), 0);
});

test('at rest, one frame per second catches up a change nobody announced', () => {
  const scheduler = new RenderScheduler();
  run(scheduler, RENDER_SETTLE_FRAMES);
  const frames = Math.ceil((3 * IDLE_REFRESH_MS) / 16);
  const drawn = run(scheduler, frames, RENDER_SETTLE_FRAMES * 16);
  assert.ok(drawn >= 2 && drawn <= 3, `${drawn} images en trois secondes de repos`);
});

test('a moving camera is redrawn on every frame, then for the smoothing time', () => {
  const scheduler = new RenderScheduler();
  run(scheduler, RENDER_SETTLE_FRAMES);
  const moving = run(scheduler, 20, 1000, (frame) => [frame]);
  assert.equal(moving, 20);
  // The last position stays: the TAA still gets its settle frames, then rest.
  const after = run(scheduler, RENDER_SETTLE_FRAMES + 10, 2000, () => [19]);
  assert.equal(after, RENDER_SETTLE_FRAMES - 1);
});

test('an explicit request restarts drawing', () => {
  const scheduler = new RenderScheduler();
  run(scheduler, RENDER_SETTLE_FRAMES);
  scheduler.request();
  assert.equal(scheduler.idle, false);
  assert.equal(run(scheduler, RENDER_SETTLE_FRAMES + 5, 600), RENDER_SETTLE_FRAMES);
});

test('held key, swinging door or compiling shader: drawing continues', () => {
  const scheduler = new RenderScheduler();
  run(scheduler, RENDER_SETTLE_FRAMES);
  let busy = true;
  assert.equal(
    run(scheduler, 100, 600, undefined, () => busy),
    100,
  );
  busy = false;
  const after = run(scheduler, RENDER_SETTLE_FRAMES * 2, 3000, undefined, () => busy);
  assert.ok(after <= RENDER_SETTLE_FRAMES, `${after} images après la fin de l’activité`);
});

test('the busy state is only consulted once the scene is set', () => {
  const scheduler = new RenderScheduler();
  let asked = 0;
  run(scheduler, RENDER_SETTLE_FRAMES - 1, 0, undefined, () => {
    asked++;
    return false;
  });
  assert.equal(asked, 0);
});

test('with a temporal effect on screen, a still view is never redrawn by itself', () => {
  const scheduler = new RenderScheduler();
  for (let frame = 0; frame < RENDER_SETTLE_FRAMES; frame++)
    scheduler.shouldRender(frame * 16, [1], still, false);
  let drawn = 0;
  for (let frame = 0; frame < Math.ceil((10 * IDLE_REFRESH_MS) / 16); frame++)
    if (scheduler.shouldRender(1000 + frame * 16, [1], still, false)) drawn++;
  assert.equal(drawn, 0, 'ten seconds of rest draw nothing');
  scheduler.request();
  assert.equal(scheduler.shouldRender(20_000, [1], still, false), true);
});

test('a busy scene and a moved camera still draw with a temporal effect', () => {
  const scheduler = new RenderScheduler();
  for (let frame = 0; frame < RENDER_SETTLE_FRAMES; frame++)
    scheduler.shouldRender(frame * 16, [1], still, false);
  assert.equal(
    scheduler.shouldRender(2000, [1], () => true, false),
    true,
  );
  assert.equal(scheduler.shouldRender(2016, [2], still, false), true);
});

test('only pointer moves and wheel turns that can change the scene wake it', () => {
  const canvas = new EventTarget();
  const panel = new EventTarget();
  const event = (type: string, target: EventTarget, buttons = 0) =>
    ({ type, target, buttons }) as unknown as Event;
  // Over a panel: the sidebar used to redraw the scene at the screen's rate.
  assert.equal(wakesScene(event('pointermove', panel), canvas), false);
  assert.equal(wakesScene(event('pointermove', panel, 1), canvas), false);
  assert.equal(wakesScene(event('wheel', panel), canvas), false);
  // Over the canvas: a wheel zooms, a held button drags a camera or a piece.
  assert.equal(wakesScene(event('wheel', canvas), canvas), true);
  assert.equal(wakesScene(event('pointermove', canvas, 1), canvas), true);
  // A bare hover changes nothing, unless the measure line or a locked pointer follows it.
  assert.equal(wakesScene(event('pointermove', canvas), canvas), false);
  assert.equal(wakesScene(event('pointermove', canvas), canvas, true), true);
  // Clicks, keys and form edits are how panels change the scene: always global.
  for (const type of ['pointerdown', 'pointerup', 'click', 'keydown', 'keyup', 'input', 'change'])
    assert.equal(wakesScene(event(type, panel), canvas), true, type);
});

test('a character typed in a field leaves the scene at rest until its value applies', () => {
  const { document } = new Window();
  const canvas = new EventTarget();
  const wakes = (html: string, type: string, keys?: object) => {
    document.body.innerHTML = html;
    const target = document.body.firstElementChild;
    return wakesScene({ type, target, ...keys } as unknown as Event, canvas);
  };
  for (const field of ['<input type="number">', '<input type="search">', '<textarea></textarea>']) {
    for (const type of ['keydown', 'keyup']) assert.equal(wakes(field, type, { key: '2' }), false);
    assert.equal(wakes(field, 'input'), false);
    assert.equal(wakes(field, 'change'), true);
    assert.equal(wakes(field, 'keydown', { key: 'Enter' }), true);
    assert.equal(wakes(field, 'keydown', { key: 'z', ctrlKey: true }), true);
  }
  // These show their value live, and a key outside a field is a command.
  assert.equal(wakes('<input type="range">', 'input'), true);
  assert.equal(wakes('<input type="color">', 'input'), true);
  assert.equal(wakes('<button></button>', 'keydown', { key: 'v' }), true);
});

test('the camera signature is compared as numbers, rounded under visibility, in a buffer reused by the caller', () => {
  const scheduler = new RenderScheduler();
  const values = new Float64Array([1, 2, 3]);
  run(scheduler, RENDER_SETTLE_FRAMES, 0, () => values);
  assert.equal(scheduler.idle, true);
  values[1] = 2.00001;
  scheduler.shouldRender(1000, values, still);
  assert.equal(scheduler.cameraMoved, false, 'a change under 1e-4 is no motion');
  values[1] = 2.001;
  scheduler.shouldRender(1016, values, still);
  assert.equal(scheduler.cameraMoved, true, 'the same buffer, changed in place, is seen');
  scheduler.shouldRender(1032, values, still);
  assert.equal(scheduler.cameraMoved, false);
});

test('a NaN in the camera signature is no endless motion', () => {
  const scheduler = new RenderScheduler();
  const values = [1, Number.NaN];
  run(scheduler, RENDER_SETTLE_FRAMES + 5, 0, () => values);
  assert.equal(scheduler.cameraMoved, false);
  assert.equal(scheduler.idle, true);
});

test('non-temporal views settle in fewer frames and clamp pending temporal frames', () => {
  const scheduler = new RenderScheduler();
  let drawn = 0;
  for (let frame = 0; frame < 10; frame++) {
    if (scheduler.shouldRender(frame * 16, [1], still, true, STATIC_SETTLE_FRAMES)) drawn++;
  }
  assert.equal(drawn, STATIC_SETTLE_FRAMES);
  assert.equal(scheduler.idle, true);

  scheduler.request(RENDER_SETTLE_FRAMES);
  assert.equal(scheduler.shouldRender(500, [1], still, true, RENDER_SETTLE_FRAMES), true);
  assert.equal(scheduler.shouldRender(516, [1], still, true, STATIC_SETTLE_FRAMES), true);
  assert.equal(scheduler.shouldRender(532, [1], still, true, STATIC_SETTLE_FRAMES), true);
  assert.equal(scheduler.shouldRender(548, [1], still, true, STATIC_SETTLE_FRAMES), true);
  assert.equal(scheduler.shouldRender(564, [1], still, true, STATIC_SETTLE_FRAMES), false);
});
