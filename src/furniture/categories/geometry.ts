import type { FurnitureKind } from '../model';
import type { PieceBuilder } from './geometryContext';
import { bathtub, toilet, vanity } from './bathroom/geometry';
import { bed } from './bed/geometry';
import { fiat500e, fordFiesta } from './car/geometry';
import { plainBlock } from './custom/geometry';
import { electricalPanel, heatPump, laundry, outdoorUnit, softener } from './equipment/geometry';
import { cubeShelf } from './cube-shelf/geometry';
import { hood } from './hood/geometry';
import { dressing } from './runs/geometry';
import { kitchen } from './kitchen/geometry';
import { chair, officeChair, ottoman, stool } from './seating/geometry';
import { conifer, flowerBed, shrub, tree } from './plants/geometry';
import { gardenShed, vegetableBed } from './garden/geometry';
import { shower } from './shower/geometry';
import { sofa } from './sofa/geometry';
import { stove } from './stoves/geometry';
import { bookcase, drawerChest, tvStand, wardrobe } from './storage/geometry';
import { desk, table } from './tables/geometry';
import { turntable } from './turntable/geometry';
import { tv } from './tv/geometry';
import { wallLight } from './wall-light/geometry';
import { wallPlate } from './wall-plate/geometry';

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
  desk,
  cabinet: drawerChest,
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
  'washing-machine': laundry,
  dryer: laundry,
  'heat-pump': heatPump,
  'heat-pump-outdoor': outdoorUnit,
  'water-softener': softener,
  'electrical-panel': electricalPanel,
  'wall-plate': wallPlate,
  'wall-light': wallLight,
  'office-chair': officeChair,
  'cube-shelf': cubeShelf,
  turntable,
  hood,
  'fiat-500e': fiat500e,
  'ford-fiesta': fordFiesta,
  tree,
  conifer,
  shrub,
  'vegetable-bed': vegetableBed,
  'garden-shed': gardenShed,
  'flower-bed': flowerBed,
};
