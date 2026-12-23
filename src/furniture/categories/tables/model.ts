import { localRectangle } from '../../localFrame';
import type { DeskParams, FurnitureItem } from '../../model';
import { fail, record } from '../../validation';
import {
  anyParamsExtras,
  type CategoryModel,
  type ParamsCodec,
  type SolidVolume,
} from '../categoryModel';

export const DEFAULT_DESK: DeskParams = { base: 'legs', drawers: true };
export const deskParams = (item: FurnitureItem): DeskParams =>
  (item.kind === 'desk' && item.params) || DEFAULT_DESK;

export const tableTop = (height: number) => Math.min(height * 0.08, 0.03);
/** Of a leg at the top, where it is widest. */
export const legRadius = ({ width, depth }: Pick<FurnitureItem, 'width' | 'depth'>) =>
  Math.min(0.028, Math.min(width, depth) * 0.05);
/** Base of an electric desk. */
export const LIFT = {
  /** From the end of the top to the axis of a column. */
  inset: (width: number) => Math.min(0.25, width * 0.2),
  foot: { width: 0.07, height: 0.03, reach: 0.88 },
  column: { width: 0.08, depth: 0.05 },
} as const;
/** The drawer unit under the right of the top, its front at `reach` from the middle of the depth. */
export const DESK_DRAWERS = ({ width, depth, height }: FurnitureItem) => ({
  left: width * 0.17,
  right: width * 0.47,
  bottom: height * 0.645,
  top: height - tableTop(height),
  reach: depth * 0.4,
});

function topAndLegs(item: FurnitureItem): SolidVolume[] {
  const { width: w, depth: d, height: h } = item;
  const legTop = h - tableTop(h);
  const t = 2 * legRadius(item);
  return [
    { polygon: localRectangle(item, -w / 2, -d / 2, w / 2, d / 2), bottom: legTop, top: h },
    ...[-1, 1].flatMap((sx) =>
      [-1, 1].map((sz) => {
        const [cx, cz] = [sx * (w / 2 - t), sz * (d / 2 - t)];
        return {
          polygon: localRectangle(item, cx - t, cz - t, cx + t, cz + t),
          bottom: 0,
          top: legTop,
        };
      }),
    ),
  ];
}

const deskExtras: ParamsCodec<DeskParams> = {
  pack(writer, params) {
    writer.oneOf(['legs', 'lift'], params.base);
    writer.b(params.drawers);
  },
  unpack: (reader) => ({ base: reader.oneOf(['legs', 'lift']), drawers: reader.b() }),
};

export const tablesModel: CategoryModel = {
  presets: {
    table: {
      name: 'Table',
      label: 'Table',
      width: 1.6,
      depth: 0.9,
      height: 0.75,
      actions: ['table-chairs'],
    },
    'coffee-table': {
      name: 'Table basse',
      label: 'Table basse',
      width: 1.1,
      depth: 0.6,
      height: 0.4,
    },
    'side-table': {
      name: 'Table d’appoint',
      label: 'Table d’appoint',
      width: 0.5,
      depth: 0.5,
      height: 0.5,
    },
  },
  // Tabletop and legs apart, so seating tucked under the top is not an overlap.
  solidVolumes: topAndLegs,
};

export const deskModel: CategoryModel = {
  extras: anyParamsExtras({
    used: (params) => params !== undefined,
    pack: deskExtras.pack,
    unpack: deskExtras.unpack,
  }),
  presets: {
    desk: { name: 'Bureau', label: 'Bureau', width: 1.2, depth: 0.6, height: 0.75 },
  },
  validate(item) {
    if (item.kind !== 'desk' || item.params === undefined) return;
    const { params } = item;
    if (
      !record(params) ||
      !['legs', 'lift'].includes(params.base) ||
      typeof params.drawers !== 'boolean'
    )
      fail('Le piètement ou le caisson du bureau est invalide.');
  },
  complete(item, input) {
    if (item.kind === 'desk' && input.params) item.params = { ...DEFAULT_DESK, ...item.params };
  },
  solidVolumes(item) {
    const { width: w, depth: d } = item;
    const { base, drawers } = deskParams(item);
    const [slab, ...legs] = topAndLegs(item);
    const volumes = [slab];
    if (base === 'legs') volumes.push(...legs);
    else {
      const { inset, foot, column } = LIFT;
      for (const side of [-1, 1]) {
        const x = side * (w / 2 - inset(w));
        const block = (width: number, depth: number, bottom: number, top: number) =>
          volumes.push({
            polygon: localRectangle(item, x - width / 2, -depth / 2, x + width / 2, depth / 2),
            bottom,
            top,
          });
        block(foot.width, d * foot.reach, 0, foot.height);
        block(column.width, column.depth, foot.height, slab.bottom);
      }
    }
    if (drawers) {
      const { left, right, reach, bottom, top } = DESK_DRAWERS(item);
      volumes.push({ polygon: localRectangle(item, left, -reach, right, reach), bottom, top });
    }
    return volumes;
  },
};
