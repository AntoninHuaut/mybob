import { localRectangle } from '../../localFrame';
import type { SofaConfiguration, SofaUpholstery } from '../../model';
import { fail, finite, record } from '../../validation';
import { anyParamsCodec, optionalCodec, type CategoryModel } from '../categoryModel';

const upholsteryCodec = optionalCodec<SofaUpholstery>({
  pack(writer, upholstery) {
    writer.u(upholstery.seats);
    writer.mm(upholstery.seatHeight);
    writer.mm(upholstery.backHeight);
    writer.mm(upholstery.armHeight);
    writer.mm(upholstery.armWidth);
    writer.b(upholstery.headrests);
  },
  unpack: (reader) => ({
    seats: reader.u(),
    seatHeight: reader.mm(),
    backHeight: reader.mm(),
    armHeight: reader.mm(),
    armWidth: reader.mm(),
    headrests: reader.b(),
  }),
});

const upholsteryValid = (u: unknown, height: number, width: number, returnWidth: number) =>
  record(u) &&
  finite(u.seats) &&
  Number.isInteger(u.seats) &&
  u.seats >= 1 &&
  u.seats <= 6 &&
  finite(u.seatHeight) &&
  u.seatHeight >= 0.2 &&
  finite(u.backHeight) &&
  u.backHeight > u.seatHeight &&
  u.backHeight <= height &&
  finite(u.armHeight) &&
  u.armHeight > u.seatHeight &&
  u.armHeight <= height &&
  finite(u.armWidth) &&
  u.armWidth >= 0.05 &&
  2 * u.armWidth + returnWidth < width &&
  typeof u.headrests === 'boolean';

const sofaCodec = optionalCodec<SofaConfiguration>({
  pack(writer, sofa) {
    writer.oneOf(['corner', 'chaise'], sofa.shape);
    writer.oneOf(['left', 'right'], sofa.side);
    writer.mm(sofa.seatDepth);
    writer.mm(sofa.returnWidth);
    upholsteryCodec.pack(writer, sofa.upholstery);
  },
  unpack(reader) {
    const sofa: SofaConfiguration = {
      shape: reader.oneOf(['corner', 'chaise']),
      side: reader.oneOf(['left', 'right']),
      seatDepth: reader.mm(),
      returnWidth: reader.mm(),
    };
    const upholstery = upholsteryCodec.unpack(reader);
    if (upholstery) sofa.upholstery = upholstery;
    return sofa;
  },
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
    if (
      sofa.upholstery !== undefined &&
      !upholsteryValid(sofa.upholstery, item.height, item.width, sofa.returnWidth)
    )
      fail(
        'Vérifiez les mesures des coussins : de 1 à 6 places, assise d’au moins 20 cm, dossier et accoudoirs plus hauts que l’assise sans dépasser la hauteur totale, accoudoirs d’au moins 5 cm laissant la place au retour.',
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
