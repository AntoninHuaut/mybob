import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { FreeCameraMouseInput } from '@babylonjs/core/Cameras/Inputs/freeCameraMouseInput';
import type { Scene } from '@babylonjs/core/scene';
import type { Level, ProjectSite, Stair } from '../model/types';
import { floorElevationAt, groundElevationAt, pointInPolygon } from '../model/geometry';
import { stairLayout } from '../model/stairGeometry';
import { cameraYaw, walkMovement } from './coordinates';
import { Ray } from '@babylonjs/core/Culling/ray';

import { headroomStep, leadIntoFlight, stairStep, STEP_UP, VISITOR_RADIUS } from '../model/visitor';

export const EYE_HEIGHT = 1.65;
export { VISITOR_RADIUS };
export const ELLIPSOID_HALF_HEIGHT = 0.8;
/** In m/s: 2.8 made rooms read smaller than they are, a real 1.4 felt sluggish on screen. */
export const DEFAULT_WALK_SPEED = 2;

/** One frame of travel in metres, independent of display refresh rate or diagonal input; a half-tilted stick walks at half speed. */
export function walkDisplacement(
  camera: UniversalCamera,
  forward: number,
  side: number,
  speed: number,
  seconds: number,
  sprint = false,
) {
  const direction = walkMovement(camera, forward, side);
  const tilt = Math.min(1, Math.hypot(forward, side));
  return direction.normalize().scaleInPlace(speed * tilt * (sprint ? 1.7 : 1) * seconds);
}

/** Pixels of drag per radian: a finger crosses a phone in the space a mouse barely moves. */
const MOUSE_LOOK = 900;
const TOUCH_LOOK = 300;

export function applyLookSensitivity(camera: UniversalCamera, multiplier: number, touch = false) {
  const value = Number.isFinite(multiplier) ? Math.max(0.5, Math.min(2, multiplier)) : 1;
  camera.angularSensibility = (touch ? TOUCH_LOOK : MOUSE_LOOK) / value;
  return value;
}

/** 80° vertical (112° across at 16:9): narrower, rooms read smaller than they are; wider, the edges stretch. */
const WALK_FOV = (80 * Math.PI) / 180;
/** A portrait phone would see 44° across at 80° high: it opens up to 90° to keep 50°. */
const PORTRAIT_WIDTH_FOV = (50 * Math.PI) / 180;
const PORTRAIT_MAX_FOV = Math.PI / 2;

/** Vertical field of the visit for a view of this width / height ratio. */
export function walkFov(aspect: number, touch: boolean): number {
  if (!touch) return WALK_FOV;
  const wide = 2 * Math.atan(Math.tan(PORTRAIT_WIDTH_FOV / 2) / aspect);
  return Math.max(WALK_FOV, Math.min(PORTRAIT_MAX_FOV, wide));
}

/** Eye height the walk camera carries, or the default one. */
export function walkEyeHeight(camera: UniversalCamera): number {
  return typeof camera.metadata?.eyeHeight === 'number' ? camera.metadata.eyeHeight : EYE_HEIGHT;
}

/** Straightening up, in m/s. */
const RISE_SPEED = 2;
/** Eyes of a visitor bent as low as they go. */
const LOWEST_EYE = 0.6;

/**
 * Bends the visitor by `needed` metres at once, and lets them rise smoothly. Only the view goes down:
 * `camera.position` stays the standing visitor's, which steps, falls and headroom read.
 */
export function bendWalk(camera: UniversalCamera, needed: number, dt: number) {
  const eye = walkEyeHeight(camera);
  const node =
    (camera.parent as TransformNode | null) ?? new TransformNode('walk-bend', camera.getScene());
  camera.parent = node;
  const now = -node.position.y;
  const target = Math.max(0, Math.min(needed, eye - LOWEST_EYE));
  const bend = Math.max(target, now - RISE_SPEED * dt);
  if (bend !== now) {
    node.position.y = -bend;
    node.computeWorldMatrix(true);
  }
  // The body stays on the ground while the view hangs lower.
  camera.ellipsoidOffset.y = 2 * ELLIPSOID_HALF_HEIGHT - eye + bend;
}

/** Highest stair tread surface under `point` (world Y), or undefined when off any flight. */
function stairTreadTopAt(
  level: Level,
  point: [number, number],
  flightsBelow: Stair[],
): number | undefined {
  let highest: number | undefined;
  const scan = (stairs: Stair[], base: (stair: Stair) => number) => {
    for (const stair of stairs) {
      const origin = base(stair);
      for (const tread of stairLayout(stair).treads) {
        if (pointInPolygon(point, tread.polygon)) {
          const y = origin + tread.top;
          if (highest === undefined || y > highest) highest = y;
        }
      }
    }
  };
  scan(level.stairs ?? [], () => level.elevation);
  scan(flightsBelow, (stair) => level.elevation - stair.rise);
  return highest;
}

