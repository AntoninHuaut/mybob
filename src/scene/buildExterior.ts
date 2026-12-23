import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateLines } from '@babylonjs/core/Meshes/Builders/linesBuilder';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type {
  HouseProject,
  Level,
  Point2,
  SiteBoundary,
  SiteRoof,
  SiteSurface,
  Wall,
} from '../model/types';
import { triangulateRings } from './triangulate';
import { convexDifference, lowestCeiling } from '../model/ceiling';
import { flueRoofSpan } from '../model/flue';
import {
  DEFAULT_FACADE_COLOR,
  DEFAULT_FENCE_COLOR,
  DEFAULT_GUTTER_COLOR,
  DEFAULT_ROOF_COLOR,
  DEFAULT_SLATS_COLOR,
} from '../model/siteEdit';
import {
  alongWall,
  BOUNDARY_THICKNESS,
  bounds,
  pointInOrOnPolygon,
  pointInPolygon,
  resolveRoofDormer,
  resolveRoofVent,
  resolveRoofWindow,
  roofFaceHeightAt,
  roofFacePlanOutline,
  ROOF_VENTS,
  roofWindowPoint,
  wallLength,
  wallSections,
} from '../model/geometry';
import { hasShutter } from '../model/openingCatalogue';
import { TERRACE_BOARDS, TERRACE_SLABS, type PieceFinish } from './finishMaps';
import { piecesMaterial } from './materials';
import { polygonMesh, wallFloorSpan, worldScaleUvs } from './buildHouse';
import {
  CHIMNEY_CAP,
  chimneyTrims,
  openingTrims,
  roofTrims,
  roofVentTrims,
  TrimBuilder,
  type OpeningTrim,
} from './exteriorDetails';
import { roofEdges, wallSkins } from './roofEdges';
import { poseShutter, rollerShutter, type ShutterInstance } from './rollerShutters';
import {
  createExteriorTextures,
  createChainLink,
  createFenceMesh,
  createFenceSlats,
  createGravelTextures,
  exteriorMapData,
  GRAVEL_TILE,
  RENDER_TILE,
  FENCE_SLATS_TILE,
  createHedgeTextures,
  HEDGE_DETAIL_TILE,
  HEDGE_TILE,
  CHAIN_LINK_TILE,
  FENCE_MESH_TILE,
  LAWN_DETAIL_TILE,
  LAWN_TILE,
  SLATE_TILE,
} from './surfaceTextures';

/** How far a dormer roof stays above its back wall's top: enough for the depth buffer from the plot. */
const DORMER_ROOF_CLEARANCE = 0.02;

/**
 * A facade skin sits 12 mm proud of the wall's outer face and is 18 mm deep (outer face
 * 21 mm out). The wall bands and the gables share that plane so upper exterior walls,
 * shown together, never z-fight with them — including inside upper window reveals.
 */
const SKIN_OFFSET = 0.012;
const SKIN_DEPTH = 0.018;
const SKIN_OUTER_FACE = SKIN_OFFSET + SKIN_DEPTH / 2;

const DEFAULT_STACK_COLOR = '#966957';

export interface ExteriorScene {
  root: TransformNode;
  meshes: Mesh[];
  roofMeshes: Mesh[];
  /** Match metadata.wallId to the interior wall's cutaway visibility. */
  facadeMeshes: Mesh[];
  /** Garden walls, fences (panels and posts), hedges and gate leaves: they cast sun shadows. */
  boundaryMeshes: Mesh[];
  /** Garden gates, opened and closed like doors by the visit. */
  gates: GateInstance[];
  /** Roller shutters of every level, lowered and raised like doors. */
  shutters: ShutterInstance[];
  /** The exterior's own materials: they keep the sky environment in every view. */
  materials: PBRMaterial[];
  bounds: ReturnType<typeof bounds>;
  /** Maximum height above the level datum, including the roof. */
  height: number;
  dispose(): void;
}

/**
 * Triangulate planar faces in their dominant plane, including vertical gables.
 * Dormer piercings arrive as hole rings lying on the face plane.
 */
/** Box UVs in metres, so the render's grain keeps one size on every façade. */
function metricBox(mesh: Mesh): Mesh {
  worldScaleUvs(mesh);
  return mesh;
}

/**
 * Metric UVs in the plane of a face: `u` runs horizontally along it and `v` up
 * its slope (straight up on a wall), so slate courses follow the eave and a
 * render keeps one grain size on every face. A level face falls back to plan
 * axes. Equal-pitch faces share a vertical datum so the courses meet at seams.
 */
export function planeUv(point: [number, number, number], normal: number[]): [number, number] {
  const length = Math.hypot(normal[0], normal[1], normal[2]) || 1;
  const [nx, ny, nz] = normal.map((value) => value / length);
  if (Math.abs(ny) > 0.999) return [point[0], point[2]];
  const along = [nz, 0, -nx];
  const alongLength = Math.hypot(along[0], along[2]);
  return [(point[0] * along[0] + point[2] * along[2]) / alongLength, point[1] / alongLength];
}

/**
 * A gable moved out of the wall plane to the skin's outer face, along its horizontal normal
 * pointing away from the roof's middle. A gable that is not vertical stays where it is.
 */
function outwardGable(
  points: [number, number, number][],
  vertices: [number, number, number][],
): [number, number, number][] {
  const normal = [0, 0, 0];
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    normal[0] += (a[1] - b[1]) * (a[2] + b[2]);
    normal[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const size = Math.hypot(normal[0], normal[2]);
  if (size < 1e-9) return points;
  let nx = normal[0] / size,
    nz = normal[2] / size;
  const mean = (list: [number, number, number][], axis: number) =>
    list.reduce((sum, point) => sum + point[axis], 0) / list.length;
  if ((mean(points, 0) - mean(vertices, 0)) * nx + (mean(points, 2) - mean(vertices, 2)) * nz < 0) {
    nx = -nx;
    nz = -nz;
  }
  return points.map(([x, y, z]) => [x + nx * SKIN_OUTER_FACE, y, z + nz * SKIN_OUTER_FACE]);
}

/** The vertical sides of a slab standing on `polygon`, from `bottom` to `top`. */
function prismSides(name: string, polygon: Point2[], bottom: number, top: number, scene: Scene) {
  const positions: number[] = [],
    indices: number[] = [],
    uvs: number[] = [];
  let run = 0;
  polygon.forEach(([x, z], i) => {
    const [nx, nz] = polygon[(i + 1) % polygon.length];
    const length = Math.hypot(nx - x, nz - z);
    const base = positions.length / 3;
    positions.push(x, bottom, z, nx, bottom, nz, nx, top, nz, x, top, z);
    uvs.push(run, bottom, run + length, bottom, run + length, top, run, top);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    run += length;
  });
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const mesh = new Mesh(name, scene);
  Object.assign(new VertexData(), { positions, indices, normals, uvs }).applyToMesh(mesh);
  return mesh;
}

/** Fence posts: one at each end and at least every 2.4 m along a run. */
const FENCE_POST_SPACING = 2.4;
const FENCE_POST = 0.08;

/** Depth of a fence's wire panel: a single plane of mesh, so the two faces never double the grid. */
const FENCE_PANEL_DEPTH = 0.006;

/**
 * Height tie-breaker between the segment boxes of one solid boundary: boxes are
 * lengthened by half the thickness so corners close, but their top faces then overlap
 * coplanar at each corner and z-fight. Each later segment sits 2 mm lower, so the
 * overlap shows the higher box instead of flickering (same idiom as `surfaceLift`).
 */
const CORNER_TIE = 0.002;

function fencePostSites(line: SiteBoundary): { at: Point2; angle: number; name: string }[] {
  if (line.kind !== 'fence' && line.kind !== 'gate') return [];
  const sites: { at: Point2; angle: number; name: string }[] = [];
  line.points.slice(1).forEach((end, i) => {
    const start = line.points[i];
    const dx = end[0] - start[0],
      dz = end[1] - start[1];
    const angle = -Math.atan2(dz, dx);
    const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / FENCE_POST_SPACING));
    for (let k = i === 0 ? 0 : 1; k <= count; k++) {
      const t = k / count;
      sites.push({
        at: [start[0] + dx * t, start[1] + dz * t],
        angle,
        name: `${line.id}-${i}-post-${k}`,
      });
    }
  });
  return sites;
}

