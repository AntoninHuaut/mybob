import type { Point2 } from '../../../model/types';
import type { FurnitureItem } from '../../model';
import type { CategoryModel } from '../categoryModel';

export const wallLightModel: CategoryModel = {
  presets: {
    'wall-light': {
      name: 'Applique',
      label: 'Applique',
      width: 0.1,
      depth: 0.1,
      height: 0.2,
      elevation: 1.8,
      color: '#f1f1ee',
      minDimension: {
        size: 0.005,
        message: 'Les dimensions de l’applique doivent être comprises entre 0,5 cm et 20 m.',
      },
    },
  },
};

/** Off its wall, or the wall behind it would burn out. */
const LAMP_REACH = 0.35;

/** A wall light and the point of the plan it shines from, in front of it. */
export interface WallLamp {
  id: string;
  position: Point2;
  /** The lamp itself, `height` above the floor of its room. */
  seen?: { at: Point2; height: number };
}

export const wallLamps = (items: readonly FurnitureItem[]): WallLamp[] =>
  items
    .filter((item) => item.kind === 'wall-light')
    .map(({ id, position: [x, z], rotation, depth, elevation = 0, height }) => {
      const reach = Math.max(LAMP_REACH - depth / 2, depth / 2);
      return {
        id,
        position: [x + Math.sin(rotation) * reach, z + Math.cos(rotation) * reach],
        seen: { at: [x, z], height: elevation + height / 2 },
      };
    });
