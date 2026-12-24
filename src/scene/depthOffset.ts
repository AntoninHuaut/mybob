import type { Material } from '@babylonjs/core/Materials/material';

/** Smallest depth steps one layer comes forward: under 0.1 mm across a room. */
const LAYER_UNITS = 2;

/**
 * Draws a covering in front of the surface it lies on, `layer` coverings up. Never Babylon's
 * `zOffset`: it grows with the slope and the pixel size, past pieces standing millimetres ahead.
 */
export function drawOver(material: Material, layer = 1): void {
  material.zOffsetUnits = -LAYER_UNITS * layer;
}
