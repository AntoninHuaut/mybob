import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Scene } from '@babylonjs/core/scene';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Ray } from '@babylonjs/core/Culling/ray';
import type { HouseProject, Level } from '../src/model/types';
import { alongWall, facingInside } from '../src/model/geometry';
import { stairLayout } from '../src/model/stairGeometry';
import {
  CUTAWAY_CAP_COLOR,
  PLAN_POCHE_COLOR,
  buildPlanOpenings,
  dashPolyline,
  openingSymbol,
  stairMarker,
} from '../src/scene/planOpenings';
import { buildHouse, planFloorColor } from '../src/scene/buildHouse';
import type { Materials } from '../src/scene/materials';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import { HouseViewer } from '../src/scene/viewer';

const project: HouseProject = JSON.parse(
  await readFile(new URL('../public/projects/maison-atelier.json', import.meta.url), 'utf8'),
);
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test('every opening has a plan symbol; windows and bays sit at their exact offset and width', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const level = project.levels[0];
  const markers = buildPlanOpenings(scene, level);
  const expected = level.walls.flatMap((wall) =>
    (wall.openings ?? [])
      .filter((opening) => ['window', 'sliding'].includes(opening.kind))
      .map((opening) => ({ wall, opening })),
  );
  assert.equal(
    markers.meshes.length,
    level.walls.reduce((n, wall) => n + (wall.openings?.length ?? 0), 0),
  );
  assert.ok(expected.some(({ opening }) => opening.kind === 'sliding'));
  for (const { wall, opening } of expected) {
    const mesh = markers.meshes.find((mesh) => mesh.metadata.id === opening.id)!;
    const vertices = mesh.getVerticesData('position')!;
    const halfGap = Math.max(0.025, Math.min(0.05, wall.thickness * 0.22));
    const start = alongWall(wall, opening.offset, -halfGap);
    const end = alongWall(wall, opening.offset + opening.width, -halfGap);
    near(vertices[0], start[0]);
    near(vertices[2], start[1]);
    near(vertices[3], end[0]);
    near(vertices[5], end[1]);
    near(Math.hypot(vertices[3] - vertices[0], vertices[5] - vertices[2]), opening.width);
    assert.equal(mesh.isPickable, false);
    assert.equal(mesh.checkCollisions, false);
    assert.equal(mesh.isEnabled(), false);
    // Sliding: frame, two rails, a middle tick and the arrow. Casement: frame, leaf, arc.
    assert.equal(vertices.length, opening.kind === 'sliding' ? 57 : 69);
  }
  markers.dispose();
  assert.equal(scene.meshes.length, 0);
  engine.dispose();
});

test('dashes run on across the corners of a polyline', () => {
  const rounded = (dashes: [number, number][][]) =>
    dashes.map((dash) => dash.map((p) => p.map((v) => Math.round(v * 1000) / 1000)));
  assert.deepEqual(
    rounded(
      dashPolyline([
        [0, 0],
        [0.18, 0],
        [0.18, 0.3],
      ]),
    ),
    [
      [
        [0, 0],
        [0.12, 0],
      ],
      [
        [0.18, 0.06],
        [0.18, 0.18],
      ],
    ],
  );
  assert.deepEqual(
    rounded(
      dashPolyline([
        [0, 0],
        [0.1, 0],
        [0.1, 0.1],
      ]),
    ),
    [
      [
        [0, 0],
        [0.1, 0],
        [0.1, 0.02],
      ],
    ],
  );
});

