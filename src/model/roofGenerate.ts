import {
  ceilingHeightAt,
  clip,
  convexDifference,
  HABITABLE_HEIGHT,
  isWalkableRoom,
  type Linear,
} from './ceiling';
import { headroomCandidates, standsUpright } from './roomViewpoint';
import {
  alongWall,
  distanceToPolygonBoundary,
  groundLevel,
  pointInPolygon,
  polygonArea,
  resolveRoofVent,
  resolveRoofWindow,
  roofCeilingDrop,
  roofUnder,
} from './geometry';
import {
  addDormer,
  boxesOverlap,
  dormerOutline,
  dormerShape,
  removeDormer,
  restoreRooms,
} from './roofDormer';
import { MAX_ROOF_VENTS } from './schema';
import { validateProject } from './validate';
import { VISITOR_CLEARANCE } from './visitor';
import type {
  CeilingSlope,
  HouseProject,
  Level,
  Point2,
  ProjectSite,
  RoofVent,
  RoofWindow,
  Room,
  SiteRoof,
} from './types';

export type RoofType = 'gable' | 'hip' | 'shed' | 'flat';
export type RidgeAxis = 'x' | 'z';

export const ROOF_TYPES: Record<RoofType, string> = {
  gable: '2 pans',
  hip: '4 pans',
  shed: '1 pan',
  flat: 'Toit plat',
};

export const VENT_LABELS: [RoofVent['kind'], string][] = [
  ['slate', 'Chatière'],
  ['outlet', 'Sortie de ventilation'],
];

export interface RoofSettings {
  type: RoofType;
  /** Pitch of every slope, in degrees (0 for flat roofs). */
  pitch: number;
  /** Ridge of the main wing; `auto` follows its long side, or the side its first wing joins. */
  ridge: RidgeAxis | 'auto';
  /** Eave height above the ground floor, in metres. */
  eave: number;
  eaveOverhang?: number;
  gableOverhang?: number;
  /** From the covering's top to the attic ceiling under it, square to the slope, in metres. */
  thickness?: number;
  /** For `shed`: flips the high side to the opposite edge of the plan. */
  shedFlipped?: boolean;
  /** A free end that differs from `type`: a gable on a hipped roof, a hip on a gabled one. */
  ends?: Partial<Record<string, 'gable' | 'hip'>>;
}

/** A free end of a wing, named `<wing>-<side>`: wing 1 is the main body, sides by compass. */
export interface RoofEnd {
  key: string;
  wing: number;
  side: 'north' | 'south' | 'west' | 'east';
  end: 'gable' | 'hip';
}

/** Along a ridge running x, its ends face west then east; running z, north then south. */
const END_SIDES = { x: ['west', 'east'], z: ['north', 'south'] } as const;

/** How far below the covering the attic ceiling stands, vertically. */
export const ceilingDrop = (settings: RoofSettings) =>
  roofCeilingDrop(settings.thickness, Math.tan((settings.pitch * Math.PI) / 180));

export const DEFAULT_ROOF_OVERHANG = { eaveOverhang: 0.4, gableOverhang: 0.2 };
/** Covering, rafters and insulated ceiling of a new roof, square to the slope. */
export const DEFAULT_ROOF_THICKNESS = 0.3;

/** A common roof window, 78 × 98 cm. */
export const ROOF_WINDOW_SIZE = { width: 0.78, height: 0.98 };
/** Generated roofs are named after this prefix, one per wing. */
const ROOF_ID = 'toit';

interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
type End = 'gable' | 'hip' | 'open';

const EPS = 1e-6;
const area = (r: Rect) => (r.x1 - r.x0) * (r.z1 - r.z0);
const topLevel = (project: HouseProject) =>
  [...project.levels].sort((a, b) => a.elevation - b.elevation).at(-1)!;

/** Eave on the top level's walls: its floor plus its ceiling height. */
export function defaultEave(project: HouseProject) {
  const top = topLevel(project);
  return top.elevation + top.ceilingHeight;
}

/**
 * Splits a rectilinear outline into disjoint rectangles, largest first: the main body,
 * then its wings. Refuses an outline with a slanted side.
 */
export function splitIntoRectangles(outline: Point2[]): Rect[] {
  for (let i = 0; i < outline.length; i++) {
    const [a, b] = [outline[i], outline[(i + 1) % outline.length]];
    if (Math.abs(a[0] - b[0]) > EPS && Math.abs(a[1] - b[1]) > EPS)
      throw new Error(
        'Le toit se génère sur un contour à angles droits, aligné sur le plan : un mur en biais l’en empêche.',
      );
  }
  const unique = (values: number[]) =>
    [...values].sort((a, b) => a - b).filter((v, i, all) => i === 0 || v - all[i - 1] > EPS);
  const xs = unique(outline.map((p) => p[0]));
  const zs = unique(outline.map((p) => p[1]));
  const [nx, nz] = [xs.length - 1, zs.length - 1];
  if (nx * nz > 900) throw new Error('Ce contour a trop d’angles pour générer un toit.');
  const free = Array.from({ length: nx }, (_, i) =>
    Array.from({ length: nz }, (_, j) =>
      pointInPolygon([(xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2], outline),
    ),
  );
  const rects: Rect[] = [];
  for (;;) {
    let best: [number, number, number, number] | undefined;
    let bestArea = 0;
    for (let i0 = 0; i0 < nx; i0++)
      for (let j0 = 0; j0 < nz; j0++) {
        if (!free[i0][j0]) continue;
        let j1Max = nz;
        for (let i1 = i0; i1 < nx && free[i1][j0]; i1++) {
          let j1 = j0;
          while (j1 < j1Max && free[i1][j1]) j1++;
          j1Max = j1;
          const a = (xs[i1 + 1] - xs[i0]) * (zs[j1Max] - zs[j0]);
          if (a > bestArea + EPS) [best, bestArea] = [[i0, i1, j0, j1Max - 1], a];
        }
      }
    if (!best) break;
    const [i0, i1, j0, j1] = best;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) free[i][j] = false;
    rects.push({ x0: xs[i0], x1: xs[i1 + 1], z0: zs[j0], z1: zs[j1 + 1] });
  }
  return rects;
}

