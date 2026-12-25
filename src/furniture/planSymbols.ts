import { CATEGORY_MODELS } from './categories/models';
import { TRUNK } from './categories/plants/model';
import type { Point2 } from '../model/types';
import type { FurnitureItem, WallPlatePost } from './model';
import { islandUnits } from './categories/kitchen/model';
import { dressingBounds, dressingPlacements } from './categories/runs/model';
import { deskParams } from './categories/tables/model';
import { showerPanelRects } from './categories/shower/panels';
import { postOffsets } from './categories/wall-plate/model';

export interface LocalFootprintRect {
  cx: number;
  cz: number;
  width: number;
  depth: number;
}

function rectLines(left: number, back: number, right: number, front: number): Point2[] {
  return [
    [left, back],
    [right, back],
    [right, front],
    [left, front],
    [left, back],
  ];
}

function ovalLines(cx: number, cz: number, rx: number, rz: number, segments = 16): Point2[] {
  const pts: Point2[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * rx, cz + Math.sin(a) * rz]);
  }
  return pts;
}

function roundedRectLines(
  left: number,
  back: number,
  right: number,
  front: number,
  radius: number,
): Point2[] {
  const r = Math.max(0.01, Math.min(radius, (right - left) / 2, (front - back) / 2));
  const corners: [number, number, number][] = [
    [right - r, back + r, -Math.PI / 2],
    [right - r, front - r, 0],
    [left + r, front - r, Math.PI / 2],
    [left + r, back + r, Math.PI],
  ];
  const pts: Point2[] = [];
  const steps = 3;
  for (const [cx, cz, start] of corners) {
    for (let i = 0; i <= steps; i++) {
      const a = start + (i / steps) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
  }
  pts.push(pts[0]);
  return pts;
}

function runRects(
  runDepth: number,
  runs: { length: number; turn?: 'left' | 'right' }[],
): LocalFootprintRect[] {
  const { centerX, centerZ } = dressingBounds(runDepth, runs);
  return dressingPlacements(runDepth, runs).map(({ start, direction, length, depth }) => {
    const [dx, dz] = direction;
    const rx = -dz,
      rz = dx;
    const cx = start[0] + dx * (length / 2) + rx * (depth / 2) - centerX;
    const cz = start[1] + dz * (length / 2) + rz * (depth / 2) - centerZ;
    return {
      cx,
      cz,
      width: Math.abs(dx) * length + Math.abs(rx) * depth,
      depth: Math.abs(dz) * length + Math.abs(rz) * depth,
    };
  });
}

/** Opaque local-space footprint rectangles backing the 2D architectural Plan symbols. */
export function planSymbolRects(item: FurnitureItem): LocalFootprintRect[] {
  if (item.kind === 'sofa' && item.params) {
    const { seatDepth, returnWidth, side } = item.params;
    const runFront = -item.depth / 2 + seatDepth;
    const left = side === 'left' ? -item.width / 2 : item.width / 2 - returnWidth;
    return [
      {
        cx: 0,
        cz: (-item.depth / 2 + runFront) / 2,
        width: item.width,
        depth: seatDepth,
      },
      {
        cx: left + returnWidth / 2,
        cz: (runFront + item.depth / 2) / 2,
        width: returnWidth,
        depth: item.depth - seatDepth,
      },
    ];
  }
  if ((item.kind === 'dressing' || item.kind === 'kitchen') && item.params) {
    return runRects(item.params.runDepth, item.params.runs);
  }
  // A square would hide what stands under a crown, and stick out of its round outline.
  if (CATEGORY_MODELS[item.kind].round) return [];
  return [{ cx: 0, cz: 0, width: item.width, depth: item.depth }];
}

/** Symbols of an electrical plan, `r` around a post's centre, in front of the plate. */
function postSymbol(post: WallPlatePost, x: number, z: number, r: number): Point2[][] {
  switch (post) {
    case 'socket':
      return [
        ovalLines(x, z, r, r),
        [
          [x - r * 0.5, z],
          [x + r * 0.5, z],
        ],
      ];
    case 'rj45':
      return [
        rectLines(x - r, z - r, x + r, z + r),
        rectLines(x - r * 0.4, z - r * 0.4, x + r * 0.4, z + r * 0.4),
      ];
    case 'tv':
      return [ovalLines(x, z, r, r), ovalLines(x, z, r * 0.4, r * 0.4, 8)];
    case 'cable':
      return [ovalLines(x, z, r * 0.5, r * 0.5, 8)];
    case 'switch':
      return [
        ovalLines(x, z - r * 0.5, r * 0.5, r * 0.5, 8),
        [
          [x + r * 0.35, z - r * 0.15],
          [x + r, z + r],
        ],
      ];
    case 'shutter':
      return [
        rectLines(x - r, z - r, x + r, z + r),
        [
          [x - r * 0.6, z - r * 0.15],
          [x, z - r * 0.7],
          [x + r * 0.6, z - r * 0.15],
        ],
        [
          [x - r * 0.6, z + r * 0.15],
          [x, z + r * 0.7],
          [x + r * 0.6, z + r * 0.15],
        ],
      ];
  }
}

/**
 * Architectural 2D plan symbol polylines in the piece's local XZ frame (`+Z` front, `-Z` back).
 */
export function planSymbolLines(item: FurnitureItem): Point2[][] {
  const w = item.width,
    d = item.depth,
    hw = w / 2,
    hd = d / 2;

  switch (item.kind) {
    case 'bed': {
      const head = Math.min(0.1, d * 0.07);
      const pillowD = Math.min(0.42, Math.max(0.16, (d - head) * 0.25));
      const pBack = -hd + head + 0.05;
      const pFront = pBack + pillowD;
      const lines: Point2[][] = [
        rectLines(-hw, -hd, hw, hd),
        [
          [-hw, -hd + head],
          [hw, -hd + head],
        ],
      ];
      const pad = Math.min(0.12, w * 0.08);
      if (w >= 1.1) {
        const gap = Math.min(0.08, w * 0.05);
        lines.push(rectLines(-hw + pad, pBack, -gap / 2, pFront));
        lines.push(rectLines(gap / 2, pBack, hw - pad, pFront));
      } else {
        lines.push(rectLines(-hw + pad, pBack, hw - pad, pFront));
      }
      const duvetZ = Math.min(hd * 0.15, pFront + 0.12);
      if (duvetZ < hd - 0.1) {
        lines.push([
          [-hw, duvetZ],
          [hw, duvetZ],
        ]);
        if (duvetZ + 0.1 < hd - 0.05) {
          lines.push([
            [-hw, duvetZ + 0.1],
            [hw, duvetZ + 0.1],
          ]);
        }
      }
      return lines;
    }

    case 'sofa': {
      if (item.params) {
        const { shape, side, seatDepth, returnWidth } = item.params;
        const runFront = -hd + seatDepth;
        const back = Math.min(0.16, seatDepth * 0.24);
        const arm = Math.min(0.14, w * 0.07, returnWidth * 0.25);
        const lines: Point2[][] = [];
        if (side === 'left') {
          lines.push([
            [-hw, -hd],
            [hw, -hd],
            [hw, runFront],
            [-hw + returnWidth, runFront],
            [-hw + returnWidth, hd],
            [-hw, hd],
            [-hw, -hd],
          ]);
          lines.push([
            [-hw + arm, -hd + back],
            [hw - arm, -hd + back],
          ]);
          if (shape === 'corner') {
            lines.push([
              [-hw + back, -hd + back],
              [-hw + back, hd - arm],
            ]);
          } else {
            lines.push([
              [-hw + arm, -hd + back],
              [-hw + arm, hd],
            ]);
          }
          lines.push([
            [hw - arm, -hd + back],
            [hw - arm, runFront],
          ]);
        } else {
          lines.push([
            [-hw, -hd],
            [hw, -hd],
            [hw, hd],
            [hw - returnWidth, hd],
            [hw - returnWidth, runFront],
            [-hw, runFront],
            [-hw, -hd],
          ]);
          lines.push([
            [-hw + arm, -hd + back],
            [hw - arm, -hd + back],
          ]);
          if (shape === 'corner') {
            lines.push([
              [hw - back, -hd + back],
              [hw - back, hd - arm],
            ]);
          } else {
            lines.push([
              [hw - arm, -hd + back],
              [hw - arm, hd],
            ]);
          }
          lines.push([
            [-hw + arm, -hd + back],
            [-hw + arm, runFront],
          ]);
        }
        return lines;
      }
      const back = Math.min(0.16, d * 0.22);
      const arm = Math.min(0.14, w * 0.08);
      const lines: Point2[][] = [
        rectLines(-hw, -hd, hw, hd),
        [
          [-hw + arm, -hd + back],
          [hw - arm, -hd + back],
        ],
        [
          [-hw + arm, -hd + back],
          [-hw + arm, hd],
        ],
        [
          [hw - arm, -hd + back],
          [hw - arm, hd],
        ],
      ];
      const cushions = w >= 1.7 ? 3 : 2;
      const span = w - 2 * arm;
      for (let i = 1; i < cushions; i++) {
        const cx = -hw + arm + (span * i) / cushions;
        lines.push([
          [cx, -hd + back],
          [cx, hd],
        ]);
      }
      return lines;
    }

    case 'table':
    case 'coffee-table':
    case 'side-table': {
      const inset = Math.min(0.05, Math.min(w, d) * 0.12);
      return [
        rectLines(-hw, -hd, hw, hd),
        rectLines(-hw + inset, -hd + inset, hw - inset, hd - inset),
      ];
    }

    case 'desk': {
      const lines: Point2[][] = [
        rectLines(-hw, -hd, hw, hd),
        [
          [-hw + 0.04, hd - 0.05],
          [hw - 0.04, hd - 0.05],
        ],
      ];
      if (w >= 0.9 && deskParams(item).drawers) {
        lines.push([
          [w * 0.17, -hd + 0.04],
          [w * 0.17, hd - 0.05],
        ]);
      }
      return lines;
    }

    case 'chair': {
      const back = Math.min(0.08, d * 0.2);
      return [
        rectLines(-hw, -hd, hw, hd),
        [
          [-hw, -hd + back],
          [hw, -hd + back],
        ],
      ];
    }

    case 'stool':
      return [
        rectLines(-hw, -hd, hw, hd),
        ovalLines(0, 0, Math.max(0.04, hw * 0.58), Math.max(0.04, hd * 0.58), 14),
      ];

    case 'wardrobe': {
      const lines: Point2[][] = [
        rectLines(-hw, -hd, hw, hd),
        [
          [-hw, hd - 0.04],
          [hw, hd - 0.04],
        ],
        [
          [-hw + 0.06, 0],
          [hw - 0.06, 0],
        ],
      ];
      const count = Math.max(2, Math.floor((w - 0.16) / 0.24));
      const span = Math.max(0.1, w - 0.16);
      const tick = Math.min(0.11, d * 0.22);
      for (let i = 0; i <= count; i++) {
        const x = -span / 2 + (span * i) / count;
        lines.push([
          [x - 0.04, -tick],
          [x + 0.04, tick],
        ]);
      }
      return lines;
    }

    case 'bookcase':
    case 'cabinet': {
      const lines: Point2[][] = [
        rectLines(-hw, -hd, hw, hd),
        [
          [-hw, hd - 0.04],
          [hw, hd - 0.04],
        ],
      ];
      const bays = Math.max(2, Math.round(w / 0.6));
      for (let i = 1; i < bays; i++) {
        const x = -hw + (w * i) / bays;
        lines.push([
          [x, -hd],
          [x, hd],
        ]);
      }
      return lines;
    }

    case 'dressing': {
      const cfg = item.params ?? { runDepth: Math.min(0.6, d), runs: [{ length: w }] };
      const { centerX, centerZ } = dressingBounds(cfg.runDepth, cfg.runs);
      const lines: Point2[][] = [];
      for (const pl of dressingPlacements(cfg.runDepth, cfg.runs)) {
        const [dx, dz] = pl.direction;
        const rx = -dz,
          rz = dx;
        const pt = (along: number, across: number): Point2 => [
          pl.start[0] - centerX + dx * along + rx * across,
          pl.start[1] - centerZ + dz * along + rz * across,
        ];
        lines.push([
          pt(0, 0),
          pt(pl.length, 0),
          pt(pl.length, pl.depth),
          pt(0, pl.depth),
          pt(0, 0),
        ]);
        lines.push([
          pt(0.06, pl.depth * 0.5),
          pt(Math.max(0.06, pl.length - 0.06), pl.depth * 0.5),
        ]);
        const count = Math.max(2, Math.floor((pl.length - 0.16) / 0.28));
        const span = Math.max(0.1, pl.length - 0.16);
        const tick = Math.min(0.1, pl.depth * 0.2);
        for (let i = 0; i <= count; i++) {
          const along = 0.08 + (span * i) / count;
          lines.push([
            pt(along - 0.04, pl.depth * 0.5 - tick),
            pt(along + 0.04, pl.depth * 0.5 + tick),
          ]);
        }
      }
      return lines;
    }

    case 'kitchen': {
      const cfg = item.params ?? {
        runDepth: Math.min(0.6, d),
        runs: [{ length: w }],
        worktopHeight: 0.9,
        worktopColor: '#b58d62',
        slots: [],
      };
      const placements = dressingPlacements(cfg.runDepth, cfg.runs);
      const { centerX, centerZ } = dressingBounds(cfg.runDepth, cfg.runs);
      const lines: Point2[][] = [];
      const toPt = (pl: (typeof placements)[number]) => {
        const [dx, dz] = pl.direction;
        const rx = -dz,
          rz = dx;
        return (along: number, across: number): Point2 => [
          pl.start[0] - centerX + dx * along + rx * across,
          pl.start[1] - centerZ + dz * along + rz * across,
        ];
      };
      for (const pl of placements) {
        const pt = toPt(pl);
        lines.push([
          pt(0, 0),
          pt(pl.length, 0),
          pt(pl.length, pl.depth),
          pt(0, pl.depth),
          pt(0, 0),
        ]);
        if (item.params?.island) {
          // Where the units stop under the worktop.
          const { from, to } = islandUnits(pl.length, item.params.island);
          for (const along of [from, to])
            if (along > 0.01 && along < pl.length - 0.01)
              lines.push([pt(along, 0), pt(along, pl.depth)]);
          continue;
        }
        lines.push([pt(0, pl.depth - 0.03), pt(pl.length, pl.depth - 0.03)]);
      }
      for (const slot of cfg.slots) {
        const pl = placements[slot.run];
        if (!pl) continue;
        const pt = toPt(pl);
        const a0 = slot.offset,
          a1 = slot.offset + slot.width,
          am = (a0 + a1) / 2;
        const inset = Math.min(0.06, slot.width * 0.12);
        const rim = Math.min(0.08, pl.depth * 0.16);
        const box = [
          pt(a0 + inset, rim),
          pt(a1 - inset, rim),
          pt(a1 - inset, pl.depth - rim),
          pt(a0 + inset, pl.depth - rim),
          pt(a0 + inset, rim),
        ];
        if (slot.kind === 'sink') {
          lines.push(box);
          const radius = Math.min(0.035, (a1 - a0) * 0.1);
          const circle: Point2[] = [];
          for (let i = 0; i <= 12; i++) {
            const ang = (i / 12) * Math.PI * 2;
            circle.push(pt(am + Math.cos(ang) * radius, pl.depth * 0.5 + Math.sin(ang) * radius));
          }
          lines.push(circle);
          lines.push([pt(am, 0.04), pt(am, rim + 0.06)]);
        } else if (slot.kind === 'hob') {
          lines.push(box);
          const r = Math.min(0.075, (a1 - a0) * 0.16, pl.depth * 0.16);
          for (const da of [-0.24, 0.24])
            for (const dd of [0.35, 0.65]) {
              const circle: Point2[] = [];
              const ca = am + da * (a1 - a0);
              const cd = pl.depth * dd;
              for (let i = 0; i <= 12; i++) {
                const ang = (i / 12) * Math.PI * 2;
                circle.push(pt(ca + Math.cos(ang) * r, cd + Math.sin(ang) * r));
              }
              lines.push(circle);
            }
        } else if (slot.kind === 'oven') {
          lines.push(box);
          lines.push([pt(a0 + inset, pl.depth - rim * 0.6), pt(a1 - inset, pl.depth - rim * 0.6)]);
        } else {
          lines.push(box);
          lines.push([pt(a0 + inset, rim), pt(a1 - inset, pl.depth - rim)]);
        }
      }
      return lines;
    }

    case 'tv-stand':
      return [
        rectLines(-hw, -hd, hw, hd),
        [
          [-hw * 0.7, -hd * 0.25],
          [hw * 0.7, -hd * 0.25],
        ],
      ];

    case 'tv':
      return [
        rectLines(-hw, -0.025, hw, 0.025),
        rectLines(-hw * 0.45, -Math.min(0.12, hd), hw * 0.45, Math.min(0.12, hd)),
      ];

    case 'ottoman': {
      const inset = Math.min(0.07, w * 0.14, d * 0.14);
      return [
        rectLines(-hw, -hd, hw, hd),
        rectLines(-hw + inset, -hd + inset, hw - inset, hd - inset),
      ];
    }

    case 'toilet': {
      const cisternD = Math.min(0.2, d * 0.32);
      const cHalfW = hw * 0.88;
      const bowlFront = -hd + cisternD;
      const bowlCz = (bowlFront + hd) / 2;
      const bowlRz = Math.max(0.06, (hd - bowlFront) * 0.48);
      return [
        rectLines(-cHalfW, -hd, cHalfW, bowlFront),
        ovalLines(0, bowlCz, Math.max(0.06, hw * 0.72), bowlRz, 16),
      ];
    }

    case 'shower': {
      const r = Math.min(0.045, w * 0.08, d * 0.08);
      const curb = 0.03;
      const lines: Point2[][] = [
        rectLines(-hw, -hd, hw, hd),
        [
          [-hw, -hd],
          [hw, hd],
        ],
        [
          [hw, -hd],
          [-hw, hd],
        ],
        ovalLines(0, 0, r, r, 14),
      ];
      for (const { side, x, z, sizeX, sizeZ } of showerPanelRects(item)) {
        const across = side === 'left' || side === 'back' ? curb : -curb;
        lines.push(
          side === 'front' || side === 'back'
            ? [
                [x - sizeX / 2, (side === 'back' ? -hd : hd) + across],
                [x + sizeX / 2, (side === 'back' ? -hd : hd) + across],
              ]
            : [
                [(side === 'left' ? -hw : hw) + across, z - sizeZ / 2],
                [(side === 'left' ? -hw : hw) + across, z + sizeZ / 2],
              ],
        );
      }
      return lines;
    }

    case 'bathtub': {
      const rim = Math.min(0.08, w * 0.1, d * 0.12);
      const lines: Point2[][] = [
        rectLines(-hw, -hd, hw, hd),
        roundedRectLines(
          -hw + rim,
          -hd + rim,
          hw - rim,
          hd - rim,
          Math.min(0.14, w * 0.14, d * 0.18),
        ),
        ovalLines(-hw + rim + 0.12, 0, 0.035, 0.035, 12),
      ];
      return lines;
    }

    case 'vanity': {
      const basinRx = Math.min(0.24, w * 0.34);
      const basinRz = Math.min(0.15, d * 0.32);
      return [
        rectLines(-hw, -hd, hw, hd),
        ovalLines(0, 0.02, basinRx, basinRz, 16),
        [
          [0, -hd + 0.03],
          [0, -hd + 0.11],
        ],
      ];
    }

    case 'wood-stove':
    case 'pellet-stove':
    case 'fireplace': {
      const inset = Math.min(0.08, w * 0.15, d * 0.15);
      const flueR = Math.min(0.08, w * 0.18, d * 0.18);
      return [
        rectLines(-hw, -hd, hw, hd),
        rectLines(-hw + inset, -hd + inset, hw - inset, hd - inset),
        ovalLines(0, 0, flueR, flueR, 14),
      ];
    }

    case 'washing-machine':
    case 'dryer': {
      const r = Math.min(w, d) * 0.32;
      return [
        rectLines(-hw, -hd, hw, hd),
        ovalLines(0, 0, r, r, 20),
        [
          [-hw, hd * 0.82],
          [hw, hd * 0.82],
        ],
      ];
    }

    case 'heat-pump-outdoor': {
      const r = Math.min(w * 0.3, d * 0.4);
      const cx = -hw + r + (hd - r);
      return [
        rectLines(-hw, -hd, hw, hd),
        ovalLines(cx, 0, r, r, 18),
        [
          [cx - r, 0],
          [cx + r, 0],
        ],
        [
          [cx, -r],
          [cx, r],
        ],
      ];
    }

    case 'heat-pump':
    case 'water-softener': {
      const r = Math.min(w, d) * 0.25;
      return [rectLines(-hw, -hd, hw, hd), ovalLines(0, 0, r, r, 16)];
    }

    case 'electrical-panel':
      return [
        rectLines(-hw, -hd, hw, hd),
        [
          [-hw, hd],
          [hw, -hd],
        ],
      ];

    case 'wall-light': {
      const r = Math.min(hw, hd);
      const diagonal = r * Math.SQRT1_2;
      return [
        rectLines(-hw, -hd, hw, hd),
        ovalLines(0, 0, r, r),
        [
          [-diagonal, -diagonal],
          [diagonal, diagonal],
        ],
        [
          [-diagonal, diagonal],
          [diagonal, -diagonal],
        ],
      ];
    }

    case 'wall-plate': {
      const r = 0.033;
      return [
        rectLines(-hw, -hd, hw, hd),
        ...postOffsets(item.params.posts, w).flatMap((x, index) =>
          postSymbol(item.params.posts[index], x, hd + r, r),
        ),
      ];
    }

    case 'office-chair': {
      const r = Math.min(hw, hd);
      return [
        ovalLines(0, 0, r, r, 20),
        roundedRectLines(-hw * 0.7, -hd * 0.7, hw * 0.7, hd * 0.7, 0.06),
        [
          [-hw * 0.7, -hd * 0.5],
          [hw * 0.7, -hd * 0.5],
        ],
      ];
    }

    case 'cube-shelf': {
      const { columns } = item.params;
      return [
        rectLines(-hw, -hd, hw, hd),
        ...Array.from({ length: columns - 1 }, (_, i): Point2[] => {
          const x = -hw + (w * (i + 1)) / columns;
          return [
            [x, -hd],
            [x, hd],
          ];
        }),
      ];
    }

    case 'turntable': {
      const r = Math.min(hw * 0.7, hd * 0.85);
      return [
        rectLines(-hw, -hd, hw, hd),
        ovalLines(-hw * 0.2, 0, r, r, 20),
        ovalLines(-hw * 0.2, 0, r * 0.1, r * 0.1, 8),
      ];
    }

    case 'fiat-500e':
    case 'ford-fiesta': {
      // Seen from above, nose towards +z: the body, the windscreen, the rear window.
      const [front, rear] = [hd * 0.5, -hd * 0.82];
      return [
        roundedRectLines(-hw, -hd, hw, hd, w * 0.24),
        roundedRectLines(-hw * 0.72, rear, hw * 0.72, front * 0.45, w * 0.1),
        [
          [-hw * 0.86, front],
          [hw * 0.86, front],
        ],
        [
          [-hw * 0.86, front],
          [-hw * 0.72, front * 0.45],
        ],
        [
          [hw * 0.86, front],
          [hw * 0.72, front * 0.45],
        ],
      ];
    }

    case 'hood':
      return [rectLines(-hw, -hd, hw, hd), rectLines(-hw * 0.26, -hd, hw * 0.26, -hd * 0.12)];

    case 'tree':
    case 'conifer':
    case 'shrub':
    case 'flower-bed': {
      // A scalloped crown around its trunk, as on a garden plan.
      const crown = Array.from({ length: 73 }, (_, i): Point2 => {
        const angle = (i / 72) * Math.PI * 2;
        const reach = 0.93 + 0.07 * Math.cos(angle * 9);
        return [Math.cos(angle) * hw * reach, Math.sin(angle) * hd * reach];
      });
      return item.kind === 'flower-bed'
        ? [
            crown,
            ovalLines(-hw * 0.3, 0, hw * 0.1, hw * 0.1, 8),
            ovalLines(hw * 0.3, 0, hw * 0.1, hw * 0.1, 8),
          ]
        : [crown, ovalLines(0, 0, hw * TRUNK, hd * TRUNK, 10)];
    }

    case 'vegetable-bed': {
      const rows = Math.max(1, Math.round(d / 0.44));
      return [
        rectLines(-hw, -hd, hw, hd),
        ...Array.from({ length: rows }, (_, i): Point2[] => {
          const z = ((i + 0.5) / rows - 0.5) * d * 0.9;
          return [
            [-hw * 0.88, z],
            [hw * 0.88, z],
          ];
        }),
      ];
    }

    case 'garden-shed':
      // The roof from above, its ridge running to the door's gable.
      return [
        rectLines(-hw, -hd, hw, hd),
        [
          [0, -hd],
          [0, hd],
        ],
      ];

    case 'custom': {
      const inset = Math.min(0.04, Math.min(w, d) * 0.1);
      return [
        rectLines(-hw, -hd, hw, hd),
        rectLines(-hw + inset, -hd + inset, hw - inset, hd - inset),
      ];
    }
  }
}
