import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { mountWalkStick, stickAxes, type StickAxes } from '../src/ui/walkStick';

test('the stick gives its tilt: up walks forward, the rim is full speed, the centre rests', () => {
  assert.deepEqual(stickAxes(0, -40, 40), { forward: 1, side: 0 });
  assert.deepEqual(stickAxes(20, 0, 40), { forward: 0, side: 0.5 });
  const beyond = stickAxes(300, 400, 40)!;
  assert.ok(Math.abs(beyond.side - 0.6) < 1e-9 && Math.abs(beyond.forward + 0.8) < 1e-9);
  assert.equal(stickAxes(2, -2, 40), undefined, 'a resting thumb does not creep');
});

function setup() {
  const window = new Window();
  window.document.body.innerHTML = '<div id="stick"><span></span></div>';
  const stick = window.document.querySelector('#stick')!;
  stick.getBoundingClientRect = () => new window.DOMRect(0, 0, 100, 100);
  Object.assign(stick, { setPointerCapture() {} });
  const seen: (StickAxes | undefined)[] = [];
  const release = mountWalkStick(stick as unknown as HTMLElement, (axes) => seen.push(axes));
  const send = (type: string, pointerId: number, clientX: number, clientY: number) =>
    stick.dispatchEvent(
      new window.PointerEvent(type, { pointerId, clientX, clientY, cancelable: true }),
    );
  return { seen, send, release };
}

test('one thumb holds the stick until it lifts or the system takes it away', () => {
  const { seen, send } = setup();
  send('pointerdown', 1, 50, 50);
  send('pointermove', 1, 50, 0);
  assert.deepEqual(seen.at(-1), { forward: 1, side: 0 });
  send('pointerdown', 2, 100, 50);
  send('pointermove', 2, 100, 50);
  send('pointerup', 2, 100, 50);
  assert.deepEqual(seen.at(-1), { forward: 1, side: 0 }, 'a second finger changes nothing');
  send('pointerup', 1, 50, 0);
  assert.equal(seen.at(-1), undefined);
  send('pointerdown', 3, 50, 0);
  send('pointercancel', 3, 50, 0);
  assert.equal(seen.at(-1), undefined);
});

test('leaving the visit releases a held stick', () => {
  const { seen, send, release } = setup();
  send('pointerdown', 1, 50, 0);
  release();
  assert.equal(seen.at(-1), undefined);
  const count = seen.length;
  send('pointermove', 1, 100, 50);
  assert.equal(seen.length, count, 'the thumb still down no longer walks');
});
