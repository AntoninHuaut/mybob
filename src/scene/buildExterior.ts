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
import earcut from 'earcut';
import type { HouseProject, Level, Point2, SiteBoundary, SiteRoof, Wall } from '../model/types';
import { flueRoofSpan } from '../model/flue';
import { DEFAULT_FACADE_COLOR, DEFAULT_ROOF_COLOR } from '../model/siteEdit';
import {
  alongWall,
  BOUNDARY_THICKNESS,
  bounds,
  pointInOrOnPolygon,
  pointInPolygon,
  resolveRoofDormer,
  resolveRoofWindow,
  roofFaceHeightAt,
  roofFacePlanOutline,
  roofWindowPoint,
  wallLength,
  wallSections,
} from '../model/geometry';
import { polygonMesh, wallFloorSpan, worldScaleUvs } from './buildHouse';
import {
  createExteriorTextures,
  createFenceMesh,
  createFenceSlats,
  FENCE_SLATS_TILE,
  createHedgeTextures,
  HEDGE_DETAIL_TILE,
  HEDGE_TILE,
  FENCE_MESH_TILE,
  LAWN_DETAIL_TILE,
  LAWN_TILE,
  SLATE_TILE,
} from './surfaceTextures';

/** How far a dormer roof stays above its back wall's top: enough for the depth buffer from the plot. */
const DORMER_ROOF_CLEARANCE = 0.02;

/**
 * The outer face of a facade skin, beyond the wall's outer face (skin centred 12 mm out,
 * 18 mm deep). The bands and the gables stand in that plane: in the wall's own plane they
 * shared it with the upper levels' exterior walls, shown together, and flickered.
 */
const SKIN_OUTER_FACE = 0.012 + 0.018 / 2;
const BAND_INNER_RECESS = 0.004;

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
 * Mitered 3D prism along a wall or hedge polyline: corners meet along their angle
 * bisector with zero overlapping top or side faces, eliminating corner z-fighting.
 */
