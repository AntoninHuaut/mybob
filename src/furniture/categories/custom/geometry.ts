import type { PieceBuilder } from '../geometryContext';

export const plainBlock: PieceBuilder = ({ box, w, h, d }) => box(w, h, d, 0, h / 2, 0);
