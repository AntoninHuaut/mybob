import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { drawingData, drawingMap, type Drawing } from '../src/furniture/categories/drawing';
import { latheData } from '../src/furniture/categories/shapes';
import { FurnitureLayer } from '../src/furniture/layer';
import { createFurniture } from '../src/furniture/model';
import { furniturePicture } from '../src/furniture/thumbnail';
import type { Level } from '../src/model/types';

/** Red, green and blue of the texel under a point given in metres from the drawing's centre. */
function texel(drawing: Drawing, size: number, x: number, y: number): number[] {
  const { data } = drawingMap(drawing, size);
  const column = Math.floor((x / drawing.width + 0.5) * size);
  const row = Math.floor((y / drawing.height + 0.5) * size);
  return [...data.slice((row * size + column) * 4, (row * size + column) * 4 + 3)];
}

test('a drawing paints its shapes in order, bottom row first', () => {
  const drawing: Drawing = {
    width: 1,
    height: 2,
    ground: '#ffffff',
    shapes: [
      { kind: 'rect', x: 0, y: 0.5, width: 0.5, height: 0.5, color: '#ff0000' },
      { kind: 'rect', x: 0, y: 0.5, width: 0.1, height: 0.1, color: '#0000ff' },
      { kind: 'ring', x: 0, y: -0.5, outer: 0.4, inner: 0.2, color: '#00ff00' },
      { kind: 'bar', from: [-0.4, -0.95], to: [0.4, -0.95], width: 0.06, color: '#000000' },
    ],
  };
  const at = (x: number, y: number) => texel(drawing, 128, x, y);
  assert.deepEqual(at(0.2, 0.5), [255, 0, 0]);
  assert.deepEqual(at(0, 0.5), [0, 0, 255], 'the last shape is on top');
  assert.deepEqual(at(0.3, -0.5), [0, 255, 0]);
  assert.deepEqual(at(0, -0.5), [255, 255, 255], 'a ring is open');
  assert.deepEqual(at(0.2, -0.95), [0, 0, 0]);
  assert.deepEqual(at(0.45, 0.95), [255, 255, 255]);
});

test('a line thinner than a texel fades instead of breaking up', () => {
  const map = drawingMap(
    {
      width: 1,
      height: 1,
      ground: '#ffffff',
      shapes: [
        { kind: 'bar', from: [-0.5, -0.1], to: [0.5, 0.13], width: 0.004, color: '#000000' },
      ],
    },
    64,
  );
  for (let column = 2; column < 62; column++) {
    let ink = 0;
    for (let row = 0; row < 64; row++) ink += 255 - map.data[(row * 64 + column) * 4];
    assert.ok(ink > 30 && ink < 110, `column ${column}: ${ink}`);
  }
});

test('a drawn face is wound like the other shapes that look towards +z', () => {
  const winding = ({ positions, indices }: ReturnType<typeof drawingData>) => {
    const [a, b, c] = [0, 1, 2].map((i) => {
      const at = indices![i] * 3;
      return [positions![at], positions![at + 1]];
    });
    return Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  };
  const front = winding(
    latheData([
      [1, 0],
      [0.5, 0],
    ]),
  );
  for (const round of [false, true])
    assert.equal(
      winding(drawingData({ width: 1, height: 1, round, ground: '#fff', shapes: [] })),
      front,
    );
});

const level: Level = {
  id: 'level',
  name: 'Test',
  elevation: 0,
  ceilingHeight: 2.5,
  outline: [
    [0, 0],
    [8, 0],
    [8, 6],
    [0, 6],
  ],
  walls: [],
  rooms: [],
  stairs: [],
  lights: [],
  spawn: { position: [1, 1], yaw: 0 },
} as unknown as Level;

test('identical pieces share one drawn texture, released with the last of them', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const layer = new FurnitureLayer(scene, level);
  const unit = (id: string, x: number) =>
    createFurniture({ id, kind: 'electrical-panel', position: [x, 3] });
  const drawn = () =>
    new Set(
      scene.meshes
        .map((mesh) => mesh.material as PBRMaterial | null)
        .filter((material) => material?.metadata?.drawing)
        .map((material) => material!.albedoTexture),
    );
  try {
    layer.setItems([unit('a', 2), unit('b', 5)]);
    const [texture] = drawn();
    assert.equal(drawn().size, 1);
    layer.setItems([unit('b', 5)]);
    assert.ok(scene.textures.includes(texture!));
    layer.setItems([]);
    assert.ok(!scene.textures.includes(texture!));
  } finally {
    layer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

test('the catalogue pictures keep the fan and the breakers', () => {
  const engine = new NullEngine();
  for (const kind of ['heat-pump-outdoor', 'electrical-panel'] as const) {
    const { data } = furniturePicture(engine, createFurniture({ kind }), 176, 128);
    let [dark, light] = [0, 0];
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      if (data[i] < 90) dark++;
      if (data[i] > 170) light++;
    }
    assert.ok(dark > 60 && light > 500, `${kind}: ${dark} dark, ${light} light`);
  }
  engine.dispose();
});
