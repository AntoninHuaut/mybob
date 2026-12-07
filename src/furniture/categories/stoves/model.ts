import type { CategoryModel } from '../categoryModel';

export const stovesModel: CategoryModel = {
  presets: {
    'wood-stove': {
      name: 'Poêle à bois',
      label: 'Poêle à bois',
      width: 0.55,
      depth: 0.48,
      height: 0.92,
    },
    'pellet-stove': {
      name: 'Poêle à granulés',
      label: 'Poêle à granulés',
      width: 0.52,
      depth: 0.55,
      height: 1.05,
    },
    fireplace: {
      name: 'Cheminée / insert',
      label: 'Cheminée / insert',
      width: 1.05,
      depth: 0.55,
      height: 1.1,
    },
  },
};
