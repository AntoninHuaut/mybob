import { slopeDistance } from './ceiling';
import {
  pointInOrOnPolygon,
  resolveRoofDormer,
  resolveRoofWindow,
  roofCeilingDrop,
  roofFaceHeightAt,
  roofFacePlanOutline,
  roofUnder,
  wallLength,
} from './geometry';
import { deleteWall, joinWall, splitWall } from './planEdit';
import { deriveRooms } from './roomDerivation';
import type {
  CeilingSlope,
  HouseProject,
  Level,
  Opening,
  Point2,
  RoofDormer,
  SiteRoof,
  Wall,
} from './types';

/** Default width of a dormer placed by a click. */
export const DORMER_WIDTH = 1.2;
const DORMER_WINDOW = { width: 0.8, height: 1, sill: 0.9 };
const MIN_DEPTH = 0.3;
const EPS = 1e-6;

const ceil5 = (metres: number) => Math.ceil(metres * 20 - 1e-6) / 20;
const topLevel = (project: HouseProject) =>
  [...project.levels].sort((a, b) => a.elevation - b.elevation).at(-1)!;
const same = (a: Point2, b: Point2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < EPS;

/** What a dormer is made of: enough to place it again elsewhere, or on a rebuilt roof. */
export interface DormerShape {
  /** A plan point of the slope on the dormer's middle line. */
  at: Point2;
  width: number;
  /** From the back wall's inner face towards the ridge; by default it reaches above the ceiling. */
  depth?: number;
  slope?: number;
  /** Back wall height above its floor; by default the top level's ceiling height. */
  height?: number;
  /** The back wall's openings; by default one window. */
  openings?: Opening[];
  /**
   * From the eave wall's outer face to the front's, towards the ridge. Above 0 the front is a
   * wall of its own, standing on the slope, and the eave wall stays whole.
   */
  setback?: number;
}

/** The slope under a plan point, read in its own frame: across runs from the eave to the ridge. */
interface Pan {
  roof: SiteRoof;
  face: number[];
  /** The slope falls along z, so the eave and the back wall run along x. */
  acrossZ: boolean;
  /** Sign of the direction from the ridge to the eave, along the across axis. */
  down: 1 | -1;
  rise: number;
  eave: number;
  ridge: number;
}

function panAt(roofs: SiteRoof[], at: Point2): Pan {
  const roof = roofUnder(roofs, at);
  if (!roof) throw new Error('Placez la lucarne sur un pan du toit.');
  let face: number[] | undefined;
  let height = -Infinity;
  for (const candidate of roof.faces) {
    if (!pointInOrOnPolygon(at, roofFacePlanOutline(roof.vertices, candidate))) continue;
    const y = roofFaceHeightAt(roof.vertices, candidate, at[0], at[1]);
    if (Number.isFinite(y) && y > height) [face, height] = [candidate, y];
  }
  const gx = roofFaceHeightAt(roof.vertices, face!, at[0] + 1, at[1]) - height;
  const gz = roofFaceHeightAt(roof.vertices, face!, at[0], at[1] + 1) - height;
  if (Math.hypot(gx, gz) < 1e-3) throw new Error('Une lucarne se pose sur un pan en pente.');
  const acrossZ = Math.abs(gz) > Math.abs(gx);
  if (Math.abs(acrossZ ? gx : gz) > 1e-6)
    throw new Error('Une lucarne se pose sur un pan qui descend droit vers un bord du plan.');
  return panFrame(roof, face!, acrossZ, acrossZ ? gz : gx);
}

function panFrame(roof: SiteRoof, face: number[], acrossZ: boolean, gradient: number): Pan {
  const down = gradient > 0 ? -1 : 1;
  const coords = roofFacePlanOutline(roof.vertices, face).map((p) => (acrossZ ? p[1] : p[0]));
  const [low, high] = [Math.min(...coords), Math.max(...coords)];
  return {
    roof,
    face,
    acrossZ,
    down,
    rise: Math.abs(gradient),
    eave: down > 0 ? high : low,
    ridge: down > 0 ? low : high,
  };
}

const across = (pan: Pan, p: Point2) => (pan.acrossZ ? p[1] : p[0]);
const along = (pan: Pan, p: Point2) => (pan.acrossZ ? p[0] : p[1]);
const point = (pan: Pan, alongAt: number, acrossAt: number): Point2 =>
  pan.acrossZ ? [alongAt, acrossAt] : [acrossAt, alongAt];

/** The first exterior wall facing the eave, under `alongAt`. */
function eaveWall(level: Level, pan: Pan, alongAt: number, taken: Set<string>) {
  let nearest: { wall: Wall; setback: number } | undefined;
  const generated = /^toit-\d+$/.test(pan.roof.id);
  for (const w of level.walls) {
    if (!w.exterior || taken.has(w.id) || Math.abs(across(pan, w.start) - across(pan, w.end)) > EPS)
      continue;
    const front = across(pan, w.start) + (pan.down * w.thickness) / 2;
    const setback = (pan.eave - front) * pan.down;
    const [lo, hi] = [along(pan, w.start), along(pan, w.end)].sort((a, b) => a - b);
    if (alongAt < lo - EPS || alongAt > hi + EPS || setback < -0.01) continue;
    if (setback > 0.01) {
      if (!generated || (front - pan.ridge) * pan.down <= EPS) continue;
      const sample = Math.max(lo + EPS, Math.min(hi - EPS, alongAt));
      if (pointInOrOnPolygon(point(pan, sample, front + pan.down * 0.02), level.outline)) continue;
    }
    if (!nearest || setback < nearest.setback) nearest = { wall: w, setback };
  }
  return nearest?.wall;
}

const findWall = (project: HouseProject, id: string) =>
  project.levels.flatMap((l) => l.walls).find((w) => w.id === id);

export const findDormer = (project: HouseProject, id: string) =>
  project.site?.roofs?.flatMap((r) => r.dormers ?? []).find((d) => d.id === id);

/** Across and along spans of a dormer, from its back wall's outer face to the back. */
function dormerFrame(wall: Wall, dormer: RoofDormer) {
  const acrossZ = Math.abs(wall.end[0] - wall.start[0]) >= Math.abs(wall.end[1] - wall.start[1]);
  const pick = (p: Point2) => (acrossZ ? p[1] : p[0]);
  const side = (p: Point2) => (acrossZ ? p[0] : p[1]);
  const wallAcross = pick(wall.start);
  const [a0, a1] = [pick(dormer.start), pick(dormer.end)];
  const nearer = Math.abs(a0 - wallAcross) <= Math.abs(a1 - wallAcross) ? a0 : a1;
  const back = nearer === a0 ? a1 : a0;
  const front = wallAcross + Math.sign(nearer - back) * (wall.thickness / 2);
  const sides = [side(dormer.start), side(dormer.end)].sort((a, b) => a - b);
  return { acrossZ, front, nearer, back, sides };
}

/** After its wall's thickness changed: each dormer on it starts at the new inner face, its depth kept. */
export function anchorDormers(project: HouseProject, wallId: string): HouseProject {
  const wall = findWall(project, wallId);
  const roofs = project.site?.roofs;
  if (!wall || !roofs?.some((r) => r.dormers?.some((d) => d.wallId === wallId))) return project;
  let moved = false;
  const anchored = (dormer: RoofDormer): RoofDormer => {
    if (dormer.wallId !== wallId) return dormer;
    const { acrossZ, nearer, back } = dormerFrame(wall, dormer);
    const inner =
      (acrossZ ? wall.start[1] : wall.start[0]) + (Math.sign(back - nearer) * wall.thickness) / 2;
    const shift = inner - nearer;
    if (Math.abs(shift) < EPS) return dormer;
    moved = true;
    const by = (p: Point2): Point2 => (acrossZ ? [p[0], p[1] + shift] : [p[0] + shift, p[1]]);
    return { ...dormer, start: by(dormer.start), end: by(dormer.end) };
  };
  const next = roofs.map((r) => (r.dormers ? { ...r, dormers: r.dormers.map(anchored) } : r));
  return moved ? { ...project, site: { ...project.site!, roofs: next } } : project;
}

/** The plan rectangle a dormer takes on the roof, from its back wall's outer face. */
export function dormerOutline(project: HouseProject, dormer: RoofDormer): Point2[] | undefined {
  const wall = findWall(project, dormer.wallId);
  if (!wall) return undefined;
  const { acrossZ, front, back, sides } = dormerFrame(wall, dormer);
  const at = (s: number, a: number): Point2 => (acrossZ ? [s, a] : [a, s]);
  return [at(sides[0], front), at(sides[1], front), at(sides[1], back), at(sides[0], back)];
}

const box = (points: Point2[]) => ({
  x0: Math.min(...points.map((p) => p[0])),
  x1: Math.max(...points.map((p) => p[0])),
  z0: Math.min(...points.map((p) => p[1])),
  z1: Math.max(...points.map((p) => p[1])),
});
/** Whether two plan polygons' boxes overlap by more than a millimetre. */
export function boxesOverlap(a: Point2[], b: Point2[]) {
  const [p, q] = [box(a), box(b)];
  return (
    Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) > 0.001 &&
    Math.min(p.z1, q.z1) - Math.max(p.z0, q.z0) > 0.001
  );
}

