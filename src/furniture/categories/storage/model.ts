import type { CategoryModel } from '../categoryModel';

export const storageModel: CategoryModel = {
  presets: {
    wardrobe: { name: 'Armoire', label: 'Armoire', width: 1.2, depth: 0.6, height: 2 },
    cabinet: { name: 'Commode', label: 'Commode', width: 0.9, depth: 0.45, height: 0.9 },
    'tv-stand': {
      name: 'Meuble TV',
      label: 'Meuble TV',
      width: 1.6,
      depth: 0.4,
      height: 0.55,
      actions: ['add-tv'],
    },
    bookcase: { name: 'Bibliothèque', label: 'Bibliothèque', width: 0.8, depth: 0.3, height: 1.8 },
  },
};
