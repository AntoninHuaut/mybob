import assert from 'node:assert/strict';
import test from 'node:test';
import { addLevelOnTop } from '../src/model/levelEdit';
import {
  STAIR_GOING,
  deleteStair,
  placeStair,
  proposeStair,
  stairAt,
  stairFootprint,
  updateStair,
  withStairVoids,
} from '../src/model/stairEdit';
import { stairLayout } from '../src/model/stairGeometry';
import { validateProject } from '../src/model/validate';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import type { HouseProject, Level, Point2 } from '../src/model/types';

function twoLevels(): HouseProject {
  const project = emptyHouse('test');
  const ground = addWallChain(
    project.levels[0],
    [
      [0, 0],
      [8, 0],
      [8, 6],
      [0, 6],
    ],
    true,
    0.2,
  );
  return addLevelOnTop({ ...project, levels: [ground] }).project;
}
const ground = (p: HouseProject) => p.levels[0];
const withGround = (p: HouseProject, level: Level) => ({
  ...p,
  levels: [level, ...p.levels.slice(1)],
});

test('« Quart tournant » places a balanced flight turning left at the top', () => {
  const project = twoLevels();
  const rise = project.levels[1].elevation;
  const level = placeStair(ground(project), [1, 1], rise, 's', 'quarter');
  const [stair] = level.stairs!;
  assert.deepEqual(stair.quarterTurn, { kind: 'winders', side: 'left', at: 'top' });
  assert.equal(stair.steps, Math.ceil(rise / 0.18));
  assert.deepEqual(
    placeStair(ground(project), [1, 1], rise, 's', 'straight').stairs![0].quarterTurn,
    undefined,
  );
});

test('a placed flight climbs to the level above in 18 cm risers and 25 cm goings', () => {
  const project = twoLevels();
  const rise = project.levels[1].elevation;
  const level = placeStair(ground(project), [1, 1], rise, 's');
  const [stair] = level.stairs!;
  assert.equal(stair.steps, Math.ceil(rise / 0.18));
  assert.deepEqual(stair.end, [1 + stair.steps * STAIR_GOING, 1]);
  assert.equal(stairAt(level, [2, 1])?.id, 's');
  assert.throws(() => placeStair(ground(project), [7.5, 1], rise, 'x'), /contour/);
});

test('a flight climbs the first way that fits, or the way asked for', () => {
  const project = twoLevels();
  const [level, above] = project.levels;
  assert.equal(proposeStair(level, above, [1, 1], 'straight').heading, 0);
  // 4.25 m of flight do not fit to the right of x = 7.
  const proposal = proposeStair(level, above, [7, 1], 'straight');
  assert.deepEqual([proposal.heading, proposal.error], [1, undefined]);
  closeTo([proposal.stair.end], [[7, 1 + proposal.stair.steps * STAIR_GOING]]);
  assert.match(String(proposeStair(level, above, [7, 1], 'straight', 0).error), /contour/);
  const small = { ...above, outline: above.outline.map(([x, z]): Point2 => [x, z / 4]) };
  assert.equal(proposeStair(level, small, [7, 1], 'straight').heading, 2, 'the stairwell too');
});

test('the stairwell follows its flight on the level above, and validates', () => {
  const project = twoLevels();
  const placed = withGround(project, placeStair(ground(project), [1, 1], 3, 's'));
  const voided = withStairVoids(project, placed);
  assert.deepEqual(voided.levels[1].floorVoids, [stairFootprint(voided.levels[0].stairs![0])]);
  assert.doesNotThrow(() => validateProject(voided));
  const turned = withGround(voided, updateStair(ground(voided), 's', { turn: 'quarter' }));
  const followed = withStairVoids(voided, turned);
  assert.deepEqual(followed.levels[1].floorVoids, [stairFootprint(followed.levels[0].stairs![0])]);
  const gone = withStairVoids(followed, withGround(followed, deleteStair(ground(followed), 's')));
  assert.deepEqual(gone.levels[1].floorVoids, []);
});

