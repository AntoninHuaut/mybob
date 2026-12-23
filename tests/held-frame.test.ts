import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { HeldFrame } from '../src/scene/heldFrame';

function setup() {
  const window = new Window();
  window.document.body.innerHTML = '<div><canvas id="scene"></canvas><svg></svg></div>';
  const canvas = window.document.querySelector('canvas') as unknown as HTMLCanvasElement;
  let now = 0;
  const held = new HeldFrame(canvas, () => now);
  const copies = () => window.document.querySelectorAll('.held-frame').length;
  const next = () => window.document.querySelector('#scene')!.nextElementSibling!.className;
  return {
    held,
    copies,
    next,
    picture: () => canvas.nextElementSibling,
    wait: (ms: number) => (now += ms),
  };
}

test('the copy covers the canvas until two complete images in a row', () => {
  const { held, copies, next } = setup();
  let done = 0;
  held.hold(() => done++);
  assert.equal(copies(), 1);
  assert.equal(next(), 'held-frame', 'right above the canvas, under the overlays');
  held.drawn(true);
  // A shader still linking leaves meshes out of the image: the count starts over.
  held.drawn(false);
  held.drawn(true);
  assert.deepEqual([held.active, copies(), done], [true, 1, 0]);
  held.drawn(true);
  assert.deepEqual([held.active, copies(), done], [false, 0, 1]);
  held.drawn(true);
  assert.equal(done, 1);
});

test('a project change during view preparation keeps the last complete picture', () => {
  const { held, copies, picture } = setup();
  const release = held.hold(() => {});
  const original = picture();
  held.drawn(true);
  let done = false;
  held.hold(() => (done = true));
  assert.ok(picture() === original);
  release();
  held.drawn(true);
  assert.equal(copies(), 1);
  assert.equal(done, false);
  held.drawn(true);
  assert.equal(done, true);
});

test('a refused edit drops it at once, and a later hold is left alone', () => {
  const { held, copies } = setup();
  const done: string[] = [];
  const release = held.hold(() => done.push('first'));
  release();
  assert.deepEqual([copies(), done], [0, ['first']]);
  held.hold(() => done.push('second'));
  release();
  assert.deepEqual([held.active, copies()], [true, 1]);
  // The new hold takes over the picture and finishes the previous callback.
  held.hold(() => done.push('third'));
  assert.deepEqual([copies(), done], [1, ['first', 'second']]);
});

test('an image that never completes is shown after twenty seconds', () => {
  const { held, copies, wait } = setup();
  held.hold(() => {});
  wait(19000);
  held.drawn(false);
  assert.equal(copies(), 1);
  wait(1001);
  held.drawn(false);
  assert.equal(copies(), 0);
});

test('release with a fade duration crossfades and notifies on completion unless aborted', async () => {
  const { held, copies, next } = setup();
  let done = 0;
  let faded = 0;
  const release = held.hold(() => done++);
  release(15, () => faded++);
  assert.equal(done, 1, 'overlay callback runs at once when the crossfade starts');
  assert.equal(copies(), 1);
  assert.equal(next(), 'held-frame held-frame-fading');
  assert.equal(faded, 0);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(copies(), 0);
  assert.equal(faded, 1);

  let cancelledFaded = 0;
  const second = held.hold(() => done++);
  second(80, () => cancelledFaded++);
  assert.equal(next(), 'held-frame held-frame-fading');
  held.release(0);
  assert.equal(copies(), 0);
  assert.equal(cancelledFaded, 0, 'aborted fade removes the copy without invoking onFaded');

  let replacedFaded = 0;
  const third = held.hold(() => done++);
  third(80, () => replacedFaded++);
  held.hold(() => done++);
  assert.equal(copies(), 1);
  assert.equal(next(), 'held-frame');
  assert.equal(replacedFaded, 0, 'a new hold drops any prior fade without invoking its onFaded');
  held.release(0);
});

test('hold skips drawImage safely when the canvas has zero size', () => {
  const window = new Window();
  window.document.body.innerHTML = '<div><canvas id="scene"></canvas></div>';
  const canvas = window.document.querySelector('canvas') as unknown as HTMLCanvasElement;
  canvas.width = 0;
  canvas.height = 0;
  let drew = false;
  (canvas as unknown as { getContext?: unknown }).getContext = () => ({
    drawImage: () => {
      drew = true;
    },
  });
  const held = new HeldFrame(canvas);
  const release = held.hold(() => {});
  assert.equal(drew, false, '0x0 canvas skips drawImage instead of throwing InvalidStateError');
  release();
});
