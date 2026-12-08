import { withUniqueRoomIds, withUniqueWallIds } from './levelEdit';
import { anchorDormers } from './roofDormer';
import { withRoomViewpoints } from './roomViewpoint';
import { withStairVoids } from './stairEdit';
import type { HouseProject, Wall } from './types';

const sameGeometry = (a: Wall, b: Wall) =>
  a.thickness === b.thickness &&
  a.start[0] === b.start[0] &&
  a.start[1] === b.start[1] &&
  a.end[0] === b.end[0] &&
  a.end[1] === b.end[1];

/** Ids of the walls whose axis or thickness differ from `before`, or that are new. */
function changedWallIds(before: HouseProject, edited: HouseProject) {
  const old = new Map(before.levels.flatMap((level) => level.walls).map((w) => [w.id, w]));
  return edited.levels
    .flatMap((level) => level.walls)
    .filter((wall) => {
      const previous = old.get(wall.id);
      return !previous || !sameGeometry(previous, wall);
    })
    .map((wall) => wall.id);
}

/** Every normalisation a plan edit owes the rest of the project, applied to `edited`. */
export function commitPlanEdit(before: HouseProject, edited: HouseProject): HouseProject {
  const unique = withUniqueWallIds(before, withUniqueRoomIds(before, edited));
  const voided = withStairVoids(before, unique);
  // A new ceiling or height changes where each room can be visited from.
  const viewed = {
    ...voided,
    levels: voided.levels.map((level) =>
      before.levels.includes(level) ? level : withRoomViewpoints(level),
    ),
  };
  // A dormer follows the inner face of its wall whenever that wall moves or changes thickness.
  return changedWallIds(before, viewed).reduce(anchorDormers, viewed);
}
