import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { buildExterior } from '../src/scene/buildExterior';
import { mergeStillExterior } from '../src/scene/exteriorDetails';
import { EAVE_BOX, FLUSH_COVER, roofEdges, wallSkins } from '../src/scene/roofEdges';
import type { HouseProject, Point2, SiteRoof } from '../src/model/types';
import { deleteRoofVent, putRoofVent } from '../src/model/roofGenerate';
import { validateProject } from '../src/model/validate';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';

const near = (actual: number, expected: number, tolerance = 0.002) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected}`);

/** A 10 × 6 m house whose walls' outer faces stand on the outline. */
function house(roof: Omit<SiteRoof, 'id'>, size: [number, number] = [10, 6]): HouseProject {
  const project = emptyHouse('test');
  const [w, d] = size;
  const corners: Point2[] = [
    [0, 0],
    [w, 0],
    [w, d],
    [0, d],
  ];
  project.levels[0] = addWallChain(project.levels[0], corners, true, 0.3);
  const { outline } = project.levels[0];
  const xs = outline.map(([x]) => x),
    zs = outline.map(([, z]) => z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  project.site = {
    boundary: [
      [-10, -10],
      [20, -10],
      [20, 16],
      [-10, 16],
    ],
    elevation: -0.1,
    notes: [],
    roofs: [
      {
        id: 'toit',
        ...roof,
        // Roof corners are written as fractions of the outline.
        vertices: roof.vertices.map(([x, y, z]) => [x0 + x * (x1 - x0), y, z0 + z * (z1 - z0)]),
      },
    ],
  };
  return validateProject(project);
}

const GABLED: Omit<SiteRoof, 'id'> = {
  vertices: [
    [0, 3, 0],
    [1, 3, 0],
    [1, 3, 1],
    [0, 3, 1],
    [0, 5, 0.5],
    [1, 5, 0.5],
  ],
  faces: [
    [0, 1, 5, 4],
    [2, 3, 4, 5],
  ],
  gables: [
    [3, 0, 4],
    [1, 2, 5],
  ],
};
const HIPPED: Omit<SiteRoof, 'id'> = {
  vertices: [
    [0, 3, 0],
    [1, 3, 0],
    [1, 3, 1],
    [0, 3, 1],
    [0.3, 5, 0.5],
    [0.7, 5, 0.5],
  ],
  faces: [
    [0, 1, 5, 4],
    [1, 2, 5],
    [2, 3, 4, 5],
    [3, 0, 4],
  ],
};
const edges = (project: HouseProject) =>
  roofEdges(project.site!.roofs!, wallSkins(project.levels, project.levels[0], 0));

test('a gabled roof has two eaves, four verges and a ridge, all past the walls', () => {
  const { rims, seams } = edges(house(GABLED));
  assert.deepEqual(rims.map((rim) => rim.kind).sort(), [
    'eave',
    'eave',
    'verge',
    'verge',
    'verge',
    'verge',
  ]);
  assert.deepEqual(
    seams.map((seam) => seam.kind),
    ['ridge'],
  );
  for (const eave of rims.filter((rim) => rim.kind === 'eave')) {
    near(eave.extension, FLUSH_COVER);
    near(eave.from[1], 3 - FLUSH_COVER * eave.rise);
    near(eave.spans[0].depth, FLUSH_COVER);
  }
  // The ridge runs on to the verges.
  const verges = rims.filter((rim) => rim.kind === 'verge').flatMap(({ from, to }) => [from, to]);
  for (const end of [seams[0].from, seams[0].to])
    assert.ok(verges.some((p) => Math.hypot(...p.map((v, i) => v - end[i])) < 0.002));
});

test('hipped eaves meet at every corner, at one height', () => {
  const { rims, seams } = edges(house(HIPPED));
  assert.equal(rims.length, 4);
  assert.equal(seams.length, 5);
  for (const rim of rims) {
    assert.equal(rim.openFrom || rim.openTo, false);
    near(rim.from[1], rims[0].from[1]);
  }
});

test('an overhang drawn in the plan is kept, and only gets its trims', () => {
  const project = house(GABLED);
  for (const vertex of project.site!.roofs![0].vertices)
    if (vertex[1] === 3) vertex[2] += vertex[2] < 3 ? -0.4 : 0.4;
  const { rims } = edges(project);
  for (const eave of rims.filter((rim) => rim.kind === 'eave')) {
    assert.equal(eave.extension, 0);
    near(eave.spans[0].depth, 0.4);
  }
});

test('an eave stays above the windows under it', () => {
  const project = house(GABLED);
  const wall = project.levels[0].walls[0];
  wall.openings = [
    { id: 'haute', kind: 'window', offset: 2, width: 1, sill: 1, height: 1.765, exterior: true },
  ];
  const { rims } = edges(project);
  const above = rims.find((rim) => rim.spans.some(({ skin }) => skin.openings.length))!;
  assert.ok(above.extension < FLUSH_COVER);
  assert.ok(above.from[1] - EAVE_BOX >= 2.765);
});

test('two roofs meeting on one line share a valley, and aligned eaves one gutter', () => {
  const half = (from: number, to: number): SiteRoof => ({
    id: `toit-${from}`,
    vertices: [
      [from, 3, 0],
      [to, 3, 0],
      [to, 5, 3],
      [from, 5, 3],
    ],
    faces: [[0, 1, 2, 3]],
  });
  const back: SiteRoof = {
    id: 'pente',
    vertices: [
      [0, 5, 3],
      [10, 5, 3],
      [10, 3, 6],
      [0, 3, 6],
    ],
    faces: [[0, 1, 2, 3]],
  };
  const beyond: SiteRoof = {
    id: 'voisin',
    vertices: [
      [0, 3, 6],
      [10, 3, 6],
      [10, 5, 9],
      [0, 5, 9],
    ],
    faces: [[0, 1, 2, 3]],
  };
  const { rims, seams } = roofEdges([half(0, 4), half(4, 10), back, beyond], []);
  const eaves = rims.filter((rim) => rim.kind === 'eave');
  assert.equal(eaves.length, 1);
  near(Math.abs(eaves[0].to[0] - eaves[0].from[0]), 10);
  assert.ok(seams.some((seam) => seam.kind === 'valley' && Math.abs(seam.from[2] - 6) < 0.01));
});

const build = (project: HouseProject) => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  return { engine, scene, built: buildExterior(project, project.levels[0], scene) };
};
const extent = (mesh: Mesh) => mesh.getBoundingInfo().boundingBox;

test('sills are automatic; surrounds and shutters follow their colours', () => {
  const project = house(GABLED);
  project.levels[0].walls[0].openings = [
    { id: 'fenetre', kind: 'window', offset: 2, width: 1, sill: 1, height: 1.2, exterior: true },
  ];
  const wallId = project.levels[0].walls[0].id;
  const count = () => {
    const { engine, scene, built } = build(project);
    const mesh = built.facadeMeshes.find((m) => m.name === `facade-trim:${wallId}`)!;
    assert.equal(mesh.metadata.wallId, wallId);
    const vertices = mesh.getTotalVertices();
    scene.dispose();
    engine.dispose();
    return vertices;
  };
  const sill = count();
  project.site!.surroundColor = '#eae2d0';
  const surrounded = count();
  project.site!.shutterColor = '#ffffff';
  const shuttered = count();
  assert.ok(sill < surrounded && surrounded < shuttered);
});

test('the downpipe of a flush eave stands on the gable, not out of the eave wall', () => {
  const sides = (overhang: number) => {
    const project = house(GABLED);
    for (const vertex of project.site!.roofs![0].vertices)
      if (vertex[1] === 3) vertex[2] += vertex[2] < 3 ? -overhang : overhang;
    project.site!.gutterColor = '#ff0000';
    const { engine, scene, built } = build(project);
    const trim = built.roofMeshes.find((mesh) => mesh.name === 'roof-trim')!;
    const position = trim.getVerticesData('position')!;
    const color = trim.getVerticesData('color')!;
    const red = Array.from({ length: position.length / 3 }, (_, i) => i).filter(
      // Below the eave: the downpipes alone, without the gutters.
      (i) => position[i * 3 + 1] < 2 && color[i * 4] > 0.9 && color[i * 4 + 1] < 0.1,
    );
    const { outline } = project.levels[0];
    const [x1, z1] = [0, 1].map((axis) => Math.max(...outline.map((point) => point[axis])));
    const [x0, z0] = [0, 1].map((axis) => Math.min(...outline.map((point) => point[axis])));
    const past = (axis: number, low: number, high: number) =>
      red.some((i) => position[i * 3 + axis] < low - 0.05 || position[i * 3 + axis] > high + 0.05);
    const result = { gable: past(0, x0, x1), eave: past(2, z0, z1) };
    scene.dispose();
    engine.dispose();
    return result;
  };
  assert.deepEqual(sides(0), { gable: true, eave: false });
  assert.deepEqual(sides(0.3), { gable: false, eave: true });
});

test('a vent stands on its slope and is refused across a ridge', () => {
  const project = house(GABLED);
  const [roof] = project.site!.roofs!;
  const { outline } = project.levels[0];
  const x = (outline[0][0] + outline[2][0]) / 2;
  const count = () => {
    const { engine, scene, built } = build(validateProject(project));
    const vertices = built.roofMeshes.find((mesh) => mesh.name === 'roof-trim')!.getTotalVertices();
    scene.dispose();
    engine.dispose();
    return vertices;
  };
  const bare = count();
  roof.vents = [{ id: 'chatiere', kind: 'slate', center: [x, 1.2] }];
  assert.ok(count() > bare);
  roof.vents[0].center = [x, roof.vertices[4][2]];
  assert.throws(() => validateProject(project), /un seul pan/);
});

test('a vent is placed, moved, retyped and removed on its slope', () => {
  const project = house(GABLED);
  const { outline } = project.levels[0];
  const x = (outline[0][0] + outline[2][0]) / 2;
  const vents = (p: typeof project) => p.site!.roofs!.flatMap((roof) => roof.vents ?? []);
  const placed = putRoofVent(project, { id: 'vmc', kind: 'slate', center: [x, 1.2] });
  const changed = putRoofVent(placed, { id: 'vmc', kind: 'outlet', center: [x, 1.5] });
  assert.deepEqual(vents(validateProject(changed)), [
    { id: 'vmc', kind: 'outlet', center: [x, 1.5] },
  ]);
  const ridge: [number, number] = [x, project.site!.roofs![0].vertices[4][2]];
  assert.throws(() => putRoofVent(placed, { ...vents(placed)[0], center: ridge }), /un seul pan/);
  assert.throws(() => putRoofVent(placed, { ...vents(placed)[0], center: [99, 99] }), /sur un pan/);
  assert.deepEqual(deleteRoofVent(changed, 'vmc'), project);
});

test('downpipes reach the ground, and merging keeps the silhouette with fewer meshes', () => {
  const { engine, scene, built } = build(house(HIPPED));
  try {
    const trim = built.roofMeshes.find((mesh) => mesh.name === 'roof-trim')!;
    near(extent(trim).minimumWorld.y, -0.08);
    const wide = extent(trim).maximumWorld.x;
    const before = built.meshes.length;
    mergeStillExterior(built);
    assert.ok(built.meshes.length < before);
    const slates = built.roofMeshes.filter((mesh) => mesh.material?.name === 'slate-roof');
    assert.equal(slates.length, 1);
    assert.equal(slates[0].isEnabled(false), false);
    const after = built.roofMeshes.find((mesh) => mesh.name === 'roof-trim')!;
    near(extent(after).maximumWorld.x, wide);
    near(extent(slates[0]).maximumWorld.y, 5);
    // The cutaway still finds the façade of each wall.
    const walls = new Set(built.facadeMeshes.map((mesh) => mesh.metadata.wallId));
    assert.equal(walls.size, 4);
  } finally {
    built.dispose();
    scene.dispose();
    engine.dispose();
  }
});