test('steps keep the going, a reverse swaps the ends, and a move shifts both', () => {
  const project = twoLevels();
  const level = placeStair(ground(project), [1, 1], 3, 's');
  const longer = updateStair(level, 's', { steps: 18 }).stairs![0];
  assert.deepEqual(longer.end, [1 + 18 * STAIR_GOING, 1]);
  const reversed = updateStair(level, 's', { turn: 'reverse' }).stairs![0];
  assert.deepEqual(reversed.start, level.stairs![0].end);
  const moved = updateStair(level, 's', { by: [0.5, 2] }).stairs![0];
  assert.deepEqual(moved.start, [1.5, 3]);
  assert.throws(() => updateStair(level, 's', { steps: 11 }), /trop hautes/);
});

const closeTo = (actual: Point2[], expected: Point2[]) => {
  assert.equal(actual.length, expected.length, JSON.stringify(actual));
  actual.forEach((p, i) =>
    assert.ok(
      Math.hypot(p[0] - expected[i][0], p[1] - expected[i][1]) < 1e-9,
      `${JSON.stringify(actual)} != ${JSON.stringify(expected)}`,
    ),
  );
};

test('winders turning left at the top: an L footprint, three winders in the corner', () => {
  const project = twoLevels();
  // 17 risers of 3 m: 13 treads, three winders, then the tread level with the floor above.
  const placed = placeStair(ground(project), [1, 3], 3, 's');
  const level = updateStair(placed, 's', {
    quarterTurn: { kind: 'winders', side: 'left', at: 'top' },
  });
  const stair = level.stairs![0];
  assert.deepEqual(stair.end, placed.stairs![0].end);
  closeTo(stairFootprint(stair), [
    [1, 3.45],
    [5.15, 3.45],
    [5.15, 2.3],
    [4.25, 2.3],
    [4.25, 2.55],
    [1, 2.55],
  ]);
  const { treads, line } = stairLayout(stair);
  assert.equal(treads.length, 17);
  assert.deepEqual(
    treads.map((t) => t.polygon.length),
    [...Array(13).fill(4), 3, 4, 3, 4],
  );
  assert.ok(Math.abs(treads.at(-1)!.top - 3) < 1e-9);
  closeTo([line.at(-1)!], [[4.7, 2.3]]);
  assert.equal(stairAt(level, [4.5, 2.4])?.id, 's');
  assert.equal(stairAt(level, [2, 2.4]), undefined);
});

test('a landing turning right at the bottom: one square tread, then the second flight', () => {
  const project = twoLevels();
  const level = updateStair(placeStair(ground(project), [1, 1], 3, 's'), 's', {
    quarterTurn: { kind: 'landing', side: 'right', at: 'bottom' },
  });
  const stair = level.stairs![0];
  closeTo(stairFootprint(stair), [
    [1, 0.55],
    [2.15, 0.55],
    [2.15, 5.2],
    [1.25, 5.2],
    [1.25, 1.45],
    [1, 1.45],
  ]);
  const { treads } = stairLayout(stair);
  assert.equal(treads.length, 17);
  closeTo(treads[1].polygon, [
    [1.25, 1.45],
    [1.25, 0.55],
    [2.15, 0.55],
    [2.15, 1.45],
  ]);
});

test('the stairwell above takes the L, a reverse keeps it, and « Droit » restores the flight', () => {
  const project = twoLevels();
  const placed = withGround(project, placeStair(ground(project), [1, 1], 3, 's'));
  const straight = placed.levels[0].stairs![0];
  const turned = withStairVoids(
    placed,
    withGround(
      placed,
      updateStair(ground(placed), 's', {
        quarterTurn: { kind: 'winders', side: 'right', at: 'bottom' },
      }),
    ),
  );
  const footprint = stairFootprint(turned.levels[0].stairs![0]);
  assert.equal(footprint.length, 6);
  assert.deepEqual(turned.levels[1].floorVoids, [footprint]);
  assert.doesNotThrow(() => validateProject(turned));

  const reversed = updateStair(ground(turned), 's', { turn: 'reverse' }).stairs![0];
  assert.deepEqual(reversed.quarterTurn, { kind: 'winders', side: 'left', at: 'top' });
  const corners = stairFootprint(reversed);
  assert.equal(corners.length, footprint.length);
  for (const p of footprint)
    assert.ok(corners.some((c) => Math.hypot(c[0] - p[0], c[1] - p[1]) < 1e-9));

  const back = updateStair(ground(turned), 's', { quarterTurn: null }).stairs![0];
  assert.deepEqual(back, straight);
});

