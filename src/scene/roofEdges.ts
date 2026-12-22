import {
  alongWall,
  pointInPolygon,
  roofFaceHeightAt,
  roofFacePlanOutline,
  wallLength,
} from '../model/geometry';
import type { Level, Point2, SiteRoof } from '../model/types';

type Point3 = [number, number, number];

/** How far an eave and a gable end stand out from the façade when the plan draws no overhang. */
export const EAVE_OVERHANG = 0.3;
export const VERGE_OVERHANG = 0.12;
/** From the covering's edge down to the soffit. */
export const EAVE_BOX = 0.16;
/** A plan whose roof already stands out this far keeps its own overhang. */
const DECLARED_OVERHANG = 0.1;
const NEAR = 0.01;

/** Outer face of an exterior wall, seen from above, with its openings. */
export interface WallSkin {
  a: Point2;
  b: Point2;
  normal: Point2;
  openings: { start: number; end: number; bottom: number; top: number }[];
  /** Whether it stands on the ground floor, and can carry a downpipe to the ground. */
  grounded: boolean;
}

/** A stretch of roof edge over one wall skin; `depth` runs from the finished edge to the skin. */
export interface EdgeSpan {
  start: number;
  end: number;
  depth: number;
  skin: WallSkin;
  /** Where the wall itself stops, when the soffit runs on past its corner. */
  wallStart: number;
  wallEnd: number;
}

/** An outer edge of the covering. `a`→`b` is as drawn in the plan, `from`→`to` with its overhang. */
export interface RoofRim {
  kind: 'eave' | 'verge' | 'top';
  a: Point3;
  b: Point3;
  from: Point3;
  to: Point3;
  /** Horizontal, away from the roof. */
  normal: Point2;
  /** Rise of the covering per metre inwards. */
  rise: number;
  extension: number;
  /** Plan shift of each end per metre outwards, so that neighbours meet in a miter. */
  miterFrom: Point2;
  miterTo: Point2;
  /** An end that meets no other eave needs closing. */
  openFrom: boolean;
  openTo: boolean;
  spans: EdgeSpan[];
}

/** A line shared by two slopes, with the directions running down (or up) each of them. */
export interface RoofSeam {
  kind: 'ridge' | 'valley';
  from: Point3;
  to: Point3;
  sides: { across: Point3; normal: Point3 }[];
}

interface Face {
  points: Point3[];
  outline: Point2[];
  gradient: Point2;
  height: (x: number, z: number) => number;
  group: number;
}
interface Piece {
  face: number;
  a: Point3;
  b: Point3;
  other?: number;
  abuts: boolean;
}

const plan = (p: Point3): Point2 => [p[0], p[2]];
const distance = (a: Point2, b: Point2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lerp = (a: Point3, b: Point3, t: number): Point3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
/** Outward normal of an edge of a face whose plan outline has a positive signed area. */
function outward(a: Point3, b: Point3): Point2 {
  const length = distance(plan(a), plan(b)) || 1;
  return [(b[2] - a[2]) / length, -(b[0] - a[0]) / length];
}
const dot = (a: Point2, b: Point2) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Point2, b: Point2) => a[0] * b[1] - a[1] * b[0];

function readFaces(roofs: SiteRoof[]): Face[] {
  const faces: Face[] = [];
  for (const roof of roofs)
    for (const indices of roof.faces) {
      let points = indices.map((i) => roof.vertices[i] as Point3);
      const area = points.reduce((sum, p, i) => {
        const q = points[(i + 1) % points.length];
        return sum + p[0] * q[2] - q[0] * p[2];
      }, 0);
      if (Math.abs(area) < 1e-4) continue;
      if (area < 0) points = [...points].reverse();
      const height = (x: number, z: number) => roofFaceHeightAt(roof.vertices, indices, x, z);
      const [x, , z] = points[0];
      const y = height(x, z);
      faces.push({
        points,
        outline: roofFacePlanOutline(roof.vertices, indices),
        gradient: [height(x + 1, z) - y, height(x, z + 1) - y],
        height,
        group: faces.length,
      });
    }
  return faces;
}

