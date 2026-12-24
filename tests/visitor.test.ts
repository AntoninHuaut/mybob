import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HEAD_CLEARANCE,
  headroomAt,
  headroomStep,
  leadIntoFlight,
  onFlight,
  stairStep,
  VISITOR_RADIUS,
} from '../src/model/visitor';
import type { Level, Stair } from '../src/model/types';

const EYE = 1.65;

/** 8 m square level, 2.5 m ceiling, a slope rising from 1 m at x = 0. */
function atticLevel(): Level {
  return {
    id: 'attic',
    name: 'Combles',
    elevation: 0,
    ceilingHeight: 2.5,
    outline: [
      [0, 0],
      [8, 0],
      [8, 8],
      [0, 8],
    ],
    rooms: [],
    walls: [],
    openings: [],
    spawn: { position: [4, 4], yaw: 0 },
    ceilingSlopes: [{ id: 'slope', start: [0, 0], end: [0, 8], height: 1, rise: 0.5 }],
  } as unknown as Level;
}

/** x where the headroom reaches the eyes plus the clearance. */
const limitX = (EYE + HEAD_CLEARANCE - 1) / 0.5;

test('headroom follows the slope', () => {
  assert.ok(Math.abs(headroomAt(atticLevel(), undefined, [1, 4]) - 1.5) < 1e-9);
});

test('a step whose leading edge enters low headroom is refused, retreat passes', () => {
  const level = atticLevel();
  const from: [number, number] = [limitX + VISITOR_RADIUS + 0.01, 4];
  assert.deepEqual(headroomStep(level, undefined, from, [-0.05, 0], EYE), [0, 0]);
  assert.deepEqual(headroomStep(level, undefined, from, [0.05, 0], EYE), [0.05, 0]);
});

test('a diagonal step into the slope slides along the eave', () => {
  const level = atticLevel();
  const from: [number, number] = [limitX + 0.13, 4];
  assert.deepEqual(headroomStep(level, undefined, from, [-0.05, 0.05], EYE), [0, 0.05]);
});

test('a visitor already under the slope can move along the eave and out', () => {
  const level = atticLevel();
  const from: [number, number] = [1, 4];
  assert.deepEqual(headroomStep(level, undefined, from, [0, 0.05], EYE), [0, 0.05]);
  assert.deepEqual(headroomStep(level, undefined, from, [0.05, 0], EYE), [0.05, 0]);
  assert.deepEqual(headroomStep(level, undefined, from, [-0.05, 0], EYE), [0, 0]);
});

test('steps outside the outline or without slopes are untouched', () => {
  const level = atticLevel();
  assert.deepEqual(headroomStep(level, undefined, [0.1, 4], [-0.5, 0], EYE), [-0.5, 0]);
  delete level.ceilingSlopes;
  assert.deepEqual(headroomStep(level, undefined, [1, 4], [-0.05, 0], EYE), [-0.05, 0]);
});

/** A level with a straight flight from x = 2 to x = 6 and, apart from it, a floor void. */
function stairLevel(): Level {
  const level = atticLevel();
  delete level.ceilingSlopes;
  return {
    ...level,
    stairs: [{ id: 's', start: [2, 2], end: [6, 2], width: 1, rise: 3, steps: 16 }],
    floorVoids: [
      [
        [2, 5],
        [6, 5],
        [6, 6],
        [2, 6],
      ],
    ],
  };
}

test('no step leads into a floor void; it slides along the edge, and one inside gets out', () => {
  const level = stairLevel();
  const edge: [number, number] = [4, 5 - VISITOR_RADIUS - 0.01];
  assert.deepEqual(stairStep(level, edge, [0, 0.05], 0), [0, 0]);
  assert.deepEqual(stairStep(level, edge, [0.05, 0.05], 0), [0.05, 0]);
  assert.deepEqual(stairStep(level, edge, [0, -0.05], 0), [0, -0.05]);
  assert.deepEqual(stairStep(level, [4, 5.1], [0, -0.05], 0), [0, -0.05]);
});