function ribbonMesh(
  name: string,
  rawPoints: Point2[],
  thickness: number,
  height: number,
  ground: number,
  scene: Scene,
): Mesh {
  const pts: Point2[] = [rawPoints[0]];
  for (let i = 1; i < rawPoints.length; i++) {
    const prev = pts[pts.length - 1];
    if (Math.hypot(rawPoints[i][0] - prev[0], rawPoints[i][1] - prev[1]) > 1e-6)
      pts.push(rawPoints[i]);
  }
  const closed =
    pts.length >= 4 &&
    Math.hypot(pts[pts.length - 1][0] - pts[0][0], pts[pts.length - 1][1] - pts[0][1]) < 1e-4;
  const ring = closed ? pts.slice(0, -1) : pts;
  const segCount = closed ? ring.length : ring.length - 1;
  const half = thickness / 2;
  const tangents: Point2[] = [];
  const normals: Point2[] = [];
  for (let i = 0; i < segCount; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const tx = (b[0] - a[0]) / len,
      tz = (b[1] - a[1]) / len;
    tangents.push([tx, tz]);
    // Right-handed +Y up: n = (tz, -tx) sits on the left of a -> b, so (R0, R1, L1, L0) faces +Y.
    normals.push([tz, -tx]);
  }
  const miterAt = (p: Point2, nPrev: Point2, nNext: Point2): [Point2, Point2] => {
    const bx = nPrev[0] + nNext[0],
      bz = nPrev[1] + nNext[1];
    const denom = bx * nNext[0] + bz * nNext[1];
    if (denom <= 0.2)
      return [
        [p[0] + half * nNext[0], p[1] + half * nNext[1]],
        [p[0] - half * nNext[0], p[1] - half * nNext[1]],
      ];
    const scale = Math.min(half / denom, (3 * half) / (Math.hypot(bx, bz) || 1));
    return [
      [p[0] + bx * scale, p[1] + bz * scale],
      [p[0] - bx * scale, p[1] - bz * scale],
    ];
  };
  const left: Point2[] = [];
  const right: Point2[] = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    if (!closed && i === 0) {
      const [tx, tz] = tangents[0],
        [nx, nz] = normals[0];
      left.push([p[0] - half * tx + half * nx, p[1] - half * tz + half * nz]);
      right.push([p[0] - half * tx - half * nx, p[1] - half * tz - half * nz]);
    } else if (!closed && i === ring.length - 1) {
      const [tx, tz] = tangents[segCount - 1],
        [nx, nz] = normals[segCount - 1];
      left.push([p[0] + half * tx + half * nx, p[1] + half * tz + half * nz]);
      right.push([p[0] + half * tx - half * nx, p[1] + half * tz - half * nz]);
    } else {
      const prevSeg = (i - 1 + segCount) % segCount;
      const [l, r] = miterAt(p, normals[prevSeg], normals[i]);
      left.push(l);
      right.push(r);
    }
  }

  const positions: number[] = [];
  const indices: number[] = [];
  const vertexNormals: number[] = [];
  const uvs: number[] = [];
  const pushQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    normal: [number, number, number],
    uv: [[number, number], [number, number], [number, number], [number, number]],
  ) => {
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    for (let k = 0; k < 4; k++) vertexNormals.push(...normal);
    for (const [u, v] of uv) uvs.push(u, v);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const pushWall = (p0: Point2, p1: Point2, u0: number, u1: number) => {
    const dx = p1[0] - p0[0],
      dz = p1[1] - p0[1];
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return;
    // Outward normal for (p0,b)->(p1,b)->(p1,t)->(p0,t) in right-handed +Y up is (-dz, 0, dx) / len.
    const normal: [number, number, number] = [-dz / len, 0, dx / len];
    pushQuad(
      [p0[0], ground, p0[1]],
      [p1[0], ground, p1[1]],
      [p1[0], top, p1[1]],
      [p0[0], top, p0[1]],
      normal,
      [
        [u0, ground],
        [u1, ground],
        [u1, top],
        [u0, top],
      ],
    );
  };

  const top = ground + height;
  let rightRun = 0;
  let leftRun = 0;
  for (let i = 0; i < segCount; i++) {
    const next = (i + 1) % ring.length;
    const r0 = right[i],
      r1 = right[next],
      l1 = left[next],
      l0 = left[i];
    // World-space metric UVs on top/bottom so foliage flows seamlessly across mitered corners.
    pushQuad(
      [r0[0], top, r0[1]],
      [r1[0], top, r1[1]],
      [l1[0], top, l1[1]],
      [l0[0], top, l0[1]],
      [0, 1, 0],
      [
        [r0[0], r0[1]],
        [r1[0], r1[1]],
        [l1[0], l1[1]],
        [l0[0], l0[1]],
      ],
    );
    pushQuad(
      [l0[0], ground, l0[1]],
      [l1[0], ground, l1[1]],
      [r1[0], ground, r1[1]],
      [r0[0], ground, r0[1]],
      [0, -1, 0],
      [
        [l0[0], l0[1]],
        [l1[0], l1[1]],
        [r1[0], r1[1]],
        [r0[0], r0[1]],
      ],
    );
    const rLen = Math.hypot(r1[0] - r0[0], r1[1] - r0[1]);
    pushWall(r0, r1, rightRun, rightRun + rLen);
    rightRun += rLen;
    const lLen = Math.hypot(l0[0] - l1[0], l0[1] - l1[1]);
    pushWall(l1, l0, leftRun, leftRun + lLen);
    leftRun += lLen;
  }
  if (!closed) {
    pushWall(left[0], right[0], 0, thickness);
    pushWall(right[ring.length - 1], left[ring.length - 1], 0, thickness);
  }
  const mesh = new Mesh(name, scene);
  Object.assign(new VertexData(), {
    positions,
    indices,
    normals: vertexNormals,
    uvs,
  }).applyToMesh(mesh);
  return mesh;
}

/**
 * A garden wall, fence or hedge. A wall or hedge is one mitered prism mesh (`site-boundary:<id>`).
 * A fence is two: its wire panels (`site-boundary:<id>`, drawn see-through) and
 * its posts (`site-boundary-posts:<id>`, opaque).
 */