test('under a sloping ceiling, a dashed line marks where it crosses 1.80 m', async () => {
  const studio: HouseProject = JSON.parse(
    await readFile(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
  );
  // Rising south from 1.20 m at z 0.3: the ceiling reaches 1.80 m at z 0.9.
  const level: Level = {
    ...studio.levels[0],
    ceilingSlopes: [{ id: 'r-n', start: [7.7, 0.3], end: [0.3, 0.3], height: 1.2, rise: 1 }],
  };
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const markers = buildPlanOpenings(scene, level);
  const lines = markers.meshes.filter((mesh) => mesh.metadata.kind === 'plan-headroom');
  assert.deepEqual(lines.map((mesh) => mesh.metadata.id).sort(), ['studio-sdb', 'studio-vie']);
  for (const mesh of lines) {
    const vertices = mesh.getVerticesData('position')!;
    for (let i = 2; i < vertices.length; i += 3) near(vertices[i], 0.9);
    assert.equal(mesh.isEnabled(), false);
  }
  markers.setVisible(true, 1.2);
  assert.ok(lines.every((mesh) => mesh.isEnabled()));
  const flat = buildPlanOpenings(scene, studio.levels[0]);
  assert.ok(flat.meshes.every((mesh) => mesh.metadata.kind !== 'plan-headroom'));
  scene.dispose();
  engine.dispose();
});

test('symbols follow rotated wall coordinates and adapt to low cuts on elevated levels', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const level = structuredClone(project.levels[0]);
  level.elevation = 3;
  level.walls = [
    {
      id: 'diagonal',
      start: [2, 4],
      end: [5, 8],
      thickness: 0.3,
      exterior: true,
      openings: [{ id: 'bay', kind: 'sliding', offset: 1, width: 2, height: 2.15 }],
    },
  ];
  const glass = MeshBuilder.CreateBox('original-glass', {}, scene);
  glass.checkCollisions = true;
  const markers = buildPlanOpenings(scene, level);
  markers.setVisible(true, 0.4);
  const mesh = markers.meshes[0];
  assert.equal(mesh.isEnabled(), true);
  near(mesh.position.y, 3.388);
  const vertices = mesh.getVerticesData('position')!;
  const start = alongWall(level.walls[0], 1, -0.05);
  near(vertices[0], start[0]);
  near(vertices[2], start[1]);
  markers.setVisible(false);
  assert.equal(mesh.isEnabled(), false);
  assert.equal(glass.isEnabled(), true);
  assert.equal(glass.checkCollisions, true);
  markers.dispose();
  assert.deepEqual(scene.meshes, [glass]);
  scene.dispose();
  engine.dispose();
});

test('plan uses an opening-height cut by default and restores normal overview, visit and exterior volumes', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const level = { ...project.levels[0], elevation: 2.8 };
  const markers = buildPlanOpenings(scene, level);
  const viewer = Object.assign(Object.create(HouseViewer.prototype), {
    scene,
    level,
    currentMode: 'plan',
    sectionHeight: undefined,
    currentExteriorView: false,
    planOpenings: markers,
  }) as HouseViewer;
  const update = () => (viewer as unknown as { updateSection(): void }).updateSection();
  update();
  near(scene.clipPlane!.d, -4);
  assert.ok(markers.meshes.every((mesh) => mesh.isEnabled()));
  assert.ok(scene.clipPlane!.dotCoordinate(new Vector3(0, markers.meshes[0].position.y, 0)) < 0);
  Object.assign(viewer, { currentMode: 'walk' });
  update();
  assert.equal(scene.clipPlane, null);
  assert.ok(markers.meshes.every((mesh) => !mesh.isEnabled()));
  Object.assign(viewer, { currentMode: 'overview' });
  update();
  assert.equal(scene.clipPlane, null);
  Object.assign(viewer, { sectionHeight: 0.6 });
  update();
  near(scene.clipPlane!.d, -3.4);
  Object.assign(viewer, { currentMode: 'plan' });
  update();
  near(scene.clipPlane!.d, -3.4);
  near(markers.meshes[0].position.y, 3.388);
  Object.assign(viewer, { currentMode: 'overview', currentExteriorView: true });
  update();
  assert.equal(scene.clipPlane, null, 'the maison fermée state primes over the section cut');
  assert.ok(markers.meshes.every((mesh) => !mesh.isEnabled()));
  scene.dispose();
  engine.dispose();
});

