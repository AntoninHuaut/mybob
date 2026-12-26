import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Ray } from '@babylonjs/core/Culling/ray';
import '@babylonjs/core/Collisions/collisionCoordinator';
import { buildHouse, polygonMesh, poseDoor, THRESHOLD_SINK } from '../src/scene/buildHouse';
import type { Materials } from '../src/scene/materials';
import type { HouseProject, Level } from '../src/model/types';
import { polygonArea } from '../src/model/geometry';
import { createWalkCamera, EYE_HEIGHT, prepareWalkStep } from '../src/scene/walkCamera';

const project: HouseProject = JSON.parse(
  await readFile(new URL('../public/projects/maison-atelier.json', import.meta.url), 'utf8'),
);
const near = (actual: number, expected: number, tolerance = 0.001) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}`);

function garageScene(elevation = 0, floorOffset = -0.12) {
  const level = structuredClone(project.levels[0]);
  level.elevation = elevation;
  level.rooms.find((room) => room.id === 'garage')!.floorOffset = floorOffset;
  const engine = new NullEngine(),
    scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  scene.collisionsEnabled = true;
  scene.gravity = new Vector3(0, -0.25, 0);
  const material = new StandardMaterial('test', scene);
  const materials = {
    plaster: material,
    wood: material,
    concrete: material,
    frame: material,
    glass: material,
    metal: material,
    outdoorJoinery: () => material,
    slab: material,
    glow: material,
    selection: material,
  } as unknown as Materials;
  const house = buildHouse(level, scene, materials);
  scene.meshes.forEach((mesh) => mesh.computeWorldMatrix(true));
  return { engine, scene, level, house };
}

test('triangulated floor holes remove exactly their area', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const outer: [number, number][] = [
    [0, 0],
    [8, 0],
    [8, 6],
    [0, 6],
  ];
  const hole: [number, number][] = [
    [1, 1],
    [3, 1],
    [3, 3],
    [1, 3],
  ];
  const mesh = polygonMesh('floor-with-hole', outer, 0, scene, [hole]);
  const indices = mesh.getIndices()!,
    positions = mesh.getVerticesData('position')!;
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
    area +=
      Math.abs(
        (positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2]) -
          (positions[c] - positions[a]) * (positions[b + 2] - positions[a + 2]),
      ) / 2;
  }
  near(area, polygonArea(outer) - polygonArea(hole));
  scene.dispose();
  engine.dispose();
});

test('garage floor is 12 cm lower, with no hidden zero-level floor or collision above it', () => {
  for (const elevation of [0, 2.8]) {
    const { engine, scene, level, house } = garageScene(elevation);
    const ray = new Ray(new Vector3(3, elevation + 1, 1.5), new Vector3(0, -1, 0), 2);
    const mainFloor = scene.getMeshByName('finished-floor')!;
    assert.equal(
      ray.intersectsMesh(mainFloor, false).hit,
      false,
      'a zero-level floor must not remain above the lowered garage',
    );
    const hits = ray.intersectsMeshes(
      scene.meshes.filter((mesh) => mesh.metadata?.kind === 'floor'),
    );
    assert.equal(hits.length, 1);
    near(hits[0].pickedPoint!.y, elevation - 0.12);
    near(level.elevation + level.ceilingHeight - hits[0].pickedPoint!.y, 2.62);
    assert.equal(hits[0].pickedMesh!.checkCollisions, true);
    near(
      house.highlights.get('garage')!.getBoundingInfo().boundingBox.minimumWorld.y,
      elevation - 0.12 + 0.017,
    );
    scene.dispose();
    engine.dispose();
  }
});

test('a room with its own floor finish gets its own floor, cut out of the house floor', () => {
  const level = structuredClone(project.levels[0]);
  const bathroom = level.rooms.find((room) => room.id === 'piece-sdb')!;
  bathroom.floorFinish = { pattern: 'tiles', color: '#4a4b4d', length: 0.45, width: 0.45 };
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const plain = new StandardMaterial('plain', scene);
  const tiled = new StandardMaterial('tiled', scene);
  const materials = {
    ...Object.fromEntries(
      ['plaster', 'wood', 'concrete', 'frame', 'glass', 'metal', 'slab', 'glow', 'selection'].map(
        (name) => [name, plain],
      ),
    ),
    outdoorJoinery: () => plain,
    floor: (finish: unknown) => {
      assert.deepEqual(finish, bathroom.floorFinish);
      return tiled;
    },
  } as unknown as Materials;
  buildHouse(level, scene, materials);
  scene.meshes.forEach((mesh) => mesh.computeWorldMatrix(true));
  const ray = new Ray(
    new Vector3(...[bathroom.label[0], 1, bathroom.label[1]]),
    new Vector3(0, -1, 0),
    2,
  );
  const hits = ray.intersectsMeshes(scene.meshes.filter((mesh) => mesh.metadata?.kind === 'floor'));
  assert.equal(hits.length, 1);
  assert.equal(hits[0].pickedMesh!.name, 'floor:piece-sdb');
  assert.equal(hits[0].pickedMesh!.material, tiled);
  near(hits[0].pickedPoint!.y, 0);
  scene.dispose();
  engine.dispose();
});

test('a finished room’s floor runs under its doorways to the wall axis', () => {
  const level = structuredClone(project.levels[0]);
  const bathroom = level.rooms.find((room) => room.id === 'piece-sdb')!;
  // The bathroom's door: its two faces open onto the bathroom and another room.
  const probe = (wall: Level['walls'][number], offset: number, side: number): [number, number] => {
    const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]);
    const [ux, uz] = [
      (wall.end[0] - wall.start[0]) / length,
      (wall.end[1] - wall.start[1]) / length,
    ];
    return [wall.start[0] + ux * offset - uz * side, wall.start[1] + uz * offset + ux * side];
  };
  const inside = (point: [number, number], polygon: [number, number][]) => {
    let hit = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [xi, zi] = polygon[i],
        [xj, zj] = polygon[j];
      if (
        zi > point[1] !== zj > point[1] &&
        point[0] < ((xj - xi) * (point[1] - zi)) / (zj - zi) + xi
      )
        hit = !hit;
    }
    return hit;
  };
  const roomAt = (point: [number, number]) =>
    level.rooms.find((room) => inside(point, room.polygon as [number, number][]));
  const [wall, door, side] = level.walls
    .flatMap((w) =>
      (w.openings ?? [])
        .filter((o) => o.kind === 'door' && (o.sill ?? 0) === 0)
        .map(
          (o) =>
            [w, o, roomAt(probe(w, o.offset + o.width / 2, w.thickness / 2 + 0.05))?.id] as const,
        ),
    )
    .filter(([w, o, id]) => {
      const other = roomAt(probe(w, o.offset + o.width / 2, -(w.thickness / 2 + 0.05)));
      return other && (id === bathroom.id) !== (other.id === bathroom.id);
    })
    .map(([w, o, id]) => [w, o, id === bathroom.id ? 1 : -1] as const)[0];
  const neighbour = roomAt(
    probe(wall, door.offset + door.width / 2, -side * (wall.thickness / 2 + 0.05)),
  )!;
  bathroom.floorFinish = { pattern: 'tiles', color: '#4a4b4d', length: 0.45, width: 0.45 };
  neighbour.floorFinish = { pattern: 'planks', color: '#cfa97f', length: 1.2, width: 0.23 };
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const plain = new StandardMaterial('plain', scene);
  const materials = {
    ...Object.fromEntries(
      ['plaster', 'wood', 'concrete', 'frame', 'glass', 'metal', 'slab', 'glow', 'selection'].map(
        (name) => [name, plain],
      ),
    ),
    floor: () => plain,
    outdoorJoinery: () => plain,
  } as unknown as Materials;
  buildHouse(level, scene, materials);
  scene.meshes.forEach((mesh) => mesh.computeWorldMatrix(true));
  const floorAt = (across: number) => {
    const [x, z] = probe(wall, door.offset + door.width / 2, across);
    const hits = scene.multiPickWithRay(
      new Ray(new Vector3(x, 1, z), new Vector3(0, -1, 0), 2),
      (mesh) => mesh.metadata?.kind === 'floor',
    )!;
    return hits.map((hit) => hit.pickedMesh!.name);
  };
  const quarter = wall.thickness / 4;
  assert.deepEqual(floorAt(side * quarter), [`floor:${bathroom.id}`]);
  assert.deepEqual(floorAt(-side * quarter), [`floor:${neighbour.id}`]);
  scene.dispose();
  engine.dispose();
});

test('garage walls reach the lower floor and service-door datum remains the higher house floor', () => {
  const { engine, scene, house } = garageScene();
  const north = scene.getMeshByName('wall:garage-nord:0')!.getBoundingInfo().boundingBox;
  near(north.minimumWorld.y, -0.12);
  near(north.maximumWorld.y, 2.5);
  const garageDoor = house.doors.find((door) => door.id === 'porte-garage')!;
  const serviceDoor = house.doors.find((door) => door.id === 'porte-service')!;
  near(garageDoor.baseElevation, -0.12);
  near(serviceDoor.baseElevation, 0);
  garageDoor.progress = 0;
  poseDoor(garageDoor);
  near(garageDoor.pivot.position.y, -0.12);
  // Closed: stacked vertical panels centered in the door plane.
  const count = garageDoor.leaves.length;
  assert.ok(count >= 4, 'a sectional curtain needs several panels');
  for (const [j, panel] of garageDoor.leaves.entries()) {
    near(panel.position.y, ((j + 0.5) * garageDoor.opening.height) / count);
    near(panel.position.z, 0);
    near(panel.rotation.x, 0);
  }
  garageDoor.progress = 1;
  poseDoor(garageDoor);
  // Open: the curtain rolled under the lintel and lies flat inside the garage.
  for (const panel of garageDoor.leaves) {
    near(panel.rotation.x, (garageDoor.fold * Math.PI) / 2, 0.01);
    assert.ok(panel.position.z * garageDoor.fold > 0, 'each panel must fold into the garage');
  }
  garageDoor.leaves.forEach((mesh) => mesh.computeWorldMatrix(true));
  for (const panel of garageDoor.leaves) {
    const box = panel.getBoundingInfo().boundingBox;
    assert.ok(
      box.maximumWorld.y <= garageDoor.baseElevation + garageDoor.opening.height + 0.02,
      'the rolled curtain stays under the lintel',
    );
  }
  const threshold = scene.getMeshByName('threshold:porte-service')!;
  assert.equal(threshold.checkCollisions, true);
  near(threshold.getBoundingInfo().boundingBox.minimumWorld.y, -0.12);
  // Just under the upper floor, which runs under the wall: no fight between the two tops.
  near(threshold.getBoundingInfo().boundingBox.maximumWorld.y, -THRESHOLD_SINK);
  for (const riser of scene.meshes.filter((mesh) => mesh.name.startsWith('floor-riser:'))) {
    riser.computeWorldMatrix(true);
    near(riser.getBoundingInfo().boundingBox.maximumWorld.y, -THRESHOLD_SINK);
  }
  // Under the exterior garage door opening, concrete runs through the wall with no wood parquet.
  const doorRay = new Ray(
    new Vector3(garageDoor.center.x + 0.05, 0.5, garageDoor.center.z),
    new Vector3(0, -1, 0),
    2,
  );
  const doorFloorHits = scene.multiPickWithRay(doorRay, (mesh) => mesh.metadata?.kind === 'floor');
  assert.equal(doorFloorHits?.length, 1, 'only the concrete garage slab spans the garage doorway');
  assert.equal(doorFloorHits![0].pickedMesh!.name, 'floor:garage');
  near(doorFloorHits![0].pickedPoint!.y, -0.12);
  scene.dispose();
  engine.dispose();
});

test('a floor lowered farther than the nominal slab thickness remains visible above the slab base', () => {
  const { engine, scene } = garageScene(0, -0.4);
  const ray = new Ray(new Vector3(3, 1, 1.5), new Vector3(0, -1, 0), 2);
  const hits = ray.intersectsMeshes(
    scene.meshes.filter((mesh) => mesh.isEnabled() && mesh.isPickable),
  );
  assert.equal(hits[0].pickedMesh!.name, 'floor:garage');
  near(hits[0].pickedPoint!.y, -0.4);
  const bottom = scene.getMeshByName('slab-bottom')!.getBoundingInfo().boundingBox;
  near(bottom.minimumWorld.y, -0.57);
  const edge = scene.getMeshByName('slab-edge-0')!.getBoundingInfo().boundingBox;
  near(edge.minimumWorld.y, -0.57);
  near(edge.maximumWorld.y, -THRESHOLD_SINK);
  scene.dispose();
  engine.dispose();
});

test('the slab of an upper floor reaches down to the ceiling below, stairwell sides included', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const outline: [number, number][] = [
    [0, 0],
    [6, 0],
    [6, 5],
    [0, 5],
  ];
  const well: [number, number][] = [
    [1, 1],
    [2, 1],
    [2, 4],
    [1, 4],
  ];
  const ground = { id: 'ground', elevation: 0, ceilingHeight: 2.5 } as Level;
  const upper = {
    id: 'upper',
    elevation: 3,
    ceilingHeight: 2.5,
    outline,
    rooms: [],
    walls: [],
    openings: [],
    floorVoids: [well],
  } as unknown as Level;
  const material = new StandardMaterial('m', scene);
  const materials = new Proxy({}, { get: () => material }) as Materials;
  buildHouse(upper, scene, materials, {
    project: { levels: [ground, upper] } as unknown as HouseProject,
    fixtureLights: false,
  });
  scene.meshes.forEach((mesh) => mesh.computeWorldMatrix(true));
  near(scene.getMeshByName('slab-bottom')!.getBoundingInfo().boundingBox.minimumWorld.y, 2.5);
  const sides = scene.meshes.filter((mesh) => mesh.name.startsWith('slab-edge-'));
  assert.equal(sides.length, 8);
  for (const side of sides) near(side.getBoundingInfo().boundingBox.minimumWorld.y, 2.5);
  scene.dispose();
  engine.dispose();
});

test('the actual visitor crosses the 12 cm service threshold at different frame rates', () => {
  const { engine, scene, level } = garageScene();
  for (const step of [0.008, 0.0175, 0.035, 0.07]) {
    scene.gravity.y = (-15 * step) / 2.1;
    for (const direction of [1, -1]) {
      const camera = createWalkCamera(scene, level);
      camera.position.set(
        5.545,
        EYE_HEIGHT + (direction === 1 ? -0.12 : 0),
        direction === 1 ? 2.2 : 3.8,
      );
      const collider = camera as unknown as { _collideWithWorld: (displacement: Vector3) => void };
      for (let i = 0; i < Math.ceil(1.4 / step); i++) {
        const movement = new Vector3(0, 0, direction * step);
        prepareWalkStep(camera, level, movement);
        collider._collideWithWorld(movement);
      }
      assert.ok(
        direction === 1 ? camera.position.z > 3.4 : camera.position.z < 2.6,
        `threshold crossing failed with ${step}m steps (${direction}): z=${camera.position.z}`,
      );
      near(camera.position.y, EYE_HEIGHT + (direction === 1 ? 0 : -0.12), 0.025);
      camera.dispose();
    }
  }
  scene.dispose();
  engine.dispose();
});

test('threshold assistance preserves closed-door collisions and restores gravity when movement stops', () => {
  const { engine, scene, level, house } = garageScene();
  const service = house.doors.find((door) => door.id === 'porte-service')!;
  service.progress = 0;
  poseDoor(service);
  scene.meshes.forEach((mesh) => mesh.computeWorldMatrix(true));
  const camera = createWalkCamera(scene, level);
  camera.position.set(5.545, EYE_HEIGHT - 0.12, 2.8);
  scene.gravity.y = (-15 * 0.008) / 2.1;
  const collider = camera as unknown as { _collideWithWorld: (displacement: Vector3) => void };
  for (let i = 0; i < 100; i++) {
    const movement = new Vector3(0, 0, 0.008);
    prepareWalkStep(camera, level, movement);
    collider._collideWithWorld(movement);
  }
  assert.ok(camera.position.z < 3.0, 'assistance must not lift through a closed service door');
  assert.equal(camera.applyGravity, true);
  service.progress = 1;
  poseDoor(service);
  scene.meshes.forEach((mesh) => mesh.computeWorldMatrix(true));
  camera.position.set(5.545, EYE_HEIGHT - 0.12, 2.9);
  prepareWalkStep(camera, level, new Vector3(0, 0, 0.008));
  assert.equal(camera.applyGravity, false);
  prepareWalkStep(camera, level, Vector3.Zero());
  assert.equal(camera.applyGravity, true);
  scene.dispose();
  engine.dispose();
});

test('walking stops before a low attic slope and can retreat towards higher headroom', () => {
  const { engine, scene, level } = garageScene();
  try {
    level.ceilingSlopes = [{ id: 'slope', start: [0, 0], end: [0, 8], height: 1, rise: 0.5 }];
    const camera = createWalkCamera(scene, level);
    camera.position.set(1.5, EYE_HEIGHT, 4);
    const towardsEave = new Vector3(-0.25, 0, 0);
    prepareWalkStep(camera, level, towardsEave);
    near(towardsEave.x, 0);
    const towardsRidge = new Vector3(0.25, 0, 0);
    prepareWalkStep(camera, level, towardsRidge);
    near(towardsRidge.x, 0.25);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('a merged frozen doorway passes the 34 cm visitor while its adjacent solid wall blocks', () => {
  const { engine, scene, level, house } = garageScene();
  try {
    const wall = scene.meshes.find((mesh) => mesh.name.startsWith('wall:garage-nord:'))!;
    assert.ok(wall.checkCollisions && wall.isWorldMatrixFrozen);
    assert.ok(
      wall.getBoundingInfo().boundingBox.intersectsPoint(new Vector3(5.545, 1.3, 3.05)),
      'the merged broad-phase box spans the empty doorway',
    );
    const service = house.doors.find((door) => door.id === 'porte-service')!;
    service.progress = 1;
    poseDoor(service);
    const step = 0.0175;
    scene.gravity.y = (-15 * step) / 2.1;
    for (const x of [5.545, 4]) {
      const camera = createWalkCamera(scene, level);
      try {
        assert.equal(camera.ellipsoid.x, 0.17);
        assert.equal(camera.ellipsoid.z, 0.17);
        camera.position.set(x, EYE_HEIGHT - 0.12, 2.2);
        const collider = camera as unknown as { _collideWithWorld(displacement: Vector3): void };
        for (let i = 0; i < 80; i++) {
          const movement = new Vector3(0, 0, step);
          prepareWalkStep(camera, level, movement);
          collider._collideWithWorld(movement);
        }
        if (x === 5.545)
          assert.ok(camera.position.z > 3.4, 'actual collision triangles leave the doorway open');
        else
          assert.ok(camera.position.z < 2.9, 'adjacent solid wall still blocks the same visitor');
      } finally {
        camera.dispose();
      }
    }
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('the visitor climbs the parcel step back into the house', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const square: [number, number][] = [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
  ];
  const level: Level = {
    id: 'rdc',
    name: 'RDC',
    elevation: 0,
    ceilingHeight: 2.5,
    outline: square,
    walls: [],
    rooms: [
      {
        id: 'piece',
        name: 'Pièce',
        kind: 'living',
        polygon: square,
        label: [2, 2],
        viewpoint: [2, 2],
      },
    ],
    lights: [],
    spawn: { position: [2, 2], yaw: 0 },
  };
  // The terrain sits 20 cm under the finished floor, as the owner's site plan states.
  const site = {
    boundary: [
      [-5, -5],
      [9, -5],
      [9, 9],
      [-5, 9],
    ] as [number, number][],
    elevation: -0.2,
    notes: [],
  };
  const camera = createWalkCamera(scene, level);
  const step = new Vector3(0, 0, 0.05);
  camera.position.set(2, site.elevation + EYE_HEIGHT, -0.3);
  prepareWalkStep(camera, level, step, site);
  near(camera.position.y, EYE_HEIGHT + 0.008);
  assert.equal(camera.applyGravity, false, 'the step up is assisted, not left to collisions');
  // Without a site the terrain is the level datum: there is no step to climb.
  camera.position.set(2, site.elevation + EYE_HEIGHT, -0.3);
  prepareWalkStep(camera, level, step);
  near(camera.position.y, site.elevation + EYE_HEIGHT);
  assert.equal(camera.applyGravity, true);
  scene.dispose();
  engine.dispose();
});

test('prepareWalkStep assists climbing quarter-turn winder treads without jumping tall stair sides', () => {
  const level: Level = {
    ...structuredClone(project.levels[0]),
    elevation: 0,
    stairs: [
      {
        id: 'turn',
        start: [1.5, 2],
        end: [4.5, 2],
        width: 0.9,
        rise: 2.7,
        steps: 15,
        quarterTurn: { side: 'right', kind: 'winders', at: 'middle' },
      },
    ],
  };
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const camera = createWalkCamera(scene, level);
  // Stepping onto the first tread lifts the visitor smoothly above riser 1 (18 cm).
  camera.position.set(1.42, EYE_HEIGHT, 2);
  prepareWalkStep(camera, level, new Vector3(0.08, 0, 0));
  assert.ok(camera.position.y > EYE_HEIGHT + 0.17, 'assisted over first tread');
  assert.equal(camera.applyGravity, false);
  // Walking from the floor into the high side of the upper flight (>45 cm rise) is not assisted.
  camera.position.set(2.9, EYE_HEIGHT, 3.6);
  prepareWalkStep(camera, level, new Vector3(0.08, 0, 0));
  near(camera.position.y, EYE_HEIGHT);
  assert.equal(camera.applyGravity, true);
  scene.dispose();
  engine.dispose();
});

test('finished room floors and slab edges never overlap finished-floor at Y=0 in doorways', () => {
  const level: Level = {
    id: 'rdc',
    name: 'RDC',
    elevation: 0,
    ceilingHeight: 2.5,
    outline: [
      [0, 0],
      [6, 0],
      [6, 4],
      [0, 4],
    ],
    walls: [
      {
        id: 'west',
        start: [0.17, 4],
        end: [0.17, 0],
        thickness: 0.34,
        exterior: true,
        openings: [{ id: 'front', kind: 'door', offset: 1, width: 0.9, height: 2.15 }],
      },
      {
        id: 'part',
        start: [0.17, 1.5],
        end: [6, 1.5],
        thickness: 0.07,
        openings: [{ id: 'cupboard', kind: 'sliding', offset: 0.5, width: 1.2, height: 2.15 }],
      },
    ],
    rooms: [
      {
        id: 'hall',
        name: 'Hall',
        kind: 'circulation',
        polygon: [
          [0.34, 1.535],
          [5.83, 1.535],
          [5.83, 3.83],
          [0.34, 3.83],
        ],
        label: [2, 2.5],
        viewpoint: [2, 2.5],
        floorFinish: { pattern: 'planks', color: '#cfae8a', length: 1.2, width: 0.23 },
      },
      {
        id: 'placard',
        name: 'Placard',
        kind: 'storage',
        polygon: [
          [0.34, 0.17],
          [5.83, 0.17],
          [5.83, 1.465],
          [0.34, 1.465],
        ],
        label: [2, 0.8],
        viewpoint: [2, 0.8],
        floorFinish: { pattern: 'planks', color: '#cfae8a', length: 1.2, width: 0.23 },
      },
    ],
    lights: [],
    spawn: { position: [2, 2.5], yaw: 0 },
  };
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const mat = new StandardMaterial('m', scene);
  const materials = new Proxy({}, { get: () => () => mat }) as unknown as Materials;
  Object.assign(materials, {
    plaster: mat,
    wood: mat,
    concrete: mat,
    frame: mat,
    glass: mat,
    frosted: mat,
    metal: mat,
    outdoorJoinery: () => mat,
    slab: mat,
    glow: mat,
    selection: mat,
  });
  buildHouse(level, scene, materials);
  scene.meshes.forEach((m) => m.computeWorldMatrix(true));

  const floors = scene.meshes.filter((m) => m.metadata?.kind === 'floor');
  // 1 mm inside the interior doorway recess (z = 1.499): only floor:placard should be present, not finished-floor too.
  const interiorHits = new Ray(
    new Vector3(1.2, 1, 1.499),
    new Vector3(0, -1, 0),
    2,
  ).intersectsMeshes(floors);
  assert.equal(
    interiorHits.length,
    1,
    `expected 1 floor hit at z=1.499, got ${interiorHits.map((h) => h.pickedMesh?.name)}`,
  );
  // 1 mm inside the exterior doorway outer edge (x = 0.001): no overlap between floor:hall and finished-floor.
  const extHits = new Ray(new Vector3(0.001, 1, 2.5), new Vector3(0, -1, 0), 2).intersectsMeshes(
    floors,
  );
  assert.equal(
    extHits.length,
    1,
    `expected 1 floor hit at x=0.001, got ${extHits.map((h) => h.pickedMesh?.name)}`,
  );
  // Slab edges must sit below Y=0 so they never z-fight with the doorway floor.
  for (const edge of scene.meshes.filter((m) => m.name.startsWith('slab-edge-'))) {
    assert.ok(edge.getBoundingInfo().boundingBox.maximumWorld.y <= -THRESHOLD_SINK + 1e-4);
  }
  scene.dispose();
  engine.dispose();
});

test('a visitor climbs an open flight, and walks under its high part only', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  scene.collisionsEnabled = true;
  scene.gravity = new Vector3(0, -0.2, 0);
  const outline: [number, number][] = [
    [0, 0],
    [9, 0],
    [9, 4],
    [0, 4],
  ];
  const level = {
    ...structuredClone(project.levels[0]),
    elevation: 0,
    ceilingHeight: 3.3,
    fixtures: [],
    outline,
    rooms: [],
    walls: [],
    openings: [],
    stairs: [
      { id: 'open', start: [2, 2], end: [6, 2], width: 0.9, rise: 3, steps: 15, open: true },
    ],
  } as unknown as Level;
  const material = new StandardMaterial('m', scene);
  const materials = new Proxy(
    {},
    { get: (_, key) => (key === 'outdoorJoinery' ? () => material : material) },
  ) as Materials;
  buildHouse(level, scene, materials);
  scene.meshes.forEach((mesh) => mesh.computeWorldMatrix(true));
  const camera = createWalkCamera(scene, level);
  const collider = camera as unknown as { _collideWithWorld: (displacement: Vector3) => void };
  const walk = (from: [number, number], step: Vector3, count: number) => {
    camera.position.set(from[0], EYE_HEIGHT, from[1]);
    for (let i = 0; i < count; i++) {
      const movement = step.clone();
      prepareWalkStep(camera, level, movement);
      collider._collideWithWorld(movement);
    }
    return camera.position;
  };
  assert.ok(walk([1.4, 2], new Vector3(0.03, 0, 0), 160).y > EYE_HEIGHT + 2.9);
  const under = walk([5.2, 1], new Vector3(0, 0, 0.03), 70);
  assert.ok(under.z > 3);
  near(under.y, EYE_HEIGHT, 0.02);
  // Where the boards are too low, the visitor stops instead of being lifted through them.
  const side = walk([3.4, 1], new Vector3(0, 0, 0.03), 70);
  assert.ok(side.z < 1.6);
  near(side.y, EYE_HEIGHT, 0.02);
  for (const drift of [0, 0.004]) {
    const behind = walk([6.6, 1.8], new Vector3(-0.03, 0, drift), 120);
    assert.ok(behind.x > 4);
    near(behind.y, EYE_HEIGHT, 0.02);
  }
  scene.dispose();
  engine.dispose();
});