/** The edge two rectangles share, if any: its axis and its span. */
function sharedEdge(
  a: Rect,
  b: Rect,
): { axis: RidgeAxis; at: number; from: number; to: number } | undefined {
  const overlap = (p0: number, p1: number, q0: number, q1: number) =>
    [Math.max(p0, q0), Math.min(p1, q1)] as const;
  for (const [ea, eb] of [
    [a.x1, b.x0],
    [a.x0, b.x1],
  ])
    if (Math.abs(ea - eb) < EPS) {
      const [from, to] = overlap(a.z0, a.z1, b.z0, b.z1);
      if (to - from > EPS) return { axis: 'z', at: ea, from, to };
    }
  for (const [ea, eb] of [
    [a.z1, b.z0],
    [a.z0, b.z1],
  ])
    if (Math.abs(ea - eb) < EPS) {
      const [from, to] = overlap(a.x0, a.x1, b.x0, b.x1);
      if (to - from > EPS) return { axis: 'x', at: ea, from, to };
    }
  return undefined;
}

/**
 * One wing's roof: the ridge along `axis`, at `top` over the middle of the wing, each end
 * gabled, hipped, or left open where it hides inside a bigger roof.
 */
function wingRoof(
  id: string,
  r: Rect,
  axis: RidgeAxis,
  type: RoofType,
  slope: number,
  eave: number,
  ends: [End, End],
  eaveOverhang: number,
  endOverhang: [number, number],
  shedFlipped = false,
): SiteRoof {
  const [u0, u1, v0, v1] = axis === 'x' ? [r.x0, r.x1, r.z0, r.z1] : [r.z0, r.z1, r.x0, r.x1];
  const point = (u: number, v: number, y: number): [number, number, number] =>
    axis === 'x' ? [u, y, v] : [v, y, u];
  const vertices: [number, number, number][] = [];
  const at = (u: number, v: number, y: number) => {
    const p = point(u, v, y);
    const found = vertices.findIndex(
      (q) =>
        Math.abs(q[0] - p[0]) < EPS && Math.abs(q[1] - p[1]) < EPS && Math.abs(q[2] - p[2]) < EPS,
    );
    if (found >= 0) return found;
    vertices.push(p);
    return vertices.length - 1;
  };
  const faces: number[][] = [];
  const gables: number[][] = [];
  const [coverStart, coverEnd] = [u0 - endOverhang[0], u1 + endOverhang[1]];
  const [near, far] = [v0 - eaveOverhang, v1 + eaveOverhang];
  const low = eave - eaveOverhang * slope;
  if (type === 'flat') {
    faces.push([
      at(coverStart, near, eave),
      at(coverEnd, near, eave),
      at(coverEnd, far, eave),
      at(coverStart, far, eave),
    ]);
    return { id, vertices, faces };
  }
  if (type === 'shed') {
    const top = eave + (v1 - v0) * slope;
    const high = top + eaveOverhang * slope;
    if (!shedFlipped) {
      // The high side is the top or left side of the plan.
      const [a, b, c, d] = [at(u0, v0, top), at(u1, v0, top), at(u1, v1, eave), at(u0, v1, eave)];
      const [a0, b0] = [at(u0, v0, eave), at(u1, v0, eave)];
      faces.push([
        at(coverStart, near, high),
        at(coverEnd, near, high),
        at(coverEnd, far, low),
        at(coverStart, far, low),
      ]);
      gables.push([a0, b0, b, a], [d, a0, a], [c, b, b0]);
    } else {
      // Flipped: the high side is the bottom or right side of the plan.
      const [a, b, c, d] = [at(u0, v0, eave), at(u1, v0, eave), at(u1, v1, top), at(u0, v1, top)];
      const [c0, d0] = [at(u1, v1, eave), at(u0, v1, eave)];
      faces.push([
        at(coverStart, near, low),
        at(coverEnd, near, low),
        at(coverEnd, far, high),
        at(coverStart, far, high),
      ]);
      gables.push([d0, c0, c, d], [a, d0, d], [b, c, c0]);
    }
    return { id, vertices, faces, gables };
  }
  const half = (v1 - v0) / 2;
  const vm = (v0 + v1) / 2;
  const top = eave + half * slope;
  const r0 = ends[0] === 'hip' ? u0 + half : u0;
  const r1 = ends[1] === 'hip' ? u1 - half : u1;
  if (r1 < r0 - EPS) throw new Error('Cette aile est trop courte pour un toit à 4 pans.');
  const [a, b, c, d] = [at(u0, v0, eave), at(u1, v0, eave), at(u1, v1, eave), at(u0, v1, eave)];
  const [p, q] = [at(r0, vm, top), at(r1, vm, top)];
  const [aa, bb, cc, dd] = [
    at(coverStart, near, low),
    at(coverEnd, near, low),
    at(coverEnd, far, low),
    at(coverStart, far, low),
  ];
  const pp = ends[0] === 'gable' ? at(coverStart, vm, top) : p;
  const qq = ends[1] === 'gable' ? at(coverEnd, vm, top) : q;
  const strip = (face: number[]) => face.filter((v, i) => face.indexOf(v) === i);
  faces.push(strip([aa, bb, qq, pp]), strip([cc, dd, pp, qq]));
  if (ends[0] === 'hip') faces.push([dd, aa, p]);
  else if (ends[0] === 'gable') gables.push([d, a, p]);
  if (ends[1] === 'hip') faces.push([bb, cc, q]);
  else if (ends[1] === 'gable') gables.push([b, c, q]);
  return { id, vertices, faces, gables };
}

/**
 * Roofs over an outline: one per rectangular wing. A wing joining the long side of a bigger
 * one runs its ridge across that side and reaches into it up to its ridge line, so the
 * bigger roof hides its inner end and the two meet in valleys.
 */
export const generateRoofs = (outline: Point2[], settings: RoofSettings): SiteRoof[] =>
  buildWings(outline, settings);

/** The free ends the roof over `outline` has, each a gable or a hip. */
export function roofEnds(outline: Point2[], settings: RoofSettings): RoofEnd[] {
  const listed: RoofEnd[] = [];
  buildWings(outline, settings, listed);
  return listed;
}

