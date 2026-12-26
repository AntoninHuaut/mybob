import { outdoorCeilingAt } from './overhang';
import { RoomLights, type RoomLight } from './roomLights';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { triangulateRings } from './triangulate';
import type {
  HouseProject,
  Level,
  Opening,
  Point2,
  RoomFloorFinish,
  Stair,
  Wall,
} from '../model/types';
import {
  alongWall,
  facingInside,
  floorElevationAt,
  pointInPolygon,
  pointSegmentDistance,
  polygonInsidePolygon,
  wallFloorSpan,
  wallJunctionSpan,
  wallLength,
  wallSections,
} from '../model/geometry';
import {
  flueCeilingVoids,
  flueFloorVoids,
  flueRoofMinHeight,
  flueSquare,
  fluesThrough,
} from '../model/flue';
import { recessedDormerEaveWalls } from '../model/roofDormer';
import type { Materials } from './materials';
import { buildWallPaint, type WallPiece } from './wallPaint';
import {
  beveledBox,
  beveledBoxFacets,
  boxBevel,
  carryEnds,
  facetsData,
  prismFacets,
  slopedPrismFacets,
} from './beveledBox';
import { stairLayout } from '../model/stairGeometry';
import { squareFootprint, stairRailing, stairwellGuard } from '../model/stairRailing';
import { guardMesh, stairBoard, stairFrame } from './stairFrame';
import { levelAbove, levelBelow, stairsDown } from '../model/stairs';
import {
  ceilingHeightAt,
  ceilingProfile,
  ceilingSteps,
  ceilingTriangles,
  type CeilingWells,
  roofWindowWells,
} from '../model/ceiling';

/**
 * Chamfer of a wall edge. A real plastered arris is two millimetres, but two
 * millimetres is under a pixel at 720p: four is the smallest that still catches a
 * highlight, and it is what stops the corner reading as a razor cut.
 */
export const WALL_BEVEL = 0.004;

/**
 * Whether another wall goes straight on from this end, whole, as thick and as high: one wall to the
 * eye. Where a façade goes on into a partition, the cutaway shows that end square, without chamfer.
 */
export function continuesAt(wall: Wall, end: 'start' | 'end', level: Level): boolean {
  const height = (other: Wall) => other.height ?? level.ceilingHeight;
  const near = (a: Point2, b: Point2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3;
  const direction = ({ start, end }: Wall) => Math.atan2(end[1] - start[1], end[0] - start[0]);
  return level.walls.some(
    (other) =>
      other.id !== wall.id &&
      other.thickness === wall.thickness &&
      height(other) === height(wall) &&
      Math.abs(Math.sin(direction(other) - direction(wall))) < 1e-3 &&
      ((near(other.start, wall[end]) && !(other.openings ?? []).some((o) => o.offset < 1e-3)) ||
        (near(other.end, wall[end]) &&
          !(other.openings ?? []).some((o) => o.offset + o.width > wallLength(other) - 1e-3))),
  );
}

/**
 * How far a wall piece is carried on past one of its ends to close the groove its chamfer would
 * draw across a flat wall: over the chamfer of a taller piece beside it, nowhere for an equal one.
 * `undefined` when nothing covers that end, which then keeps its chamfer.
 */
export function joinedEnd(
  piece: WallPiece,
  end: 'start' | 'end',
  pieces: readonly WallPiece[],
  thickness: number,
): number | undefined {
  const [at, facing, top] =
    end === 'start' ? (['end', 'to', piece.from] as const) : (['start', 'from', piece.to] as const);
  const beside = pieces.find(
    (other) =>
      other !== piece &&
      Math.abs(other[at] - piece[end]) < 1e-4 &&
      other.bottom <= piece.bottom + 1e-4 &&
      other[facing] >= top - 1e-4,
  );
  if (!beside) return undefined;
  const equal =
    Math.abs(beside.bottom - piece.bottom) < 1e-4 && Math.abs(beside[facing] - top) < 1e-4;
  // A piece under a slope has no chamfer to cover.
  if (equal || beside.from !== beside.to) return 0;
  return boxBevel(beside.end - beside.start, beside.from - beside.bottom, thickness, WALL_BEVEL);
}

/**
 * The step under a door to a lower floor stops this far under the upper floor: the
 * finished floor runs under the walls, and a step top at the same height fought with it.
 */
export const THRESHOLD_SINK = 0.006;

/** Fixture light defaults; the visit mode boosts them without touching the geometry. */
const FLUE_PIPE_COLOR = '#2b2d2f';
export const FIXTURE_LIGHT_INTENSITY = 0.32;

/** Panel count of a garage curtain; the roll animation uses one leaf per panel. */
export const GARAGE_PANELS = 4;
const GARAGE_JOINT = 0.003;
/** Track radius of the quarter-turn the curtain follows at the lintel. */
export const GARAGE_TRACK_RADIUS = 0.12;

export const PLAN_PAPER_FLOOR = '#f7f6f2';
export const PLAN_GARAGE_FLOOR = '#eceee9';
export const PLAN_FLOOR_FINISH_BLEND = 0.38;

/** Clean drafting-paper floor tone in Plan; custom room finishes show as a softened tint. */
export function planFloorColor(finish?: RoomFloorFinish, garage = false): Color3 {
  const base = Color3.FromHexString(garage ? PLAN_GARAGE_FLOOR : PLAN_PAPER_FLOOR);
  if (!finish) return base;
  return Color3.Lerp(base, Color3.FromHexString(finish.color), PLAN_FLOOR_FINISH_BLEND);
}

export interface DoorInstance {
  id: string;
  exterior: boolean;
  pivot: TransformNode;
  /** Second jamb of a two-leaf door; the primary pivot stays the first jamb. */
  pivotB?: TransformNode;
  leaf: Mesh;
  leaves: Mesh[];
  opening: Opening;
  baseElevation: number;
  center: Vector3;
  open: boolean;
  progress: number;
  target: number;
  /** Local z direction the garage curtain folds into: the room side of the wall. */
  fold: 1 | -1;
}
export interface HouseScene {
  root: TransformNode;
  ceiling: Mesh;
  fixtures: Mesh[];
  doors: DoorInstance[];
  roomLights: RoomLight[];
  highlights: Map<string, Mesh>;
  /**
   * The flight of the level below, seen and taken from this level's floor void. Only the
   * visit shows it: Vue 3D already stacks the level below, with its own flight.
   */
  stairsDown: Mesh[];
  /** Room paint over the walls (`buildWallPaint`); rebuilt alone when a colour changes. */
  paint: Mesh[];
  /** Each wall's local frame and solid pieces, kept so the paint can be rebuilt. */
  wallNodes: Map<string, TransformNode>;
  wallPieces: Map<string, WallPiece[]>;
  /** Switches room floors between architectural drafting paper in Plan and 3D PBR materials. */
  setPlanStyle: (enabled: boolean) => void;
}

/**
 * Boxes come with 0..1 UVs on every face, so a 4 m wall and a 0.5 m skirting
 * would show the same relief stretched differently. Rewrite them in metres: the
 * normal and roughness maps then keep one grain size across the whole house.
 * The face is picked from the normal, so the vertex order does not matter.
 */
export function worldScaleUvs(mesh: Mesh, tile = 1) {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  const normals = mesh.getVerticesData(VertexBuffer.NormalKind);
  if (!positions || !normals) return;
  const count = positions.length / 3;
  const uvs = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    const nx = Math.abs(normals[i * 3]);
    const ny = Math.abs(normals[i * 3 + 1]);
    const nz = Math.abs(normals[i * 3 + 2]);
    let u: number;
    let v: number;
    if (nx >= ny && nx >= nz) {
      u = z;
      v = y;
    } else if (ny >= nx && ny >= nz) {
      u = x;
      v = z;
    } else {
      u = x;
      v = y;
    }
    uvs[i * 2] = u / tile;
    uvs[i * 2 + 1] = v / tile;
  }
  mesh.setVerticesData(VertexBuffer.UVKind, uvs);
}

