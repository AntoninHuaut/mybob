import { localRectangle } from '../../localFrame';
import type { SofaConfiguration } from '../../model';
import { fail, finite, record } from '../../validation';
import { anyParamsCodec, optionalCodec, type CategoryModel } from '../categoryModel';

const sofaCodec = optionalCodec<SofaConfiguration>({
  pack(writer, sofa) {
    writer.oneOf(['corner', 'chaise'], sofa.shape);
    writer.oneOf(['left', 'right'], sofa.side);
    writer.mm(sofa.seatDepth);
    writer.mm(sofa.returnWidth);
  },
  unpack: (reader) => ({
    shape: reader.oneOf(['corner', 'chaise']),
    side: reader.oneOf(['left', 'right']),
    seatDepth: reader.mm(),
    returnWidth: reader.mm(),
  }),
});

export const sofaModel: CategoryModel = {
  codec: anyParamsCodec(sofaCodec),
  presets: {
    sofa: { name: 'Canapé', label: 'Canapé', width: 2.1, depth: 0.9, height: 0.85 },
  },
  validate(item) {
    if (item.kind !== 'sofa' || item.params === undefined) return;
    const sofa = item.params;
    if (
      !record(sofa) ||
      !['corner', 'chaise'].includes(sofa.shape) ||
      !['left', 'right'].includes(sofa.side) ||
      !finite(sofa.seatDepth) ||
      sofa.seatDepth < 0.2 ||
      sofa.seatDepth > item.depth - 0.05 ||
      !finite(sofa.returnWidth) ||
      sofa.returnWidth < 0.2 ||
      sofa.returnWidth > item.width - 0.05
    )
      fail(
        'Vérifiez les mesures : la profondeur totale du côté allongé doit dépasser celle du corps du canapé, et la largeur du retour doit être inférieure à la largeur totale.',
      );
  },
  complete(item, input) {
    if (item.kind !== 'sofa' || !input.params) return;
    // A shaped sofa starts larger than a straight one.
    if (input.width === undefined) item.width = 2.8;
    if (input.depth === undefined) item.depth = 1.8;
    item.params = {
      shape: 'corner',
      side: 'left',
      seatDepth: Math.min(0.9, item.depth * 0.55),
      returnWidth: Math.min(0.9, item.width / 3),
      ...(input.params as Partial<SofaConfiguration>),
    };
  },
  // Two convex pieces: the full-width back run and the forward return.
  footprintParts(item) {
    if (item.kind !== 'sofa' || !item.params) return undefined;
    const { seatDepth, returnWidth, side } = item.params;
    const runFront = -item.depth / 2 + seatDepth;
    const left = side === 'left' ? -item.width / 2 : item.width / 2 - returnWidth;
    return [
      localRectangle(item, -item.width / 2, -item.depth / 2, item.width / 2, runFront),
      localRectangle(item, left, runFront, left + returnWidth, item.depth / 2),
    ];
  },
};