test('horizontal section surfaces retain wall thickness while bays and doors stay open at the cut', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const level = {
    ...project.levels[0],
    elevation: 2.8,
    walls: [
      {
        id: 'test',
        start: [0, 0] as [number, number],
        end: [5, 0] as [number, number],
        thickness: 0.3,
        height: 2.5,
        openings: [
          { id: 'window', kind: 'window' as const, offset: 1, width: 1, height: 0.9, sill: 1.1 },
          { id: 'bay', kind: 'sliding' as const, offset: 2.5, width: 1, height: 2.15 },
          { id: 'door', kind: 'door' as const, offset: 4, width: 0.8, height: 2.1 },
        ],
      },
    ],
  };
  const markers = buildPlanOpenings(scene, level);
  const hitAt = (x: number, z = 0) => {
    markers.wallCaps.forEach((mesh) => mesh.computeWorldMatrix(true));
    const ray = new Ray(new Vector3(x, level.elevation + 3, z), new Vector3(0, -1, 0), 4);
    return ray.intersectsMeshes(markers.wallCaps.filter((mesh) => mesh.isEnabled())).length > 0;
  };
  markers.setVisible(true, 1.2);
  assert.equal(hitAt(0.5, 0.14), true, 'solid cut retains the 30cm wall thickness');
  assert.equal(hitAt(0.5, 0.16), false);
  assert.equal(hitAt(1.5), false, 'window void remains open');
  assert.equal(hitAt(3), false, 'bay void remains open');
  assert.equal(hitAt(4.4), false, 'door void remains open');
  for (const mesh of markers.wallCaps.filter((mesh) => mesh.isEnabled())) {
    assert.equal(mesh.isPickable, false);
    assert.equal(mesh.checkCollisions, false);
    near(mesh.getBoundingInfo().boundingBox.maximumWorld.y, level.elevation + 1.2 - 0.018);
    assert.ok(mesh.getBoundingInfo().boundingBox.maximumWorld.y < markers.meshes[0].position.y);
  }
  markers.setVisible(true, 0.8);
  assert.equal(hitAt(1.5), true, 'a lower cut retains the solid window sill');
  assert.equal(hitAt(3), false, 'a bay has no solid sill');
  markers.setVisible(true, 2.3);
  assert.equal(hitAt(3), true, 'a high cut correctly crosses the bay lintel');
  markers.setVisible(false);
  assert.ok(markers.wallCaps.every((mesh) => !mesh.isEnabled()));
  markers.dispose();
  assert.equal(scene.meshes.length, 0);
  assert.equal(scene.materials.length, 0);
  scene.dispose();
  engine.dispose();
});

test('section surfaces use the built wall datum for a lowered garage opening', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const level = {
    ...project.levels[0],
    elevation: 3,
    walls: [
      {
        id: 'garage',
        start: [0, 0] as [number, number],
        end: [5, 0] as [number, number],
        thickness: 0.3,
        openings: [
          { id: 'garage-bay', kind: 'sliding' as const, offset: 1, width: 2, height: 2.15 },
        ],
      },
    ],
  };
  // buildHouse has already placed this lintel 12cm lower than the main datum.
  const source = MeshBuilder.CreateBox(
    'wall:garage:1',
    { width: 2, height: 0.47, depth: 0.3 },
    scene,
  );
  source.position.y = level.elevation + 2.265;
  const markers = buildPlanOpenings(scene, level);
  markers.setVisible(true, 2.1);
  assert.equal(
    markers.wallCaps.find((mesh) => mesh.name === 'plan-wall-cap:garage:1')!.isEnabled(),
    true,
  );
  markers.setVisible(true, 2);
  assert.equal(
    markers.wallCaps.find((mesh) => mesh.name === 'plan-wall-cap:garage:1')!.isEnabled(),
    false,
  );
  scene.dispose();
  engine.dispose();
});