test('a quarter turn needs a tread on each side of its corner, and stays in the outline', () => {
  const project = twoLevels();
  const level = placeStair(ground(project), [1, 1], 0.7, 's');
  assert.equal(level.stairs![0].steps, 4);
  assert.throws(
    () =>
      updateStair(level, 's', { quarterTurn: { kind: 'winders', side: 'right', at: 'middle' } }),
    /au moins 5 marches/,
  );
  assert.doesNotThrow(() =>
    updateStair(level, 's', { quarterTurn: { kind: 'landing', side: 'right', at: 'middle' } }),
  );
  // Turning left from a foot 1 m from the wall sends the second flight through it.
  const tall = placeStair(ground(project), [1, 1], 3, 't');
  assert.throws(
    () => updateStair(tall, 't', { quarterTurn: { kind: 'landing', side: 'left', at: 'bottom' } }),
    /contour/,
  );
});

test('a flight whose stairwell would leave the level above is refused with its reason', () => {
  const project = twoLevels();
  project.levels[1] = {
    ...project.levels[1],
    outline: [
      [4, 0],
      [8, 0],
      [8, 6],
      [4, 6],
    ],
  };
  const placed = withGround(project, placeStair(ground(project), [1, 1], 3, 's'));
  assert.throws(() => withStairVoids(project, placed), /contour du niveau supérieur/);
});

const partition = (level: Level, a: Point2, b: Point2) => addWallChain(level, [a, b], false, 0.1);

test('a flight cannot overlap an interior wall, placed or dragged', () => {
  const project = twoLevels();
  const walled = partition(ground(project), [2, 0.5], [2, 3]);
  assert.throws(() => placeStair(walled, [1, 1], 2.7, 's'), /mur/);
  const placed = placeStair(walled, [1, 4], 2.7, 's');
  assert.throws(() => updateStair(placed, 's', { by: [0, -3] }), /mur/);
  assert.doesNotThrow(() => updateStair(placed, 's', { by: [0, 1] }));
});

test('a rotation that hits a wall moves the flight to the nearest free place in one edit', () => {
  const project = twoLevels();
  const walled = partition(ground(project), [0, 3.2], [1, 3.2]);
  const level = placeStair(walled, [1, 1], 2.7, 's');
  const turned = updateStair(level, 's', { turn: 'quarter' });
  const [before, after] = [level.stairs![0], turned.stairs![0]];
  const moved = Math.hypot(after.start[0] - before.start[0], after.start[1] - before.start[1]);
  assert.ok(moved > 0 && moved <= 1, `moved ${moved} m`);
  assert.ok(Math.abs(after.end[0] - after.start[0]) < 1e-9, 'the flight now climbs along z');
  assert.ok(
    stairFootprint(after).every(([x]) => x >= 1 - 1e-6),
    'clear of the wall end',
  );
});

test('a rotation with no free place within 1 m is refused with the reason', () => {
  const project = twoLevels();
  const walled = partition(ground(project), [0, 3.2], [8, 3.2]);
  const level = placeStair(walled, [1, 1], 2.7, 's');
  assert.throws(() => updateStair(level, 's', { turn: 'quarter' }), /mur/);
});

test('a nudge never moves the stairwell out of the level above', () => {
  const project = twoLevels();
  const walled = partition(ground(project), [0, 3.2], [1, 3.2]);
  const level = placeStair(walled, [1, 1], 2.7, 's');
  const above = {
    ...project.levels[1],
    outline: [
      [0, 0],
      [1.6, 0],
      [1.6, 6],
      [0, 6],
    ] as Point2[],
  };
  assert.throws(() => updateStair(level, 's', { turn: 'quarter' }, above), /mur/);
  const roomy = { ...above, outline: above.outline.map(([x, z]): Point2 => [x ? 2.5 : 0, z]) };
  const turned = updateStair(level, 's', { turn: 'quarter' }, roomy);
  assert.ok(stairFootprint(turned.stairs![0]).every(([x]) => x <= 2.5 + 1e-6));
});