test('raised on a flight, the visitor cannot step off it; near the floor they can', () => {
  const level = stairLevel();
  const side: [number, number] = [4, 2.5 - VISITOR_RADIUS - 0.01];
  assert.deepEqual(stairStep(level, side, [0, 0.05], 1.5), [0, 0]);
  assert.deepEqual(stairStep(level, side, [0.05, 0.05], 1.5), [0.05, 0]);
  assert.deepEqual(stairStep(level, side, [0, 0.05], 0.18), [0, 0.05]);
  const top: [number, number] = [6 - VISITOR_RADIUS - 0.01, 2];
  assert.deepEqual(stairStep(level, top, [0.05, 0], 2.8), [0, 0]);
  assert.deepEqual(stairStep(level, top, [-0.05, 0], 2.8), [-0.05, 0]);
});

test('under an open flight, a floor void is a hole again, and low boards stop the visitor', () => {
  const level = stairLevel();
  level.floorVoids = [
    [
      [5, 1.5],
      [5.8, 1.5],
      [5.8, 2.5],
      [5, 2.5],
    ],
  ];
  const beside: [number, number] = [5.4, 1.5 - VISITOR_RADIUS - 0.01];
  assert.deepEqual(stairStep(level, beside, [0, 0.05], 0), [0, 0.05]);
  level.stairs![0].open = true;
  assert.deepEqual(stairStep(level, beside, [0, 0.05], 0), [0, 0]);
  // Raised on the flight, its boards are the floor.
  assert.deepEqual(stairStep(level, [5.2, 2], [0.05, 0], 2.4), [0.05, 0]);

  const inFrontOf = (x: number): [number, number] => [x, 1.5 - VISITOR_RADIUS - 0.01];
  assert.deepEqual(headroomStep(level, undefined, inFrontOf(3.5), [0, 0.05], EYE), [0, 0]);
  assert.deepEqual(headroomStep(level, undefined, inFrontOf(5.4), [0, 0.05], EYE), [0, 0.05]);
  assert.deepEqual(headroomStep(level, undefined, [3.5, 2], [0.05, 0], EYE), [0.05, 0]);
});

test('a point is on a flight over its treads or within a body’s width of them', () => {
  const level = stairLevel();
  assert.equal(onFlight(level, [4, 2]), true);
  assert.equal(onFlight(level, [4, 2.5 + VISITOR_RADIUS - 0.01]), true);
  assert.equal(onFlight(level, [4, 2.5 + VISITOR_RADIUS + 0.01]), false);
});

test('raised just above the first treads, the visitor can still step back off the foot', () => {
  // The collider rests on the next tread's edge: 36 cm up, a hand's width from the foot.
  const level = stairLevel();
  assert.deepEqual(stairStep(level, [2.26, 2], [-0.09, 0], 0.36), [-0.09, 0]);
});

test('a flight over the stairwell of the one below is not a hole; beside it still is', () => {
  // The level's own flight lies exactly over the void the lower one leaves in its floor.
  const level = stairLevel();
  level.floorVoids = [
    [
      [2, 1.5],
      [6, 1.5],
      [6, 2.5],
      [2, 2.5],
    ],
  ];
  assert.deepEqual(stairStep(level, [2 - VISITOR_RADIUS - 0.01, 2], [0.05, 0], 0), [0.05, 0]);
  assert.deepEqual(stairStep(level, [4, 2], [0.05, 0], 1.5), [0.05, 0]);
  level.floorVoids[0] = [
    [1, 1.5],
    [6, 1.5],
    [6, 2.5],
    [1, 2.5],
  ];
  assert.deepEqual(stairStep(level, [1 - VISITOR_RADIUS - 0.01, 2], [0.05, 0], 0), [0, 0]);
});

