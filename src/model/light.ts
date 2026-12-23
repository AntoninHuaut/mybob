import { groundLevel, pointInPolygon, roofFaceHeightAt, roofFacePlanOutline } from './geometry';
import { levelAbove } from './stairs';
import type { HouseProject, Level, Point2 } from './types';

export const MAX_LIGHTS = 500;
/** Radius of the ceiling fixture, in metres. */
export const LIGHT_RADIUS = 0.13;

export const lightAt = (level: Level, at: Point2) =>
  level.lights.find(
    ({ position }) => Math.hypot(position[0] - at[0], position[1] - at[1]) <= LIGHT_RADIUS,
  );

const inRoom = (level: Level, at: Point2) =>
  level.rooms.some((room) => pointInPolygon(at, room.polygon));

/** Outside the level, under an upper storey or a roof. */
function underOverhang(project: HouseProject, level: Level, at: Point2) {
  if (pointInPolygon(at, level.outline)) return false;
  const ground = groundLevel(project).elevation;
  return (
    project.levels.some(
      ({ elevation, outline }) => elevation > level.elevation && pointInPolygon(at, outline),
    ) ||
    (project.site?.roofs ?? []).some(({ vertices, faces }) =>
      faces.some(
        (face) =>
          pointInPolygon(at, roofFacePlanOutline(vertices, face)) &&
          ground + roofFaceHeightAt(vertices, face, ...at) > level.elevation,
      ),
    )
  );
}

function checkLight(project: HouseProject, level: Level, position: Point2) {
  if (!inRoom(level, position)) {
    if (underOverhang(project, level, position)) return;
    throw new Error('Le luminaire doit être dans une pièce ou sous un débord de toit.');
  }
  if (levelAbove(project, level)?.floorVoids?.some((hole) => pointInPolygon(position, hole)))
    throw new Error('Pas de plafond ici : la trémie du dessus s’ouvre à cet endroit.');
}

const withLights = (project: HouseProject, level: Level, lights: Level['lights']) => ({
  ...project,
  levels: project.levels.map((item) => (item.id === level.id ? { ...item, lights } : item)),
});

const levelOf = (project: HouseProject, id: string) => {
  const level = project.levels.find(({ lights }) => lights.some((light) => light.id === id));
  if (!level) throw new Error('Ce luminaire n’existe plus.');
  return level;
};

export function placeLight(
  project: HouseProject,
  levelId: string,
  position: Point2,
  id: string,
): HouseProject {
  const level = project.levels.find((item) => item.id === levelId)!;
  if (level.lights.length >= MAX_LIGHTS)
    throw new Error(`Un niveau porte au plus ${MAX_LIGHTS} luminaires.`);
  checkLight(project, level, position);
  return withLights(project, level, [...level.lights, { id, position }]);
}

export function moveLight(project: HouseProject, id: string, position: Point2): HouseProject {
  const level = levelOf(project, id);
  checkLight(project, level, position);
  return withLights(
    project,
    level,
    level.lights.map((light) => (light.id === id ? { ...light, position } : light)),
  );
}

export function removeLight(project: HouseProject, id: string): HouseProject {
  const level = levelOf(project, id);
  return withLights(
    project,
    level,
    level.lights.filter((light) => light.id !== id),
  );
}
