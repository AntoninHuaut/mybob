import type { FurnitureItem, ShowerPanelSide } from '../../model';

/** Glass thickness of a shower panel, in metres. */
export const SHOWER_PANEL_THICKNESS = 0.02;

/** One glass panel in the shower's local frame (centre and size, metres). */
export interface ShowerPanelRect {
  side: ShowerPanelSide;
  x: number;
  z: number;
  sizeX: number;
  sizeZ: number;
}

/**
 * The glass panels of a shower. A panel without a span covers its whole side; a span shorter
 * than the side leaves the rest open. Side panels start at the back (where the shower head
 * is), front and back panels at the left unless the span says `from: 'right'`. A span longer
 * than the side is clamped, so shrinking a shower never invalidates it.
 */
export function showerPanelRects(item: FurnitureItem): ShowerPanelRect[] {
  if (item.kind !== 'shower') return [];
  const { width: w, depth: d } = item;
  const t = SHOWER_PANEL_THICKNESS;
  return item.params.panels.map((side) => {
    const span = item.params.panelSpans?.[side];
    if (side === 'front' || side === 'back') {
      const length = Math.min(span?.length ?? w, w);
      const x = span?.from === 'right' ? w / 2 - length / 2 : -w / 2 + length / 2;
      return {
        side,
        x: span ? x : 0,
        z: side === 'back' ? -d / 2 + t / 2 : d / 2 - t / 2,
        sizeX: length,
        sizeZ: t,
      };
    }
    const length = Math.min(span?.length ?? d, d);
    return {
      side,
      x: side === 'left' ? -w / 2 + t / 2 : w / 2 - t / 2,
      z: span ? -d / 2 + length / 2 : 0,
      sizeX: t,
      sizeZ: length,
    };
  });
}

/** Metres left open along a side: the whole side when it carries no panel. */
export function showerOpening(item: FurnitureItem, side: ShowerPanelSide): number {
  const run = side === 'front' || side === 'back' ? item.width : item.depth;
  const rect = showerPanelRects(item).find((panel) => panel.side === side);
  if (!rect) return run;
  return Math.max(0, run - (side === 'front' || side === 'back' ? rect.sizeX : rect.sizeZ));
}

/** A glass flap hinged at the free end of a fixed panel, in the shower's local frame. */
export interface ShowerSwingPanel {
  side: ShowerPanelSide;
  hingeX: number;
  hingeZ: number;
  /** Closed, the flap runs from the hinge along (dirX, dirZ), continuing its panel. */
  dirX: number;
  dirZ: number;
  length: number;
  /** Rotation about y (Babylon's convention) that turns the closed flap 90° into the shower. */
  openAngle: number;
}

/**
 * The swing flaps of a shower. A flap needs a span: it hangs where the fixed panel stops and is
 * clamped to the run left free, so shrinking a shower never invalidates it.
 */
export function showerSwingPanels(item: FurnitureItem): ShowerSwingPanel[] {
  if (item.kind !== 'shower') return [];
  const flaps: ShowerSwingPanel[] = [];
  for (const rect of showerPanelRects(item)) {
    const swing = item.params.panelSpans?.[rect.side]?.swing;
    const length = Math.min(swing ?? 0, showerOpening(item, rect.side));
    if (!swing || length <= 1e-6) continue;
    const alongX = rect.side === 'front' || rect.side === 'back';
    const fromRight = item.params.panelSpans?.[rect.side]?.from === 'right';
    // Side panels run from the back (-z) toward the front; front/back from their start side.
    const [dirX, dirZ] = alongX ? [fromRight ? -1 : 1, 0] : [0, 1];
    const hingeX = alongX ? rect.x + (dirX * rect.sizeX) / 2 : rect.x;
    const hingeZ = alongX ? rect.z : rect.z + rect.sizeZ / 2;
    // Into the shower: away from the side the panel stands on.
    const [inX, inZ] = {
      left: [1, 0],
      right: [-1, 0],
      front: [0, -1],
      back: [0, 1],
    }[rect.side];
    // A +90° turn maps (x, z) to (z, -x).
    const openAngle = inX === dirZ && inZ === -dirX ? Math.PI / 2 : -Math.PI / 2;
    flaps.push({ side: rect.side, hingeX, hingeZ, dirX, dirZ, length, openAngle });
  }
  return flaps;
}