test('upstairs, the flight from below is walked down; lowered on it, the visitor stays on it', () => {
  const level = stairLevel();
  const below = level.stairs![0];
  level.stairs = [];
  level.floorVoids = [
    [
      [2, 1.5],
      [6, 1.5],
      [6, 2.5],
      [2, 2.5],
    ],
  ];
  const landing: [number, number] = [6 + VISITOR_RADIUS + 0.01, 2];
  assert.deepEqual(stairStep(level, landing, [-0.05, 0], 0), [0, 0], 'a hole without it');
  assert.deepEqual(stairStep(level, landing, [-0.05, 0], 0, [below]), [-0.05, 0]);
  const side: [number, number] = [4, 2.5 - VISITOR_RADIUS - 0.01];
  assert.deepEqual(stairStep(level, side, [0, 0.05], -1.5, [below]), [0, 0]);
  assert.deepEqual(stairStep(level, side, [-0.05, 0], -1.5, [below]), [-0.05, 0]);
});

test('a flight arriving under a sloping ceiling stays reachable to walk back down', () => {
  const level = atticLevel();
  // Flight climbs east (+x) to x = 0.8 (headroom 1.4 m < 1.70 m), exiting towards full headroom.
  const below: Stair = { id: 's', start: [0.1, 4], end: [0.8, 4], width: 0.8, rise: 3, steps: 14 };
  const approach: [number, number] = [limitX + VISITOR_RADIUS + 0.01, 4];
  assert.deepEqual(headroomStep(level, undefined, approach, [-0.05, 0], EYE), [0, 0]);
  assert.deepEqual(
    headroomStep(level, undefined, approach, [-0.05, 0], EYE, 0, [below]),
    [-0.05, 0],
    'approach strip in front of the stair top passes',
  );
  assert.deepEqual(
    headroomStep(level, undefined, [0.9, 4], [-0.05, 0], EYE, 0, [below]),
    [-0.05, 0],
    'stepping onto the flight footprint under the slope passes',
  );
  assert.deepEqual(
    headroomStep(level, undefined, [0.5, 4], [-0.05, 0], EYE, -0.6, [below]),
    [-0.05, 0],
    'walking down the flight under the lower slope passes',
  );
  assert.deepEqual(
    headroomStep(level, undefined, [limitX + VISITOR_RADIUS + 0.01, 6], [-0.05, 0], EYE, 0, [
      below,
    ]),
    [0, 0],
    'away from the stair, the low slope still blocks',
  );
});

test('along a wall beside the flight, a slanted step still walks down under the slope', () => {
  const level = atticLevel();
  const below: Stair = { id: 's', start: [0.1, 4], end: [0.8, 4], width: 0.8, rise: 3, steps: 14 };
  // The body's leading edge passes the side of the flight, not its centre.
  const from: [number, number] = [limitX + VISITOR_RADIUS - 0.02, 4.3];
  const step: [number, number] = [-0.04, 0.03];
  assert.deepEqual(headroomStep(level, undefined, from, step, EYE, 0, [below]), step);
});

test('heading down beside the clear lane of a flight leads into it', () => {
  const below: Stair = { id: 's', start: [0.1, 4], end: [0.8, 4], width: 0.8, rise: 3, steps: 14 };
  const [x, z] = leadIntoFlight([1, 4.4], [-0.03, 0], [below]);
  assert.ok(Math.abs(x + 0.03) < 1e-9, 'as fast towards the flight');
  assert.ok(z < 0, 'and towards its middle');
  for (const [from, step, why] of [
    [[1, 4.1], [-0.03, 0], 'already in the lane'],
    [[1, 4.4], [0.03, 0], 'walking away'],
    [[1, 4.4], [0, 0.03], 'walking past'],
    [[1, 5.2], [-0.03, 0], 'too far aside'],
    [[2, 4.4], [-0.03, 0], 'too far before'],
  ] as [[number, number], [number, number], string][])
    assert.deepEqual(leadIntoFlight(from, step, [below]), step, why);
});