test('a flight opens and closes underneath, and keeps it through its other changes', () => {
  const level = placeStair(ground(twoLevels()), [1, 1], 2.7, 's');
  const open = updateStair(level, 's', { open: true });
  assert.equal(updateStair(open, 's', { width: 1 }).stairs![0].open, true);
  assert.equal('open' in updateStair(open, 's', { open: false }).stairs![0], false);
});

test('a new length sets the going of a straight flight from its foot', () => {
  const project = twoLevels();
  const rise = project.levels[1].elevation;
  const level = placeStair(ground(project), [1, 1], rise, 's');
  const steps = level.stairs![0].steps;
  const [stair] = updateStair(level, 's', { length: 0.19 * steps }).stairs!;
  assert.deepEqual(stair.start, [1, 1]);
  assert.ok(Math.abs(stair.end[0] - (1 + 0.19 * steps)) < 1e-9 && stair.end[1] === 1);
  assert.throws(() => updateStair(level, 's', { length: 0.1 * steps }), /giron/);
});

test('a hatch is a void without a flight: placed, resized from its north-west corner, deleted', async () => {
  const { placeHatch, resizeHatch, deleteHatch, hatchIndices } =
    await import('../src/model/stairEdit');
  const project = twoLevels();
  const attic = project.levels[1];
  const placed = placeHatch(attic, [2, 2]);
  assert.equal(placed.floorVoids?.length, 1);
  const resized = resizeHatch(placed, 0, { width: 1.8, depth: 0.9 });
  assert.deepEqual(resized.floorVoids![0], [
    [2, 2],
    [3.8, 2],
    [3.8, 2.9],
    [2, 2.9],
  ]);
  validateProject({ ...project, levels: [project.levels[0], resized] });
  // A stairwell is not a hatch: the flight below owns it.
  const stair = placeStair(ground(project), [1, 1], attic.elevation, 's');
  const withWell = withStairVoids(project, withGround(project, stair));
  const both = {
    ...withWell.levels[1],
    floorVoids: [...withWell.levels[1].floorVoids!, ...resized.floorVoids!],
  };
  assert.deepEqual(hatchIndices(both, withWell.levels[0]), [1]);
  assert.throws(() => placeHatch(attic, [7.5, 2]), /contour/);
  assert.equal(deleteHatch(resized, 0).floorVoids?.length ?? 0, 0);
});

test('placeHatch accepts a disjoint hatch in the concavity of an L-shaped void and refuses overlapping ones', async () => {
  const { placeHatch } = await import('../src/model/stairEdit');
  const project = twoLevels();
  const lVoid: Point2[] = [
    [0.5, 0.5],
    [3.5, 0.5],
    [3.5, 1.5],
    [1.5, 1.5],
    [1.5, 3.5],
    [0.5, 3.5],
  ];
  const withL = { ...project.levels[1], floorVoids: [lVoid] };
  const added = placeHatch(withL, [2.0, 2.0]);
  assert.equal(added.floorVoids?.length, 2);
  assert.throws(() => placeHatch(withL, [1.0, 1.0]), /chevauche/);
});

