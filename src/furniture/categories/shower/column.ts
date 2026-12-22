import type { FurnitureItem, ShowerColumn } from '../../model';

/** Position and settings of the column and its rain head, in the shower's local frame. */
export interface ShowerColumnLayout {
  barX: number;
  barZ: number;
  headX: number;
  headZ: number;
  headSize: number;
  headShape: ShowerColumn['headShape'];
  handShower: boolean;
  side: ShowerColumn['side'];
  /** Height of the head's centre above the finished floor, in metres. */
  headCenterY: number;
}

/** Wall to bar and wall to head, as on common wall-mounted systems, in metres. */
export const SHOWER_BAR = 0.063;
const SHOWER_ARM = 0.465;

/** Defaults of a shower whose column settings are not stated: a plain column with a square head of 22 % of the width at 92 % of the height. */
export const defaultShowerColumn = (width: number, height: number): ShowerColumn => ({
  headShape: 'square',
  headSize: Math.round(width * 220) / 1000,
  height: Math.round(height * 920) / 1000,
  handShower: false,
  side: 'back',
});

/**
 * Where the column and its rain head stand. A stated head size is clamped to the tray, so
 * shrinking a shower never pushes the head through the glass; the head keeps at least a
 * 2 cm gap to the wall behind the column.
 */
export function showerColumnLayout(item: FurnitureItem): ShowerColumnLayout | undefined {
  if (item.kind !== 'shower' || item.params.column === undefined) return undefined;
  const { width: w, depth: d } = item;
  const column = item.params.column;
  const sideX = column.side === 'left' ? -1 : column.side === 'right' ? 1 : 0;
  const headSize = Math.max(
    0.05,
    Math.min(column.headSize, w - 0.3, d - 0.3, w / 2 - 0.02, d / 2 - 0.02),
  );
  // The arm carries the head well into the shower, as far as the tray leaves room for it.
  const room = (sideX === 0 ? d : w) - headSize / 2 - 0.02;
  const inset = Math.max(headSize / 2 + 0.02, Math.min(SHOWER_ARM, room));
  return {
    barX: sideX * (w / 2 - SHOWER_BAR),
    barZ: sideX === 0 ? -d / 2 + SHOWER_BAR : 0,
    headX: sideX === 0 ? 0 : sideX * (w / 2 - inset),
    headZ: sideX === 0 ? -d / 2 + inset : 0,
    headSize,
    headShape: column.headShape,
    handShower: column.handShower,
    side: column.side,
    headCenterY: column.height,
  };
}
