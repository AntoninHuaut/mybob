import type { CategoryModel } from '../categoryModel';

export const bathroomModel: CategoryModel = {
  presets: {
    toilet: { name: 'WC', label: 'WC', width: 0.38, depth: 0.65, height: 0.78 },
    bathtub: { name: 'Baignoire', label: 'Baignoire', width: 1.7, depth: 0.75, height: 0.58 },
    vanity: { name: 'Meuble vasque', label: 'Meuble vasque', width: 0.8, depth: 0.5, height: 0.85 },
  },
};
