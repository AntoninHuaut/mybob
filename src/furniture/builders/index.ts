import type { FurnitureKind } from '../model';
import type { PieceBuilder } from './context';
import { bathtub, toilet, vanity } from './bathroom';
import { dressing } from './dressing';
import { kitchen } from './kitchen';
import { bed, chair, ottoman, stool } from './seating';
import { shower } from './shower';
import { sofa } from './sofa';
import { stove } from './stoves';
import { bookcase, tvStand, wardrobe } from './storage';
import { table } from './tables';
import { tv } from './tv';

const plainBlock: PieceBuilder = ({ box, w, h, d }) => box(w, h, d, 0, h / 2, 0);

/** One geometry builder per furniture kind; the compiler flags a kind without one. */
export const PIECE_BUILDERS: Record<FurnitureKind, PieceBuilder> = {
  sofa,
  table,
  chair,
  stool,
  bed,
  wardrobe,
  dressing,
  kitchen,
  desk: table,
  cabinet: wardrobe,
  custom: plainBlock,
  'tv-stand': tvStand,
  tv,
  'coffee-table': table,
  bookcase,
  ottoman,
  'side-table': table,
  toilet,
  shower,
  bathtub,
  vanity,
  'wood-stove': stove,
  'pellet-stove': stove,
  fireplace: stove,
};
