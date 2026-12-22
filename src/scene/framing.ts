import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { Level, Point2, ProjectSite } from '../model/types';
import { bounds } from '../model/geometry';

export function frameInsets(width: number, height: number) {
  return {
    left: Math.min(32, width * 0.07),
    right: Math.min(82, width * 0.14),
    top: Math.min(130, height * 0.22),
    bottom: Math.min(92, height * 0.16),
  };
}

/**
 * Canvas pixels an open interface covers on each side. Plan editing reserves the toolbar and
 * hint band at the top and the side panel column on the right.
 */
export interface PlanReserve {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

/** Margin around the outline in the Plan framing, in metres on each side. */
const PLAN_MARGIN = 0.7;

/**
 * Default Plan framing: the half height of the orthographic view and the target that centres
 * the level in the free area. Without a reservation the level is centred on screen, inside
 * symmetric insets; with one, it is centred in the rectangle the reservation leaves free.
 */
export function planFraming(
  level: Level,
  width: number,
  height: number,
  reserve?: PlanReserve,
): { halfHeight: number; target: Point2 } {
  width = Math.max(1, width);
  height = Math.max(1, height);
  const b = bounds(level.outline),
    inset = frameInsets(width, height);
  let free: { left: number; right: number; top: number; bottom: number };
  if (reserve) {
    free = {
      left: Math.max(inset.left, reserve.left ?? 0),
      right: width - Math.max(inset.right, reserve.right ?? 0),
      top: Math.max(inset.top, reserve.top ?? 0),
      bottom: height - Math.max(inset.bottom, reserve.bottom ?? 0),
    };
  } else {
    const side = Math.max(inset.left, inset.right),
      edge = Math.max(inset.top, inset.bottom);
    free = { left: side, right: width - side, top: edge, bottom: height - edge };
  }
  // A window too small for the reservation still shows the level, if partly covered.
  const freeWidth = Math.max(free.right - free.left, width * 0.2),
    freeHeight = Math.max(free.bottom - free.top, height * 0.2);
  const halfHeight =
    Math.max(
      ((b.depth + 2 * PLAN_MARGIN) * height) / freeHeight,
      ((b.width + 2 * PLAN_MARGIN) * height) / freeWidth,
    ) / 2;
  if (!reserve) return { halfHeight, target: b.center };
  // Plan coordinates: x to the right, z down the screen (`setPlanView`).
  const metresPerPixel = (2 * halfHeight) / height;
  const shiftX = ((free.left + free.right) / 2 - width / 2) * metresPerPixel,
    shiftZ = ((free.top + free.bottom) / 2 - height / 2) * metresPerPixel;
  return { halfHeight, target: [b.center[0] - shiftX, b.center[1] - shiftZ] };
}

/** Size of the orthographic Plan view: the default framing's, divided by the zoom. */
export function fitPlan(
  camera: ArcRotateCamera,
  level: Level,
  width: number,
  height: number,
  zoom = 1,
  reserve?: PlanReserve,
) {
  width = Math.max(1, width);
  height = Math.max(1, height);
  const halfHeight = planFraming(level, width, height, reserve).halfHeight * zoom;
  camera.orthoTop = halfHeight;
  camera.orthoBottom = -halfHeight;
  camera.orthoLeft = (-halfHeight * width) / height;
  camera.orthoRight = (halfHeight * width) / height;
}

/**
 * Stand-off added around the built footprint when framing the exterior view.
 * Proportional to the largest built dimension; kept modest so the house itself
 * fills the shot — the acceptance asks for at least half the image width.
 */
export const EXTERIOR_STANDOFF = 0.1;

/**
 * Built footprint for framing: the ground level contour plus the roof print.
 * The parcel gives scale, never the frame: the house is the subject.
 */
export function builtOutline(level: Level, site: ProjectSite, standoffRatio = EXTERIOR_STANDOFF) {
  const points = [...level.outline];
  for (const roof of site.roofs ?? [])
    for (const [x, , z] of roof.vertices) points.push([x, z] as [number, number]);
  const b = bounds(points);
  const standoff = Math.max(b.width, b.depth) * standoffRatio;
  return [
    [b.minX - standoff, b.minZ - standoff],
    [b.maxX + standoff, b.minZ - standoff],
    [b.maxX + standoff, b.maxZ + standoff],
    [b.minX - standoff, b.maxZ + standoff],
  ] as [number, number][];
}

const lastFits = new WeakMap<ArcRotateCamera, { radius: number; target: Vector3 }>();

/** True while the visitor has neither zoomed nor panned since the last `fitOverview`. */
export function overviewAtDefault(camera: ArcRotateCamera): boolean {
  const fit = lastFits.get(camera);
  return (
    !!fit &&
    Math.abs(camera.radius - fit.radius) < 1e-3 &&
    camera.target.equalsWithEpsilon(fit.target, 1e-3)
  );
}

/** Fit the full 3D envelope, including dimension lines, inside the unobstructed canvas. */
export function fitOverview(
  camera: ArcRotateCamera,
  level: Level,
  width: number,
  height: number,
  keepInView?: Vector3[],
) {
  if (width < 1 || height < 1) return;
  const b = bounds(level.outline),
    inset = frameInsets(width, height);
  const availableWidth = width - inset.left - inset.right;
  const availableHeight = height - inset.top - inset.bottom;
  const desiredX = (inset.left + width - inset.right) / 2;
  const desiredY = (inset.top + height - inset.bottom) / 2;
  const points: Vector3[] = [];
  for (const x of [b.minX - 0.7, b.maxX + 0.7])
    for (const z of [b.minZ - 0.7, b.maxZ + 0.7])
      for (const y of [level.elevation - 0.18, level.elevation + level.ceilingHeight + 0.05])
        points.push(new Vector3(x, y, z));
  camera.setTarget(
    new Vector3(b.center[0], level.elevation + level.ceilingHeight / 2, b.center[1]),
    false,
    true,
    true,
  );
  camera.radius = Math.max(b.width, b.depth, level.ceilingHeight) * 1.3;
  const viewport = new Viewport(0, 0, width, height);
  const boxOf = (list: Vector3[], transform: Matrix) => {
    const projected = list.map((p) =>
      Vector3.Project(p, Matrix.IdentityReadOnly, transform, viewport),
    );
    return {
      minX: Math.min(...projected.map((p) => p.x)),
      maxX: Math.max(...projected.map((p) => p.x)),
      minY: Math.min(...projected.map((p) => p.y)),
      maxY: Math.max(...projected.map((p) => p.y)),
    };
  };
  const transformNow = () => camera.getViewMatrix(true).multiply(camera.getProjectionMatrix(true));
  // Zoom and recenter in separate steps: mixing both in one iteration walks away.
  for (let round = 0; round < 8; round++) {
    let box = boxOf(points, transformNow());
    let ratio = Math.max(
      (box.maxX - box.minX) / availableWidth,
      (box.maxY - box.minY) / availableHeight,
    );
    for (let zoom = 0; zoom < 30 && ratio > 1; zoom++) {
      camera.radius *= ratio * 1.03;
      box = boxOf(points, transformNow());
      ratio = Math.max(
        (box.maxX - box.minX) / availableWidth,
        (box.maxY - box.minY) / availableHeight,
      );
    }
    const fits =
      box.minX >= inset.left &&
      box.maxX <= width - inset.right &&
      box.minY >= inset.top &&
      box.maxY <= height - inset.bottom;
    const gapX = (box.minX + box.maxX) / 2 - desiredX;
    const gapY = (box.minY + box.maxY) / 2 - desiredY;
    if (fits && Math.abs(gapX) < 1 && Math.abs(gapY) < 1) break;
    const view = camera.getViewMatrix(true);
    const right = new Vector3(view.m[0], view.m[4], view.m[8]);
    const up = new Vector3(view.m[1], view.m[5], view.m[9]);
    const worldPerPixel = (2 * camera.radius * Math.tan(camera.fov / 2)) / height;
    const shift = right.scale(gapX * worldPerPixel).add(up.scale(-gapY * worldPerPixel));
    camera.setTarget(camera.target.add(shift), false, true, true);
  }
  if (keepInView?.length) {
    // The parcel is background: it must stay on screen, and the subject must keep
    // its insets. Slide the subject inside its margin band until both hold, zoom
    // out only when no translation can reconcile them.
    for (let iteration = 0; iteration < 60; iteration++) {
      const transform = transformNow();
      const subject = boxOf(points, transform);
      const keep = boxOf(keepInView, transform);
      const slideXLow = Math.max(inset.left - subject.minX, -keep.minX);
      const slideXHigh = Math.min(width - inset.right - subject.maxX, width - keep.maxX);
      const slideYLow = Math.max(inset.top - subject.minY, -keep.minY);
      const slideYHigh = Math.min(height - inset.bottom - subject.maxY, height - keep.maxY);
      if (slideXLow <= slideXHigh && slideYLow <= slideYHigh) {
        // Prefer the centred subject: only the parcel asks for the slide.
        const slideX = Math.min(
          Math.max(desiredX - (subject.minX + subject.maxX) / 2, slideXLow),
          slideXHigh,
        );
        const slideY = Math.min(
          Math.max(desiredY - (subject.minY + subject.maxY) / 2, slideYLow),
          slideYHigh,
        );
        if (Math.abs(slideX) < 0.5 && Math.abs(slideY) < 0.5) break;
        const view = camera.getViewMatrix(true);
        const right = new Vector3(view.m[0], view.m[4], view.m[8]);
        const up = new Vector3(view.m[1], view.m[5], view.m[9]);
        const worldPerPixel = (2 * camera.radius * Math.tan(camera.fov / 2)) / height;
        // Slide of the content: the camera follows the target, so the signs
        // mirror the screen axes (right-handed scene, y down on screen).
        const shift = right.scale(-slideX * worldPerPixel).add(up.scale(slideY * worldPerPixel));
        camera.setTarget(camera.target.add(shift), false, true, true);
      } else {
        camera.radius *= 1.08;
      }
    }
  }
  if (camera.upperRadiusLimit !== null && camera.upperRadiusLimit < camera.radius)
    camera.upperRadiusLimit = camera.radius * 1.1;
  lastFits.set(camera, { radius: camera.radius, target: camera.target.clone() });
}

/**
 * Frame the built house and its roof print with a proportional stand-off, including
 * the ground below the finished floor. The parcel stays in view as background.
 */
export function siteOverviewLevel(level: Level, site: ProjectSite, roofHeight: number): Level {
  const ground = Math.min(site.elevation, 0);
  return {
    ...level,
    outline: builtOutline(level, site),
    elevation: level.elevation + ground,
    ceilingHeight: Math.max(level.ceilingHeight, roofHeight) - ground + 0.15,
  };
}

const CARDINAL_AZIMUTHS = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];