/** Splits every face edge where another face starts or stops touching it. */
function splitEdges(faces: Face[]): Piece[] {
  const pieces: Piece[] = [];
  faces.forEach((face, index) => {
    face.points.forEach((a, i) => {
      const b = face.points[(i + 1) % face.points.length];
      const length = distance(plan(a), plan(b));
      if (length < NEAR) return;
      const along: Point2 = [(b[0] - a[0]) / length, (b[2] - a[2]) / length];
      const normal = outward(a, b);
      const cuts = [0, length];
      faces.forEach((other, j) => {
        if (j === index) return;
        other.points.forEach((c, k) => {
          const d = other.points[(k + 1) % other.points.length];
          const side = [c, d].map((p) => dot([p[0] - a[0], p[2] - a[2]], normal));
          const at = [c, d].map((p) => dot([p[0] - a[0], p[2] - a[2]], along));
          if (Math.abs(side[0]) < NEAR) cuts.push(at[0]);
          if (Math.abs(side[1]) < NEAR) cuts.push(at[1]);
          if (side[0] * side[1] < 0)
            cuts.push(at[0] + ((at[1] - at[0]) * side[0]) / (side[0] - side[1]));
        });
      });
      const sorted = cuts.filter((t) => t >= 0 && t <= length).sort((p, q) => p - q);
      const stops = sorted.filter((t, k) => k === 0 || t - sorted[k - 1] > NEAR);
      if (length - stops[stops.length - 1] <= NEAR) stops[stops.length - 1] = length;
      for (let k = 1; k < stops.length; k++) {
        const middle = lerp(a, b, (stops[k - 1] + stops[k]) / 2 / length);
        const probe: Point2 = [middle[0] + normal[0] * 0.03, middle[2] + normal[1] * 0.03];
        const other = faces.findIndex(
          (candidate, j) =>
            j !== index &&
            pointInPolygon(probe, candidate.outline) &&
            Math.abs(candidate.height(...plan(middle)) - middle[1]) < 0.02,
        );
        // Another slope just above or across this edge: the edge is not seen.
        const abuts = faces.some(
          (candidate, j) =>
            j !== index &&
            pointInPolygon(probe, candidate.outline) &&
            candidate.height(...probe) > middle[1] - 0.3 &&
            candidate.height(...probe) < middle[1] + 2,
        );
        pieces.push({
          face: index,
          a: lerp(a, b, stops[k - 1] / length),
          b: lerp(a, b, stops[k] / length),
          other: other < 0 ? undefined : other,
          abuts,
        });
      }
    });
  });
  return pieces;
}

/** Faces of one slope cut in several pieces count as one. */
function groupCoplanar(faces: Face[], pieces: Piece[]) {
  for (const { face, other, a } of pieces) {
    if (other === undefined) continue;
    const [p, q] = [faces[face], faces[other]];
    if (p.group === q.group) continue;
    if (Math.hypot(p.gradient[0] - q.gradient[0], p.gradient[1] - q.gradient[1]) > 1e-3) continue;
    if (Math.abs(p.height(...plan(a)) - q.height(...plan(a))) > 2e-3) continue;
    const from = q.group;
    for (const candidate of faces) if (candidate.group === from) candidate.group = p.group;
  }
}