function buildWings(outline: Point2[], settings: RoofSettings, listed?: RoofEnd[]): SiteRoof[] {
  const flat = settings.type === 'flat';
  if (!flat && !(settings.pitch >= 5 && settings.pitch <= 60))
    throw new Error('La pente doit être comprise entre 5 et 60°.');
  if (!(settings.eave > 0)) throw new Error('La hauteur de l’égout doit être positive.');
  const { eaveOverhang = 0, gableOverhang = 0 } = settings;
  if (![eaveOverhang, gableOverhang].every((size) => Number.isFinite(size) && size >= 0))
    throw new Error('Le débord de toit doit être positif ou nul.');
  const slope = flat ? 0 : Math.tan((settings.pitch * Math.PI) / 180);
  if (eaveOverhang * slope > settings.eave)
    throw new Error('Le débord côté gouttière doit rester au-dessus du sol.');
  const rects = splitIntoRectangles(outline);
  if (flat) {
    // Flat roofs build one horizontal quad per wing; single rectangles keep overhangs.
    const oh = rects.length === 1 ? eaveOverhang : 0;
    const goh = rects.length === 1 ? gableOverhang : 0;
    return rects.map((r, n) =>
      wingRoof(`${ROOF_ID}-${n + 1}`, r, 'x', 'flat', 0, settings.eave, ['gable', 'gable'], oh, [
        goh,
        goh,
      ]),
    );
  }
  if (settings.type === 'shed' && rects.length > 1)
    throw new Error('Un toit à 1 pan se pose sur un contour rectangulaire.');
  const [main] = rects;
  const longAxis = (r: Rect): RidgeAxis => (r.x1 - r.x0 >= r.z1 - r.z0 - EPS ? 'x' : 'z');
  // Visit the wings from the main body outwards, the biggest neighbour first.
  const order = [0];
  const parent = new Map<number, number>();
  while (order.length < rects.length) {
    let next: [number, number] | undefined;
    for (let i = 0; i < rects.length; i++) {
      if (order.includes(i)) continue;
      const host = order
        .filter((j) => sharedEdge(rects[i], rects[j]))
        .sort((p, q) => area(rects[q]) - area(rects[p]))[0];
      if (host !== undefined && (!next || area(rects[i]) > area(rects[next[0]]))) next = [i, host];
    }
    if (!next) throw new Error('Ce contour ne forme pas un seul bâtiment.');
    order.push(next[0]);
    parent.set(next[0], next[1]);
  }
  const firstWing = order[1] !== undefined ? sharedEdge(rects[order[1]], main) : undefined;
  const axes = new Map<number, RidgeAxis>();
  axes.set(
    0,
    settings.ridge !== 'auto' ? settings.ridge : firstWing ? firstWing.axis : longAxis(main),
  );
  const roofs: SiteRoof[] = [];
  const extended = new Map<number, Rect>();
  const ends = new Map<number, [End, End]>();
  const closed: End = settings.type === 'hip' ? 'hip' : 'gable';
  ends.set(0, [closed, closed]);
  extended.set(0, main);
  for (const i of order.slice(1)) {
    const wing = rects[i];
    const host = rects[parent.get(i)!];
    const edge = sharedEdge(wing, host)!;
    // The wing's ridge runs across the edge it shares with its host.
    const axis: RidgeAxis = edge.axis === 'x' ? 'z' : 'x';
    axes.set(i, axis);
    const hostAxis = axes.get(parent.get(i)!)!;
    const [w0, w1] = edge.axis === 'x' ? [wing.x0, wing.x1] : [wing.z0, wing.z1];
    const [h0, h1] = edge.axis === 'x' ? [host.x0, host.x1] : [host.z0, host.z1];
    const hostWidth = hostAxis === 'x' ? host.z1 - host.z0 : host.x1 - host.x0;
    const joins =
      hostAxis === edge.axis && w0 >= h0 - EPS && w1 <= h1 + EPS && w1 - w0 <= hostWidth + EPS;
    // The end of the wing at the edge: its low or high side along the ridge.
    const innerAtStart =
      axis === 'x' ? Math.abs(wing.x0 - edge.at) < EPS : Math.abs(wing.z0 - edge.at) < EPS;
    let reach = { ...wing };
    if (joins) {
      const ridge = hostAxis === 'x' ? (host.z0 + host.z1) / 2 : (host.x0 + host.x1) / 2;
      if (axis === 'x') reach = innerAtStart ? { ...wing, x0: ridge } : { ...wing, x1: ridge };
      else reach = innerAtStart ? { ...wing, z0: ridge } : { ...wing, z1: ridge };
    }
    extended.set(i, reach);
    const inner: End = joins ? 'open' : closed;
    ends.set(i, innerAtStart ? [inner, closed] : [closed, inner]);
  }
  for (const [n, i] of order.entries()) {
    const r = extended.get(i)!;
    const axis = axes.get(i)!;
    const sides = END_SIDES[axis];
    let wingEnds = ends
      .get(i)!
      .map((end, k) =>
        end === 'open' ? end : (settings.ends?.[`${n + 1}-${sides[k]}`] ?? end),
      ) as [End, End];
    const length = axis === 'x' ? r.x1 - r.x0 : r.z1 - r.z0;
    const width = axis === 'x' ? r.z1 - r.z0 : r.x1 - r.x0;
    // A wing too short for its hips keeps gables.
    const hips = wingEnds.filter((e) => e === 'hip').length;
    if (hips && length < (hips * width) / 2 - EPS)
      wingEnds = wingEnds.map((e) => (e === 'hip' ? 'gable' : e)) as [End, End];
    const endOverhang = wingEnds.map((end) =>
      end === 'open' ? 0 : end === 'hip' ? eaveOverhang : gableOverhang,
    ) as [number, number];
    if (settings.type !== 'shed')
      wingEnds.forEach((end, k) => {
        if (end !== 'open')
          listed?.push({ key: `${n + 1}-${sides[k]}`, wing: n + 1, side: sides[k], end });
      });
    roofs.push(
      wingRoof(
        `${ROOF_ID}-${n + 1}`,
        r,
        axis,
        settings.type,
        slope,
        settings.eave,
        wingEnds,
        eaveOverhang,
        endOverhang,
        settings.shedFlipped,
      ),
    );
  }
  return trimAtValleys(roofs);
}

/** The generated wings' free ends that differ from `type`, read from their gables and hips. */
function readEnds(roofs: SiteRoof[], type: RoofType): RoofSettings['ends'] {
  const base = type === 'hip' ? 'hip' : 'gable';
  const ends: Record<string, 'gable' | 'hip'> = {};
  roofs.forEach((roof, n) => {
    const planes = roof.faces.flatMap((face) => {
      const plane = facePlane(face.map((i) => roof.vertices[i]));
      return plane ? [plane] : [];
    });
    if (!planes.length) return;
    // The ridge: the highest corners, spread along it.
    const peak = Math.max(...roof.vertices.map((v) => v[1]));
    const ridge = roof.vertices.filter((v) => peak - v[1] < 1e-3);
    const spread = (k: number) =>
      Math.max(...ridge.map((v) => v[k])) - Math.min(...ridge.map((v) => v[k]));
    const axis: RidgeAxis = spread(0) >= spread(2) ? 'x' : 'z';
    const u = (v: [number, number, number]) => (axis === 'x' ? v[0] : v[2]);
    const us = roof.vertices.map(u);
    const mid = (Math.min(...us) + Math.max(...us)) / 2;
    END_SIDES[axis].forEach((side, k) => {
      const atEnd = (value: number) => (k === 0 ? value < mid : value > mid);
      const gable = (roof.gables ?? []).some((g) => g.every((i) => atEnd(u(roof.vertices[i]))));
      // A hip falls towards its end: rising along the ridge from the start, falling to the end.
      const hip = planes.some((p) => {
        const [along, across] = axis === 'x' ? [p.cx, p.cz] : [p.cz, p.cx];
        return Math.abs(along) > Math.abs(across) && (k === 0 ? along > 0 : along < 0);
      });
      const end = gable ? 'gable' : hip ? 'hip' : undefined;
      if (end && end !== base) ends[`${n + 1}-${side}`] = end;
    });
  });
  return Object.keys(ends).length ? ends : undefined;
}

