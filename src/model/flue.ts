import {
  alongWall,
  distanceToPolygonBoundary,
  pointInOrOnPolygon,
  polygonInsidePolygon,
  polygonsOverlap,
  roofFaceHeightAt,
  roofFacePlanOutline,
} from './geometry';
import { PAINT_COLOR } from './paint';
import type { Flue, HouseProject, Level, Point2, Wall } from './types';

export const MAX_FLUES = 20;
export const FLUE_FIELDS = {
  diameter: { label: 'Diamètre du tuyau', min: 0.05, max: 1 },
  casing: { label: 'Largeur du coffrage', min: 0.1, max: 2 },
  stack: { label: 'Largeur de la souche', min: 0.1, max: 2 },
  aboveRidge: { label: 'Hauteur au-dessus du faîtage', min: 0.05, max: 3 },
} as const;
/** Brick of a stack whose flue names no colour. */
export const DEFAULT_STACK_COLOR = '#966957';
export type FlueField = keyof typeof FLUE_FIELDS;

export function flueSquare([x, z]: Point2, width: number): Point2[] {
  const r = width / 2;
  return [
    [x - r, z - r],
    [x + r, z - r],
    [x + r, z + r],
    [x - r, z + r],
  ];
}

/** Width of the flue on `level`: the pipe where it starts, the casing above. */
export function flueWidthOn(flue: Flue, level: Level): number {
  return flue.levelId === level.id ? flue.diameter : flue.casing;
}

export function flueStart(project: HouseProject, flue: Flue) {
  return project.levels.find((level) => level.id === flue.levelId);
}

export function fluesThrough(project: HouseProject, level: Level) {
  return (project.flues ?? []).filter((flue) => {
    const start = flueStart(project, flue);
    return start && start.elevation <= level.elevation;
  });
}

export function flueFloorVoids(project: HouseProject, level: Level): Point2[][] {
  return fluesThrough(project, level)
    .filter((flue) => flue.levelId !== level.id)
    .map((flue) => flueSquare(flue.position, flue.casing));
}

export function flueCeilingVoids(project: HouseProject, level: Level): Point2[][] {
  return fluesThrough(project, level).map((flue) =>
    flueSquare(flue.position, flueWidthOn(flue, level)),
  );
}

function roofHeightAt(project: HouseProject, point: Point2): number {
  const roofs = project.site?.roofs ?? [];
  return Math.max(
    ...roofs.flatMap(({ vertices, faces }) =>
      faces
        .filter((face) => pointInOrOnPolygon(point, roofFacePlanOutline(vertices, face)))
        .map((face) => roofFaceHeightAt(vertices, face, ...point))
        .filter(Number.isFinite),
    ),
  );
}

/** Lowest roof height over a flue's footprint so flat-topped casings stay beneath sloped coverings. */
export function flueRoofMinHeight(
  project: HouseProject,
  flue: Flue,
  width: number,
): number | undefined {
  const heights = [flue.position, ...flueSquare(flue.position, width)]
    .map((point) => roofHeightAt(project, point))
    .filter(Number.isFinite);
  return heights.length ? Math.min(...heights) : undefined;
}

export function flueRoofSpan(project: HouseProject, flue: Flue) {
  const roofs = project.site?.roofs ?? [];
  const base = roofHeightAt(project, flue.position);
  if (!Number.isFinite(base)) return;
  const corners = flueSquare(flue.position, flue.stack)
    .map((point) => roofHeightAt(project, point))
    .filter(Number.isFinite);
  return {
    base,
    stackBase: Math.min(base, ...corners) - 0.01,
    top:
      Math.max(...roofs.flatMap((roof) => roof.vertices.map((vertex) => vertex[1]))) +
      flue.aboveRidge,
  };
}

function wallFootprint(wall: Wall): Point2[] {
  const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]);
  const half = wall.thickness / 2;
  return [
    alongWall(wall, 0, -half),
    alongWall(wall, length, -half),
    alongWall(wall, length, half),
    alongWall(wall, 0, half),
  ];
}

export function checkFlue(project: HouseProject, flue: Flue) {
  const start = flueStart(project, flue);
  if (!start) throw new Error('Le niveau de départ du conduit est introuvable.');
  for (const field of Object.keys(FLUE_FIELDS) as FlueField[]) {
    const { min, max } = FLUE_FIELDS[field];
    const value = flue[field];
    if (!Number.isFinite(value) || value < min || value > max)
      throw new Error('Les dimensions du conduit sont invalides.');
  }
  for (const level of project.levels) {
    if (level.elevation < start.elevation) continue;
    const width = flueWidthOn(flue, level);
    if (!polygonInsidePolygon(flueSquare(flue.position, width), level.outline))
      throw new Error(`Le conduit doit rester dans le contour du niveau « ${level.name} ».`);
    const square = flueSquare(flue.position, width);
    if (level.walls.some((wall) => polygonsOverlap(square, wallFootprint(wall), 0)))
      throw new Error(`Le conduit doit passer à côté des murs du niveau « ${level.name} ».`);
    if (
      (level.floorVoids ?? []).some(
        (hole) =>
          pointInOrOnPolygon(flue.position, hole) ||
          distanceToPolygonBoundary(flue.position, hole) <= width / Math.SQRT2,
      )
    )
      throw new Error(`Le conduit rencontre une trémie du niveau « ${level.name} ».`);
    for (const other of fluesThrough(project, level)) {
      if (other.id === flue.id) continue;
      const otherWidth = flueWidthOn(other, level);
      const clearance = (width + otherWidth) / 2 + 0.002;
      if (
        Math.abs(other.position[0] - flue.position[0]) < clearance &&
        Math.abs(other.position[1] - flue.position[1]) < clearance
      )
        throw new Error('Deux conduits ne peuvent pas se chevaucher.');
    }
  }
}

export function placeFlue(
  project: HouseProject,
  levelId: string,
  position: Point2,
  id: string,
): HouseProject {
  const flue = { id, levelId, position, diameter: 0.15, casing: 0.4, stack: 0.5, aboveRidge: 0.4 };
  checkFlue(project, flue);
  return { ...project, flues: [...(project.flues ?? []), flue] };
}

export function updateFlue(
  project: HouseProject,
  id: string,
  field: FlueField,
  value: number,
): HouseProject {
  return {
    ...project,
    flues: project.flues?.map((flue) => {
      if (flue.id !== id) return flue;
      const next = { ...flue, [field]: value };
      checkFlue(project, next);
      return next;
    }),
  };
}

/** Colour of the stack above the roof; `undefined` goes back to brick. */
export function setStackColor(
  project: HouseProject,
  id: string,
  color: string | undefined,
): HouseProject {
  if (color !== undefined && !PAINT_COLOR.test(color)) throw new Error('Couleur invalide.');
  return {
    ...project,
    flues: project.flues?.map((flue) => {
      if (flue.id !== id) return flue;
      const { stackColor: _, ...rest } = flue;
      return color ? { ...rest, stackColor: color } : rest;
    }),
  };
}

export function moveFlue(project: HouseProject, id: string, position: Point2): HouseProject {
  return {
    ...project,
    flues: project.flues?.map((flue) => {
      if (flue.id !== id) return flue;
      const next = { ...flue, position };
      checkFlue(project, next);
      return next;
    }),
  };
}

export function removeFlue(project: HouseProject, id: string): HouseProject {
  const { flues, ...rest } = project;
  const remaining = flues?.filter((flue) => flue.id !== id);
  return remaining?.length ? { ...rest, flues: remaining } : rest;
}
