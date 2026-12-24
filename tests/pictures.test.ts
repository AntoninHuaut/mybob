import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { createFurniture } from '../src/furniture/model';
import { PictureShelf } from '../src/furniture/pictures';

test('a picture scrolled away before its turn is not drawn', () => {
  let seen!: (entries: { isIntersecting: boolean; target: unknown }[]) => void;
  let frame!: () => void;
  const unobserve = mock.fn((canvas: unknown) => assert.ok(canvas));
  const globals = {
    IntersectionObserver: class {
      constructor(callback: typeof seen) {
        seen = callback;
      }
      observe() {}
      unobserve = unobserve;
    },
    requestAnimationFrame: (callback: () => void) => {
      frame = callback;
      return 1;
    },
  };
  Object.assign(globalThis, globals);
  try {
    const draw = mock.fn(() => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }));
    const canvas = {} as HTMLCanvasElement;
    new PictureShelf(draw).show(canvas, createFurniture({ id: 'a', kind: 'chair' }));
    seen([{ isIntersecting: true, target: canvas }]);
    seen([{ isIntersecting: false, target: canvas }]);
    frame();
    assert.equal(draw.mock.callCount(), 0);
    assert.equal(unobserve.mock.callCount(), 0);
  } finally {
    for (const name of Object.keys(globals)) Reflect.deleteProperty(globalThis, name);
  }
});
