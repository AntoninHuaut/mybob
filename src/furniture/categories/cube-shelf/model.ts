import type { CubeShelfParams } from '../../model';
import { fail, record } from '../../validation';
import { anyParamsCodec, type CategoryModel, type ParamsCodec } from '../categoryModel';

export const SHELF_FILLINGS = ['empty', 'records'] as const;
export const MAX_SHELF_CELLS = { columns: 12, rows: 8 } as const;

const codec: ParamsCodec<CubeShelfParams> = {
  pack(writer, params) {
    writer.u(params.columns);
    writer.u(params.rows);
    writer.oneOf(SHELF_FILLINGS, params.filling);
  },
  unpack: (reader) => ({
    columns: reader.count(MAX_SHELF_CELLS.columns),
    rows: reader.count(MAX_SHELF_CELLS.rows),
    filling: reader.oneOf(SHELF_FILLINGS),
  }),
};

export const cubeShelfModel: CategoryModel = {
  codec: anyParamsCodec(codec),
  presets: {
    'cube-shelf': {
      name: 'Étagère à cases',
      label: 'Étagère à cases',
      width: 1.47,
      depth: 0.39,
      height: 0.75,
      params: { columns: 4, rows: 2, filling: 'empty' },
    },
  },
  validate(item) {
    if (item.kind !== 'cube-shelf') return;
    const p = item.params;
    const cells = (value: unknown, max: number) =>
      Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max;
    if (
      !record(p) ||
      !cells(p.columns, MAX_SHELF_CELLS.columns) ||
      !cells(p.rows, MAX_SHELF_CELLS.rows) ||
      !SHELF_FILLINGS.includes(p.filling)
    )
      fail(
        `Une étagère à cases compte de 1 à ${MAX_SHELF_CELLS.columns} colonnes et de 1 à ${MAX_SHELF_CELLS.rows} rangées.`,
      );
  },
};
