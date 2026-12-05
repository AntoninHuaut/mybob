import { footprintParts, type FurnitureItem } from '../furniture/model';
import type { Level } from '../model/types';
import { bounds } from '../model/geometry';

/** Compact plan preview of one variant: room outlines plus real world-space furniture footprints. */
export function variantThumbnail(level: Level, items: FurnitureItem[]): string {
  const b = bounds(level.outline);
  const rooms = level.rooms
    .map((r) => `<polygon points="${r.polygon.map((p) => p.join(',')).join(' ')}"/>`)
    .join('');
  const furniture = items
    .map((item) => {
      const color = /^#[\da-f]{6}$/i.test(item.color) ? item.color : '#c4b39f';
      return footprintParts(item)
        .map(
          (poly) =>
            `<polygon points="${poly.map(([px, pz]) => `${px.toFixed(3)},${pz.toFixed(3)}`).join(' ')}" fill="${color}" stroke="#20312e" stroke-width="0.04"/>`,
        )
        .join('');
    })
    .join('');
  return `<svg class="variant-thumbnail-svg" viewBox="${b.minX - 0.3} ${b.minZ - 0.3} ${b.width + 0.6} ${b.depth + 0.6}" aria-hidden="true" focusable="false"><g fill="#efe9dc">${rooms}</g>${furniture}</svg>`;
}