/** The settings a roof was built with, read back from its geometry. */
export function inferRoofSettings(
  site: ProjectSite | undefined,
  outline?: Point2[],
): RoofSettings | undefined {
  const roofs = site?.roofs ?? [];
  if (!roofs.length) return;
  let eave = Math.min(...roofs.flatMap((r) => r.vertices.map((v) => v[1])));
  const footprint = (r: SiteRoof) => {
    const xs = r.vertices.map((v) => v[0]);
    const zs = r.vertices.map((v) => v[2]);
    return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs));
  };
  const generated = roofs[0].id === `${ROOF_ID}-1`;
  const main = generated ? roofs[0] : [...roofs].sort((a, b) => footprint(b) - footprint(a))[0];
  const read = (settings: RoofSettings): RoofSettings => ({
    ...settings,
    ...(main.thickness ? { thickness: main.thickness } : {}),
    ...(ends ? { ends } : {}),
  });
  let pitch = 45;
  const sloped: number[][] = [];
  for (const face of main.faces) {
    const [a, b, c] = face.map((i) => main.vertices[i]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const horizontal = Math.hypot(n[0], n[2]);
    if (Math.abs(n[1]) < 1e-6 || horizontal < 1e-6) continue;
    if (!sloped.length) pitch = (Math.atan2(horizontal, Math.abs(n[1])) * 180) / Math.PI;
    sloped.push(face);
  }
  // A face trimmed at a valley comes in pieces: read the type from the slopes' directions.
  const directions = new Set(
    sloped.map((face) => {
      const plane = facePlane(face.map((i) => main.vertices[i]))!;
      return Math.abs(plane.cx) > Math.abs(plane.cz)
        ? Math.sign(plane.cx) * 2
        : Math.sign(plane.cz);
    }),
  );
  const type: RoofType =
    sloped.length === 0
      ? 'flat'
      : directions.size === 1
        ? 'shed'
        : [...directions].some((d) => Math.abs(d) === 2) &&
            [...directions].some((d) => Math.abs(d) === 1)
          ? 'hip'
          : 'gable';
  if (type === 'flat') pitch = 0;
  const ends = generated && type !== 'shed' && type !== 'flat' ? readEnds(roofs, type) : undefined;
  const peak = Math.max(...main.vertices.map((v) => v[1]));
  const high = main.vertices.filter((v) => peak - v[1] < 1e-3);
  const [first, last] = [high[0], high.at(-1)!];
  const plane = sloped[0] && facePlane(sloped[0].map((i) => main.vertices[i]));
  const ridge: RidgeAxis =
    type === 'flat'
      ? 'x'
      : generated && plane
        ? Math.abs(plane.cz) > Math.abs(plane.cx)
          ? 'x'
          : 'z'
        : Math.abs(last[0] - first[0]) >= Math.abs(last[2] - first[2])
          ? 'x'
          : 'z';
  const shedFlipped =
    type === 'shed' && plane ? (ridge === 'x' ? plane.cz > 0 : plane.cx > 0) : undefined;
  let eaveOverhang = 0;
  let gableOverhang = 0;
  const round = (value: number) => Math.round(value * 1e9) / 1e9;
  if (generated && outline) {
    // An edited outline can stop matching a roof that was generated before the edit.
    let rect: Rect | undefined;
    try {
      [rect] = splitIntoRectangles(outline);
    } catch {
      return read({ type, pitch: round(pitch), ridge, eave, eaveOverhang, gableOverhang });
    }
    if (!rect) return read({ type, pitch: round(pitch), ridge, eave, eaveOverhang, gableOverhang });
    const { x0, x1, z0, z1 } = rect;
    const excess = (axis: RidgeAxis) => {
      const coords = main.faces.flatMap((face) =>
        face.map((i) => main.vertices[i][axis === 'x' ? 0 : 2]),
      );
      const [lo, hi] = axis === 'x' ? [x0, x1] : [z0, z1];
      const before = lo - Math.min(...coords);
      const after = Math.max(...coords) - hi;
      return Math.abs(before - after) < 0.002 ? Math.max(0, round((before + after) / 2)) : 0;
    };
    eaveOverhang = excess(ridge === 'x' ? 'z' : 'x');
    // A hip roof too short for its hips keeps gables, and their overhang.
    if (type !== 'hip' || main.gables?.length) gableOverhang = excess(ridge);
    eave = round(eave + eaveOverhang * Math.tan((pitch * Math.PI) / 180));
  }
  return read({
    type,
    pitch: round(pitch),
    ridge,
    eave,
    eaveOverhang,
    gableOverhang,
    ...(shedFlipped ? { shedFlipped: true } : {}),
  });
}

/** An eave below the top level's ceiling slopes that ceiling; at or above it, it stays flat. */
export const eaveSlopesCeiling = (eave: number, ceiling: number) => eave < ceiling - EPS;

/**
 * Ceiling slopes of the top level under a roof whose eave stands below its ceiling: one per
 * eave line, rising inwards at the roof pitch. Under a roof with wings, each slope is limited
 * to where its face tops the roof (`wingSlopes`).
 */
export function deriveCeilingSlopes(
  level: Level,
  roofs: SiteRoof[],
  settings: RoofSettings,
): CeilingSlope[] {
  if (settings.type === 'flat') return [];
  return rawCeilingSlopes(level, roofs, settings).map(clearOfFloor);
}

/** The lowest a slope may start above its floor, in metres. */
const MIN_SLOPE_HEIGHT = 0.05;

/**
 * Eaves below the floor: the same slope, its foot line moved in to where the roof stands
 * 5 cm above the floor. Behind it the ceiling is lower still, as the roof is.
 */
