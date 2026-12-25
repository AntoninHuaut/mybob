import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture';
import { Scene } from '@babylonjs/core/scene';
import {
  MirrorReflection,
  mirrorFace,
  obliqueProjection,
  reflectedVolume,
  screenWindow,
} from '../src/scene/mirrorReflection';

const inScene = async (run: (scene: Scene) => void | Promise<void>) => {
  const engine = new NullEngine();
  // The null engine has no scissor state.
  engine.enableScissor = engine.disableScissor = () => {};
  const scene = new Scene(engine);
  try {
    await run(scene);
  } finally {
    scene.dispose();
    engine.dispose();
  }
};

/** A 0.6 × 1.8 m mirror, 2 cm thin along its own z, standing at the origin. */
const mirror = (scene: Scene, z = 0) => {
  const piece = CreateBox('mirror', { width: 0.6, height: 1.8, depth: 0.02 }, scene);
  piece.position.set(0, 0.9, z);
  piece.metadata = { kind: 'furniture', mirror: true };
  piece.computeWorldMatrix(true);
  return piece;
};

test('the glass is the thin side turned to the eye, even on a turned piece', async () => {
  await inScene((scene) => {
    const piece = mirror(scene);
    const front = mirrorFace(piece, new Vector3(0, 1.6, 2))!;
    assert.ok(Vector3.Distance(front.normal, Vector3.Forward()) < 1e-6);
    assert.ok(front.centre.z > 0.01 && front.centre.z < 0.015);
    const back = mirrorFace(piece, new Vector3(0, 1.6, -2))!;
    assert.ok(Vector3.Distance(back.normal, Vector3.Backward()) < 1e-6);
    piece.rotation.y = Math.PI / 2;
    piece.computeWorldMatrix(true);
    const turned = mirrorFace(piece, new Vector3(2, 1.6, 0))!;
    assert.ok(Vector3.Distance(turned.normal, Vector3.Right()) < 1e-6);
    assert.ok(Math.abs(turned.width - 0.592) < 1e-6);
    assert.equal(mirrorFace(piece, new Vector3(0, 1.6, 2)), undefined, 'seen edge-on');
  });
});

test('a mirror lying flat keeps the reflection of its material', async () => {
  await inScene((scene) => {
    const tray = CreateBox('tray', { width: 0.6, height: 0.02, depth: 0.4 }, scene);
    assert.equal(mirrorFace(tray, new Vector3(0, 1.6, 2)), undefined);
  });
});

test('only what the glass can show is drawn again', async () => {
  await inScene((scene) => {
    const eye = new Vector3(0, 1.6, 2);
    const volume = reflectedVolume(mirrorFace(mirror(scene), eye)!, eye);
    const shows = (x: number, y: number, z: number) =>
      volume.every((plane) => plane.dotCoordinate(new Vector3(x, y, z)) >= 0);
    assert.equal(volume.length, 6);
    assert.equal(shows(0, 1.5, 3), true, 'the room behind the visitor');
    assert.equal(shows(0, 1, -0.5), false, 'the wall behind the mirror');
    assert.equal(shows(3, 1.5, 1), false, 'far to the side');
  });
});

test('the reflection is drawn only where the glass stands on screen', () => {
  const face = {
    centre: new Vector3(0, 0, 5),
    normal: Vector3.Backward(),
    right: Vector3.Right(),
    width: 1,
    height: 1,
  };
  const projection = Matrix.PerspectiveFovLH(1, 1, 0.05, 100);
  const [left, bottom, right, top] = screenWindow(face, projection);
  assert.ok(left > 0.35 && left < 0.5 && Math.abs(left + right - 1) < 1e-6);
  assert.ok(Math.abs(bottom - left) < 1e-6 && Math.abs(top - right) < 1e-6);
  const beside = { ...face, centre: new Vector3(0, 0, 0.2), right: Vector3.Forward() };
  assert.deepEqual(screenWindow(beside, projection), [0, 0, 1, 1], 'a corner behind the eye');
});

test('the oblique near plane cuts exactly at the glass and keeps the picture in place', () => {
  const projection = Matrix.PerspectiveFovLH(1, 1.5, 0.05, 100);
  // The plane z = 2 seen at a slant, kept beyond it.
  const plane = new Plane(0.3, 0.1, 0.9, -2);
  plane.normalize();
  const cut = obliqueProjection(projection, plane, false);
  const on = new Vector3(1, 1, (2 - 0.3 - 0.1) / 0.9);
  assert.ok(Math.abs(Vector3.TransformCoordinates(on, cut).z + 1) < 1e-4, 'on the near plane');
  const beyond = new Vector3(1, 1, 6);
  const [before, after] = [projection, cut].map((m) => Vector3.TransformCoordinates(beyond, m));
  assert.ok(after.z > -1 && after.z < 1);
  assert.ok(Math.abs(before.x - after.x) < 1e-6 && Math.abs(before.y - after.y) < 1e-6);
  assert.ok(Vector3.TransformCoordinates(new Vector3(0, 0, 1), cut).z < -1, 'before the glass');
});

test('the nearest mirror in sight reflects, and a wall in between stops it', async () => {
  await inScene(async (scene) => {
    const camera = new FreeCamera('eye', new Vector3(0, 1.6, 2), scene);
    camera.setTarget(new Vector3(0, 1.2, 0));
    const reflection = new MirrorReflection(scene);
    const glass = () => scene.getMeshByName('mirror-glass');
    const look = async () => {
      // Babylon announces new meshes on the next task.
      await new Promise((done) => setTimeout(done));
      camera.computeWorldMatrix();
      scene.updateTransformMatrix();
      reflection.step(camera);
      // The first step only starts linking the shaders of the reflected room.
      await new Promise((done) => setTimeout(done, 20));
      reflection.step(camera);
    };
    await look();
    assert.equal(glass(), null, 'nothing is created without a mirror');
    mirror(scene, -3);
    mirror(scene);
    await look();
    assert.equal(glass()!.isEnabled(), true);
    assert.ok(Math.abs(glass()!.position.z - 0.012) < 1e-6, 'the nearest one');
    const box = (name: string) => {
      const mesh = CreateBox(name, { size: 0.5 }, scene);
      mesh.position.set(0, 1.4, 3);
      mesh.computeWorldMatrix(true);
      return mesh;
    };
    box('seen');
    box('shade').layerMask = 0;
    const texture = scene.textures.find((t) => t instanceof MirrorTexture) as MirrorTexture;
    const reflected = texture.getCustomRenderList!(0, null, 0)!.map(({ name }) => name);
    assert.ok(reflected.includes('seen') && !reflected.includes('shade'), 'only drawn meshes');
    scene.getMeshByName('seen')!.dispose();
    scene.getMeshByName('shade')!.dispose();
    reflection.step(undefined);
    assert.equal(glass()!.isEnabled(), false, 'off outside the visit');
    const wall = CreateBox('wall', { width: 5, height: 5, depth: 0.1 }, scene);
    wall.position.z = 1;
    wall.computeWorldMatrix(true);
    await look();
    assert.equal(glass()!.isEnabled(), false, 'hidden by the wall');
    wall.material = new StandardMaterial('pane', scene);
    wall.material.alpha = 0.3;
    await look();
    assert.equal(glass()!.isEnabled(), true, 'seen through glazing');
  });
});