/** The level's slope under a dormer: parallel to its back wall, rising over it, the nearest. */
function slopeUnder(level: Level, wall: Wall, inside: Point2, a: Point2, b: Point2) {
  const u: Point2 = [
    (wall.end[0] - wall.start[0]) / wallLength(wall),
    (wall.end[1] - wall.start[1]) / wallLength(wall),
  ];
  const middle: Point2 = [(wall.start[0] + wall.end[0]) / 2, (wall.start[1] + wall.end[1]) / 2];
  let best: { index: number; distance: number; overlap: number } | undefined;
  (level.ceilingSlopes ?? []).forEach((slope, index) => {
    const length = Math.hypot(slope.end[0] - slope.start[0], slope.end[1] - slope.start[1]);
    const v = [(slope.end[0] - slope.start[0]) / length, (slope.end[1] - slope.start[1]) / length];
    if (Math.abs(u[0] * v[1] - u[1] * v[0]) > 1e-6 || slopeDistance(slope, inside) <= 0) return;
    const [from, to] = gapUnder(slope, a, b);
    const overlap = to - from;
    if (overlap < 0.1) return;
    const distance = Math.abs(slopeDistance(slope, middle));
    if (
      distance < 1 &&
      (!best ||
        distance < best.distance - EPS ||
        (Math.abs(distance - best.distance) <= EPS && overlap > best.overlap + EPS))
    )
      best = { index, distance, overlap };
  });
  return best?.index;
}