export function boundaryMesh(line: SiteBoundary, ground: number, scene: Scene): Mesh[] {
  const thickness = line.thickness ?? BOUNDARY_THICKNESS[line.kind];
  if (line.kind !== 'fence' && line.kind !== 'gate') {
    return [
      ribbonMesh(`site-boundary:${line.id}`, line.points, thickness, line.height, ground, scene),
    ];
  }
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
    const part = CreateBox(name, { width: length, depth: width, height }, scene);
    part.position.set(at[0], ground + height / 2, at[1]);
    part.rotation.y = angle;
    return metricBox(part);
  };
  line.points.slice(1).forEach((end, i) => {
    const start = line.points[i];
    const dx = end[0] - start[0],
      dz = end[1] - start[1];
    const length = Math.hypot(dx, dz);
    const angle = -Math.atan2(dz, dx);
    const middle: Point2 = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
    // Panel between the posts, slightly lower so their tops show. A gate's leaf is
    // built apart (`gateLeaf`), because it swings.
    if (line.kind === 'fence')
      parts.push(
        box(`${line.id}-${i}`, length, FENCE_PANEL_DEPTH, line.height - 0.04, middle, angle),
      );
    const count = Math.max(1, Math.ceil(length / FENCE_POST_SPACING));
    for (let k = i === 0 ? 0 : 1; k <= count; k++) {
      const t = k / count;
      posts.push(
        box(
          `${line.id}-${i}-post-${k}`,
          FENCE_POST,
          Math.max(FENCE_POST, thickness),
          line.height,
          [start[0] + dx * t, start[1] + dz * t],
          angle,
        ),
      );
    }
  });
  const postMesh = posts.length ? Mesh.MergeMeshes(posts, true, true)! : undefined;
  if (postMesh) postMesh.name = `site-boundary-posts:${line.id}`;
  if (!parts.length) return [postMesh!];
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

function faceMesh(
  name: string,
  vertices: [number, number, number][],
  face: number[],
  scene: Scene,
  holes: [number, number, number][][] = [],
) {
  const points = face.map((index) => vertices[index]);
  const normal = [0, 0, 0];
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    normal[0] += (a[1] - b[1]) * (a[2] + b[2]);
    normal[1] += (a[2] - b[2]) * (a[0] + b[0]);
    normal[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const dominant = normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs)));
  const rings = [points, ...holes];
  const flat: number[] = [];
  const holeIndices: number[] = [];
  for (const [index, ring] of rings.entries()) {
    if (index > 0) holeIndices.push(flat.length / 2);
    for (const point of ring) {
      const projected = point.filter((_, i) => i !== dominant);
      flat.push(projected[0], projected[1]);
    }
  }
  const data = new VertexData();
  data.positions = rings.flat().flat();
  data.indices = earcut(flat, holeIndices);
  data.normals = [];
  VertexData.ComputeNormals(data.positions, data.indices, data.normals);
  data.uvs = rings.flat().flatMap((point) => planeUv(point, normal));
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  return mesh;
}

/**
 * Height of the roof over a wall strip: the lowest point of the roof faces that cover
 * it. A band cut at the drip edge leaves a slit into the attic wherever the roof
 * overhangs, because the eave sits lower than the roof at the wall plane.
 * The strip is measured between two offsets along the centre line: the band
 * reaches into the corners, where the roof face hangs lower than above the wall.
 */
