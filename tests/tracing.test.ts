import assert from 'node:assert/strict';
import test from 'node:test';
import { placeTracing, scaleTracing, tracingPoint } from '../src/model/tracing';
import type { Point2 } from '../src/model/types';

const near = (actual: Point2, expected: Point2) =>
  assert.ok(
    Math.hypot(actual[0] - expected[0], actual[1] - expected[1]) < 1e-9,
    `${actual} ≠ ${expected}`,
  );

test('a new picture fills the span around the centre', () => {
  const frame = placeTracing(2000, 1000, [5, 4], 10);
  near(tracingPoint(frame, [0, 0]), [0, 1.5]);
  near(tracingPoint(frame, [2000, 1000]), [10, 6.5]);
});

test('two points and their real distance set the scale, the first one staying in place', () => {
  const frame = placeTracing(2000, 1000, [5, 4], 10);
  const [a, b]: Point2[] = [
    [200, 500],
    [1200, 500],
  ];
  const from = tracingPoint(frame, a);
  const scaled = scaleTracing(frame, from, tracingPoint(frame, b), 8);
  near(tracingPoint(scaled, a), from);
  near(tracingPoint(scaled, b), [from[0] + 8, from[1]]);
});

test('a scan slightly askew is straightened, a slanted line only scales', () => {
  const frame = { ...placeTracing(2000, 1000, [5, 4], 10), rotation: 0.05 };
  const [a, b]: Point2[] = [
    [200, 100],
    [200, 900],
  ];
  const from = tracingPoint(frame, a);
  const upright = scaleTracing(frame, from, tracingPoint(frame, b), 6);
  near(tracingPoint(upright, b), [from[0], from[1] + 6]);
  assert.ok(Math.abs(upright.rotation) < 1e-9);

  const slanted = scaleTracing(frame, from, tracingPoint(frame, [1000, 900]), 6);
  assert.equal(slanted.rotation, frame.rotation);
});

test('a scale from two points at the same place, or a zero length, is refused', () => {
  const frame = placeTracing(2000, 1000, [5, 4], 10);
  assert.throws(() => scaleTracing(frame, [1, 1], [1, 1], 4), /trop proches/);
  assert.throws(() => scaleTracing(frame, [1, 1], [3, 1], 0), /positive/);
});
