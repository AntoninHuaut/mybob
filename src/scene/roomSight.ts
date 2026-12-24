import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Frustum } from '@babylonjs/core/Maths/math.frustum';
import type { Plane } from '@babylonjs/core/Maths/math.plane';
import { Matrix, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { ceilingHeightAt } from '../model/ceiling';
import { bounds } from '../model/geometry';
import { OUTSIDE_ZONE, WALL_ZONE, zoneAt } from '../model/roomZones';
import { sightZones, zonesUnder, type SightLink, type SightZones } from '../model/sightZones';
import type { Level } from '../model/types';

/** A part of the image, from -1 to 1 on both axes. */
type View = [left: number, bottom: number, right: number, top: number];
const WHOLE: View = [-1, -1, 1, 1];
/** A temporal effect shifts each image by less than a pixel. */
const SPILL = 0.01;
/** How far a mesh may pass the floor or the ceiling and still belong to its storey. */
const TOUCH = 0.05;
/** Meshes a room's walls can hide; anything else outside the built level is always drawn. */
const ROOM_KINDS = new Set(['furniture', 'furniture-contact']);

/** Where the opening stands in the image; nothing when it is behind the eye. */
function linkView({ corners, bottom, top }: SightLink, transform: Matrix): View | undefined {
  const view: View = [Infinity, Infinity, -Infinity, -Infinity];
  let behind = 0;
  for (const [x, z] of corners)
    for (const y of [bottom, top]) {
      const point = Vector4.TransformCoordinates(new Vector3(x, y, z), transform);
      if (point.w <= 1e-4) {
        behind++;
        continue;
      }
      const [u, v] = [point.x / point.w, point.y / point.w];
      view[0] = Math.min(view[0], u - SPILL);
      view[1] = Math.min(view[1], v - SPILL);
      view[2] = Math.max(view[2], u + SPILL);
      view[3] = Math.max(view[3], v + SPILL);
    }
  if (behind === corners.length * 2) return undefined;
  return behind ? WHOLE : view;
}

/** So close, the camera's near plane may cross a leaf that shuts on the visitor. */
const BESIDE = 0.3;
const isBeside = ({ corners }: SightLink, { x, z }: Vector3) => {
  const { minX, maxX, minZ, maxZ } = bounds(corners);
  return x > minX - BESIDE && x < maxX + BESIDE && z > minZ - BESIDE && z < maxZ + BESIDE;
};

const overlap = (a: View, b: View): View | undefined => {
  const both: View = [
    Math.max(a[0], b[0]),
    Math.max(a[1], b[1]),
    Math.min(a[2], b[2]),
    Math.min(a[3], b[3]),
  ];
  return both[0] < both[2] && both[1] < both[3] ? both : undefined;
};
const union = (a: View, b: View): View => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
];
const covers = (a: View, b: View) => a[0] <= b[0] && a[1] <= b[1] && a[2] >= b[2] && a[3] >= b[3];

/** The volume seen through a part of the image, as Babylon's frustum tests expect it. */
function viewPlanes([left, bottom, right, top]: View, transform: Matrix): Plane[] {
  const [sx, sy] = [2 / (right - left), 2 / (top - bottom)];
  const zoom = Matrix.FromValues(
    ...[sx, 0, 0, 0],
    ...[0, sy, 0, 0],
    ...[0, 0, 1, 0],
    ...[(-sx * (left + right)) / 2, (-sy * (bottom + top)) / 2, 0, 1],
  );
  return Frustum.GetPlanes(transform.multiply(zoom));
}

/** The part of the image each space is seen through, from the one the eye stands in. */
export function seenViews(
  links: readonly SightLink[],
  eyeZone: number,
  transform: Matrix,
  isShut: (link: SightLink) => boolean,
): Map<number, View> {
  const seen = new Map<number, View>([[eyeZone, WHOLE]]);
  const views = links
    .filter((link) => !(link.closable && isShut(link)))
    .flatMap((link) => {
      const view = linkView(link, transform);
      return view ? [{ zones: link.zones, view }] : [];
    });
  const queue = [eyeZone];
  for (let zone = queue.pop(); zone !== undefined; zone = queue.pop())
    for (const { zones, view } of views) {
      if (!zones.includes(zone)) continue;
      const beyond = zones[zones[0] === zone ? 1 : 0];
      const through = overlap(seen.get(zone)!, view);
      const known = seen.get(beyond);
      if (!through || (known && covers(known, through))) continue;
      seen.set(beyond, known ? union(known, through) : through);
      queue.push(beyond);
    }
  return seen;
}

interface Placed {
  /** Its world matrix's version, when its spaces were read. */
  version: number;
  /** Nothing when no wall can hide it. */
  zones?: number[];
}

export interface SightHost {
  level: Level;
  /** Holds the walls, floors and openings of the level. */
  root: TransformNode;
  isShut(openingId: string): boolean;
  /** A view under preparation links the shaders of the whole house. */
  preparing: boolean;
}

/**
 * Leaves out of the visit's image what its walls and shut doors hide. Only the camera's own
 * list is cut: shadows and mirrors keep the whole house.
 */
