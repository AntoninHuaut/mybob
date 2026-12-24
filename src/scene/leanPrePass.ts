import { Constants } from '@babylonjs/core/Engines/constants';
import { PrePassRenderer } from '@babylonjs/core/Rendering/prePassRenderer';

/**
 * Halves two of the prepass targets, which every pixel of the visit writes at full resolution.
 * The materials already tone-map: their colour fits 8 bits, like the screen. Only two components
 * of the velocity are ever read.
 */
export function installLeanPrePass(): void {
  for (const target of PrePassRenderer.TextureFormats) {
    if (target.purpose === Constants.PREPASS_COLOR_TEXTURE_TYPE)
      target.type = Constants.TEXTURETYPE_UNSIGNED_BYTE;
    if (target.purpose === Constants.PREPASS_VELOCITY_LINEAR_TEXTURE_TYPE)
      target.format = Constants.TEXTUREFORMAT_RG;
  }
}
