import type { CategoryModel, FurniturePreset } from '../categoryModel';

const white = '#f1f1ee';
const named = (
  name: string,
  width: number,
  depth: number,
  height: number,
  elevation?: number,
): FurniturePreset => ({
  name,
  label: name,
  width,
  depth,
  height,
  color: white,
  ...(elevation === undefined ? {} : { elevation }),
});

export const equipmentModel: CategoryModel = {
  presets: {
    'washing-machine': named('Lave-linge', 0.6, 0.6, 0.85),
    dryer: named('Sèche-linge', 0.6, 0.6, 0.85),
    'heat-pump': named('Pompe à chaleur (intérieur)', 0.6, 0.65, 1.85),
    'heat-pump-outdoor': named('Pompe à chaleur (extérieur)', 1, 0.4, 0.8),
    'water-softener': named('Adoucisseur d’eau', 0.32, 0.5, 1.1),
    'electrical-panel': named('Tableau électrique', 0.55, 0.15, 0.9, 1),
  },
};