function clearOfFloor(slope: CeilingSlope): CeilingSlope {
  if (slope.height >= MIN_SLOPE_HEIGHT) return slope;
  const shift = (MIN_SLOPE_HEIGHT - slope.height) / slope.rise;
  const [dx, dz] = [slope.end[0] - slope.start[0], slope.end[1] - slope.start[1]];
  const length = Math.hypot(dx, dz);
  // The inside of the level lies on the foot line's left (z downwards).
  const [nx, nz] = [dz / length, -dx / length];
  const move = (p: Point2): Point2 => [p[0] + nx * shift, p[1] + nz * shift];
  return { ...slope, start: move(slope.start), end: move(slope.end), height: MIN_SLOPE_HEIGHT };
}

function rawCeilingSlopes(level: Level, roofs: SiteRoof[], settings: RoofSettings): CeilingSlope[] {
  // The ceiling runs under the roof's thickness, parallel to the covering.
  const drop = ceilingDrop(settings);
  if (!eaveSlopesCeiling(settings.eave - drop, level.elevation + level.ceilingHeight)) return [];
  const height = settings.eave - drop - level.elevation;
  if (roofs.length > 1) return wingSlopes(level, roofs, drop);
  const planes = roofs[0].faces.flatMap(
    (face) => facePlane(face.map((i) => roofs[0].vertices[i])) ?? [],
  );
  const xs = roofs[0].vertices.map((v) => v[0]);
  const zs = roofs[0].vertices.map((v) => v[2]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const rise = Math.tan((settings.pitch * Math.PI) / 180);
  // Each foot line runs with the inside of the level on its left (z downwards).
  const lines: Record<string, [Point2, Point2]> = {
    north: [
      [x1, z0],
      [x0, z0],
    ],
    south: [
      [x0, z1],
      [x1, z1],
    ],
    west: [
      [x0, z0],
      [x0, z1],
    ],
    east: [
      [x1, z1],
      [x1, z0],
    ],
  };
  // An end may be hipped or gabled on its own: the sides are those the faces rise from.
  const steep = (p: Linear) => Math.abs(p.cx) > Math.abs(p.cz);
  const rises = {
    north: planes.some((p) => !steep(p) && p.cz > 0),
    south: planes.some((p) => !steep(p) && p.cz < 0),
    west: planes.some((p) => steep(p) && p.cx > 0),
    east: planes.some((p) => steep(p) && p.cx < 0),
  };
  const sides = (['north', 'south', 'west', 'east'] as const).filter((side) => rises[side]);
  return sides.map((side) => ({
    id: `rampant-${SIDE_NAMES[side]}`,
    start: lines[side][0],
    end: lines[side][1],
    height,
    rise,
  }));
}

const SIDE_NAMES = { north: 'nord', south: 'sud', west: 'ouest', east: 'est' } as const;

/** Each wing's sloped faces with their planes, and the wing's footprint in plan. */
function wingFaces(roofs: SiteRoof[]) {
  const faces = roofs.map((roof) =>
    roof.faces.flatMap((face) => {
      const points = face.map((i) => roof.vertices[i]);
      const plane = facePlane(points);
      return plane ? [{ face, points, plane }] : [];
    }),
  );
  const footprints = roofs.map((roof): Point2[] => {
    const xs = roof.vertices.map((v) => v[0]);
    const zs = roof.vertices.map((v) => v[2]);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    return [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ];
  });
  return { faces, footprints };
}

/** A face of wing `w` in plan, less where it runs under another wing's roof, as convex pieces. */
function visiblePieces(
  points: [number, number, number][],
  plane: Linear,
  w: number,
  { faces, footprints }: ReturnType<typeof wingFaces>,
): Point2[][] {
  let pieces: Point2[][] = [points.map((p): Point2 => [p[0], p[2]])];
  faces.forEach((other, o) => {
    if (o === w || !other.length) return;
    // Where this face runs under the other wing's roof, the lowest of its faces. A tie
    // goes to the earlier wing, so coplanar faces neither both stay nor both go.
    const tie = o < w ? -1e-6 : 1e-6;
    let hidden = footprints[o];
    for (const face of other)
      hidden = clip(hidden, {
        c: plane.c - face.plane.c + tie,
        cx: plane.cx - face.plane.cx,
        cz: plane.cz - face.plane.cz,
      });
    if (hidden.length >= 3 && polygonArea(hidden) > 1e-6)
      pieces = pieces.flatMap((piece) => convexDifference(piece, hidden));
  });
  return pieces.map(tidy).filter((piece) => piece.length >= 3 && polygonArea(piece) > 1e-3);
}

/**
 * The coverings meet in valleys: a wing reaching into a bigger roof keeps its faces only where
 * they stand above that roof, and the bigger roof only where it stands above the wing's.
 */
function trimAtValleys(roofs: SiteRoof[]): SiteRoof[] {
  if (roofs.length < 2) return roofs;
  const wings = wingFaces(roofs);
  return roofs.map((roof, w) => {
    const vertices = [...roof.vertices];
    let trimmed = false;
    const faces = roof.faces.flatMap((face) => {
      const found = wings.faces[w].find((f) => f.face === face);
      if (!found) return [face];
      const pieces = visiblePieces(found.points, found.plane, w, wings);
      const whole = polygonArea(found.points.map((p): Point2 => [p[0], p[2]]));
      if (pieces.length === 1 && Math.abs(polygonArea(pieces[0]) - whole) < 1e-6) return [face];
      trimmed = true;
      const { c, cx, cz } = found.plane;
      const corner = (x: number, z: number) => {
        const y = c + cx * x + cz * z;
        const at = vertices.findIndex(
          (v) =>
            Math.abs(v[0] - x) < 1e-6 && Math.abs(v[1] - y) < 1e-6 && Math.abs(v[2] - z) < 1e-6,
        );
        return at >= 0 ? at : vertices.push([x, y, z]) - 1;
      };
      return pieces.map((piece) => piece.map(([x, z]) => corner(x, z)));
    });
    if (!trimmed) return roof;
    // Drop the corners the trimmed faces no longer use.
    const used = [...new Set([...faces, ...(roof.gables ?? [])].flat())].sort((a, b) => a - b);
    const index = new Map(used.map((old, i) => [old, i]));
    const renumber = (face: number[]) => face.map((i) => index.get(i)!);
    return {
      ...roof,
      vertices: used.map((i) => vertices[i]),
      faces: faces.map(renumber),
      ...(roof.gables ? { gables: roof.gables.map(renumber) } : {}),
    };
  });
}

/**
 * One slope per visible part of each wing's face: the face's plan footprint minus where
 * another wing's roof stands higher. The pieces tile the roof, so the lowest slope over a
 * point is the roof above it, and the ceiling meets itself along the valleys.
 */
function wingSlopes(level: Level, roofs: SiteRoof[], drop: number): CeilingSlope[] {
  const wings = wingFaces(roofs);
  const slopes: CeilingSlope[] = [];
  const named = new Map<string, number>();
  wings.faces.forEach((wing, w) => {
    // The pieces of a face trimmed at a valley share its plane, and one foot line.
    const planes: { plane: Linear; faces: [number, number, number][][] }[] = [];
    for (const { points, plane } of wing) {
      const same = planes.find(
        (p) =>
          Math.abs(p.plane.c - plane.c) < 1e-6 &&
          Math.abs(p.plane.cx - plane.cx) < 1e-6 &&
          Math.abs(p.plane.cz - plane.cz) < 1e-6,
      );
      if (same) same.faces.push(points);
      else planes.push({ plane, faces: [points] });
    }
    planes.forEach(({ plane, faces }) => {
      const points = faces.flat();
      const pieces = faces.flatMap((face) => visiblePieces(face, plane, w, wings));
      if (!pieces.length) return;
      const rise = Math.hypot(plane.cx, plane.cz);
      const [nx, nz] = [plane.cx / rise, plane.cz / rise];
      // The foot line is the face's lowest edge, drawn with the rising side on its left.
      const low = Math.min(...points.map((p) => p[1]));
      const eave = points.filter((p) => p[1] - low < 1e-6).map((p): Point2 => [p[0], p[2]]);
      const along = (p: Point2) => -nz * p[0] + nx * p[1];
      eave.sort((p, q) => along(p) - along(q));
      // A face trimmed at a valley may stand on a corner: its foot line runs level through it.
      if (eave.length === 1) eave.push([eave[0][0] - nz, eave[0][1] + nx]);
      const side =
        Math.abs(nx) > Math.abs(nz) ? (nx > 0 ? 'west' : 'east') : nz > 0 ? 'north' : 'south';
      const id = `rampant-${w + 1}-${SIDE_NAMES[side]}`;
      pieces.forEach((extent) =>
        slopes.push({
          id: `${id}#${named.set(id, (named.get(id) ?? 0) + 1).get(id)}`,
          start: eave[0],
          end: eave.at(-1)!,
          height: low - level.elevation - drop,
          rise,
          extent,
        }),
      );
    });
  });
  // One slope keeps its side's name, several are numbered.
  return slopes.map((slope) => {
    const [id] = slope.id.split('#');
    return { ...slope, id: named.get(id)! > 1 ? slope.id.replace('#', '-') : id };
  });
}

/**
 * A piece rounded to the millimetre the share link keeps, without its repeated and
 * straight-through vertices, so it stays convex once packed.
 */
function tidy(piece: Point2[]): Point2[] {
  let points = piece.map((p): Point2 => [
    Math.round(p[0] * 1000) / 1000,
    Math.round(p[1] * 1000) / 1000,
  ]);
  for (let changed = true; changed && points.length >= 3;) {
    changed = false;
    for (let i = 0; i < points.length; i++) {
      const [a, b, c] = [
        points[(i + points.length - 1) % points.length],
        points[i],
        points[(i + 1) % points.length],
      ];
      const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(turn) < 1e-4) {
        points = points.filter((_, k) => k !== i);
        changed = true;
        break;
      }
    }
  }
  return points;
}

