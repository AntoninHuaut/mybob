import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { OrbitContentMotion } from '../src/scene/orbitNavigation';

test('an image where furniture moved is drawn as if the camera had, and only that one', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new ArcRotateCamera('overview', 2, 0.66, 15, Vector3.Zero(), scene);
  let revision = 7;
  const motion = new OrbitContentMotion(() => revision);
  scene.onBeforeRenderObservable.add(() => motion.apply(camera));
  const drawn = () => {
    scene.render();
    return camera.hasMoved;
  };
  try {
    drawn();
    assert.equal(drawn(), false, 'a still view keeps accumulating');
    revision++;
    assert.equal(drawn(), true, 'a drag step drops the history and the jitter');
    assert.equal(drawn(), false, 'the smoothing resumes once the piece rests');
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
