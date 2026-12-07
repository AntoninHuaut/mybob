import type { CategoryModel } from '../categoryModel';

export const customModel: CategoryModel = {
  presets: {
    custom: {
      name: 'Meuble sur mesure',
      label: 'Volume sur mesure',
      width: 1,
      depth: 0.6,
      height: 0.8,
      minDimension: {
        size: 0.005,
        message:
          'Les dimensions du meuble personnalisé doivent être comprises entre 0,5 cm et 20 m.',
      },
    },
  },
};
