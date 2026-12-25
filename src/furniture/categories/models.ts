import type { FurnitureKind } from '../model';
import type { CategoryAction, CategoryModel, FurniturePreset } from './categoryModel';
import { bathroomModel } from './bathroom/model';
import { bedModel } from './bed/model';
import { carModel } from './car/model';
import { customModel } from './custom/model';
import { hoodModel } from './hood/model';
import { kitchenModel } from './kitchen/model';
import { equipmentModel } from './equipment/model';
import { dressingModel } from './runs/model';
import { chairModel, officeChairModel, ottomanModel, stoolModel } from './seating/model';
import { cubeShelfModel } from './cube-shelf/model';
import { gardenShedModel, vegetableBedModel } from './garden/model';
import { flowerBedModel, shrubModel, treeModel } from './plants/model';
import { showerModel } from './shower/model';
import { sofaModel } from './sofa/model';
import { stovesModel } from './stoves/model';
import { storageModel } from './storage/model';
import { deskModel, tablesModel } from './tables/model';
import { turntableModel } from './turntable/model';
import { tvModel } from './tv/model';
import { wallLightModel } from './wall-light/model';
import { wallPlateModel } from './wall-plate/model';

/** The data rules of each category; the compiler flags a kind without one. */
export const CATEGORY_MODELS: Record<FurnitureKind, CategoryModel> = {
  // Families that own optional fields come first: they validate in this order.
  tv: tvModel,
  sofa: sofaModel,
  dressing: dressingModel,
  kitchen: kitchenModel,
  shower: showerModel,
  bed: bedModel,
  table: tablesModel,
  desk: deskModel,
  'coffee-table': tablesModel,
  'side-table': tablesModel,
  chair: chairModel,
  stool: stoolModel,
  ottoman: ottomanModel,
  wardrobe: storageModel,
  cabinet: storageModel,
  'tv-stand': storageModel,
  bookcase: storageModel,
  toilet: bathroomModel,
  bathtub: bathroomModel,
  vanity: bathroomModel,
  'wood-stove': stovesModel,
  'pellet-stove': stovesModel,
  fireplace: stovesModel,
  'washing-machine': equipmentModel,
  dryer: equipmentModel,
  'heat-pump': equipmentModel,
  'heat-pump-outdoor': equipmentModel,
  'water-softener': equipmentModel,
  'electrical-panel': equipmentModel,
  'wall-plate': wallPlateModel,
  'wall-light': wallLightModel,
  'office-chair': officeChairModel,
  'cube-shelf': cubeShelfModel,
  turntable: turntableModel,
  hood: hoodModel,
  'fiat-500e': carModel,
  'ford-fiesta': carModel,
  tree: treeModel,
  conifer: treeModel,
  shrub: shrubModel,
  'vegetable-bed': vegetableBedModel,
  'garden-shed': gardenShedModel,
  'flower-bed': flowerBedModel,
  custom: customModel,
};

/** Each family once, in validation order. */
export const CATEGORY_FAMILIES: readonly CategoryModel[] = [
  ...new Set(Object.values(CATEGORY_MODELS)),
];

export const categoryPreset = (kind: FurnitureKind): FurniturePreset =>
  CATEGORY_MODELS[kind].presets[kind]!;

export const offersAction = (kind: FurnitureKind, action: CategoryAction) =>
  categoryPreset(kind).actions?.includes(action) ?? false;
