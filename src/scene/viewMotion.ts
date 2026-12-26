import {
  EXTERIOR_TOGGLE_MS,
  MODE_TRANSITION_MS,
  OVERVIEW_FOV,
  PLAN_MODE_TRANSITION_MS,
  PLAN_TRANSITION_MS,
  WALK_EXIT_TRANSITION_MS,
  planOverheadPose,
  shortestAngleDelta,
  type OrbitPose,
} from './cameraTransition';

/** Where a view was seen from when it was left. */
export interface DeparturePose {
  orbit: OrbitPose;
  /** Set when leaving Visite: the visitor's eyes. */
  walk?: { position: [number, number, number]; forward: [number, number, number] };
}

export interface ViewMotion {
  from: OrbitPose;
  /** Orthographic only when Plan stays Plan; otherwise the glide is in perspective. */
  to: OrbitPose;
  duration: number;
}

/**
 * The orbit camera's glide into Vue 3D or Plan, whose final pose is `arrival`. Plan is reached
 * from right overhead, in perspective: the camera only turns orthographic once there.
 */
export function viewMotion(
  { orbit, walk }: DeparturePose,
  arrival: OrbitPose,
  mode: 'overview' | 'plan',
  exteriorToggled: boolean,
): ViewMotion {
  const leftPlanHalfHeight = orbit.orthoHalfHeight;
  const overhead = planOverheadPose(
    arrival.target,
    arrival.orthoHalfHeight ?? 8,
    OVERVIEW_FOV,
    arrival.alpha,
    0.02,
  );
  const to =
    mode === 'plan' ? overhead : { ...arrival, orthoHalfHeight: undefined, fov: OVERVIEW_FOV };
  if (walk) {
    const landing = mode === 'plan' ? overhead : arrival;
    const walkYaw = Math.atan2(-walk.forward[2], -walk.forward[0]);
    const yawOffset = Math.max(-0.35, Math.min(0.35, shortestAngleDelta(landing.alpha, walkYaw)));
    return {
      from: {
        alpha: landing.alpha + yawOffset,
        beta: Math.min(Math.PI * 0.46, landing.beta + 0.1),
        radius: Math.max(2, landing.radius * 0.84),
        target: [
          walk.position[0] * 0.35 + landing.target[0] * 0.65,
          landing.target[1],
          walk.position[2] * 0.35 + landing.target[2] * 0.65,
        ],
        fov: OVERVIEW_FOV,
      },
      to,
      duration: WALK_EXIT_TRANSITION_MS,
    };
  }
  if (leftPlanHalfHeight !== undefined) {
    if (mode === 'plan') return { from: orbit, to: arrival, duration: PLAN_TRANSITION_MS };
    return {
      from: planOverheadPose(orbit.target, leftPlanHalfHeight, OVERVIEW_FOV, orbit.alpha, 0.06),
      to,
      duration: PLAN_MODE_TRANSITION_MS,
    };
  }
  const overviewDuration = exteriorToggled ? EXTERIOR_TOGGLE_MS : MODE_TRANSITION_MS;
  return {
    from: { ...orbit, fov: OVERVIEW_FOV },
    to,
    duration: mode === 'plan' ? PLAN_MODE_TRANSITION_MS : overviewDuration,
  };
}