test('resizeHatch refuses L-shaped or rotated hatches without mutating vertices, and accepts both CW/CCW axial rectangles', async () => {
  const { isAxisAlignedRectangle, resizeHatch } = await import('../src/model/stairEdit');
  const project = twoLevels();
  const lShape: Point2[] = [
    [0.5, 0.5],
    [2.5, 0.5],
    [2.5, 1.5],
    [1.5, 1.5],
    [1.5, 2.5],
    [0.5, 2.5],
  ];
  const rotated: Point2[] = [
    [2, 1],
    [3, 2],
    [2, 3],
    [1, 2],
  ];
  const ccwRect: Point2[] = [
    [1, 1],
    [1, 2],
    [2.5, 2],
    [2.5, 1],
  ];
  assert.equal(isAxisAlignedRectangle(lShape), false);
  assert.equal(isAxisAlignedRectangle(rotated), false);
  assert.equal(isAxisAlignedRectangle(ccwRect), true);

  const withL = { ...project.levels[1], floorVoids: [lShape] };
  assert.throws(() => resizeHatch(withL, 0, { width: 2.1 }), /rectangle|alignée/i);
  assert.deepEqual(withL.floorVoids[0], lShape);

  const withRotated = { ...project.levels[1], floorVoids: [rotated] };
  assert.throws(() => resizeHatch(withRotated, 0, { depth: 2.2 }), /rectangle|alignée/i);
  assert.deepEqual(withRotated.floorVoids[0], rotated);

  const withCcw = { ...project.levels[1], floorVoids: [ccwRect] };
  const resized = resizeHatch(withCcw, 0, { width: 2 });
  assert.deepEqual(resized.floorVoids![0], [
    [1, 1],
    [3, 1],
    [3, 2],
    [1, 2],
  ]);
});

test('two quarter turns fold the flight into a U, which a reverse keeps', () => {
  const project = twoLevels();
  const placed = updateStair(placeStair(ground(project), [1, 1], 3, 's'), 's', {
    steps: 15,
    width: 0.8,
  });
  const level = updateStair(placed, 's', {
    quarterTurn: { kind: 'winders', side: 'right', at: 'both' },
  });
  const stair = level.stairs![0];
  // Four treads of 25 cm, three winders, one tread, three winders, four treads back.
  closeTo(stairFootprint(stair), [
    [1, 0.6],
    [2.8, 0.6],
    [2.8, 2.45],
    [1, 2.45],
    [1, 1.65],
    [2, 1.65],
    [2, 1.4],
    [1, 1.4],
  ]);
  const { treads, line } = stairLayout(stair);
  assert.equal(treads.length, 15);
  closeTo(line, [
    [1, 1],
    [2.4, 1],
    [2.4, 2.05],
    [1, 2.05],
  ]);
  const reversed = updateStair(level, 's', { turn: 'reverse' }).stairs![0];
  assert.deepEqual(reversed.quarterTurn, { kind: 'winders', side: 'left', at: 'both' });
  closeTo(stairLayout(reversed).line, [...line].reverse());
  assert.throws(() => updateStair(level, 's', { steps: 8 }), /au moins 9 marches/);
});

test('a flight under a hatch goes through it, cuts no stairwell, and tells when it misses it', async () => {
  const { placeHatch, resizeHatch, deleteHatch, missesHatch } =
    await import('../src/model/stairEdit');
  const project = twoLevels();
  const hatched = resizeHatch(placeHatch(project.levels[1], [3, 1]), 0, { width: 2, depth: 2 });
  const before = { ...project, levels: [project.levels[0], hatched] };
  // The foot stands under the floor beside the hatch, the top inside it.
  const flight = updateStair(placeStair(ground(project), [1.5, 1.5], 3, 's'), 's', {
    steps: 13,
  });
  const through = withStairVoids(before, withGround(before, flight));
  assert.deepEqual(through.levels[1].floorVoids, hatched.floorVoids);
  validateProject(through);
  const misses = (level: Level) => missesHatch(hatched, level, level.stairs![0]);
  assert.equal(misses(flight), false);
  const long = updateStair(flight, 's', { steps: 17 });
  assert.deepEqual(
    withStairVoids(through, withGround(through, long)).levels[1].floorVoids,
    hatched.floorVoids,
  );
  assert.equal(misses(long), true);
  assert.equal(misses(updateStair(flight, 's', { by: [0, 3] })), false, 'beside every hatch');
  const filled = {
    ...through,
    levels: [through.levels[0], deleteHatch(through.levels[1], 0)],
  };
  assert.deepEqual(withStairVoids(through, filled).levels[1].floorVoids, [
    stairFootprint(flight.stairs![0]),
  ]);
});
