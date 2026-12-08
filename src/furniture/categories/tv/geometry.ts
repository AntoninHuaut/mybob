import { Color3 } from '@babylonjs/core/Maths/math.color';
import { televisionDimensions } from '../../model';
import type { PieceBuilder } from '../geometryContext';

export const tv: PieceBuilder = (c) => {
  const { item, w, d, h, box, material } = c;
  const frame = material('screen-frame', new Color3(0.055, 0.06, 0.065));
  const screen = material('screen', new Color3(0.1, 0.14, 0.18));
  screen.reflectivityColor = new Color3(0.25, 0.28, 0.3);
  if (item.kind === 'tv' && item.params) {
    const display = televisionDimensions(item.params.diagonalInches);
    // The quoted diagonal describes the visible 16:9 screen, excluding frame and feet.
    const baseHeight = Math.min(0.06, Math.max(0, h - display.screenHeight));
    const screenBottom = Math.min(0.07, Math.max(0, h - display.screenHeight));
    const footHeight = Math.min(0.015, h * 0.1);
    box(w * 0.45, footHeight, d, 0, footHeight / 2, 0, frame);
    box(
      w * 0.08,
      Math.max(0.005, baseHeight - footHeight),
      d * 0.18,
      0,
      Math.max(footHeight, baseHeight / 2 + footHeight / 2),
      0,
      frame,
    );
    box(w, h - baseHeight, d * 0.2, 0, baseHeight + (h - baseHeight) / 2, -d * 0.1, frame);
    box(
      display.screenWidth,
      display.screenHeight,
      d * 0.015,
      0,
      screenBottom + display.screenHeight / 2,
      d * 0.0075,
      screen,
    );
  } else {
    // Preserve the appearance of imported TVs entered directly in metres.
    box(w * 0.45, h * 0.035, d, 0, h * 0.0175, 0, frame);
    box(w * 0.08, h * 0.09, d * 0.18, 0, h * 0.08, 0, frame);
    box(w, h * 0.9, d * 0.2, 0, h * 0.55, -d * 0.1, frame);
    box(w * 0.96, h * 0.84, d * 0.015, 0, h * 0.55, d * 0.0075, screen);
  }
};
