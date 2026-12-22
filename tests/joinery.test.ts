import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Ray } from '@babylonjs/core/Culling/ray';
import { buildHouse, poseDoor } from '../src/scene/buildHouse';
import type { Materials } from '../src/scene/materials';
import type { Level } from '../src/model/types';

const near = (actual: number, expected: number, tolerance = 0.001) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}`);

function sceneFor(walls: Level['walls'], extra: Record<string, unknown> = {}) {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  scene.useRightHandedSystem = true;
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
    ...extra,
  } as unknown as Materials;
  const level: Level = {
    id: 'rdc',
    name: 'RDC',
    elevation: 0,
    ceilingHeight: 2.5,
    outline: [
      [0, 0],
      [8, 0],
      [8, 6],
      [0, 6],
    ],
    walls,
    rooms: [
      {
        id: 'sejour',
        name: 'Séjour',
        kind: 'living',
        polygon: [
          [0.2, 0.2],
          [7.8, 0.2],
          [7.8, 5.8],
          [0.2, 5.8],
        ],
        label: [4, 3],
        viewpoint: [4, 3],
      },
    ],
    lights: [],
    spawn: { position: [4, 3], yaw: 0 },
  };
  const house = buildHouse(level, scene, materials);
  scene.meshes.forEach((mesh) => mesh.computeWorldMatrix(true));
  return { engine, scene, house };
}

test('a sliding window with a sill sits on its apron wall and slides sideways', () => {
  const { engine, scene, house } = sceneFor([
    {
      id: 'nord',
      start: [0, 0.15],
      end: [8, 0.15],
      thickness: 0.3,
      exterior: true,
      openings: [
        { id: 'coulissante', kind: 'sliding', offset: 2, width: 1.8, height: 1.05, sill: 1.1 },
      ],
    },
  ]);
  const door = house.doors.find((d) => d.id === 'coulissante')!;
  assert.ok(door, 'a silled sliding window is a door instance');
  const panel = scene.getMeshByName('sliding-panel:coulissante')!;
  const fixed = scene.getMeshByName('sliding-fixed:coulissante')!;
  const apron = scene.meshes.find((mesh) => mesh.name.startsWith('trim:wall:nord:'))!;
  assert.ok(panel && fixed && apron);
  const box = panel.getBoundingInfo().boundingBox;
  near(box.minimumWorld.y, 1.1 + 0.035, 0.03);
  near(box.maximumWorld.y, 1.1 + 1.05 - 0.035, 0.03);
  door.progress = 1;
  poseDoor(door);
  near(panel.position.x, (1.8 - 0.05) / 4 + (1.8 - 0.05) / 2);
  // The moving half is now behind the fixed half, still inside the opening.
  assert.ok(panel.position.x < door.opening.offset + door.opening.width);
  scene.dispose();
  engine.dispose();
});

test('a glazed door swings open like a French window and keeps a glass pane', () => {
  const { engine, scene, house } = sceneFor([
    {
      id: 'sud',
      start: [0, 5.85],
      end: [8, 5.85],
      thickness: 0.3,
      exterior: true,
      openings: [
        {
          id: 'porte-fenetre',
          kind: 'door',
          offset: 2,
          width: 1.2,
          height: 2.15,
          exterior: true,
          glazed: true,
          hinge: 'start',
          swing: 1,
        },
      ],
    },
  ]);
  const door = house.doors.find((d) => d.id === 'porte-fenetre')!;
  assert.ok(door, 'a glazed exterior door is an openable door instance');
  assert.equal(door.open, false, 'an exterior French window starts closed');
  const pane = scene.getMeshByName('door-pane:porte-fenetre')!;
  const stile = scene.getMeshByName('door-stile:porte-fenetre:0')!;
  const rail = scene.getMeshByName('door-rail:porte-fenetre:1')!;
  assert.ok(pane && stile && rail);
  assert.ok(
    !scene.getMeshByName('door-leaf:porte-fenetre'),
    'a glazed door must not keep the solid slab under its glass',
  );
  const paneBox = pane.getBoundingInfo().boundingBox;
  assert.ok(paneBox.maximumWorld.x < 3.235);
  assert.deepEqual(pane.metadata, { kind: 'door', id: 'porte-fenetre' });
  const closed = door.pivot.rotation.y;
  near(closed, 0);
  door.progress = 1;
  poseDoor(door);
  near(door.pivot.rotation.y, Math.PI / 2);
  scene.dispose();
  engine.dispose();
});

test('a two-leaf French window hangs on both jambs and swings mirrored', () => {
  const { engine, scene, house } = sceneFor([
    {
      id: 'sud',
      start: [0, 5.85],
      end: [8, 5.85],
      thickness: 0.3,
      exterior: true,
      openings: [
        {
          id: 'porte-fenetre-2',
          kind: 'door',
          offset: 2,
          width: 1.2,
          height: 2.15,
          exterior: true,
          glazed: true,
          hinge: 'start',
          swing: 1,
          leaves: 2,
        },
      ],
    },
  ]);
  const door = house.doors.find((d) => d.id === 'porte-fenetre-2')!;
  assert.ok(door.pivotB, 'a two-leaf door carries a second jamb pivot');
  const paneA = scene.getMeshByName('door-pane:porte-fenetre-2:0')!;
  const paneB = scene.getMeshByName('door-pane:porte-fenetre-2:1')!;
  assert.ok(paneA && paneB, 'each leaf keeps its own glass');
  assert.ok(
    !scene.getMeshByName('door-leaf:porte-fenetre-2'),
    'a glazed two-leaf door must not carry a solid slab',
  );
  const boxA = paneA.getBoundingInfo().boundingBox;
  const boxB = paneB.getBoundingInfo().boundingBox;

  // The leaves meet at the middle stile, each inside its half of the opening.
  assert.ok(boxA.minimumWorld.x >= 2.035);
  assert.ok(boxB.maximumWorld.x <= 3.165);
  near((boxA.maximumWorld.x + boxB.minimumWorld.x) / 2, 2 + 1.2 / 2, 0.05);
  door.progress = 1;
  poseDoor(door);
  near(door.pivot.rotation.y, Math.PI / 2);
  near(door.pivotB!.rotation.y, -Math.PI / 2, 0.001);
  scene.dispose();
  engine.dispose();
});

const facadeWith = (opening: NonNullable<Level['walls'][number]['openings']>[number]) =>
  sceneFor([
    {
      id: 'nord',
      start: [0, 0.15],
      end: [8, 0.15],
      thickness: 0.3,
      exterior: true,
      openings: [opening],
    },
  ]);
/** The world bounds of every mesh a door instance moves. */
function leafBounds(door: ReturnType<typeof sceneFor>['house']['doors'][number]) {
  const boxes = door.leaves.map((mesh) => {
    mesh.computeWorldMatrix(true);
    return mesh.getBoundingInfo().boundingBox;
  });
  return {
    minX: Math.min(...boxes.map((b) => b.minimumWorld.x)),
    maxX: Math.max(...boxes.map((b) => b.maximumWorld.x)),
    maxZ: Math.max(...boxes.map((b) => b.maximumWorld.z)),
  };
}

test('a window is a casement: closed at first, it swings into the house from its hinge', () => {
  for (const hinge of ['start', 'end'] as const) {
    const { engine, scene, house } = facadeWith({
      id: 'fenetre',
      kind: 'window',
      offset: 2,
      width: 1.2,
      height: 1.2,
      sill: 0.9,
      hinge,
    });
    const door = house.doors.find((d) => d.id === 'fenetre')!;
    assert.ok(door, 'a window opens like a door');
    assert.deepEqual([door.open, door.progress], [false, 0]);
    const pane = scene.getMeshByName('glass:fenetre')!;
    assert.deepEqual(pane.metadata, { kind: 'door', id: 'fenetre' }, 'E, click and trigger');
    assert.ok(door.leaves.includes(pane as (typeof door.leaves)[number]) && pane.checkCollisions);
    const closed = leafBounds(door);
    assert.ok(closed.maxZ < 0.3, 'closed, the leaf stays within the wall');
    door.progress = 1;
    poseDoor(door);
    scene.meshes.forEach((mesh) => mesh.computeWorldMatrix(true));
    const open = leafBounds(door);
    assert.ok(open.maxZ > 1.2, `open, it reaches into the room: ${open.maxZ}`);
    const jamb = hinge === 'start' ? 2 : 3.2;
    near((open.minX + open.maxX) / 2, jamb, 0.12);
    scene.dispose();
    engine.dispose();
  }
});

test('a frosted window glazes its leaf with sandblasted glass', () => {
  let frosted: StandardMaterial | undefined;
  // Built once the scene exists: a material needs one.
  const extra = {
    get frosted() {
      return (frosted ??= new StandardMaterial('frosted'));
    },
  };
  const window = {
    id: 'sdb',
    kind: 'window' as const,
    offset: 2,
    width: 0.6,
    height: 1.05,
    sill: 1.1,
    frosted: true as const,
  };
  const { engine, scene } = sceneFor(
    [
      {
        id: 'est',
        start: [0, 0.15],
        end: [8, 0.15],
        thickness: 0.3,
        exterior: true,
        openings: [window],
      },
    ],
    extra,
  );
  assert.equal(scene.getMeshByName('glass:sdb')!.material, extra.frosted);
  scene.dispose();
  engine.dispose();
});

test('a bay slides its leaf from the side its hinge names', () => {
  const { engine, scene, house } = facadeWith({
    id: 'baie',
    kind: 'sliding',
    offset: 2,
    width: 2.05,
    height: 2.15,
    sill: 0,
    hinge: 'end',
    // Closed at first, unlike an interior bay.
    exterior: true,
  });
  const door = house.doors.find((d) => d.id === 'baie')!;
  const panel = scene.getMeshByName('sliding-panel:baie')!;
  const fixed = scene.getMeshByName('sliding-fixed:baie')!;
  near(panel.position.x, 1.5);
  near(fixed.position.x, 0.5);
  door.progress = 1;
  poseDoor(door);
  near(panel.position.x, 0.5);
  near(door.leaves[1].position.x, 0);
  scene.dispose();
  engine.dispose();
});

test('a door takes its own joinery colour and draws its leaf design on both faces', () => {
  const joinery = new Map<string, StandardMaterial>();
  const extra = {
    joinery: (color: string) => {
      if (!joinery.has(color)) joinery.set(color, new StandardMaterial(`joinery:${color}`));
      return joinery.get(color)!;
    },
    // Built once the scene exists: a material needs one.
    get frosted() {
      return (frosted ??= new StandardMaterial('frosted'));
    },
  };
  let frosted: StandardMaterial | undefined;
  const door = (id: string, offset: number, more: object) => ({
    id,
    kind: 'door' as const,
    offset,
    width: 0.83,
    height: 2.04,
    ...more,
  });
  const { engine, scene } = sceneFor(
    [
      {
        id: 'cloison',
        start: [0, 3],
        end: [8, 3],
        thickness: 0.07,
        openings: [
          door('rainures', 0.5, { leafDesign: 'grooves' }),
          door('arc', 2, { leafDesign: 'arc' }),
          door('entree', 4, { leafDesign: 'glazed-strip', color: '#263038' }),
          door('lisse', 6, {}),
        ],
      },
    ],
    extra,
  );
  const named = (prefix: string) => scene.meshes.filter((mesh) => mesh.name.startsWith(prefix));
  // One draw per leaf: the grooves of both faces are one mesh of 24-vertex boxes.
  const grooves = (id: string) => {
    const meshes = named(`door-groove:${id}`);
    assert.ok(meshes.length <= 1);
    return (meshes[0]?.getTotalVertices() ?? 0) / 24;
  };
  assert.equal(grooves('rainures'), 6, 'three grooves on each face');
  assert.ok(grooves('arc') >= 10, 'the arc is drawn in segments');
  assert.equal(grooves('lisse'), 0);
  // The parts ride the hinge of their leaf, open or closed, and so do both handles.
  const slabBox = scene.getMeshByName('door-leaf:rainures')!;
  for (const name of ['door-groove:rainures', 'handle:rainures']) {
    const part = scene.getMeshByName(name)!;
    assert.equal(part.parent, slabBox.parent, name);
    const bounds = part.getBoundingInfo().boundingBox;
    assert.ok(Math.abs(bounds.minimum.z + bounds.maximum.z) < 1e-6, `${name}: both faces`);
  }
  assert.equal(scene.getMeshByName('handle:rainures')!.getTotalVertices(), 48);
  const entrance = joinery.get('#263038')!;
  // Its jambs and lintel are baked into the wall's trim, apart from the house joinery.
  assert.ok(
    scene.meshes.some((mesh) => mesh.name.startsWith('trim:') && mesh.material === entrance),
  );
  // The strip is a hole through the leaf: the slab is split around a frosted pane.
  assert.equal(scene.getMeshByName('door-pane:entree')!.material, extra.frosted);
  const slab = named('door-leaf:entree');
  assert.ok(slab.length >= 4 && slab.every((mesh) => mesh.material === entrance));
  assert.equal(grooves('entree'), 8, 'four chevron grooves on each face');
  assert.notEqual(scene.getMeshByName('door-leaf:lisse')!.material, entrance);
  scene.dispose();
  engine.dispose();
});

test('perpendicular walls and skirting stop clear of an adjacent doorway frame', () => {
  const { engine, scene } = sceneFor([
    {
      id: 'host',
      start: [2, 4],
      end: [2, 1],
      thickness: 0.34,
      exterior: true,
      openings: [{ id: 'entree', kind: 'door', offset: 0.17, width: 0.9, height: 2.15 }],
    },
    {
      id: 'partition',
      start: [2, 2.9],
      end: [4, 2.9],
      thickness: 0.07,
    },
    {
      id: 'return',
      start: [1, 4],
      end: [2, 4],
      thickness: 0.34,
      exterior: true,
    },
  ]);
  // Partition and its skirting (baked into its trim mesh) stop at the host wall's inner face (x = 2.17).
  const partMesh = scene.getMeshByName('wall:partition:0')!;
  near(partMesh.getBoundingInfo().boundingBox.minimumWorld.x, 2.17, 0.005);
  const partTrim = scene.meshes.filter((m) => m.name.startsWith('trim:wall:partition:'));
  assert.ok(partTrim.length > 0);
  for (const trim of partTrim) near(trim.getBoundingInfo().boundingBox.minimumWorld.x, 2.17, 0.005);

  // Return wall stops at the host wall's outer face (x = 1.83), while host closes the corner to z = 4.17.
  const returnMesh = scene.getMeshByName('wall:return:0')!;
  near(returnMesh.getBoundingInfo().boundingBox.maximumWorld.x, 1.83, 0.005);
  const hostCorner = scene.getMeshByName('wall:host:0')!;
  near(hostCorner.getBoundingInfo().boundingBox.maximumWorld.z, 4.17, 0.005);

  scene.dispose();
  engine.dispose();
});

test('skirting omits exterior faces and breaks at orthogonal T-junction partitions', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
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
  const level: Level = {
    id: 'rdc',
    name: 'RDC',
    elevation: 0,
    ceilingHeight: 2.5,
    outline: [
      [1.83, 1],
      [6, 1],
      [6, 5],
      [1.83, 5],
    ],
    walls: [
      { id: 'host', start: [2, 5], end: [2, 1], thickness: 0.34, exterior: true },
      { id: 'part', start: [2, 3], end: [5, 3], thickness: 0.07 },
    ],
    rooms: [
      {
        id: 'r1',
        name: 'R1',
        kind: 'living',
        polygon: [
          [2.17, 1.17],
          [5.83, 1.17],
          [5.83, 2.965],
          [2.17, 2.965],
        ],
        label: [4, 2],
        viewpoint: [4, 2],
      },
      {
        id: 'r2',
        name: 'R2',
        kind: 'living',
        polygon: [
          [2.17, 3.035],
          [5.83, 3.035],
          [5.83, 4.83],
          [2.17, 4.83],
        ],
        label: [4, 4],
        viewpoint: [4, 4],
      },
    ],
    lights: [],
    spawn: { position: [4, 2], yaw: 0 },
  };
  buildHouse(level, scene, materials);
  scene.meshes.forEach((m) => m.computeWorldMatrix(true));

  const hostTrim = scene.meshes.filter((m) => m.name.startsWith('trim:wall:host:'));
  assert.ok(hostTrim.length > 0);
  for (const trim of hostTrim) {
    // Exterior face (x < 1.83) must have no skirting.
    assert.ok(
      trim.getBoundingInfo().boundingBox.minimumWorld.x >= 2.16,
      `unexpected exterior skirting on host: minX=${trim.getBoundingInfo().boundingBox.minimumWorld.x}`,
    );
  }
  // Ray along host's inner face at z = 3.0 (inside the T-junction partition) must not hit host's skirting.
  const ray = new Ray(new Vector3(2.5, 0.04, 3.0), new Vector3(-1, 0, 0), 1);
  const hits = ray.intersectsMeshes(hostTrim);
  assert.equal(hits.length, 0, 'host skirting must break across the orthogonal partition');

  scene.dispose();
  engine.dispose();
});

test('sliding panels and mullions stay within the jamb depth on thin partitions and thick walls', () => {
  for (const [thickness, wallZ] of [
    [0.07, 3.97],
    [0.34, 5.85],
  ] as const) {
    const { engine, scene } = sceneFor([
      {
        id: 'mur',
        start: [2, wallZ],
        end: [5, wallZ],
        thickness,
        openings: [{ id: 'coulissant', kind: 'sliding', offset: 0.2, width: 1.22, height: 2.15 }],
      },
    ]);
    const halfDepth = Math.min(thickness + 0.012, 0.12) / 2;
    const movingMullion = scene.getMeshByName('sliding-mullion:coulissant');
    const fixedMullion = scene.getMeshByName('sliding-fixed-mullion:coulissant');
    const movingPanel = scene.getMeshByName('sliding-panel:coulissant');
    const fixedPanel = scene.getMeshByName('sliding-fixed:coulissant');
    assert.ok(movingMullion && fixedMullion && movingPanel && fixedPanel);

    for (const mesh of [movingMullion, fixedMullion, movingPanel, fixedPanel]) {
      const box = mesh.getBoundingInfo().boundingBox;
      assert.ok(
        box.minimumWorld.z >= wallZ - halfDepth - 1e-4 &&
          box.maximumWorld.z <= wallZ + halfDepth + 1e-4,
        `${mesh.name} on thickness=${thickness} protrudes past jamb depth ±${halfDepth}: [${box.minimumWorld.z.toFixed(4)}, ${box.maximumWorld.z.toFixed(4)}]`,
      );
    }
    // Moving and fixed mullions keep clearance between the two tracks.
    const mBox = movingMullion.getBoundingInfo().boundingBox;
    const fBox = fixedMullion.getBoundingInfo().boundingBox;
    assert.ok(
      mBox.maximumWorld.z < fBox.minimumWorld.z - 0.001,
      `mullions overlap: moving maxZ=${mBox.maximumWorld.z} vs fixed minZ=${fBox.minimumWorld.z}`,
    );

    scene.dispose();
    engine.dispose();
  }
});
