import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { createFurniture, FURNITURE_PRESETS, type FurnitureKind } from '../src/furniture/model';
import { furniturePicture } from '../src/furniture/thumbnail';

test('every kind has a picture that fills its frame, on a transparent ground', () => {
  const engine = new NullEngine();
  const [width, height] = [88, 64];
  for (const kind of Object.keys(FURNITURE_PRESETS) as FurnitureKind[]) {
    const { data } = furniturePicture(engine, createFurniture({ kind }), width, height);
    const [xs, ys]: [number[], number[]] = [[], []];
    for (let i = 0; i < width * height; i++)
      if (data[i * 4 + 3]) {
        xs.push(i % width);
        ys.push(Math.floor(i / width));
      }
    const spans = [
      (Math.max(...xs) - Math.min(...xs) + 1) / width,
      (Math.max(...ys) - Math.min(...ys) + 1) / height,
    ];
    assert.ok(Math.max(...spans) > 0.88 && Math.max(...spans) <= 1, `${kind}: ${spans}`);
    assert.ok(xs.length < width * height, kind);
  }
  engine.dispose();
});