/** The height of a sloped roof face over the plan, `c + cx·x + cz·z`; none for a flat face. */
function facePlane(points: [number, number, number][]): Linear | undefined {
  const [a, b, c] = points;
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  if (Math.abs(n[1]) < EPS || Math.hypot(n[0], n[2]) < EPS) return undefined;
  const [cx, cz] = [-n[0] / n[1], -n[2] / n[1]];
  return { c: a[1] - cx * a[0] - cz * a[2], cx, cz };
}

export interface RoofResult {
  project: HouseProject;
  /** Roof windows and dormers the new roof could not carry. */
  dropped: number;
}

/** Ids of the slopes `deriveCeilingSlopes` makes. */
const GENERATED_SLOPE = /^rampant-(\d+-)?(nord|sud|ouest|est)(-\d+)?$/;

/** `level` without the slopes a generated roof gave its ceiling. */
function withoutRoofSlopes(level: Level): Level {
  const { ceilingSlopes, ...rest } = level;
  const own = ceilingSlopes?.filter((slope) => !GENERATED_SLOPE.test(slope.id));
  if (own?.length === ceilingSlopes?.length) return level;
  return own?.length ? { ...rest, ceilingSlopes: own } : rest;
}

export interface RoofAfterLevels {
  project: HouseProject;
  /** What became of the roof, when the top level changed under it. */
  roof?: 'rebuilt' | 'removed';
  dropped?: number;
}

/**
 * The roof follows a level added on top of the house or deleted from it: a generated one is
 * built again over the new top level, as high above it as it was (on its walls after a
 * deletion, or up to 60 cm higher where the slope would cut an opening). One that cannot be is
 * left on a taller house, and removed from a lower one.
 */
export function roofAfterLevels(before: HouseProject, after: HouseProject): RoofAfterLevels {
  const roofs = before.site?.roofs;
  if (!roofs?.length || topLevel(before).id === topLevel(after).id) return { project: after };
  const settings =
    roofs[0].id === `${ROOF_ID}-1`
      ? inferRoofSettings(before.site, topLevel(before).outline)
      : undefined;
  const grown = after.levels.length > before.levels.length;
  const eave = defaultEave(after);
  const eaves =
    grown && settings
      ? [eave + settings.eave - defaultEave(before), eave]
      : [0, 0.2, 0.4, 0.6].map((raised) => eave + raised);
  // The dormers of a deleted level went with their walls.
  const walls = new Set(after.levels.flatMap((level) => level.walls.map((wall) => wall.id)));
  let lost = 0;
  const bare = {
    ...after,
    site: {
      ...after.site!,
      roofs: roofs.map(({ dormers, ...roof }) => {
        const kept = dormers?.filter((dormer) => walls.has(dormer.wallId));
        lost += (dormers?.length ?? 0) - (kept?.length ?? 0);
        return kept?.length ? { ...roof, dormers: kept } : roof;
      }),
    },
  };
  for (const height of settings ? eaves : [])
    try {
      const { project, dropped } = buildRoof(bare, { ...settings!, eave: height });
      validateProject(project);
      return { project, roof: 'rebuilt', dropped: dropped + lost };
    } catch {
      // Another eave, or no generated roof fits this level.
    }
  return grown ? { project: after } : { project: deleteRoof(bare), roof: 'removed' };
}

