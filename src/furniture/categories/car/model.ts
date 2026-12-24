import type { CategoryModel } from '../categoryModel';

/** Sizes of the real cars, mirrors excluded; the front looks towards +z. */
export const carModel: CategoryModel = {
  presets: {
    'fiat-500e': {
      name: 'Fiat 500 électrique',
      label: 'Fiat 500 électrique',
      width: 1.683,
      depth: 3.632,
      height: 1.527,
      color: '#77716b',
    },
    'ford-fiesta': {
      name: 'Ford Fiesta 2018',
      label: 'Ford Fiesta 2018',
      width: 1.735,
      depth: 4.04,
      height: 1.476,
      color: '#121316',
    },
  },
};
