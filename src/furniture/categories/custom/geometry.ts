import type { PieceBuilder } from '../geometryContext';

export const plainBlock: PieceBuilder = ({ item, box, w, h, d }) => {
  const block = box(w, h, d, 0, h / 2, 0);
  // Read by the visit's reflection (`scene/mirrorReflection.ts`).
  if (item.surface === 'mirror') block.metadata.mirror = true;
};