/** The interval of `slope`'s foot line under the plan segment `a`–`b`. */
function gapUnder(slope: CeilingSlope, a: Point2, b: Point2): [number, number] {
  const length = Math.hypot(slope.end[0] - slope.start[0], slope.end[1] - slope.start[1]);
  const at = (p: Point2) =>
    ((p[0] - slope.start[0]) * (slope.end[0] - slope.start[0]) +
      (p[1] - slope.start[1]) * (slope.end[1] - slope.start[1])) /
    length;
  const [from, to] = [at(a), at(b)].sort((x, y) => x - y);
  return [Math.max(0, from), Math.min(length, to)];
}

/** Opens or closes the ceiling slope under a dormer, so the ceiling stays flat beneath it. */
function withGap(level: Level, wall: Wall, dormer: RoofDormer, open: boolean): Level {
  const { acrossZ, nearer, back, sides } = dormerFrame(wall, dormer);
  const at = (s: number, a: number): Point2 => (acrossZ ? [s, a] : [a, s]);
  const a = at(sides[0], nearer);
  const b = at(sides[1], nearer);
  const index = slopeUnder(level, wall, at((sides[0] + sides[1]) / 2, (nearer + back) / 2), a, b);
  if (index === undefined) return level;
  const found = level.ceilingSlopes![index];
  const gap = gapUnder(found, a, b);
  const near = (p: Point2, q: Point2) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
  const withChange = (slope: CeilingSlope): CeilingSlope => {
    let gaps = slope.gaps ?? [];
    if (open) {
      // Overlapping intervals merge: validation wants them sorted and apart.
      const merged: [number, number][] = [];
      for (const g of [...gaps, gap].sort((p, q) => p[0] - q[0])) {
        const last = merged.at(-1);
        if (last && g[0] <= last[1] + EPS) last[1] = Math.max(last[1], g[1]);
        else merged.push([g[0], g[1]]);
      }
      gaps = merged;
    } else
      gaps = gaps.filter((g) => Math.abs(g[0] - gap[0]) > 0.02 || Math.abs(g[1] - gap[1]) > 0.02);
    const { gaps: _, ...rest } = slope;
    return gaps.length ? { ...rest, gaps } : rest;
  };
  // A wing's face may come as several pieces sharing one foot line: the dormer opens them all.
  return {
    ...level,
    ceilingSlopes: level.ceilingSlopes!.map((s) =>
      near(s.start, found.start) && near(s.end, found.end) ? withChange(s) : s,
    ),
  };
}