function hedgeSegment(name: string, length: number, width: number, height: number, scene: Scene) {
  const mesh = new Mesh(name, scene);
  const positions: number[] = [],
    indices: number[] = [],
    normals: number[] = [],
    uvs: number[] = [];
  const h = height / 2,
    w = width / 2,
    inset = Math.min(0.11, w * 0.42, h * 0.25);
  const count = Math.max(1, Math.ceil(length / 0.6));
  let seed = Array.from(name).reduce((s, c) => Math.imul(s, 31) + c.charCodeAt(0), 17);
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  type Point = [number, number, number];
  const phase = ((Math.imul(seed, 2654435761) >>> 0) / 4294967296) * HEDGE_TILE;
  // Pre-compute each ring once so end caps share the exact end-ring coordinates.
  // Interior rings dip inward along top and sides so the hedge billows organically
  // without exceeding its bounding footprint or breaking corner joins.
  const maxDrop = Math.min(h * 0.4, 0.048);
  const maxPinch = Math.min(w * 0.28, 0.055);
  const rings: Point[][] = [];
  for (let i = 0; i <= count; i++) {
    const x = length * (i / count - 0.5);
    const end = i === 0 || i === count;
    const top = end ? h : h - (0.004 + maxDrop * random());
    const leftSide = end ? w : w - maxPinch * random();
    const rightSide = end ? w : w - maxPinch * random();
    const crownInset = Math.min(inset, leftSide * 0.6, rightSide * 0.6);
    rings.push([
      [x, -h, -leftSide],
      [x, top - crownInset, -leftSide],
      [x, top, crownInset - leftSide],
      [x, top, rightSide - crownInset],
      [x, top - crownInset, rightSide],
      [x, -h, rightSide],
    ]);
  }
  // Unwrap each section continuously from one foot over the crown to the other.
  for (let i = 0; i <= count; i++) {
    const section = rings[i];
    const base = positions.length / 3;
    let distance = 0;
    section.forEach(([x, y, z], j) => {
      if (j) distance += Math.hypot(y - section[j - 1][1], z - section[j - 1][2]);
      positions.push(x, y, z);
      uvs.push(x + phase, distance);
      if (i) {
        const a = base + j,
          b = base + ((j + 1) % 6);
        indices.push(a - 6, a, b, a - 6, b, b - 6);
      }
    });
  }
  for (const end of [0, count]) {
    const base = positions.length / 3;
    const section = [...rings[end]];
    if (end) section.reverse();
    for (const [x, y, z] of section) {
      positions.push(x, y, z);
      uvs.push(z, y);
    }
    for (let j = 2; j < section.length; j++) indices.push(base, base + j - 1, base + j);
  }
  VertexData.ComputeNormals(positions, indices, normals);
  const colors: number[] = [];
  for (let i = 1; i < positions.length; i += 3) {
    const y = positions[i];
    const shade = y === -h ? 0.74 : 0.92 + 0.08 * Math.min(1, Math.max(0, (y + h) / height));
    colors.push(shade, shade, shade, 1);
  }
  Object.assign(new VertexData(), { positions, indices, normals, uvs, colors }).applyToMesh(mesh);
  return mesh;
}

/**
 * A garden wall, fence or hedge: a box per segment, lengthened by half its
 * thickness at both ends so that corners close. A wall or a hedge is one mesh.
 * A fence is two: its wire panels (`site-boundary:<id>`, drawn see-through) and
 * its posts (`site-boundary-posts:<id>`, opaque).
 */
export function boundaryMesh(
  line: SiteBoundary,
  ground: number,
  scene: Scene,
  skipPost?: (at: Point2) => boolean,
): Mesh[] {
  const thickness = line.thickness ?? BOUNDARY_THICKNESS[line.kind];
  const parts: Mesh[] = [];
  const posts: Mesh[] = [];
  const box = (
    name: string,
    length: number,
    width: number,
    height: number,
    at: Point2,
    angle: number,
  ) => {
    const part =
      line.kind === 'hedge'
        ? hedgeSegment(name, length, width, height, scene)
        : CreateBox(name, { width: length, depth: width, height }, scene);
    part.position.set(at[0], ground + height / 2, at[1]);
    part.rotation.y = angle;
    return line.kind === 'hedge' ? part : metricBox(part);
  };
  line.points.slice(1).forEach((end, i) => {
    const start = line.points[i];
    const dx = end[0] - start[0],
      dz = end[1] - start[1];
    const length = Math.hypot(dx, dz);
    const angle = -Math.atan2(dz, dx);
    const middle: Point2 = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
    if (line.kind !== 'fence' && line.kind !== 'gate') {
      parts.push(
        box(
          `${line.id}-${i}`,
          length + thickness,
          thickness,
          line.height - CORNER_TIE * i,
          middle,
          angle,
        ),
      );
      return;
    }
    // Panel between the posts, slightly lower so their tops show. A gate's leaf is
    // built apart (`gateLeaf`), because it swings.
    if (line.kind === 'fence')
      parts.push(
        box(`${line.id}-${i}`, length, FENCE_PANEL_DEPTH, line.height - 0.04, middle, angle),
      );
  });
  for (const site of fencePostSites(line)) {
    if (skipPost?.(site.at)) continue;
    posts.push(
      box(site.name, FENCE_POST, Math.max(FENCE_POST, thickness), line.height, site.at, site.angle),
    );
  }
  const postMesh = posts.length ? Mesh.MergeMeshes(posts, true, true)! : undefined;
  if (postMesh) postMesh.name = `site-boundary-posts:${line.id}`;
  if (!parts.length) return postMesh ? [postMesh] : [];
  const mesh = Mesh.MergeMeshes(parts, true, true)!;
  mesh.name = `site-boundary:${line.id}`;
  return postMesh ? [mesh, postMesh] : [mesh];
}

/** A garden gate's leaf, hinged on its first post. `poseGate` swings it. */
export interface GateInstance {
  /** `gate:<boundary id>`, the id the visit's door toggle receives. */
  id: string;
  pivot: TransformNode;
  leaf: Mesh;
  /** The leaf's heading when closed, in radians about y. */
  closed: number;
  open: boolean;
  progress: number;
  target: number;
}

/**
 * The leaf of a two-point gate: a panel between its two posts, under a pivot on the
 * first post. It is picked like a door (`metadata.kind === 'door'`) and swings a
 * quarter turn towards (-dz, dx), (dx, dz) running from the first point to the second.
 */
export function gateLeaf(line: SiteBoundary, ground: number, scene: Scene): GateInstance {
  const [start, end] = line.points;
  const dx = end[0] - start[0],
    dz = end[1] - start[1];
  const length = Math.hypot(dx, dz) - FENCE_POST;
  const height = line.height - 0.04;
  const id = `gate:${line.id}`;
  const pivot = new TransformNode(`site-gate-hinge:${line.id}`, scene);
  const along = FENCE_POST / 2 / Math.hypot(dx, dz);
  pivot.position.set(start[0] + dx * along, ground, start[1] + dz * along);
  const closed = -Math.atan2(dz, dx);
  pivot.rotation.y = closed;
  const leaf = metricBox(
    CreateBox(
      `site-boundary:${line.id}`,
      { width: length, depth: FENCE_PANEL_DEPTH, height },
      scene,
    ),
  );
  leaf.parent = pivot;
  leaf.position.set(length / 2, height / 2, 0);
  return { id, pivot, leaf, closed, open: false, progress: 0, target: 0 };
}

export function poseGate(gate: GateInstance) {
  gate.pivot.rotation.y = gate.closed - gate.progress * Math.PI * 0.5;
}

/** Newell normal of a closed polygon, in the order its vertices wind. */
function newellNormal(points: [number, number, number][]): [number, number, number] {
  const normal: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    normal[0] += (a[1] - b[1]) * (a[2] + b[2]);
    normal[1] += (a[2] - b[2]) * (a[0] + b[0]);
    normal[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return normal;
}

function faceMesh(
  name: string,
  vertices: [number, number, number][],
  face: number[],
  scene: Scene,
  holes: [number, number, number][][] = [],
) {
  const points = face.map((index) => vertices[index]);
  const normal = newellNormal(points);
  const dominant = normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs)));
  const rings = [points, ...holes];
  const projected = rings.map((ring) =>
    ring.map((point) => {
      const flat = point.filter((_, i) => i !== dominant);
      return [flat[0], flat[1]] as [number, number];
    }),
  );
  const data = new VertexData();
  data.positions = rings.flat().flat();
  data.indices = triangulateRings(projected);
  data.normals = [];
  VertexData.ComputeNormals(data.positions, data.indices, data.normals);
  data.uvs = rings.flat().flatMap((point) => planeUv(point, normal));
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  return mesh;
}

/** The plot without the house. Its UVs are plan metres. */
function lawnMesh(plot: Point2[], house: Point2[], y: number, scene: Scene): Mesh {
  const mesh = (points: Point2[], holes: Point2[][] = []) =>
    polygonMesh('parcel-lawn', points, y, scene, holes, 1, [1, 1]);
  if (house.every((corner) => pointInPolygon(corner, plot))) return mesh(plot, [house]);
  // Earcut wants its holes inside: a house on the edge of its plot, or over it, is cut away instead.
  const triangles = (ring: Point2[]) => {
    const corners = triangulateRings([ring]).map((index) => ring[index]);
    return Array.from({ length: corners.length / 3 }, (_, i) => corners.slice(3 * i, 3 * i + 3));
  };
  let pieces = triangles(plot);
  for (const part of triangles(house))
    pieces = pieces.flatMap((piece) => convexDifference(piece, part));
  const meshes = pieces.map((piece) => mesh(piece));
  const lawn = Mesh.MergeMeshes(meshes, true) ?? new Mesh('', scene);
  lawn.name = 'parcel-lawn';
  return lawn;
}

