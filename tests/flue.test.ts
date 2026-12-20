import assert from 'node:assert/strict';
import test from 'node:test';
import {
  placeFlue,
  removeFlue,
  flueFloorVoids,
  flueRoofMinHeight,
  flueRoofSpan,
} from '../src/model/flue';
import { packShareDocument, unpackShareDocument } from '../src/model/linkPacker';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import { buildRoof } from '../src/model/roofGenerate';
import { validateProject } from '../src/model/validate';
import { packShareDocument, unpackShareDocument } from '../src/model/linkPacker';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { buildExterior } from '../src/scene/buildExterior';
import { createSurfaceTextures } from '../src/scene/surfaceTextures';

test('a flue opens only the floors above its start and removal closes them', () => {
  const project = emptyHouse('Flue example');
  const ground = addWallChain(
    project.levels[0],
    [
      [0, 0],
      [12, 0],
      [12, 8],
      [0, 8],
    ],
    true,
    0.2,
  );
  const upper = { ...project.levels[0], id: 'upper', elevation: 3 };
  const roofed = buildRoof(
    { ...project, levels: [ground, upper] },
    { type: 'gable', pitch: 45, eave: 5.5, ridge: 'x' },
  ).project;
  const placed = placeFlue(roofed, ground.id, ground.spawn.position, 'flue');
  assert.equal(flueFloorVoids(placed, ground).length, 0);
  assert.equal(flueFloorVoids(placed, upper).length, 1);
  assert.equal(flueFloorVoids(removeFlue(placed, 'flue'), upper).length, 0);
  const unpacked = validateProject(unpackShareDocument(packShareDocument(placed)));
  assert.deepEqual(unpacked.flues, [{ ...placed.flues![0], id: 'conduit-0', levelId: 'niveau-0' }]);
  assert.deepEqual(validateProject(placed).flues, placed.flues);
  const flue = placed.flues![0];
  const ridge = Math.max(...roofed.site!.roofs![0].vertices.map((vertex) => vertex[1]));
  assert.equal(flueRoofSpan(placed, flue)?.top, ridge + 0.4);
  assert.throws(
    () => validateProject({ ...placed, flues: [{ ...flue, casing: -1 }] }),
    /dimensions/,
  );
  assert.throws(() => placeFlue(project, ground.id, [100, 100], 'outside'), /contour/);
});

test('a flue clears the walls by its square casing, not by the circle around it', () => {
  const project = emptyHouse('Flue clearance');
  const outline: [number, number][] = [
    [0, 0],
    [12, 0],
    [12, 8],
    [0, 8],
  ];
  const ground = addWallChain(project.levels[0], outline, true, 0.2);
  const placed = placeFlue({ ...project, levels: [ground] }, ground.id, [6, 4], 'flue');
  const withPartition = (y: number) => {
    const upper = addWallChain(
      ground,
      [
        [0, y],
        [12, y],
      ],
      false,
      0.05,
    );
    const walls = upper.walls.map((wall) => ({ ...wall, id: `upper-${wall.id}` }));
    return {
      ...placed,
      flues: [{ ...placed.flues![0], casing: 0.4 }],
      levels: [ground, { ...upper, walls, rooms: [], id: 'upper', elevation: 3 }],
    };
  };
  // 5 cm between the casing and the partition's face: inside the casing's circumscribed circle.
  assert.doesNotThrow(() => validateProject(withPartition(4 + 0.2 + 0.05 + 0.025)));
  assert.throws(() => validateProject(withPartition(4 + 0.2)), /à côté des murs/);
});

test('flueRoofMinHeight returns the lowest roof elevation across the flue footprint', () => {
  const project = emptyHouse('Sloped flue');
  const ground = addWallChain(
    project.levels[0],
    [
      [0, 0],
      [8, 0],
      [8, 6],
      [0, 6],
    ],
    true,
    0.3,
  );
  const upper = { ...ground, id: 'upper', elevation: 2.95, walls: [], rooms: [] };
  const roofed = buildRoof(
    { ...project, levels: [ground, upper] },
    { type: 'gable', pitch: 45, eave: 4.8, ridge: 'x' },
  ).project;
  const placed = placeFlue(roofed, ground.id, [4, 1], 'flue');
  const flue = placed.flues![0];
  const center = flueRoofSpan(placed, flue)!.base;
  const minHeight = flueRoofMinHeight(placed, flue, flue.casing)!;
  // Exterior walls 0.3 m thick centred on z = 0 place the north eave at z = -0.15 (height 4.8).
  // At 45 degrees (rise 1), z = 1 sits at 5.95 m and the 0.4 m casing's north edge at 5.75 m.
  assert.ok(Math.abs(center - 5.95) < 1e-6, `${center}`);
  assert.ok(Math.abs(minHeight - 5.75) < 1e-6, `${minHeight}`);
});

test('optional flue stackColor validates, round-trips in share links, and tints the roof stack', () => {
  const project = emptyHouse('Colored flue');
  const ground = addWallChain(
    project.levels[0],
    [
      [0, 0],
      [8, 0],
      [8, 6],
      [0, 6],
    ],
    true,
    0.3,
  );
  const roofed = buildRoof(
    { ...project, levels: [ground] },
    { type: 'gable', pitch: 35, eave: 2.8, ridge: 'x' },
  ).project;
  const placed = placeFlue(roofed, ground.id, [4, 3], 'flue');
  const colored = {
    ...placed,
    flues: [{ ...placed.flues![0], stackColor: '#363c42' }],
  };
  assert.doesNotThrow(() => validateProject(colored));
  const unpacked = unpackShareDocument(packShareDocument(colored));
  assert.equal(unpacked.flues?.[0].stackColor, '#363c42');

  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const ext = buildExterior(scene, colored, createSurfaceTextures(scene));
    const stack = ext?.roofMeshes.find((m) => m.name === 'chimney-stack:flue');
    assert.ok(stack);
    const mat = stack.material as PBRMaterial;
    assert.equal(mat.albedoColor.toHexString().toLowerCase(), '#363c42');
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