function roofOverStrip(roofs: SiteRoof[], wall: Wall, from: number, to: number): number {
  let lowest = Number.POSITIVE_INFINITY;
  const span = to - from;
  if (span <= 0) return lowest;
  const steps = Math.max(2, Math.ceil(span / 0.1));
  for (let i = 0; i <= steps; i++) {
    for (const side of [-1, 0, 1]) {
      // Out to the skin's outer face: the band reaches it.
      const [x, z] = alongWall(
        wall,
        from + (i / steps) * span,
        side * (wall.thickness / 2 + SKIN_OUTER_FACE),
      );
      for (const roof of roofs)
        for (const face of roof.faces) {
          if (!pointInOrOnPolygon([x, z], roofFacePlanOutline(roof.vertices, face))) continue;
          const y = roofFaceHeightAt(roof.vertices, face, x, z);
          if (Number.isFinite(y) && y < lowest) lowest = y;
        }
    }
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
      if (corner <= -0.001) start = Math.max(start, Math.min(-corner, cap));
      else if (corner >= length + 0.001) end = Math.max(end, Math.min(corner - length, cap));
    }
  }
  return { start, end };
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
  const materials: PBRMaterial[] = [];
  const site = project.site;
  const result: ExteriorScene = {
    root,
    meshes,
    roofMeshes,
    facadeMeshes,
    boundaryMeshes,
    gates,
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
    m.albedoColor = Color3.FromHexString(color);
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
  const gravel = material('permeable-gravel', '#a9a69c');
  const path = material('garden-path', '#c6bcaa');
  // Garden materials are created on first use: a plot without them links no extra shader.
  const once = <T>(make: () => T) => {
    let value: T | undefined;
    return () => (value ??= make());
  };
  const terrace = once(() => {
    const m = material('terrace-slab', '#b8b0a2');
    m.roughness = 0.85;
    m.backFaceCulling = false;
    return m;
  });
  const fence = once(() => {
    const m = material('garden-fence', '#4b514c');
    m.roughness = 0.6;
    return m;
  });
  // The wire panel: the fence colour, cut out by the mesh texture's alpha.
  const fenceMesh = once(() => {
    const m = material('garden-fence-mesh', '#4b514c');
    m.roughness = 0.6;
    m.albedoTexture = tiled(createFenceMesh(scene), FENCE_MESH_TILE);
    m.useAlphaFromAlbedoTexture = true;
    m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
    m.alphaCutOff = 0.5;
    m.backFaceCulling = false;
    m.twoSidedLighting = true;
    return m;
  });
  // Horizontal slats (PVC, wood): the same cut-out, a lighter grey.
  const fenceSlats = once(() => {
    const m = material('garden-fence-slats', '#6b7072');
    m.roughness = 0.5;
    m.albedoTexture = tiled(createFenceSlats(scene), FENCE_SLATS_TILE);
    m.useAlphaFromAlbedoTexture = true;
    m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
    m.alphaCutOff = 0.5;
    m.backFaceCulling = false;
    m.twoSidedLighting = true;
    return m;
  });
  const hedge = once(() => {
    // The colour lives in the generated leaves; the factor stays white.
    const m = material('hedge', '#ffffff');
    const maps = createHedgeTextures(scene);
    m.albedoTexture = tiled(maps.albedo, HEDGE_TILE);
    m.detailMap.texture = tiled(maps.detail, HEDGE_DETAIL_TILE);
    m.detailMap.isEnabled = true;
    m.detailMap.diffuseBlendLevel = 0.6;
    m.detailMap.roughnessBlendLevel = 0.4;
    m.detailMap.bumpLevel = 1;
    m.roughness = 0.8;
    return m;
  });
  const plaster = material('exterior-render', site.facadeColor ?? DEFAULT_FACADE_COLOR);
  const masonry =
    (project.flues?.length ?? 0) > 0 ? material('chimney-masonry', '#966957') : undefined;
  // The interior plaster grain at twice its tile: a render is coarser than paint.
  plaster.bumpTexture = tiled(textures.renderNormal, 1);
  const roof = material('slate-roof', site.roofColor ?? DEFAULT_ROOF_COLOR);
  roof.bumpTexture = tiled(textures.slateNormal, SLATE_TILE);
  roof.microSurfaceTexture = tiled(textures.slateRoughness, SLATE_TILE);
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
  const lawn = add(
    polygonMesh('parcel-lawn', site.boundary, site.elevation, scene, [level.outline], 1, [1, 1]),
    grass,
    'ground',
  );
  lawn.checkCollisions = true;
  // Each kind floats a few millimetres over the one it is laid on, so an overlap
  // shows the higher kind instead of flickering: lawn < gravel and path < terrace.
  const surfaceLift = { lawn: 0.004, gravel: 0.008, path: 0.008, terrace: 0.012 } as const;
  const surfaceMaterial = (kind: keyof typeof surfaceLift) =>
    kind === 'lawn' ? grass : kind === 'gravel' ? gravel : kind === 'path' ? path : terrace();
  for (const surface of site.surfaces ?? []) {
    const slab = surface.kind === 'terrace' ? (surface.height ?? 0) : 0;
    const top = site.elevation + Math.max(slab, surfaceLift[surface.kind]);
    const mesh = add(
      polygonMesh(
        `site-surface:${surface.id}`,
        surface.polygon,
        top,
        scene,
        [],
        1,
        surface.kind === 'lawn' ? [1, 1] : undefined,
      ),
      surfaceMaterial(surface.kind),
      'ground',
    );
    mesh.checkCollisions = true;
    if (slab > surfaceLift.terrace)
      add(
        prismSides(`site-surface-edge:${surface.id}`, surface.polygon, site.elevation, top, scene),
        terrace(),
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
  for (const line of site.boundaries ?? []) {
    const infill = () => (line.infill === 'slats' ? fenceSlats() : fenceMesh());
    if (line.kind === 'gate') {
      const [posts] = boundaryMesh(line, site.elevation, scene);
      add(posts, fence(), 'boundary').checkCollisions = true;
      const gate = gateLeaf(line, site.elevation, scene);
      add(gate.leaf, infill(), 'boundary');
      gate.pivot.parent = root;
      gate.leaf.parent = gate.pivot;
      // Picked like a door, and solid like one: closed, it bars the path.
      gate.leaf.isPickable = true;
      gate.leaf.checkCollisions = true;
      gate.leaf.metadata = { ...gate.leaf.metadata, kind: 'door', id: gate.id };
      boundaryMeshes.push(posts, gate.leaf);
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
    const [body, posts] = boundaryMesh(resolvedLine, site.elevation, scene);
    add(
      body,
      line.kind === 'wall' ? plaster : line.kind === 'hedge' ? hedge() : infill(),
      'boundary',
    );
    if (posts) add(posts, fence(), 'boundary');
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

  for (const wall of level.walls.filter((w) => w.exterior)) {
    const length = wallLength(wall),
      height = wall.height ?? level.ceilingHeight;
    const normal = wall.thickness / 2 + 0.012;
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
      const [x, z] = alongWall(wall, (start + end) / 2, sign * normal);
      const mesh = add(
        metricBox(
          CreateBox(
            `facade:${wall.id}:${i}`,
            {
              width: end - start,
              height: section.top - bottom,
              depth: 0.018,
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
    const eaveHeight = Math.min(...(site.roofs ?? []).flatMap((r) => r.vertices.map((v) => v[1])));
    const roofHeight = roofOverStrip(site.roofs ?? [], wall, -stretch.start, length + stretch.end);
    const bandTop = Number.isFinite(roofHeight) ? roofHeight : eaveHeight;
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
        // Out to the skin's outer face; the inner face a few millimetres inside the wall, behind
        // the inner face of an upper wall standing on it.
        const [x, z] = alongWall(
          wall,
          from + (section.start + section.end) / 2,
          (sign * (SKIN_OUTER_FACE + BAND_INNER_RECESS)) / 2,
        );
        const band = add(
          metricBox(
            CreateBox(
              merged.length ? `roof-wall-band:${wall.id}:${i}` : `roof-wall-band:${wall.id}`,
              {
                width: section.end - section.start,
                height: section.top - section.bottom,
                depth: wall.thickness + SKIN_OUTER_FACE - BAND_INNER_RECESS,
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
    for (const [i, face] of r.faces.entries())
      roofMeshes.push(
        add(faceMesh(`roof:${r.id}:${i}`, r.vertices, face, scene, holes.get(i)), roof, 'roof'),
      );
    for (const [i, face] of (r.gables ?? []).entries()) {
      const points = outwardGable(
        face.map((index) => r.vertices[index]),
        r.vertices,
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
  }
  for (const flue of project.flues ?? []) {
    const span = flueRoofSpan(project, flue);
    if (!span || !masonry) continue;
    const height = span.top - span.stackBase;
    const stack = add(
      metricBox(
        CreateBox(
          `chimney-stack:${flue.id}`,
          { width: flue.stack, depth: flue.stack, height },
          scene,
        ),
      ),
      masonry,
      'roof',
    );
    stack.position.set(flue.position[0], span.top - height / 2, flue.position[1]);
    roofMeshes.push(stack);
    result.height = Math.max(result.height, span.top);
  }
  roofMeshes.forEach((mesh) => mesh.setEnabled(false));
  for (const mesh of meshes) mesh.freezeWorldMatrix();
  for (const gate of gates) gate.leaf.unfreezeWorldMatrix();
  return result;
}
