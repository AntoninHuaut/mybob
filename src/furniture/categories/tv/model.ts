import { televisionDimensions } from '../../television';
import { fail, finite } from '../../validation';
import type { CategoryModel } from '../categoryModel';

const DEFAULT_TELEVISION = televisionDimensions(55);

export const tvModel: CategoryModel = {
  fields: ['tvDiagonalInches'],
  presets: {
    tv: {
      name: 'Téléviseur',
      label: 'Téléviseur',
      width: DEFAULT_TELEVISION.width,
      depth: DEFAULT_TELEVISION.depth,
      height: DEFAULT_TELEVISION.height,
      elevation: 0.6,
      tvDiagonalInches: 55,
    },
  },
  validate(item, owner) {
    if (item.tvDiagonalInches === undefined) return;
    if (
      !owner ||
      !finite(item.tvDiagonalInches) ||
      item.tvDiagonalInches < 5 ||
      item.tvDiagonalInches > 300
    )
      fail(
        'La diagonale est réservée aux téléviseurs et doit être comprise entre 5 et 300 pouces.',
      );
    const screen = televisionDimensions(item.tvDiagonalInches);
    if (screen.screenWidth > item.width + 0.000001 || screen.screenHeight > item.height + 0.000001)
      fail(
        'L’écran indiqué ne tient pas dans les dimensions du téléviseur. Corrigez les mesures ou retirez la diagonale.',
      );
  },
  complete(item, input) {
    if (input.tvDiagonalInches !== undefined) {
      const dimensions = televisionDimensions(input.tvDiagonalInches);
      if (input.width === undefined) item.width = dimensions.width;
      if (input.depth === undefined) item.depth = dimensions.depth;
      if (input.height === undefined) item.height = dimensions.height;
      if (
        dimensions.screenWidth > item.width + 0.000001 ||
        dimensions.screenHeight > item.height + 0.000001
      )
        delete item.tvDiagonalInches;
    } else if (input.width !== undefined || input.height !== undefined)
      delete item.tvDiagonalInches;
  },
};
