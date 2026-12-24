import { project as faceUV } from './beveledBox';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Level, Point2, Room, Wall } from '../model/types';
import { alongWall, pointInPolygon, wallLength } from '../model/geometry';
import { SIDE_SAMPLE, wallFacePaint, wallSideSpans } from '../model/paint';
import type { Materials } from './materials';

/**
 * One solid piece of a wall in the wall's local frame (x along it from `start`, y up from
 * the level datum): its top goes from `from` at `start` to `to` at `end`, flat or under a
 * ceiling slope.
 */
export interface WallPiece {
  start: number;
  end: number;
  bottom: number;
  from: number;
  to: number;
}

/** Paint stands this far off the plaster: enough with the material's depth offset not to flicker. */
export const PAINT_OFFSET = 0.002;

function pickUnclippedHit(scene: Scene, x: number, y: number) {
  const hits = scene.multiPick(
    x,
    y,
    (mesh) =>
      mesh.isEnabled() &&
      mesh.isVisible &&
      // Plan draws a piece of furniture as its symbol only: it still covers the wall behind.
      (mesh.visibility > 0 || mesh.metadata?.kind === 'furniture') &&
      // The zone of a roller shutter: picked over the wall, never drawn.
      mesh.layerMask !== 0 &&
      mesh.metadata?.kind !== 'paint' &&
      mesh.metadata?.kind !== 'furniture-overlay' &&
      (mesh.isPickable || !!mesh.material?.clipPlane),
  );
  return hits
    ?.filter(
      (hit) =>
        hit.pickedPoint &&
        (hit.pickedMesh?.material?.clipPlane?.dotCoordinate(hit.pickedPoint) ?? 0) <= 0,
    )
    .sort((a, b) => a.distance - b.distance)[0];
}

function colorToHex(color: Color3): string {
  const clamp = (value: number) => Math.max(0, Math.min(1, value));
  return new Color3(clamp(color.r), clamp(color.g), clamp(color.b)).toHexString().toLowerCase();
}

export function pickWallFace(
  scene: Scene,
  level: Level,
  wallNodes: ReadonlyMap<string, TransformNode>,
  x: number,
  y: number,
) {
  const hit = pickUnclippedHit(scene, x, y);
  const mesh = hit?.pickedMesh;
  const wall = level.walls.find(
    (wall) => mesh?.parent === wallNodes.get(wall.id) && mesh?.name.startsWith(`wall:${wall.id}:`),
  );
  const normal = hit?.getNormal(true);
  if (wall && hit?.pickedPoint && normal)
    return paintedSideAt(level, wall, [hit.pickedPoint.x, hit.pickedPoint.z], [normal.x, normal.z]);
  return undefined;
}

/**
 * Samples the unlit base hex colour of the clicked 3D wall face or furniture surface,
 * avoiding double-shading from reading already-lit canvas pixels.
 */
export function pickSurfaceColor(
  scene: Scene,
  level: Level,
  wallNodes: ReadonlyMap<string, TransformNode>,
  x: number,
  y: number,
  defaultWallColor: string,
): string | undefined {
  const hit = pickUnclippedHit(scene, x, y);
  const mesh = hit?.pickedMesh;
  if (!mesh || !hit?.pickedPoint) return undefined;
  const wall = level.walls.find(
    (candidate) =>
      mesh.parent === wallNodes.get(candidate.id) && mesh.name.startsWith(`wall:${candidate.id}:`),
  );
  if (wall) {
    const normal = hit.getNormal(true);
    if (!normal) return undefined;
    const face = paintedSideAt(
      level,
      wall,
      [hit.pickedPoint.x, hit.pickedPoint.z],
      [normal.x, normal.z],
    );
    const source = face && level.rooms.find((candidate) => candidate.id === face.roomId);
    if (!face || !source) return undefined;
    return (wallFacePaint(source, face.wallId, face.side) ?? defaultWallColor).toLowerCase();
  }
  if (mesh.metadata?.kind === 'furniture') {
    const material = mesh.material;
    if (material instanceof PBRMaterial) return colorToHex(material.albedoColor.toGammaSpace(true));
    if (material instanceof StandardMaterial) return colorToHex(material.diffuseColor);
  }
  return undefined;
}

