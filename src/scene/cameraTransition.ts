import { Camera } from '@babylonjs/core/Cameras/camera';
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';

export const OVERVIEW_FOV = 0.66;
export const DEFAULT_TRANSITION_MS = 280;
export const MODE_TRANSITION_MS = 380;
export const PLAN_MODE_TRANSITION_MS = 380;
export const EXTERIOR_TOGGLE_MS = 280;
export const WALK_EXIT_TRANSITION_MS = 340;
export const WALK_CROSSFADE_MS = 140;
export const WALK_TRANSITION_MS = 440;
export const RESET_TRANSITION_MS = 300;
export const PLAN_TRANSITION_MS = 220;
export const PLAN_TO_3D_TRANSITION_MS = 300;
export const SLOW_PREPARE_OVERLAY_MS = 1200;

export type TransitionEasing = 'out' | 'outQuart' | 'inOut';

export interface OrbitPose {
  alpha: number;
  beta: number;
  radius: number;
  target: [number, number, number];
  orthoHalfHeight?: number;
  fov?: number;
}

export interface CameraTransitionOptions {
  duration?: number;
  now?: number;
  reducedMotion?: boolean;
  immersive?: boolean;
  easing?: TransitionEasing;
  onComplete?: () => void;
  onCancel?: () => void;
}

interface ActiveTransition {
  from: OrbitPose;
  to: OrbitPose;
  start: number;
  duration: number;
  easing: TransitionEasing;
  onComplete?: () => void;
  onCancel?: () => void;
}

/** Respects the user's reduced-motion setting; defaults to animations enabled when unavailable. */
export function prefersReducedMotion(): boolean {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - (1 - clamped) ** 3;
}

export function easeOutQuart(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - (1 - clamped) ** 4;
}

export function easeInOutCubic(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
}

/** Shortest signed angular offset from `from` to `to` in [-pi, pi]. */
export function shortestAngleDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

export function interpolateOrbitPose(from: OrbitPose, to: OrbitPose, t: number): OrbitPose {
  const u = Math.max(0, Math.min(1, t));
  const lerp = (a: number, b: number) => a + (b - a) * u;
  const orthoHalfHeight =
    from.orthoHalfHeight !== undefined && to.orthoHalfHeight !== undefined
      ? lerp(from.orthoHalfHeight, to.orthoHalfHeight)
      : to.orthoHalfHeight;
  const fov =
    from.fov !== undefined && to.fov !== undefined ? lerp(from.fov, to.fov) : (to.fov ?? from.fov);
  return {
    alpha: from.alpha + shortestAngleDelta(from.alpha, to.alpha) * u,
    beta: lerp(from.beta, to.beta),
    radius: lerp(from.radius, to.radius),
    target: [
      lerp(from.target[0], to.target[0]),
      lerp(from.target[1], to.target[1]),
      lerp(from.target[2], to.target[2]),
    ],
    orthoHalfHeight,
    fov,
  };
}

export function posesClose(a: OrbitPose, b: OrbitPose): boolean {
  const orthoClose =
    a.orthoHalfHeight === undefined && b.orthoHalfHeight === undefined
      ? true
      : a.orthoHalfHeight !== undefined &&
        b.orthoHalfHeight !== undefined &&
        Math.abs(a.orthoHalfHeight - b.orthoHalfHeight) < 1e-3;
  const fovClose = a.fov === undefined || b.fov === undefined || Math.abs(a.fov - b.fov) < 1e-3;
  return (
    orthoClose &&
    fovClose &&
    Math.abs(shortestAngleDelta(a.alpha, b.alpha)) < 1e-4 &&
    Math.abs(a.beta - b.beta) < 1e-4 &&
    Math.abs(a.radius - b.radius) < 1e-3 &&
    Math.hypot(a.target[0] - b.target[0], a.target[1] - b.target[1], a.target[2] - b.target[2]) <
      1e-3
  );
}

/** Perspective overhead pose whose vertical span at target height matches `orthoHalfHeight`. */
export function planOverheadPose(
  target: [number, number, number],
  orthoHalfHeight: number,
  fov: number,
  alpha = Math.PI / 2,
  beta = 0.015,
): OrbitPose {
  const safeFov = Math.max(0.1, Math.min(Math.PI - 0.1, fov));
  const radius = Math.max(2, orthoHalfHeight / Math.tan(safeFov / 2));
  return {
    alpha,
    beta,
    radius,
    target: [...target],
    fov: safeFov,
  };
}

