import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import {
  FinishMapCache,
  finishLayout,
  finishMapData,
  finishKey,
  finishMaps,
  houseFloor,
  projectFinishes,
  TERRACE_BOARDS,
  TERRACE_SLABS,
  type FinishMaps,
  type PieceFinish,
} from '../src/scene/finishMaps';
import { validateProject } from '../src/model/validate';
import { redChannel } from '../src/scene/surfaceTextures';
import { furnitureFinishes, piecesMaterial } from '../src/scene/materials';
import { createFurniture } from '../src/furniture/model';

const tiles: PieceFinish = { pattern: 'tiles', color: '#aabbcc', length: 0.6, width: 0.3 };
const other: PieceFinish = { ...tiles, color: '#112233' };
const fake = () => ({}) as FinishMaps;

test('a furnished level requests each tiled shower finish once for background generation', () => {
  const floorFinish = { color: '#334455', length: 0.1, width: 0.1, groutColor: '#ffffff' };
  const shower = createFurniture({
    kind: 'shower',
    width: 1.4,
    depth: 0.9,
    params: { tray: 0.005, panels: ['left'], floorFinish },
  });
  assert.deepEqual(furnitureFinishes([shower, shower]), [{ ...floorFinish, pattern: 'tiles' }]);
});

test('a finish is generated once, and dropped after a scene that did not use it', () => {
  let generated = 0;
  const cache = new FinishMapCache(() => (generated++, fake()));
  cache.startScene();
  const first = cache.get(tiles);
  cache.get(other);
  cache.startScene();
  assert.equal(cache.get(tiles), first, 'a plan edit rebuilds the scene, not the floor');
  assert.equal(generated, 2);
  assert.ok(cache.has(other), 'the previous scene stays at hand');
  cache.startScene();
  assert.ok(!cache.has(other) && cache.has(tiles));
});

test('maps expected from a worker are generated here when it does not answer', async () => {
  let generated = 0;
  const cache = new FinishMapCache(() => (generated++, fake()));
  const answer = fake();
  const pending = cache.expect(tiles, Promise.resolve(answer));
  assert.equal(cache.get(tiles), pending);
  assert.equal(await pending, answer);
  assert.equal(cache.get(tiles), answer);
  await cache.expect(other, Promise.resolve(undefined));
  assert.equal(generated, 1);
});

test('a material waits for its maps as pending scene data, then receives them', async () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const maps = finishMapData(tiles);
    for (const [finish, { albedo, normal, roughness }] of [
      [tiles, maps],
      [houseFloor(), finishMapData(houseFloor())],
    ] as const) {
      const { size, reliefSize } = finishLayout(finish);
      const sizes = [albedo.size, normal.size, roughness.size];
      assert.deepEqual(sizes, [size, reliefSize, reliefSize], 'allocated at the size to come');
    }
    const pending = finishMaps.expect(tiles, Promise.resolve(maps));
    const uploads: unknown[] = [];
    const update = engine.updateRawTexture.bind(engine);
    engine.updateRawTexture = (...args: Parameters<typeof update>) => {
      uploads.push(args[1]);
      update(...args);
    };
    piecesMaterial(scene, tiles, 'test', [1, 1]);
    assert.equal(scene.getWaitingItemsCount(), 1, 'the view stays behind its overlay');
    uploads.length = 0;
    await pending;
    await Promise.resolve();
    assert.deepEqual(uploads, [maps.albedo.data, maps.normal.data, redChannel(maps.roughness)]);
    assert.equal(scene.getWaitingItemsCount(), 0);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('a project lists the floors, tiles and terrace slabs its scene will ask for', () => {
  const project = validateProject(
    JSON.parse(readFileSync('public/projects/studio-demo.json', 'utf8')),
  );
  const listed = () => projectFinishes(project).map(finishKey);
  assert.deepEqual(listed(), [finishKey(TERRACE_SLABS), finishKey(houseFloor(project.finishes))]);
  for (const level of project.levels) for (const room of level.rooms) room.floorFinish = tiles;
  const base = finishKey(houseFloor(project.finishes));
  assert.deepEqual(listed(), [finishKey(TERRACE_SLABS), base, finishKey(tiles)]);
  for (const level of project.levels) level.rooms = [];
  assert.ok(listed().includes(base), 'even an empty house builds the base floor');
  for (const surface of project.site!.surfaces!)
    if (surface.kind === 'terrace') surface.finish = 'wood';
  assert.deepEqual(listed(), [finishKey(TERRACE_BOARDS), base]);
});
