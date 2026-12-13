import { Camera } from '@babylonjs/core/Cameras/camera';
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';

export const DEFAULT_TRANSITION_MS = 280;
export const PLAN_TRANSITION_MS = 220;
export const PLAN_TO_3D_TRANSITION_MS = 300;

export interface OrbitPose {
  alpha: number;
  beta: number;
  radius: number;
  target: [number, number, number];
  orthoHalfHeight?: number;
}

export interface CameraTransitionOptions {
  duration?: number;
  now?: number;
  reducedMotion?: boolean;
  immersive?: boolean;
}

interface ActiveTransition {
  from: OrbitPose;
  to: OrbitPose;
  start: number;
  duration: number;
}

/** Respects the user's reduced-motion setting; defaults to animations enabled when unavailable. */
export function prefersReducedMotion(): boolean {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - (1 - clamped) ** 3;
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
  };
}

export function posesClose(a: OrbitPose, b: OrbitPose): boolean {
  const orthoClose =
    a.orthoHalfHeight === undefined && b.orthoHalfHeight === undefined
      ? true
      : a.orthoHalfHeight !== undefined &&
        b.orthoHalfHeight !== undefined &&
        Math.abs(a.orthoHalfHeight - b.orthoHalfHeight) < 1e-3;
  return (
    orthoClose &&
    Math.abs(shortestAngleDelta(a.alpha, b.alpha)) < 1e-4 &&
    Math.abs(a.beta - b.beta) < 1e-4 &&
    Math.abs(a.radius - b.radius) < 1e-3 &&
    Math.hypot(a.target[0] - b.target[0], a.target[1] - b.target[1], a.target[2] - b.target[2]) <
      1e-3
  );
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
  };
}

export function applyOrbitPose(camera: ArcRotateCamera, pose: OrbitPose, aspect: number): void {
  camera.setTarget(new Vector3(...pose.target), false, true, true);
  camera.alpha = pose.alpha;
  camera.beta = pose.beta;
  camera.radius = pose.radius;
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
  if (camera.getScene?.()) camera.getViewMatrix(true);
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
      return false;
    }
    this.state = {
      from,
      to,
      start: options.now ?? performance.now(),
      duration,
    };
    applyOrbitPose(camera, from, aspect);
    return true;
  }

  step(camera: ArcRotateCamera, aspect: number, now = performance.now()): boolean {
    if (!this.state) return false;
    const raw = this.state.duration <= 0 ? 1 : (now - this.state.start) / this.state.duration;
    const progress = Math.max(0, Math.min(1, raw));
    const pose = interpolateOrbitPose(this.state.from, this.state.to, easeOutCubic(progress));
    applyOrbitPose(camera, pose, aspect);
    if (progress >= 1) this.state = undefined;
    return true;
  }

  finish(camera: ArcRotateCamera, aspect: number): boolean {
    if (!this.state) return false;
    const { to } = this.state;
    this.state = undefined;
    applyOrbitPose(camera, to, aspect);
    return true;
  }

  cancel(): void {
    this.state = undefined;
  }
}