/**
 * Prefer two visible sides when the subject retains 95% of its original fitted width.
 */
export function exteriorOverview(
  camera: ArcRotateCamera,
  frame: Level,
  subject: Vector3[],
  parcel: Vector3[] | undefined,
  width: number,
  height: number,
) {
  if (!parcel?.length || !subject.length || width < 1 || height < 1) {
    fitOverview(camera, frame, width, height);
    return camera.alpha;
  }
  const viewport = new Viewport(0, 0, width, height);
  const xs = subject.map((p) => p.x),
    zs = subject.map((p) => p.z);
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    z0 = Math.min(...zs),
    z1 = Math.max(...zs);
  const y = Math.min(...subject.map((p) => p.y));
  const measure = () => {
    const transform = camera.getViewMatrix(true).multiply(camera.getProjectionMatrix(true));
    let minX = Infinity,
      maxX = -Infinity;
    for (const point of subject) {
      const p = Vector3.Project(point, Matrix.IdentityReadOnly, transform, viewport);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
    }
    const eye = camera.position;
    const project = (x: number, z: number) =>
      Vector3.Project(new Vector3(x, y, z), Matrix.IdentityReadOnly, transform, viewport).x;
    const x = eye.x < x0 ? x0 : x1,
      z = eye.z < z0 ? z0 : z1;
    const span =
      (eye.x - x0) * (eye.x - x1) > 0 && (eye.z - z0) * (eye.z - z1) > 0
        ? Math.min(
            Math.abs(project(x0, z) - project(x1, z)),
            Math.abs(project(x, z0) - project(x, z1)),
          )
        : 0;
    return { width: maxX - minX, span };
  };
  const fit = (azimuth: number) => {
    camera.alpha = azimuth;
    fitOverview(camera, frame, width, height, parcel);
    return { azimuth, ...measure() };
  };
  const original = [camera.alpha, ...CARDINAL_AZIMUTHS].map(fit);
  let winner = original.reduce((a, b) => (b.width > a.width ? b : a));
  if (x1 > x0 && z1 > z0) {
    const threshold = 0.95 * winner.width;
    for (const candidate of [...original, ...CARDINAL_AZIMUTHS.map((a) => fit(a + Math.PI / 4))]) {
      if (candidate.width >= threshold && candidate.span > winner.span + 1e-6) winner = candidate;
    }
  }
  const best = winner.azimuth;
  camera.alpha = best;
  fitOverview(camera, frame, width, height, parcel);
  return best;
}