/** Stop under low sloping ceilings and at falls around stairs, then lift over a small, unobstructed threshold or stair tread; keep mesh collisions for walls and doors. */
export function prepareWalkStep(
  camera: UniversalCamera,
  level: Level,
  movement: Vector3,
  site?: ProjectSite,
  /** Flights of the level below climbing into this one (`stairsDown`): walked down. */
  flightsBelow: Stair[] = [],
) {
  camera.applyGravity = true;
  if (movement.lengthSquared() < 0.0000001) return;
  const from: [number, number] = [camera.position.x, camera.position.z];
  const eye = walkEyeHeight(camera);
  const feetY = camera.position.y - eye;
  const feet = feetY - groundElevationAt(level, site, from);
  const [dx, dz] = stairStep(
    level,
    from,
    headroomStep(
      level,
      site,
      from,
      leadIntoFlight(from, [movement.x, movement.z], flightsBelow),
      eye,
      feet,
      flightsBelow,
    ),
    feet,
    flightsBelow,
  );
  movement.x = dx;
  movement.z = dz;
  if (movement.lengthSquared() < 0.0000001) return;
  const stepLen = Math.hypot(movement.x, movement.z);
  const direction = movement.clone();
  direction.y = 0;
  direction.normalize();
  // Assist climbing stair treads (especially tight quarter-turn winders where two risers
  // sit within the ellipsoid radius and snag raw ellipsoid sliding).
  if ((level.stairs?.length ?? 0) > 0 || flightsBelow.length > 0) {
    const reach = VISITOR_RADIUS + stepLen;
    const samples: [number, number][] = [
      from,
      [from[0] + movement.x, from[1] + movement.z],
      [from[0] + direction.x * reach, from[1] + direction.z * reach],
    ];
    let climbTop: number | undefined;
    for (const sample of samples) {
      const top = stairTreadTopAt(level, sample, flightsBelow);
      if (top === undefined) continue;
      const rise = top - feetY;
      if (rise > 0.001 && rise <= STEP_UP && (climbTop === undefined || top > climbTop))
        climbTop = top;
    }
    if (climbTop !== undefined) {
      const ray = new Ray(
        new Vector3(camera.position.x, feetY + 0.85, camera.position.z),
        direction,
        reach,
      );
      const obstruction = camera
        .getScene()
        .pickWithRay(
          ray,
          (mesh) => mesh.checkCollisions && mesh.isEnabled() && mesh.metadata?.kind !== 'stair',
        );
      if (!obstruction?.hit) {
        camera.position.y = Math.max(camera.position.y, climbTop + eye + 0.008);
        camera.applyGravity = false;
        return;
      }
    }
  }
  const lookAhead = VISITOR_RADIUS + 0.2;
  const point: [number, number] = [
    camera.position.x + direction.x * lookAhead,
    camera.position.z + direction.z * lookAhead,
  ];
  const targetRoom = level.rooms.find((room) => pointInPolygon(point, room.polygon));
  if (!targetRoom) return;
  // The step is measured from the ground the visitor actually stands on: the lawn
  // outside is lower than the floor, and that rise is the one to climb.
  const currentFloor = groundElevationAt(level, site, [camera.position.x, camera.position.z]);
  const nextFloor = level.elevation + (targetRoom.floorOffset ?? 0);
  const rise = nextFloor - currentFloor;
  if (rise < 0.001 || rise > 0.2) return;
  const ray = new Ray(
    new Vector3(camera.position.x, currentFloor + 0.8, camera.position.z),
    direction,
    lookAhead,
  );
  const obstruction = camera
    .getScene()
    .pickWithRay(ray, (mesh) => mesh.checkCollisions && mesh.isEnabled());
  if (obstruction?.hit) return;
  camera.position.y = Math.max(camera.position.y, nextFloor + eye + 0.008);
  camera.applyGravity = false;
}

export function createWalkCamera(scene: Scene, level: Level) {
  const camera = new UniversalCamera(
    'walk',
    new Vector3(
      level.spawn.position[0],
      floorElevationAt(level, level.spawn.position) + EYE_HEIGHT,
      level.spawn.position[1],
    ),
    scene,
  );
  camera.rotation.y = cameraYaw(level.spawn.yaw, scene.useRightHandedSystem);
  camera.minZ = 0.04;
  camera.maxZ = 300;
  camera.fov = WALK_FOV;
  camera.checkCollisions = true;
  camera.applyGravity = true;
  camera.needMoveForGravity = true;
  camera.ellipsoid.set(VISITOR_RADIUS, ELLIPSOID_HALF_HEIGHT, VISITOR_RADIUS);
  // FreeCamera already subtracts ellipsoid.y before applying this offset.
  // Center = eye - halfHeight + offset; its bottom must coincide with the floor.
  camera.ellipsoidOffset.set(0, 2 * ELLIPSOID_HALF_HEIGHT - EYE_HEIGHT, 0);
  camera.inertia = 0;
  applyLookSensitivity(camera, 1);
  camera.inputs.removeByType('FreeCameraKeyboardMoveInput');
  // Babylon's touch input walks with one finger: here a finger looks, as the mouse does.
  camera.inputs.removeByType('FreeCameraTouchInput');
  (camera.inputs.attached.mouse as FreeCameraMouseInput).touchEnabled = true;
  return camera;
}

export function withLevelPhoto<T>(camera: UniversalCamera, capture: () => T): T {
  const rotation = camera.rotation.clone(),
    fov = camera.fov;
  try {
    camera.rotation.set(0, rotation.y, 0);
    camera.fov = (50 * Math.PI) / 180;
    return capture();
  } finally {
    camera.rotation.copyFrom(rotation);
    camera.fov = fov;
    camera.getViewMatrix(true);
    camera.getProjectionMatrix(true);
  }
}
