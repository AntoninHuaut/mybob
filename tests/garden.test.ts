import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { buildPieceParts } from '../src/furniture/pieceParts';
import { createFurniture } from '../src/furniture/model';

for (const kind of ['vegetable-bed', 'garden-shed', 'flower-bed'] as const)
  test(`a ${kind} fills its size without spilling over, large or small`, () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      // Tufts are uneven, and their flowers stop just short of the edge.
      const tolerance = kind === 'flower-bed' ? 0.05 : 0.011;
      const plain = () => new PBRMaterial('plain', scene);
      for (const [width, depth, height] of [
        [2.4, 1.2, 1],
        [1, 1, 1],
        [6, 4, 3],
      ]) {
        const item = createFurniture({ id: 'piece', kind, width, depth, height });
        const root = buildPieceParts(item, scene, plain, plain, plain);
        const { min, max } = root.getHierarchyBoundingVectors();
        const near = (actual: number, expected: number) =>
          assert.ok(Math.abs(actual - expected) < tolerance, `${actual} for ${expected}`);
        near(max.x - min.x, width);
        near(max.z - min.z, depth);
        near(min.y, 0);
        near(max.y, height);
        root.dispose();
      }
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });
