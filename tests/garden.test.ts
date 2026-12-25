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
      // An island of plants stops short of its box here and there.
      const slack = kind === 'flower-bed' ? 0.25 : 0.01;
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
          assert.ok(
            actual < expected + 0.011 && actual > expected * (1 - slack) - 0.011,
            `${actual} for ${expected}`,
          );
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

test('a huge vegetable garden spaces its plants out instead of multiplying them', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const plain = () => new PBRMaterial('plain', scene);
  const vertices = (width: number, depth: number) => {
    const item = createFurniture({ id: 'bed', kind: 'vegetable-bed', width, depth });
    const root = buildPieceParts(item, scene, plain, plain, plain);
    const count = root.getChildMeshes().reduce((sum, mesh) => sum + mesh.getTotalVertices(), 0);
    root.dispose();
    return count;
  };
  const [usual, huge] = [vertices(4, 2.2), vertices(20, 20)];
  assert.ok(huge < 15_000, `${huge} vertices, against ${usual} at the usual size`);
  scene.dispose();
  engine.dispose();
});