const straight = {
  id: 'w',
  start: [0, 0] as [number, number],
  end: [4, 0] as [number, number],
  thickness: 0.2,
};

test('a door shows its open leaf and swing arc on the side it swings to', () => {
  const door = { id: 'd', kind: 'door' as const, offset: 1, width: 0.9, height: 2.05 };
  const [leaf, arc] = openingSymbol(straight, { ...door, hinge: 'start', swing: 1 });
  near(leaf[0][0], 1);
  near(leaf[1][1], -1);
  near(arc[0][0], 1.9);
  near(arc[arc.length - 1][1], -1);
  const [flipped] = openingSymbol(straight, { ...door, hinge: 'end', swing: -1 });
  near(flipped[0][0], 1.9);
  near(flipped[1][1], 1);
});

test('double doors, French windows, garage doors and passages get their own symbols', () => {
  const door = { id: 'd', kind: 'door' as const, offset: 1, width: 1.6, height: 2.15 };
  assert.equal(openingSymbol(straight, { ...door, leaves: 2 }).length, 4);
  assert.equal(openingSymbol(straight, { ...door, glazed: true }).length, 3);
  const garage = openingSymbol(straight, { ...door, kind: 'garage', width: 2.4 });
  assert.equal(garage.length, 10);
  assert.ok(garage.every((dash) => near(dash[0][1], 0) === undefined));
  assert.deepEqual(openingSymbol(straight, { ...door, kind: 'passage' }), []);
});

// A façade along the north side of a room: the house is at +z.
const facade = {
  id: 'nord',
  start: [0, 0.1] as [number, number],
  end: [6, 0.1] as [number, number],
  thickness: 0.2,
  exterior: true,
};
const inside: Level = {
  ...project.levels[0],
  outline: [
    [0, 0],
    [6, 0],
    [6, 4],
    [0, 4],
  ],
  walls: [facade],
  rooms: [
    {
      id: 'room',
      name: 'Pièce',
      kind: 'living',
      polygon: [
        [0.2, 0.2],
        [5.8, 0.2],
        [5.8, 3.8],
        [0.2, 3.8],
      ],
      label: [3, 2],
      viewpoint: [3, 2],
    },
  ],
};

test('a casement opens into the house, whichever way its wall is drawn', () => {
  const window = { id: 'f', kind: 'window' as const, offset: 1, width: 1.2, height: 1.2 };
  const reversed = { ...facade, start: facade.end, end: facade.start };
  // `swing` 1 turns towards the negative normal: +z only for the wall drawn westwards.
  assert.equal(facingInside(inside, facade, window).swing, -1);
  assert.equal(facingInside(inside, reversed, window).swing, 1);
  // A stored swing never turns a façade window outwards; between two rooms it stands.
  assert.equal(facingInside(inside, facade, { ...window, swing: 1 }).swing, -1);
  const twoSided = {
    ...inside,
    rooms: [
      ...inside.rooms,
      {
        ...inside.rooms[0],
        id: 'dehors',
        polygon: [
          [0, -3],
          [6, -3],
          [6, 0],
          [0, 0],
        ] as [number, number][],
      },
    ],
  };
  assert.equal(facingInside(twoSided, facade, window).swing, 1);
  assert.equal(facingInside(twoSided, facade, { ...window, swing: -1 }).swing, -1);
  // Behind a dormer, the unused floor under the slope does not count as a room.
  const eaves = { ...twoSided.rooms[1], kind: 'unused' as const };
  const dormer = { ...inside, rooms: [inside.rooms[0], eaves] };
  assert.equal(facingInside(dormer, facade, window).swing, -1);
  const door = { ...window, kind: 'door' as const, swing: 1 as const };
  assert.equal(facingInside(inside, facade, door), door, 'a door keeps the side chosen for it');
});

