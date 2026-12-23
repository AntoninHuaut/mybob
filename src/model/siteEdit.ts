import {
  BOUNDARY_THICKNESS,
  bounds,
  groundLevel,
  pointInOrOnPolygon,
  pointInPolygon,
  polygonArea,
  polygonInsidePolygon,
} from './geometry';
import { SITE_COLORS, type FENCE_INFILLS } from './schema';
import type {
  HouseProject,
  Point2,
  ProjectSite,
  SiteBoundary,
  SiteBoundaryKind,
  SiteSurface,
  SiteSurfaceKind,
} from './types';
import { simplePolygon } from './validate';

type FenceInfill = (typeof FENCE_INFILLS)[number];

export const DEFAULT_FACADE_COLOR = '#d6c5a3';
export const DEFAULT_ROOF_COLOR = '#41484b';
export const DEFAULT_GUTTER_COLOR = '#8f999c';
/** First colour of the options a house starts without. */
export const DEFAULT_SURROUND_COLOR = '#eae2d0';
export const DEFAULT_SHUTTER_COLOR = '#f3f2ec';
export const DEFAULT_FENCE_COLOR = '#4b514c';
export const DEFAULT_SLATS_COLOR = '#6b7072';

export const SURFACE_KINDS: Record<SiteSurfaceKind, string> = {
  gravel: 'Gravier',
  path: 'Allée',
  terrace: 'Terrasse',
  lawn: 'Pelouse',
};
/** A new terrace stands one step above the ground; 0 makes it flush. */
export const TERRACE_HEIGHT = 0.15;

/** « Limites » types: a boundary kind, with a fence's or a gate's infill. */
export type BoundaryType =
  | 'hedge'
  | 'fence'
  | 'fence-chain-link'
  | 'fence-slats'
  | 'wall'
  | 'gate'
  | 'gate-chain-link'
  | 'gate-slats';
export const BOUNDARY_TYPES: Record<
  BoundaryType,
  { label: string; kind: SiteBoundaryKind; infill?: FenceInfill; height: number }
> = {
  hedge: { label: 'Haie', kind: 'hedge', height: 1.6 },
  fence: { label: 'Clôture grillage', kind: 'fence', height: 1.5 },
  'fence-chain-link': {
    label: 'Clôture grillage souple',
    kind: 'fence',
    infill: 'chain-link',
    height: 1.5,
  },
  'fence-slats': { label: 'Clôture à lames', kind: 'fence', infill: 'slats', height: 1.5 },
  wall: { label: 'Mur', kind: 'wall', height: 1.8 },
  gate: { label: 'Portail', kind: 'gate', height: 1.5 },
  'gate-chain-link': {
    label: 'Portail grillage souple',
    kind: 'gate',
    infill: 'chain-link',
    height: 1.5,
  },
  'gate-slats': { label: 'Portail à lames', kind: 'gate', infill: 'slats', height: 1.5 },
};
export const boundaryType = (line: SiteBoundary): BoundaryType =>
  line.infill && line.infill !== 'mesh' && (line.kind === 'fence' || line.kind === 'gate')
    ? `${line.kind}-${line.infill}`
    : line.kind;

export type SiteSelection =
  { kind: 'plot' } | { kind: 'surface'; id: string } | { kind: 'boundary'; id: string };

function checkPolygon(polygon: Point2[], what: string) {
  if (polygon.length < 3 || polygonArea(polygon) < 0.01 || !simplePolygon(polygon))
    throw new Error(
      `${what} doit avoir au moins trois angles et des côtés qui ne se croisent pas.`,
    );
}

function site(project: HouseProject): ProjectSite {
  if (!project.site) throw new Error('Dessinez d’abord le terrain avec l’outil Terrain.');
  return project.site;
}

