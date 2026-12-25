import type { CategoryModel } from '../categoryModel';

export const vegetableBedModel: CategoryModel = {
  presets: {
    'vegetable-bed': {
      name: 'Potager',
      label: 'Potager',
      width: 4,
      depth: 2.2,
      height: 1.1,
      color: '#a07a52',
    },
  },
};

export const gardenShedModel: CategoryModel = {
  presets: {
    'garden-shed': {
      name: 'Cabanon',
      label: 'Cabanon de jardin',
      width: 2.6,
      depth: 2.2,
      height: 2.5,
      color: '#b08a60',
      minDimension: { size: 1, message: 'Un cabanon mesure au moins 1 m de côté et de haut.' },
    },
  },
};