function renameWall(level: Level, from: string, to: string): Level {
  return {
    ...level,
    walls: level.walls.map((w) => (w.id === from ? { ...w, id: to } : w)),
    rooms: level.rooms.map((room) => ({
      ...room,
      ...(room.wallFaces && {
        wallFaces: room.wallFaces.map((f) => (f.wallId === from ? { ...f, wallId: to } : f)),
      }),
      ...(room.wallTiles && {
        wallTiles: room.wallTiles.map((t) => (t.wallId === from ? { ...t, wallId: to } : t)),
      }),
    })),
  };
}

/**
 * Places a dormer over the top level's exterior wall along the eave: the wall is cut at the
 * dormer's sides, and the middle part, raised through the covering, becomes its back wall.
 */
export function addDormer(project: HouseProject, shape: DormerShape, id: string): HouseProject {
  const roofs = project.site?.roofs ?? [];
  if (!roofs.length) throw new Error('Ajoutez d’abord un toit.');
  const top = topLevel(project);
  const pan = panAt(roofs, shape.at);
  for (const other of roofs.flatMap((r) => r.dormers ?? [])) {
    const outline = dormerOutline(project, other);
    if (outline && pointInOrOnPolygon(shape.at, outline))
      throw new Error('La lucarne chevauche une autre lucarne.');
  }
  const dormerWalls = new Set(roofs.flatMap((r) => (r.dormers ?? []).map((d) => d.wallId)));
  const wall = eaveWall(top, pan, along(pan, shape.at), dormerWalls);
  if (!wall)
    throw new Error(
      'Une lucarne prend la place d’un mur extérieur du dernier niveau : cliquez un pan au-dessus d’un mur qui longe l’égout.',
    );
  const t = wall.thickness;
  const heightAt = (a: number) => {
    const p = point(pan, along(pan, shape.at), a);
    return roofFaceHeightAt(pan.roof.vertices, pan.face, p[0], p[1]);
  };
  const setback = shape.setback ?? 0;
  if (!(setback >= 0 && setback <= 3))
    throw new Error('Le recul de la lucarne est compris entre 0 et 300 cm.');
  const front = across(pan, wall.start) + (pan.down * t) / 2 - pan.down * setback;
  const frontHeight = heightAt(front);
  const ceiling = top.elevation + top.ceilingHeight;
  if (frontHeight > ceiling - 0.3)
    throw new Error(
      'Une lucarne éclaire des combles : baissez d’abord l’égout sous le plafond du dernier niveau, dans le panneau du toit.',
    );
  if (!(shape.width >= 0.3 && shape.width <= 6))
    throw new Error('La lucarne mesure entre 30 et 600 cm de large.');
  const wallHeight = shape.height ?? top.ceilingHeight;
  if (!(wallHeight <= 10) || top.elevation + wallHeight < frontHeight + 0.05)
    throw new Error('Le mur de la lucarne doit dépasser la couverture.');

  // Along the eave: the dormer stays clear of the walls meeting this one at its ends.
  const [lo, hi] = [along(pan, wall.start), along(pan, wall.end)].sort((a, b) => a - b);
  const margin = t / 2 + 0.05;
  const [least, most] = [lo + margin + shape.width / 2, hi - margin - shape.width / 2];
  if (least > most + EPS)
    throw new Error('Ce mur est trop court pour une lucarne de cette largeur.');
  const centre = Math.min(Math.max(along(pan, shape.at), least), most);
  const [from, to] = [centre - shape.width / 2, centre + shape.width / 2];
  const reversed = along(pan, wall.start) > along(pan, wall.end);
  const offset = (a: number) =>
    reversed ? along(pan, wall.start) - a : a - along(pan, wall.start);
  const [cut0, cut1] = [offset(from), offset(to)].sort((a, b) => a - b);
  if (
    !setback &&
    wall.openings?.some((o) => o.offset < cut1 - 0.001 && o.offset + o.width > cut0 + 0.001)
  )
    throw new Error('Une ouverture du mur occupe la place de la lucarne : déplacez-la d’abord.');

  // The cut must reach where the underside of the roof clears the flat ceiling.
  const inner = front - pan.down * t;
  const deepest = Math.abs(pan.ridge - inner) - 0.05;
  const coveringAtCeiling = ceiling + roofCeilingDrop(pan.roof.thickness, pan.rise);
  const shallowest = (coveringAtCeiling - frontHeight) / pan.rise - t;
  if (shallowest > deepest)
    throw new Error('Le toit est trop bas au-dessus des combles pour une lucarne.');
  let depth = shape.depth;
  if (depth === undefined) {
    // The dormer roof then rises a little from the top of its wall to the slope.
    const target = Math.max(coveringAtCeiling, top.elevation + wallHeight) + 0.1;
    const wanted = ceil5(Math.max((target - frontHeight) / pan.rise - t, MIN_DEPTH));
    depth = Math.max(Math.min(wanted, deepest), shallowest);
  } else if (depth > deepest + EPS)
    throw new Error('La lucarne dépasserait le faîtage : réduisez sa profondeur.');
  else if (depth < Math.max(shallowest, MIN_DEPTH) - 0.001)
    throw new Error(
      `La lucarne doit être assez profonde pour que le toit passe au-dessus du plafond : au moins ${Math.ceil(Math.max(shallowest, MIN_DEPTH) * 100 - 1e-6)} cm.`,
    );

  const outline = [point(pan, from, front), point(pan, to, inner - pan.down * depth)];
  for (const other of roofs.flatMap((r) => r.dormers ?? [])) {
    const taken = dormerOutline(project, other);
    if (taken && boxesOverlap(outline, taken))
      throw new Error('La lucarne chevauche une autre lucarne.');
  }
  for (const roof of roofs)
    for (const window of roof.windows ?? []) {
      const corners = resolveRoofWindow(roof.vertices, roof.faces, window).frame?.corners;
      if (
        corners &&
        boxesOverlap(
          outline,
          corners.map((c) => [c[0], c[2]] as Point2),
        )
      )
        throw new Error('La lucarne chevauche une fenêtre de toit.');
    }

  const width = cut1 - cut0;
  let openings = shape.openings;
  if (!openings) {
    const sill = DORMER_WINDOW.sill;
    const [w, h] = [
      Math.min(DORMER_WINDOW.width, width - 0.2),
      Math.min(DORMER_WINDOW.height, wallHeight - sill - 0.2),
    ];
    openings =
      w >= 0.3 && h >= 0.3
        ? [
            {
              id: `${id}-fenetre`,
              kind: 'window',
              offset: (width - w) / 2,
              width: w,
              height: h,
              sill,
              exterior: true,
            },
          ]
        : [];
  }
  if (openings.some((o) => o.offset < -0.001 || o.offset + o.width > width + 0.001))
    throw new Error('La fenêtre de la lucarne est plus large que la lucarne.');
  if (openings.some((o) => o.height + (o.sill ?? 0) > wallHeight + 0.001))
    throw new Error('La fenêtre de la lucarne dépasserait le haut de son mur.');

  const wallId = `${id}-mur`;
  let level: Level;
  if (setback) {
    // Its own front, run the eave wall's way so that opening offsets read the same.
    const axis = front - (pan.down * t) / 2;
    const [a, b] = reversed ? [to, from] : [from, to];
    const own: Wall = {
      id: wallId,
      start: point(pan, a, axis),
      end: point(pan, b, axis),
      thickness: t,
      exterior: true,
      height: wallHeight,
      ...(openings.length ? { openings } : {}),
    };
    level = { ...top, walls: [...top.walls, own] };
  } else {
    level = splitWall(top, wall.id, cut0);
    const middle = level.walls.at(-1)!.id;
    level = splitWall(level, middle, cut1 - cut0);
    // `splitWall` names pieces after its own level; wall ids are project-wide.
    const taken = new Set(project.levels.flatMap((l) => l.walls.map((w) => w.id)));
    const rest = level.walls.at(-1)!.id;
    if (taken.has(rest)) {
      let fresh = `${top.id}-${rest}`;
      for (let n = 2; taken.has(fresh); n++) fresh = `${top.id}-${rest}-${n}`;
      level = renameWall(level, rest, fresh);
    }
    level = renameWall(level, middle, wallId);
    level = {
      ...level,
      walls: level.walls.map((w) => {
        if (w.id !== wallId) return w;
        const { openings: _, ...bare } = w;
        return { ...bare, height: wallHeight, ...(openings.length ? { openings } : {}) };
      }),
    };
  }
  const dormer: RoofDormer = {
    id,
    start: point(pan, from, inner),
    end: point(pan, to, inner - pan.down * depth),
    wallId,
    ...(shape.slope !== undefined ? { slope: shape.slope } : {}),
  };
  level = withGap(
    level,
    level.walls.find((w) => w.id === wallId)!,
    dormer,
    true,
  );
  const next: HouseProject = {
    ...project,
    levels: project.levels.map((l) => (l === top ? level : l)),
    site: {
      ...project.site!,
      roofs: roofs.map((r) =>
        r === pan.roof ? { ...r, dormers: [...(r.dormers ?? []), dormer] } : r,
      ),
    },
  };
  const resolved = resolveRoofDormer(next, pan.roof.vertices, pan.roof.faces, dormer);
  if (resolved.error)
    throw new Error(resolved.error.replace(` ${wallId}`, '').replace(` ${id}`, ''));
  return next;
}