/** Accesses stay within the plot, and the ground floor fits inside it. */
function checkSite(project: HouseProject, next: ProjectSite): HouseProject {
  if (!polygonInsidePolygon(groundLevel(project).outline, next.boundary))
    throw new Error('La maison doit rester à l’intérieur du terrain.');
  for (const surface of next.surfaces ?? [])
    if (!polygonInsidePolygon(surface.polygon, next.boundary))
      throw new Error('Une surface doit rester dans le terrain.');
  for (const line of next.boundaries ?? [])
    if (!line.points.every((p) => pointInOrOnPolygon(p, next.boundary)))
      throw new Error('Une limite doit rester dans le terrain ou sur son bord.');
  return { ...project, site: next };
}

/** « Terrain »: draws the plot, creating the house's exterior when it had none. */
export function setPlot(project: HouseProject, boundary: Point2[]): HouseProject {
  checkPolygon(boundary, 'Le terrain');
  return checkSite(project, { ...(project.site ?? { elevation: 0, notes: [] }), boundary });
}

export interface PlotChange {
  /** Terrain height relative to the ground floor, in metres. */
  elevation?: number;
  width?: number;
  depth?: number;
  facadeColor?: string;
  roofColor?: string;
  gutterColor?: string;
  /** Empty means no surrounds, or no shutters. */
  surroundColor?: string;
  shutterColor?: string;
  /** Area stated by the deed or the plans, in m²; null clears it. */
  declaredArea?: number | null;
}

