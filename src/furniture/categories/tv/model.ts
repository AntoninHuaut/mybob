import { televisionDimensions } from '../../television';
import { fail, finite } from '../../validation';
import type { TvParams } from '../../model';
import { anyParamsCodec, optionalCodec, type CategoryModel } from '../categoryModel';

const DEFAULT_TELEVISION = televisionDimensions(55);

const tvCodec = optionalCodec<TvParams>({
  // Hundredths of an inch.
  pack: (writer, tv) => writer.u(Math.round(tv.diagonalInches * 100)),
  unpack: (reader) => ({ diagonalInches: reader.u() / 100 }),
});

export const tvModel: CategoryModel = {
  codec: anyParamsCodec(tvCodec),
  presets: {
    tv: {
      name: 'Téléviseur',
      label: 'Téléviseur',
      width: DEFAULT_TELEVISION.width,
      depth: DEFAULT_TELEVISION.depth,
      height: DEFAULT_TELEVISION.height,
      elevation: 0.6,
      params: { diagonalInches: 55 },
    },
  },
  validate(item) {
    if (item.kind !== 'tv' || item.params === undefined) return;
    const { diagonalInches } = item.params;
    if (!finite(diagonalInches) || diagonalInches < 5 || diagonalInches > 300)
      fail('La diagonale doit être comprise entre 5 et 300 pouces.');
    const screen = televisionDimensions(diagonalInches);
    if (screen.screenWidth > item.width + 0.000001 || screen.screenHeight > item.height + 0.000001)
      fail(
        'L’écran indiqué ne tient pas dans les dimensions du téléviseur. Corrigez les mesures ou retirez la diagonale.',
      );
  },
  complete(item, input) {
    if (item.kind !== 'tv') return;
    if (input.params?.diagonalInches !== undefined) {
      const dimensions = televisionDimensions(input.params.diagonalInches);
      if (input.width === undefined) item.width = dimensions.width;
      if (input.depth === undefined) item.depth = dimensions.depth;
      if (input.height === undefined) item.height = dimensions.height;
      if (
        dimensions.screenWidth > item.width + 0.000001 ||
        dimensions.screenHeight > item.height + 0.000001
      )
        delete item.params;
    } else if (input.width !== undefined || input.height !== undefined) delete item.params;
  },
};
