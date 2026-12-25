import type { Point2 } from '../../../model/types';
import { localToWorld } from '../../localFrame';
import type { FurnitureItem } from '../../model';
import type { CategoryModel } from '../categoryModel';

/** The trunk's width, as a share of the crown's smaller side. */
export const TRUNK = 0.09;

/** The crown may hang over a terrace, a car or a hedge: only the trunk is solid. */
function trunk(item: FurnitureItem) {
  const half = (Math.min(item.width, item.depth) * TRUNK) / 2;
  const corners: Point2[] = [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ];
  return [
    { polygon: corners.map(([x, z]) => localToWorld(item, x, z)), bottom: 0, top: item.height },
  ];
}

export const treeModel: CategoryModel = {
  presets: {
    tree: {
      name: 'Arbre',
      label: 'Arbre',
      width: 3.4,
      depth: 3.4,
      height: 4.8,
      color: '#6f9440',
    },
    conifer: {
      name: 'Conifère',
      label: 'Conifère',
      width: 2.2,
      depth: 2.2,
      height: 4.6,
      color: '#5b8a55',
    },
  },
  solidVolumes: trunk,
  shelters: true,
  round: true,
  fixedSurface: true,
};

export const shrubModel: CategoryModel = {
  presets: {
    shrub: {
      name: 'Arbuste',
      label: 'Arbuste',
      width: 1.2,
      depth: 1.1,
      height: 0.9,
      color: '#7a9c48',
    },
  },
  round: true,
  fixedSurface: true,
};

export const flowerBedModel: CategoryModel = {
  presets: {
    'flower-bed': {
      name: 'Massif de fleurs',
      label: 'Massif de fleurs',
      width: 2.2,
      depth: 1.2,
      height: 0.55,
      color: '#d98aa2',
    },
  },
  round: true,
  fixedSurface: true,
};
