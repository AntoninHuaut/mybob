import { localRectangle } from '../../localFrame';
import type { CategoryModel, SolidVolume } from '../categoryModel';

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
    desk: { name: 'Bureau', label: 'Bureau', width: 1.2, depth: 0.6, height: 0.75 },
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
  solidVolumes(item) {
    const { width: w, depth: d, height: h } = item;
    const top = Math.min(h * 0.1, 0.07);
    const legTop = h - top;
    const t = Math.min(w, d) * 0.08;
    const volumes: SolidVolume[] = [
      { polygon: localRectangle(item, -w / 2, -d / 2, w / 2, d / 2), bottom: legTop, top: h },
    ];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cx = sx * (w / 2 - t);
        const cz = sz * (d / 2 - t);
        volumes.push({
          polygon: localRectangle(item, cx - t / 2, cz - t / 2, cx + t / 2, cz + t / 2),
          bottom: 0,
          top: legTop,
        });
      }
    }
    if (item.kind === 'desk') {
      volumes.push({
        polygon: localRectangle(item, w * 0.17, -d * 0.4, w * 0.47, d * 0.4),
        bottom: h * 0.645,
        top: Math.min(h, h * 0.915),
      });
    }
    return volumes;
  },
};
