import assert from 'node:assert/strict';
import { paramsFor } from '../src/furniture/model';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Ray } from '@babylonjs/core/Culling/ray';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { FurnitureLayer } from '../src/furniture/layer';
import { createFurniture, FURNITURE_PRESETS, type FurnitureItem } from '../src/furniture/model';
import type { Level } from '../src/model/types';

const level: Level = {
  id: 'test',
  name: 'Test',
  elevation: 2,
  ceilingHeight: 3,
  outline: [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ],
  walls: [],
  rooms: [],
  lights: [],
  spawn: { position: [3, 3], yaw: 0 },
};
function setup() {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const layer = new FurnitureLayer(scene, level);
  return {
    scene,
    layer,
    cleanup: () => {
      layer.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}

function boundsCheck(scene: Scene, item: FurnitureItem) {
  const c = Math.cos(item.rotation),
    s = Math.sin(item.rotation);
  const baseY = level.elevation + (item.elevation ?? 0);
  for (const mesh of scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture')) {
    mesh.computeWorldMatrix(true);
    assert.equal(mesh.checkCollisions, true);
    for (const point of mesh.getBoundingInfo().boundingBox.vectorsWorld) {
      const dx = point.x - item.position[0],
        dz = point.z - item.position[1];
      const x = dx * c - dz * s,
        z = dx * s + dz * c;
      assert.ok(Math.abs(x) <= item.width / 2 + 1e-6, `${item.kind}: width ${x}`);
      assert.ok(Math.abs(z) <= item.depth / 2 + 1e-6, `${item.kind}: depth ${z}`);
      assert.ok(
        point.y >= baseY - 1e-6 && point.y <= baseY + item.height + 1e-6,
        `${item.kind}: height ${point.y}`,
      );
    }
  }
}

test('a kitchen turning left is drawn over its whole footprint, corner side included', () => {
  const { scene, layer, cleanup } = setup();
  const kitchen = createFurniture({
    id: 'k',
    kind: 'kitchen',
    height: 2.2,
    position: [5, 5],
    params: {
      runDepth: 0.6,
      runs: [{ length: 2, turn: 'left' }, { length: 2 }],
      worktopHeight: 0.9,
      wallUnits: { bottom: 1.4, height: 0.7, depth: 0.35 },
      slots: [],
    },
  });
  layer.setItems([kitchen]);
  // The second run leaves the end of the first, upwards on the plan: its first 60 cm.
  const at = (y: number) =>
    scene.pickWithRay(
      new Ray(
        new Vector3(5 + kitchen.width / 2 - 0.45, level.elevation + y, 5 + kitchen.depth / 2 - 0.7),
        new Vector3(0, -1, 0),
        0.3,
      ),
      (mesh) => mesh.metadata?.id === 'k',
    )?.hit;
  assert.equal(at(1), true, 'worktop');
  assert.equal(at(2.2), true, 'wall unit');
  cleanup();
});

test('every furniture preset renders recognisable parts inside its dimensions, including elevation', () => {
  const { scene, layer, cleanup } = setup();
  for (const kind of Object.keys(FURNITURE_PRESETS) as FurnitureItem['kind'][]) {
    const item = createFurniture({ kind, position: [3, 3], elevation: 0.6 });
    layer.setItems([item]);
    boundsCheck(scene, item);
    assert.ok(scene.meshes.length > 0);
    assert.equal(scene.getTransformNodeByName(`furniture:${item.id}`)!.position.y, 2.6);
  }
  cleanup();
});

test('corner and chaise sofas have no pickable or colliding mesh in the L void on either side', () => {
  const { scene, layer, cleanup } = setup();
  for (const side of ['left', 'right'] as const)
    for (const shape of ['corner', 'chaise'] as const)
      for (const rotation of [0, Math.PI / 2, Math.PI / 3]) {
        const item = createFurniture({
          kind: 'sofa',
          position: [4, 4],
          width: 3,
          depth: 2,
          height: 0.9,
          rotation,
          params: { side, shape, seatDepth: 0.9, returnWidth: 1 },
        });
        layer.setItems([item]);
        boundsCheck(scene, item);
        const meshes = scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture');
        const world = (x: number, y: number, z: number) =>
          new Vector3(
            4 + x * Math.cos(rotation) + z * Math.sin(rotation),
            y,
            4 - x * Math.sin(rotation) + z * Math.cos(rotation),
          );
        const down = (x: number, z: number) =>
          new Ray(world(x, 5, z), new Vector3(0, -1, 0)).intersectsMeshes(meshes);
        const sign = side === 'left' ? -1 : 1;
        assert.equal(down(-sign * 0.75, 0.6).length, 0, `${shape}/${side}: L void`);
        assert.ok(down(sign, 0.6).length > 0, `${shape}/${side}: return seating`);
        assert.ok(down(0, -0.7).length > 0, `${shape}/${side}: main seating`);
        // The outer return backrest exists for a true corner, but leaves a chaise open.
        const ray = new Ray(world(sign * 1.46, 3, 0.6), new Vector3(0, -1, 0), 0.15);
        assert.equal(ray.intersectsMeshes(meshes).length > 0, shape === 'corner');
      }
  cleanup();
});

test('a dressing chain builds one run per segment and leaves the inside corner empty', () => {
  const { scene, layer, cleanup } = setup();
  for (const rotation of [0, Math.PI / 2, Math.PI / 3]) {
    const item = createFurniture({
      kind: 'dressing',
      position: [4, 4],
      height: 2.2,
      rotation,
      params: { runDepth: 0.8, runs: [{ length: 3, turn: 'right' }, { length: 2 }] },
    });
    layer.setItems([item]);
    boundsCheck(scene, item);
    const meshes = scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture');
    const world = (x: number, y: number, z: number) =>
      new Vector3(
        4 + x * Math.cos(rotation) + z * Math.sin(rotation),
        y,
        4 - x * Math.sin(rotation) + z * Math.cos(rotation),
      );
    const down = (x: number, z: number) =>
      new Ray(world(x, 5, z), new Vector3(0, -1, 0)).intersectsMeshes(meshes);
    // Local frame: main run along the back, return on the right, void on the left.
    assert.equal(down(-0.4, 0.4).length, 0, 'inside corner');
    assert.ok(down(1.1, 0.4).length > 0, 'return run');
    assert.ok(down(0, -0.6).length > 0, 'main run');
  }
  cleanup();
});

test('the bays of a dressing draw their own shelves, drawers and rails', () => {
  const { scene, layer, cleanup } = setup();
  const item = createFurniture({
    kind: 'dressing',
    position: [4, 4],
    height: 2.2,
    params: {
      runDepth: 0.6,
      runs: [{ length: 1.8, turn: 'right' }, { length: 1.4 }],
      bays: [
        { run: 0, offset: 0, width: 0.8, shelves: [1], rails: [], drawers: [] },
        {
          run: 1,
          offset: 0.7,
          width: 0.7,
          open: true,
          shelfDepth: 0.3,
          shelves: [1.5],
          rails: [],
          drawers: [{ bottom: 0.2, height: 0.3 }],
        },
      ],
    },
  });
  layer.setItems([item]);
  const meshes = scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture');
  // The level stands at 2 m. Local frame: x −0.9…0.9, z −0.7…0.7, the second run along the right side.
  const under = (x: number, y: number, z: number, length = 0.3) =>
    new Ray(new Vector3(4 + x, 2 + y, 4 + z), new Vector3(0, -1, 0), length).intersectsMeshes(
      meshes,
    )[0]?.pickedPoint?.y;
  const near = (actual: number | undefined, expected: number) =>
    assert.ok(Math.abs((actual ?? NaN) - 2 - expected) < 0.002, `${actual} ≠ ${expected}`);
  near(under(-0.5, 1.2, -0.4), 1);
  near(under(0.8, 1.7, 0.4), 1.5);
  assert.equal(under(0.45, 1.7, 0.4), undefined, 'the shelf stops short of the front');
  near(under(0.33, 0.7, 0.4), 0.5);
  assert.equal(under(0.45, 3, 0.4, 0.9), undefined, 'an open bay has no top');
  cleanup();
});

test('changing sofa side rebuilds its actual mesh while moving or elevating reuses it', () => {
  const { scene, layer, cleanup } = setup();
  const item = createFurniture({
    kind: 'sofa',
    width: 3,
    depth: 2,
    params: { shape: 'chaise', side: 'left', seatDepth: 0.9, returnWidth: 1 },
  });
  layer.setItems([item]);
  const original = scene.getTransformNodeByName(`furniture:${item.id}`)!;
  layer.setItems([{ ...item, position: [3, 3], elevation: 0.4 }]);
  assert.equal(scene.getTransformNodeByName(`furniture:${item.id}`), original);
  assert.equal(original.position.y, 2.4);
  layer.setItems([
    { ...item, params: { ...paramsFor(item, 'sofa')!, side: 'right' } } as FurnitureItem,
  ]);
  assert.notEqual(scene.getTransformNodeByName(`furniture:${item.id}`), original);
  cleanup();
});

test('the L upholstery is continuous across the elbow with one base and one seat mesh', () => {
  const { scene, layer, cleanup } = setup();
  for (const side of ['left', 'right'] as const)
    for (const shape of ['corner', 'chaise'] as const) {
      const item = createFurniture({
        kind: 'sofa',
        position: [4, 4],
        width: 3,
        depth: 2,
        height: 0.9,
        params: { side, shape, seatDepth: 0.9, returnWidth: 1 },
      });
      layer.setItems([item]);
      const seat = scene.getMeshByName(`furniture:${item.id}:continuous-seat`)!;
      const base = scene.getMeshByName(`furniture:${item.id}:continuous-base`)!;
      assert.ok(seat && base);
      seat.computeWorldMatrix(true);
      base.computeWorldMatrix(true);
      const x = 4 + (side === 'left' ? -1 : 1);
      const joinZ = 4 - 1 + 0.9;
      for (const delta of [-0.02, -0.001, 0, 0.001, 0.02]) {
        const ray = new Ray(new Vector3(x, 2.54, joinZ + delta), new Vector3(0, -1, 0), 0.1);
        assert.ok(ray.intersectsMesh(seat).hit, `${side}/${shape} gap at ${delta}m`);
      }
      // The closed upholstery also has a solid visible front face.
      const sideRay = new Ray(new Vector3(x, 2.45, 5.5), new Vector3(0, 0, -1), 1);
      assert.ok(sideRay.intersectsMesh(seat).hit);
    }
  cleanup();
});

test('a shower swing flap opens into the shower, toggles shut, and collides wherever it stands', () => {
  const { scene, layer, cleanup } = setup();
  const item = createFurniture({
    kind: 'shower',
    position: [3, 3],
    width: 0.9,
    depth: 1.6,
    params: { tray: 0, panels: ['left'], panelSpans: { left: { length: 1.1, swing: 0.3 } } },
  });
  layer.setItems([item]);
  const flaps = scene.meshes.filter((mesh) => typeof mesh.metadata?.toggle === 'function');
  assert.equal(flaps.length, 1);
  const [flap] = flaps;
  assert.equal(flap.checkCollisions, true);
  assert.equal(flap.metadata.id, item.id);
  const extent = () => {
    flap.parent!.computeWorldMatrix(true);
    flap.computeWorldMatrix(true);
    const box = flap.getBoundingInfo().boundingBox;
    return {
      x: box.maximumWorld.x - box.minimumWorld.x,
      z: box.maximumWorld.z - box.minimumWorld.z,
      minX: box.minimumWorld.x,
    };
  };
  // Open by default: 30 cm across the shower from the hinge on the left panel.
  const open = extent();
  assert.ok(Math.abs(open.x - 0.3) < 0.01, `open across ${open.x}`);
  assert.ok(open.minX > 3 - 0.45, 'into the shower, not out of it');
  flap.metadata.toggle();
  const closed = extent();
  assert.ok(Math.abs(closed.z - 0.3) < 0.01, `closed along ${closed.z}`);
  assert.ok(closed.x < 0.03);
  cleanup();
});

test('a tiled shower floor lies just above the room floor, everything else on it', () => {
  const { scene, layer, cleanup } = setup();
  const item = createFurniture({
    kind: 'shower',
    position: [3, 3],
    width: 1.2,
    depth: 0.9,
    params: {
      tray: 0,
      panels: ['left'],
      floorFinish: { color: '#5b5d60', length: 0.05, width: 0.05, surface: 'mineral' },
    },
  });
  layer.setItems([item]);
  const floor = scene.meshes.find((mesh) => mesh.name.endsWith(':shower-floor'))!;
  assert.ok(floor, 'a tiled floor mesh');
  floor.computeWorldMatrix(true);
  const y = floor.getBoundingInfo().boundingBox.maximumWorld.y - level.elevation;
  assert.ok(y >= 0.003 && y <= 0.01, `flush but clear of the room floor: ${y}`);
  const material = floor.material as PBRMaterial;
  assert.ok(material.albedoTexture && material.bumpTexture, 'tiled maps');
  // Mosaic UVs are in metres: the 4 × 4 grid of 5 cm tiles repeats every 20 cm.
  assert.ok(Math.abs((material.albedoTexture as Texture).uScale - 1 / 0.2) < 1e-9);
  // Nothing of a flush shower dips under its tiles: drain, glass and column stand on them.
  for (const mesh of scene.meshes.filter((m) => m.metadata?.kind === 'furniture' && m !== floor)) {
    mesh.computeWorldMatrix(true);
    const bottom = mesh.getBoundingInfo().boundingBox.minimumWorld.y - level.elevation;
    assert.ok(bottom >= y - 1e-6, `${mesh.name} starts at ${bottom}`);
  }
  cleanup();
});

test('a tiled shower tray never meets its tiles at the same height, whatever its height', () => {
  const { scene, layer, cleanup } = setup();
  for (const tray of [0.005, 0.006, 0.01, 0.03]) {
    const item = createFurniture({
      kind: 'shower',
      position: [3, 3],
      width: 0.9,
      depth: 1.6,
      params: {
        tray,
        panels: ['right'],
        floorFinish: { color: '#d8cbb5', length: 0.05, width: 0.05 },
      },
    });
    layer.setItems([item]);
    const floor = scene.meshes.find((mesh) => mesh.name.endsWith(':shower-floor'))!;
    floor.computeWorldMatrix(true);
    const tiles = floor.getBoundingInfo().boundingBox.maximumWorld.y;
    for (const mesh of scene.meshes.filter(
      (m) => m.metadata?.kind === 'furniture' && m !== floor,
    )) {
      mesh.computeWorldMatrix(true);
      const box = mesh.getBoundingInfo().boundingBox;
      // A tray top within 1.5 mm of the tiles z-fights with them at a few metres.
      if (box.maximumWorld.y < tiles + 1e-6)
        assert.ok(
          tiles - box.maximumWorld.y >= 0.0015,
          `${tray}: ${mesh.name} top ${box.maximumWorld.y}`,
        );
    }
  }
  cleanup();
});