function paintedSideAt(level: Level, wall: Wall, point: Point2, normal: Point2) {
  const length = wallLength(wall);
  const dx = (wall.end[0] - wall.start[0]) / length;
  const dz = (wall.end[1] - wall.start[1]) / length;
  const facing = -dz * normal[0] + dx * normal[1];
  if (Math.abs(facing) < 0.9) return;
  const side: 1 | -1 = facing > 0 ? 1 : -1;
  const along = dx * (point[0] - wall.start[0]) + dz * (point[1] - wall.start[1]);
  const sample = alongWall(wall, along, side * (wall.thickness / 2 + SIDE_SAMPLE));
  const room = level.rooms.find((candidate) => pointInPolygon(sample, candidate.polygon));
  return room ? { roomId: room.id, wallId: wall.id, side } : undefined;
}
/** How far along the face a reveal looks for its room: room outlines stop short of corners. */
const REVEAL_REACH = 0.25;
const EPSILON = 1e-4;

type Vec3 = [number, number, number];
interface Surface {
  color: string;
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

const pieceTop = (piece: WallPiece, x: number) => {
  const length = piece.end - piece.start;
  return length > 0
    ? piece.from + ((piece.to - piece.from) * (x - piece.start)) / length
    : piece.from;
};

/** `[from, to]` minus the given intervals. */
function subtract(from: number, to: number, cuts: [number, number][]): [number, number][] {
  let parts: [number, number][] = [[from, to]];
  for (const [a, b] of cuts)
    parts = parts.flatMap(([x, y]): [number, number][] =>
      b <= x || a >= y
        ? [[x, y]]
        : [
            ...(a > x ? [[x, a] as [number, number]] : []),
            ...(b < y ? [[b, y] as [number, number]] : []),
          ],
    );
  return parts.filter(([x, y]) => y - x > EPSILON);
}

function insideWall(point: Point2, wall: Wall): boolean {
  const length = wallLength(wall);
  const dx = (wall.end[0] - wall.start[0]) / length,
    dz = (wall.end[1] - wall.start[1]) / length;
  const px = point[0] - wall.start[0],
    pz = point[1] - wall.start[1];
  const along = px * dx + pz * dz;
  return along >= 0 && along <= length && Math.abs(-px * dz + pz * dx) <= wall.thickness / 2;
}

/**
 * The painted faces of a level: for every wall and every room that carries a `wallColor`,
 * one mesh hugging that room's side of the wall, piece by piece, around the openings. The
 * reveals, soffits and ledges of the openings and the free ends of walls are painted too,
 * each half of their depth in the colour of the room on its side.
 * Named `wall:<id>:paint:<room>`, so the façade cutaway clips it with the wall it covers.
 * Never picked nor collided: the plaster behind keeps those roles.
 */
export function buildWallPaint(
  level: Level,
  scene: Scene,
  materials: Materials,
  wallNodes: ReadonlyMap<string, TransformNode>,
  pieces: ReadonlyMap<string, readonly WallPiece[]>,
): Mesh[] {
  const tiles = buildWallTiles(level, scene, materials, wallNodes, pieces);
  if (!level.rooms.some((room) => room.wallColor || room.wallFaces?.length)) return tiles;
  const meshes: Mesh[] = [];
  for (const wall of level.walls) {
    const node = wallNodes.get(wall.id);
    const wallPieces = pieces.get(wall.id);
    if (!node || !wallPieces?.length) continue;
    const half = wall.thickness / 2 + PAINT_OFFSET;
    const floor = Math.min(...wallPieces.map((piece) => piece.bottom));
    const minStart = Math.min(...wallPieces.map((piece) => piece.start));
    const maxEnd = Math.max(...wallPieces.map((piece) => piece.end));
    const isBuriedEnd = (x: number, direction: -1 | 1, sign: number) =>
      (direction < 0 ? x <= minStart + EPSILON : x >= maxEnd - EPSILON) &&
      level.walls.some(
        (other) =>
          other !== wall &&
          insideWall(alongWall(wall, x + direction * 0.02, (sign * wall.thickness) / 4), other),
      );
    const sample = (sign: number) => sign * (wall.thickness / 2 + SIDE_SAMPLE);
    /** The room facing one side of the wall nearest to `x`. */
    const roomAt = (sign: number, x: number) => {
      let best: { room: Room; distance: number } | undefined;
      for (const span of wallSideSpans(
        level,
        wall,
        x - REVEAL_REACH,
        x + REVEAL_REACH,
        sample(sign),
      )) {
        const distance = Math.max(0, span.start - x, x - span.end);
        if (!best || distance < best.distance) best = { room: span.room, distance };
      }
      return best?.room;
    };

    for (const sign of [-1, 1] as const) {
      const byRoom = new Map<string, Surface>();
      const quad = (room: Room, corners: Vec3[], normal: Vec3) => {
        const color = wallFacePaint(room, wall.id, sign);
        if (!color) return;
        const data = byRoom.get(room.id) ?? {
          color,
          positions: [],
          normals: [],
          uvs: [],
          indices: [],
        };
        byRoom.set(room.id, data);
        const first = data.positions.length / 3;
        for (const corner of corners) {
          data.positions.push(...corner);
          data.normals.push(...normal);
          data.uvs.push(...faceUV(corner, normal));
        }
        data.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
      };
      const z = sign * half;
      for (const piece of wallPieces) {
        for (const span of wallSideSpans(level, wall, piece.start, piece.end, sample(sign))) {
          // A raised room's paint starts at its own floor, not at the lower neighbour's.
          const bottom = Math.max(piece.bottom, span.room.floorOffset ?? 0);
          const top0 = Math.max(pieceTop(piece, span.start), bottom),
            top1 = Math.max(pieceTop(piece, span.end), bottom);
          if (top0 - bottom < EPSILON && top1 - bottom < EPSILON) continue;
          // Overlapping the reveals by the paint offset closes the corner over the bevel,
          // except at a buried junction end where the paint stops flush at the host wall.
          const x0 =
              span.start -
              (span.start - piece.start < EPSILON && !isBuriedEnd(piece.start, -1, sign)
                ? PAINT_OFFSET
                : 0),
            x1 =
              span.end +
              (piece.end - span.end < EPSILON && !isBuriedEnd(piece.end, 1, sign)
                ? PAINT_OFFSET
                : 0);
          quad(
            span.room,
            [
              [x0, bottom - PAINT_OFFSET, z],
              [x1, bottom - PAINT_OFFSET, z],
              [x1, top1, z],
              [x0, top0, z],
            ],
            [0, 0, sign],
          );
        }

        // Reveals: the piece's ends, where no neighbouring piece covers them.
        for (const [x, direction] of [
          [piece.start, -1],
          [piece.end, 1],
        ] as const) {
          const covers = wallPieces
            .filter(
              (other) =>
                other !== piece &&
                Math.abs((direction > 0 ? other.start : other.end) - x) < EPSILON,
            )
            .map((other): [number, number] => [other.bottom, pieceTop(other, x)]);
          const buried = isBuriedEnd(x, direction, sign);
          const room = buried ? undefined : roomAt(sign, x);
          if (!room) continue;
          const bottom = Math.max(piece.bottom, room.floorOffset ?? 0);
          const X = x + direction * PAINT_OFFSET;
          for (const [y0, y1] of subtract(bottom, pieceTop(piece, x), covers))
            quad(
              room,
              [
                [X, y0, 0],
                [X, y0, z],
                [X, y1, z],
                [X, y1, 0],
              ],
              [direction, 0, 0],
            );
        }

        // Soffit under a lintel, ledge over a sill: where no piece rests on them.
        const flat = Math.abs(piece.from - piece.to) < EPSILON;
        const faces: [number, number][] = [];
        if (piece.bottom > floor + EPSILON) faces.push([piece.bottom, -1]);
        if (flat && piece.from < (wall.height ?? level.ceilingHeight) - EPSILON)
          faces.push([piece.from, 1]);
        for (const [y, up] of faces) {
          const covers = wallPieces
            .filter(
              (other) =>
                other !== piece &&
                (up > 0
                  ? Math.abs(other.bottom - y) < EPSILON
                  : Math.abs(other.from - other.to) < EPSILON &&
                    Math.abs(other.from - y) < EPSILON),
            )
            .map((other): [number, number] => [other.start, other.end]);
          const Y = y + up * PAINT_OFFSET;
          for (const [a, b] of subtract(piece.start, piece.end, covers))
            for (const span of wallSideSpans(level, wall, a, b, sample(sign))) {
              if (y < (span.room.floorOffset ?? 0)) continue;
              quad(
                span.room,
                [
                  [span.start, Y, 0],
                  [span.end, Y, 0],
                  [span.end, Y, z],
                  [span.start, Y, z],
                ],
                [0, up, 0],
              );
            }
        }
      }
      for (const [roomId, data] of byRoom) {
        const mesh = new Mesh(`wall:${wall.id}:paint:${roomId}`, scene);
        const vertexData = new VertexData();
        vertexData.positions = data.positions;
        vertexData.normals = data.normals;
        vertexData.uvs = data.uvs;
        vertexData.indices = data.indices;
        vertexData.applyToMesh(mesh);
        mesh.parent = node;
        mesh.material = materials.paint(data.color);
        mesh.isPickable = false;
        mesh.checkCollisions = false;
        mesh.receiveShadows = true;
        mesh.metadata = { kind: 'paint', roomId };
        mesh.freezeWorldMatrix();
        meshes.push(mesh);
      }
    }
  }
  return [...meshes, ...tiles];
}

/** Faïence stands this far in front of the plaster. */
const TILE_THICKNESS = 0.008;

/**
 * The tiled zones of a level (`room.wallTiles`): one mesh per room and wall, named
 * `wall:<id>:tiles:<room>` so the cutaway clips it with its wall, around the openings and
 * under a sloping wall top. Reveals keep the room's plaster or paint.
 */
function buildWallTiles(
  level: Level,
  scene: Scene,
  materials: Materials,
  wallNodes: ReadonlyMap<string, TransformNode>,
  pieces: ReadonlyMap<string, readonly WallPiece[]>,
): Mesh[] {
  const meshes: Mesh[] = [];
  for (const room of level.rooms) {
    const byWall = new Map<string, NonNullable<Room['wallTiles']>>();
    for (const zone of room.wallTiles ?? [])
      byWall.set(zone.wallId, [...(byWall.get(zone.wallId) ?? []), zone]);
    for (const [wallId, zones] of byWall) {
      const wall = level.walls.find((w) => w.id === wallId);
      const node = wallNodes.get(wallId);
      const wallPieces = pieces.get(wallId);
      if (!wall || !node || !wallPieces?.length) continue;
      const floor = room.floorOffset ?? 0;
      // One material per tile finish, so a wall's zones of one finish share a mesh.
      const byFinish = new Map<string, { zones: typeof zones; finish: (typeof zones)[number] }>();
      for (const zone of zones) {
        const key = `${zone.color}:${zone.length}:${zone.width}:${zone.surface ?? ''}:${zone.groutColor ?? ''}`;
        const entry = byFinish.get(key) ?? { zones: [], finish: zone };
        entry.zones.push(zone);
        byFinish.set(key, entry);
      }
      let part = 0;
      for (const { zones: group, finish } of byFinish.values()) {
        const positions: number[] = [],
          normals: number[] = [],
          uvs: number[] = [],
          indices: number[] = [];
        for (const zone of group) {
          const z = zone.side * (wall.thickness / 2 + TILE_THICKNESS);
          for (const piece of wallPieces) {
            const x0 = Math.max(piece.start, zone.from),
              x1 = Math.min(piece.end, zone.to);
            if (x1 - x0 < EPSILON) continue;
            const bottom = Math.max(piece.bottom, floor + zone.bottom);
            const top0 = Math.min(pieceTop(piece, x0), floor + zone.top),
              top1 = Math.min(pieceTop(piece, x1), floor + zone.top);
            if (top0 - bottom < EPSILON && top1 - bottom < EPSILON) continue;
            const first = positions.length / 3;
            for (const [x, y] of [
              [x0, bottom],
              [x1, bottom],
              [x1, Math.max(top1, bottom)],
              [x0, Math.max(top0, bottom)],
            ]) {
              positions.push(x, y, z);
              normals.push(0, 0, zone.side);
              uvs.push(x, y);
            }
            indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
          }
        }
        if (!indices.length) continue;
        const mesh = new Mesh(
          part++ ? `wall:${wallId}:tiles:${room.id}:${part}` : `wall:${wallId}:tiles:${room.id}`,
          scene,
        );
        const vertexData = new VertexData();
        vertexData.positions = positions;
        vertexData.normals = normals;
        vertexData.uvs = uvs;
        vertexData.indices = indices;
        vertexData.applyToMesh(mesh);
        mesh.parent = node;
        mesh.material = materials.wallTiles({
          color: finish.color,
          length: finish.length,
          width: finish.width,
          ...(finish.surface ? { surface: finish.surface } : {}),
          ...(finish.groutColor ? { groutColor: finish.groutColor } : {}),
        });
        mesh.isPickable = false;
        mesh.checkCollisions = false;
        mesh.receiveShadows = true;
        mesh.metadata = { kind: 'tiles', roomId: room.id };
        mesh.freezeWorldMatrix();
        meshes.push(mesh);
      }
    }
  }
  return meshes;
}