test('a window shows its glazing, its leaf and the swing arc from its hinge', () => {
  const window = { id: 'f', kind: 'window' as const, offset: 1, width: 1.2, height: 1.2 };
  const leafOf = (hinge: 'start' | 'end') => {
    const lines = openingSymbol(facade, facingInside(inside, facade, { ...window, hinge }));
    assert.equal(lines.length, 6, 'four glazing lines, the leaf and its arc');
    return rounded(lines.slice(4));
  };
  const [startLeaf, startArc] = leafOf('start');
  // Hung on x = 1, open 1.2 m into the room from the wall's inner face at z = 0.2.
  assert.deepEqual(startLeaf, [
    [1, 0.2],
    [1, 1.4],
  ]);
  assert.deepEqual([startArc[0], startArc.at(-1)], [[2.2, 0.2], startLeaf[1]]);
  const [endLeaf] = leafOf('end');
  assert.deepEqual(endLeaf, [
    [2.2, 0.2],
    [2.2, 1.4],
  ]);
});

test('a bay’s moving leaf and its arrow change sides with the hinge', () => {
  const bay = { id: 'b', kind: 'sliding' as const, offset: 1, width: 2, height: 2.15 };
  const parts = (hinge: 'start' | 'end') => {
    const lines = openingSymbol(facade, facingInside(inside, facade, { ...bay, hinge }));
    const [moving, fixed] = lines.slice(4, 6);
    const [shaft, head] = lines.slice(-2);
    return {
      moving: moving.map(([x]) => Math.round(x * 100) / 100),
      fixed: fixed.map(([x]) => Math.round(x * 100) / 100),
      from: shaft[0][0],
      to: shaft[1][0],
      tip: head[1],
      z: shaft[0][1],
    };
  };
  const start = parts('start');
  assert.deepEqual(
    [start.moving, start.fixed],
    [
      [1, 2],
      [2, 3],
    ],
  );
  assert.ok(start.from < start.to && start.to < 2, 'on the moving leaf, towards the far side');
  assert.equal(start.tip[0], start.to);
  assert.ok(start.z > 0.2, 'drawn inside the room, clear of the wall');
  const end = parts('end');
  assert.deepEqual(
    [end.moving, end.fixed],
    [
      [2, 3],
      [1, 2],
    ],
  );
  assert.ok(end.from > end.to && end.to > 2);
});

const rounded = (lines: [number, number][][]) =>
  lines.map((line) => line.map((p) => p.map((v) => Math.round(v * 1000) / 1000)));
const flight = {
  id: 'escalier',
  start: [1, 2] as [number, number],
  end: [4, 2] as [number, number],
  width: 0.9,
  rise: 2.7,
  steps: 12,
};

test('a stair shows its walking line, an arrow at the top and « Monte » behind the foot', () => {
  const marker = stairMarker(flight);
  assert.deepEqual(rounded(marker.lines), [
    [
      [1, 2],
      [4, 2],
    ],
    // Both barbs trail the tip: the arrow points up the flight.
    [
      [3.8, 2.11],
      [4, 2],
      [3.8, 1.89],
    ],
  ]);
  assert.deepEqual(rounded([[marker.label]]), [[[0.75, 2]]]);
});

test('a quarter turn bends the line through its corner and aims the arrow up the last flight', () => {
  const turned = {
    ...flight,
    quarterTurn: { side: 'right' as const, at: 'middle' as const, kind: 'winders' as const },
  };
  const { line } = stairLayout(turned);
  const [walk, arrow] = stairMarker(turned).lines;
  assert.equal(line.length, 3);
  assert.deepEqual(walk, line);
  const tip = line[2];
  assert.deepEqual(arrow[1], tip);
  // Turning right off an eastward flight climbs south (z downwards): the barbs trail north.
  assert.ok(arrow[0][1] < tip[1] && arrow[2][1] < tip[1]);
  assert.ok(Math.abs((arrow[0][0] + arrow[2][0]) / 2 - tip[0]) < 1e-9);
});