/**
 * Extend a vertical gable's horizontal base down along its sloped edges to meet a wall band
 * sitting slightly below it (a corner-stretched band under an overhanging eave stops a few
 * millimetres below the eave at the wall plane). Leaves the gable untouched otherwise.
 */
function closeGableToBand(
  points: [number, number, number][],
  claddingTops: { a: Point2; b: Point2; top: number }[],
): [number, number, number][] {
  if (points.length < 3 || claddingTops.length === 0) return points;
  const normal = newellNormal(points);
  const size = Math.hypot(...normal);
  if (size < 1e-9) return points;
  const [nx, ny, nz] = normal.map((value) => value / size);
  if (Math.abs(ny) > 0.05) return points;
  const planeOffset = (p: Point2) => (p[0] - points[0][0]) * nx + (p[1] - points[0][2]) * nz;
  const along = (p: Point2) => p[0] * -nz + p[1] * nx;
  const gableAlong = points.map((p) => along([p[0], p[2]]));
  const gMin = Math.min(...gableAlong);
  const gMax = Math.max(...gableAlong);
  const minY = Math.min(...points.map((p) => p[1]));
  let targetY = minY;
  for (const wall of claddingTops) {
    if (Math.abs(planeOffset(wall.a)) > 0.05 || Math.abs(planeOffset(wall.b)) > 0.05) continue;
    const wMin = Math.min(along(wall.a), along(wall.b));
    const wMax = Math.max(along(wall.a), along(wall.b));
    if (Math.min(gMax, wMax) - Math.max(gMin, wMin) < 0.05) continue;
    const gap = minY - wall.top;
    if (gap > 1e-4 && gap <= 0.05) targetY = Math.min(targetY, wall.top);
  }
  if (targetY >= minY - 1e-4) return points;
  return points.map((v, i) => {
    if (Math.abs(v[1] - minY) >= 1e-4) return v;
    const prev = points[(i + points.length - 1) % points.length];
    const next = points[(i + 1) % points.length];
    const upper = prev[1] > minY + 1e-4 ? prev : next[1] > minY + 1e-4 ? next : undefined;
    if (!upper) return [v[0], targetY, v[2]];
    const t = (upper[1] - targetY) / (upper[1] - v[1]);
    return [upper[0] + (v[0] - upper[0]) * t, targetY, upper[2] + (v[2] - upper[2]) * t];
  });
}

/**
 * Height of the roof over a wall strip: the lowest point of the roof faces that cover
 * it. A band cut at the drip edge leaves a slit into the attic wherever the roof
 * overhangs, because the eave sits lower than the roof at the wall plane.
 * The strip is measured between two offsets along the centre line: the band
 * reaches into the corners, where the roof face hangs lower than above the wall.
 */
function roofOverStrip(
  roofs: SiteRoof[],
  wall: Wall,
  from: number,
  to: number,
  sign: number,
): number {
  let lowest = Number.POSITIVE_INFINITY;
  const span = to - from;
  if (span <= 0) return lowest;
  const steps = Math.max(2, Math.ceil(span / 0.1));
  const skinOffsets = [
    sign * (wall.thickness / 2 + SKIN_OFFSET - SKIN_DEPTH / 2),
    sign * (wall.thickness / 2 + SKIN_OUTER_FACE),
  ];
  // Flush roofs end at the wall's outer face (or centreline on hand-written plans),
  // leaving the outward skin uncovered; fall back inward per sample when no pan overhangs it.
  const fallbacks = [sign * (wall.thickness / 2), 0];
  const roofAt = (along: number, across: number): number => {
    let yMin = Number.POSITIVE_INFINITY;
    const [x, z] = alongWall(wall, along, across);
    for (const roof of roofs)
      for (const face of roof.faces) {
        if (!pointInOrOnPolygon([x, z], roofFacePlanOutline(roof.vertices, face))) continue;
        const y = roofFaceHeightAt(roof.vertices, face, x, z);
        if (Number.isFinite(y) && y < yMin) yMin = y;
      }
    return yMin;
  };
  for (let i = 0; i <= steps; i++) {
    const along = from + (i / steps) * span;
    let sample = Math.min(roofAt(along, skinOffsets[0]), roofAt(along, skinOffsets[1]));
    if (!Number.isFinite(sample)) {
      for (const across of fallbacks) {
        sample = roofAt(along, across);
        if (Number.isFinite(sample)) break;
      }
    }
    if (sample < lowest) lowest = sample;
  }
  return lowest;
}

/**
 * A facade skin spans the wall's centerline length, but a skin panel ends
 * where the wall does: at a corner joined centerline against centerline, the
 * neighbour's end cap then shows as a pale strip. Each wall end that terminates
 * inside a perpendicular exterior wall's core must instead reach that
 * neighbour's outer skin plane. Ends already cut at the neighbour's outer face,
 * collinear joins and oblique corners keep their span: they close by
 * themselves or need a miter that no offset reproduces.
 */
function cornerStretch(
  exterior: Wall[],
  wall: Wall,
  outline: Point2[],
): { start: number; end: number } {
  const length = wallLength(wall);
  const dx = (wall.end[0] - wall.start[0]) / length;
  const dz = (wall.end[1] - wall.start[1]) / length;
  let start = 0;
  let end = 0;
  for (const w of exterior) {
    if (w.id === wall.id) continue;
    const wLen = wallLength(w);
    if (wLen < 1e-6) continue;
    const wdx = (w.end[0] - w.start[0]) / wLen;
    const wdz = (w.end[1] - w.start[1]) / wLen;
    if (Math.abs(wdx * dx + wdz * dz) > 0.1) continue;
    const half = w.thickness / 2;
    const probe = alongWall(w, wLen / 2, half + 0.037);
    const signW = pointInPolygon(probe, outline) ? -1 : 1;
    const nx = signW * -wdz;
    const nz = signW * wdx;
    const axis = dx * nx + dz * nz;
    if (Math.abs(axis) < 0.9) continue;
    const rel0 = [wall.start[0] - w.start[0], wall.start[1] - w.start[1]];
    const cap = 1.5;
    // Where w's outer skin plane crosses this wall, as an offset along the
    // centre line: the corner the skin has to reach.
    const corner = (half + 0.012 - (rel0[0] * nx + rel0[1] * nz)) / axis;
    if (corner <= -cap || corner >= length + cap) continue;
    for (const point of [wall.start, wall.end] as const) {
      const rel = [point[0] - w.start[0], point[1] - w.start[1]];
      const alongW = rel[0] * wdx + rel[1] * wdz;
      if (alongW < -0.02 || alongW > wLen + 0.02) continue;
      const outW = rel[0] * nx + rel[1] * nz;
      if (Math.abs(outW) + 0.001 >= half) continue;
      if (point === wall.start) {
        if (corner <= -0.001) start = Math.max(start, Math.min(-corner, cap));
        else if (corner > 0.001 && corner < length) start = Math.min(start, -corner);
      } else {
        if (corner >= length + 0.001) end = Math.max(end, Math.min(corner - length, cap));
        else if (corner < length - 0.001 && corner > 0) end = Math.min(end, corner - length);
      }
    }
  }
  return { start, end };
}

/**
 * Where an upper storey stands out past the one below, as plan rectangles. Outlines that are
 * not aligned with the plan axes have no such cells: their overhang keeps the bare slab.
 */
export function overhangCells(upper: Point2[], lower: Point2[]): Point2[][] {
  const aligned = (outline: Point2[]) =>
    outline.every(([x, z], i) => {
      const [nx, nz] = outline[(i + 1) % outline.length];
      return Math.abs(nx - x) < 1e-6 || Math.abs(nz - z) < 1e-6;
    });
  if (!aligned(upper) || !aligned(lower)) return [];
  const stops = (axis: 0 | 1) =>
    [...upper, ...lower]
      .map((p) => p[axis])
      .sort((a, b) => a - b)
      .filter((v, i, all) => i === 0 || v - all[i - 1] > 1e-3);
  const [xs, zs] = [stops(0), stops(1)];
  const cells: Point2[][] = [];
  for (let i = 1; i < xs.length; i++)
    for (let j = 1; j < zs.length; j++) {
      const [x0, x1, z0, z1] = [xs[i - 1], xs[i], zs[j - 1], zs[j]];
      const centre: Point2 = [(x0 + x1) / 2, (z0 + z1) / 2];
      if (x1 - x0 < 0.05 || z1 - z0 < 0.05) continue;
      if (!pointInPolygon(centre, upper) || pointInPolygon(centre, lower)) continue;
      // Into the façade skins' thickness: ending on the wall itself left a slit of daylight.
      const grow = SKIN_OFFSET;
      cells.push([
        [x0 - grow, z0 - grow],
        [x1 + grow, z0 - grow],
        [x1 + grow, z1 + grow],
        [x0 - grow, z1 + grow],
      ]);
    }
  return cells;
}