/** Right-handed ArcRotateCamera pose placing the eye at `position` looking along `forward`. */
export function walkPoseAsOrbit(
  position: [number, number, number],
  forward: [number, number, number],
  fov: number,
  radius = 1.2,
): OrbitPose {
  const len = Math.hypot(forward[0], forward[1], forward[2]);
  const fx = len > 1e-6 ? forward[0] / len : 0;
  const fy = len > 1e-6 ? forward[1] / len : 0;
  const fz = len > 1e-6 ? forward[2] / len : -1;
  return {
    alpha: Math.atan2(-fz, -fx),
    beta: Math.max(
      0.05,
      Math.min(Math.PI * 0.72, Math.acos(Math.max(-0.999, Math.min(0.999, -fy)))),
    ),
    radius,
    target: [position[0] + fx * radius, position[1] + fy * radius, position[2] + fz * radius],
    fov,
  };
}

export function captureOrbitPose(camera: ArcRotateCamera): OrbitPose {
  return {
    alpha: camera.alpha,
    beta: camera.beta,
    radius: camera.radius,
    target: [camera.target.x, camera.target.y, camera.target.z],
    orthoHalfHeight:
      camera.mode === Camera.ORTHOGRAPHIC_CAMERA && typeof camera.orthoTop === 'number'
        ? camera.orthoTop
        : undefined,
    fov: camera.fov,
  };
}

export function applyOrbitPose(camera: ArcRotateCamera, pose: OrbitPose, aspect: number): void {
  camera.setTarget(new Vector3(...pose.target), false, true, true);
  camera.alpha = pose.alpha;
  camera.beta = pose.beta;
  camera.radius = pose.radius;
  if (pose.fov !== undefined) camera.fov = pose.fov;
  camera.inertialAlphaOffset = 0;
  camera.inertialBetaOffset = 0;
  camera.inertialRadiusOffset = 0;
  camera.inertialPanningX = 0;
  camera.inertialPanningY = 0;
  if (pose.orthoHalfHeight !== undefined) {
    const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
    camera.orthoTop = pose.orthoHalfHeight;
    camera.orthoBottom = -pose.orthoHalfHeight;
    camera.orthoLeft = -pose.orthoHalfHeight * safeAspect;
    camera.orthoRight = pose.orthoHalfHeight * safeAspect;
  }
  // Keep camera._cache dirty so camera.update() sets hasMoved=true and TAA skips accumulation mid-glide.
  camera.resetViewHistory?.();
}

/** Desktop-only eased orbit interpolation; reduced motion and VR bypass it completely. */
export class CameraTransition {
  private state?: ActiveTransition;

  get active(): boolean {
    return this.state !== undefined;
  }

  start(
    camera: ArcRotateCamera,
    from: OrbitPose,
    to: OrbitPose,
    aspect: number,
    options: CameraTransitionOptions = {},
  ): boolean {
    this.state = undefined;
    const duration = options.duration ?? DEFAULT_TRANSITION_MS;
    if (
      options.immersive ||
      (options.reducedMotion ?? prefersReducedMotion()) ||
      duration <= 0 ||
      posesClose(from, to)
    ) {
      options.onComplete?.();
      return false;
    }
    this.state = {
      from,
      to,
      start: options.now ?? performance.now(),
      duration,
      easing: options.easing ?? 'out',
      onComplete: options.onComplete,
      onCancel: options.onCancel,
    };
    applyOrbitPose(camera, from, aspect);
    return true;
  }

  step(camera: ArcRotateCamera, aspect: number, now = performance.now()): boolean {
    if (!this.state) return false;
    const raw = this.state.duration <= 0 ? 1 : (now - this.state.start) / this.state.duration;
    const progress = Math.max(0, Math.min(1, raw));
    const eased =
      this.state.easing === 'inOut'
        ? easeInOutCubic(progress)
        : this.state.easing === 'outQuart'
          ? easeOutQuart(progress)
          : easeOutCubic(progress);
    const pose = interpolateOrbitPose(this.state.from, this.state.to, eased);
    applyOrbitPose(camera, pose, aspect);
    if (progress >= 1) {
      const { onComplete } = this.state;
      this.state = undefined;
      onComplete?.();
    }
    return true;
  }

  finish(camera: ArcRotateCamera, aspect: number): boolean {
    if (!this.state) return false;
    const { to, onComplete } = this.state;
    this.state = undefined;
    applyOrbitPose(camera, to, aspect);
    onComplete?.();
    return true;
  }

  cancel(invokeCallback = true): void {
    const onCancel = this.state?.onCancel;
    this.state = undefined;
    if (invokeCallback) onCancel?.();
  }
}
