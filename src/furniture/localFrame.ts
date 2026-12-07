import type { Point2 } from '../model/types';
import type { FurnitureItem } from './model';

export function localToWorld(item: FurnitureItem, x: number, z: number): Point2 {
  const c = Math.cos(item.rotation),
    s = Math.sin(item.rotation);
  return [item.position[0] + c * x + s * z, item.position[1] - s * x + c * z];
}

export function footprint(item: FurnitureItem): Point2[] {
  return [
    localToWorld(item, -item.width / 2, -item.depth / 2),
    localToWorld(item, item.width / 2, -item.depth / 2),
    localToWorld(item, item.width / 2, item.depth / 2),
    localToWorld(item, -item.width / 2, item.depth / 2),
  ];
}

/** Rectangle in the piece's local frame, returned in world coordinates. */
export function localRectangle(
  item: FurnitureItem,
  left: number,
  back: number,
  right: number,
  front: number,
): Point2[] {
  return [
    localToWorld(item, left, back),
    localToWorld(item, right, back),
    localToWorld(item, right, front),
    localToWorld(item, left, front),
  ];
}