/** A click on a slope: a dormer of the default width, its depth and window chosen to fit. */
export const placeDormer = (project: HouseProject, at: Point2, id: string) =>
  addDormer(project, { at, width: DORMER_WIDTH }, id);

/** Eave walls outside recessed dormer fronts still meet the original slope. */
export function recessedDormerEaveWalls(project: HouseProject, level: Level): Set<string> {
  const roofs = project.site?.roofs ?? [];
  const fronts = new Set(roofs.flatMap((roof) => (roof.dormers ?? []).map((d) => d.wallId)));
  const eaves = new Set<string>();
  for (const roof of roofs) {
    for (const dormer of roof.dormers ?? []) {
      if (!level.walls.some((wall) => wall.id === dormer.wallId)) continue;
      const { frame } = resolveRoofDormer(project, roof.vertices, roof.faces, dormer);
      if (!frame) continue;
      const { acrossZ, sideLow, sideHigh } = frame;
      const alongAt = (sideLow + sideHigh) / 2;
      const face = roof.faces[frame.faceIndex];
      const heightAt = (across: number) =>
        roofFaceHeightAt(
          roof.vertices,
          face,
          acrossZ ? alongAt : across,
          acrossZ ? across : alongAt,
        );
      const pan = panFrame(roof, face, acrossZ, heightAt(frame.front + 1) - heightAt(frame.front));
      const wall = eaveWall(level, pan, alongAt, fronts);
      if (wall && (across(pan, wall.start) - across(pan, frame.wall.start)) * pan.down > EPS)
        eaves.add(wall.id);
    }
  }
  return eaves;
}