/** All geometry comes from the imported project: no personal land data in the bundle. */
export function buildExterior(project: HouseProject, level: Level, scene: Scene): ExteriorScene {
  const root = new TransformNode('exterior', scene);
  root.position.y = level.elevation;
  const meshes: Mesh[] = [],
    roofMeshes: Mesh[] = [],
    facadeMeshes: Mesh[] = [],
    boundaryMeshes: Mesh[] = [];
  const gates: GateInstance[] = [];
  const shutters: ShutterInstance[] = [];
  const materials: PBRMaterial[] = [];
  const site = project.site;
  const result: ExteriorScene = {
    root,
    meshes,
    roofMeshes,
    facadeMeshes,
    boundaryMeshes,
    gates,
    shutters,
    materials,
    bounds: bounds(site?.boundary ?? level.outline),
    height: Math.max(
      level.ceilingHeight,
      ...(site?.roofs ?? []).flatMap((r) => r.vertices.map((v) => v[1])),
    ),
    dispose() {
      root.dispose(false);
      materials.forEach((material) => material.dispose(false, true));
    },
  };
  if (!site) return result;
  const material = (name: string, color: string) => {
    const m = new PBRMaterial(name, scene);
    m.albedoColor = Color3.FromHexString(color).toLinearSpace(true);
    m.roughness = 0.95;
    m.metallic = 0;
    m.maxSimultaneousLights = 4;
    materials.push(m);
    return m;
  };
  const textures = createExteriorTextures(scene);
  const tiled = (texture: Texture, metres: number) => {
    texture.uScale = texture.vScale = 1 / metres;
    return texture;
  };
  const grass = material('lawn', '#91a374');
  // Patches over 16 m in the colour, grain and relief over 0.73 m in the detail
  // map: two scales that never line up, so neither repeat shows. The lawn's UVs
  // are in metres. Generated locally; no third-party requests.
  grass.albedoTexture = tiled(textures.lawnAlbedo, LAWN_TILE);
  grass.detailMap.texture = tiled(textures.lawnDetail, LAWN_DETAIL_TILE);
  grass.detailMap.isEnabled = true;
  grass.detailMap.diffuseBlendLevel = 0.5;
  grass.detailMap.roughnessBlendLevel = 0.4;
  grass.detailMap.bumpLevel = 1;
  // Garden materials are created on first use: a plot without them links no extra shader.
  const once = <T>(make: () => T) => {
    let value: T | undefined;
    return () => (value ??= make());
  };
  const stones = (name: string, color: string, metres: number) => {
    const m = material(name, color);
    const maps = createGravelTextures(scene);
    m.albedoTexture = tiled(maps.albedo, metres);
    m.albedoColor.scaleInPlace(exteriorMapData().gravelAlbedo.gain!);
    m.bumpTexture = tiled(maps.normal, metres);
    return m;
  };
  // Compacted crushed limestone, the "tout-venant" of a drive before its final surface.
  const gravel = once(() => stones('permeable-gravel', '#b9a88a', GRAVEL_TILE));
  // Exposed-aggregate concrete: the same stones a third the size, nearly flush.
  const path = once(() => {
    const m = stones('garden-path', '#c6bcaa', GRAVEL_TILE / 3);
    m.bumpTexture!.level = 0.35;
    return m;
  });
  const decked = (finish: PieceFinish, key: string) =>
    once(() => {
      const m = piecesMaterial(scene, finish, key, [1, 1]);
      m.maxSimultaneousLights = 4;
      materials.push(m);
      return m;
    });
  const slabs = decked(TERRACE_SLABS, 'terrace-slab');
  const boards = decked(TERRACE_BOARDS, 'terrace-boards');
  // One material per fence colour: opaque posts, and a panel cut out by its texture's alpha.
  const fences = new Map<string, PBRMaterial>();
  const fenceMaterial = (name: string, color: string, cutOut?: () => Texture) => {
    const key = `${name}:${color.toLowerCase()}`;
    let m = fences.get(key);
    if (m) return m;
    m = material(name, color);
    m.roughness = 0.6;
    if (cutOut) {
      m.albedoTexture = cutOut();
      m.useAlphaFromAlbedoTexture = true;
      m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
      m.alphaCutOff = 0.5;
      m.backFaceCulling = false;
      m.twoSidedLighting = true;
    }
    fences.set(key, m);
    return m;
  };
  const postsOf = (line: SiteBoundary) =>
    fenceMaterial('garden-fence', line.color ?? DEFAULT_FENCE_COLOR);
  const infillOf = (line: SiteBoundary) => {
    if (line.infill === 'slats')
      return fenceMaterial('garden-fence-slats', line.color ?? DEFAULT_SLATS_COLOR, () =>
        tiled(createFenceSlats(scene), FENCE_SLATS_TILE),
      );
    const color = line.color ?? DEFAULT_FENCE_COLOR;
    return line.infill === 'chain-link'
      ? fenceMaterial('garden-fence-chain-link', color, () =>
          tiled(createChainLink(scene), CHAIN_LINK_TILE),
        )
      : fenceMaterial('garden-fence-mesh', color, () =>
          tiled(createFenceMesh(scene), FENCE_MESH_TILE),
        );
  };
  const hedge = once(() => {
    // The colour lives in the generated leaves; the factor stays white.
    const m = material('hedge', '#ffffff');
    const maps = createHedgeTextures(scene);
    m.albedoTexture = tiled(maps.albedo, HEDGE_TILE);
    m.detailMap.texture = tiled(maps.detail, HEDGE_DETAIL_TILE);
    m.detailMap.isEnabled = true;
    m.detailMap.diffuseBlendLevel = 0.85;
    m.detailMap.roughnessBlendLevel = 0.55;
    m.detailMap.bumpLevel = 1.15;
    m.roughness = 0.8;
    return m;
  });
  const plaster = material('exterior-render', site.facadeColor ?? DEFAULT_FACADE_COLOR);
  const chimneyMaterials = new Map<string, PBRMaterial>();
  const chimneyMaterial = (hex: string) => {
    const key = hex.toLowerCase();
    let mat = chimneyMaterials.get(key);
    if (!mat) {
      mat = material(`chimney-masonry:${key}`, hex);
      chimneyMaterials.set(key, mat);
    }
    return mat;
  };
  plaster.bumpTexture = tiled(textures.renderNormal, RENDER_TILE);
  const roof = material('slate-roof', site.roofColor ?? DEFAULT_ROOF_COLOR);
  roof.bumpTexture = tiled(textures.slateNormal, SLATE_TILE);
  roof.albedoTexture = tiled(textures.slateAlbedo, SLATE_TILE);
  // The chosen colour is the roof's average, not its brightest slate.
  roof.albedoColor.scaleInPlace(exteriorMapData().slateAlbedo.gain!);
  roof.roughness = 0.8;
  roof.backFaceCulling = false;
  roof.twoSidedLighting = true;
  plaster.backFaceCulling = false;
  plaster.twoSidedLighting = true;
  const add = (mesh: Mesh, mat: PBRMaterial, kind: string) => {
    mesh.parent = root;
    mesh.material = mat;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.metadata = { kind: 'exterior', exteriorKind: kind };
    meshes.push(mesh);
    return mesh;
  };
  const lawn = add(lawnMesh(site.boundary, level.outline, site.elevation, scene), grass, 'ground');
  lawn.checkCollisions = true;
  // Each kind floats a few millimetres over the one it is laid on, so an overlap
  // shows the higher kind instead of flickering: lawn < gravel and path < terrace.
  const surfaceLift = { lawn: 0.004, gravel: 0.008, path: 0.008, terrace: 0.012 } as const;
  const surfaceMaterial = ({ kind, finish }: SiteSurface) => {
    if (kind === 'lawn') return grass;
    if (kind === 'gravel') return gravel();
    if (kind === 'path') return path();
    return finish === 'wood' ? boards() : slabs();
  };
  for (const surface of site.surfaces ?? []) {
    const slab = surface.kind === 'terrace' ? (surface.height ?? 0) : 0;
    const top = site.elevation + Math.max(slab, surfaceLift[surface.kind]);
    const mesh = add(
      polygonMesh(`site-surface:${surface.id}`, surface.polygon, top, scene, [], 1, [1, 1]),
      surfaceMaterial(surface),
      'ground',
    );
    mesh.checkCollisions = true;
    if (slab > surfaceLift.terrace)
      add(
        prismSides(`site-surface-edge:${surface.id}`, surface.polygon, site.elevation, top, scene),
        surfaceMaterial(surface),
        'ground',
      );
  }
  // Separate solid boundaries (hedges, garden walls) that meet at a corner or cross
  // receive a 2 mm height/thickness tie-breaker so coplanar top/side faces never z-fight.
  const placedSolids: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    height: number;
    tier: number;
  }[] = [];
  const boundaries = site.boundaries ?? [];
  const postSites = boundaries.map((line) => fencePostSites(line).map((site) => site.at));
  const claimedPosts: Point2[] = [];
  const samePost = (a: Point2, b: Point2) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]) < FENCE_POST * 0.5;
  // Shared fence/gate endpoints emit one post: taller wins, else gates keep their hinge posts.
  const postSkipFor = (index: number, line: SiteBoundary) => (at: Point2) => {
    const outranked = boundaries.some(
      (other, j) =>
        j !== index &&
        (other.kind === 'fence' || other.kind === 'gate') &&
        (other.height > line.height + 1e-4 ||
          (Math.abs(other.height - line.height) <= 1e-4 &&
            other.kind === 'gate' &&
            line.kind === 'fence')) &&
        postSites[j].some((pos) => samePost(pos, at)),
    );
    if (outranked || claimedPosts.some((pos) => samePost(pos, at))) return true;
    claimedPosts.push(at);
    return false;
  };
  for (const [index, line] of boundaries.entries()) {
    if (line.kind === 'gate') {
      const [posts] = boundaryMesh(line, site.elevation, scene, postSkipFor(index, line));
      if (posts) {
        add(posts, postsOf(line), 'boundary').checkCollisions = true;
        boundaryMeshes.push(posts);
      }
      const gate = gateLeaf(line, site.elevation, scene);
      add(gate.leaf, infillOf(line), 'boundary');
      gate.pivot.parent = root;
      gate.leaf.parent = gate.pivot;
      // Picked like a door, and solid like one: closed, it bars the path.
      gate.leaf.isPickable = true;
      gate.leaf.checkCollisions = true;
      gate.leaf.metadata = { ...gate.leaf.metadata, kind: 'door', id: gate.id };
      boundaryMeshes.push(gate.leaf);
      gates.push(gate);
      continue;
    }
    let resolvedLine = line;
    if (line.kind === 'hedge' || line.kind === 'wall') {
      const thickness = line.thickness ?? BOUNDARY_THICKNESS[line.kind];
      const half = thickness / 2 + 0.01;
      const xs = line.points.map(([x]) => x);
      const zs = line.points.map(([, z]) => z);
      const box = {
        minX: Math.min(...xs) - half,
        maxX: Math.max(...xs) + half,
        minZ: Math.min(...zs) - half,
        maxZ: Math.max(...zs) + half,
      };
      const usedTiers = new Set(
        placedSolids
          .filter(
            (other) =>
              Math.abs(other.height - line.height) < 0.01 &&
              box.minX <= other.maxX &&
              box.maxX >= other.minX &&
              box.minZ <= other.maxZ &&
              box.maxZ >= other.minZ,
          )
          .map((other) => other.tier),
      );
      let tier = 0;
      while (usedTiers.has(tier)) tier++;
      placedSolids.push({ ...box, height: line.height, tier });
      if (tier > 0) {
        const inset = tier * 0.002;
        resolvedLine = {
          ...line,
          height: Math.max(0.05, line.height - inset),
          thickness: Math.max(0.05, thickness - inset),
        };
      }
    }
    const [body, posts] = boundaryMesh(
      resolvedLine,
      site.elevation,
      scene,
      line.kind === 'fence' ? postSkipFor(index, line) : undefined,
    );
    add(
      body,
      line.kind === 'wall' ? plaster : line.kind === 'hedge' ? hedge() : infillOf(line),
      'boundary',
    );
    if (posts) add(posts, postsOf(line), 'boundary');
    for (const mesh of posts ? [body, posts] : [body]) {
      mesh.checkCollisions = true;
      boundaryMeshes.push(mesh);
    }
  }
  // Draw a discreet parcel edge, without inventing fences or hedge heights.
  const edge = CreateLines(
    'parcel-boundary',
    {
      points: [...site.boundary, site.boundary[0]].map(
        ([x, z]) => new Vector3(x, site.elevation + 0.015, z),
      ),
    },
    scene,
  );
  edge.parent = root;
  edge.color = Color3.FromHexString('#6c795c');
  edge.isPickable = false;
  meshes.push(edge);

  // The frame materials reuse those of the level's joinery
  // (`src/scene/materials.ts`) and are only created at the first frame.
  let chasisMaterials: { glass: PBRMaterial; joinery: PBRMaterial } | undefined;
  const joineryMaterials = () => {
    if (chasisMaterials) return chasisMaterials;
    const pane = material('roof-window-glass', '#bfd7d0');
    pane.alpha = 0.18;
    pane.roughness = 0.14;
    pane.metallic = 0.12;
    pane.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    pane.backFaceCulling = false;
    pane.twoSidedLighting = true;
    const joinery = material('roof-window-joinery', project.finishes?.joineryColor ?? '#f3f2ec');
    joinery.roughness = 0.42;
    joinery.backFaceCulling = false;
    joinery.twoSidedLighting = true;
    return (chasisMaterials = { glass: pane, joinery });
  };
  // A frame in its own plane: an outer ring, a glazing set back 6 mm, a mullion.
  // The profile keeps 4.5 cm like the level's joinery, except on a narrow opening
  // where it shrinks to leave some glazing: never a zero quadrilateral.
  const chasis = (
    name: string,
    width: number,
    height: number,
    point: (across: number, up: number, depth: number) => [number, number, number],
  ) => {
    const { glass, joinery } = joineryMaterials();
    const profile = Math.min(0.045, width / 4, height / 4);
    const ring = (halfAcross: number, halfUp: number, depth = 0) => [
      point(-halfAcross, -halfUp, depth),
      point(halfAcross, -halfUp, depth),
      point(halfAcross, halfUp, depth),
      point(-halfAcross, halfUp, depth),
    ];
    const part = (
      kind: string,
      mat: PBRMaterial,
      outline: [number, number, number][],
      inner?: [number, number, number][],
    ) => {
      const mesh = add(
        faceMesh(
          name.replace('*', kind),
          outline,
          outline.map((_, i) => i),
          scene,
          inner ? [inner] : [],
        ),
        mat,
        'roof',
      );
      roofMeshes.push(mesh);
      return mesh;
    };
    part(
      'cadre',
      joinery,
      ring(width / 2, height / 2),
      ring(width / 2 - profile, height / 2 - profile),
    );
    // The glazing sits back behind the frame: it never crosses the face it opens.
    const pane = part(
      'vitrage',
      glass,
      ring(width / 2 - profile - 0.005, height / 2 - profile - 0.005, -0.006),
    );
    pane.receiveShadows = false;
    part('meneau', joinery, ring(profile / 2, height / 2 - profile - 0.01));
  };

  // The levels above the ground stay part of the building: their exterior
  // openings exist from outside wherever the band, a gable or a dormer front
  // would otherwise cover them. Each one only gets a frame once something
  // opens for it; an opening under the slopes (a knee wall) stays inside.
  const exteriorOpenings = (upper: Level) =>
    upper.walls
      .filter((wall) => wall.exterior && wallLength(wall) > 1e-6)
      .flatMap((wall) => {
        const length = wallLength(wall);
        const probe = alongWall(wall, length / 2, wall.thickness / 2 + 0.037);
        const outward = pointInPolygon(probe, upper.outline) ? -1 : 1;
        const base = upper.elevation - level.elevation + wallFloorSpan(wall, upper).openingBase;
        return (wall.openings ?? []).map((opening) => ({
          level: upper,
          wall,
          opening,
          start: opening.offset,
          end: opening.offset + opening.width,
          bottom: base + (opening.sill ?? 0),
          top: base + (opening.sill ?? 0) + opening.height,
          /** A point of the wall's vertical plane, `depth` outward from its outer face. */
          point: (along: number, y: number, depth = 0): [number, number, number] => {
            const [x, z] = alongWall(wall, along, outward * (wall.thickness / 2 + depth));
            return [x, y, z];
          },
          exposed: false,
        }));
      });
  const upperOpenings = project.levels
    .filter((upper) => upper.elevation > level.elevation)
    .flatMap(exteriorOpenings);
  // A one-storey house's dormer stands on this level: its front opens for this level's windows.
  const ownOpenings = exteriorOpenings(level);
  const claddingTops: { a: Point2; b: Point2; top: number }[] = [];
  const { rims, seams } = roofEdges(
    site.roofs ?? [],
    wallSkins(
      project.levels.filter((l) => l.elevation >= level.elevation),
      level,
      SKIN_OUTER_FACE,
    ),
  );
  const overhangs = rims.filter((rim) => rim.extension > 0.001);
  // The bands stop under the covering as drawn, overhangs included.
  const covering: SiteRoof[] = [
    ...(site.roofs ?? []),
    ...overhangs.map(({ a, b, to, from }, i) => ({
      id: `overhang-${i}`,
      vertices: [a, b, to, from],
      faces: [[0, 1, 2, 3]],
    })),
  ];

  // Every trim shares one material, coloured by vertex: one draw per wall, one for the roof.
  const trimMaterial = once(() => {
    const m = material('exterior-trim', '#ffffff');
    m.roughness = 0.55;
    return m;
  });
  const openingColors = { surround: site.surroundColor, shutter: site.shutterColor };
  const roofTrim = new TrimBuilder();
  const addShutter = (
    wall: Wall,
    wallTop: number,
    at: (along: number, up: number, out: number) => [number, number, number],
    trim: OpeningTrim,
    kind: 'facade' | 'roof',
  ) => {
    if (!site.shutterColor || !hasShutter(trim.opening)) return;
    const shutter = rollerShutter(wall, wallTop, at, trim, site.shutterColor, scene);
    for (const mesh of [shutter.curtain, shutter.zone]) {
      if (!mesh) continue;
      add(mesh, trimMaterial(), kind);
      mesh.isPickable = true;
      mesh.metadata = { ...mesh.metadata, wallId: wall.id, kind: 'door', id: shutter.id };
      if (kind === 'roof') roofMeshes.push(mesh);
    }
    poseShutter(shutter);
    shutters.push(shutter);
  };

  for (const wall of level.walls.filter((w) => w.exterior)) {
    const length = wallLength(wall),
      height = wall.height ?? level.ceilingHeight;
    const normal = wall.thickness / 2 + SKIN_OFFSET;
    const positiveSide = alongWall(wall, length / 2, normal + 0.025);
    const sign = pointInPolygon(positiveSide, level.outline) ? -1 : 1;
    const { bottom: floorOffset, openingBase } = wallFloorSpan(wall, level);
    const effectiveWall = {
      ...wall,
      openings: (wall.openings ?? []).map((opening) => ({
        ...opening,
        sill: (opening.sill ?? 0) + openingBase,
      })),
    };
    const sections = wallSections(effectiveWall, height);
    const stretch = cornerStretch(
      level.walls.filter((w) => w.exterior),
      wall,
      level.outline,
    );
    // The base course continues below the internal finished floor to the simplified yard.
    for (const [i, section] of sections.entries()) {
      const bottom = section.bottom === 0 ? Math.min(site.elevation, floorOffset) : section.bottom;
      if (section.top <= bottom) continue;
      const start = section.start === 0 ? section.start - stretch.start : section.start;
      const end = section.end === length ? section.end + stretch.end : section.end;
      if (end - start <= 1e-4) continue;
      const [x, z] = alongWall(wall, (start + end) / 2, sign * normal);
      const mesh = add(
        metricBox(
          CreateBox(
            `facade:${wall.id}:${i}`,
            {
              width: end - start,
              height: section.top - bottom,
              depth: SKIN_DEPTH,
            },
            scene,
          ),
        ),
        plaster,
        'facade',
      );
      mesh.position.set(x, (section.top + bottom) / 2, z);
      mesh.rotation.y = -Math.atan2(wall.end[1] - wall.start[1], wall.end[0] - wall.start[0]);
      mesh.metadata.wallId = wall.id;
      facadeMeshes.push(mesh);
    }
    const trims = new TrimBuilder();
    const openings = effectiveWall.openings
      .filter((opening) => opening.kind !== 'passage')
      .sort((a, b) => a.offset - b.offset);
    for (const [i, opening] of openings.entries()) {
      const before = openings[i - 1],
        after = openings[i + 1];
      const end = opening.offset + opening.width;
      const trim: OpeningTrim = {
        opening,
        start: opening.offset,
        end,
        bottom: opening.sill,
        top: opening.sill + opening.height,
        reveal: Math.max(0.01, wall.thickness / 2 - 0.075),
        room: [
          before ? (opening.offset - before.offset - before.width) / 2 : opening.offset,
          after ? (after.offset - end) / 2 : length - end,
        ],
        foot: Math.min(site.elevation, floorOffset),
      };
      const at = (along: number, up: number, out: number): [number, number, number] => {
        const [x, z] = alongWall(wall, along, sign * (wall.thickness / 2 + out));
        return [x, up, z];
      };
      openingTrims(trims, at, trim, openingColors);
      addShutter(wall, height, at, trim, 'facade');
    }
    const trimMesh = trims.build(`facade-trim:${wall.id}`, scene);
    if (trimMesh) {
      add(trimMesh, trimMaterial(), 'facade').metadata.wallId = wall.id;
      facadeMeshes.push(trimMesh);
    }
    const eaveHeight = Math.min(...(site.roofs ?? []).flatMap((r) => r.vertices.map((v) => v[1])));
    const roofHeight = roofOverStrip(covering, wall, -stretch.start, length + stretch.end, sign);
    const bandTop = Number.isFinite(roofHeight) ? roofHeight : eaveHeight;
    claddingTops.push({
      a: alongWall(wall, -stretch.start, sign * (wall.thickness / 2 + SKIN_OUTER_FACE)),
      b: alongWall(wall, length + stretch.end, sign * (wall.thickness / 2 + SKIN_OUTER_FACE)),
      top: Number.isFinite(bandTop) && bandTop > height ? bandTop : height,
    });
    if (Number.isFinite(bandTop) && bandTop > height) {
      const rotation = -Math.atan2(wall.end[1] - wall.start[1], wall.end[0] - wall.start[0]);
      const from = -stretch.start,
        to = length + stretch.end;
      // An opening of an upper level whose outer face stands within this wall's
      // thickness is a window of the facade the band covers: the band opens for it.
      const dx = (wall.end[0] - wall.start[0]) / length,
        dz = (wall.end[1] - wall.start[1]) / length;
      const cuts: { start: number; end: number; bottom: number; top: number }[] = [];
      for (const upper of upperOpenings) {
        const u = upper.wall,
          uLength = wallLength(u);
        const udx = (u.end[0] - u.start[0]) / uLength,
          udz = (u.end[1] - u.start[1]) / uLength;
        if (Math.abs(udx * dx + udz * dz) < 0.99) continue;
        const along = ([x, , z]: [number, number, number]) =>
          (x - wall.start[0]) * dx + (z - wall.start[1]) * dz;
        const a = upper.point(upper.start, 0),
          b = upper.point(upper.end, 0);
        const across = (a[0] - wall.start[0]) * -dz + (a[2] - wall.start[1]) * dx;
        if (Math.abs(across) > wall.thickness / 2 + 0.02) continue;
        const start = Math.max(from, Math.min(along(a), along(b)));
        const end = Math.min(to, Math.max(along(a), along(b)));
        const bottom = Math.max(height, upper.bottom),
          top = Math.min(bandTop, upper.top);
        if (end - start < 0.01 || top - bottom < 0.01) continue;
        upper.exposed = true;
        cuts.push({ start, end, bottom, top });
      }
      // Overlapping cuts merge: the sections below need disjoint openings.
      cuts.sort((p, q) => p.start - q.start);
      const merged: typeof cuts = [];
      for (const cut of cuts) {
        const last = merged.at(-1);
        if (last && cut.start <= last.end) {
          last.end = Math.max(last.end, cut.end);
          last.bottom = Math.min(last.bottom, cut.bottom);
          last.top = Math.max(last.top, cut.top);
        } else merged.push({ ...cut });
      }
      const sections = merged.length
        ? wallSections(
            {
              ...wall,
              start: alongWall(wall, from),
              end: alongWall(wall, to),
              openings: merged.map((cut, i) => ({
                id: `band-cut-${i}`,
                kind: 'window' as const,
                offset: cut.start - from,
                width: cut.end - cut.start,
                sill: cut.bottom - height,
                height: cut.top - cut.bottom,
              })),
            },
            bandTop - height,
          )
        : [{ start: 0, end: to - from, bottom: 0, top: bandTop - height }];
      for (const [i, section] of sections.entries()) {
        if (section.end - section.start < 1e-4 || section.top - section.bottom < 1e-4) continue;
        // Same outward skin plane as the ground-floor cladding, so upper walls and their
        // window reveals never share a face with the band.
        const [x, z] = alongWall(wall, from + (section.start + section.end) / 2, sign * normal);
        const band = add(
          metricBox(
            CreateBox(
              merged.length ? `roof-wall-band:${wall.id}:${i}` : `roof-wall-band:${wall.id}`,
              {
                width: section.end - section.start,
                height: section.top - section.bottom,
                depth: SKIN_DEPTH,
              },
              scene,
            ),
          ),
          plaster,
          'roof',
        );
        band.position.set(x, height + (section.bottom + section.top) / 2, z);
        band.rotation.y = rotation;
        roofMeshes.push(band);
      }
    }
  }
  // Upper-level exterior walls overhanging a porch recess have no ground-floor wall below
  // them, so clad any uncovered span in exterior render from the ceiling below up to the roof.
  const upperLevels = project.levels
    .filter((u) => u.elevation > level.elevation)
    .sort((a, b) => a.elevation - b.elevation);
  for (const upper of upperLevels) {
    const below = project.levels
      .filter((l) => l.elevation < upper.elevation)
      .sort((a, b) => b.elevation - a.elevation)[0];
    const porches = below ? overhangCells(upper.outline, below.outline) : [];
    const slabY = below ? below.elevation + below.ceilingHeight : upper.elevation;
    // Near the eave, the attic's sloping ceiling can hang below the slab: the porch covers it.
    const baseY = Math.min(
      slabY,
      ...porches.map((cell) => upper.elevation + lowestCeiling(upper, cell) - 0.01),
    );
    // The underside over a recessed porch is rendered like the wall above it.
    for (const [i, cell] of porches.entries())
      roofMeshes.push(
        add(
          faceMesh(
            `porch-soffit:${upper.id}:${i}`,
            cell.map(([x, z]) => [x, baseY - level.elevation - 0.004, z]),
            [0, 1, 2, 3],
            scene,
          ),
          plaster,
          'roof',
        ),
      );
    const upperExterior = upper.walls.filter((w) => w.exterior);
    for (const wall of upperExterior) {
      const length = wallLength(wall);
      if (length < 1e-4) continue;
      const normal = wall.thickness / 2 + SKIN_OFFSET;
      const positiveSide = alongWall(wall, length / 2, normal + 0.025);
      const sign = pointInPolygon(positiveSide, upper.outline) ? -1 : 1;
      const stretch = cornerStretch(upperExterior, wall, upper.outline);
      const from = -stretch.start;
      const to = length + stretch.end;
      const dx = (wall.end[0] - wall.start[0]) / length;
      const dz = (wall.end[1] - wall.start[1]) / length;
      const outer = alongWall(wall, 0, sign * (wall.thickness / 2 + SKIN_OUTER_FACE));
      const covered: [number, number][] = [];
      for (const strip of claddingTops) {
        const sLen = Math.hypot(strip.b[0] - strip.a[0], strip.b[1] - strip.a[1]);
        if (sLen < 1e-4) continue;
        const sdx = (strip.b[0] - strip.a[0]) / sLen;
        const sdz = (strip.b[1] - strip.a[1]) / sLen;
        if (Math.abs(sdx * dx + sdz * dz) < 0.99) continue;
        const across = (strip.a[0] - outer[0]) * -dz + (strip.a[1] - outer[1]) * dx;
        if (Math.abs(across) > wall.thickness / 2 + 0.04) continue;
        const pA = (strip.a[0] - wall.start[0]) * dx + (strip.a[1] - wall.start[1]) * dz;
        const pB = (strip.b[0] - wall.start[0]) * dx + (strip.b[1] - wall.start[1]) * dz;
        const cStart = Math.max(from, Math.min(pA, pB));
        const cEnd = Math.min(to, Math.max(pA, pB));
        if (cEnd - cStart > 0.01) covered.push([cStart, cEnd]);
      }
      covered.sort((a, b) => a[0] - b[0]);
      const gaps: [number, number][] = [];
      let cursor = from;
      for (const [cStart, cEnd] of covered) {
        if (cStart > cursor + 0.01) gaps.push([cursor, cStart]);
        cursor = Math.max(cursor, cEnd);
      }
      if (to > cursor + 0.01) gaps.push([cursor, to]);
      const rotation = -Math.atan2(wall.end[1] - wall.start[1], wall.end[0] - wall.start[0]);
      const eaveHeight = Math.min(
        ...(site.roofs ?? []).flatMap((r) => r.vertices.map((v) => v[1])),
      );
      for (const [gi, [gStart, gEnd]] of gaps.entries()) {
        const roofHeight = roofOverStrip(covering, wall, gStart, gEnd, sign);
        const topY = Number.isFinite(roofHeight)
          ? roofHeight
          : Number.isFinite(eaveHeight)
            ? eaveHeight
            : upper.elevation + (wall.height ?? upper.ceilingHeight);
        if (topY <= baseY + 0.01) continue;
        const [x, z] = alongWall(wall, (gStart + gEnd) / 2, sign * normal);
        const band = add(
          metricBox(
            CreateBox(
              `roof-wall-band:${upper.id}:${wall.id}:${gi}`,
              {
                width: gEnd - gStart,
                height: topY - baseY,
                depth: SKIN_DEPTH,
              },
              scene,
            ),
          ),
          plaster,
          'roof',
        );
        band.position.set(x, (baseY + topY) / 2, z);
        band.rotation.y = rotation;
        roofMeshes.push(band);
        claddingTops.push({
          a: alongWall(wall, gStart, sign * (wall.thickness / 2 + SKIN_OUTER_FACE)),
          b: alongWall(wall, gEnd, sign * (wall.thickness / 2 + SKIN_OUTER_FACE)),
          top: topY,
        });
      }
    }
  }
  // A gable is opened for the upper-level openings lying in its plane. The
  // part of an opening below the gable (in the band) is cut there instead; an
  // opening crossing a sloped edge would also cross the roof and stays covered.
  const gableHoles = (points: [number, number, number][]) => {
    const normal = [0, 0, 0];
    for (let i = 0; i < points.length; i++) {
      const a = points[i],
        b = points[(i + 1) % points.length];
      normal[0] += (a[1] - b[1]) * (a[2] + b[2]);
      normal[1] += (a[2] - b[2]) * (a[0] + b[0]);
      normal[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const size = Math.hypot(...normal);
    if (size < 1e-9) return [];
    const [nx, ny, nz] = normal.map((value) => value / size);
    if (Math.abs(ny) > 0.05) return [];
    const offset = (p: [number, number, number]) =>
      (p[0] - points[0][0]) * nx + (p[1] - points[0][1]) * ny + (p[2] - points[0][2]) * nz;
    // In-plane coordinates: horizontal along the gable, then height.
    const flat = (p: [number, number, number]): Point2 => [p[0] * -nz + p[2] * nx, p[1]];
    const outline = points.map(flat);
    const minY = Math.min(...points.map((p) => p[1]));
    const result: [number, number, number][][] = [];
    for (const upper of upperOpenings) {
      const a = upper.point(upper.start, 0),
        b = upper.point(upper.end, 0);
      const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (length < 1e-6 || Math.abs(((b[0] - a[0]) * nx + (b[2] - a[2]) * nz) / length) > 0.05)
        continue;
      if (Math.abs(offset(a)) > 0.05 || Math.abs(offset(b)) > 0.05) continue;
      const y0 = Math.max(upper.bottom, minY + 0.002),
        y1 = upper.top;
      if (y1 - y0 < 0.01) continue;
      // Corners projected onto the gable plane.
      const onPlane = (p: [number, number, number], y: number): [number, number, number] => {
        const d = offset([p[0], y, p[2]]);
        return [p[0] - d * nx, y, p[2] - d * nz];
      };
      const ring = [onPlane(a, y0), onPlane(b, y0), onPlane(b, y1), onPlane(a, y1)];
      if (!ring.every((corner) => pointInPolygon(flat(corner), outline))) continue;
      upper.exposed = true;
      result.push(ring);
    }
    return result;
  };
  for (const r of site.roofs ?? []) {
    // A dormer only exists if its footprint, its back wall and its roof face
    // meet: everything comes from the imported project, no shape is specific to
    // one house.
    const holes = new Map<number, [number, number, number][][]>();
    for (const dormer of r.dormers ?? []) {
      const resolved = resolveRoofDormer(project, r.vertices, r.faces, dormer);
      if (!resolved.frame) continue;
      const { frame } = resolved;
      const face = r.faces[frame.faceIndex];
      const panAt = (side: number, across: number): [number, number, number] =>
        frame.acrossZ
          ? [side, roofFaceHeightAt(r.vertices, face, side, across), across]
          : [across, roofFaceHeightAt(r.vertices, face, across, side), side];
      const topAt = (side: number, across: number, height: number): [number, number, number] =>
        frame.acrossZ ? [side, height, across] : [across, height, side];
      // The back wall's own top sits at `frontTop`, through its whole thickness: a dormer roof
      // starting there would share that plane (a flat dormer roof flickered over the wall).
      // The roof front is lifted just enough to stay above the wall's inner face.
      const join = panAt(frame.sideLow, frame.meet)[1];
      const retreat = Math.abs(frame.front - frame.meet);
      const inside = (retreat - frame.wall.thickness) / retreat;
      const roofTop =
        inside > 0.05
          ? Math.max(
              frame.frontTop,
              join + (frame.frontTop + DORMER_ROOF_CLEARANCE - join) / inside,
            )
          : frame.frontTop + DORMER_ROOF_CLEARANCE;
      // The roof face is opened from the join on the slope to the outer face of the back wall.
      // A front on the eave stops 5 mm short of it: earcut cannot cut a ring on the boundary,
      // and the strip left hides behind the dormer front.
      const plan = (side: number, across: number): Point2 =>
        frame.acrossZ ? [side, across] : [across, side];
      const outline = roofFacePlanOutline(r.vertices, face);
      const onEave = [frame.sideLow, frame.sideHigh].some((side) =>
        outline.some((a, i) => {
          const b = outline[(i + 1) % outline.length];
          const p = plan(side, frame.front);
          const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / length ** 2;
          const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          return t >= 0 && t <= 1 && Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.001;
        }),
      );
      const opened = onEave
        ? frame.front - Math.sign(frame.front - frame.meet) * 0.005
        : frame.front;
      const hole: [number, number, number][] = [
        panAt(frame.sideLow, frame.meet),
        panAt(frame.sideHigh, frame.meet),
        panAt(frame.sideHigh, opened),
        panAt(frame.sideLow, opened),
      ];
      const list = holes.get(frame.faceIndex) ?? [];
      list.push(hole);
      holes.set(frame.faceIndex, list);
      // The cheeks rise from the roof face to the top of the back wall, then rejoin
      // the roof face where the dormer roof meets it.
      for (const [index, side] of [frame.sideLow, frame.sideHigh].entries()) {
        const ring: [number, number, number][] = [
          panAt(side, frame.front),
          topAt(side, frame.front, roofTop),
          panAt(side, frame.meet),
        ];
        roofMeshes.push(
          add(
            faceMesh(
              `dormer-joue:${r.id}:${dormer.id}:${index}`,
              ring,
              ring.map((_, i) => i),
              scene,
            ),
            plaster,
            'roof',
          ),
        );
      }
      // The dormer roof: two triangles, so that a roof face drifting a little
      // along the footprint stays within the face tolerance.
      const joinLow = panAt(frame.sideLow, frame.meet);
      const joinHigh = panAt(frame.sideHigh, frame.meet);
      const capFrontLow = topAt(frame.sideLow, frame.front, roofTop);
      const capFrontHigh = topAt(frame.sideHigh, frame.front, roofTop);
      for (const [index, triangle] of [
        [capFrontLow, capFrontHigh, joinHigh],
        [capFrontLow, joinHigh, joinLow],
      ].entries())
        roofMeshes.push(
          add(
            faceMesh(`dormer-toit:${r.id}:${dormer.id}:${index}`, triangle, [0, 1, 2], scene),
            roof,
            'roof',
          ),
        );
      // The dormer front: the back wall above the roof face, 12 mm proud of the
      // wall like the facade skins, opened for the back wall's own openings.
      const outward = Math.sign(frame.front - frame.meet);
      const skin = frame.front + outward * 0.012;
      const bottom = Math.max(panAt(frame.sideLow, skin)[1], panAt(frame.sideHigh, skin)[1]);
      if (roofTop - bottom > 0.005) {
        const frontHoles: [number, number, number][][] = [];
        for (const upper of [...upperOpenings, ...ownOpenings]) {
          if (upper.wall.id !== frame.wall.id || upper.level.id !== frame.level.id) continue;
          const sideOf = (along: number) => {
            const [x, , z] = upper.point(along, 0);
            return frame.acrossZ ? x : z;
          };
          const low = Math.max(
            frame.sideLow + 0.002,
            Math.min(sideOf(upper.start), sideOf(upper.end)),
          );
          const high = Math.min(
            frame.sideHigh - 0.002,
            Math.max(sideOf(upper.start), sideOf(upper.end)),
          );
          const y0 = Math.max(bottom + 0.002, upper.bottom),
            y1 = Math.min(frame.frontTop - 0.002, upper.top);
          if (high - low < 0.01 || y1 - y0 < 0.01) continue;
          upper.exposed = true;
          frontHoles.push([
            topAt(low, skin, y0),
            topAt(high, skin, y0),
            topAt(high, skin, y1),
            topAt(low, skin, y1),
          ]);
        }
        const ring: [number, number, number][] = [
          panAt(frame.sideLow, skin),
          panAt(frame.sideHigh, skin),
          topAt(frame.sideHigh, skin, roofTop),
          topAt(frame.sideLow, skin, roofTop),
        ];
        roofMeshes.push(
          add(
            faceMesh(
              `dormer-facade:${r.id}:${dormer.id}`,
              ring,
              ring.map((_, i) => i),
              scene,
              frontHoles,
            ),
            plaster,
            'roof',
          ),
        );
      }
      result.height = Math.max(result.height, roofTop);
    }
    // A roof window lives on the roof face, not on a wall: the renderer opens the
    // slope and sets the frame in the plane of the rafter, at its height from the
    // section — never plumb with the gutter.
    for (const window of r.windows ?? []) {
      const resolved = resolveRoofWindow(r.vertices, r.faces, window);
      if (!resolved.frame) continue;
      const { frame } = resolved;
      const hole = holes.get(frame.faceIndex) ?? [];
      hole.push(frame.corners);
      holes.set(frame.faceIndex, hole);
      // Frame, glazing and mullion are rectangles of the roof face plane:
      // the width stays horizontal, the height is measured along the rafter.
      // The glazing sits back under the covering, so the rafter hides it.
      chasis(`roof-window-*:${r.id}:${window.id}`, window.width, window.height, (a, u, d) =>
        roofWindowPoint(frame, a, u, d),
      );
    }
    for (const vent of r.vents ?? []) {
      const { frame } = resolveRoofVent(r.vertices, r.faces, vent);
      if (frame)
        roofVentTrims(
          roofTrim,
          (a, u, d) => roofWindowPoint(frame, a, u, d),
          ROOF_VENTS[vent.kind],
        );
    }
    for (const [i, face] of r.faces.entries())
      roofMeshes.push(
        add(faceMesh(`roof:${r.id}:${i}`, r.vertices, face, scene, holes.get(i)), roof, 'roof'),
      );
    for (const [i, face] of (r.gables ?? []).entries()) {
      const points = closeGableToBand(
        outwardGable(
          face.map((index) => r.vertices[index]),
          r.vertices,
        ),
        claddingTops,
      );
      roofMeshes.push(
        add(
          faceMesh(
            `gable:${r.id}:${i}`,
            points,
            points.map((_, index) => index),
            scene,
            gableHoles(points),
          ),
          plaster,
          'roof',
        ),
      );
    }
  }
  // The frames of the upper levels sit 3 cm inside the outer face, behind
  // whatever opened for them: the band, the gable or the dormer front.
  for (const upper of upperOpenings.filter((candidate) => candidate.exposed)) {
    const middle = (upper.start + upper.end) / 2,
      centre = (upper.bottom + upper.top) / 2;
    chasis(
      `level-window-*:${upper.level.id}:${upper.opening.id}`,
      upper.end - upper.start,
      upper.top - upper.bottom,
      (across, up, depth) => upper.point(middle + across, centre + up, depth - 0.03),
    );
    const trim: OpeningTrim = {
      ...upper,
      reveal: 0.03,
      room: [upper.start, wallLength(upper.wall) - upper.end],
      foot: upper.bottom - (upper.opening.sill ?? 0),
    };
    openingTrims(roofTrim, upper.point, trim, openingColors);
    const wallTop =
      upper.level.elevation - level.elevation + (upper.wall.height ?? upper.level.ceilingHeight);
    addShutter(upper.wall, wallTop, upper.point, trim, 'roof');
  }
  roofTrims(roofTrim, rims, seams, {
    roofColor: site.roofColor ?? DEFAULT_ROOF_COLOR,
    gutterColor: site.gutterColor ?? DEFAULT_GUTTER_COLOR,
    ground: site.elevation,
  });
  // The covering runs on past the wall, in its own plane, so the slates line up.
  for (const [i, { a, b, to, from }] of overhangs.entries())
    roofMeshes.push(
      add(faceMesh(`roof-overhang:${i}`, [a, b, to, from], [0, 1, 2, 3], scene), roof, 'roof'),
    );
  for (const flue of project.flues ?? []) {
    const span = flueRoofSpan(project, flue);
    if (!span) continue;
    const height = span.top - span.stackBase;
    const stack = add(
      metricBox(
        CreateBox(
          `chimney-stack:${flue.id}`,
          { width: flue.stack, depth: flue.stack, height },
          scene,
        ),
      ),
      chimneyMaterial(flue.stackColor ?? DEFAULT_STACK_COLOR),
      'roof',
    );
    stack.position.set(flue.position[0], span.top - height / 2, flue.position[1]);
    roofMeshes.push(stack);
    chimneyTrims(
      roofTrim,
      flue.position,
      span.top,
      flue.stack,
      flue.stackColor ?? DEFAULT_STACK_COLOR,
    );
    result.height = Math.max(result.height, span.top + CHIMNEY_CAP);
  }
  const roofTrimMesh = roofTrim.build('roof-trim', scene);
  if (roofTrimMesh) roofMeshes.push(add(roofTrimMesh, trimMaterial(), 'roof'));
  roofMeshes.forEach((mesh) => mesh.setEnabled(false));
  for (const mesh of meshes) mesh.freezeWorldMatrix();
  for (const gate of gates) gate.leaf.unfreezeWorldMatrix();
  return result;
}