export function polygonMesh(
  name: string,
  points: Point2[],
  y: number,
  scene: Scene,
  holes: Point2[][] = [],
  facing: 1 | -1 = 1,
  uvTile: [number, number] = [4.8, 3.2],
): Mesh {
  const allPoints = [...points];
  for (const hole of holes) allPoints.push(...hole);
  const positions = allPoints.flatMap(([x, z]) => [x, y, z]);
  const indices = triangulateRings([points, ...holes]);
  // Match Babylon's native ground winding; Mesh.sideOrientation handles handedness.
  // `facing` picks the lit side: floors and ground face up, the ceiling faces down
  // into the room. The winding has to follow, otherwise the geometry buffer hands
  // SSAO a normal pointing into the slab and the whole ceiling reads as occluded.
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  if (normals[1] * facing < 0)
    for (let i = 0; i < indices.length; i += 3)
      [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = allPoints.flatMap(() => [0, facing, 0]);
  data.uvs = allPoints.flatMap(([x, z]) => [x / uvTile[0], z / uvTile[1]]);
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  return mesh;
}

/**
 * The ceiling of a level with sloping parts: flat where the flat ceiling is the
 * lowest, following each slope elsewhere, with the vertical step beside each dormer
 * gap. Facing into the room, with plaster UVs in metres in the plane of each facet.
 */
export function slopedCeilingMesh(
  level: Level,
  scene: Scene,
  holes: Point2[][] = [],
  wells: CeilingWells = { cutouts: [], surfaces: [], reveals: [] },
): Mesh {
  const facets = ceilingTriangles(level, level.outline, holes, wells.cutouts).map((points) => {
    const [a, b, c] = points;
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n: [number, number, number] = [
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0],
    ];
    const length = Math.hypot(...n) || 1;
    n = n.map((v) => v / length) as [number, number, number];
    // Facing down into the room.
    if (n[1] > 0) n = [-n[0], -n[1], -n[2]];
    return { points, normal: n };
  });
  const mesh = new Mesh('ceiling', scene);
  facetsData([...facets, ...ceilingSteps(level), ...wells.reveals]).applyToMesh(mesh);
  return mesh;
}

/** A convex plan polygon raised from `bottom` to `top`: a tread, rectangular or winder. */
export function prism(
  name: string,
  polygon: Point2[],
  bottom: number,
  top: number,
  scene: Scene,
): Mesh {
  const mesh = new Mesh(name, scene);
  facetsData(prismFacets(polygon, bottom, top)).applyToMesh(mesh);
  return mesh;
}

interface DoorwayRecess {
  edge: number;
  t0: number;
  t1: number;
  out: Point2;
  thickness: number;
}

/** Distance along ray `(origin, dir)` to the nearest edge of `polygon`, or `Infinity`. */
function rayDistanceToPolygon(origin: Point2, dir: Point2, polygon: Point2[]): number {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    const denom = dir[0] * ez - dir[1] * ex;
    if (Math.abs(denom) < 1e-9) continue;
    const rx = a[0] - origin[0];
    const rz = a[1] - origin[1];
    const t = (rx * ez - rz * ex) / denom;
    const u = (rx * dir[1] - rz * dir[0]) / denom;
    if (t > 1e-4 && u >= -1e-6 && u <= 1 + 1e-6 && t < best) best = t;
  }
  return best;
}

/**
 * The doorways (full-height openings) a room's own floor runs through: a garage's exterior
 * ones, the whole wall deep, and, for a finished room on the level floor, every doorway, up to
 * the wall axis between two rooms.
 */
function doorwayRecesses(room: Level['rooms'][number], level: Level): DoorwayRecess[] {
  const finished = !!room.floorFinish && (room.floorOffset ?? 0) === 0;
  if (room.kind !== 'garage' && !finished) return [];
  const recesses: DoorwayRecess[] = [];
  for (const wall of level.walls) {
    const len = wallLength(wall);
    if (len < 1e-6) continue;
    const ux = (wall.end[0] - wall.start[0]) / len;
    const uz = (wall.end[1] - wall.start[1]) / len;
    const nx = -uz;
    const nz = ux;
    for (const o of wall.openings ?? []) {
      if ((o.sill ?? 0) !== 0) continue;
      const mid = o.offset + o.width / 2;
      const probe = wall.thickness / 2 + 0.02;
      const posRoom = level.rooms.find((r) =>
        pointInPolygon(alongWall(wall, mid, probe), r.polygon),
      );
      const negRoom = level.rooms.find((r) =>
        pointInPolygon(alongWall(wall, mid, -probe), r.polygon),
      );
      const inSign = posRoom?.id === room.id ? 1 : negRoom?.id === room.id ? -1 : 0;
      if (!inSign) continue;
      const interior = !!(inSign === 1 ? negRoom : posRoom);
      if (interior && !finished) continue;
      const depth = interior ? wall.thickness / 2 : wall.thickness;
      const out: Point2 = [-inSign * nx, -inSign * nz];
      const p0 = alongWall(wall, o.offset, (inSign * wall.thickness) / 2);
      const p1 = alongWall(wall, o.offset + o.width, (inSign * wall.thickness) / 2);
      for (let i = 0; i < room.polygon.length; i++) {
        const a = room.polygon[i];
        const b = room.polygon[(i + 1) % room.polygon.length];
        const eLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (eLen < 1e-6) continue;
        if (pointSegmentDistance(p0, a, b) > 0.03 || pointSegmentDistance(p1, a, b) > 0.03)
          continue;
        const proj = (p: Point2) =>
          ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (eLen * eLen);
        const margin = Math.min(0.002 / eLen, 0.01);
        const raw0 = proj(p0);
        const raw1 = proj(p1);
        const t0 = Math.max(margin, Math.min(raw0, raw1));
        const t1 = Math.min(1 - margin, Math.max(raw0, raw1));
        if (t1 - t0 > 1e-4) {
          const i0: Point2 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0];
          const i1: Point2 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
          const maxOut = Math.min(
            depth,
            rayDistanceToPolygon(i0, out, level.outline),
            rayDistanceToPolygon(i1, out, level.outline),
          );
          if (maxOut > 0.01) {
            recesses.push({ edge: i, t0, t1, out, thickness: maxOut });
          }
          break;
        }
      }
    }
  }
  return recesses;
}

/** Extends a room's polygon through its doorways so its own floor runs under the doors. */
function extendThroughDoorways(
  polygon: Point2[],
  recesses: DoorwayRecess[],
  inset: number,
): Point2[] {
  if (!recesses.length) return polygon;
  const result: Point2[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    result.push(a);
    const onEdge = recesses.filter((r) => r.edge === i).sort((x, y) => x.t0 - y.t0);
    for (const r of onEdge) {
      const depth = Math.max(0.01, r.thickness - inset);
      const i0: Point2 = [a[0] + (b[0] - a[0]) * r.t0, a[1] + (b[1] - a[1]) * r.t0];
      const i1: Point2 = [a[0] + (b[0] - a[0]) * r.t1, a[1] + (b[1] - a[1]) * r.t1];
      result.push(
        i0,
        [i0[0] + r.out[0] * depth, i0[1] + r.out[1] * depth],
        [i1[0] + r.out[0] * depth, i1[1] + r.out[1] * depth],
        i1,
      );
    }
  }
  return result;
}