/** How far a dormer's own front stands in from the eave wall still running under it. */
function dormerSetback(project: HouseProject, wall: Wall, at: Point2): number {
  const roofs = project.site?.roofs ?? [];
  const pan = panAt(roofs, at);
  const taken = new Set(roofs.flatMap((r) => (r.dormers ?? []).map((d) => d.wallId)));
  const eave = eaveWall(topLevel(project), pan, along(pan, at), taken);
  if (!eave) return 0;
  const face = (w: Wall) => across(pan, w.start) + (pan.down * w.thickness) / 2;
  return Math.max(0, (face(eave) - face(wall)) * pan.down);
}

/**
 * Dormers taken off and put back: removing a front of its own merged the rooms it closed, and
 * putting it back does not split them. The top level's rooms are derived again, named as before.
 */
export function restoreRooms(before: HouseProject, after: HouseProject): HouseProject {
  const ownFront = (project: HouseProject) =>
    (project.site?.roofs ?? [])
      .flatMap((r) => r.dormers ?? [])
      .some((d) => findWall(project, d.wallId) && dormerShape(project, d).setback !== undefined);
  if (!ownFront(before) && !ownFront(after)) return after;
  const old = topLevel(before);
  const upper = topLevel(after);
  const rooms = deriveRooms(upper.walls, old.rooms, upper);
  return { ...after, levels: after.levels.map((l) => (l === upper ? { ...upper, rooms } : l)) };
}