/** « Ajouter un toit » or a changed setting: rebuilds every roof over the top level. */
export function buildRoof(project: HouseProject, settings: RoofSettings): RoofResult {
  // Dormers come off with their back walls, then go back on wherever the new roof carries them.
  const dormers = (project.site?.roofs ?? [])
    .flatMap((r) => r.dormers ?? [])
    .map((d) => ({ id: d.id, shape: dormerShape(project, d) }));
  const base = dormers.reduce((p, d) => removeDormer(p, d.id), project);
  const top = topLevel(base);
  // Over an attic the eaves may come down below its floor, not below the ceiling under it.
  const below = [...base.levels]
    .filter((l) => l.elevation < top.elevation)
    .sort((a, b) => b.elevation - a.elevation)[0];
  if (below && settings.eave < below.elevation + below.ceilingHeight)
    throw new Error('L’égout doit rester au-dessus du plafond du niveau inférieur.');
  if (!below && settings.eave < top.elevation + 0.5)
    throw new Error('L’égout doit rester au moins 50 cm au-dessus du sol du dernier niveau.');
  const roofs = generateRoofs(top.outline, settings).map((roof) =>
    settings.thickness ? { ...roof, thickness: settings.thickness } : roof,
  );
  const previous = base.site?.roofs ?? [];
  let dropped = 0;
  for (const window of previous.flatMap((r) => r.windows ?? [])) {
    const host = roofUnder(roofs, window.center);
    if (host && !resolveRoofWindow(host.vertices, host.faces, window).error)
      host.windows = [...(host.windows ?? []), window];
    else dropped++;
  }
  for (const vent of previous.flatMap((r) => r.vents ?? [])) {
    const host = roofUnder(roofs, vent.center);
    if (host && !resolveRoofVent(host.vertices, host.faces, vent).error)
      host.vents = [...(host.vents ?? []), vent];
    else dropped++;
  }
  const structuralRoofs =
    settings.eaveOverhang || settings.gableOverhang
      ? generateRoofs(top.outline, { ...settings, eaveOverhang: 0, gableOverhang: 0 })
      : roofs;
  const slopes = deriveCeilingSlopes(top, structuralRoofs, settings);
  const levels = base.levels.map((level) => {
    if (level !== top) return withoutRoofSlopes(level);
    const { ceilingSlopes: _, ...rest } = level;
    return slopes.length ? { ...rest, ceilingSlopes: slopes } : rest;
  });
  const site: ProjectSite = base.site
    ? { ...base.site, roofs }
    : { boundary: houseBoundary(base), elevation: 0, notes: [], roofs };
  let built: HouseProject = { ...base, levels, site };
  for (const { id, shape } of dormers)
    try {
      built = addDormer(built, shape, id);
    } catch {
      // A new pitch or eave may call for another depth or wall height: the defaults fit it.
      try {
        built = addDormer(built, { ...shape, depth: undefined, height: undefined }, id);
      } catch {
        dropped++;
      }
    }
  built = restoreRooms(project, built);
  const upper = topLevel(built);
  const rooms = upper.rooms.map((room): Room => {
    // A room the new roof leaves entirely under 1.80 m keeps no viewpoint.
    if (!isWalkableRoom(upper, room)) {
      const { viewpoint: _, ...unvisited } = room;
      return unvisited;
    }
    const enoughHeight = (point: Point2) => standsUpright(upper, room, point);
    if (room.viewpoint && enoughHeight(room.viewpoint)) return room;
    const viewpoint = headroomCandidates(upper, room).find(
      (point) =>
        pointInPolygon(point, room.polygon) &&
        distanceToPolygonBoundary(point, room.polygon) > VISITOR_CLEARANCE &&
        upper.walls.every(
          (wall) =>
            distanceToPolygonBoundary(point, [wall.start, wall.end]) >
            wall.thickness / 2 + VISITOR_CLEARANCE,
        ) &&
        upper.walls.every((wall) =>
          (wall.openings ?? []).every((opening) => {
            if (opening.kind !== 'door') return true;
            const hinges =
              opening.leaves === 2
                ? [
                    { offset: opening.offset, toward: 1 },
                    { offset: opening.offset + opening.width, toward: -1 },
                  ]
                : opening.hinge === 'end'
                  ? [{ offset: opening.offset + opening.width, toward: -1 }]
                  : [{ offset: opening.offset, toward: 1 }];
            const radius = opening.width / (opening.leaves === 2 ? 2 : 1) + VISITOR_CLEARANCE;
            return hinges.every((hinge) => {
              const position = alongWall(
                wall,
                hinge.offset,
                (-(opening.swing ?? 1) * wall.thickness) / 2,
              );
              const dx = wall.end[0] - wall.start[0];
              const dz = wall.end[1] - wall.start[1];
              const length = Math.hypot(dx, dz);
              const x = point[0] - position[0];
              const z = point[1] - position[1];
              const along = ((x * dx + z * dz) / length) * hinge.toward;
              const side = ((-x * dz + z * dx) / length) * -(opening.swing ?? 1);
              return (
                along < -VISITOR_CLEARANCE || side < -VISITOR_CLEARANCE || Math.hypot(x, z) > radius
              );
            });
          }),
        ) &&
        enoughHeight(point),
    );
    if (!viewpoint)
      throw new Error(
        `Impossible de trouver un point de visite accessible dans la pièce « ${room.name} » sous ce toit.`,
      );
    return { ...room, viewpoint };
  });
  const oldSpawnRoom = upper.rooms.find((room) =>
    pointInPolygon(upper.spawn.position, room.polygon),
  );
  const spawnRoom =
    rooms.find((room) => room.id === oldSpawnRoom?.id && room.viewpoint) ??
    rooms.find((room) => room.viewpoint);
  const moveSpawn =
    ceilingHeightAt(upper, upper.spawn.position) - (oldSpawnRoom?.floorOffset ?? 0) <
    HABITABLE_HEIGHT;
  built = {
    ...built,
    levels: built.levels.map((level) =>
      level === upper
        ? {
            ...level,
            rooms,
            spawn:
              moveSpawn && spawnRoom?.viewpoint
                ? { ...level.spawn, position: spawnRoom.viewpoint }
                : level.spawn,
          }
        : level,
    ),
  };
  return { project: built, dropped };
}