/** Floors adjacent to either face determine a wall's bottom and opening datum. */
/**
 * Half-section of a stove pipe centred on its height: a collar at each 1 m socket and a
 * rosette under the ceiling, in one lathe so the details cost no extra draw call.
 */
export function fluePipeProfile(radius: number, height: number, ceiling: number): Vector3[] {
  const points: [number, number][] = [[radius, 0]];
  const ring = (from: number, to: number, width: number) =>
    points.push([radius, from], [radius + width, from], [radius + width, to], [radius, to]);
  for (let at = 1; at < ceiling - 0.15; at += 1) ring(at, at + 0.05, 0.004);
  if (ceiling <= height) ring(ceiling - 0.012, ceiling, 0.06);
  points.push([radius, height]);
  return points.map(([x, y]) => new Vector3(x, y - height / 2, 0));
}

/** One draw for the small parts of a leaf: they share a material and ride the same hinge. */
function mergeLeafParts(parts: Mesh[], hinge: TransformNode): Mesh {
  const { name, checkCollisions } = parts[0];
  // Merged in the hinge's own space, whatever its pose.
  for (const part of parts) part.parent = null;
  const merged = Mesh.MergeMeshes(parts, true, true)!;
  merged.name = name;
  merged.parent = hinge;
  merged.checkCollisions = checkCollisions;
  merged.receiveShadows = true;
  return merged;
}

interface HouseOptions {
  /** The house around the level: stairwells, roof windows, flues and the flights landing here. */
  project?: HouseProject;
  shadow?: ShadowGenerator;
  /** False for a level shown only stacked (Vue 3D and its maison fermée state): no fixtures, no lights. */
  fixtureLights?: boolean;
}