export class RoomSight {
  private level?: Level;
  private readonly plans = new WeakMap<Level, SightZones>();
  private placed = new WeakMap<AbstractMesh, Placed>();
  /** Drawn with its shaders: a door that opens must not wait for what stands behind it. */
  private readonly linked = new WeakSet<AbstractMesh>();
  private checked = 0;
  private readonly list: { data: AbstractMesh[]; length: number } = { data: [], length: 0 };

  /** `host` gives the visit's level, or nothing where the whole scene must be drawn. */
  constructor(
    private readonly scene: Scene,
    host: () => SightHost | undefined,
  ) {
    const all = scene.getActiveMeshCandidates.bind(scene);
    scene.getActiveMeshCandidates = () => {
      const shown = host();
      const camera = scene.activeCamera;
      return shown && camera ? this.cut(shown, camera, all()) : all();
    };
  }

  private planOf(level: Level): SightZones {
    if (level !== this.level) this.placed = new WeakMap();
    this.level = level;
    let plan = this.plans.get(level);
    if (!plan) this.plans.set(level, (plan = sightZones(level)));
    return plan;
  }

  private cut(host: SightHost, camera: Camera, all: ReturnType<Scene['getActiveMeshCandidates']>) {
    const { level } = host;
    const plan = this.planOf(level);
    const { zones, links } = plan;
    if (host.preparing) return all;
    const eye = camera.globalPosition;
    const eyeZone = zoneAt(zones, [eye.x, eye.z]);
    const [floor] = storey(level);
    // In a doorway every wall is seen edge on, and on the stairs the eye leaves the storey.
    const top = level.elevation + ceilingHeightAt(level, [eye.x, eye.z]);
    if (eyeZone === WALL_ZONE || eye.y < floor || eye.y > top) return all;
    const transform = this.scene.getTransformMatrix();
    const seen = seenViews(
      links,
      eyeZone,
      transform,
      (link) => host.isShut(link.id) && !isBeside(link, eye),
    );
    const whole = this.scene.frustumPlanes;
    const planes = new Map<number, Plane[]>();
    for (const [zone, view] of seen)
      planes.set(zone, view === WHOLE ? whole : viewPlanes(view, transform));
    const hidden: AbstractMesh[] = [];
    let length = 0;
    for (let i = 0; i < all.length; i++) {
      const mesh = all.data[i];
      const spaces = this.spacesOf(mesh, host, plan);
      const unseen =
        spaces &&
        !spaces.some((zone) => {
          const volume = planes.get(zone);
          // Babylon tests the whole view itself.
          return volume && (volume === whole || mesh.isInFrustum(volume));
        });
      if (unseen && this.canLeaveOut(mesh)) hidden.push(mesh);
      else this.list.data[length++] = mesh;
    }
    // One per image: an effect that comes or goes changes the shaders of the whole house.
    const next = hidden[this.checked++ % hidden.length];
    if (next?.isEnabled() && !next.isReady(true)) this.linked.delete(next);
    this.list.data.length = this.list.length = length;
    return this.list;
  }

  private canLeaveOut(mesh: AbstractMesh): boolean {
    if (this.linked.has(mesh) || !mesh.isInFrustum(this.scene.frustumPlanes)) return true;
    if (mesh.isEnabled() && mesh.isReady(true)) this.linked.add(mesh);
    return false;
  }

  private spacesOf(mesh: AbstractMesh, host: SightHost, plan: SightZones): number[] | undefined {
    const version = mesh.computeWorldMatrix().updateFlag;
    const known = this.placed.get(mesh);
    if (known?.version === version) return known.zones;
    const zones = readSpaces(mesh, host, plan);
    this.placed.set(mesh, { version, zones });
    return zones;
  }
}

/** The spaces a mesh is seen from; nothing when no wall can hide it. */
function readSpaces(
  mesh: AbstractMesh,
  { level, root }: SightHost,
  { zones }: SightZones,
): number[] | undefined {
  if (mesh.renderingGroupId || mesh.alwaysSelectAsActiveMesh) return undefined;
  const loose = ROOM_KINDS.has(mesh.metadata?.kind);
  if (!loose && !mesh.isDescendantOf(root)) return undefined;
  const { minimumWorld: min, maximumWorld: max } = mesh.getBoundingInfo().boundingBox;
  const [floor, ceiling] = storey(level);
  // Through a stairwell, the eye sees over and under the walls.
  if (min.y < floor - TOUCH || max.y > ceiling + TOUCH) return undefined;
  // A frame deep inside its wall is seen from both sides of it.
  const reach = loose ? 0 : Math.max(0, ...level.walls.map((wall) => wall.thickness));
  const found = zonesUnder(zones, [min.x - reach, min.z - reach], [max.x + reach, max.z + reach]);
  return found.size && !found.has(OUTSIDE_ZONE) ? [...found] : undefined;
}

const storey = ({ elevation, ceilingHeight, rooms }: Level): [number, number] => [
  elevation + Math.min(0, ...rooms.map((room) => room.floorOffset ?? 0)),
  elevation + ceilingHeight,
];