/** Outer faces of every exterior wall, `offset` being the façade render's thickness. */
export function wallSkins(levels: Level[], ground: Level, offset: number): WallSkin[] {
  return levels.flatMap((level) =>
    level.walls
      .filter((wall) => wall.exterior && wallLength(wall) > NEAR)
      .map((wall) => {
        const length = wallLength(wall);
        const half = wall.thickness / 2;
        const sign = pointInPolygon(alongWall(wall, length / 2, half + 0.037), level.outline)
          ? -1
          : 1;
        // Walls joined on their centre lines leave the corner to the façade's length.
        const reach = (at: number) =>
          pointInPolygon(alongWall(wall, at), level.outline) ? half : 0;
        const before = reach(-half * 0.9);
        const a = alongWall(wall, -before, sign * (half + offset));
        const b = alongWall(wall, length + reach(length + half * 0.9), sign * (half + offset));
        const [cx, cz] = alongWall(wall, length / 2);
        const [sx, sz] = alongWall(wall, length / 2, sign * half);
        const base = level.elevation - ground.elevation;
        return {
          a,
          b,
          normal: [(sx - cx) / half, (sz - cz) / half] as Point2,
          grounded: level === ground,
          openings: (wall.openings ?? []).map((opening) => ({
            start: opening.offset + before,
            end: opening.offset + opening.width + before,
            bottom: base + (opening.sill ?? 0),
            top: base + (opening.sill ?? 0) + opening.height,
          })),
        };
      }),
  );
}

/** What stands under an edge: the outermost wall skin on each stretch of it. */
function skinsUnder(a: Point3, b: Point3, normal: Point2, skins: WallSkin[]) {
  const length = distance(plan(a), plan(b));
  const along: Point2 = [(b[0] - a[0]) / length, (b[2] - a[2]) / length];
  const near = skins.flatMap((skin) => {
    if (dot(skin.normal, normal) < 0.98) return [];
    const overhang = dot([a[0] - skin.a[0], a[2] - skin.a[1]], normal);
    if (overhang < -0.5 || overhang > 1.5) return [];
    const at = [skin.a, skin.b].map((p) => dot([p[0] - a[0], p[1] - a[2]], along));
    const start = Math.max(0, Math.min(...at)),
      end = Math.min(length, Math.max(...at));
    return end - start > 0.05 ? [{ start, end, overhang, skin }] : [];
  });
  const stops = [...new Set(near.flatMap(({ start, end }) => [start, end]))].sort((p, q) => p - q);
  const spans: { start: number; end: number; overhang: number; skin: WallSkin }[] = [];
  for (let i = 1; i < stops.length; i++) {
    const [start, end] = [stops[i - 1], stops[i]];
    if (end - start < NEAR) continue;
    const over = near.filter((n) => n.start <= start + NEAR && n.end >= end - NEAR);
    if (!over.length) continue;
    // Walls of two storeys in one plane: the ground floor's comes first and stays.
    const outer = over.reduce((p, q) => (q.overhang < p.overhang - 1e-3 ? q : p));
    const last = spans.at(-1);
    if (last?.skin === outer.skin && start - last.end < NEAR) last.end = end;
    else spans.push({ start, end, overhang: outer.overhang, skin: outer.skin });
  }
  return spans;
}

/** Two roofs side by side share one gutter: their aligned eaves become one edge. */
function joinRims(rims: RoofRim[]): RoofRim[] {
  const left = [...rims];
  const joined: RoofRim[] = [];
  while (left.length) {
    let rim = left.shift()!;
    for (;;) {
      const next = left.findIndex(
        (other) =>
          rim.kind === 'eave' &&
          other.kind === 'eave' &&
          dot(other.normal, rim.normal) > 0.9999 &&
          Math.abs(other.rise - rim.rise) < 1e-3 &&
          (Math.hypot(...other.from.map((v, i) => v - rim.to[i])) < NEAR ||
            Math.hypot(...other.to.map((v, i) => v - rim.from[i])) < NEAR),
      );
      if (next < 0) break;
      const [other] = left.splice(next, 1);
      const [p, q] =
        Math.hypot(...other.from.map((v, i) => v - rim.to[i])) < NEAR ? [rim, other] : [other, rim];
      const shift = distance(plan(p.from), plan(p.to));
      const moved = q.spans.map((span) => ({
        ...span,
        start: span.start + shift,
        end: span.end + shift,
        wallStart: span.wallStart + shift,
        wallEnd: span.wallEnd + shift,
      }));
      rim = { ...p, b: q.b, to: q.to, spans: [...p.spans, ...moved] };
    }
    joined.push(rim);
  }
  return joined;
}