export function buildHouse(
  level: Level,
  scene: Scene,
  materials: Materials,
  { project, shadow, fixtureLights = true }: HouseOptions = {},
): HouseScene {
  // The level above owns the stairwell opening: it also pierces this ceiling.
  const ceilingVoids = (project && levelAbove(project, level)?.floorVoids) ?? [];
  const wells = project && roofWindowWells(project, level);
  const flightsBelow = project ? stairsDown(project, level) : [];
  const root = new TransformNode(`level:${level.id}`, scene);
  root.position.y = level.elevation;
  const box = (
    name: string,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    material: Material,
    parent: TransformNode = root,
    collision = true,
    bevel = 0,
  ) => {
    const mesh =
      bevel > 0
        ? beveledBox(name, width, height, depth, bevel, scene)
        : CreateBox(name, { width, height, depth }, scene);
    // A chamfered box already carries world-scale UVs; a plain one does not.
    if (bevel <= 0) worldScaleUvs(mesh);
    mesh.position.set(x, y, z);
    mesh.parent = parent;
    mesh.material = material;
    mesh.checkCollisions = collision;
    mesh.receiveShadows = true;
    if (shadow && height > 0.12) shadow.addShadowCaster(mesh);
    return mesh;
  };

  const sloped = (level.ceilingSlopes?.length ?? 0) > 0;
  const eaveWalls = sloped && project ? recessedDormerEaveWalls(project, level) : undefined;
  const eaveCeiling = eaveWalls?.size
    ? {
        ...level,
        ceilingSlopes: level.ceilingSlopes?.map((slope) => ({ ...slope, gaps: undefined })),
      }
    : level;
  /** A wall piece under a ceiling slope: its top follows the slope. */
  const slopedPiece = (
    name: string,
    x0: number,
    x1: number,
    bottom: number,
    top0: number,
    top1: number,
    depth: number,
    parent: TransformNode,
  ) => {
    const mesh = new Mesh(name, scene);
    facetsData(slopedPrismFacets(x0, x1, bottom, top0, top1, depth)).applyToMesh(mesh);
    mesh.parent = parent;
    mesh.material = materials.plaster;
    mesh.checkCollisions = true;
    mesh.receiveShadows = true;
    if (shadow) shadow.addShadowCaster(mesh);
    return mesh;
  };

  const separateFloorRooms = level.rooms.filter(
    (room) => room.kind === 'garage' || (room.floorOffset ?? 0) !== 0 || room.floorFinish,
  );
  const doorwaysByRoom = new Map(
    separateFloorRooms.map((room) => [room.id, doorwayRecesses(room, level)]),
  );
  const flueHoles = project ? flueFloorVoids(project, level) : [];
  const flueHolesIn = (room: (typeof separateFloorRooms)[number]) =>
    flueHoles.filter((hole) => polygonInsidePolygon(hole, room.polygon));
  const floorSurfaces: {
    mesh: Mesh;
    normalMaterial: Material;
    finish?: RoomFloorFinish;
    garage?: boolean;
  }[] = [];
  const floor = polygonMesh('finished-floor', level.outline, 0, scene, [
    ...separateFloorRooms.map((room) =>
      extendThroughDoorways(room.polygon, doorwaysByRoom.get(room.id) ?? [], 0.002),
    ),
    ...(level.floorVoids ?? []),
    ...flueHoles.filter(
      (hole) => !separateFloorRooms.some((room) => polygonInsidePolygon(hole, room.polygon)),
    ),
  ]);
  floor.parent = root;
  floor.material = materials.wood;
  floorSurfaces.push({ mesh: floor, normalMaterial: materials.wood });
  floor.receiveShadows = true;
  floor.checkCollisions = true;
  floor.metadata = { kind: 'floor' };
  const below = project && levelBelow(project, level);
  // The slab reaches down to the ceiling below: no open gap between two storeys.
  const slabBottom = Math.min(
    Math.min(0, ...level.rooms.map((room) => room.floorOffset ?? 0)) - 0.17,
    below ? below.elevation + below.ceilingHeight - level.elevation : 0,
  );
  const bottom = polygonMesh('slab-bottom', level.outline, slabBottom, scene, [
    ...(level.floorVoids ?? []),
    ...flueHoles,
  ]);
  bottom.parent = root;
  bottom.material = materials.slab;
  // The outline's edge, and the sides of the stairwells through the slab.
  const slabEdges = [level.outline, ...(level.floorVoids ?? [])].flatMap((polygon) =>
    polygon.map((a, i) => [a, polygon[(i + 1) % polygon.length]] as const),
  );
  const slabEdgeHeight = -slabBottom - THRESHOLD_SINK;
  if (slabEdgeHeight > 0.001)
    slabEdges.forEach(([a, b], i) => {
      const side = box(
        `slab-edge-${i}`,
        Math.hypot(b[0] - a[0], b[1] - a[1]),
        slabEdgeHeight,
        0.018,
        (a[0] + b[0]) / 2,
        (slabBottom - THRESHOLD_SINK) / 2,
        (a[1] + b[1]) / 2,
        materials.slab,
        root,
        false,
      );
      side.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    });

  const highlights = new Map<string, Mesh>();
  for (const room of level.rooms) {
    const floorOffset = room.floorOffset ?? 0;
    if (room.kind === 'garage' || floorOffset !== 0 || room.floorFinish) {
      const surface = polygonMesh(
        `floor:${room.id}`,
        extendThroughDoorways(room.polygon, doorwaysByRoom.get(room.id) ?? [], 0.002),
        floorOffset,
        scene,
        flueHolesIn(room),
      );
      surface.parent = root;
      surface.material = room.floorFinish
        ? materials.floor(room.floorFinish)
        : room.kind === 'garage'
          ? materials.concrete
          : materials.wood;
      floorSurfaces.push({
        mesh: surface,
        normalMaterial: surface.material,
        finish: room.floorFinish,
        garage: room.kind === 'garage',
      });
      surface.receiveShadows = true;
      surface.checkCollisions = true;
      surface.metadata = { kind: 'floor' };
    }
    if (floorOffset !== 0) {
      const sink = floorOffset < 0 ? Math.min(THRESHOLD_SINK, Math.abs(floorOffset) * 0.25) : 0;
      const riserHeight = Math.abs(floorOffset) - sink;
      const riserCenter = floorOffset < 0 ? (floorOffset - sink) / 2 : floorOffset / 2;
      const recesses = doorwaysByRoom.get(room.id) ?? [];
      for (let i = 0; i < room.polygon.length; i++) {
        const a = room.polygon[i],
          b = room.polygon[(i + 1) % room.polygon.length];
        const onEdge = recesses.filter((r) => r.edge === i).sort((x, y) => x.t0 - y.t0);
        // Leave open exterior garage doorways clear of the floor step riser.
        const spans: [number, number][] = [];
        let cursor = 0;
        for (const r of onEdge) {
          if (r.t0 > cursor + 1e-4) spans.push([cursor, r.t0]);
          cursor = Math.max(cursor, r.t1);
        }
        if (cursor < 1 - 1e-4) spans.push([cursor, 1]);
        spans.forEach(([t0, t1], s) => {
          const p0: Point2 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0];
          const p1: Point2 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
          const segLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
          if (segLen < 0.005) return;
          const riser = box(
            s === 0 ? `floor-riser:${room.id}:${i}` : `floor-riser:${room.id}:${i}:${s}`,
            segLen,
            riserHeight,
            0.012,
            (p0[0] + p1[0]) / 2,
            riserCenter,
            (p0[1] + p1[1]) / 2,
            materials.slab,
          );
          riser.rotation.y = -Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
        });
      }
    }
    const highlight = polygonMesh(`highlight:${room.id}`, room.polygon, floorOffset + 0.017, scene);
    highlight.parent = root;
    highlight.material = materials.selection;
    highlight.isPickable = false;
    highlight.setEnabled(false);
    highlights.set(room.id, highlight);
  }

  const woodenStairs: Mesh[] = [];
  // A tread names its stair and the way it leads: the visit takes it (`stairPassage`).
  const flight = (stair: Stair, base: number, direction: 'up' | 'down', walls: Wall[]) => {
    const name = `stair${direction === 'down' ? '-down' : ''}:${stair.id}`;
    const part = (mesh: Mesh, collides: boolean, top: number) => {
      mesh.parent = root;
      // Structural tone: the floor's own wood would be indistinguishable from it
      // in the orthographic plan view, where every tread top face is lit identically.
      mesh.material = stair.open ? materials.stairWood : materials.slab;
      if (stair.open) woodenStairs.push(mesh);
      mesh.checkCollisions = collides;
      mesh.receiveShadows = true;
      if (shadow && top > 0.12) shadow.addShadowCaster(mesh);
      mesh.metadata = { kind: 'stair', id: stair.id, direction };
      return mesh;
    };
    const steps = stairLayout(stair).treads.map(({ polygon, top }, i) => {
      const step = `${name}:${i}`;
      const mesh = stair.open
        ? stairBoard(step, polygon, base + top, scene)
        : prism(step, polygon, base, base + top, scene);
      return part(mesh, true, top);
    });
    if (stair.open) {
      const railing = stairRailing(stair, walls);
      // Stringers and railing would snag a visitor climbing between them.
      steps.push(part(stairFrame(`${name}:frame`, stair, railing, base, scene), false, stair.rise));
      // Unseen, below the treads only: a visitor under the flight goes round its newels.
      for (const newel of railing.newels) {
        if (!newel.stop) continue;
        const [low, high] = [base, base + newel.stop];
        const stop = prism(`${name}:newel`, squareFootprint(newel), low, high, scene);
        stop.isVisible = false;
        steps.push(part(stop, true, 0));
      }
    }
    return steps;
  };
  for (const stair of level.stairs ?? []) flight(stair, 0, 'up', level.walls);
  // Built below this floor, inside its void, and walked down in the visit (shown there only).
  const treadsDown = flightsBelow.flatMap(({ stair, base }) =>
    flight(stair, base.elevation - level.elevation, 'down', base.walls),
  );
  if (flightsBelow.some(({ stair }) => stair.open)) {
    const railing = stairwellGuard(
      level,
      flightsBelow.map(({ stair }) => stair),
      flightsBelow[0].base.walls,
    );
    if (railing.rails.length) {
      const guard = guardMesh('stair-guard', railing, scene);
      guard.parent = root;
      guard.material = materials.stairWood;
      guard.receiveShadows = true;
      shadow?.addShadowCaster(guard);
      guard.metadata = { kind: 'stair-guard' };
      woodenStairs.push(guard);
    }
  }

  const doors: DoorInstance[] = [];
  const wallNodes = new Map<string, TransformNode>();
  const wallPieces = new Map<string, WallPiece[]>();
  for (const wall of level.walls) {
    const group = new TransformNode(`wall:${wall.id}`, scene);
    const pieces: WallPiece[] = [];
    wallNodes.set(wall.id, group);
    wallPieces.set(wall.id, pieces);
    group.parent = root;
    group.position.set(wall.start[0], 0, wall.start[1]);
    group.rotation.y = -Math.atan2(wall.end[1] - wall.start[1], wall.end[0] - wall.start[0]);
    const h = wall.height ?? level.ceilingHeight;
    const { bottom: wallBottom, openingBase } = wallFloorSpan(wall, level);
    const effectiveWall = {
      ...wall,
      openings: wall.openings?.map((o) => ({ ...o, sill: (o.sill ?? 0) + openingBase })),
    };
    // Only a dormer back wall rises above the flat ceiling (the validation sees to
    // it): it crosses the covering, so no ceiling slope trims it.
    const trimmed = sloped && h <= level.ceilingHeight + 1e-6;
    const span = wallJunctionSpan(wall, level.walls);
    const flats: { name: string; piece: WallPiece }[] = [];
    for (const [i, section] of wallSections(effectiveWall, h, span).entries()) {
      const bottom = section.bottom === 0 ? wallBottom : section.bottom;
      if (section.top - bottom <= 0.00001) continue;
      const runs = trimmed
        ? ceilingProfile(
            eaveWalls?.has(wall.id) ? eaveCeiling : level,
            alongWall(wall, section.start),
            alongWall(wall, section.end),
            section.top,
            wall.thickness,
          ).map((run) => ({
            ...run,
            start: run.start + section.start,
            end: run.end + section.start,
          }))
        : [{ start: section.start, end: section.end, from: section.top, to: section.top }];
      // A section cut into several runs names them `wall:<id>:<section>:<run>`.
      for (const [k, run] of runs.entries()) {
        const name = runs.length === 1 ? `wall:${wall.id}:${i}` : `wall:${wall.id}:${i}:${k}`;
        if (Math.abs(run.from - run.to) < 1e-6) {
          if (run.from - bottom <= 0.00001) continue;
          const piece = { start: run.start, end: run.end, bottom, from: run.from, to: run.from };
          pieces.push(piece);
          flats.push({ name, piece });
          continue;
        }
        // Keep the part of the run above the wall's bottom.
        let { start, end, from, to } = run;
        if (from <= bottom && to <= bottom) continue;
        if (from < bottom) {
          start += ((bottom - from) / (to - from)) * (end - start);
          from = bottom;
        } else if (to < bottom) {
          end = start + ((from - bottom) / (from - to)) * (end - start);
          to = bottom;
        }
        if (end - start < 0.0001) continue;
        pieces.push({ start, end, bottom, from, to });
        slopedPiece(name, start, end, bottom, from, to, wall.thickness, group);
      }
    }
    const continued = {
      start: continuesAt(wall, 'start', level),
      end: continuesAt(wall, 'end', level),
    };
    for (const { name, piece } of flats) {
      const [width, height] = [piece.end - piece.start, piece.from - piece.bottom];
      const mesh = box(
        name,
        width,
        height,
        wall.thickness,
        (piece.start + piece.end) / 2,
        (piece.bottom + piece.from) / 2,
        0,
        materials.plaster,
        group,
        true,
        WALL_BEVEL,
      );
      const reach = [
        piece.start < 1e-4 && continued.start
          ? 0
          : joinedEnd(piece, 'start', pieces, wall.thickness),
        piece.end > wallLength(wall) - 1e-4 && continued.end
          ? 0
          : joinedEnd(piece, 'end', pieces, wall.thickness),
      ] as const;
      if (reach.some((end) => end !== undefined))
        facetsData(
          carryEnds(
            beveledBoxFacets(width, height, wall.thickness, WALL_BEVEL),
            width,
            WALL_BEVEL,
            reach,
          ),
        ).applyToMesh(mesh);
    }
    if (openingBase > wallBottom)
      for (const opening of wall.openings ?? []) {
        if ((opening.sill ?? 0) === 0 && openingBase - wallBottom > THRESHOLD_SINK)
          box(
            `threshold:${opening.id}`,
            opening.width,
            openingBase - wallBottom - THRESHOLD_SINK,
            wall.thickness,
            opening.offset + opening.width / 2,
            (openingBase - THRESHOLD_SINK + wallBottom) / 2,
            0,
            materials.slab,
            group,
          );
      }
    // Skirting follows interior wall faces, stopping at full-height openings and T-junction stems.
    const wLen = wallLength(wall);
    const ux = wLen > 1e-6 ? (wall.end[0] - wall.start[0]) / wLen : 0;
    const uz = wLen > 1e-6 ? (wall.end[1] - wall.start[1]) / wLen : 0;
    const nx = -uz;
    const nz = ux;
    const baseGaps = (wall.openings ?? [])
      .filter((o) => (o.sill ?? 0) < 0.02)
      .map((o) => ({ offset: o.offset, width: o.width }));
    for (const sign of [-1, 1] as const) {
      const sideGaps = [...baseGaps];
      for (const other of level.walls) {
        if (other.id === wall.id) continue;
        const oLen = wallLength(other);
        if (oLen < 1e-6) continue;
        const vx = (other.end[0] - other.start[0]) / oLen;
        const vz = (other.end[1] - other.start[1]) / oLen;
        if (Math.abs(ux * vx + uz * vz) >= 0.05) continue;
        const midX = (other.start[0] + other.end[0]) / 2 - wall.start[0];
        const midZ = (other.start[1] + other.end[1]) / 2 - wall.start[1];
        if ((midX * nx + midZ * nz) * sign <= 0.01) continue;
        for (const pt of [other.start, other.end] as const) {
          const rx = pt[0] - wall.start[0];
          const rz = pt[1] - wall.start[1];
          if (Math.abs(rx * nx + rz * nz) > wall.thickness / 2 + 0.02) continue;
          const t = rx * ux + rz * uz;
          if (t > span[0] + 0.005 && t < span[1] - 0.005) {
            sideGaps.push({ offset: t - other.thickness / 2, width: other.thickness });
          }
        }
      }
      sideGaps.sort((a, b) => a.offset - b.offset);
      let cursor = span[0];
      for (const o of [...sideGaps, { offset: span[1], width: 0 }]) {
        const segEnd = Math.min(o.offset, span[1]);
        if (segEnd - cursor > 0.01) {
          const sample = alongWall(wall, (cursor + segEnd) / 2, sign * (wall.thickness / 2 + 0.01));
          if (!wall.exterior || pointInPolygon(sample, level.outline)) {
            const sideFloor =
              level.rooms.find((room) => pointInPolygon(sample, room.polygon))?.floorOffset ?? 0;
            const skirting = box(
              `skirting:${wall.id}:${cursor}:${sign}`,
              segEnd - cursor,
              0.075,
              0.012,
              (cursor + segEnd) / 2,
              sideFloor + 0.0375,
              sign * (wall.thickness / 2 + 0.006),
              materials.frame,
              group,
              false,
            );
            skirting.isPickable = false;
          }
        }
        cursor = Math.max(cursor, o.offset + o.width);
      }
    }
    for (const o of wall.openings ?? []) addOpening(wall, o, group, openingBase);
  }

  function addOpening(wall: Wall, o: Opening, parent: TransformNode, openingBase: number) {
    const solidOutside = o.exterior && (o.kind === 'garage' || (o.kind === 'door' && !o.glazed));
    const joinery = solidOutside
      ? materials.outdoorJoinery(o.color)
      : o.color
        ? materials.joinery(o.color)
        : materials.frame;
    const glazing = o.frosted ? materials.frosted : materials.glass;
    const sill = (o.sill ?? 0) + openingBase;
    const x = o.offset + o.width / 2;
    const frameThickness = o.kind === 'door' ? 0.025 : 0.045;
    const depth = Math.min(wall.thickness + 0.012, 0.12);
    const openingMeshes: Mesh[] = [];
    for (const side of [-1, 1]) {
      openingMeshes.push(
        box(
          `jamb:${o.id}:${side}`,
          frameThickness,
          o.height,
          depth,
          x + (side * (o.width - frameThickness)) / 2,
          sill + o.height / 2,
          0,
          joinery,
          parent,
        ),
      );
    }
    openingMeshes.push(
      box(
        `lintel:${o.id}`,
        o.width,
        frameThickness,
        depth,
        x,
        sill + o.height - frameThickness / 2,
        0,
        joinery,
        parent,
      ),
    );
    // A passage is its casing alone: no leaf, nothing to open.
    if (o.kind === 'passage') return;
    if (o.kind === 'window' || o.kind === 'sliding')
      openingMeshes.push(
        box(
          `sill:${o.id}`,
          o.width,
          frameThickness,
          depth + 0.025,
          x,
          sill + frameThickness / 2,
          0,
          joinery,
          parent,
        ),
      );

    const pivot = new TransformNode(`hinge:${o.id}`, scene);
    pivot.parent = parent;
    const hingeEnd = o.hinge === 'end';
    pivot.position.set(o.offset + (hingeEnd ? o.width - 0.025 : 0.025), openingBase, -0.025);
    const direction = hingeEnd ? -1 : 1;
    const width = o.width - 0.05;
    // What the leaf is posed from: a casement's `swing` is the side the house is on.
    const posed = o.kind === 'window' ? facingInside(level, wall, o) : o;
    // Local z towards the rooms behind the wall: a folding garage curtain rolls inside.
    const fold: 1 | -1 =
      ([1, -1] as const).find((sign) =>
        level.rooms.some((room) =>
          pointInPolygon(alongWall(wall, x, sign * (wall.thickness / 2 + 0.06)), room.polygon),
        ),
      ) ?? 1;
    const leaves: Mesh[] = [];
    let leaf: Mesh;
    let pivotB: TransformNode | undefined;
    if (o.kind === 'sliding') {
      // Two glazed panels. One translates behind the other when opened.
      // A sill above zero gives a sliding window on an apron wall.
      pivot.position.set(o.offset + 0.025, sill, 0);
      // Keep tracks and mullions inside the jamb depth so thin partitions never protrude.
      const trackOffset = Math.min(0.028, depth / 4);
      const mullionDepth = Math.min(0.05, depth / 2 - 0.004);
      const panelDepth = Math.min(0.018, mullionDepth);
      // The moving half rests on the hinge side; the fixed half takes the other.
      const [movingAt, fixedAt] = hingeEnd
        ? [(3 * width) / 4, width / 4]
        : [width / 4, (3 * width) / 4];
      leaf = box(
        `sliding-panel:${o.id}`,
        width / 2,
        o.height - 0.07,
        panelDepth,
        movingAt,
        o.height / 2,
        -trackOffset,
        o.exterior ? glazing : joinery,
        pivot,
        true,
      );
      const fixed = box(
        `sliding-fixed:${o.id}`,
        width / 2,
        o.height - 0.07,
        panelDepth,
        fixedAt,
        o.height / 2,
        trackOffset,
        o.exterior ? glazing : joinery,
        pivot,
        true,
      );
      const movingFrame = box(
        `sliding-mullion:${o.id}`,
        0.045,
        o.height - 0.04,
        mullionDepth,
        width / 2,
        o.height / 2,
        -trackOffset,
        joinery,
        pivot,
        true,
      );
      box(
        `sliding-fixed-mullion:${o.id}`,
        0.045,
        o.height - 0.04,
        mullionDepth,
        width / 2,
        o.height / 2,
        trackOffset,
        joinery,
        pivot,
      );
      leaves.push(leaf, movingFrame);
      fixed.metadata = { kind: 'door', id: o.id };
    } else if (o.kind === 'garage') {
      // A sectional curtain: each panel follows the track on its own, so the
      // door rolls under the lintel instead of lifting as one rigid slab.
      pivot.position.set(x, openingBase, 0);
      // Chamfered edges close to a thin joint: the panels read apart, nothing shows between.
      for (let j = 0; j < GARAGE_PANELS; j++)
        leaves.push(
          box(
            `garage-panel:${o.id}:${j}`,
            width,
            o.height / GARAGE_PANELS - GARAGE_JOINT,
            0.06,
            0,
            0,
            0,
            joinery,
            pivot,
            true,
            0.008,
          ),
        );
      leaf = leaves[0];
    } else if (o.kind === 'window') {
      // A casement: one glazed leaf on the hinge jamb, opening into the house.
      const inward = -(posed.swing ?? 1);
      const jamb = frameThickness;
      const clear = o.width - 2 * jamb;
      const tall = o.height - 2 * frameThickness;
      pivot.position.set(o.offset + (hingeEnd ? o.width - jamb : jamb), sill, inward * 0.025);
      const stile = Math.min(0.05, clear / 4);
      leaf = box(
        `glass:${o.id}`,
        clear - 2 * stile,
        tall - 2 * stile,
        0.012,
        (direction * clear) / 2,
        o.height / 2,
        0,
        glazing,
        pivot,
        true,
      );
      leaf.receiveShadows = false;
      // The profiles in one mesh: a window must not cost six draw calls. The handle is on
      // the free stile, on the side the house is on; it joins the frame, except on a French
      // window, whose steel handle is at a door's height.
      const french = (o.sill ?? 0) === 0 && o.height > 1.8;
      const handleBox: number[] = [
        0.018,
        0.12,
        0.025,
        clear - stile / 2,
        french ? 1.05 : o.height / 2,
        inward * 0.032,
      ];
      const profiles = [
        [stile, tall, 0.04, stile / 2, o.height / 2, 0],
        [stile, tall, 0.04, clear - stile / 2, o.height / 2, 0],
        [clear - 2 * stile, stile, 0.04, clear / 2, o.height / 2 + (tall - stile) / 2, 0],
        [clear - 2 * stile, stile, 0.04, clear / 2, o.height / 2 - (tall - stile) / 2, 0],
        ...(french ? [] : [handleBox]),
      ].map(([w, h, d, x, y, z]) => {
        const part = CreateBox('casement-profile', { width: w, height: h, depth: d }, scene);
        part.position.set(direction * x, y, z);
        return part;
      });
      const surround = Mesh.MergeMeshes(profiles, true, true)!;
      surround.name = `casement:${o.id}`;
      worldScaleUvs(surround);
      surround.parent = pivot;
      surround.material = joinery;
      surround.checkCollisions = true;
      surround.receiveShadows = true;
      shadow?.addShadowCaster(surround);
      leaves.push(leaf, surround);
      if (french) {
        const [w, h, d, x, y, z] = handleBox;
        leaves.push(
          box(`window-handle:${o.id}`, w, h, d, direction * x, y, z, materials.metal, pivot, false),
        );
      }
    } else {
      const stile = 0.05;
      const rail = 0.05;
      // A solid leaf, its slab split around the frosted strip of `glazed-strip`, its grooves
      // drawn a shade darker on both faces. Leaf coordinates run from the hinge (0) to `w`.
      const solidLeaf = (dir: 1 | -1, w: number, node: TransformNode, tag: string): Mesh => {
        const h = o.height - 0.035;
        const base = 0.0175;
        const strip =
          o.leafDesign === 'glazed-strip'
            ? { from: w * 0.7, to: w * 0.87, bottom: h * 0.1, top: h * 0.9 }
            : undefined;
        const pieces: [number, number, number, number][] = strip
          ? [
              [0, strip.from, 0, h],
              [strip.to, w, 0, h],
              [strip.from, strip.to, 0, strip.bottom],
              [strip.from, strip.to, strip.top, h],
            ]
          : [[0, w, 0, h]];
        const slabs = pieces.map(([u0, u1, y0, y1], i) =>
          box(
            i ? `door-leaf:${tag}:${i}` : `door-leaf:${tag}`,
            u1 - u0,
            y1 - y0,
            0.04,
            (dir * (u0 + u1)) / 2,
            base + (y0 + y1) / 2,
            0,
            joinery,
            node,
          ),
        );
        leaves.push(...slabs);
        if (strip) {
          const pane = box(
            `door-pane:${tag}`,
            strip.to - strip.from,
            strip.top - strip.bottom,
            0.012,
            (dir * (strip.from + strip.to)) / 2,
            base + (strip.bottom + strip.top) / 2,
            0,
            materials.frosted,
            node,
          );
          pane.receiveShadows = false;
          leaves.push(pane);
        }
        const grooves = leafGrooves(o.leafDesign, w, h);
        if (grooves.length) {
          const shade = materials.joinery(darker(o.color ?? joineryHex(materials.frame), 0.8));
          const cuts: Mesh[] = [];
          for (const [u0, y0, u1, y1] of grooves)
            for (const side of [-1, 1]) {
              const groove = box(
                `door-groove:${tag}`,
                Math.hypot(u1 - u0, y1 - y0),
                0.005,
                0.003,
                (dir * (u0 + u1)) / 2,
                base + (y0 + y1) / 2,
                side * 0.0215,
                shade,
                node,
                false,
              );
              groove.rotation.z = Math.atan2(y1 - y0, dir * (u1 - u0));
              cuts.push(groove);
            }
          const drawn = mergeLeafParts(cuts, node);
          drawn.isPickable = false;
          leaves.push(drawn);
        }
        return slabs[0];
      };
      const batant = (dir: 1 | -1, w: number, node: TransformNode, tag: string): Mesh => {
        let frame: Mesh;
        if (o.glazed) {
          // French window: stiles and rails around glass, no solid slab. The
          // pane is the leaf: it rides the hinge like a battant leaf.
          const pane = box(
            `door-pane:${tag}`,
            w - 2 * stile,
            o.height - 0.035 - 2 * rail,
            0.012,
            (dir * w) / 2,
            o.height / 2,
            0,
            glazing,
            node,
          );
          pane.receiveShadows = false;
          frame = pane;
          leaves.push(pane);
          for (const end of [0, 1] as const) {
            leaves.push(
              box(
                `door-stile:${tag}:${end}`,
                stile,
                o.height - 0.035,
                0.04,
                dir * (end ? w - stile / 2 : stile / 2),
                o.height / 2,
                0,
                joinery,
                node,
              ),
            );
            leaves.push(
              box(
                `door-rail:${tag}:${end}`,
                Math.max(0.01, w - 2 * stile),
                rail,
                0.04,
                (dir * w) / 2,
                o.height / 2 + (end ? 1 : -1) * ((o.height - 0.035 - rail) / 2),
                0,
                joinery,
                node,
              ),
            );
          }
        } else {
          frame = solidLeaf(dir, w, node, tag);
        }
        const handles = [-1, 1].map((sign) =>
          box(
            `handle:${tag}`,
            0.11,
            0.018,
            0.025,
            dir * (w - 0.1),
            1.04,
            sign * 0.04,
            materials.metal,
            node,
            false,
          ),
        );
        leaves.push(mergeLeafParts(handles, node));
        return frame;
      };
      if (o.leaves === 2) {
        // Two leaves, two jambs: the single `hinge` then says nothing about
        // which side opens, each leaf hangs on its own jamb.
        pivot.position.set(o.offset + 0.025, openingBase, -0.025);
        pivotB = new TransformNode(`hinge:${o.id}:1`, scene);
        pivotB.parent = parent;
        pivotB.position.set(o.offset + o.width - 0.025, openingBase, -0.025);
        leaf = batant(1, width / 2, pivot, `${o.id}:0`);
        batant(-1, width / 2, pivotB, `${o.id}:1`);
      } else {
        leaf = batant(direction, width, pivot, o.id);
      }
    }
    for (const m of [...openingMeshes, ...leaves]) m.metadata = { kind: 'door', id: o.id };
    const center = alongWall(wall, x);
    // Interior doors start open; a window starts closed wherever it is.
    const open = o.kind !== 'window' && !o.exterior;
    const instance: DoorInstance = {
      id: o.id,
      exterior: !!o.exterior,
      pivot,
      pivotB,
      leaf,
      leaves,
      opening: posed,
      baseElevation: openingBase,
      center: new Vector3(center[0], openingBase + 1, center[1]),
      open,
      progress: open ? 1 : 0,
      target: open ? 1 : 0,
      fold,
    };
    doors.push(instance);
    poseDoor(instance);
  }

  const ceilingHoles = project
    ? [...ceilingVoids, ...flueCeilingVoids(project, level)]
    : ceilingVoids;
  const ceiling = sloped
    ? slopedCeilingMesh(level, scene, ceilingHoles, wells)
    : polygonMesh(
        'ceiling',
        level.outline,
        level.ceilingHeight,
        scene,
        ceilingHoles,
        -1,
        // The ceiling is plaster, so it takes the plaster grain, not the parquet tile.
        [1, 1],
      );
  ceiling.parent = root;
  ceiling.material = materials.plaster;
  shadow?.addShadowCaster(ceiling);
  // Double sided ceiling for an interior view from below.
  materials.plaster.backFaceCulling = false;
  ceiling.setEnabled(false);

  if (project) {
    for (const flue of fluesThrough(project, level)) {
      const startsHere = flue.levelId === level.id;
      const [x, z] = flue.position;
      const width = startsHere ? flue.diameter : flue.casing;
      const bottom = startsHere
        ? floorElevationAt(level, flue.position) - level.elevation + 0.75
        : -0.18;
      const ceilingTop = Math.max(
        ceilingHeightAt(level, flue.position),
        ...flueSquare(flue.position, width).map((point) => ceilingHeightAt(level, point)),
      );
      const roofMin = flueRoofMinHeight(project, flue, width);
      const end =
        roofMin !== undefined &&
        !project.levels.some((candidate) => candidate.elevation > level.elevation)
          ? roofMin - level.elevation - 0.01
          : ceilingTop;
      const height = end - bottom;
      if (height <= 0) continue;
      const mesh = startsHere
        ? CreateLathe(
            `flue-pipe:${flue.id}`,
            {
              shape: fluePipeProfile(width / 2, height, ceilingTop - bottom),
              tessellation: 32,
              cap: Mesh.CAP_ALL,
            },
            scene,
          )
        : CreateBox(`flue-casing:${flue.id}`, { height, width, depth: width }, scene);
      mesh.parent = root;
      mesh.position.set(x, bottom + height / 2, z);
      // Enamel, not the brushed steel: its grain stretched over a cylinder reads as ribs.
      mesh.material = startsHere ? materials.joinery(FLUE_PIPE_COLOR) : materials.plaster;
      mesh.isPickable = false;
      mesh.checkCollisions = !startsHere;
      mesh.receiveShadows = true;
      shadow?.addShadowCaster(mesh);
    }
  }

  const roomLights: RoomLight[] = [];
  const fixtures: Mesh[] = [];
  for (const light of fixtureLights ? level.lights : []) {
    const fixture = CreateCylinder(
      `fixture:${light.id}`,
      { diameter: 0.26, height: 0.035, tessellation: 24 },
      scene,
    );
    fixture.parent = root;
    const outdoor =
      project && !pointInPolygon(light.position, level.outline)
        ? outdoorCeilingAt(project, level, light.position)
        : undefined;
    // Under a slope the fixture hangs from the slope, not from the flat ceiling.
    const lightCeiling =
      outdoor === undefined ? ceilingHeightAt(level, light.position) : outdoor - level.elevation;
    fixture.position.set(light.position[0], lightCeiling - 0.025, light.position[1]);
    fixture.material = materials.glow;
    fixture.isPickable = false;
    fixtures.push(fixture);
    fixture.setEnabled(false);
    // Place the lamp well below the ceiling plane to avoid an inverse-square ceiling hotspot.
    roomLights.push({
      id: light.id,
      position: new Vector3(
        light.position[0],
        level.elevation + Math.max(lightCeiling - 0.45, lightCeiling * 0.72),
        light.position[1],
      ),
      intensity: FIXTURE_LIGHT_INTENSITY,
      setGlow: (lit) => void (fixture.material = lit ? materials.glow : materials.plaster),
    });
  }
  // Never bake a moving leaf or its handles into its wall.
  const movingNodes = new Set(doors.flatMap((door) => [door.pivot, door.pivotB, ...door.leaves]));
  const isMoving = (mesh: Mesh) => {
    let node: typeof mesh.parent = mesh;
    while (node && !movingNodes.has(node as TransformNode)) node = node.parent;
    return !!node;
  };
  for (const wall of root
    .getChildTransformNodes(true)
    .filter((node) => node.name.startsWith('wall:'))) {
    const groups = new Map<string, Mesh[]>();
    for (const mesh of wall.getChildMeshes() as Mesh[]) {
      const shell = mesh.name.startsWith(`${wall.name}:`);
      if (isMoving(mesh) || (!shell && !/^(skirting|jamb|lintel|sill):/.test(mesh.name))) continue;
      const key = `${shell}:${mesh.material?.uniqueId}:${mesh.checkCollisions}:${mesh.isPickable}`;
      const group = groups.get(key) ?? [];
      group.push(mesh);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const first = group[0],
        name = first.name.startsWith(`${wall.name}:`)
          ? first.name
          : `trim:${wall.name}:${first.material?.uniqueId}`;
      const collision = first.checkCollisions,
        pickable = first.isPickable;
      const casters = shadow?.getShadowMap()?.renderList;
      const casts = casters?.some((mesh) => group.includes(mesh as Mesh));
      if (casters) for (const mesh of group) shadow?.removeShadowCaster(mesh);
      const merged = Mesh.MergeMeshes(group, true, true)!;
      merged.name = name;
      merged.setParent(wall);
      merged.checkCollisions = collision;
      merged.isPickable = pickable;
      merged.receiveShadows = true;
      if (casts) shadow?.addShadowCaster(merged);
    }
  }
  for (const mesh of root.getChildMeshes() as Mesh[]) {
    if (!isMoving(mesh)) mesh.freezeWorldMatrix();
  }
  // After the merge: a room's paint stays its own mesh, so a new colour rebuilds only it.
  const paint = buildWallPaint(level, scene, materials, wallNodes, wallPieces);
  // A stacked level must not replace the displayed level's lamps.
  if (fixtureLights) new RoomLights(scene, level);
  const planFloorMaterials = new Map<string, StandardMaterial>();
  const setPlanStyle = (enabled: boolean) => {
    for (const part of woodenStairs) part.material = enabled ? materials.slab : materials.stairWood;
    for (const entry of floorSurfaces) {
      if (entry.mesh.isDisposed()) continue;
      if (!enabled) {
        entry.mesh.material = entry.normalMaterial;
        continue;
      }
      const key = entry.finish ? `finish:${entry.finish.color}` : entry.garage ? 'garage' : 'paper';
      let material = planFloorMaterials.get(key);
      if (!material) {
        material = new StandardMaterial(`plan-floor:${key}`, scene);
        material.disableLighting = true;
        material.emissiveColor = planFloorColor(entry.finish, entry.garage);
        material.diffuseColor = material.emissiveColor;
        material.specularColor = Color3.Black();
        planFloorMaterials.set(key, material);
      }
      entry.mesh.material = material;
    }
  };
  root.onDisposeObservable.add(() => {
    for (const material of planFloorMaterials.values()) material.dispose();
    planFloorMaterials.clear();
  });
  return {
    root,
    ceiling,
    fixtures,
    doors,
    roomLights,
    highlights,
    stairsDown: treadsDown,
    paint,
    wallNodes,
    wallPieces,
    setPlanStyle,
  };
}

