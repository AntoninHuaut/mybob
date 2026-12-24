import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import type { PickingInfo } from '@babylonjs/core/Collisions/pickingInfo';
import type { Scene } from '@babylonjs/core/scene';
import type { Level, ProjectSite, Stair } from '../model/types';
import { groundElevationAt, pointInPolygon } from '../model/geometry';
import { stairFootprint } from '../model/stairGeometry';
import type { StairDirection } from '../model/stairs';
import { onFlight } from '../model/visitor';
import { poseDoor, type DoorInstance } from './buildHouse';
import { poseGate, type GateInstance } from './buildExterior';
import { poseShutter, type ShutterInstance } from './rollerShutters';
import { aimedPost } from './plateAim';
import { isVisitArea } from './navigation';
import { prepareWalkStep, walkDisplacement } from './walkCamera';

/** How far E or a click reaches in the visit: a door or a stair ahead. */
export const WALK_REACH = 2.4;

/** Travels per second: a motor takes two seconds, a door less than half of one. */
const SHUTTER_SPEED = 0.5;

export interface MoveAxes {
  forward: number;
  side: number;
  fast: boolean;
}

/** Held movement keys: ZQSD, WASD and arrows; Shift goes faster. Or the touch stick's tilt. */
export class HeldKeys {
  private readonly codes = new Set<string>();
  /** Undefined at rest. Its thumb releases it, never `clear`: it needs no keyboard focus. */
  stick?: { forward: number; side: number };

  press(code: string) {
    this.codes.add(code);
  }
  release(code: string) {
    this.codes.delete(code);
  }
  clear() {
    this.codes.clear();
  }
  get any() {
    return this.codes.size > 0 || this.stick !== undefined;
  }
  axes(): MoveAxes {
    if (this.stick && !this.codes.size) return { ...this.stick, fast: false };
    const held = (...codes: string[]) => codes.some((code) => this.codes.has(code));
    return {
      forward: Number(held('KeyW', 'KeyZ', 'ArrowUp')) - Number(held('KeyS', 'ArrowDown')),
      side: Number(held('KeyD', 'ArrowRight')) - Number(held('KeyA', 'KeyQ', 'ArrowLeft')),
      fast: held('ShiftLeft', 'ShiftRight'),
    };
  }
}

const swinging = (swing: { progress: number; target: number }) =>
  Math.abs(swing.progress - swing.target) > 0.001;

/** True while a door, a gate or a shutter has not reached its target yet. */
export function anySwinging(
  doors: DoorInstance[] = [],
  gates: GateInstance[] = [],
  shutters: ShutterInstance[] = [],
) {
  return doors.some(swinging) || gates.some(swinging) || shutters.some(swinging);
}

/** Moves each door, gate and shutter towards its target; true when one moved. */
export function stepSwings(
  dt: number,
  doors: DoorInstance[],
  gates: GateInstance[] = [],
  shutters: ShutterInstance[] = [],
) {
  const advance = (swing: { progress: number; target: number }, speed = 2.5) => {
    swing.progress +=
      Math.sign(swing.target - swing.progress) *
      Math.min(Math.abs(swing.target - swing.progress), dt * speed);
  };
  let moved = false;
  for (const door of doors.filter(swinging)) {
    advance(door);
    poseDoor(door);
    moved = true;
  }
  for (const gate of gates.filter(swinging)) {
    advance(gate);
    poseGate(gate);
    moved = true;
  }
  for (const shutter of shutters.filter(swinging)) {
    advance(shutter, SHUTTER_SPEED);
    poseShutter(shutter);
    moved = true;
  }
  return moved;
}

/**
 * The visit may leave the house onto the parcel, but never the modelled ground: outside
 * the parcel, under the floor, or above the ceiling — except on a flight, which climbs
 * past it.
 */
export function outsideVisit(
  level: Level,
  site: ProjectSite | undefined,
  p: Vector3,
  flightsBelow: Stair[] = [],
) {
  // Over a flight from below, its treads go down to the floor it climbs from.
  const descent = flightsBelow.find((stair) => pointInPolygon([p.x, p.z], stairFootprint(stair)));
  return (
    !isVisitArea(level, site, [p.x, p.z]) ||
    p.y < groundElevationAt(level, site, [p.x, p.z]) - (descent?.rise ?? 0) + 0.7 ||
    (p.y > level.elevation + level.ceilingHeight + 1 && !onFlight(level, [p.x, p.z]))
  );
}

/**
 * Gravity tests the visitor against every nearby triangle, each image. Once an image with
 * gravity has left them in place, it rests until they or their surroundings move.
 */
export class WalkRest {
  private last: number[] = [];

  /** A door, the furniture or the level changed: what holds the visitor is tested again. */
  forget() {
    this.last = [];
  }

  /** Before Babylon moves the camera. */
  step(walk: UniversalCamera) {
    const { position, ellipsoidOffset, cameraDirection } = walk;
    const now = [position.x, position.y, position.z, ellipsoidOffset.y];
    const still = now.every((value, index) => value === this.last[index]);
    this.last = now;
    walk.needMoveForGravity = !still || cameraDirection.lengthSquared() > 0;
  }
}

/** One frame of walking: no axes means standing still, which still lets gravity act. */
export function stepWalk(
  walk: UniversalCamera,
  level: Level,
  site: ProjectSite | undefined,
  axes: MoveAxes | undefined,
  speed: number,
  dt: number,
  flightsBelow: Stair[] = [],
) {
  const movement = axes
    ? walkDisplacement(walk, axes.forward, axes.side, speed, dt, axes.fast)
    : Vector3.Zero();
  prepareWalkStep(walk, level, movement, site, flightsBelow);
  walk.cameraDirection.addInPlace(movement);
}

export function editableFurnitureId(hit: PickingInfo | null | undefined) {
  const metadata = hit?.pickedMesh?.metadata;
  return metadata?.kind === 'furniture' && typeof metadata.id === 'string' && metadata.id
    ? (metadata.id as string)
    : undefined;
}

/**
 * What the visitor looks at, picked again only when the camera, a door or the scene
 * changed: a still visit reuses its last hit instead of casting a ray every frame.
 */
export class WalkAim {
  private hit?: PickingInfo | null;
  private dirty = true;

  invalidate() {
    this.dirty = true;
  }
  forget() {
    this.hit = undefined;
    this.dirty = true;
  }
  update(scene: Scene, camera: UniversalCamera, changed: boolean) {
    if (changed || this.dirty) {
      this.hit = scene.pickWithRay(camera.getForwardRay(3));
      this.dirty = false;
    }
    const hit = this.hit;
    const within = (kind: string) =>
      hit?.pickedMesh?.metadata?.kind === kind && hit.distance <= WALK_REACH;
    return {
      nearDoor:
        within('door') ||
        (typeof hit?.pickedMesh?.metadata?.toggle === 'function' && hit.distance <= WALK_REACH),
      nearStair: within('stair')
        ? (hit!.pickedMesh!.metadata.direction as StairDirection)
        : undefined,
      post: hit && hit.distance <= WALK_REACH ? aimedPost(hit) : undefined,
      furnitureId: editableFurnitureId(hit),
    };
  }
}