/** Reads the outer edges and the seams of a set of roofs, whatever faces the plan cut them into. */
export function roofEdges(
  roofs: SiteRoof[],
  skins: WallSkin[],
): { rims: RoofRim[]; seams: RoofSeam[] } {
  const faces = readFaces(roofs);
  const pieces = splitEdges(faces);
  groupCoplanar(faces, pieces);
  const groupOf = (index: number) => faces[index].group;
  const visible = pieces.filter(
    (p) => p.other === undefined || groupOf(p.other) !== groupOf(p.face),
  );

  const edges = visible
    .filter((piece) => piece.other === undefined && !piece.abuts)
    .map((piece) => {
      const { gradient } = faces[piece.face];
      const normal = outward(piece.a, piece.b);
      const length = distance(plan(piece.a), plan(piece.b));
      const rise = -dot(gradient, normal);
      const level = Math.abs(piece.a[1] - piece.b[1]) / length < 0.01;
      const kind: RoofRim['kind'] = !level ? 'verge' : rise > 0.02 ? 'eave' : 'top';
      const under = skinsUnder(piece.a, piece.b, normal, skins);
      const declared = under.length ? Math.min(...under.map((s) => s.overhang)) : 0;
      const wanted = kind === 'eave' ? EAVE_OVERHANG : VERGE_OVERHANG;
      let extension = !under.length || declared >= DECLARED_OVERHANG ? 0 : wanted - declared;
      if (kind === 'eave')
        for (const { skin } of under)
          for (const { bottom, top } of skin.openings)
            if (bottom < piece.a[1] - 0.1)
              extension = Math.min(extension, (piece.a[1] - EAVE_BOX - 0.03 - top) / rise);
      return { piece, normal, rise, kind, under, extension: Math.max(0, extension) };
    });
  type Edge = (typeof edges)[number];

  // Eaves on either side of a hip drop by the same height, or their corners would not meet.
  const touches = (p: Edge, q: Edge) =>
    [p.piece.a, p.piece.b].some((c) =>
      [q.piece.a, q.piece.b].some(
        (d) => distance(plan(c), plan(d)) < NEAR && Math.abs(c[1] - d[1]) < NEAR,
      ),
    );
  const eaves = edges.filter((edge) => edge.kind === 'eave');
  for (let pass = 0; pass < eaves.length; pass++) {
    let changed = false;
    for (const p of eaves)
      for (const q of eaves) {
        if (p === q || !touches(p, q)) continue;
        const drop = Math.min(p.extension * p.rise, q.extension * q.rise);
        if (p.extension * p.rise > drop + 1e-6) {
          p.extension = drop / p.rise;
          changed = true;
        }
      }
    if (!changed) break;
  }

  /** Where an edge ends once moved outwards: on its neighbour's own moved line. */
  const corner = (edge: Edge, end: 'a' | 'b'): Point3 => {
    const { piece, normal, extension } = edge;
    const at = piece[end];
    const straight: Point2 = [at[0] + normal[0] * extension, at[2] + normal[1] * extension];
    const face = faces[piece.face];
    const next = visible.find(
      (other) =>
        other !== piece &&
        groupOf(other.face) === face.group &&
        distance(plan(end === 'b' ? other.a : other.b), plan(at)) < NEAR,
    );
    let [x, z] = straight;
    if (next) {
      const other = outward(next.a, next.b);
      const turn = cross(normal, other);
      const shift = edges.find((candidate) => candidate.piece === next)?.extension ?? 0;
      if (Math.abs(turn) > 0.1) {
        const moved: Point2 = [
          at[0] + (extension * other[1] - shift * normal[1]) / turn,
          at[2] + (shift * normal[0] - extension * other[0]) / turn,
        ];
        if (distance(moved, plan(at)) < 1.5) [x, z] = moved;
      }
    }
    // The covering is a plane: its height past the drawn outline follows its slope.
    const y = at[1] + (x - at[0]) * face.gradient[0] + (z - at[2]) * face.gradient[1];
    return [x, y, z];
  };

  const drawn = edges.map((edge): RoofRim => {
    const { piece, normal, rise, kind, extension } = edge;
    const from = corner(edge, 'a');
    const to = corner(edge, 'b');
    const length = distance(plan(from), plan(to)) || 1;
    const along: Point2 = [(to[0] - from[0]) / length, (to[2] - from[2]) / length];
    const shift = dot([piece.a[0] - from[0], piece.a[2] - from[2]], along);
    const spans = edge.under.map(({ start, end, overhang, skin }) => ({
      start: Math.max(0, start + shift),
      end: Math.min(length, end + shift),
      wallStart: Math.max(0, start + shift),
      wallEnd: Math.min(length, end + shift),
      depth: overhang + extension,
      skin,
    }));
    // The soffit also covers the corner past the last wall.
    if (spans.length) {
      if (spans[0].start < 1) spans[0].start = 0;
      if (length - spans[spans.length - 1].end < 1) spans[spans.length - 1].end = length;
    }
    return {
      kind,
      a: piece.a,
      b: piece.b,
      from,
      to,
      normal,
      rise,
      extension,
      miterFrom: normal,
      miterTo: normal,
      openFrom: true,
      openTo: true,
      spans,
    };
  });
  const rims = joinRims(drawn);
  const gutters = rims.filter((rim) => rim.kind === 'eave');
  for (const rim of gutters)
    for (const end of ['from', 'to'] as const) {
      const other = gutters.find(
        (candidate) =>
          candidate !== rim &&
          [candidate.from, candidate.to].some(
            (p) => distance(plan(p), plan(rim[end])) < 0.02 && Math.abs(p[1] - rim[end][1]) < 0.02,
          ),
      );
      if (!other) continue;
      const facing = 1 + dot(rim.normal, other.normal);
      if (facing < 0.2) continue;
      const miter: Point2 = [
        (rim.normal[0] + other.normal[0]) / facing,
        (rim.normal[1] + other.normal[1]) / facing,
      ];
      if (end === 'from') Object.assign(rim, { miterFrom: miter, openFrom: false });
      else Object.assign(rim, { miterTo: miter, openTo: false });
    }

  const seams: RoofSeam[] = [];
  const outerEnd = (at: Point3): Point3 => {
    for (const rim of rims) {
      if (distance(plan(rim.a), plan(at)) < NEAR && Math.abs(rim.a[1] - at[1]) < NEAR)
        return rim.from;
      if (distance(plan(rim.b), plan(at)) < NEAR && Math.abs(rim.b[1] - at[1]) < NEAR)
        return rim.to;
    }
    return at;
  };
  for (const piece of visible) {
    if (piece.other === undefined || piece.other < piece.face) continue;
    const normal = outward(piece.a, piece.b);
    const slopes = [
      { into: [-normal[0], -normal[1]] as Point2, gradient: faces[piece.face].gradient },
      { into: normal, gradient: faces[piece.other].gradient },
    ];
    const bend = slopes.reduce((sum, s) => sum + dot(s.gradient, s.into), 0);
    if (Math.abs(bend) < 0.02) continue;
    const from = outerEnd(piece.a),
      to = outerEnd(piece.b);
    const run = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const size = Math.hypot(...run) || 1;
    seams.push({
      kind: bend < 0 ? 'ridge' : 'valley',
      from,
      to,
      sides: slopes.map(({ into, gradient }) => {
        const down = [into[0], dot(gradient, into), into[1]];
        const back = down.reduce((sum, v, i) => sum + (v * run[i]) / size, 0);
        const flat = down.map((v, i) => v - (back * run[i]) / size);
        const width = Math.hypot(...flat);
        const up = Math.hypot(gradient[0], 1, gradient[1]);
        return {
          across: flat.map((v) => v / width) as Point3,
          normal: [-gradient[0] / up, 1 / up, -gradient[1] / up],
        };
      }),
    });
  }
  return { rims, seams };
}