/** Elevation, plot size, declared area and the house's exterior colours; an empty colour is the default. */
export function updatePlot(project: HouseProject, change: PlotChange): HouseProject {
  const next: ProjectSite = { ...site(project) };
  if (change.elevation !== undefined) {
    if (!(change.elevation >= -10 && change.elevation <= 5))
      throw new Error('La hauteur du terrain doit être comprise entre −1 000 et 500 cm.');
    next.elevation = change.elevation;
  }
  next.boundary = resize(next.boundary, change.width, change.depth);
  if (change.declaredArea === null) delete next.declaredArea;
  else if (change.declaredArea !== undefined) {
    if (!(change.declaredArea > 0 && change.declaredArea <= 1e7))
      throw new Error('La surface déclarée doit être positive.');
    next.declaredArea = change.declaredArea;
  }
  for (const key of SITE_COLORS) {
    const value = change[key];
    if (value === undefined) continue;
    if (value === '') delete next[key];
    else if (!/^#[0-9a-fA-F]{6}$/.test(value)) throw new Error('Couleur invalide.');
    else next[key] = value;
  }
  return checkSite(project, next);
}

/** A polygon or polyline stretched to a new overall width or depth, from its top-left corner. */
export function resize(points: Point2[], width?: number, depth?: number): Point2[] {
  if (width === undefined && depth === undefined) return points;
  const box = bounds(points);
  for (const size of [width, depth])
    if (size !== undefined && !(size >= 0.1 && size <= 2000))
      throw new Error('La dimension doit être comprise entre 10 cm et 2 km.');
  const sx = width !== undefined && box.width > 1e-9 ? width / box.width : 1;
  const sz = depth !== undefined && box.depth > 1e-9 ? depth / box.depth : 1;
  return points.map(([x, z]) => [box.minX + (x - box.minX) * sx, box.minZ + (z - box.minZ) * sz]);
}

const withSurfaces = (project: HouseProject, surfaces: SiteSurface[]) => {
  const { surfaces: _, ...rest } = site(project);
  return checkSite(project, surfaces.length ? { ...rest, surfaces } : rest);
};

/** « Surfaces »: gravel, path, terrace or lawn, inside the plot. */
export function addSurface(
  project: HouseProject,
  kind: SiteSurfaceKind,
  polygon: Point2[],
  id: string,
): HouseProject {
  checkPolygon(polygon, 'La surface');
  const surface: SiteSurface = { id, kind, polygon };
  if (kind === 'terrace') surface.height = TERRACE_HEIGHT;
  return withSurfaces(project, [...(site(project).surfaces ?? []), surface]);
}

export interface SurfaceChange {
  kind?: SiteSurfaceKind;
  /** Terrace only; `null` lays it flush with the ground. */
  height?: number | null;
  /** Terrace only; `null` lays slabs. */
  finish?: SiteSurface['finish'] | null;
  width?: number;
  depth?: number;
  polygon?: Point2[];
}

export function updateSurface(project: HouseProject, id: string, change: SurfaceChange) {
  const surfaces = site(project).surfaces ?? [];
  const source = surfaces.find((s) => s.id === id);
  if (!source) throw new Error('Cette surface n’existe plus.');
  const next: SiteSurface = { ...source };
  if (change.kind) next.kind = change.kind;
  if (change.polygon) {
    checkPolygon(change.polygon, 'La surface');
    next.polygon = change.polygon;
  }
  next.polygon = resize(next.polygon, change.width, change.depth);
  if (change.height !== undefined) {
    if (change.height !== null && !(change.height >= 0 && change.height <= 1.5))
      throw new Error('La hauteur de la terrasse doit être comprise entre 0 et 150 cm.');
    if (change.height === null) delete next.height;
    else next.height = change.height;
  }
  if (change.finish === null) delete next.finish;
  else if (change.finish) next.finish = change.finish;
  if (next.kind !== 'terrace') {
    delete next.height;
    delete next.finish;
  } else if (change.kind === 'terrace' && source.kind !== 'terrace') next.height = TERRACE_HEIGHT;
  return withSurfaces(
    project,
    surfaces.map((s) => (s.id === id ? next : s)),
  );
}

export function deleteSurface(project: HouseProject, id: string): HouseProject {
  return withSurfaces(
    project,
    (site(project).surfaces ?? []).filter((s) => s.id !== id),
  );
}

const withBoundaries = (project: HouseProject, boundaries: SiteBoundary[]) => {
  const { boundaries: _, ...rest } = site(project);
  return checkSite(project, boundaries.length ? { ...rest, boundaries } : rest);
};

function checkLine(line: SiteBoundary) {
  if (
    line.points.length < 2 ||
    line.points.some(
      (p, i) =>
        i > 0 && Math.hypot(p[0] - line.points[i - 1][0], p[1] - line.points[i - 1][1]) < 0.01,
    )
  )
    throw new Error('Une limite suit au moins deux points distincts.');
  if (line.kind === 'gate' && line.points.length !== 2)
    throw new Error('Un portail a exactement deux points, ses deux poteaux.');
  if (!(line.height >= 0.1 && line.height <= 4))
    throw new Error('La hauteur doit être comprise entre 10 et 400 cm.');
  if (line.thickness !== undefined && !(line.thickness >= 0.02 && line.thickness <= 2))
    throw new Error('L’épaisseur doit être comprise entre 2 et 200 cm.');
  return line;
}

function typed(line: SiteBoundary, type: BoundaryType): SiteBoundary {
  const { kind, infill } = BOUNDARY_TYPES[type];
  const { infill: _, color, ...rest } = line;
  const coloured = color !== undefined && (kind === 'fence' || kind === 'gate');
  return { ...rest, kind, ...(infill ? { infill } : {}), ...(coloured ? { color } : {}) };
}

/** « Limites »: a hedge, fence, wall or gate along an open line, at its usual height. */
export function addBoundary(
  project: HouseProject,
  type: BoundaryType,
  points: Point2[],
  id: string,
): HouseProject {
  const line = checkLine(
    typed({ id, kind: 'hedge', points, height: BOUNDARY_TYPES[type].height }, type),
  );
  return withBoundaries(project, [...(site(project).boundaries ?? []), line]);
}

export interface BoundaryChange {
  type?: BoundaryType;
  height?: number;
  /** `null` goes back to the kind's usual thickness. */
  thickness?: number | null;
  /** Fence or gate only. */
  color?: string;
  width?: number;
  depth?: number;
  points?: Point2[];
}

export function updateBoundary(project: HouseProject, id: string, change: BoundaryChange) {
  const lines = site(project).boundaries ?? [];
  const source = lines.find((l) => l.id === id);
  if (!source) throw new Error('Cette limite n’existe plus.');
  let next: SiteBoundary = change.type ? typed(source, change.type) : { ...source };
  if (next.kind === 'gate' && next.points.length > 2) next.points = next.points.slice(0, 2);
  if (change.height !== undefined) next.height = change.height;
  if (change.color !== undefined) {
    if (!/^#[0-9a-fA-F]{6}$/.test(change.color)) throw new Error('Couleur invalide.');
    if (next.kind !== 'fence' && next.kind !== 'gate')
      throw new Error('Seuls une clôture ou un portail ont une couleur.');
    next.color = change.color;
  }
  if (change.points) next.points = change.points;
  next.points = resize(next.points, change.width, change.depth);
  if (change.thickness === null) {
    const { thickness: _, ...rest } = next;
    next = rest;
  } else if (change.thickness !== undefined) next.thickness = change.thickness;
  return withBoundaries(
    project,
    lines.map((l) => (l.id === id ? checkLine(next) : l)),
  );
}

export function deleteBoundary(project: HouseProject, id: string): HouseProject {
  return withBoundaries(
    project,
    (site(project).boundaries ?? []).filter((l) => l.id !== id),
  );
}

/** The colour a fence or a gate is drawn in when the plan names none. */
export const boundaryColor = (line: SiteBoundary) =>
  line.color ?? (line.infill === 'slats' ? DEFAULT_SLATS_COLOR : DEFAULT_FENCE_COLOR);

export const boundaryThickness = (line: SiteBoundary) =>
  line.thickness ?? BOUNDARY_THICKNESS[line.kind];

export const polylineLength = (points: Point2[]) =>
  points.reduce(
    (sum, p, i) => (i ? sum + Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0),
    0,
  );

function segmentDistance(p: Point2, a: Point2, b: Point2) {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const length2 = dx * dx + dz * dz;
  const t =
    length2 < 1e-12
      ? 0
      : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / length2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}

/** What a click selects: a limit near the pointer, then the topmost surface, then the plot. */
export function pickSite(
  current: ProjectSite | undefined,
  at: Point2,
  tolerance: number,
): SiteSelection | undefined {
  if (!current) return;
  for (const line of [...(current.boundaries ?? [])].reverse())
    if (
      line.points.some(
        (p, i) =>
          i > 0 &&
          segmentDistance(at, line.points[i - 1], p) <= boundaryThickness(line) / 2 + tolerance,
      )
    )
      return { kind: 'boundary', id: line.id };
  for (const surface of [...(current.surfaces ?? [])].reverse())
    if (pointInPolygon(at, surface.polygon)) return { kind: 'surface', id: surface.id };
  const { boundary } = current;
  if (
    pointInPolygon(at, boundary) ||
    boundary.some(
      (p, i) => segmentDistance(at, p, boundary[(i + 1) % boundary.length]) <= tolerance,
    )
  )
    return { kind: 'plot' };
  return undefined;
}

/** The points of a selected element: the plot outline, a surface polygon or a limit line. */
export function sitePoints(current: ProjectSite | undefined, selection: SiteSelection) {
  if (!current) return;
  if (selection.kind === 'plot') return current.boundary;
  if (selection.kind === 'surface')
    return current.surfaces?.find((s) => s.id === selection.id)?.polygon;
  return current.boundaries?.find((l) => l.id === selection.id)?.points;
}

/** Moves one point of the selected element: a corner of the plot or a surface, a post of a limit. */
export function moveSitePoint(
  project: HouseProject,
  selection: SiteSelection,
  index: number,
  to: Point2,
): HouseProject {
  const points = sitePoints(project.site, selection);
  if (!points?.[index]) throw new Error('Ce point n’existe plus.');
  const moved = points.map((p, i): Point2 => (i === index ? to : p));
  if (selection.kind === 'plot') return setPlot(project, moved);
  if (selection.kind === 'surface') return updateSurface(project, selection.id, { polygon: moved });
  return updateBoundary(project, selection.id, { points: moved });
}
