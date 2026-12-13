import type { BedParams } from '../../model';
import { fail, finite, record } from '../../validation';
import { anyParamsCodec, optionalCodec, type CategoryModel } from '../categoryModel';

export const BED_LEG_SHAPES = ['square', 'round'] as const;
const HEX_COLOR = /^#[\da-f]{6}$/i;

/** Parametric defaults matching today's legacy bed proportions for a given height. */
export const defaultBedParams = (height: number): BedParams => ({
  headboard: true,
  legShape: 'square',
  legHeight: Math.round(height * 120) / 1000,
  legColor: '#5e4736',
  baseHeight: Math.round(height * 280) / 1000,
  mattressHeight: Math.round(height * 270) / 1000,
});

const bedCodec = optionalCodec<BedParams>({
  pack(writer, params) {
    writer.b(params.headboard);
    writer.oneOf(BED_LEG_SHAPES, params.legShape);
    writer.mm(params.legHeight);
    writer.color(params.legColor);
    writer.mm(params.baseHeight);
    writer.mm(params.mattressHeight);
    writer.b(params.beddingColor !== undefined);
    if (params.beddingColor !== undefined) writer.color(params.beddingColor);
  },
  unpack(reader) {
    const params: BedParams = {
      headboard: reader.b(),
      legShape: reader.oneOf(BED_LEG_SHAPES),
      legHeight: reader.mm(),
      legColor: reader.color(),
      baseHeight: reader.mm(),
      mattressHeight: reader.mm(),
    };
    if (reader.b()) params.beddingColor = reader.color();
    return params;
  },
});

export const bedModel: CategoryModel = {
  codec: anyParamsCodec(bedCodec),
  presets: {
    bed: { name: 'Lit', label: 'Lit', width: 1.6, depth: 2, height: 0.55 },
  },
  validate(item) {
    if (item.kind !== 'bed' || item.params === undefined) return;
    const params = item.params;
    if (
      !record(params) ||
      typeof params.headboard !== 'boolean' ||
      !BED_LEG_SHAPES.includes(params.legShape) ||
      !finite(params.legHeight) ||
      params.legHeight < 0 ||
      params.legHeight > 0.6 ||
      typeof params.legColor !== 'string' ||
      !HEX_COLOR.test(params.legColor) ||
      !finite(params.baseHeight) ||
      params.baseHeight < 0.02 ||
      params.baseHeight > 0.6 ||
      !finite(params.mattressHeight) ||
      params.mattressHeight < 0.05 ||
      params.mattressHeight > 0.6 ||
      params.legHeight + params.baseHeight + params.mattressHeight > item.height + 1e-6 ||
      (params.beddingColor !== undefined &&
        (typeof params.beddingColor !== 'string' || !HEX_COLOR.test(params.beddingColor)))
    )
      fail('Les paramètres du lit sont invalides.');
  },
};