test('Plan draws one stair symbol per flight of the level, under the cut with the openings', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const level: Level = { ...project.levels[0], stairs: [flight] };
  const markers = buildPlanOpenings(scene, level);
  const mesh = markers.meshes.find((mesh) => mesh.metadata.kind === 'plan-stair')!;
  assert.equal(mesh.metadata.id, 'escalier');
  assert.equal(mesh.isPickable, false);
  markers.setVisible(true, 1.2);
  assert.equal(mesh.isEnabled(), true);
  assert.ok(Math.abs(mesh.position.y - (level.elevation + 1.188)) < 1e-9);
  markers.setVisible(true, 1.2, { markers: false });
  assert.equal(mesh.isEnabled(), false);
  markers.dispose();
  engine.dispose();
});

test('blueprint Plan enables dark wall poche, white window breaks and dashed door swing arcs', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const level: Level = {
    ...project.levels[0],
    walls: [
      {
        id: 'w1',
        start: [0, 0],
        end: [6, 0],
        thickness: 0.25,
        exterior: true,
        openings: [
          { id: 'win', kind: 'window', offset: 0.8, width: 1.2, height: 1.1, sill: 0.9 },
          { id: 'door', kind: 'door', offset: 3.2, width: 0.9, height: 2.05 },
        ],
      },
    ],
  };
  const markers = buildPlanOpenings(scene, level);
  markers.setVisible(true, 1.2);
  const capMat = markers.wallCaps[0].material as StandardMaterial;
  assert.equal(capMat.emissiveColor.toHexString().toLowerCase(), PLAN_POCHE_COLOR);
  const fill = scene.getMeshByName('plan-opening-fill:win')!;
  assert.equal(fill.isEnabled(), true);
  assert.equal(fill.isPickable, false);
  // Below sill: solid sill cap replaces the window break.
  markers.setVisible(true, 0.5);
  assert.equal(fill.isEnabled(), false);
  // Color Plan (`poche: false`) drops solid wall poche & white fills while keeping opening markers.
  const winMesh = markers.meshes.find((m) => m.metadata.id === 'win')!;
  const doorMesh = markers.meshes.find((m) => m.metadata.id === 'door')!;
  markers.setVisible(true, 1.2, { poche: false });
  assert.equal(capMat.emissiveColor.toHexString().toLowerCase(), CUTAWAY_CAP_COLOR);
  assert.equal(fill.isEnabled(), false);
  assert.equal(winMesh.isEnabled(), true);
  assert.equal(doorMesh.isEnabled(), true);
  // 3D cutaway (`markers: false`) uses cutaway cap color and hides opening fills.
  markers.setVisible(true, 1.2, { markers: false, continuous: true });
  assert.equal(capMat.emissiveColor.toHexString().toLowerCase(), CUTAWAY_CAP_COLOR);
  assert.equal(fill.isEnabled(), false);
  // Unlit, the cut faces of the 3D view dim with the night sky, and stay dimmed when re-cut.
  markers.setCutawayTint(new Color3(0.1, 0.1, 0.1));
  markers.setVisible(true, 1.2, { markers: false, continuous: true });
  assert.ok(capMat.emissiveColor.g < 0.1);
  markers.setVisible(true, 1.2);
  assert.equal(capMat.emissiveColor.toHexString().toLowerCase(), PLAN_POCHE_COLOR);
  // Door plan mesh keeps dashed arc segments (> 2 lines for a single leaf + dashed arc).
  assert.ok(doorMesh.getVerticesData('position')!.length > 69);
  markers.dispose();
  assert.equal(scene.meshes.length, 0);
  assert.equal(scene.materials.length, 0);
  engine.dispose();
});