/** Without a plot, the roof needs a `site`: a plot two metres around the ground floor. */
function houseBoundary(project: HouseProject): Point2[] {
  const xs = groundLevel(project).outline.map((p) => p[0]);
  const zs = groundLevel(project).outline.map((p) => p[1]);
  const [x0, x1, z0, z1] = [
    Math.min(...xs) - 2,
    Math.max(...xs) + 2,
    Math.min(...zs) - 2,
    Math.max(...zs) + 2,
  ];
  return [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
}

export function deleteRoof(project: HouseProject): HouseProject {
  if (!project.site?.roofs) return project;
  let cleaned = project;
  const dormers = project.site.roofs.flatMap((r) => r.dormers ?? []);
  for (const dormer of dormers) {
    try {
      cleaned = removeDormer(cleaned, dormer.id);
    } catch {
      /* Continue removing the roof even if a dormer wall was edited manually. */
    }
  }
  const top = topLevel(cleaned);
  const { roofs: _, ...site } = cleaned.site!;
  return {
    ...cleaned,
    site,
    levels: cleaned.levels.map((level) => {
      if (level.id !== top.id) return withoutRoofSlopes(level);
      if (!level.ceilingSlopes) return level;
      const { ceilingSlopes: __, ...rest } = level;
      return rest;
    }),
  };
}

function withWindow(project: HouseProject, window: RoofWindow, without?: string): HouseProject {
  const roofs = (project.site?.roofs ?? []).map((r) => ({
    ...r,
    windows: (r.windows ?? []).filter((w) => w.id !== without),
  }));
  const host = roofUnder(roofs, window.center);
  if (!host) throw new Error('Placez la fenêtre de toit sur un pan du toit.');
  const resolved = resolveRoofWindow(host.vertices, host.faces, window);
  if (resolved.error)
    throw new Error(
      resolved.error.includes('déborde')
        ? 'La fenêtre de toit doit rester sur un seul pan, à distance de ses arêtes.'
        : resolved.error,
    );
  const outline = resolved.frame!.corners.map((c) => [c[0], c[2]] as Point2);
  for (const dormer of roofs.flatMap((r) => r.dormers ?? [])) {
    const taken = dormerOutline(project, dormer);
    if (taken && boxesOverlap(outline, taken))
      throw new Error('La fenêtre de toit chevauche une lucarne.');
  }
  host.windows = [...(host.windows ?? []), window];
  const cleaned = roofs.map((r) => {
    if (r.windows?.length) return r;
    const { windows: _, ...rest } = r;
    return rest;
  });
  return { ...project, site: { ...project.site!, roofs: cleaned } };
}

export function placeRoofWindow(project: HouseProject, center: Point2, id: string): HouseProject {
  if (!project.site?.roofs?.length) throw new Error('Ajoutez d’abord un toit.');
  return withWindow(project, { id, center, ...ROOF_WINDOW_SIZE });
}

export const findRoofWindow = (project: HouseProject, id: string) =>
  project.site?.roofs?.flatMap((r) => r.windows ?? []).find((w) => w.id === id);

export function updateRoofWindow(
  project: HouseProject,
  id: string,
  change: Partial<Pick<RoofWindow, 'center' | 'width' | 'height'>>,
): HouseProject {
  const window = findRoofWindow(project, id);
  if (!window) throw new Error('Cette fenêtre de toit n’existe plus.');
  for (const size of [change.width, change.height])
    if (size !== undefined && !(size >= 0.1 && size <= 5))
      throw new Error('La fenêtre de toit mesure entre 10 et 500 cm.');
  return withWindow(project, { ...window, ...change }, id);
}

export function deleteRoofWindow(project: HouseProject, id: string): HouseProject {
  if (!findRoofWindow(project, id)) throw new Error('Cette fenêtre de toit n’existe plus.');
  const roofs = project.site!.roofs!.map((r) => {
    const windows = (r.windows ?? []).filter((w) => w.id !== id);
    const { windows: _, ...rest } = r;
    return windows.length ? { ...rest, windows } : rest;
  });
  return { ...project, site: { ...project.site!, roofs } };
}

const withVents = (
  project: HouseProject,
  change: (roof: SiteRoof) => RoofVent[],
): HouseProject => ({
  ...project,
  site: {
    ...project.site!,
    roofs: project.site!.roofs!.map((roof) => {
      const { vents: _, ...rest } = roof;
      const vents = change(roof);
      return vents.length ? { ...rest, vents } : rest;
    }),
  },
});

export const findRoofVent = (project: HouseProject, id: string) =>
  project.site?.roofs?.flatMap((r) => r.vents ?? []).find((vent) => vent.id === id);

/** Places a vent on the slope under its centre, or places it again after a change. */
export function putRoofVent(project: HouseProject, vent: RoofVent): HouseProject {
  if (!project.site?.roofs?.length) throw new Error('Ajoutez d’abord un toit.');
  const host = roofUnder(project.site.roofs, vent.center);
  if (!host) throw new Error('Placez la sortie de toit sur un pan du toit.');
  const { frame, error } = resolveRoofVent(host.vertices, host.faces, vent);
  if (error?.includes('horizontal'))
    throw new Error('Une sortie de toit se pose sur un pan en pente.');
  if (!frame)
    throw new Error('La sortie de toit doit rester sur un seul pan, à distance de ses arêtes.');
  const outline = frame.corners.map((c) => [c[0], c[2]] as Point2);
  for (const dormer of project.site.roofs.flatMap((r) => r.dormers ?? [])) {
    const taken = dormerOutline(project, dormer);
    if (taken && boxesOverlap(outline, taken))
      throw new Error('La sortie de toit chevauche une lucarne.');
  }
  return withVents(project, (roof) => {
    const others = (roof.vents ?? []).filter(({ id }) => id !== vent.id);
    if (roof !== host) return others;
    if (others.length >= MAX_ROOF_VENTS)
      throw new Error(`Un toit porte au plus ${MAX_ROOF_VENTS} sorties.`);
    return [...others, vent];
  });
}

export function deleteRoofVent(project: HouseProject, id: string): HouseProject {
  if (!findRoofVent(project, id)) throw new Error('Cette sortie de toit n’existe plus.');
  return withVents(project, (roof) => (roof.vents ?? []).filter((vent) => vent.id !== id));
}

/** The four plan corners of a vent, for drawing and picking. */
export function roofVentOutline(roofs: SiteRoof[], vent: RoofVent): Point2[] | undefined {
  const roof = roofs.find((r) => r.vents?.some(({ id }) => id === vent.id));
  if (!roof) return undefined;
  const { frame } = resolveRoofVent(roof.vertices, roof.faces, vent);
  return frame?.corners.map((c) => [c[0], c[2]] as Point2);
}

/** The four plan corners of a roof window, for drawing and picking. */
export function roofWindowOutline(roofs: SiteRoof[], window: RoofWindow): Point2[] | undefined {
  for (const roof of roofs) {
    if (!roof.windows?.some((w) => w.id === window.id)) continue;
    const resolved = resolveRoofWindow(roof.vertices, roof.faces, window);
    return resolved.frame?.corners.map((c) => [c[0], c[2]] as Point2);
  }
  return undefined;
}
