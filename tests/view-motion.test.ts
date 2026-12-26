import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EXTERIOR_TOGGLE_MS,
  MODE_TRANSITION_MS,
  PLAN_MODE_TRANSITION_MS,
  PLAN_TRANSITION_MS,
  WALK_EXIT_TRANSITION_MS,
  type OrbitPose,
} from '../src/scene/cameraTransition';
import { viewMotion } from '../src/scene/viewMotion';

const overview: OrbitPose = { alpha: 2, beta: 0.7, radius: 20, target: [4, 0, 3], fov: 0.66 };
const plan: OrbitPose = { ...overview, alpha: Math.PI / 2, beta: 0.001, orthoHalfHeight: 6 };

test('Plan is reached from overhead in perspective, but stays orthographic from Plan to Plan', () => {
  const entering = viewMotion({ orbit: overview }, plan, 'plan', false);
  assert.equal(entering.to.orthoHalfHeight, undefined);
  assert.deepEqual(entering.to.target, plan.target);
  assert.equal(entering.duration, PLAN_MODE_TRANSITION_MS);
  assert.deepEqual(viewMotion({ orbit: plan }, { ...plan, orthoHalfHeight: 8 }, 'plan', false), {
    from: plan,
    to: { ...plan, orthoHalfHeight: 8 },
    duration: PLAN_TRANSITION_MS,
  });
});

test('Vue 3D is reached from overhead when leaving Plan, faster when only the exterior toggles', () => {
  const leaving = viewMotion({ orbit: plan }, overview, 'overview', false);
  assert.equal(leaving.from.orthoHalfHeight, undefined);
  assert.equal(leaving.from.beta, 0.06);
  assert.equal(leaving.duration, PLAN_MODE_TRANSITION_MS);
  assert.equal(
    viewMotion({ orbit: overview }, overview, 'overview', true).duration,
    EXTERIOR_TOGGLE_MS,
  );
  assert.equal(
    viewMotion({ orbit: overview }, overview, 'overview', false).duration,
    MODE_TRANSITION_MS,
  );
});

test('leaving Visite turns by at most 0.35 rad, whichever way the visitor looked', () => {
  for (const forward of [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 0, 1],
  ] as [number, number, number][]) {
    const { from, to, duration } = viewMotion(
      { orbit: overview, walk: { position: [1, 1.65, 1], forward } },
      overview,
      'overview',
      false,
    );
    assert.ok(Math.abs(from.alpha - to.alpha) <= 0.35 + 1e-9);
    assert.equal(from.target[1], to.target[1], 'no plunge through the floor');
    assert.equal(duration, WALK_EXIT_TRANSITION_MS);
  }
});
