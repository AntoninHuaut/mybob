import assert from 'node:assert/strict';
import test from 'node:test';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { HouseViewer } from '../src/scene/viewer';

test('two Plan clicks are two taps, whatever time separates them', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  scene.activeCamera = new FreeCamera('plan', new Vector3(0, 5, 0), scene);
  let taps = 0;
  const viewer = Object.assign(Object.create(HouseViewer.prototype), {
    engine,
    currentMode: 'plan',
    groundPoint: () => [1, 1],
    planPointer(type: string) {
      if (type === 'tap') taps++;
      return true;
    },
  });
  viewer.attachSceneInput(scene);
  scene.attachControl(true, true, true, {} as HTMLElement);
  // NullEngine has no input device: press and release reach Babylon's own handlers directly.
  const input = (
    scene as unknown as {
      _inputManager: Record<'_onPointerDown' | '_onPointerUp', (event: object) => void>;
    }
  )._inputManager;

  let now = 10_000;
  t.mock.method(Date, 'now', () => now);
  const click = () => {
    const event = { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 0 };
    input._onPointerDown({ ...event, buttons: 1, preventDefault() {} });
    input._onPointerUp({ ...event, preventDefault() {} });
  };
  // Babylon's double-click delay is 300 ms: a double tap below it, a tap above it.
  for (const gap of [299, 300, 301]) {
    now += 5_000;
    taps = 0;
    click();
    now += gap;
    click();
    assert.equal(taps, 2, `${gap} ms apart`);
  }
});
