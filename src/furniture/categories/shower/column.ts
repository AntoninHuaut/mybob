import type { FurnitureItem, ShowerColumn } from '../../model';

/** Position of the column and its rain head, in the shower's local frame. */
export interface ShowerColumnLayout {
  barX: number;
  barZ: number;
  headX: number;
  headZ: number;
  headSize: number;
  /** Height of the head's centre above the finished floor, in metres. */
  top: number;
}

/**
 * Where the column and its rain head stand. A stated head size is clamped to the tray, so
 * shrinking a shower never pushes the head through the glass; the head keeps at least a
 * 2 cm gap to the wall behind the column.
 */
export function showerColumnLayout(item: FurnitureItem): ShowerColumnLayout | undefined {
  if (item.kind !== 'shower' || item.params.column === undefined) return undefined;
  const { width: w, depth: d } = item;
  const column: ShowerColumn = item.params.column;
  const sideX = column.side === 'left' ? -1 : column.side === 'right' ? 1 : 0;
  const headSize = Math.max(
    0.05,
    Math.min(column.headSize, w - 0.3, d - 0.3, w / 2 - 0.02, d / 2 - 0.02),
  );
  // The head hangs on the column's arm, 15 cm from its wall, or flush on a small tray.
  const inset = Math.max(0.15, headSize / 2 + 0.02);
  return {
    barX: sideX * (w / 2 - 0.05),
    barZ: sideX === 0 ? -d / 2 + 0.05 : 0,
    headX: sideX === 0 ? 0 : sideX * (w / 2 - inset),
    headZ: sideX === 0 ? -d / 2 + inset : 0,
    headSize,
    top: column.height,
  };
}