test('setPlanStyle switches house floors to clean drafting paper with softened custom finishes and restores PBR on exit', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const level: Level = {
    ...inside,
    rooms: [
      {
        ...inside.rooms[0],
        polygon: [
          [0.2, 0.2],
          [3, 0.2],
          [3, 3.8],
          [0.2, 3.8],
        ],
        floorFinish: { pattern: 'tiles', color: '#446688', length: 0.4, width: 0.4 },
      },
      {
        ...inside.rooms[0],
        id: 'garage',
        name: 'Garage',
        kind: 'garage',
        polygon: [
          [3.1, 0.2],
          [5.8, 0.2],
          [5.8, 3.8],
          [3.1, 3.8],
        ],
        label: [4.5, 2],
        viewpoint: [4.5, 2],
      },
    ],
  };
  const wood = new StandardMaterial('wood', scene);
  const concrete = new StandardMaterial('concrete', scene);
  const shared = new StandardMaterial('shared', scene);
  const customMat = new StandardMaterial('custom-finish', scene);
  const materials = {
    plaster: shared,
    wood,
    concrete,
    frame: shared,
    frosted: shared,
    glass: shared,
    metal: shared,
    outdoorJoinery: () => shared,
    slab: shared,
    glow: shared,
    selection: shared,
    paint: () => shared,
    joinery: () => shared,
    wallTiles: () => shared,
    floor: () => customMat,
  } as unknown as Materials;
  const house = buildHouse(level, scene, materials, undefined, [], undefined, [], false, {
    ...project,
    levels: [level],
  });
  const finished = scene.getMeshByName('finished-floor')!;
  const custom = scene.getMeshByName(`floor:${inside.rooms[0].id}`)!;
  const garage = scene.getMeshByName('floor:garage')!;
  const customBefore = custom.material;
  house.setPlanStyle(true);
  assert.notEqual(finished.material, wood);
  assert.notEqual(custom.material, customBefore);
  assert.notEqual(garage.material, concrete);
  assert.equal(
    (custom.material as StandardMaterial).emissiveColor.toHexString().toLowerCase(),
    planFloorColor(level.rooms[0].floorFinish).toHexString().toLowerCase(),
  );
  house.setPlanStyle(false);
  assert.equal(finished.material, wood);
  assert.equal(custom.material, customBefore);
  assert.equal(garage.material, concrete);
  scene.dispose();
  engine.dispose();
});

test('the section fills the notch where two walls meet on their centre lines', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const base = emptyHouse('test').levels[0];
  const corners: [number, number][] = [
    [0, 0],
    [8, 0],
    [8, 6],
    [0, 6],
  ];
  const level = addWallChain(base, corners, true, 0.2);
  const markers = buildPlanOpenings(scene, level);
  const patches = markers.wallCaps.filter((mesh) => mesh.name.startsWith('plan-corner-cap'));
  assert.equal(patches.length, 4);
  markers.setVisible(true, 1.2);
  const covers = patches.map((mesh) => {
    assert.ok(mesh.isEnabled());
    mesh.computeWorldMatrix(true);
    const { minimumWorld: a, maximumWorld: b } = mesh.getBoundingInfo().boundingBox;
    return [a.x, a.z, b.x, b.z].map((n) => Math.round(n * 1000) / 1000);
  });
  assert.deepEqual(
    covers.sort((p, q) => p[0] - q[0] || p[1] - q[1]),
    [
      [-0.1, -0.1, 0, 0],
      [-0.1, 6, 0, 6.1],
      [8, -0.1, 8.1, 0],
      [8, 6, 8.1, 6.1],
    ],
  );
  // The automatic cutaway of one wall leaves the corner to the standing one.
  markers.setVisible(true, 1.2, { continuous: true, wallIds: new Set([level.walls[0].id]) });
  assert.ok(patches.every((mesh) => !mesh.isEnabled()));
  scene.dispose();
  engine.dispose();
});