export function poseDoor(door: DoorInstance) {
  const progress = door.progress;
  const kind = door.opening.kind;
  if (kind === 'sliding') {
    const width = door.opening.width - 0.05;
    const fromEnd = door.opening.hinge === 'end';
    const travel = ((fromEnd ? -1 : 1) * progress * width) / 2;
    door.leaf.position.x = (fromEnd ? (3 * width) / 4 : width / 4) + travel;
    if (door.leaves[1]) door.leaves[1].position.x = width / 2 + travel;
  } else if (kind === 'garage') {
    // Sectional track: straight up the door plane, a quarter-turn of radius
    // GARAGE_TRACK_RADIUS at the lintel, then horizontal under the ceiling.
    // Each panel sits at its own arc station, so the curtain rolls instead of
    // translating as one rigid slab.
    const height = door.opening.height;
    const radius = GARAGE_TRACK_RADIUS;
    const bend = (Math.PI * radius) / 2;
    const panel = height / door.leaves.length;
    const travel = progress * height;
    for (const [j, mesh] of door.leaves.entries()) {
      const station = travel + (j + 0.5) * panel;
      let y: number;
      let depth: number;
      let tilt: number;
      if (station <= height - bend) {
        y = station;
        depth = 0;
        tilt = 0;
      } else if (station <= height) {
        const theta = (station - (height - bend)) / radius;
        y = height - bend + radius * Math.sin(theta);
        depth = door.fold * radius * (1 - Math.cos(theta));
        tilt = door.fold * theta;
      } else {
        y = height - bend + radius;
        depth = door.fold * (radius + (station - height));
        tilt = (door.fold * Math.PI) / 2;
      }
      mesh.position.set(0, y, depth);
      mesh.rotation.x = tilt;
    }
  } else if (door.pivotB) {
    // Two leaves on two jambs turn in opposite senses, so both swing to the
    // same side of the wall; `hinge` belongs to a single leaf and stays aside.
    const swing = progress * Math.PI * 0.5 * (door.opening.swing ?? 1);
    door.pivot.rotation.y = swing;
    door.pivotB.rotation.y = -swing;
  } else {
    door.pivot.rotation.y =
      progress *
      Math.PI *
      0.5 *
      (door.opening.swing ?? 1) *
      (door.opening.hinge === 'end' ? -1 : 1);
  }
}

