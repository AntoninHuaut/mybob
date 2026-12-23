import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Scene } from '@babylonjs/core/scene';
import { addLevelOnTop } from '../src/model/levelEdit';
import { buildRoof } from '../src/model/roofGenerate';
import type { HouseProject, Point2 } from '../src/model/types';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import { buildHouse } from '../src/scene/buildHouse';
import type { Materials } from '../src/scene/materials';
import { outdoorCeilingAt } from '../src/scene/overhang';
import { EAVE_BOX } from '../src/scene/roofEdges';

function house(): HouseProject {
  const project = emptyHouse('Abritée');
  const corners: Point2[] = [
    [0, 0],
    [6, 0],
    [6, 4],
    [0, 4],
  ];
  return { ...project, levels: [addWallChain(project.levels[0], corners, true, 0.2)] };
}
const near = (actual: number, expected: number, tolerance: number) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);

test('a light under an eave hangs from its soffit', () => {
  const { project } = buildRoof(house(), {
    type: 'gable',
    pitch: 45,
    ridge: 'auto',
    eave: 2.5,
    eaveOverhang: 0.6,
  });
  const [level] = project.levels;
  // At 45° the covering comes down 60 cm over the overhang; the soffit is boxed under its edge.
  const soffit = 2.5 - 0.6 - EAVE_BOX;
  const points: Point2[] = [
    [3, 4.3],
    [3, 4.6],
  ];
  for (const point of points) near(outdoorCeilingAt(project, level, point)!, soffit, 0.02);
  assert.equal(outdoorCeilingAt(project, level, [3, 5.5]), undefined);
  const upstairs = { ...level, id: 'étage', elevation: 2.8 };
  assert.equal(outdoorCeilingAt(project, upstairs, points[0]), undefined, 'an eave under it');

  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const material = new StandardMaterial('any', scene);
    const materials = new Proxy({}, { get: () => material }) as Materials;
    const lit = {
      ...level,
      lights: [
        { id: 'porch', position: points[0] },
        { id: 'between rooms', position: [3, 2] as Point2 },
      ],
      rooms: [],
    };
    const { fixtures, roomLights } = buildHouse(
      lit,
      scene,
      materials,
      undefined,
      [],
      undefined,
      [],
      true,
      { ...project, levels: [lit] },
    );
    near(fixtures[0].position.y, soffit, 0.05);
    assert.ok(roomLights[0].position.y < soffit);
    near(fixtures[1].position.y, level.ceilingHeight, 0.05);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('a light under an upper storey hangs from the porch ceiling', () => {
  const { project } = addLevelOnTop(house());
  const [ground, above] = project.levels;
  above.outline = above.outline.map(([x, z]) => [x, z > 2 ? z + 2 : z]);
  near(outdoorCeilingAt(project, ground, [3, 5])!, ground.ceilingHeight, 0.02);
});