/** The shape of a placed dormer, to place it again. */
export function dormerShape(project: HouseProject, dormer: RoofDormer): DormerShape {
  const wall = findWall(project, dormer.wallId);
  if (!wall) throw new Error('Cette lucarne a perdu son mur de fond.');
  const { nearer, back, sides, acrossZ } = dormerFrame(wall, dormer);
  const middle = (sides[0] + sides[1]) / 2;
  const deep = (nearer + back) / 2;
  const at: Point2 = acrossZ ? [middle, deep] : [deep, middle];
  const setback = dormerSetback(project, wall, at);
  return {
    at,
    width: sides[1] - sides[0],
    depth: Math.abs(back - nearer),
    ...(dormer.slope !== undefined ? { slope: dormer.slope } : {}),
    ...(setback > 0.001 ? { setback } : {}),
    ...(wall.height !== undefined ? { height: wall.height } : {}),
    openings: wall.openings ?? [],
  };
}

/**
 * Removes a dormer and closes its ceiling gap. Its back wall goes too: a wall cut out of the
 * eave wall joins it again, a separate one is deleted, unless another dormer still uses it.
 */
export function removeDormer(project: HouseProject, id: string): HouseProject {
  const dormer = findDormer(project, id);
  if (!dormer) throw new Error('Cette lucarne n’existe plus.');
  const roofs = project.site!.roofs!.map((r): SiteRoof => {
    if (!r.dormers?.some((d) => d.id === id)) return r;
    const dormers = r.dormers.filter((d) => d.id !== id);
    const { dormers: _, ...rest } = r;
    return dormers.length ? { ...rest, dormers } : rest;
  });
  const shared = roofs.some((r) => r.dormers?.some((d) => d.wallId === dormer.wallId));
  const levels = project.levels.map((level) => {
    const wall = level.walls.find((w) => w.id === dormer.wallId);
    if (!wall) return level;
    let next = withGap(level, wall, dormer, false);
    if (shared) return next;
    const u = [
      (wall.end[0] - wall.start[0]) / wallLength(wall),
      (wall.end[1] - wall.start[1]) / wallLength(wall),
    ];
    const neighbour = level.walls.find((w) => {
      if (w === wall || !!w.exterior !== !!wall.exterior) return false;
      if (Math.abs(w.thickness - wall.thickness) > 1e-9) return false;
      const v = [(w.end[0] - w.start[0]) / wallLength(w), (w.end[1] - w.start[1]) / wallLength(w)];
      return (
        u[0] * v[0] + u[1] * v[1] > 1 - 1e-9 && (same(w.end, wall.start) || same(w.start, wall.end))
      );
    });
    if (!neighbour) return deleteWall(next, wall.id);
    next = {
      ...next,
      walls: next.walls.map((w) => {
        if (w.id !== wall.id) return w;
        const { openings: _, height: __, ...bare } = w;
        return neighbour.height === undefined ? bare : { ...bare, height: neighbour.height };
      }),
    };
    return joinWall(next, wall.id);
  });
  return { ...project, levels, site: { ...project.site!, roofs } };
}

export interface DormerChange {
  /** Plan offset of the whole dormer; it may land on another slope. */
  move?: Point2;
  width?: number;
  depth?: number;
  /** Dormer roof rise per metre; `null` lets it meet the slope at the back again. */
  slope?: number | null;
  window?: boolean;
  /** From the eave wall's outer face; 0 cuts the front out of the eave wall again. */
  setback?: number;
}

/** Moves, resizes or reshapes a dormer: it is placed again with the same id. */
export function updateDormer(project: HouseProject, id: string, change: DormerChange) {
  const dormer = findDormer(project, id);
  if (!dormer) throw new Error('Cette lucarne n’existe plus.');
  const shape = dormerShape(project, dormer);
  const next: DormerShape = { ...shape };
  if (change.move) next.at = [shape.at[0] + change.move[0], shape.at[1] + change.move[1]];
  if (change.width !== undefined) {
    next.width = change.width;
    const shift = (change.width - shape.width) / 2;
    next.openings = shape.openings!.map((o) => ({ ...o, offset: o.offset + shift }));
  }
  if (change.depth !== undefined) next.depth = change.depth;
  if (change.setback !== undefined) next.setback = change.setback;
  if (change.slope === null) delete next.slope;
  else if (change.slope !== undefined) next.slope = change.slope;
  if (change.window === false) next.openings = [];
  else if (change.window === true && !shape.openings!.length) delete next.openings;
  return restoreRooms(project, addDormer(removeDormer(project, id), next, id));
}