/** Groove segments `[u0, y0, u1, y1]` of a leaf design, from the hinge (`u` 0) to `w`. */
export function leafGrooves(
  design: Opening['leafDesign'],
  w: number,
  h: number,
): [number, number, number, number][] {
  if (design === 'grooves')
    return [0.83, 0.73, 0.64].map((u) => [u * w, 0.04 * h, u * w, 0.96 * h]);
  if (design === 'glazed-strip')
    return [0.2, 0.4, 0.6, 0.8].map((y) => [0.15 * w, y * h, 0.55 * w, y * h]);
  if (design !== 'arc') return [];
  // Up from the floor on the handle side, then a quarter circle reaching the hinge side.
  const radius = 0.62 * w;
  const centre = [0.05 * w, 0.9 * h - radius];
  const segments: [number, number, number, number][] = [[0.67 * w, 0, 0.67 * w, centre[1]]];
  const steps = 12;
  for (let i = 0; i < steps; i++) {
    const a0 = (i / steps) * (Math.PI / 2),
      a1 = ((i + 1) / steps) * (Math.PI / 2);
    segments.push([
      centre[0] + radius * Math.cos(a0),
      centre[1] + radius * Math.sin(a0),
      centre[0] + radius * Math.cos(a1),
      centre[1] + radius * Math.sin(a1),
    ]);
  }
  return segments;
}

const joineryHex = (material: Material) =>
  (material as { albedoColor?: Color3 }).albedoColor?.toGammaSpace(true).toHexString() ?? '#f3f2ec';
const darker = (hex: string, factor: number) =>
  Color3.FromHexString(hex).scale(factor).toHexString();
